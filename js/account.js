/* =========================================================
   アカウント（引き継ぎコード方式）
   ・初めて起動したときに、その人専用のコードを作る
   ・所持カード・G・デッキは「シーズン名/accounts/コード」に保存する
   ・機種変更のときは、新しい端末でコードを入力すると元に戻る
   ・シーズン名を変えると、全員が新規スタートになる（前のデータはサーバーに残る）
   ========================================================= */

const ACCT_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const STREAK_LEVELS = ["easy", "normal", "hard", "ex", "kyoku"];

/* 同じ ID のデッキが2つあると、片方を消すともう片方も消える（2026-11-16 オーナー報告）。
   読み込むときに、2つ目以降の ID を付け直して、別々のデッキとして残す */
function uniqDeckIds(list) {
  const seen = new Set();
  return list.map((x, i) => {
    let id = String(x.id);
    if (seen.has(id)) { let k = 2; while (seen.has(`${id}-${k}`)) k++; id = `${id}-${k}`; }
    seen.add(id);
    return id === String(x.id) ? x : { ...x, id };
  });
}
const Account = {
  code: null,
  data: null,       // { gold, cards: {id: 枚数}, decks: [...], created }
  status: "none",   // none | loading | ready | offline | free（試遊：全カード使用可）
  isNew: false,
  saveTimer: null,
  /* 別の端末で遊んだデータを読み込み直したら、ホームを開いているときだけ描き直す */
  onReload() { if ((!S || S.over) && document.querySelector(".homebar") && typeof showStart === "function") showStart(); },

  key() { return `kyokai-acct-${CONFIG.SEASON}`; },
  cacheKey() { return `kyokai-acct-cache-${CONFIG.SEASON}`; },
  path(code) { return `seasons/${CONFIG.SEASON}/accounts/${code}`; },
  fmt(code) { return (code || "").replace(/(.{4})(?=.)/g, "$1-"); },
  normCode(s) { return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); },

  /* この端末で使ったアカウントの一覧（切り替え用。12-05 オーナー：同じスマホで自分用と運営用を切り替えたい）
     [{ code, name, at }]。今のアカウントは読み込むたびに足す・名前を新しくする */
  listKey() { return `kyokai-acct-list-${CONFIG.SEASON}`; },
  savedList() { try { const L = JSON.parse(localStorage.getItem(this.listKey()) || "[]"); return Array.isArray(L) ? L.filter(x => x && /^[A-Z0-9]{16}$/.test(x.code)) : []; } catch { return []; } },
  remember() {
    if (!this.code || this.status === "free") return;
    const L = this.savedList().filter(x => x.code !== this.code);
    L.unshift({ code: this.code, name: (this.data && this.data.name) || "", at: Date.now() });
    try { localStorage.setItem(this.listKey(), JSON.stringify(L.slice(0, 6))); } catch {}
  },
  forget(code) { try { localStorage.setItem(this.listKey(), JSON.stringify(this.savedList().filter(x => x.code !== code))); } catch {} },
  maskCode(code) { return `${code.slice(0, 4)}-••••-••••-${code.slice(12)}`; },
  /* 切り替え：保存待ちを書き込んでから、端末の「今のコード」を入れ替えて読み込み直す（運営かどうかの判定もやり直される） */
  async switchTo(code) {
    if (typeof BattleSave !== "undefined" && BattleSave.has()) return { ok: false, msg: "途中の対戦が残っているので、今は切り替えられません。対戦を終えてからにしてください。" };
    if (typeof S !== "undefined" && S && !S.over) return { ok: false, msg: "対戦中は切り替えられません。" };
    try { await Net.init(); const d = await Net.get(this.path(code)); if (!d) return { ok: false, msg: "そのアカウントのデータが見つかりませんでした（シーズンが変わったかもしれません）。" }; }
    catch { return { ok: false, msg: "サーバーに接続できませんでした。通信できるときに切り替えてください。" }; }
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    try { await this.saveNow(); } catch {}
    this.remember();
    try { localStorage.setItem(this.key(), code); localStorage.removeItem(this.cacheKey()); localStorage.removeItem(DECK_SEL_KEY); } catch {}
    location.reload();
    return { ok: true };
  },

  /* 所持数（試遊中はすべて上限まで持っている扱い） */
  // お気に入りは3つに分けられる（11-30 オーナー：用途別に）。1＝cardFav（前からの分）、2＝cardFav2、3＝cardFav3。g を省くと「どれかに入っている」
  // お気に入りの名前（11-30。空なら「お気に入り1」など）
  favName(g) { const n = ((this.data && this.data.favNames) || [])[g - 1]; return n || `お気に入り${g}`; },
  favKey(g) { return g === 2 ? "cardFav2" : g === 3 ? "cardFav3" : "cardFav"; },
  isFav(id, g) { if (!this.data) return false; return (g ? [g] : [1, 2, 3]).some(k => (this.data[this.favKey(k)] || []).includes(id)); },
  toggleFav(id, g = 1) {
    if (!this.data) return;
    const k = this.favKey(g), L = this.data[k] || [];
    this.data[k] = L.includes(id) ? L.filter(x => x !== id) : [...L, id];
    this.save();
  },
  owned(id) {
    if (this.status === "free") return 99;
    if (adminOn()) { const c = DEF[id]; return Math.max((this.data && this.data.cards && this.data.cards[id]) || 0, c && c.limit > 0 ? CONFIG.COPY_MAX : 0); }   // 運営用：全カード3枚の扱い（持ち物は増やさない）
    if (this.status === "none") { const st = PRESETS.find(p => p.id === CONFIG.STARTER_DECK); return st ? st.cards[id] || 0 : 0; }
    return (this.data && this.data.cards && this.data.cards[id]) || 0;
  },
  get gold() { return this.data ? this.data.gold || 0 : 0; },
  get stones() { return this.data ? this.data.stones || 0 : 0; },
  get tickets() { return this.data ? this.data.tickets || 0 : 0; },
  get srTickets() { return this.data ? this.data.srTickets || 0 : 0; },
  get deckSlots() { return this.data ? this.data.deckSlots || 0 : 0; },
  usable() { return this.status === "ready" || this.status === "offline" || this.status === "free"; },

  async init() {
    if (DATA_INFO.draft) { this.status = "free"; this.data = { gold: 0, cards: {}, decks: [] }; return; }
    this.status = "loading";
    let code = null, cache = null;
    try { code = localStorage.getItem(this.key()); cache = JSON.parse(localStorage.getItem(this.cacheKey()) || "null"); } catch {}
    try {
      await Promise.race([Net.init(), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 12000))]);
    } catch (e) {
      console.error(e);
      if (code && cache) { this.code = code; this.data = this.fix(cache); this.status = "offline"; this.retryLater(); return; }
      this.status = "none";
      return;
    }
    if (code) {
      let d = null, failed = false;
      try { d = await Net.get(this.path(code)); } catch (e) { console.error(e); failed = true; }
      if (d) {
        this.code = code;
        // 前回、保存が届かないまま閉じた（通信が切れていた・オフラインで遊んだ）変更が端末に残っていれば、それを保存する
        const keep = this.unsaved(cache, d);
        this.data = this.fix(keep ? cache : d); this.status = "ready"; this.writeCache(); this.remember(); this.watch(); if (!(typeof BattleSave !== "undefined" && BattleSave.has())) this.streakAbandon();
        if (keep) { this.saveNow(); this.recovered = true; }
        this.watchNet();
        return;
      }
      // 読み込みに失敗しただけのときは、端末に残っている古いデータでサーバーを上書きしない（オフライン扱い）
      if (failed && cache) { this.code = code; this.data = this.fix(cache); this.status = "offline"; this.retryLater(); return; }
      if (cache && cache.gold != null) { this.code = code; this.data = this.fix(cache); this.status = "ready"; this.watch(); if (!(typeof BattleSave !== "undefined" && BattleSave.has())) this.streakAbandon(false); this.save(); return; }
    }
    await this.create();
  },

  fix(d) {
    return {
      gold: Math.max(0, Math.floor(+d.gold || 0)),
      rev: Math.max(0, Math.floor(+d.rev || 0)),   // 保存するたびに1増える（古いデータでの上書きを防ぐ）
      cards: cleanDeckCards(d.cards),
      decks: uniqDeckIds((Array.isArray(d.decks) ? d.decks : Object.values(d.decks || {})).filter(x => x && x.id)).map(x => ({ id: String(x.id), name: String(x.name || "デッキ"), cards: cleanDeckCards(x.cards), ...(x.free ? { free: true } : {}), ...(x.fmt === "world" && WORLDS[x.world] ? { fmt: "world", world: String(x.world) } : x.fmt === "ltd" ? { fmt: "ltd" } : {}), ...(x.key ? { key: String(x.key) } : {}), ...(x.want && Object.keys(cleanDeckCards(x.want)).length ? { want: cleanDeckCards(x.want) } : {}) })),
      created: d.created || Date.now(),
      // プレイヤー名（対戦で表示する。10文字まで）
      ...(typeof d.name === "string" && d.name.trim() ? { name: d.name.trim().slice(0, 10) } : {}),
      // 受け取り済みのシリアルコード（ハッシュ → 受け取った日時）
      // 受け取ったメール（メールのID → 受け取った日時）
      // ログインボーナス：受け取った回数（何日目まで進んだか）と最後に受け取った日
      loginN: Math.max(0, Math.floor(+d.loginN || 0)),
      ...(/^\d{4}-\d{2}-\d{2}$/.test(d.loginLast || "") ? { loginLast: d.loginLast } : {}),
      mailGot: Object.fromEntries(Object.entries(d.mailGot || {}).filter(([k]) => /^[\w-]{1,40}$/.test(k)).map(([k, v]) => [k, +v || 1])),
      redeemed: Object.fromEntries(Object.entries(d.redeemed || {}).filter(([k]) => /^[0-9a-f]{64}$/.test(k))),
      // プレイヤーアイコン（キャラカードのID。なければ「おまかせ」）
      ...(typeof d.icon === "string" && /^[\w-]{1,40}$/.test(d.icon) ? { icon: d.icon } : {}),
      // ショップ：魔石とパック券
      stones: Math.max(0, Math.floor(+d.stones || 0)),
      tickets: Math.max(0, Math.floor(+d.tickets || 0)),
      // SR以上確定パック券（隠しボスの報酬）
      srTickets: Math.max(0, Math.floor(+d.srTickets || 0)),
      // 選定戦の無料挑戦チケット（2026-11-24。挑むときは G より先に使う）
      senTickets: Math.max(0, Math.floor(+d.senTickets || 0)),
      // ショップで増やしたデッキ枠（マイデッキ・限定構築それぞれ +1）
      deckSlots: Math.max(0, Math.min(50, Math.floor(+d.deckSlots || 0))),
      ...(d.q && typeof d.q === "object" ? { q: d.q } : {}),
      ...(d.tut === "done" || d.tut === "skip" ? { tut: d.tut } : {}),
      ...(["name", "tut", "cert"].includes(d.fr) ? { fr: d.fr } : {}),
      ...(Array.isArray(d.tutL) ? { tutL: [...new Set(d.tutL.filter(x => /^[a-z]{1,12}$/.test(x)))] } : {}),   // クリアしたチュートリアル（js/tutorial.js）
      ...(d.tutAll ? { tutAll: 1 } : {}),   // チュートリアル全部クリアの報酬を受け取った   // はじめての流れの途中（js/first.js）
      ...(d.dk ? { dk: 1 } : {}),   // デッキ編成を開いたことがある（進め方の「自分のデッキを作る」）
      ...(d.guideOff ? { guideOff: 1 } : {}),
      ...(Array.isArray(d.gdone) ? { gdone: [...new Set(d.gdone.filter(x => /^[a-z0-9]{1,12}$/.test(x)))] } : {}),   // ホームの案内で、押した・閉じたもの
      ...(Array.isArray(d.tips) ? { tips: [...new Set(d.tips.filter(x => /^[a-z]{1,12}$/.test(x)))] } : {}),   // 見た画面の案内（js/first.js の Tour）   // ホームの「次はこれ」を閉じた   // チュートリアル：done＝クリアして報酬を受け取った・skip＝誘いをスキップ   // クエストの進み具合（js/quest.js）
      // 選択券（選択券のID → 枚数）。メールで受け取り、好きなカード1枚と交換する
      picks: Object.fromEntries(Object.entries(d.picks || {}).filter(([k, v]) => /^[\w-]{1,40}$/.test(k) && +v > 0).map(([k, v]) => [k, Math.floor(+v)])),
      opened: Array.isArray(d.opened) ? d.opened.filter(k => !!normSet(k)) : [],   // 開放した弾（「2-1」など。パック開放戦に勝つと増える）
      // サンプルデッキで友達と対戦した回数（その日の分。日本時間で日付が変わると0に戻る）
      ...(d.sampleDay && /^\d{4}-\d{2}-\d{2}$/.test(d.sampleDay.d) ? { sampleDay: { d: d.sampleDay.d, n: Math.max(0, Math.floor(+d.sampleDay.n || 0)) } } : {}),
      // 情報屋：読める情報（ID → 読める期限）、弱体の御札（次のボス戦で使う）、挑戦状（枚数）と、その週に買った枚数
      infoBuy: Object.fromEntries(Object.entries(d.infoBuy || {}).filter(([k, v]) => /^[\w-]{1,40}$/.test(k) && +v > Date.now()).map(([k, v]) => [k, +v])),
      ...(d.charm && (d.charm.hard || d.charm.ex || d.charm.kyoku) ? { charm: { ...(d.charm.hard ? { hard: true } : {}), ...(d.charm.ex ? { ex: true } : {}), ...(d.charm.kyoku ? { kyoku: true } : {}) } } : {}),
      btk: { hard: Math.max(0, Math.floor(+(d.btk && d.btk.hard) || 0)), ex: Math.max(0, Math.floor(+(d.btk && d.btk.ex) || 0)), kyoku: Math.max(0, Math.floor(+(d.btk && d.btk.kyoku) || 0)) },
      ...(d.btkWeek && /^\d{4}-\d{2}-\d{2}$/.test(d.btkWeek.w) ? { btkWeek: { w: d.btkWeek.w, hard: Math.max(0, Math.floor(+d.btkWeek.hard || 0)), ex: Math.max(0, Math.floor(+d.btkWeek.ex || 0)), kyoku: Math.max(0, Math.floor(+d.btkWeek.kyoku || 0)) } } : {}),
      // スキン（js/skins.js）：買った品・付けている品・光らせるカード（1＝光らせる、0＝買ったが外している）・店員
      skins: Array.isArray(d.skins) ? [...new Set(d.skins.filter(x => /^[\w-]{1,40}$/.test(x)))] : [],
      equip: Object.fromEntries(Object.entries(d.equip || {}).filter(([k, v]) => /^\w{1,12}$/.test(k) && /^[\w-]{1,40}$/.test(v))),
      // 魔光加工：カードごとに、買った光（u＝UR風、l＝レジェンド風）と付けている光（on）。昔の holo（1/0）はレジェンド風として引き継ぐ
      mako: (() => { const o = {};
        Object.entries(d.holo || {}).forEach(([k, v]) => { if (/^[\w-]{1,40}$/.test(k) && (v === 0 || v === 1)) o[k] = { l: 1, on: v === 1 ? "l" : "" }; });
        Object.entries(d.mako || {}).forEach(([k, v]) => { if (!/^[\w-]{1,40}$/.test(k) || !v || typeof v !== "object") return;
          const x = { ...(v.u ? { u: 1 } : {}), ...(v.l ? { l: 1 } : {}) }; if (!x.u && !x.l) return; x.on = (v.on === "u" && x.u) || (v.on === "l" && x.l) ? v.on : ""; o[k] = x; });
        return o; })(),
      // 別イラスト：カードごとに、使っている別イラストのスキン（なければ元の絵）
      alt: Object.fromEntries(Object.entries(d.alt || {}).filter(([k, v]) => /^[\w-]{1,40}$/.test(k) && /^[\w-]{1,40}$/.test(v))),
      ...(typeof d.keeper === "string" && /^[\w-]{1,40}$/.test(d.keeper) ? { keeper: d.keeper } : {}),
      // 称号・スタンプ・アイコン（js/titles.js）：通算の記録、手に入れた称号、付けている称号、持っていくスタンプ、買ったスタンプ、お気に入りと最近使ったアイコン
      st: (() => { const o = {}; Object.entries(d.st || {}).forEach(([k, v]) => { if (!/^\w{1,20}$/.test(k)) return; if (v && typeof v === "object") { const m = {}; Object.entries(v).forEach(([a, b]) => { if (/^\w{1,20}$/.test(a) && +b > 0) m[a] = Math.floor(+b); }); o[k] = m; } else if (+v > 0) o[k] = Math.floor(+v); }); return o; })(),
      titles: Array.isArray(d.titles) ? [...new Set(d.titles.filter(x => /^[\w-]{1,40}$/.test(x)))] : [],
      ...(typeof d.title === "string" && /^[\w-]{1,40}$/.test(d.title) ? { title: d.title } : {}),
      ...(Array.isArray(d.stampSet) ? { stampSet: d.stampSet.filter(x => /^[\w-]{1,40}$/.test(x)).slice(0, 6) } : {}),
      ...(Array.isArray(d.stampOwn) ? { stampOwn: d.stampOwn.filter(x => /^[\w-]{1,40}$/.test(x)) } : {}),
      ...(Array.isArray(d.iconFav) ? { iconFav: d.iconFav.filter(x => /^[\w-]{1,40}$/.test(x)).slice(0, 30) } : {}),
      // お気に入りのカード（カード一覧・デッキ編成の絞り込み、ホームの飾り棚）と、飾り棚に回すカード（fav＝お気に入りだけ）
      ...(Array.isArray(d.favNames) ? { favNames: [0, 1, 2].map(i => String(d.favNames[i] || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 10)) } : {}),
      ...Object.fromEntries(["cardFav", "cardFav2", "cardFav3"].filter(k => Array.isArray(d[k])).map(k => [k, [...new Set(d[k].filter(x => /^[\w-]{1,40}$/.test(x)))].slice(0, 400)])),
      ...(d.scMode === "fav" ? { scMode: "fav" } : {}),
      // 選定戦：挑戦中の記録（st＝pick/play、r＝何回目、deck、offer＝今の候補、w/l＝勝ち・負け、fight＝対戦中）・最高の勝ち数・挑んだ回数
      ...(d.sen && typeof d.sen === "object" && ["pick", "play"].includes(d.sen.st) ? { sen: { st: d.sen.st, r: Math.max(0, Math.floor(+d.sen.r || 0)),
        deck: Object.fromEntries(Object.entries(d.sen.deck || {}).filter(([k, v]) => /^[\w-]{1,40}$/.test(k) && +v > 0).map(([k, v]) => [k, Math.min(3, Math.floor(+v))])),
        ...(Array.isArray(d.sen.offer) ? { offer: d.sen.offer.slice(0, 2).map(a => (Array.isArray(a) ? a : Object.values(a || {})).filter(x => /^[\w-]{1,40}$/.test(x)).slice(0, 3)) } : {}),
        w: Math.max(0, Math.floor(+d.sen.w || 0)), l: Math.max(0, Math.floor(+d.sen.l || 0)), ...(d.sen.fight ? { fight: 1 } : {}) } } : {}),
      ...(+d.senBest > 0 ? { senBest: Math.floor(+d.senBest) } : {}), ...(+d.senRuns > 0 ? { senRuns: Math.floor(+d.senRuns) } : {}),
      // 境界の塔（js/tower.js）：今週（wk＝月曜の日付 YYYYMMDD）に登りきった階・挑んだ回数・これまでの最高到達（12-03：ここに無くて開くたびに消えていた）
      ...(d.tower && typeof d.tower === "object" ? (() => { const t = d.tower, cl = v => Math.max(0, Math.min(30, Math.floor(+v || 0))), wk = /^\d{8}$/.test(t.wk || "") ? t.wk : "";
        const best = Math.max(cl(t.best), wk ? cl(t.f) : 0);
        return wk || best ? { tower: { ...(wk ? { wk, f: cl(t.f), tries: Math.max(0, Math.floor(+t.tries || 0)) } : {}), best } } : {}; })() : {}),
      ...(Array.isArray(d.iconRecent) ? { iconRecent: d.iconRecent.filter(x => /^[\w-]{1,40}$/.test(x)).slice(0, 12) } : {}),
      // アリーナ：報酬を受け取った回（sid の一覧。古いものから消す）
      ...(Array.isArray(d.arenaGot) ? { arenaGot: d.arenaGot.filter(x => typeof x === "string" && x.length <= 24).slice(-40) } : {}),
      // 友達との対戦でGを受け取った回数（1日ごと）
      ...(d.onlDay && /^\d{4}-\d{2}-\d{2}$/.test(d.onlDay.d) ? { onlDay: { d: d.onlDay.d, n: Math.max(0, Math.floor(+d.onlDay.n || 0)) } } : {}),
      // 隠しボス：最後に会ってから上級で勝った回数（天井用）と、次の上級戦でボスが出るか
      bossPity: Math.max(0, Math.floor(+d.bossPity || 0)),
      ...(d.bossNext ? { bossNext: true } : {}),
      bossPityEx: Math.max(0, Math.floor(+d.bossPityEx || 0)),   // 超級の隠しボス（黄泉丸）
      ...(d.bossNextEx ? { bossNextEx: true } : {}),
      bossPityKy: Math.max(0, Math.floor(+d.bossPityKy || 0)),   // 極級の隠しボス（アルビオン）
      ...(d.bossNextKy ? { bossNextKy: true } : {}),
      // パック券を魔石と交換した数（その日の分。1日の上限 CONFIG.TICKET_DAY。11-30）
      ...(d.tkDay && /^\d{4}-\d{2}-\d{2}$/.test(d.tkDay.d) ? { tkDay: { d: d.tkDay.d, n: Math.max(0, Math.floor(+d.tkDay.n || 0)) } } : {}),
      // パックの開封履歴（直近100パック）{ t: 時刻, p: パックID, c: [カードID] }
      packLog: (Array.isArray(d.packLog) ? d.packLog : Object.values(d.packLog || {})).filter(e => e && Array.isArray(e.c)).slice(-100).map(e => ({ t: +e.t || 0, p: String(e.p || ""), c: e.c.map(String).slice(0, 10) })),
      // CPU戦の連勝数（強さごと）と、終わっていないCPU戦の強さ（途中でやめたら連勝が途切れる）
      streak: Object.fromEntries(STREAK_LEVELS.map(k => [k, Math.max(0, Math.floor(+(d.streak || {})[k] || 0))])),
      ...(STREAK_LEVELS.includes(d.streakLive) ? { streakLive: d.streakLive } : {})
    };
  },

  async create() {
    const code = Array.from({ length: 16 }, () => ACCT_CHARS[Math.floor(Math.random() * ACCT_CHARS.length)]).join("");
    const starter = PRESETS.find(p => p.id === CONFIG.STARTER_DECK) || PRESETS[0];
    const cards = starter ? { ...starter.cards } : {};
    const decks = starter ? [{ id: "d-starter", name: starter.name, cards: { ...starter.cards } }] : [];
    this.code = code;
    this.data = { gold: CONFIG.STARTING_GOLD, cards, decks, created: Date.now(), fr: "name" };
    this.isNew = true;
    this.status = "ready";
    try { localStorage.setItem(this.key(), code); } catch {}
    try { localStorage.setItem(DECK_SEL_KEY, "d-starter"); } catch {}
    await this.saveNow();
    this.watch();
  },

  writeCache() { try { localStorage.setItem(this.cacheKey(), JSON.stringify(this.data)); } catch {} },
  /* ---------- 通信が切れたとき・オフラインで始めたとき（2026-11-14） ----------
     ・サーバーへの保存は rev（何回目の保存か）で数えている。保存が届くたびに rev が1増える
     ・端末の控え（cache）の rev がサーバーと同じなのに中身が違う → 届かなかった変更が端末に残っている → それを保存する
     ・サーバーの rev の方が大きい → 別の端末で遊んだ → サーバーを使う（端末の変更は捨てる） */
  stable(v) { return JSON.stringify(v, (k, x) => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x); },
  prune(v) {
    if (Array.isArray(v)) { const a = v.map(x => this.prune(x)).filter(x => x !== undefined); return a.length ? a : undefined; }
    if (v && typeof v === "object") { const o = {}; Object.entries(v).forEach(([k, x]) => { const y = this.prune(x); if (y !== undefined) o[k] = y; }); return Object.keys(o).length ? o : undefined; }
    return v === null ? undefined : v;
  },
  unsaved(cache, server) {
    if (!cache || !server) return false;
    try {
      // サーバーは空の {} や [] を保存しない（クエストの入れ物など）。両方から落としてから比べる。
      // 前は控えにだけ空の入れ物が残って、保存が届いていても毎回「保存できていなかった分を保存しました」が出ていた（12-03）
      const c = this.prune(this.fix(JSON.parse(JSON.stringify(cache)))), s = this.prune(this.fix(JSON.parse(JSON.stringify(server))));
      return (+c.rev || 0) === (+s.rev || 0) && this.stable(c) !== this.stable(s);
    } catch (e) { return false; }
  },
  /* オフラインで始めたら、通信が戻ったときにつなぎ直す（そのまま遊び続けていてよい） */
  retryLater() {
    if (this.retryOn) return; this.retryOn = true;
    const tryNow = async () => {
      if (this.status !== "offline" || this.retrying) return;
      this.retrying = true;
      try {
        await Promise.race([Net.init(), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 10000))]);
        const d = await Promise.race([Net.get(this.path(this.code)), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 10000))]);
        if (this.status !== "offline") return;
        if (d && (+d.rev || 0) > (+this.data.rev || 0)) {
          this.data = this.fix(d); this.status = "ready"; this.writeCache();
          if (typeof toast === "function") toast("通信が戻りました。別の端末で遊んだ新しいデータを読み込みました（オフラインの間の変更は保存されていません）");
          if (typeof this.onReload === "function") this.onReload();
        } else {
          this.status = "ready";
          const ok = await this.saveNow();
          if (typeof toast === "function") toast(ok ? "通信が戻りました。オフラインの間に手に入れたものを保存しました" : "通信が戻りました");
        }
        this.watch(); this.watchNet(); NetBanner.update();
      } catch (e) { /* まだつながらない。次の機会に */ }
      finally { this.retrying = false; }
    };
    this.retryNow = tryNow;
    window.addEventListener("online", () => setTimeout(tryNow, 1500));
    setInterval(tryNow, 30000);
  },
  /* 遊んでいる途中で通信が切れたかを見張る（切れている間は画面の上に知らせる） */
  watchNet() {
    if (this.netOn || !Net.onConnected) return; this.netOn = true;
    try { Net.onConnected(v => { this.connected = v; NetBanner.update(); }); } catch (e) {}
  },
  save() {
    if (this.status === "free" || !this.data) return;
    this.writeCache();
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => { this.saveTimer = null; this.saveNow(); }, 300);
  },
  /* 保存は順番に1つずつ。サーバーのデータが、こちらが読み込んだときより新しければ（別の端末・別の画面で
     遊んだあと）上書きせずに、サーバーのデータを読み込み直す。オフラインの間はサーバーに書かない */
  saveNow() {
    if (this.status === "free" || !this.data || !this.code) return Promise.resolve(false);
    this.writeCache();
    if (this.status === "offline") return Promise.resolve(false);
    // 保存中の数を数える（保存が届くまでのあいだは、見張りがサーバーの値で読み込み直さないように）
    this.inflight = (this.inflight || 0) + 1;
    this.saving = (this.saving || Promise.resolve()).then(() => this.saveOnce()).catch(e => { console.error(e); return false; })
      .finally(() => { this.inflight = Math.max(0, (this.inflight || 1) - 1); });
    return this.saving;
  },
  async saveOnce() {
    if (!this.data) return false;
    const base = this.data.rev || 0;
    const next = JSON.parse(JSON.stringify({ ...this.data, rev: base + 1 }));
    const r = await Net.tx(this.path(this.code), cur => (cur && (+cur.rev || 0) !== base ? undefined : next));
    if (r.committed) { this.data.rev = Math.max(this.data.rev || 0, base + 1); this.wroteRev = Math.max(this.wroteRev || 0, base + 1); this.writeCache(); return true; }
    if (r.val) {
      this.data = this.fix(r.val); this.writeCache();
      if (typeof toast === "function") toast("別の端末（または別の画面）で遊んだ新しいデータを読み込みました。直前の変更は保存されていません");
      if (typeof this.onReload === "function") this.onReload();
    }
    return false;
  },
  /* サーバーのデータが新しくなったら（別の端末で遊んだ）、こちらも読み込み直す */
  watch() {
    if (this.unwatch || !this.code) return;
    try {
      this.unwatch = Net.on(this.path(this.code), v => {
        // 自分の保存が届いたときの知らせでは読み込み直さない。
        // 前は、保存が届くまでのあいだに変えたこと（ボスの乱入を消した、など）が、届いた古い中身で上書きされて消えていた
        // （超級のボスに何度でも挑めた不具合の原因。2026-11-18）
        if (!v || !this.data || this.saveTimer || this.inflight) return;
        if ((+v.rev || 0) > (this.data.rev || 0) && (+v.rev || 0) > (this.wroteRev || 0)) { this.data = this.fix(v); this.writeCache(); if (typeof this.onReload === "function") this.onReload(); }
      });
    } catch (e) { console.error(e); }
  },

  /* ---------- CPU戦の連勝 ---------- */
  streakOn() { return !!this.data && this.status !== "free" && this.status !== "none"; },
  streak(level) { return (this.streakOn() && this.data.streak && this.data.streak[level]) || 0; },
  // 次に勝ったときのボーナス（%）。1勝目は0%、2連勝目から STREAK_STEP% ずつ、最大 STREAK_MAX%
  streakBonus(wins) { return Math.max(0, Math.min(CONFIG.STREAK_MAX || 0, (CONFIG.STREAK_STEP || 0) * (wins - 1))); },
  // CPU戦を始めた。前の試合が終わらないまま（途中でやめた・閉じた）なら、その強さの連勝を0にする
  streakStart(level) {
    if (!this.streakOn()) return;
    this.streakAbandon(false);
    this.data.streakLive = level;
    this.save();
  },
  // 終わっていないCPU戦があれば、負けと同じ扱いで連勝を0にする
  streakAbandon(save = true) {
    if (!this.streakOn() || !this.data.streakLive) return;
    const lv = this.data.streakLive;
    delete this.data.streakLive;
    if (this.data.streak) this.data.streak[lv] = 0;
    if (save) this.save();
  },
  // 決着。勝てば連勝+1、負け・引き分けは0。戻り値は { wins: 今の連勝数, prev: 決着前の連勝数 }
  streakEnd(level, win) {
    if (!this.streakOn()) return { wins: 0, prev: 0 };
    delete this.data.streakLive;
    const st = this.data.streak || (this.data.streak = {});
    const prev = st[level] || 0;
    st[level] = win ? prev + 1 : 0;
    return { wins: st[level], prev };
  },

  // Gとカードは大事なので、すぐに保存する
  addGold(n) { if (!this.data || this.status === "free") return; this.data.gold = Math.max(0, this.gold + n); this.saveNow(); },
  addCards(ids) { if (!this.data) return; ids.forEach(id => { this.data.cards[id] = (this.data.cards[id] || 0) + 1; }); this.saveNow(); },
  decks() {
    if (this.status === "none") { const st = PRESETS.find(p => p.id === CONFIG.STARTER_DECK); return st ? [{ id: "d-starter", name: st.name, cards: { ...st.cards } }] : []; }
    return this.data ? this.data.decks : [];
  },
  setDecks(list) { if (!this.data) return false; this.data.decks = list; this.save(); return true; },

  /* 別の端末のコードを読み込む */
  async loadCode(input) {
    const code = this.normCode(input);
    if (code.length !== 16) return { ok: false, msg: "コードは16文字です（ハイフンは入れなくても大丈夫です）。" };
    if (code === this.code) return { ok: false, msg: "今使っているコードと同じです。" };
    try { await Net.init(); } catch { return { ok: false, msg: "サーバーに接続できませんでした。" }; }
    let d = null;
    try { d = await Net.get(this.path(code)); } catch { return { ok: false, msg: "読み込みに失敗しました。" }; }
    if (!d) return { ok: false, msg: "そのコードのデータは見つかりませんでした。シーズンが変わったか、コードが違います。" };
    if (this.unwatch) { this.unwatch(); this.unwatch = null; }
    this.remember();   // 今のアカウントを一覧に残す（あとで戻れるように）
    this.code = code; this.data = this.fix(d); this.status = "ready"; this.isNew = false; this.remember();
    try { localStorage.setItem(this.key(), code); localStorage.removeItem(DECK_SEL_KEY); } catch {}
    this.writeCache();
    this.watch();
    return { ok: true };
  },

  /* ---------- 画面 ---------- */
  showWelcome() {
    openOverlay(`<div class="panel">
      <h2 class="title sm">ようこそ、召喚士</h2>
      <p class="lead">スターターデッキ一式と、パック${Math.max(1, Math.floor(CONFIG.STARTING_GOLD / ((PACKS[0] && PACKS[0].price) || 100)))}個分のG（${CONFIG.STARTING_GOLD}G）を配りました。CPUや友達に勝つとGがもらえ、Gでパックを開けられます。</p>
      ${this.codeBoxHTML()}
      <p class="lead small">このコードは、機種変更やブラウザのデータが消えたときに、カードを取り戻すための鍵です。<b>スクリーンショットかメモで必ず控えてください。</b>他の人には教えないでください。</p>
      <button type="button" class="btn primary" data-act="welcomeOk">控えました</button>
    </div>`, "start", true);
  },

  codeBoxHTML() {
    return `<div class="codebox"><span class="codelabel">引き継ぎコード</span><b class="acode">${esc(this.fmt(this.code))}</b>
      <button type="button" class="btn sm" data-act="acctCopy">コピー</button></div>`;
  },

  showScreen(msg) {
    const st = { ready: "", offline: "（オフライン：手に入れたものはこの端末に残り、通信が戻ると自動で保存されます）", none: "", free: "" }[this.status] || "";
    openOverlay(`<div class="panel">
      <div class="topbar"><button type="button" class="btn sm" data-act="back">← 戻る</button><b>アカウント</b></div>
      ${this.status === "free" ? `<p class="lead">試遊モードでは、すべてのカードを使えます。アカウントは使いません。</p>`
        : !this.code ? `<p class="lead">サーバーに接続できないため、アカウントを読み込めませんでした。通信状態を確認して、開き直してください。</p>`
        : `${this.codeBoxHTML()}
           <p class="lead small">所持G：<b>${this.gold}G</b> ・ 所持カード：<b>${Object.values(this.data.cards).reduce((a, b) => a + b, 0)}</b>枚${st}</p>
           <p class="lead small">機種変更のときは、新しい端末でこのコードを入力してください。他の人には教えないでください。</p>`}
      <div id="acct-sw"></div>
      ${this.status === "free" ? "" : `
      <h3 class="sec">別の端末のデータを読み込む</h3>
      <p class="lead small">今のデータから、入力したコードのデータに切り替わります。今のコードを控えていないと、今のデータには戻れません。</p>
      <div class="joinrow"><input class="otxt" id="acct-in" placeholder="XXXX-XXXX-XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false">
        <button type="button" class="btn primary" data-act="acctLoad">読み込む</button></div>`}
      <p class="onl-msg" id="acct-msg" role="status">${msg ? esc(msg) : ""}</p>
      <p class="datainfo">シーズン：${esc(CONFIG.SEASON)}</p>
    </div>`, null, true);
    this.markAdmins();
  },

  /* この端末のアカウント（切り替え） */
  switchHTML() {
    const L = this.savedList();
    return `<h3 class="sec">この端末のアカウント</h3>
      <p class="lead small">押すと切り替えて読み込み直します。カードやGはアカウントごとに別々です（音量などの設定はこの端末で共通）。</p>
      <div class="acct-list">${L.map(x => { const cur = x.code === this.code;
        return `<div class="acct-row ${cur ? "cur" : ""}"><span class="acct-nm"><b>${esc(x.name || "名前なし")}</b><small>${esc(this.maskCode(x.code))}</small><i class="adm-tag" data-admchk="${esc(x.code)}" hidden>運営</i></span>
          ${cur ? `<span class="acct-now">使用中</span>` : `<button type="button" class="btn sm primary" data-act="acctSwitch" data-code="${esc(x.code)}">切り替える</button><button type="button" class="btn sm" data-act="acctForget" data-code="${esc(x.code)}" aria-label="一覧から外す">外す</button>`}</div>`; }).join("")}</div>`;
  },
  // 切り替えは、運営用アカウントを読み込んだことがある端末（＝オーナーの端末）だけに出す（12-05 オーナー：みんなには要らない）。
  // 一覧の中に運営用のコードがあれば、切り替えの欄を出して「運営」の印を付ける
  async markAdmins() {
    const box = document.getElementById("acct-sw"), L = this.savedList();
    if (!box || !this.code || this.status === "free" || L.length < 2 || !(CONFIG.ADMINS || []).length) return;
    const adm = new Set();
    for (const x of L) { try { if (CONFIG.ADMINS.includes(await adminHash(x.code))) adm.add(x.code); } catch {} }
    if (!adm.size || !document.body.contains(box)) return;
    box.innerHTML = this.switchHTML();
    box.querySelectorAll("[data-admchk]").forEach(el => { el.hidden = !adm.has(el.dataset.admchk); });
  },

  /* ---------- プレイヤーアイコン ---------- */
  // アイコンにできるカード：持っているキャラカードのうち、絵があるもの（試遊は全部・接続できないときはスターター）
  iconChoices() {
    const ok = c => c && c.type === "char" && c.art && c.limit > 0;
    // スキンで買った限定アイコン（ボスの顔など）も選べる
    const extra = typeof Skins !== "undefined" ? SKINS.filter(s => s.kind === "icon" && s.card && Skins.owned(s)).map(s => DEF[s.card]).filter(c => c && c.art) : [];
    return [...this.iconSpecial(), ...[...extra, ...CARDS.filter(c => ok(c) && (this.status === "free" || this.owned(c.id) > 0))]
      .sort((a, b) => RARITY_ORDER.indexOf(b.rarity) - RARITY_ORDER.indexOf(a.rarity) || b.cost - a.cost)];
  },
  // 特別なアイコン：持っているパラレル・ショップの別イラスト（11-30）。カードの形にして返す（id はスキンの ID、sp：true、para：パラレル）
  iconSpecial() {
    if (typeof Skins === "undefined" || this.status === "free") return [];
    return SKINS.filter(s => iconSkin(s.id) && Skins.owned(s)).map(s => ({ ...DEF[s.card], id: s.id, art: s.art, name: DEF[s.card].name, sp: true, para: Skins.isPara(s) }))
      .sort((a, b) => b.para - a.para || RARITY_ORDER.indexOf(b.rarity) - RARITY_ORDER.indexOf(a.rarity));
  },
  // 今のアイコン（選んでいない・もう持っていないときは null ＝ デッキでいちばんレアなキャラ）
  icon() {
    const id = this.data && this.data.icon;
    return id && this.iconChoices().some(c => c.id === id) ? id : null;
  },
  setIcon(id) {
    if (!this.data) return;
    if (id) this.data.icon = id; else delete this.data.icon;
    this.save();
  },
  showIcons(from) {
    if (from) this.iconFrom = from;
    const list = this.iconChoices(), cur = this.icon();
    const total = CARDS.filter(c => c.type === "char" && c.art && c.limit > 0 && cardShown(c)).length;
    const back = this.iconFrom === "options" ? "options" : "optBack";
    openOverlay(`<div class="panel wide">
      <div class="topbar"><button type="button" class="btn sm" data-act="${back}">← 戻る</button><b>アイコン</b></div>
      <p class="lead small">持っているキャラの絵から選べます（${list.length} / ${total}種）。</p>
      <div class="iconpick">
        <button type="button" class="iconopt auto ${cur ? "" : "on"}" data-act="iconSet" data-id="" aria-label="おまかせ"><span class="iface">${DEFAULT_AVATAR_HTML}</span><small>おまかせ</small></button>
        ${list.map(c => `<button type="button" class="iconopt r-${c.rarity} ${cur === c.id ? "on" : ""}" data-act="iconSet" data-id="${esc(c.id)}" aria-label="${esc(c.name)}"><span class="iface">${iconImgHTML(c.id)}</span><small>${esc(c.name)}</small></button>`).join("")}
      </div>
      <p class="datainfo">「おまかせ」は、対戦では使うデッキでいちばんコストの高いキャラの絵になります。</p>
      <button type="button" class="btn" data-act="${back}">戻る</button>
    </div>`, this.iconFrom === "options" ? "options" : "start", true);
  },

  handleAct(act, el) {
    switch (act) {
      case "icons": this.showIcons(el && el.dataset.from); return true;
      case "iconSet": this.setIcon(el.dataset.id || null); Sound.play("click"); this.showIcons(); return true;
      case "welcomeOk": this.isNew = false; showStart(); return true;
      case "acctCopy":
        copyText(this.fmt(this.code)).then(ok => toast(ok ? "コピーしました" : "コピーできませんでした。手で控えてください"));
        return true;
      case "acctSwitch": {
        const code = el.dataset.code;
        if (!el.dataset.sure) { el.dataset.sure = "1"; el.textContent = "もう一度押すと切り替え"; return true; }   // 押し間違い防止：2回押し
        const m = $("#acct-msg"); if (m) m.textContent = "切り替えています…";
        this.switchTo(code).then(r => { if (!r.ok && m) m.textContent = r.msg; });
        return true;
      }
      case "acctForget": {
        if (!el.dataset.sure) { el.dataset.sure = "1"; el.textContent = "もう一度で外す"; return true; }   // アカウント自体は消えない（戻すにはコードを入れ直す）
        this.forget(el.dataset.code); this.showScreen("一覧から外しました"); return true;
      }
      case "acctLoad": {
        const v = $("#acct-in") ? $("#acct-in").value : "";
        const m = $("#acct-msg"); if (m) m.textContent = "読み込み中…";
        this.loadCode(v).then(r => r.ok ? this.showScreen("読み込みました") : (m && (m.textContent = r.msg)));
        return true;
      }
    }
    return false;
  }
};

