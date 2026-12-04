/* =========================================================
   対戦中の動きのある演出
   - 攻撃：キャラが相手に向かって飛び込み、ぶつかった瞬間にダメージが出て、元の位置に戻る
   - 相手がカードを使った：そのカードを画面の真ん中に大きく見せてから効果が出る
   - 召喚：場に出たキャラが上から降りてくる
   - 撃破：カードが砕けて消える
   - 直接攻撃：画面が揺れる
   - ターンの始め：「あなたのターン」「相手のターン」の帯
   ぶつかる瞬間まで盤面の描き直しとダメージ表示を待たせる（hold）ことで、順番どおりに見せる。
   ========================================================= */

/* 決め手の専用演出があるカード（id → 演出の種類） */
const FINISHERS = { "tk-j-tide": "tide", "f3-daikoushin": "march", "m3-shoukan": "song" };
/* 出すキャラを選んだあとに演出するカード */
const FINISH_AFTER = ["f3-daikoushin", "m3-shoukan"];

const Motion = {
  until: 0,
  queue: [],
  timer: null,
  renderPending: false,
  ret: null,
  seen: new Set(),
  seenGid: null,
  reduced: !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches),

  holding() { return Date.now() < this.until; },
  hold(ms) {
    this.until = Date.now() + ms;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.release(), ms);
  },
  release() {
    this.until = 0;
    while (this.queue.length) {
      const q = this.queue.shift();
      runFx(q[0], q[1], q[2]);
      if (this.holding()) return; // 次の演出が始まった。描き直しはその後
    }
    if (this.renderPending) { this.renderPending = false; render(); }
  },
  /* 演出が全部終わるまで待つ（CPUの行動の間に使う） */
  idle() {
    return new Promise(res => {
      const chk = () => (this.holding() || this.queue.length || this.renderPending ? setTimeout(chk, 50) : res());
      chk();
    });
  },
  /* 対局が変わったら演出の状態を捨てる */
  reset() {
    clearTimeout(this.timer);
    this.until = 0; this.queue = []; this.renderPending = false; this.ret = null; this.pendDraw = 0;
  },

  /* ---------- 攻撃 ----------
     12-04 作り直し：攻撃の重さを3段に分ける（攻撃力・レア度）。重いほど、ためが長く、ぶつかった所の光が大きい。光の色はキャラの世界の色。
     ぶつかった所の光は #fx に小さな板を重ねるだけ（画面全体に filter・transform はかけない＝軽く） */
  hit: null,
  HIT_COLOR: { myth: "#ffcf5a", fan: "#6ff0a8", mech: "#6cc4ff" },
  tierOf(u) {
    const c = u && DEF[u.id]; if (!c) return 1;
    if (["ur", "legend"].includes(c.rarity) || u.atk >= 7) return 3;
    return u.atk >= 4 ? 2 : 1;
  },
  lunge(fromSel, toSel) {
    const el = document.querySelector("#app " + fromSel), tg = document.querySelector("#app " + toSel);
    if (!el || !tg) return;
    const m = /data-uid="(\d+)"/.exec(fromSel), u = m && typeof findUnit === "function" ? findUnit(+m[1]) : null;
    const tier = this.tierOf(u), c = u && DEF[u.id];
    this.hit = { tier, color: (c && this.HIT_COLOR[c.world]) || "#ffd56a", t: Date.now() + 1400, from: fromSel };
    Sound.play("swing");
    if (this.reduced) return;
    const a = el.getBoundingClientRect(), b = tg.getBoundingClientRect();
    const dx = (b.left + b.width / 2 - (a.left + a.width / 2)) * 0.8;
    const dy = (b.top + b.height / 2 - (a.top + a.height / 2)) * 0.8;
    this.lift(el);
    const OUT = [0, 300, 360, 440][tier], back = [0, .07, .1, .15][tier], up = [0, 1.08, 1.13, 1.2][tier];
    el.animate([
      { transform: "none" },
      { transform: `translate(${-dx * back}px, ${-dy * back}px) scale(${up})`, offset: tier === 3 ? .55 : .4 },
      { transform: `translate(${dx}px, ${dy}px) scale(${up + .04}) rotate(${dx >= 0 ? 5 : -5}deg)` }
    ], { duration: OUT, easing: "cubic-bezier(.55,0,.85,.45)", fill: "forwards" });
    this.ret = { sel: fromSel, dx, dy, end: Date.now() + OUT + 260 + (tier === 3 ? 140 : 0) };
    this.hold(OUT);
  },
  /* ぶつかった所の光（ダメージを受けた所）。face：プレイヤーへの攻撃 */
  impact(r, face, el) {
    if (this.reduced || !r || !r.width) return;
    // 攻撃したキャラが受けた反撃のダメージには、攻撃の光をかけない（12-04 オーナー）。小さな輪だけ
    if (el && this.hit && Date.now() < this.hit.t && el.matches && el.matches(this.hit.from)) { this.spark(r); return; }
    const h = this.hit && Date.now() < this.hit.t ? this.hit : { tier: 1, color: "#ffd56a" };
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, L = $("#fx");
    const add = (cls, ms, st = {}) => { const e = document.createElement("i"); e.className = "hitfx " + cls; e.style.left = cx + "px"; e.style.top = cy + "px"; e.style.setProperty("--hc", h.color); Object.entries(st).forEach(([k, v]) => e.style.setProperty(k, v)); L.appendChild(e); setTimeout(() => e.remove(), ms); return e; };
    add("hf-ring", 460);
    if (h.tier >= 2) add("hf-slash", 400, { "--rot": `${-50 + Math.round(Math.random() * 30)}deg` });
    if (h.tier >= 3) { add("hf-burst", 620); add("hf-rays", 620); add("hf-ring big", 640); }
    // 火花（重いほど多く遠くへ）
    const n = [0, 5, 8, 12][h.tier], far = [0, 46, 66, 96][h.tier];
    for (let i = 0; i < n; i++) {
      const p = add("hf-p", 700), ang = (i / n) * Math.PI * 2 + Math.random() * .5, d = far * (.6 + Math.random() * .5);
      p.animate([{ transform: "translate(-50%,-50%) rotate(45deg) scale(1)", opacity: 1 },
        { transform: `translate(calc(-50% + ${Math.cos(ang) * d}px), calc(-50% + ${Math.sin(ang) * d}px)) rotate(45deg) scale(.2)`, opacity: 0 }],
        { duration: 420 + Math.random() * 200, easing: "cubic-bezier(.15,.8,.35,1)", fill: "forwards" });
    }
    // 重い攻撃：ぶつかった瞬間に少し止める（ヒットストップ）＋小さな揺れ
    if (h.tier >= 3) { this.hold(Math.max(this.until - Date.now(), 150)); if (!face) this.shake(.5); }
    if (face) this.shake(h.tier >= 3 ? 1.4 : h.tier >= 2 ? 1 : .7);
  },
  /* 他のカードより手前に出す */
  lift(el) {
    const slot = el.closest(".slot");
    if (slot) { slot.style.position = "relative"; slot.style.zIndex = "20"; }
  },

  /* ---------- 召喚：キャラが場に出たところを先に見せてから、登場時効果へ ---------- */
  land() {
    if (typeof Online !== "undefined" && MODE === "online" && Online.role === "guest") return;
    render();
    this.hold(this.reduced ? 150 : 480);
  },

  /* ---------- 相手が使ったカードを見せる ---------- */
  cast(id, pi) {
    if (pi === ME || !DEF[id]) return;
    const d = DEF[id];
    const w = document.createElement("div");
    w.className = "castshow";
    w.innerHTML = `<div class="castlabel">${esc(S && S.players[pi] ? S.players[pi].name : "相手")}が${d.type === "char" ? "召喚" : "使用"}</div>
      <div class="castcard">${cardHTML(d, { pi })}</div>`;
    $("#fx").appendChild(w);
    setTimeout(() => w.remove(), this.reduced ? 900 : 1250);
    this.hold(this.reduced ? 500 : 800);
  },

  /* ---------- UR・レジェンドのカットイン ----------
     斜めの帯が走り、カードの絵が大きく横切って、名前とレア度が出る。タップで飛ばせる */
  cutin(id, pi, label, o = {}) {
    let d = DEF[id]; if (!d) return;
    if (o.art) d = { ...d, art: o.art };   // パラレル：別イラストで出す
    const mine = pi === ME, ms = this.reduced ? 500 : 700;
    const old = document.getElementById("cutin"); if (old) old.remove();
    const w = document.createElement("div");
    w.id = "cutin";
    w.className = `cutin ${mine ? "mine" : "theirs"} r-${d.rarity} w-${d.world}${o.art ? " para" : ""}${this.reduced ? " reduced" : ""}`;
    const art = d.art ? `url('${esc(new URL(d.art, location.href).href)}')` : "none";
    w.innerHTML = `<div class="ci-band" style="--art:${art}">
        <div class="ci-pic">${d.art ? `<img src="${esc(d.art)}" alt="" draggable="false">` : `<span class="glyph">${esc(d.glyph || "？")}</span>`}</div>
        <div class="ci-text"><small>${o.art ? "★ PARALLEL ★" : d.rarity === "legend" ? "LEGEND" : "ULTRA RARE"}</small><b>${esc(d.name)}</b><span>${label ? esc(label) : `${esc(S && S.players[pi] ? S.players[pi].name : "")}が${d.type === "char" ? "召喚" : "使用"}`}</span></div>
      </div>`;
    // タップで飛ばしたときだけ、待っている演出をすぐ進める
    w.addEventListener("click", e => { e.stopPropagation(); if (!w.isConnected) return; w.remove(); clearTimeout(this.timer); this.release(); });
    // 絵が読み込めてから出す（読み込み前に出すと、絵が空のまま流れることがある）。待つのは最大0.25秒
    this.hold(ms + 250);
    const img = w.querySelector(".ci-pic img");
    let shown = false;
    const show = () => {
      if (shown) return; shown = true;
      document.body.appendChild(w);
      if (typeof Sound !== "undefined") { Sound.play("rare"); setTimeout(() => Sound.play("hit"), this.reduced ? 0 : 120); }
      setTimeout(() => w.remove(), ms);
      this.hold(ms);
    };
    if (img && img.decode) { img.decode().then(show, show); setTimeout(show, 250); } else show();
  },

  /* ---------- 決め手の専用演出（11-30）：満ち潮の夜・亡者の大行進・深淵の召喚歌。カットインの代わりに約2.8秒。タップで飛ばせる ---------- */
  finisher(id, pi) {
    const d = DEF[id], kind = FINISHERS[id]; if (!d || !kind) return this.cutin(id, pi);
    const mine = pi === ME, R = this.reduced, ms = R ? 700 : 2200;   // 11-30 オーナー「少し長い」で 2.8→2.2秒（css の --t と合わせる）
    const old = document.getElementById("finisher"); if (old) old.remove();
    const rnd = (a, b) => (a + Math.random() * (b - a)).toFixed(2);
    const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join("");
    const who = esc(S && S.players[pi] ? S.players[pi].name : "");
    const title = `<div class="fin-title"><small>${d.rarity === "legend" ? "LEGEND" : "ULTRA RARE"}</small><b>${esc(d.name)}</b><span>${who}の切り札</span></div>`;
    let html = "";
    if (kind === "tide") {
      const jelly = c => `<svg viewBox="0 0 40 60"><defs><radialGradient id="jg${c}" cx=".5" cy=".35" r=".6"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="var(--jc)"/><stop offset="1" stop-color="var(--jc)" stop-opacity=".15"/></radialGradient></defs>
        <ellipse cx="20" cy="16" rx="19" ry="16" fill="var(--jc)" opacity=".18"/><path d="M4 22 Q4 3 20 3 Q36 3 36 22 Q31 19 28 23 Q24 19 20 23 Q16 19 12 23 Q9 19 4 22Z" fill="url(#jg${c})"/>
        ${rep(5, k => `<path class="tt" style="--k:${k * .13}s" d="M${8 + k * 6} 22 q-3 9 0 18 q3 9 0 18" fill="none" stroke="var(--jc)" stroke-width="1.2" stroke-linecap="round" opacity=".75"/>`)}</svg>`;
      const wave = (k, col, amp) => `<svg class="wv wv${k}" viewBox="0 0 800 100" preserveAspectRatio="none"><path d="M0 ${50} ${rep(8, i => `Q${i * 100 + 25} ${50 - amp} ${i * 100 + 50} 50 T${i * 100 + 100} 50`)} V100 H0Z" fill="${col}"/></svg>`;
      html = `<div class="fin-sky"></div><div class="fin-stars">${rep(28, i => `<i style="left:${rnd(0, 100)}%;top:${rnd(0, 55)}%;--s:${rnd(1, 2.6)}px;--d:${rnd(0, 1.4)}s"></i>`)}</div>
        <div class="fin-moon"><b></b></div>
        <div class="fin-sea">${wave(1, "#0d3a6e", 18)}${wave(2, "#0a2c58", 26)}<div class="fin-road">${rep(14, i => `<i style="top:${(i * 7 + Math.random() * 3).toFixed(1)}%;--w:${(80 - i * 4.2 + Math.random() * 14).toFixed(0)}%;--d:${rnd(0, .8)}s"></i>`)}</div>
          <div class="fin-jellies">${rep(9, i => `<i style="left:${rnd(4, 90)}%;--jc:${["#7ff3ff", "#c79bff", "#ff9ed8"][i % 3]};--w:${rnd(26, 52)}px;--d:${rnd(0, .9)}s;--y:${rnd(18, 40)}vh">${jelly(i)}</i>`)}</div>
          ${wave(3, "#06203f", 34)}</div>
        <div class="fin-surge"><svg viewBox="0 0 400 600" preserveAspectRatio="none"><defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9eeeff" stop-opacity=".95"/><stop offset=".12" stop-color="#2f9be0" stop-opacity=".92"/><stop offset=".4" stop-color="#0c3f86"/><stop offset="1" stop-color="#03142f"/></linearGradient></defs><path d="M0 120 C50 60 95 30 150 58 C190 78 205 30 250 22 C300 14 340 66 400 44 V600 H0Z" fill="url(#sg)"/><path d="M0 120 C50 60 95 30 150 58 C190 78 205 30 250 22 C300 14 340 66 400 44" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" opacity=".35"/><path d="M0 120 C50 60 95 30 150 58 C190 78 205 30 250 22 C300 14 340 66 400 44" fill="none" stroke="#e8fdff" stroke-width="2.5" stroke-dasharray="14 9"/></svg><div class="fin-spray">${rep(12, i => `<i style="left:${rnd(0, 100)}%;--s:${rnd(4, 11)}px;--x:${rnd(-30, 30)}px;--h:${rnd(40, 140)}px;--d:${rnd(0, .25)}s"></i>`)}</div></div>${title}`;
    } else if (kind === "march") {
      // 亡者の兵の影（3種：槍の兵・三角帽の剣士・旗持ち）。後ろから光が当たったシルエットで、目だけ光る
      const legs = `<path class="lg lg1" d="M25 84 L23 116" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><path class="lg lg2" d="M35 84 L37 116" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>`;
      const cloak = `<path d="M19 24 Q30 19 41 24 L44 58 L46 88 L41 82 L38 90 L34 83 L30 91 L26 83 L22 90 L19 82 L14 88 L16 58Z" fill="currentColor"/>`;
      const eyes = (y) => `<circle cx="27" cy="${y}" r="1.8" class="eye"/><circle cx="33" cy="${y}" r="1.8" class="eye"/>`;
      const ghost = v => v === 0 ? `<svg viewBox="0 0 60 120">${legs}${cloak}<path d="M23 11 Q30 1 37 11 L39 24 Q30 28 21 24Z" fill="currentColor"/>${eyes(16)}<path d="M40 32 L48 44" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><path d="M49 2 L49 118" stroke="currentColor" stroke-width="2.4"/><path d="M49 -6 L53 6 L45 6Z" fill="currentColor"/></svg>`
        : v === 1 ? `<svg viewBox="0 0 60 120">${legs}${cloak}<circle cx="30" cy="18" r="7" fill="currentColor"/><path d="M15 13 L30 5 L45 13 L38 15 L22 15Z" fill="currentColor"/>${eyes(18)}<path d="M41 31 L47 20" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><path d="M46 22 Q60 8 55 -6" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/></svg>`
        : `<svg viewBox="0 0 60 120">${legs}${cloak}<path d="M23 11 Q30 1 37 11 L39 24 Q30 28 21 24Z" fill="currentColor"/>${eyes(16)}<path d="M40 32 L46 40" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><path d="M46 -4 L46 118" stroke="currentColor" stroke-width="2.4"/><path class="flag" d="M46 -2 L80 2 L72 8 L82 14 L70 16 L76 22 L46 24Z" fill="currentColor" opacity=".9"/><circle cx="4" cy="62" r="0" /></svg>`;
      const row = (k, n) => `<div class="fin-row r${k}">${rep(n, i => `<i style="--b:${rnd(0, .5)}s">${ghost((i * 2 + k) % 5 === 0 ? 2 : (i + k) % 2)}</i>`)}</div>`;
      html = `<div class="fin-sky"></div><div class="fin-moon"><b></b></div><div class="fin-fog f1"></div><svg class="fin-ship" viewBox="0 0 200 120"><path d="M10 88 L190 88 L172 108 L30 108Z" fill="currentColor"/><path d="M150 88 L196 70 L188 88Z" fill="currentColor"/>${[60, 100, 140].map((x, i) => `<path d="M${x} 88 L${x} ${18 + i * 6}" stroke="currentColor" stroke-width="3"/><path d="M${x - 24 + i * 2} ${28 + i * 6} L${x + 22} ${26 + i * 6} L${x + 18} ${48 + i * 6} L${x + 10} ${44 + i * 6} L${x + 4} ${54 + i * 6} L${x - 6} ${46 + i * 6} L${x - 20} ${52 + i * 6}Z" fill="currentColor" opacity=".8"/>`).join("")}</svg>
        ${row(1, 12)}<div class="fin-fog f2"></div>${row(2, 9)}${row(3, 6)}
        <div class="fin-wisps">${rep(10, i => `<i style="left:${rnd(0, 100)}%;top:${rnd(25, 90)}%;--d:${rnd(0, 1.5)}s;--s:${rnd(5, 12)}px"></i>`)}</div>
        <div class="fin-fog f3"></div><div class="fin-rush"></div>${title}`;
    } else {
      const ring = (k, r, n, glyph) => `<g class="rg rg${k}"><circle r="${r}" fill="none" stroke="currentColor" stroke-width="${k === 1 ? 2.2 : 1.2}"/>${rep(n, i => { const a = i * 360 / n; return glyph ? `<text transform="rotate(${a}) translate(0 ${-r + 9})" text-anchor="middle" font-size="9" fill="currentColor">${"ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃ"[i % 12]}</text>` : `<line transform="rotate(${a})" y1="${-r}" y2="${-r + 6}" stroke="currentColor" stroke-width="1.4"/>`; })}</g>`;
      html = `<div class="fin-sky"></div><div class="fin-dust">${rep(16, i => `<i style="left:${rnd(0, 100)}%;--d:${rnd(0, 2)}s;--s:${rnd(2, 4)}px"></i>`)}</div>
        <div class="fin-eye"><svg viewBox="0 0 200 90"><ellipse cx="100" cy="45" rx="100" ry="44" fill="#ff5a28" opacity=".14"/><path d="M5 45 Q100 -20 195 45 Q100 110 5 45Z" fill="#2a0f12" stroke="#ff6a3c" stroke-width="2"/><ellipse class="iris" cx="100" cy="45" rx="30" ry="30" fill="url(#eyeg)"/><ellipse cx="100" cy="45" rx="5" ry="26" fill="#120406"/><defs><radialGradient id="eyeg"><stop offset="0" stop-color="#ffe9a8"/><stop offset=".6" stop-color="#ff8a2a"/><stop offset="1" stop-color="#8a1d10"/></radialGradient></defs></svg></div>
        <div class="fin-circle"><svg viewBox="-110 -110 220 220">${ring(1, 100, 48, false)}${ring(2, 84, 24, true)}${ring(3, 62, 6, false)}<g class="rg rg4">${[-90, 90].map(o => `<polygon points="${rep(3, i => { const a = Math.PI / 180 * (o + 120 * i); return `${(60 * Math.cos(a)).toFixed(1)},${(60 * Math.sin(a)).toFixed(1)} `; })}" fill="none" stroke="currentColor" stroke-width="1.6"/>`).join("")}<circle r="30" fill="none" stroke="currentColor" stroke-width="1"/></g></svg></div>
        <div class="fin-waves">${rep(4, i => `<i style="--d:${(i * .32).toFixed(2)}s"></i>`)}</div>
        <div class="fin-notes">${rep(10, i => `<i style="--a:${i * 72}deg;--d:${rnd(0, 1.1)}s;--r:${rnd(70, 150)}px">${"♪♫♬♩"[i % 4]}</i>`)}</div>
        <div class="fin-pillar"></div><div class="fin-flash"></div>${title}`;
    }
    const w = document.createElement("div");
    w.id = "finisher";
    w.className = `finisher fin-${kind} ${mine ? "mine" : "theirs"}${R ? " reduced" : ""}`;
    w.innerHTML = html;
    w.addEventListener("click", e => { e.stopPropagation(); if (!w.isConnected) return; w.remove(); clearTimeout(this.timer); this.release(); });
    document.body.appendChild(w);
    if (typeof Sound !== "undefined") {
      const at = (t, n, l) => setTimeout(() => { if (w.isConnected) Sound.play(n, l); }, R ? 0 : t);
      if (kind === "tide") { at(0, "open"); at(710, "burst"); at(1610, "rare"); }
      else if (kind === "march") { at(0, "creak"); at(550, "go"); at(1100, "go"); at(1610, "burst"); }
      else { at(0, "open"); at(630, "rare"); at(1260, "burst"); }
    }
    setTimeout(() => w.remove(), ms);
    this.hold(ms);
  },

  /* ---------- ドロー：引いたカードが山札から手札の位置へ、表のまま飛んでくる（マリガンの配りと同じ動き） ---------- */
  pendDraw: 0,
  draw(pi) {
    if (pi !== ME) return;   // 相手の手札は見えないので、自分が引いたときだけ
    this.pendDraw++;
  },
  /* el（手札のカード）を山札の位置から飛ばしてくる */
  flyIn(el, delay = 0) {
    const pile = document.querySelector("#app .pile .pback") || document.querySelector("#app .pile");
    if (!pile || !el || this.reduced) return;
    const a = pile.getBoundingClientRect(), b = el.getBoundingClientRect();
    if (!a.width || !b.width) return;
    const dx = a.left + a.width / 2 - (b.left + b.width / 2), dy = a.top + a.height / 2 - (b.top + b.height / 2), k = a.width / b.width;
    el.animate([{ transform: `translate(${dx}px,${dy}px) scale(${k})`, opacity: 0 },
      { transform: `translate(${dx * .35}px,${dy * .35 - 24}px) scale(1.15)`, opacity: 1, offset: .55 },
      { transform: getComputedStyle(el).transform === "none" ? "none" : getComputedStyle(el).transform }],
      { duration: 300, delay, easing: "cubic-bezier(.3,.7,.3,1)", fill: "backwards" });
  },

  /* ---------- 撃破：砕けて消える ---------- */
  shatter(el) {
    const r = el.getBoundingClientRect();
    if (!r.width) return;
    const layer = $("#fx");
    const ghost = el.cloneNode(true);
    ghost.removeAttribute("data-uid");
    ghost.classList.add("ghostcard");
    Object.assign(ghost.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px" });
    layer.appendChild(ghost);
    if (!this.reduced) {
      ghost.animate([
        { transform: "none", opacity: 1, filter: "brightness(1.8)" },
        { transform: "translateY(10px) scale(.9) rotate(-6deg)", opacity: .8, filter: "grayscale(1) brightness(.9)", offset: .35 },
        { transform: "translateY(36px) scale(.6) rotate(10deg)", opacity: 0, filter: "grayscale(1) brightness(.5)" }
      ], { duration: 620, easing: "ease-in", fill: "forwards" });
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const color = getComputedStyle(el).getPropertyValue("--wc") || "#e7c873";
      for (let i = 0; i < 12; i++) {
        const p = document.createElement("i");
        p.className = "shard";
        const ang = (i / 12) * Math.PI * 2 + Math.random() * 0.4, dist = 40 + Math.random() * 46;
        Object.assign(p.style, { left: cx + "px", top: cy + "px", background: color });
        layer.appendChild(p);
        p.animate([
          { transform: "translate(-50%,-50%) rotate(45deg) scale(1)", opacity: 1 },
          { transform: `translate(calc(-50% + ${Math.cos(ang) * dist}px), calc(-50% + ${Math.sin(ang) * dist}px)) rotate(${200 + Math.random() * 300}deg) scale(.3)`, opacity: 0 }
        ], { duration: 520 + Math.random() * 200, easing: "cubic-bezier(.2,.7,.4,1)", fill: "forwards" });
        setTimeout(() => p.remove(), 800);
      }
    }
    setTimeout(() => ghost.remove(), 680);
  },

  /* ---------- ぶつかった所に光の輪 ---------- */
  spark(r) {
    if (this.reduced) return;
    const s = document.createElement("i");
    s.className = "spark";
    Object.assign(s.style, { left: r.left + r.width / 2 + "px", top: r.top + r.height / 2 + "px" });
    $("#fx").appendChild(s);
    setTimeout(() => s.remove(), 450);
  },

  /* ---------- 直接攻撃で画面が揺れる ---------- */
  shake(k = 1) {
    if (this.reduced) return;
    app.animate([
      { transform: "none" }, { transform: `translate(${-7 * k}px, ${3 * k}px)` }, { transform: `translate(${6 * k}px, ${-4 * k}px)` },
      { transform: `translate(${-4 * k}px, ${2 * k}px)` }, { transform: `translate(${3 * k}px, 0)` }, { transform: "none" }
    ], { duration: 300 + 40 * k, easing: "ease-out" });
  },

  /* ---------- ターンの始めの帯 ---------- */
  banner(mine) {
    const b = document.createElement("div");
    b.className = "turnbanner " + (mine ? "mine" : "theirs");
    b.innerHTML = `<span>${mine ? "あなたのターン" : "相手のターン"}</span>`;
    $("#fx").appendChild(b);
    setTimeout(() => b.remove(), 1300);
  },

  /* ---------- 描き直しの後：戻る動き・召喚の動き ---------- */
  afterRender() {
    if (!S) return;
    // 引いたカード（手札の最後に加わったもの）を山札から飛ばす
    if (this.pendDraw && S.phase === "play") {
      const n = this.pendDraw, len = S.players[ME].hand.length; this.pendDraw = 0;
      for (let k = 0; k < n; k++) {
        const el = document.querySelector(`#app .hand > [data-hand="${len - n + k}"]`);
        if (el) { this.flyIn(el, k * 120); if (typeof Sound !== "undefined") setTimeout(() => Sound.play("flip"), k * 120); }
      }
    }
    if (this.ret) {
      const r = this.ret; this.ret = null;
      const el = document.querySelector("#app " + r.sel);
      if (el && !this.reduced) {
        this.lift(el);
        const ms = Math.max(140, r.end - Date.now());
        el.animate([
          { transform: `translate(${r.dx * 0.85}px, ${r.dy * 0.85}px) scale(1.05)` },
          { transform: "none" }
        ], { duration: ms, easing: "cubic-bezier(.2,.8,.3,1)" }).finished
          .then(() => { const s = el.closest(".slot"); if (s) { s.style.zIndex = ""; s.style.position = ""; } }, () => {});
      }
    }
    if (S.gid !== this.seenGid) { this.seenGid = S.gid; this.seen = new Set(); }
    document.querySelectorAll("#app .field [data-uid]").forEach(el => {
      const uid = +el.dataset.uid;
      if (this.seen.has(uid)) return;
      this.seen.add(uid);
      if (this.reduced) return;
      el.animate([
        { transform: "translateY(-26px) scale(1.3)", opacity: 0, filter: "brightness(2.2)" },
        { transform: "translateY(2px) scale(.97)", opacity: 1, filter: "brightness(1.3)", offset: .7 },
        { transform: "none", opacity: 1, filter: "none" }
      ], { duration: 420, easing: "cubic-bezier(.3,.7,.4,1)" });
    });
  }
};

/* 省エネモード：ずっと動き続ける光・回転・降るカードを止める。攻撃などの1回きりの演出は、何が起きたか分かるようにそのまま残す（2026-11-12 オーナー：省きすぎ）。スマホが熱くなる・電池の減りが気になる人向け（2026-11-12） */
const Eco = {
  on: (() => { try { return localStorage.getItem("kyokai-eco") === "on"; } catch (e) { return false; } })(),
  apply() {
    document.documentElement.classList.toggle("eco", this.on);
  },
  toggle() { this.on = !this.on; try { localStorage.setItem("kyokai-eco", this.on ? "on" : "off"); } catch (e) {} this.apply(); }
};
Eco.apply();
