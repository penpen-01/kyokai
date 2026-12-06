/* オフラインでも遊べるようにするためのサービスワーカー。
   通信できるときは常に最新を取りに行き（ネットワーク優先）、
   通信できないときだけ保存しておいた内容を使う。 */
const CACHE = "kyokai-v589";
// カードの絵は、版（CACHE の番号）とは別の箱にしまい、版を上げても消さない。
// 絵のファイル名には中身ごとの印が付いていて、絵が変われば名前も変わるので、古いものを使ってしまうことはない
// （前は版を上げるたびに全員の端末の絵が消え、見た絵を全部取り直していた。2026-12-04）
const ART = "kyokai-art-1";
const ART_MAX = 900;   // 絵の箱に入れておく数の上限。超えたら古く入れたものから消す（消えても次に見るときに取り直すだけ）
const SHELL = [
  "./", "index.html", "game-data.json",
  "css/base.css", "css/game.css", "js/first.js", "js/shared.js", "js/net.js", "js/sound.js", "js/bgm.js", "js/game.js", "js/motion.js", "js/finale.js", "js/vfx.js", "js/mull.js", "js/cinema.js", "js/account.js", "js/pack.js", "js/shop.js", "js/quest.js", "js/tutorial.js", "js/titles.js", "js/skins.js", "js/showcase.js", "js/sentei.js", "js/deck.js", "js/feedback.js", "js/serial.js", "js/inbox.js", "js/splash.js", "js/online.js", "js/arena.js", "js/tower.js", "js/ghost.js", "js/simlab.js",
  "vendor/firebase-app-compat.js", "vendor/firebase-auth-compat.js", "vendor/firebase-database-compat.js",
  "manifest.webmanifest", "icons/v2-icon-192.png", "icons/v2-apple-touch-icon.png"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

// 前の版の箱に入っている絵を、絵の箱へ移す（この直しを入れた最初の1回のため。移したあとで前の箱は消す）
async function moveOldArt(oldKeys) {
  const art = await caches.open(ART);
  for (const k of oldKeys) {
    try {
      const c = await caches.open(k);
      for (const req of await c.keys()) {
        if (!new URL(req.url).pathname.includes("/art/")) continue;
        if (await art.match(req)) continue;
        const res = await c.match(req);
        if (res && res.ok) await art.put(req, res);
      }
    } catch (e) {}
  }
}
async function trimArt() {
  try {
    const art = await caches.open(ART), keys = await art.keys();
    if (keys.length > ART_MAX) await Promise.all(keys.slice(0, keys.length - ART_MAX + 100).map(k => art.delete(k)));
  } catch (e) {}
}

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    const old = (await caches.keys()).filter(k => k !== CACHE && k !== ART);
    await moveOldArt(old);
    await Promise.all(old.map(k => caches.delete(k)));
    await trimArt();
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const isFont = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  if (!sameOrigin && !isFont) return;
  // イラストはファイル名が中身ごとに変わるので、一度取得したら保存したものを使う
  if (sameOrigin && url.pathname.includes("/art/")) {
    e.respondWith(caches.open(ART).then(art => art.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok) e.waitUntil(art.put(req, res.clone()).catch(() => {}));
      return res;
    }))));
    return;
  }
  // 同じサイトのファイルは、端末に残っている分（GitHub Pages は10分残す）を使わず、毎回「変わったか」を確かめる。
  // 変わっていなければ 304 の小さな返事だけで済む
  e.respondWith(
    // ページを開くときの要求（navigate）は設定を足して作り直せないので、URL から取り直す
    (sameOrigin ? fetch(req.mode === "navigate" ? req.url : req, { cache: "no-cache" }) : fetch(req))
      .then(res => {
        if (res.ok || res.type === "opaque") {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: url.pathname.endsWith(".html") || url.pathname.endsWith("/") }))
  );
});