/* アプリを閉じる・裏に回すときは、保存待ちを先に書き込む */
document.addEventListener("visibilitychange", () => { if (document.hidden && Account.saveTimer) { clearTimeout(Account.saveTimer); Account.saveTimer = null; Account.saveNow(); } });

/* 通信の知らせ：オフラインで始めた・遊んでいる途中で通信が切れた、のどちらかの間だけ画面の上に出す */
const NetBanner = {
  timer: 0,
  update() {
    clearTimeout(this.timer);
    const off = Account.status === "offline", cut = Account.status === "ready" && Account.connected === false;
    // つながった直後や一瞬の切断で点滅しないよう、切れてから3秒たって出す
    if (off || cut) this.timer = setTimeout(() => this.show(off), off ? 0 : 3000);
    else this.hide();
  },
  // 閉じると右上の小さな印だけになる（押すとまた開く）。「つなぎ直す」で今すぐ確かめる
  small: false,
  show(off) {
    let b = document.getElementById("netbanner");
    if (!b) {
      b = document.createElement("div"); b.id = "netbanner"; b.setAttribute("role", "status"); document.body.appendChild(b);
      b.addEventListener("click", e => {
        const a = e.target.closest("[data-nb]"); if (!a) return;
        if (a.dataset.nb === "close") { this.small = true; this.update(); }
        else if (a.dataset.nb === "open") { this.small = false; this.update(); }
        else if (a.dataset.nb === "retry") this.retry(a);
      });
    }
    this.off = off;
    b.classList.toggle("small", this.small);
    b.innerHTML = this.small
      ? `<button type="button" class="nb-pill" data-nb="open" aria-label="通信の知らせを開く">${off ? "オフライン" : "通信が切れています"}</button>`
      : `<div class="nb-text">${off
          ? "<b>オフライン</b>手に入れたカードやGはこの端末に残り、通信が戻ると自動で保存されます。オンライン対戦・シリアルコードは使えません"
          : "<b>通信が切れています</b>つながると自動で保存されます。保存されるまで、できればアプリを閉じないでください"}</div>
        <div class="nb-btns"><button type="button" class="nb-retry" data-nb="retry">つなぎ直す</button><button type="button" class="nb-x" data-nb="close" aria-label="小さくする">×</button></div>`;
    b.hidden = false;
  },
  async retry(btn) {
    if (btn) { btn.disabled = true; btn.textContent = "確かめています…"; }
    try {
      if (this.off && Account.retryNow) await Account.retryNow();
      else if (window.firebase && firebase.database) { firebase.database().goOffline(); firebase.database().goOnline(); await new Promise(r => setTimeout(r, 2500)); }
    } catch (e) {}
    const still = Account.status === "offline" || (Account.status === "ready" && Account.connected === false);
    if (still && typeof toast === "function") toast("まだつながりません。電波のよい場所で、もう一度試してください");
    this.update();
  },
  hide() { const b = document.getElementById("netbanner"); if (b) b.hidden = true; }
};
