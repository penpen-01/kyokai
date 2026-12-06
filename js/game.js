/* =========================================================
   境界の召喚士 — 対戦画面（CPU戦・対人戦共通）
   カードとルールの数値は game-data.json（カード工房で作成）から読み込みます。

   視点：ME が自分のプレイヤー番号、OP が相手。CPU戦は常に ME=0。
   対人戦では部屋を作った人（ホスト）が 0 で、対戦処理もホストが行う。
   参加した人（ゲスト）は 1 で、操作をホストに送り、結果の盤面を受け取る。
   ========================================================= */

const CPU_DELAY = 800; // CPUの行動間隔（ミリ秒）。700→1000（2026-11-02 未明）→ オーナー「少し遅い」で 800

let CONFIG = { ...DEFAULT_CONFIG };
let CARDS = [];
let DEF = {};
let DATA_INFO = { updated: "", version: 0, draft: false };

const $ = s => document.querySelector(s);
const app = $("#app");
let S = null, busy = false;
let MODE = "cpu";          // "cpu" | "online"
let ME = 0, OP = 1;
let ui = { sel: null, mode: null };
let resultShown = false;
let overlayFrom = "start";

const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const opp = i => 1 - i;
const playerSel = pi => `[data-player="${pi}"]`;
const unitSel = uid => `[data-uid="${uid}"]`;
const cname = id => esc(DEF[id] ? DEF[id].name : "？");
const pname = pi => esc(S.players[pi].name);

function setPerspective(me) { ME = me; OP = 1 - me; }

/* ---------- データ読み込み ---------- */
async function loadCardData() {
  const wantDraft = new URLSearchParams(location.search).has("draft");
  let raw = null;
  if (wantDraft) {
    raw = readDraft();
    if (raw) DATA_INFO.draft = true;
  }
  if (!raw) raw = await fetchPublished();
  const data = normalizeData(raw);
  Preview.load();   // 運営の試し（なければ何もしない）
  CONFIG = data.config;
  CARDS = data.cards;
  DEF = Object.fromEntries(CARDS.map(c => [c.id, c]));
  DEF.coin = COIN_CARD;
  PRESETS = data.decks;
  PACKS = data.packs;
  SERIALS = data.serials;
  NEWS = data.news; MAIL = data.mail; LOGIN = data.login; PICKS = data.picks || []; QUESTS = data.quests || []; QUEST_DAILY = data.daily; QUEST_BEGIN = data.beginner; KEEPERS = data.keepers || []; INFO = data.info || [];
  if (typeof TITLES !== "undefined") { TITLES = data.titles || []; STAMPS = data.stamps || []; }
  if (typeof SKINS !== "undefined") SKINS = data.skins || [];
  if (typeof SEN !== "undefined") SEN = data.sen || { rewards: [], ban: [] };
  if (typeof ARENA !== "undefined") ARENA = data.arena || ARENA;
  if (typeof Tower !== "undefined" && data.tower) Tower.apply(data.tower);
  DATA_INFO.updated = data.updated;
  DATA_INFO.version = data.version;
}
const dataKey = () => `${DATA_INFO.version}-${DATA_INFO.updated}-${CARDS.length}`;
let SERIALS = []; // シリアルコード（ハッシュ）
let KEEPERS = [], INFO = [];   // ショップの店員・情報屋の情報（js/shop.js）
let NEWS = [], MAIL = [], LOGIN = [], PICKS = [], QUESTS = [], QUEST_DAILY = null, QUEST_BEGIN = null;   // QUESTS：期間限定クエスト（js/quest.js）   // お知らせ・メール（js/inbox.js）
let PRESETS = []; // サンプルデッキ（game-data.json の decks）

/* デッキ（{id: 枚数}）を、シャッフルした山札（idの並び）にする */
function buildPile(deck) {
  const pile = [];
  Object.entries(deck.cards).forEach(([id, n]) => { if (DEF[id]) for (let i = 0; i < n; i++) pile.push(id); });
  return shuffle(pile);
}

/* ---------- ゲーム進行（ここから下の処理は、CPU戦とホストだけが実行する） ----------
   流れ：じゃんけん（rps）→ 勝った人が先攻・後攻を選ぶ（choose）→ マリガン（mulligan）→ 対戦（play） */
/* ---------- 運営の試し（preview.json）----------
   お知らせ前の調整を、運営用アカウントの CPU 戦・練習だけで先に試す（2026-11-27 オーナー）。
   preview.json の cards（調整後のカード）を、対戦を始めるときだけ DEF に重ねる。対人戦に入るとき・対戦から戻るときは元に戻す */
const Preview = {
  data: null, orig: null,
  async load() { try { const r = await fetch(`preview.json?t=${Date.now()}`, { cache: "no-store" }); if (r.ok) this.data = await r.json(); } catch {} },
  usable() { return !!(this.data && Array.isArray(this.data.cards) && this.data.cards.length && typeof adminOn === "function" && adminOn()); },
  apply() {
    if (this.orig || !this.usable()) return false;
    this.orig = {};
    normalizeData({ cards: this.data.cards }).cards.forEach(c => {
      const cur = DEF[c.id]; if (!cur) return;
      this.orig[c.id] = JSON.parse(JSON.stringify(cur));
      Object.keys(cur).forEach(k => delete cur[k]); Object.assign(cur, this.orig[c.id], c, { art: c.art || this.orig[c.id].art });
    });
    return true;
  },
  revert() {
    if (!this.orig) return;
    Object.entries(this.orig).forEach(([id, o]) => { const cur = DEF[id]; if (!cur) return; Object.keys(cur).forEach(k => delete cur[k]); Object.assign(cur, o); });
    this.orig = null;
  }
};
function newGame(names, decks) {
  if (!SIM) { if (MODE === "online") Preview.revert(); else if (Preview.apply()) setTimeout(() => toast(`運営の試し：${(Preview.data && Preview.data.label) || "調整後のカード"}を当てています（運営用アカウントのCPU戦・練習だけ）`), 600); }
  if (!SIM && typeof Motion !== "undefined") Motion.reset();
  if (!SIM && typeof Finale !== "undefined") Finale.reset();   // 前の対戦の「負けで灰色」を残さない
  // 前の対戦の「指の操作中」「前回のじゃんけんの画面」「カードを投げている途中」を残さない（12-04：残ると新しい対戦のじゃんけんが描かれないことがあった）
  if (!SIM) { drag = null; press = null; renderDeferred = false; lastPreHTML = ""; lastPreKey = ""; lastDraftHTML = ""; if (typeof RK !== "undefined") { RK.busy = false; RK.pend = false; } }
  if (!SIM) preloadArts(decks.flatMap(d => Object.keys(d.cards || {})).concat(["tk-gear", "tk-foxfire", "tk-leaf", "tk-frog", "coin"]),
    decks.flatMap(d => Object.values(d.look || {}).map(v => v && v.a)));   // デッキに付いてくるパラレル・別イラストの絵（自分と相手）
  S = {
    gid: Math.random().toString(36).slice(2, 10),
    phase: "rps",
    players: [mkPlayer(names[0], decks[0]), mkPlayer(names[1], decks[1])],
    rps: { picks: [null, null], round: 1, last: null }, rpsWinner: null, first: null, mull: [null, null],
    decks: decks.map(d => ({ name: d.name, cards: d.cards, ...(d.icon ? { icon: d.icon } : {}), ...(d.key ? { key: d.key } : {}) })),
    turn: 0, turnNo: 0, over: false, winner: null, log: [], uidN: 0, seq: 0
  };
  ui = { sel: null, mode: null };
  busy = false;
  resultShown = false;
  S.log.push({ sep: true, msg: "対戦開始" });
  log(`${pname(0)}のデッキ：${esc(decks[0].name)} ／ ${pname(1)}のデッキ：${esc(decks[1].name)}`);
  render();
  if (MODE === "cpu") cpuPreGame();
}
function mkPlayer(name, deck) {
  const icon = iconOK(deck.icon) ? deck.icon : null;
  return { name, deckName: deck.name, deck: buildPile(deck), hp: CONFIG.PLAYER_HP, maxE: 0, e: 0, hand: [], field: [], ...(icon ? { icon } : {}), ...(typeof deck.title === "string" && deck.title ? { title: deck.title.slice(0, 12) } : {}), ...(typeof deck.sleeve === "string" ? { sleeve: deck.sleeve } : {}), ...(typeof deck.frame === "string" ? { frame: deck.frame } : {}), ...(deck.look && typeof deck.look === "object" && typeof Skins !== "undefined" && Object.keys(Skins.cleanLook(deck.look)).length ? { look: Skins.cleanLook(deck.look) } : {}) };
}

const RPS = { g: "グー", c: "チョキ", p: "パー" };
const RPS_WIN = { g: "c", c: "p", p: "g" };

function rpsPick(pi, hand) {
  if (!S || S.phase !== "rps" || !RPS[hand] || S.rps.picks[pi]) return false;
  S.rps.picks[pi] = hand;
  const [a, b] = S.rps.picks;
  if (a && b) {
    if (a === b) {
      S.rps.last = { hands: [a, b], winner: null };
      log(`じゃんけん：${pname(0)} ${RPS[a]}、${pname(1)} ${RPS[b]}。あいこ`);
      S.rps.picks = [null, null]; S.rps.round++;
    } else {
      const w = RPS_WIN[a] === b ? 0 : 1;
      S.rps.last = { hands: [a, b], winner: w };
      S.rpsWinner = w; S.phase = "choose";
      log(`じゃんけん：${pname(0)} ${RPS[a]}、${pname(1)} ${RPS[b]}。${pname(w)}の勝ち`);
    }
  }
  render();
  if (MODE === "cpu") cpuPreGame();
  return true;
}

function chooseOrder(pi, goFirst) {
  if (!S || S.phase !== "choose" || S.rpsWinner !== pi) return false;
  S.first = goFirst ? pi : opp(pi);
  log(`${pname(pi)}が${goFirst ? "先攻" : "後攻"}を選んだ。${pname(S.first)}の先攻です。`);
  for (let i = 0; i < CONFIG.START_HAND; i++) { draw(0, true); draw(1, true); }
  for (let i = 0; i < (CONFIG.SECOND_BONUS || 0); i++) draw(opp(S.first), true);
  // 後攻の人には「境界の欠片」（エナジー+1を1回だけ）を配る
  for (let i = 0; i < (CONFIG.SECOND_COIN || 0); i++) S.players[opp(S.first)].hand.push("coin");
  S.phase = "mulligan";
  render();
  if (MODE === "cpu") cpuPreGame();
  return true;
}

/* マリガン：最初の手札を全部山札に戻して引き直すか、1回だけ選べる */
function mulligan(pi, redraw) {
  if (!S || S.phase !== "mulligan" || S.mull[pi] != null) return false;
  const p = S.players[pi];
  if (redraw) {
    // 境界の欠片は山札に戻さず、手元に残す
    const coins = p.hand.filter(id => id === "coin");
    p.deck.push(...p.hand.filter(id => id !== "coin")); p.hand = coins; handReset(p);
    shuffle(p.deck);
    const k = CONFIG.START_HAND + (pi !== S.first ? (CONFIG.SECOND_BONUS || 0) : 0);
    for (let i = 0; i < k; i++) draw(pi, true);
  }
  S.mull[pi] = !!redraw;
  log(`${pname(pi)}は${redraw ? "手札を引き直した" : "手札をそのまま使う"}。`);
  if (S.mull[0] != null && S.mull[1] != null) {
    S.phase = "play";
    startTurn(S.first, true);
  } else {
    render();
    if (MODE === "cpu") cpuPreGame();
  }
  return true;
}

/* CPU の開始前の判断 */
function cpuPreGame() {
  if (!S || MODE !== "cpu") return;
  // チュートリアル：じゃんけんは必ずあなたの勝ち（あなたが出してから負ける手を出す）。マリガンはしない
  if (typeof Tut !== "undefined" && Tut.on()) {
    const g = S;
    if (S.phase === "rps" && S.rps.picks[0] && !S.rps.picks[1]) setTimeout(() => { if (S === g) rpsPick(1, RPS_WIN[S.rps.picks[0]]); }, 400);
    else if (S.phase === "mulligan" && S.mull[1] == null) mulligan(1, false);
    return;
  }
  if (S.phase === "rps" && !S.rps.picks[1]) {
    const g = S;
    setTimeout(() => { if (S === g) rpsPick(1, "gcp"[Math.floor(Math.random() * 3)]); }, 250);
  } else if (S.phase === "choose" && S.rpsWinner === 1) {
    const g = S;
    setTimeout(() => { if (S === g) chooseOrder(1, Math.random() < 0.5); }, 900);   // 後攻も強い（境界の欠片）ので、半々で選ぶ
  } else if (S.phase === "mulligan" && S.mull[1] == null) {
    const cheap = S.players[1].hand.filter(id => DEF[id].cost <= 3).length;
    mulligan(1, CPU_LEVEL !== "easy" && cheap < 2);
  }
}

/* priv を付けると、その番号のプレイヤーにだけ pmsg が見える（引いたカード名など） */
function log(msg, priv) {
  const e = { msg, who: S.turn };
  if (priv) { e.priv = priv.pi; e.pmsg = priv.msg; }
  S.log.push(e);
  const max = MODE === "online" ? 160 : 400;
  if (S.log.length > max) S.log.splice(0, S.log.length - max);
}
const logText = l => (l.priv != null && l.priv === ME ? l.pmsg : l.msg);

function draw(pi, silent) {
  const p = S.players[pi];
  // 12-03 オーナー：アルビオンは山札が尽きたら、ダメージを受ける前に墓地のカードを山札に戻して切り直し、手札が5枚まで引く（専用の演出）
  if (!p.deck.length && pi === 1 && S.boss && BOSSES[S.boss.lv] && BOSSES[S.boss.lv].recreate && !S.boss.recreating && (p.gy || []).some(id => DEF[id] && !DEF[id].token)) {
    S.boss.recreating = true;
    try {
      log(`白き創造主は、何度でも創り直す──`);
      gyToDeck(pi);
      if (!SIM) bossRecreateFx();
      const n = Math.max(1, 5 - p.hand.length);
      for (let i = 0; i < n && p.deck.length; i++) draw(pi, silent);
    } finally { S.boss.recreating = false; }
    return;
  }
  if (!p.deck.length) {
    if (CONFIG.FATIGUE > 0) {
      p.hp -= CONFIG.FATIGUE;
      log(`${pname(pi)}の山札切れ！${CONFIG.FATIGUE}ダメージ。`);
      fx(playerSel(pi), "-" + CONFIG.FATIGUE, "dmg");
    }
    return;
  }
  const id = p.deck.pop();
  if (p.hand.length >= CONFIG.HAND_MAX) {
    gyAdd(p, id);
    if (!silent) { log(`${pname(pi)}の手札があふれ、${cname(id)}は墓地へ。`); fx("reveal", id, `reveal:${pi}:手札があふれて墓地へ行ったカード`); }
    return;
  }
  p.hand.push(id);
  if (!silent && S.phase === "play") fx("draw", String(pi), "draw");   // 山札から手札へ飛ぶ（自分が引いたときだけ見せる。どのカードかは送らない）
  if (S.phase === "play") trigUnits(pi, "drawn");
  if (!silent) log(`${pname(pi)}はカードを1枚引いた。`, { pi, msg: `${pname(pi)}は${cname(id)}を引いた。` });
}

function startTurn(pi, skipDraw) {
  if (S.over) return;
  S.turn = pi; S.turnNo++;
  const p = S.players[pi];
  p.played = 0;
  p.maxE = Math.min(CONFIG.ENERGY_MAX, p.maxE + 1);
  p.e = p.maxE;
  returnFromVoid(pi);   // 亜空間のキャラは、元から場にいた扱いで戻る
  // 行動不能のキャラは、このターンだけ攻撃できない
  p.field.forEach(u => { if (u.mineKws) { u.kws = (u.kws || []).filter(k => !u.mineKws.includes(k)); delete u.mineKws; } });   // 「次の自分のターンの始めまで」の能力
  p.field.forEach(u => { u.swings = 0; u.thawed = false; if (u.frozen) { u.ready = false; u.frozen = false; u.thawed = true; } else u.ready = !kw(u, "noattack"); });
  // 特殊勝利：場にいるまま、自分のターンの始めを決めた回数むかえると勝ち
  for (const u of p.field) {
    if (u.wakeIn != null && !u.silenced) { u.wakeIn--; if (u.wakeIn <= 0) { u.wakeIn = null; (DEF[u.id].effects || []).filter(e => whenOf(e) === "wake").forEach(e => effect(pi, e, {}, u)); silenceUnit(u, true); if (!u.thawed) u.ready = true; log(`${cname(u.id)}が目覚めた（沈黙して不動が解けた）。このターンから攻撃できる。`); } else fx(unitSel(u.uid), `目覚めまで${u.wakeIn}`, "trig"); }
    if (u.winIn == null || u.silenced) continue;
    u.winIn--;
    if (u.winIn <= 0) { log(pi === 0 && S.boss && S.boss.phase === 1 ? `${cname(u.id)}の特殊勝利の力が発動した！` : `${cname(u.id)}の力で、${pname(pi)}の勝利！`); S.specialWin = pi; break; }
    log(`${cname(u.id)}：勝利まであと${u.winIn}回。`); fx(unitSel(u.uid), `勝利まで${u.winIn}`, "trig");
  }
  // 12-01 オーナー（案A）：体力が2本のボスの前半は、プレイヤーの特殊勝利でも終わらない。前半を倒した扱いで本気になり、このターンは強制的に終わる
  if (S.specialWin === 0 && pi === 0 && S.boss && S.boss.phase === 1) {
    S.specialWin = null; S.players[1].hp = 0;
    // 全体破壊で残った（不壊など）特殊勝利のキャラは、数え直し
    p.field.forEach(u => { if (u.winIn != null && u.winIn <= 0) { const e = (DEF[u.id].effects || []).find(x => x.kind === "winTimer"); u.winIn = e ? e.n : null; } });
    log(`特殊勝利の力が${pname(1)}を打ち倒した……だが、${pname(1)}は倒れない。`);
    bossPhase2();
    if (SIM) endTurn(0);   // 実際の対戦では本気の演出の最後に終わる
    return;
  }
  if (S.specialWin != null && checkWin()) return;
  S.log.push({ sep: true, msg: `ターン${S.turnNo}：${pname(pi)}（エナジー${p.e}）` });
  if (!skipDraw) draw(pi);
  if (pi === 1 && S.boss && S.boss.pendRep) bossSpawnReplica();   // 本気のあとのボスの最初のターン：設計図から白い複製体
  trigUnits(pi, "turnStart");
  cleanup();
  if (checkWin()) return;
  render();
  if (pi === 1 && MODE === "cpu") cpuTurn();
}

/* 山札の上から見て1枚選ぶ（ヴァイスなど）。S.dig = { pi, ids }。選ぶまで、その人は何もできない */
const digAuto = pi => MODE === "sim" || (MODE === "cpu" && pi !== ME);
function digBest(pi, ids) {   // CPU：次のターンに出せる、重くて強いカードを選ぶ
  const p = S.players[pi], score = id => { const c = DEF[id]; if (!c) return -99; return (c.cost <= p.maxE + 1 ? 10 : 0) + c.cost + RARITY_ORDER.indexOf(c.rarity); };
  return ids.reduce((b, id, i) => score(id) > score(ids[b]) ? i : b, 0);
}
function resolveDig(pi, i) {
  const D = S.dig; if (!D || D.pi !== pi) return false;
  const me = S.players[pi], k = Math.max(0, Math.min(D.ids.length - 1, +i || 0)), id = D.ids[k];
  S.dig = null;
  const rest = D.ids.filter((_, j) => j !== k);
  if (D.rest === "grave") { rest.forEach(x => gyAdd(me, x)); if (rest.length) log(`残りの${rest.map(cname).join("・")}は墓地へ。`); }
  else { for (let j = rest.length - 1; j > 0; j--) { const r = Math.floor(Math.random() * (j + 1)); [rest[j], rest[r]] = [rest[r], rest[j]]; } me.deck.unshift(...rest); }   // 残りはランダムな順番で山札の下へ
  if (me.hand.length >= CONFIG.HAND_MAX) { gyAdd(me, id); log(`手札がいっぱいで、${cname(id)}は墓地へ。`); fx("reveal", id, `reveal:${pi}:手札があふれて墓地へ行ったカード`); }
  else { me.hand.push(id); log(`${pname(pi)}は山札から1枚を選んで手札に加えた。`, { pi, msg: `${pname(pi)}は${cname(id)}を選んで手札に加えた。` }); if (!SIM && S.phase === "play") fx("draw", String(pi), "draw"); }
  if (!SIM) render();
  return true;
}
/* 山札の上から選ぶ画面（自分が選ぶときだけ。マリガンと同じく画面の上に重ねる） */
const Dig = {
  el: null,
  after() {
    const D = S && S.dig, mine = D && D.pi === ME && !S.over;
    if (!mine) { if (this.el) { this.el.remove(); this.el = null; } return; }
    const key = `${S.gid}|${D.ids.join(",")}`;
    if (this.el && this.el.dataset.key === key) return;
    if (!this.el) { this.el = document.createElement("div"); this.el.className = "mullp digp in"; document.body.appendChild(this.el); }
    this.el.dataset.key = key;
    this.el.innerHTML = `<button type="button" class="pick-back" data-act="pickPeek" aria-label="選ぶ画面に戻る"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg><span>選ぶ<br>画面へ</span></button><div class="mullp-in">
      <div class="pick-top"><div class="pg-title sm"><b>1枚を選んで手札に加える</b></div><button type="button" class="pick-peek" data-act="pickPeek"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>盤面を見る</button></div>
      <div class="dig-row">${D.ids.map((id, i) => `<div class="dig-c"><button type="button" class="dig-card cdlink" data-tk="${esc(id)}" aria-label="${esc(DEF[id] ? DEF[id].name : id)}（押すと効果）">${cardHTML(DEF[id], { static: true })}</button>
        <button type="button" class="btn sm primary" data-act="dig" data-i="${i}">これにする</button></div>`).join("")}</div>
      <p class="pg-hint">残りは${D.rest === "grave" ? "墓地へ送られます" : "ランダムな順番で山札の下に戻ります"}。カードを押すと効果を見られます。</p></div>`;
  }
};
function doDig(i) {
  if (!S || !S.dig || S.dig.pi !== ME) return;
  if (MODE === "online" && Online.role === "guest") return Online.send({ t: "dig", i });
  resolveDig(ME, i);
}

/* ---------- 第3弾：選んで出す・選んで破壊する（S.pick） ----------
   revive：墓地の亡霊を選んで場に出す { ids：候補（墓地のカード）, max：体数, total：合計コストの上限, mod }
   pact：自分のキャラを好きな数選んで破壊し、同じ数の相手キャラをランダムに破壊する { uids, max }
   選ぶまで、その人は何もできない（Dig と同じ） */
function reviveCands(pi, e) {
  const p = S.players[pi], each = e && e.n > 0 && e.n < 10 ? e.n : 99, tot = (e && e.total) || 99;
  return gyChars(p).filter(id => (e && e.any ? true : isGhostCard(id)) && (!e || !e.world || DEF[id].world === e.world) && DEF[id].cost <= each && DEF[id].cost <= tot);
}
/* 選んだ番号（sel）が決まりを守っているか */
function pickOK(P, sel) {
  if (!Array.isArray(sel)) return false;
  const u = [...new Set(sel.map(Number))].filter(i => i >= 0 && i < (P.kind === "revive" || P.kind === "gyBack" ? P.ids.length : P.kind === "hand" ? P.hand.length : P.uids.length));
  if (u.length !== sel.length || u.length > P.max) return false;
  if ((P.kind === "hand" || (P.kind === "push" && !P.opt)) && u.length !== (P.max || 1)) return false;   // 手札から選ぶとき・押し出すときは、決めた数ちょうど
  if (P.kind === "revive" && P.total && u.reduce((a, i) => a + DEF[P.ids[i]].cost, 0) > P.total) return false;
  return true;
}
/* CPU（と時間切れ）の選び方 */
function pickBest(pi) {
  const P = S.pick; if (!P) return [];
  if (P.kind === "revive") {
    // 体数・合計コストの上限の中で、盤面が一番強くなる組み合わせを選ぶ（2026-11-27。前は「コストの高い順」で、合計の上限があると体数が減っていた）
    // 価値＝キャラそのもの＋墓地から出たときの効果
    const val = id => { const c = DEF[id]; if (!c) return -99; const u = { id, atk: c.atk || 0, hp: c.hp || 1, maxHp: c.hp || 1, kws: [] };
      return unitValue(u) + (c.effects || []).filter(e => whenOf(e) === "revived").reduce((a, e) => a + effValue(e), 0) + (P.mod === "rush" ? 0.6 : P.mod === "charge" ? 1.5 : 0); };
    let idx = P.ids.map((id, i) => ({ i, v: val(id), c: DEF[id] ? DEF[id].cost : 99 })).sort((a, b) => b.v - a.v).slice(0, 14);
    const max = Math.max(1, P.max || 1);
    // 空きをこえる分は自分のキャラを押し出すので、その分（弱いキャラから）を引いて比べる（11-30）
    const me = S.players[pi], free = CONFIG.FIELD_MAX - me.field.length - voidOf(me).length;
    const weak = me.field.filter(u => u.hp > 0).map(u => unitValue(u) - (kw(u, "ghost") ? 2 : 0)).sort((a, b) => a - b);
    const cost = n => { let c = 0; for (let j = 0; j < n - Math.max(0, free); j++) c += weak[j] != null ? weak[j] : 99; return c; };
    let best = [], bv = 0;
    const walk = (k, pick, sum, v0) => {
      const v = v0 - (P.toHand ? 0 : cost(pick.length));
      if (pick.length && (v > bv + 1e-9 || (Math.abs(v - bv) < 1e-9 && pick.length > best.length))) { bv = v; best = pick.slice(); }
      if (pick.length >= max) return;
      for (let t = k; t < idx.length; t++) { const x = idx[t]; if (P.total && sum + x.c > P.total) continue; if (x.v <= 0 && pick.length) continue; pick.push(x.i); walk(t + 1, pick, sum + x.c, v0 + x.v); pick.pop(); }
    };
    walk(0, [], 0, 0);
    return best;
  }
  if (P.kind === "push") {   // 押し出す：弱いキャラから（亡霊は墓地からまた出せるので安く見る）
    const me = S.players[pi];
    const L = P.uids.map((uid, i) => ({ i, u: me.field.find(x => x.uid === uid) })).filter(x => x.u)
      .map(x => ({ i: x.i, v: unitValue(x.u) - (kw(x.u, "ghost") ? 2 : 0) })).sort((a, b) => a.v - b.v).slice(0, P.max);
    // トークン：出すトークンより弱いキャラだけ押し出す（押し出さなくてもよい）
    if (P.token) { const c = DEF[P.token.card], tv = c ? unitValue({ id: c.id, atk: c.atk || 0, hp: c.hp || 1, maxHp: c.hp || 1, kws: [] }) : 0; return L.filter(x => x.v < tv).map(x => x.i); }
    return L.map(x => x.i);
  }
  if (P.kind === "gyBack") {   // 相手の墓地を山札に戻す：亡霊・クラゲ・重いキャラから
    const sc = id => { const c = DEF[id]; if (!c) return -9; return (isGhostCard(id) ? 20 : 0) + (c.tribe === "jelly" && c.type === "char" ? 15 : 0) + (c.type === "char" ? 5 : 0) + c.cost; };
    return P.ids.map((id, i) => i).sort((a, b) => sc(P.ids[b]) - sc(P.ids[a])).slice(0, P.max);
  }
  if (P.kind === "hand") {   // 捨てる：亡霊か一番安いキャラ／出す・下げる：一番重いキャラ
    // 捨てる（11-30 見直し）：墓地から出たときの効果がある亡霊を先に。登場時の効果が強いカード（ホタル・ヴェール・グレイヴなど）は手札に残す
    const playV = c => (c.effects || []).filter(e => whenOf(e) === "play" && e.kind !== "mill").reduce((a, e) => a + effValue(e), 0);
    const tossV = c => (isGhostCard(c.id) ? 100 : 0) + (isGhostCard(c.id) && (c.effects || []).some(e => whenOf(e) === "revived") ? 20 : 0) - playV(c) * 15 - c.cost - RARITY_ORDER.indexOf(c.rarity);
    const sc = x => { const c = DEF[x.id]; return P.act === "toss" ? tossV(c) : c.cost * 10 + RARITY_ORDER.indexOf(c.rarity); };
    return P.hand.map((x, i) => i).sort((a, b) => sc(P.hand[b]) - sc(P.hand[a])).slice(0, P.max || 1);
  }
  // 道連れ：相手キャラの平均より安い自分のキャラ（亡霊は墓地から戻せるので安く見る）を、相手の数まで
  const me = S.players[pi], en = S.players[opp(pi)].field.filter(u => u.hp > 0);
  if (!en.length) return [];
  const avg = en.reduce((a, u) => a + unitValue(u), 0) / en.length;
  return P.uids.map((uid, i) => ({ i, u: me.field.find(x => x.uid === uid) })).filter(x => x.u && !kw(x.u, "unbreakable"))
    .map(x => ({ i: x.i, v: unitValue(x.u) - (kw(x.u, "ghost") ? 2 : 0) })).filter(x => x.v < avg).sort((a, b) => a.v - b.v).slice(0, en.length).map(x => x.i);
}
/* ---------- 選んでから使う（12-04 オーナー案）----------
   登場時に選ぶカード（最初の登場時の効果が 手札から選ぶ・墓地から出す・相手の墓地を戻す）は、人が使うとき、先に選ぶ画面を出す。
   決めたら、選んだカード（id の並び）を targets.pre に入れて使う。選ぶ画面の「やめる」で、使うのをやめられる（エナジー・代償も払わない）。
   選ぶ候補は、実際に使ったあとの盤面で決まる（キャラが場に出て空きが減る・代償で墓地が増える など）ので、写しの盤面で使ってみて持ち帰る（PRECAP）。
   山札から選ぶもの（ヴァイスなど）は、見てからやめると山札を覗けてしまうので対象外。亡国の旗手（引いてから捨てる）も、最初の効果が引くなので対象外 */
let PRECAP = null;
const PRE_KINDS = new Set(["toss", "cutOne", "cheat", "reviveSel", "gyBack"]);
function prePickable(d) { const L = d ? (d.effects || []).filter(e => whenOf(e) === "play") : []; return !!L.length && PRE_KINDS.has(L[0].kind); }
function prePickCapture(idx, targets, gear) {
  PRECAP = {};
  try { simulate(() => playCard(ME, idx, { ...(targets || {}) }, !!gear)); }
  finally { const c = PRECAP; PRECAP = null; return c && c.pick && c.pick.pi === ME ? c.pick : null; }
}
/* 実際に使ったとき：先に選んだ id を、いまの候補の番号に直して決める。合わなければ（相手の効果で墓地が変わった など）、いつもの選ぶ画面を出す */
function preSel(pi, targets) {
  const pre = targets && targets.pre, P = S.pick; if (!pre || !P || P.pi !== pi) return false;
  delete targets.pre;
  if (pre.kind !== P.kind || !Array.isArray(pre.ids)) return false;
  const pool = P.kind === "hand" ? P.hand.map(x => x.id) : P.ids, used = new Set(), sel = [];
  for (const id of pre.ids) { const j = pool.findIndex((x, k) => x === id && !used.has(k)); if (j < 0) return false; used.add(j); sel.push(j); }
  if (!pickOK(P, sel)) return false;
  return resolvePick(pi, sel, true);
}
/* 選んだあとに見せる決め手の演出を、いま出す */
function finFire() { const F = S.finPend; S.finPend = null; if (F) fx("finisher", F.id, "fin" + F.pi); }
/* 墓地から選んだキャラを出す（手札に戻す）。押し出しを選んだあとにも使う */
function reviveDo(pi, P, sel) {
  const me = S.players[pi];
  if (!sel.length) log(`${pname(pi)}は墓地から何も${P.toHand ? "戻さ" : "出さ"}なかった。`);
  sel.forEach(i => {
      const id = P.ids[i];
      if (P.toHand) { if (me.hand.length >= CONFIG.HAND_MAX) return; gyTake(me, id); me.hand.push(id); log(`${pname(pi)}は墓地の${cname(id)}を手札に戻した。`); return; }
      if (fieldFull(me)) return;
      gyTake(me, id);
      const u = addUnit(pi, id);
      if (P.mod === "rusty") u.lostKws = ["ghost"];   // ラスティ：亡霊を失う（場にいる間だけ。墓地に行けば亡霊に戻る。装甲はなし 11-30）
      if (P.mod === "rush") grant(u, { kw: "rush" });
      if (P.mod === "guard") grant(u, { kw: "guard" });   // 送り火の巫女ホタル（11-29）
      if (P.mod === "charge") { grant(u, { kw: "haste" }); grant(u, { kw: "pierce" }); u.ready = true; }   // 亡者の大行進：速攻と直撃
      log(`${cname(id)}が墓地から現れた！${P.mod === "rusty" ? "（亡霊を失った）" : ""}`);
      if (!SIM) fx(unitSel(u.uid), "墓地から", "voidback");
      queueTrig(pi, "revived", u);
  });
  if (P.gyDeck) gyToDeck(pi);   // 出したあと、墓地を全部山札へ（亡者の大行進）
}
function resolvePick(pi, sel, inline) {
  const P = S.pick; if (!P || P.pi !== pi) return false;
  if (!pickOK(P, sel)) { if (!inline) return false; sel = P.kind === "hand" || (P.kind === "push" && !P.opt) ? pickBest(pi) : []; }
  if (S.finPend && S.finPend.pi === pi) finFire();
  S.pick = null;
  const me = S.players[pi];
  if (P.kind === "hand" && P.act === "toss") {   // 捨てる：何枚でも。手札の位置がずれないよう、後ろから
    const at = x => me.hand[x.i] === x.id ? x.i : me.hand.indexOf(x.id);
    sel.map(k => P.hand[k]).filter(Boolean).map(at).filter(i => i >= 0).sort((a, b) => b - a)
      .forEach(i => { const id = handTake(me, i); gyAdd(me, id); log(`${pname(pi)}は${cname(id)}を捨てた。`); (P.tossed || (P.tossed = [])).push(id); });
    if (!SIM && P.tossed) fx("reveal", P.tossed.reverse().join(","), `reveal:${pi}:捨てたカード`);   // まとめて1回で見せる
  } else if (P.kind === "hand") {
    const x = P.hand[sel[0]], i = x ? me.hand.indexOf(x.id, x.i) === x.i ? x.i : me.hand.indexOf(x.id) : -1;
    if (i >= 0) {
      if (P.act === "toss") {}
      else if (P.act === "cutOne") { (me.handCut || (me.handCut = []))[i] = (me.handCut[i] || 0) + (P.n || 1); log(`${pname(pi)}の手札のカード1枚のコストが${P.n || 1}下がった。`, { pi, msg: `${cname(me.hand[i])}のコストが${P.n || 1}下がった。` }); }
      else if (P.act === "cheat" && !fieldFull(me)) {
        const id = handTake(me, i), u = addUnit(pi, id);
        u.frozen = true; u.ready = false; u.noThaw = true;   // 次の自分のターンも攻撃できない（非常電源などでも解除できない）
        log(`${cname(id)}がコストを払わずに現れた！（次の自分のターンの終わりまで攻撃できない）`);
        if (!SIM) { fx("cutin", id, "cutin" + pi); fx(unitSel(u.uid), id, "land"); }
        // 登場時の効果の対象：人が出したときは選ぶ（2026-11-29 オーナー：召喚歌でケートスを出したとき選べなかった）。CPU・試算は自動
        // 手札から出したときと同じ：選べる相手がいなければ空振り、1体だけならそれ、2体以上なら人は選ぶ（CPUは選べる相手から選ぶ）。11-29
        const d2 = DEF[id], t = {}, need = [];
        cheatRoles(pi, d2).forEach(r => { const o = targetOpts(pi, r, d2).filter(v => !(r === "enemy2" && v === t.enemy));
          if (!o.length) return; if (o.length === 1) { t[r] = o[0]; return; }
          if (SIM || digAuto(pi)) t[r] = o[Math.floor(Math.random() * o.length)]; else need.push(r); });
        if (need.length) { S.cheatT = { pi, uid: u.uid, id, roles: need, t }; log(`${pname(pi)}は${cname(id)}の対象を選んでいる。`); }
        else runEffects(pi, d2, t, u);
      }
    }
  }
  if (P.kind === "revive" && !P.toHand && sel.length) {
    // 場があふれる分は、押し出すキャラを選んでから出す（11-30）
    const over = sel.length - (CONFIG.FIELD_MAX - me.field.length - voidOf(me).length), uids = me.field.filter(u => u.hp > 0).map(u => u.uid);
    if (over > 0 && pushOn() && uids.length >= over) {
      S.pick = { pi, kind: "push", uids, max: over, then: { ...P, sel, rest: null }, ...(P.rest ? { rest: P.rest } : {}) };
      if (SIM || digAuto(pi)) return resolvePick(pi, pickBest(pi), inline);
      log(`${pname(pi)}は押し出すキャラを選んでいる。`);
      if (!inline) { cleanup(); if (!checkWin() && !SIM) render(); }
      return true;
    }
  }
  if (P.kind === "push") {
    sel.forEach(i => pushOut(pi, P.uids[i]));
    if (P.then) reviveDo(pi, P.then, P.then.sel);
    if (P.token) {   // トークンを出す（押し出して空いた分まで）
      let k = 0;
      for (let i = 0; i < P.token.n && !fieldFull(me); i++) { addUnit(pi, P.token.card); k++; }
      log(k ? `${cname(P.token.card)}が${k}体現れた。` : "場に空いている場所がなく、トークンを出せなかった。");
    }
  }
  if (P.kind === "revive") reviveDo(pi, P, sel);
  else if (P.kind === "gyBack") {
    const en = S.players[opp(pi)], take = sel.map(i => P.ids[i]).filter(Boolean);
    take.forEach(id => { const k = (en.gy || []).lastIndexOf(id); if (k >= 0) en.gy.splice(k, 1); const g = (en.grave || []).lastIndexOf(id); if (g >= 0) en.grave.splice(g, 1); if ((en.used || []).includes(id)) en.used.splice(en.used.lastIndexOf(id), 1);
      en.deck.splice(Math.floor(Math.random() * (en.deck.length + 1)), 0, id); });
    log(take.length ? `${pname(opp(pi))}の墓地の${take.map(cname).join("・")}を山札に戻した。` : "何も戻さなかった。");
  } else if (P.kind === "pact") {
    let k = 0;
    sel.forEach(i => { const u = me.field.find(x => x.uid === P.uids[i]); if (u && u.hp > 0 && fxDestroy(u)) k++; });
    const en = S.players[opp(pi)];
    for (let j = 0; j < k; j++) {
      const L = en.field.filter(u => u.hp > 0 && !u.pactHit); if (!L.length) break;
      const t = L[Math.floor(Math.random() * L.length)]; t.pactHit = true; fxDestroy(t);
    }
    en.field.forEach(u => delete u.pactHit);
    log(k ? `${pname(pi)}は自分のキャラ${k}体を道連れにした。` : `${pname(pi)}は何も破壊しなかった。`);
  }
  if (P.rest && !S.over) runRest(pi, P.rest);
  if (!inline) { cleanup(); if (!checkWin() && !SIM) render(); }
  return true;
}
/* 選ぶ画面の共通の部品（12-04 オーナー：盤面が見えない・並びがごちゃごちゃ・効果を見るが押しにくい・場のキャラの強化や攻撃済みがわからない）
   ・「盤面を見る」で選ぶ画面を引っ込めて盤面を見られる（もう一度押すと戻る）
   ・カードの下いっぱいの「効果を見る」
   ・場のキャラは盤面と同じ描き方（強化・減った体力・付いた能力・凍結）＋「攻撃済み」 */
const PickUI = {
  card(id, o = {}) { return DEF[id] ? cardHTML(DEF[id], { static: true, ...o }) : ""; },
  unit(u) {
    const pi = ownerOf(u);
    return cardHTML(unitFace(u), { unit: u, pi, static: true, showCost: false, ...(u.skin ? { look: null } : {}) })
      + (u.swings && !u.ready ? `<span class="pick-rest">攻撃済み</span>` : "");
  },
  /* 1枚分：選ぶボタン（act・属性）と、下の「効果を見る」 */
  cell(on, act, attrs, label, inner, id) {
    return `<div class="dig-c ${on ? "on" : ""}"><button type="button" class="dig-card" data-act="${act}" ${attrs} aria-pressed="${on}" aria-label="${esc(label)}">${inner}</button>
      <button type="button" class="cdlink pick-info2" data-tk="${esc(id)}">効果を見る</button></div>`;
  },
  /* 画面の枠：見出し・説明・カードの列・下のボタン。peek（盤面を見ている）は el の class に残す */
  shell(head, sub, row, go) {
    return `<button type="button" class="pick-back" data-act="pickPeek" aria-label="選ぶ画面に戻る"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg><span>選ぶ<br>画面へ</span></button>
      <div class="mullp-in">
      <div class="pick-top"><div class="pg-title sm"><b>${esc(head)}</b></div><button type="button" class="pick-peek" data-act="pickPeek"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>盤面を見る</button></div>
      ${sub ? `<p class="pick-sub">${esc(sub)}</p>` : ""}
      <div class="dig-row pick-row">${row}</div>
      <div class="pick-go">${go}</div></div>`;
  },
  /* コストの低い順（同じなら名前順）。番号（元の並びの位置）はそのまま使う */
  byCost(items, cost = x => (DEF[x.id] || {}).cost || 0) {
    return items.map((x, i) => ({ ...x, i })).sort((a, b) => cost(a) - cost(b) || String((DEF[a.id] || {}).name).localeCompare(String((DEF[b.id] || {}).name), "ja"));
  },
  peek() {
    const el = document.querySelector(".pickp:not(.hidden), .digp:not(.hidden)"); if (!el) return;
    // 戻るボタンは、ターン終了のボタンの上に重ねる（選んでいる間は押せないボタンなので、隠れても困らない）。
    // 12-04 オーナー：真ん中に置くと墓地と重なり、墓地を見られなかった
    const eb = document.querySelector("#app .endbtn"); if (eb) { const r = eb.getBoundingClientRect(); el.style.setProperty("--pbx", `${Math.round(r.left + r.width / 2)}px`); el.style.setProperty("--pby", `${Math.round(r.top + r.height / 2)}px`); }
    el.classList.toggle("peek"); Sound.play("tap");
  }
};
const Pick = {
  el: null, sel: [], pre: null,
  hide() { if (this.el) { this.el.remove(); this.el = null; } },
  cur() { return this.pre ? this.pre.P : S && S.pick; },
  /* 選んでから使う：使う前の選ぶ画面 */
  openPre(P, idx, targets, gear) {
    this.pre = { P, idx, targets, gear, id: S.players[ME].hand[idx], gid: S.gid, turn: S.turnNo };
    this.sel = []; this.hide(); hidePreview(); render();
  },
  closePre() { this.pre = null; this.sel = []; this.hide(); },
  after() {
    if (this.pre) {   // 手札が変わった・ターンが変わった・決着したら閉じる
      const q = this.pre;
      if (!S || S.over || S.gid !== q.gid || S.turnNo !== q.turn || S.players[ME].hand[q.idx] !== q.id || !canAct()) { this.closePre(); return; }
      if (!this.el) { this.el = document.createElement("div"); this.el.className = "mullp digp pickp in"; document.body.appendChild(this.el); }
      this.el.dataset.key = "pre"; this.paint(); return;
    }
    const P = S && S.pick, mine = P && P.pi === ME && !S.over;
    if (!mine) { if (this.el) { this.el.remove(); this.el = null; } this.sel = []; return; }
    const key = `${S.gid}|${P.kind}|${(P.ids || P.uids || P.hand.map(x => x.id)).join(",")}`;
    if (!this.el || this.el.dataset.key !== key) { this.sel = []; }
    if (!this.el) { this.el = document.createElement("div"); this.el.className = "mullp digp pickp in"; document.body.appendChild(this.el); }
    this.el.dataset.key = key;
    this.paint();
  },
  paint() {
    const P = this.cur(); if (!P || !this.el) return;
    const me = S.players[ME];
    const items = P.kind === "revive" || P.kind === "gyBack" ? P.ids.map(id => ({ id })) : P.kind === "hand" ? P.hand.map(x => { const i = me.hand[x.i] === x.id ? x.i : me.hand.indexOf(x.id); return { id: x.id, cost: DEF[x.id] && i >= 0 ? effCost(ME, DEF[x.id], i) : undefined }; }) : P.uids.map(uid => { const u = me.field.find(x => x.uid === uid); return { id: u ? u.id : "", u }; });
    const sum = P.kind === "revive" ? this.sel.reduce((a, i) => a + DEF[P.ids[i]].cost, 0) : 0;
    const head = P.kind === "hand" ? ({ toss: `捨てるカードを${P.max > 1 ? P.max + "枚" : ""}選ぶ`, cutOne: "コストを下げるカードを選ぶ", cheat: "出すキャラを選ぶ" }[P.act] || "手札から選ぶ") : P.kind === "push" ? (P.opt ? `押し出すキャラを${P.max}体まで選ぶ` : `押し出すキャラを${P.max}体選ぶ`) : P.kind === "gyBack" ? `相手の山札に戻すカードを${P.max}枚まで選ぶ` : P.kind === "revive" ? (P.toHand ? `手札に戻すキャラを${P.max > 1 ? `${P.max}体まで` : "1体"}選ぶ` : `${P.any ? "キャラ" : "亡霊"}を${P.max > 1 ? `${P.max}体まで` : "1体"}選ぶ`) : "道連れにするキャラを選ぶ";
    const sub = P.kind === "hand" ? `手札から${P.max || 1}枚（${this.sel.length} / ${P.max || 1}）` : P.kind === "push" ? (P.token ? `${DEF[P.token.card] ? DEF[P.token.card].name : ""}を${P.token.n}体出します。場の空きが足りない分、自分のキャラを墓地へ押し出せます（${this.sel.length} / ${P.max}体）。押し出さなければ、出る数が減ります` : `場がいっぱいになるので、自分のキャラを墓地へ押し出します（${this.sel.length} / ${P.max}体）`) : P.kind === "gyBack" ? `相手の墓地から山札に戻します（${this.sel.length} / ${P.max}枚）` : P.kind === "revive" ? (P.toHand ? `墓地から手札に戻します（${this.sel.length} / ${P.max}体）` : `墓地から場に出します（${P.total ? `合計コスト ${sum} / ${P.total}` : `${this.sel.length} / ${P.max}体`}）${(() => { const f = Math.max(0, CONFIG.FIELD_MAX - me.field.length - voidOf(me).length); return P.max > f ? `。場の空きは${f}つ。こえる分は、あとで自分のキャラを押し出します` : ""; })()}`) : `${this.sel.length}体を選択中。同じ数の相手キャラがランダムに破壊されます`;
    const list = P.kind === "push" || P.kind === "pact" ? items.map((x, i) => ({ ...x, i })) : PickUI.byCost(items, x => x.cost != null ? x.cost : (DEF[x.id] || {}).cost || 0);   // 場のキャラは盤面と同じ左からの順
    const row = list.map(x => PickUI.cell(this.sel.includes(x.i), "pickT", `data-i="${x.i}"`, DEF[x.id] ? DEF[x.id].name : "", x.u ? PickUI.unit(x.u) : PickUI.card(x.id, { cost: x.cost }), x.id)).join("");
    const go = `<button type="button" class="btn primary" data-act="pickGo" ${(P.kind === "hand" || (P.kind === "push" && !P.opt)) && this.sel.length !== (P.max || 1) ? "disabled" : ""}>${P.kind === "push" ? (P.opt ? (this.sel.length ? "これで決定" : "押し出さない") : this.sel.length === P.max ? "これで決定" : `${P.max}体選んでください`) : P.kind === "hand" ? (this.sel.length === (P.max || 1) ? "これで決定" : `${P.max || 1}枚選んでください`) : this.sel.length ? "これで決定" : P.kind === "gyBack" ? "戻さない" : P.kind === "revive" ? (P.toHand ? "戻さない" : "出さない") : "破壊しない"}</button>`;
    const pre = this.pre ? DEF[this.pre.id] : null;
    this.el.innerHTML = PickUI.shell(head, pre ? `決めると「${pre.name}」を使います。${sub}` : sub, row, go + (pre ? `<button type="button" class="btn" data-act="pickCancel">やめる（使わない）</button>` : ""));
  },
  toggle(i) {
    const P = this.cur(); if (!P) return;
    const k = this.sel.indexOf(i);
    if (k >= 0) this.sel.splice(k, 1);
    else if ((P.kind === "hand" || P.kind === "push") && (P.max || 1) === 1) this.sel = [i];   // 1つだけ：選び直し
    else if (P.kind === "hand" || P.kind === "push") { if (this.sel.length >= P.max) { toast(P.kind === "push" ? `${P.max}体までです` : `${P.max}枚までです`); return; } this.sel = [...this.sel, i]; }
    else {
      const next = [...this.sel, i];
      if (!pickOK(P, next)) { toast(P.kind === "revive" && next.length <= P.max ? "合計コストが上限をこえます" : P.kind === "gyBack" ? `${P.max}枚までです` : `${P.max}体までです`); return; }
      this.sel = next;
    }
    Sound.play("tap"); this.paint();
  }
};
/* 押し出しを選ぶ画面（2026-11-27 オーナー：下の帯ではなく、サーチ効果のときと同じ選ぶ画面で。やめることもできる） */
const PushPick = {
  el: null, sel: null, key: "",
  role() { const r = ui && ui.mode === "target" && ui.sel && ui.sel.kind === "hand" ? curRole() : null; return r === "push" || r === "pushFx" ? r : null; },
  after() {
    const r = S && !S.over ? this.role() : null;
    if (!r) { if (this.el) { this.el.remove(); this.el = null; } this.sel = null; this.key = ""; return; }
    const key = `${S.gid}|${r}|${ui.sel.idx}|${ui.picked.push || ""}`;
    if (key !== this.key) { this.sel = null; this.key = key; }
    if (!this.el) { this.el = document.createElement("div"); this.el.className = "mullp digp pickp pushp in"; document.body.appendChild(this.el); }
    this.paint();
  },
  paint() {
    const r = this.role(); if (!r || !this.el) return;
    const d = DEF[S.players[ME].hand[ui.sel.idx]]; if (!d) return;
    const units = S.players[ME].field.filter(u => u.hp > 0 && u.uid !== ui.picked.push && u.uid !== ui.picked.sacrifice);
    const sub = r === "push" ? `「${d.name}」を出すために、墓地へ押し出すキャラを選んでください。押し出したキャラは倒された扱いにならず、倒されたときの効果は発動しません。`
      : `「${d.name}」の効果でキャラを出すなら、墓地へ押し出すキャラを選んでください。押し出さなければ、キャラは出ません（ほかの効果は働きます）。`;
    const row = units.map(u => PickUI.cell(this.sel === u.uid, "pushT", `data-uid="${u.uid}"`, DEF[u.id] ? DEF[u.id].name : "", PickUI.unit(u), u.id)).join("");
    this.el.innerHTML = PickUI.shell("場がいっぱいです", sub, row, `
        <button type="button" class="btn primary" data-act="pushGo" ${this.sel == null ? "disabled" : ""}>${this.sel == null ? "押し出すキャラを選んでください" : r === "push" ? "押し出して出す" : "押し出して使う"}</button>
        ${r === "pushFx" ? `<button type="button" class="btn" data-act="pushSkip">押し出さない</button>` : ""}
        <button type="button" class="btn" data-act="cancel">やめる</button>`);
  },
  toggle(uid) { this.sel = this.sel === uid ? null : uid; Sound.play("tap"); this.paint(); },
  go() { if (this.sel == null || !this.role()) return; const uid = this.sel; this.sel = null; if (this.el) { this.el.remove(); this.el = null; } pickTarget(uid); }
};
/* 召喚歌で出したキャラの登場時効果の対象を選ぶ画面 */
const CheatPick = {
  el: null, sel: null, key: "",
  after() {
    const C = S && !S.over && S.cheatT && S.cheatT.pi === ME ? S.cheatT : null;
    if (!C) { if (this.el) { this.el.remove(); this.el = null; } this.sel = null; this.key = ""; return; }
    const role = C.roles.find(r => C.t[r] === undefined), key = `${S.gid}|${C.uid}|${role}`;
    if (key !== this.key) { this.sel = null; this.key = key; }
    if (!this.el) { this.el = document.createElement("div"); this.el.className = "mullp digp pickp pushp in"; document.body.appendChild(this.el); }
    this.paint();
  },
  paint() {
    const C = S.cheatT; if (!C || !this.el) return;
    const d = DEF[C.id], role = C.roles.find(r => C.t[r] === undefined); if (!role) return;
    const opts = targetOpts(ME, role, d).filter(v => !(role === "enemy2" && v === C.t.enemy));
    const units = opts.map(v => v === "face" ? null : findUnit(v)).filter(Boolean);
    const what = isEnemyRole(role) ? "相手キャラ" : role === "any" ? "キャラ" : "自分のキャラ";
    const row = units.map(u => PickUI.cell(this.sel === u.uid, "cheatT", `data-uid="${u.uid}"`, DEF[u.id] ? DEF[u.id].name : "", PickUI.unit(u), u.id)).join("");
    this.el.innerHTML = PickUI.shell(`${d.name}の対象`, `登場時の効果の対象にする${what}を選んでください。`, row, `
        <button type="button" class="btn primary" data-act="cheatGo" ${this.sel == null ? "disabled" : ""}>${this.sel == null ? "対象を選んでください" : "これに決める"}</button>
        ${opts.includes("face") ? `<button type="button" class="btn" data-act="cheatFace">相手プレイヤーに</button>` : ""}`);
  },
  toggle(uid) { this.sel = this.sel === uid ? null : uid; Sound.play("tap"); this.paint(); },
  go() { if (this.sel == null) return; const v = this.sel; this.sel = null; if (this.el) { this.el.remove(); this.el = null; } doCheatT(v); }
};
function doPick() {
  if (Pick.pre) {   // 選んでから使う：選んだものを持って使う
    const q = Pick.pre, sel = [...Pick.sel];
    if (!pickOK(q.P, sel)) return;
    const ids = sel.map(i => q.P.kind === "hand" ? q.P.hand[i].id : q.P.ids[i]);
    Pick.closePre();
    doPlay(q.idx, { ...q.targets, pre: { kind: q.P.kind, ids } }, q.gear);
    return;
  }
  if (!S || !S.pick || S.pick.pi !== ME) return;
  const sel = [...Pick.sel];
  // 決めたらすぐ選ぶ画面を消す（12-04 オーナー：舟唄で捨てている間も選ぶ画面が出ていた。描き直しは演出のあとになるため）
  if (MODE === "online" && Online.role === "guest") { Pick.hide(); return Online.send({ t: "pick", sel }); }
  if (pickOK(S.pick, sel)) Pick.hide();
  resolvePick(ME, sel);
}
/* 場にいる間ずっと働く力（card.aura）。cleanup のたびに、今あるべき強化との差だけ直す */
function auraWant(pi, u) {
  const p = S.players[pi], c = DEF[u.id]; let a = 0, h = 0;
  if (!c) return [0, 0];
  p.field.forEach(x => {
    if (x === u || x.silenced || x.hp <= 0) return;
    const A = DEF[x.id] && DEF[x.id].aura; if (!A || A.kind !== "stat") return;
    if (A.world && c.world !== A.world) return; if (A.tribe && c.tribe !== A.tribe) return;
    a += A.atk || 0; h += A.hp || 0;
  });
  const A = !u.silenced && c.aura; if (A && A.kind === "self") a += Math.min(A.max || 4, gyChars(p).filter(isGhostCard).length);
  return [a, h];
}
function applyAuras() {
  S.players.forEach((p, pi) => p.field.forEach(u => {
    if (u.hp <= 0) return;
    const [a, h] = auraWant(pi, u), da = a - (u.auraA || 0), dh = h - (u.auraH || 0);
    if (da) { u.atk = Math.max(0, u.atk + da); u.auraA = a; }
    if (dh) { u.maxHp += dh; u.hp = dh > 0 ? u.hp + dh : Math.max(1, Math.min(u.hp, u.maxHp)); u.auraH = h; }
  }));
}
function stripAura(u) {
  if (u.auraA) u.atk = Math.max(0, u.atk - u.auraA);
  if (u.auraH) { u.maxHp -= u.auraH; u.hp = Math.max(1, Math.min(u.hp, u.maxHp)); }
  u.auraA = 0; u.auraH = 0;
}
function endTurn(pi) {
  if (S.over || S.phase !== "play" || S.turn !== pi) return;
  if (S.dig && S.dig.pi === pi) resolveDig(pi, digBest(pi, S.dig.ids));   // 時間切れなど：選ばずに終わったら、自動で選ぶ
  if (S.cheatT && S.cheatT.pi === pi) resolveCheatT(pi, "auto");
  if (S.pick && S.pick.pi === pi) resolvePick(pi, S.pick.kind === "revive" || S.pick.kind === "push" ? pickBest(pi) : [], true);
  if (pi === ME) ui = { sel: null, mode: null };
  S.players[pi].discountT = 0;   // 「このターンだけ」のコスト低下は持ち越さない
  S.players[pi].field.forEach(u => { if (u.noThaw && !u.frozen) delete u.noThaw; });   // 召喚歌の猶予が終わったら、ふつうの行動不能に戻す
  S.players[pi].field.forEach(u => {
    if (kw(u, "regen") && u.hp > 0 && u.hp < u.maxHp) { fx(unitSel(u.uid), "+" + (u.maxHp - u.hp), "heal"); u.hp = u.maxHp; log(`${cname(u.id)}は再生した。`); }
    if (kw(u, "doom")) { if (u.doomArmed) { log(`${cname(u.id)}は死の宣告で破壊された。`); destroyUnit(u); } else u.doomArmed = true; }
  });
  trigUnits(pi, "turnEnd");
  trigUnits(opp(pi), "oppTurnEnd");   // 相手のターンの終わりに発動する効果
  cleanup();
  if (checkWin()) return;
  // 潜航：自分のターンの終わりに亜空間へ（次の自分のターンの始めに戻る）
  S.players[pi].field.filter(u => u.hp > 0 && kw(u, "dive") && (u.dives || 0) < DIVE_MAX).forEach(u => { u.dives = (u.dives || 0) + 1; banishUnit(pi, u); });
  // 「このターンだけ」の能力・装甲・コスト低下を消す
  S.players.forEach(p => {
    p.handCutT = [];
    p.handGrow = [];   // 妖気はそのターンだけ
    p.field.forEach(u => {
      if (u.tmpKws) { u.kws = (u.kws || []).filter(k => !u.tmpKws.includes(k)); delete u.tmpKws; }
      if (u.tmpArmor) { u.armorPlus = Math.max(0, (u.armorPlus || 0) - u.tmpArmor); delete u.tmpArmor; }
      if (u.tmpAtk) { u.atk = Math.max(0, u.atk - u.tmpAtk); delete u.tmpAtk; }   // このターンだけの攻撃力
    });
  });
  startTurn(opp(pi), false);
}

/* ---------- 亜空間（自分のキャラを一時的に場から外す） ----------
   p.voidU = [{ u: キャラ, slot: 元の場所 }]。外れている間、その場所にはキャラを出せない。
   次のその人のターン開始時に、元の場所に戻る（状態はそのまま・登場時効果なし・そのターンから攻撃できる） */
const voidOf = p => p.voidU || [];
/* 場の4つの場所に、何が入っているか（亜空間で空けている場所も含む）。{ u, void } か null */
function slotLayout(p) {
  const slots = Array(CONFIG.FIELD_MAX).fill(null);
  voidOf(p).forEach(v => { if (v.slot < slots.length && !slots[v.slot]) slots[v.slot] = { u: v.u, void: true }; else { const i = slots.indexOf(null); if (i >= 0) slots[i] = { u: v.u, void: true }; } });
  let i = 0;
  p.field.forEach(u => { while (i < slots.length && slots[i]) i++; if (i < slots.length) slots[i++] = { u, void: false }; });
  return slots;
}
const fieldFull = p => p.field.length + voidOf(p).length >= CONFIG.FIELD_MAX;
function banishOwn(pi) {
  const p = S.players[pi];
  if (!p.field.length) return;
  const slots = slotLayout(p);
  p.voidU = slots.map((x, slot) => x ? { u: x.u, slot } : null).filter(Boolean);
  p.field.forEach(u => fx(unitSel(u.uid), "亜空間へ", "void"));
  p.field = [];
  log(`${pname(pi)}のキャラは亜空間に送られた（次の${pname(pi)}のターンに戻る）。`);
}
/* キャラ1体だけを亜空間に送る（持ち主の次のターンの始めに戻る） */
function banishUnit(side, u) {
  const p = S.players[side];
  const slot = slotLayout(p).findIndex(x => x && !x.void && x.u === u);
  if (slot < 0) return;
  p.field = p.field.filter(x => x !== u);
  (p.voidU || (p.voidU = [])).push({ u, slot });
  fx(unitSel(u.uid), "亜空間へ", "void");
  log(`${cname(u.id)}は亜空間に送られた（次の${pname(side)}のターンに戻る）。`);
}
function returnFromVoid(pi) {
  const p = S.players[pi];
  if (!voidOf(p).length) return;
  const slots = slotLayout(p);
  const back = voidOf(p).map(v => v.u);
  p.field = slots.filter(Boolean).map(x => x.u);
  p.voidU = [];
  log(`${pname(pi)}のキャラが亜空間から戻った。`);
  back.forEach(u => fx(unitSel(u.uid), "帰還", "voidback"));
  back.forEach(u => queueTrig(pi, "voidBack", u));
  back.forEach(u => trigUnits(opp(pi), "foeBack", null, { foe: u.uid }));
}

/* ---------- カードを使う ---------- */
/* キャラの能力：カードの能力＋効果で与えられた能力（u.kws）。沈黙したキャラは何も持たない */
const kw = (u, k) => !!(u && !u.silenced && DEF[u.id] && (DEF[u.id].keywords.includes(k) || (u.kws || []).includes(k)) && !(u.lostKws && u.lostKws.includes(k)));
/* 第3弾：カード・キャラの絞り込み（世界・種族・元のコスト・能力） */
const cardMatch = (c, e) => !!c && (!e || ((!e.world || c.world === e.world) && (!e.tribe || c.tribe === e.tribe) && (e.cmax == null || c.cost <= e.cmax)));
const unitMatch = (u, e) => !!u && !!DEF[u.id] && cardMatch(DEF[u.id], e) && (!e || !e.kwf || kw(u, e.kwf));
const isGhostCard = id => !!(DEF[id] && DEF[id].type === "char" && (DEF[id].keywords || []).includes("ghost"));
const DIVE_MAX = 2;   // 潜航（ノーチラス）は2回まで（オーナー 11-24 20:05。強ければ1回に）
/* 凪：相手の場に凪を持つキャラがいると、出たターンのキャラは攻撃できない */
const calmOn = pi => !!(S && S.players[opp(pi)] && S.players[opp(pi)].field.some(x => kw(x, "calm")));
const armorOf = u => (u.silenced ? 0 : ((DEF[u.id] && DEF[u.id].armor) || 0) + (u.armorPlus || 0));
/* 隠密（攻撃するまで）・聖盾（1回使うまで） */
const hidden = u => kw(u, "stealth") && !u.revealed;
const shielded = u => kw(u, "shield") && !u.shieldUsed;
/* 相手が対象に選べるか（隠密・呪文耐性は選べない） */
const canTarget = u => !hidden(u) && !kw(u, "elusive");
/* ランダムな1体に選ばれるか（隠密は選ばれない。呪文耐性は選ばれる） */
const canRandom = u => true;   // ランダムに選ぶ効果（自分で選ばない効果）は隠密にも当たる（オーナー 11-12）。全体への効果も同じ
/* 対象を選ぶ役割で、選べるキャラ */
/* カード d の効果が、その役割の対象を世界で絞っているか（「自分の神話のキャラ1体」など） */
function roleWorld(d, role) {
  const e = d && (d.effects || []).find(e => e.kind === "unit" && e.world && UTOS[e.to] && UTOS[e.to].role === role && whenOf(e) === "play");
  return e ? e.world : null;
}
/* その役割の対象の絞り込み（世界・種族・コストの上限）をまとめて見る */
function roleEff(d, role) { return d && (d.effects || []).find(e => e.kind === "unit" && UTOS[e.to] && UTOS[e.to].role === role && whenOf(e) === "play" && (e.world || e.tribe || e.cmax != null || e.kwf)) || null; }
const roleOK = (u, d, role) => { const e = roleEff(d, role); return !e || unitMatch(u, e); };
const worldOK = (u, w) => !w || (DEF[u.id] && DEF[u.id].world === w);
/* 対象の絞り込みに合わないキャラを押したときの説明 */
const roleNg = (d, role) => { const e = roleEff(d, role); return e ? `${filtNo(e).replace(/の$/, "")}のキャラを選んでください` : ""; };
const isEnemyRole = r => r === "enemy" || r === "enemyF" || r === "enemy2";
function targetables(pi, role, d) {
  if (role === "any") return [...S.players[pi].field, ...S.players[opp(pi)].field.filter(canTarget)].filter(u => roleOK(u, d, role));
  const f = S.players[roleSide(pi, role)].field.filter(u => roleOK(u, d, role));
  return isEnemyRole(role) ? f.filter(canTarget) : f;
}
/* その役割で選べるもの（uid の並び。「相手（キャラかプレイヤー）」は "face" も選べる） */
function targetOpts(pi, role, d, gear) {
  if (role === "push" || role === "pushFx") { const u = S.players[pi].field.filter(x => x.hp > 0).map(x => x.uid); return role === "pushFx" ? [...u, "skip"] : u; }
  const u = targetables(pi, role, d).map(x => x.uid);
  return role === "enemyF" && faceOK(d, gear) ? [...u, "face"] : u;
}
/* 「相手のキャラか相手プレイヤー」の対象で、相手プレイヤー（顔）を選べるか。gear：歯車を使う true／使わない false／まだ決めていない undefined。
   歯車を使ったときだけ相手プレイヤーにも当たるカード（歯車式カタパルト）は、歯車を使わないなら顔を選べない。
   前は選べてしまい、カードを使っただけで何も起きなかった（12-04） */
function faceOK(d, gear) {
  const L = ((d && d.effects) || []).filter(e => e.to === "enemyF");
  if (!L.length) return true;
  return L.some(e => (e.cond !== "gearPaid" || gear !== false) && (e.cond !== "gearNone" || gear !== true));
}
/* 役割ごとに、そのキャラ（またはプレイヤー）を選べるか */
function roleAllows(pi, role, owner, u, d) {
  if (!roleOK(u, d, role)) return false;
  if (role === "any") return owner === pi || canTarget(u);
  if (owner !== roleSide(pi, role)) return false;
  return isEnemyRole(role) ? canTarget(u) : true;
}
/* コスト：次の1枚だけ下げる（discount）＋「コストを下げる」効果。
   コストを下げる効果は、そのとき手札にあるカード1枚ずつに付く（p.handCut＝ずっと、p.handCutT＝このターンだけ。手札と同じ並び）。
   山札にあるカードや、あとから引いたカードは下がらない。手札から出ると消える */
function handCutAt(p, idx) { return idx == null ? 0 : ((p.handCut || [])[idx] || 0) + ((p.handCutT || [])[idx] || 0); }
function effCost(pi, d, idx) {
  const p = S.players[pi];
  return Math.max(0, d.cost - (p.discount || 0) - (p.discountT || 0) - handCutAt(p, idx) - auraCut(pi, d));
}
/* 場にいる間コストを下げる力（card.aura.kind="cost"）：tribe＝手札のその種族のキャラ（アスピドケロン）、spell＝魔法すべて、どちらもなし＝クラゲ魔法（オクタ） */
function auraCut(pi, d) {
  if (!d || !S || !S.players[pi]) return 0;
  const seen = new Set();   // once：同じカードが何体いても1体分だけ（12-02 オーナー：オクタを並べて魔法がタダになる「たこぱ」対策）
  return S.players[pi].field.reduce((a, u) => {
    const A = !u.silenced && u.hp > 0 && DEF[u.id] && DEF[u.id].aura; if (!A || A.kind !== "cost") return a;
    const hit = A.tribe ? d.type === "char" && d.tribe === A.tribe : A.spell ? d.type === "spell" : isJellySpell(d);
    if (!hit || (A.once && seen.has(u.id))) return a;
    seen.add(u.id);
    return a + (A.n || 0);
  }, 0);
}
/* 手札から idx のカードを抜く（コスト低下の並びも一緒に） */
function handTake(p, idx) {
  const [id] = p.hand.splice(idx, 1);
  if (p.handCut) p.handCut.splice(idx, 1);
  if (p.handGrow) p.handGrow.splice(idx, 1);
  if (p.handCutT) p.handCutT.splice(idx, 1);
  return id;
}
/* 手札を作り直したとき（入れ替え・マリガン）は、コスト低下も消す */
function handReset(p) { p.handCut = []; p.handCutT = []; p.handGrow = []; }
const handGrowAt = (p, idx) => (p.handGrow || [])[idx] || 0;

/* 対象を選ぶ役割ごとに、どちらのプレイヤーのキャラから選ぶか（any は両方） */
function roleSide(pi, role) { return isEnemyRole(role) ? opp(pi) : pi; }
/* ---------- 押し出し（2026-11-27 オーナー。CONFIG.PUSH_OUT が 1 のときだけ）----------
   場がいっぱいのとき、自分のキャラ1体を墓地へ押し出して、手札のキャラを出せる（push。必ず選ぶ）。
   カードを使ったときに働く「キャラを出す効果」（トークン・墓地から出す・複製・奪うなど）は、押し出すか選べる（pushFx。「押し出さない」も選べる）。
   押し出したキャラは墓地へ行くが、倒された扱いではない（倒されたとき・味方が倒されたときの効果は発動しない）。
   倒されたとき・ターンの始めなど自動で働く効果は、これまでどおり場がいっぱいなら出ない。
   運営用アカウントは、CPU戦などで先に試せる（対人戦は両方の画面でルールがそろわないので、PUSH_OUT が 1 になってから） */
const pushOn = () => !!(CONFIG.PUSH_OUT) || (adminOn() && MODE !== "online");
const SUMMON_KINDS = new Set(["tokenField", "revive", "reviveSel", "cheat", "summon", "callCard", "mendCard"]);
// トークンを出す・墓地から選んで出すは、出す数が決まってから「押し出すキャラを選ぶ」画面を出すので、使う前には聞かない（11-30 天馬の群れ・ヴェール）
const AFTER_PUSH = new Set(["tokenField", "reviveSel"]);
const summonsByEffect = d => playEffects(d).some(e => (SUMMON_KINDS.has(e.kind) && !AFTER_PUSH.has(e.kind)) || (e.kind === "unit" && (e.act === "copy" || e.act === "steal")));
function pushRoles(pi, d) {
  if (!d || !pushOn() || !S || !S.players[pi]) return [];
  const p = S.players[pi], sac = d.pay && d.pay.kind === "sacrifice" ? 1 : 0, out = [];
  let used = p.field.length + voidOf(p).length - sac, can = p.field.length - sac;   // can：押し出せる自分のキャラの数
  if (d.type === "char" && used >= CONFIG.FIELD_MAX) { if (can <= 0) return []; out.push("push"); used--; can--; }
  if (d.type === "char") used++;
  if (summonsByEffect(d) && used >= CONFIG.FIELD_MAX && can > 0) out.push("pushFx");
  return out;
}
/* 押し出す：墓地へ。倒された扱いにしない（効果・数え上げなし） */
function pushOut(pi, uid) {
  const p = S.players[pi], u = p.field.find(x => x.uid === uid);
  if (!u) return false;
  p.field = p.field.filter(x => x !== u);
  const owner = S.players[u.owner != null ? u.owner : pi];   // 奪ったキャラは元の持ち主の墓地へ
  if (!u.replica) { (owner.grave || (owner.grave = [])).push(realId(u)); gyAdd(owner, realId(u)); }
  log(`${pname(pi)}は${cname(u.id)}を墓地へ押し出した。`);
  fx(unitSel(u.uid), "押し出し", "trig"); fx(unitSel(u.uid), "", "die");
  return true;
}
/* 実際に選ぶ必要がある対象（キャラで、その側にキャラがいない効果は選ばずに空振り） */
function neededRoles(pi, d) {
  if (jellyDud(pi, d)) return [];   // 何も起きないので対象は選ばない
  return [...pushRoles(pi, d), ...cardTargetRoles(d).filter(r => targetOpts(pi, r, d).length > (r === "enemy2" ? 1 : 0))];   // 2体目は、2体以上いるときだけ選ぶ
}

/* 使える条件（card.req）：自分の場に（世界の）キャラが N 体以上、または（orEmpty）自分の場が空 */
function reqOK(pi, r) {
  if (r.maxE && S.players[pi].maxE < r.maxE) return false;   // エナジーの最大値が N 以上（過充電などで一時的に増えた分は数えない。召喚歌）
  if (r.maxE && !r.n) return true;
  const f = S.players[pi].field;
  const n = f.filter(u => (!r.world || (DEF[u.id] && DEF[u.id].world === r.world)) && (!r.tribe || (DEF[u.id] && DEF[u.id].tribe === r.tribe))).length;
  return n >= (r.n || 0) || (r.orEmpty && f.length === 0);
}
/* クラゲ魔法は、場にクラゲがいなくても使える（何も起きない。手札を減らすのに使える。オーナー 11-27） */
const jellyDud = (pi, d) => !!(d && isJellySpell(d) && d.req && !reqOK(pi, d.req));
function canPlay(pi, idx) {
  const p = S.players[pi], d = DEF[p.hand[idx]];
  if (!d) return { ok: false, reason: "そのカードはありません" };
  if (d.id === GEAR_ID) return { ok: false, reason: "歯車はこれだけでは使えません" };
  if (d.req && !reqOK(pi, d.req) && !jellyDud(pi, d)) return { ok: false, reason: reqText(d.req) };
  if (jellyDud(pi, d)) return S.over || S.phase !== "play" || S.turn !== pi ? { ok: false, reason: "自分のターンではありません" } : effCost(pi, d, idx) > p.e ? { ok: false, reason: "エナジーが足りません" } : { ok: true };
  if (S.over || S.phase !== "play" || S.turn !== pi) return { ok: false, reason: "自分のターンではありません" };
  if (effCost(pi, d, idx) > p.e) return { ok: false, reason: "エナジーが足りません" };
  const sac = d.pay && d.pay.kind === "sacrifice";
  if (sac && !p.field.length) return { ok: false, reason: "代償にする自分のキャラがいません" };
  if (d.pay && d.pay.kind === "life" && p.hp <= d.pay.n) return { ok: false, reason: "代償の体力が足りません" };
  if (d.type === "char" && fieldFull(p) && !sac && !(pushOn() && p.field.length)) return { ok: false, reason: voidOf(p).length ? "空いている場所がありません（亜空間のキャラが戻る場所です）" : "場がいっぱいです" };
  if (d.type === "spell" && d.effects.some(e => e.kind === "banishOwn") && d.effects.every(e => e.kind === "banishOwn") && !p.field.length) return { ok: false, reason: "自分の場にキャラがいません" };
  // 第3弾
  if (d.effects.some(e => e.kind === "cheat") && !p.hand.some((id, i) => i !== idx && DEF[id] && DEF[id].type === "char" && (!d.effects.find(e => e.kind === "cheat").tribe || DEF[id].tribe === d.effects.find(e => e.kind === "cheat").tribe))) return { ok: false, reason: "手札に出せる海獣がいません" };
  if (d.effects.some(e => e.kind === "cheat") && fieldFull(p) && !(pushOn() && p.field.length)) return { ok: false, reason: "場がいっぱいです" };
  if (d.type === "spell" && d.effects.some(e => e.kind === "pact") && !p.field.length) return { ok: false, reason: "自分の場にキャラがいません" };
  { const t = d.effects.find(e => e.kind === "toss"), pe = playEffects(d), pre = t && !t.ctype ? pe.slice(0, Math.max(0, pe.indexOf(t))).filter(e => e.kind === "player" && e.act === "draw" && e.who === "self").reduce((a, e) => a + (e.n || 1), 0) : 0;   // 先に引く効果があれば、その枚数も数える（亡国の旗手：2枚引いて2枚捨てる）
    if (t && p.hand.filter((id, i) => i !== idx && id !== GEAR_ID && DEF[id] && (!t.ctype || DEF[id].type === t.ctype)).length + pre < (t.n || 1)) return { ok: false, reason: `捨てる${t.ctype === "char" ? "キャラ" : "カード"}が手札に${t.n > 1 ? t.n + "枚" : ""}ありません` }; }
  if (d.type === "spell" && d.effects.some(e => e.kind === "scales") && !S.players.every(q => q.field.some(u => u.hp > 0))) return { ok: false, reason: "おたがいの場にキャラが1体以上いるときだけ使えます" };
  if (d.type === "spell" && d.effects.length && d.effects.every(e => e.cond === "ghostArmy" || e.cond === "gyGhostGE") && d.effects.every(e => e.cond === d.effects[0].cond) && !condOK(pi, d.effects[0], null)) return { ok: false, reason: condText(d.effects[0], false).replace(/ば$/, "ば使えます") };
  if (d.type === "spell" && !d.pay && d.effects.length && d.effects.every(e => e.kind === "reviveSel") && !reviveCands(pi, d.effects[0]).length) return { ok: false, reason: "墓地に出せる亡霊がいません" };
  if (d.type === "spell" && d.effects.length && d.effects.every(e => e.kind === "merge") && !d.effects.some(e => p.field.filter(u => u.id === e.card).length >= e.n)) return { ok: false, reason: "合体に必要なキャラがそろっていません" };
  // 相手のキャラにしか効かない魔法（天罰の光・吹雪など）は、相手の場が空なら使えない（無駄打ち防止）
  const enemyOnly = e => e.kind === "unit" && sideOfTo(e.to) === "enemy" && e.to !== "enemyF" && e.to !== "enemyRandF" && e.to !== "enemyRandFC" && ["dmg", "destroy", "freeze", "atk"].includes(e.act) && (e.act !== "atk" || e.n < 0);
  // ただし0コストのトークンの魔法（狐火）は、相手の場が空でも使える（当たらないだけ。化かしで手札を安くするため。オーナー 11-27）
  if (d.type === "spell" && !(d.token && !d.cost) && d.effects.length && d.effects.every(enemyOnly) && !S.players[opp(pi)].field.length)
    return { ok: false, reason: "相手の場にキャラがいません" };
  // 魔法は対象がいないと使えない（キャラは対象がいなくても出せる）
  if (d.type === "spell") {
    for (const r of cardTargetRoles(d)) {
      if (r === "enemy2") continue;   // 2体目は「まで」
      if (!targetOpts(pi, r, d).length) return { ok: false, reason: roleWorld(d, r) ? `対象にできる${WORLDS[roleWorld(d, r)]}のキャラがいません` : r === "enemy" ? (S.players[opp(pi)].field.length ? "対象に選べる相手キャラがいません（隠密・呪文耐性）" : "対象の相手キャラがいません") : "対象の自分のキャラがいません" };
    }
  }
  return { ok: true };
}

/* 古い形式（対象のuidだけ）も受け付ける */
function normTargets(pi, d, t) {
  if (t && typeof t === "object") return t;
  const roles = neededRoles(pi, d);
  return t == null || !roles.length ? {} : { [roles[0]]: t };
}

/* 歯車を「使ってもよい」カードで、いま選べるか（手札の歯車が足りるときだけ聞く） */
function gearChoice(pi, idx) {
  const p = S.players[pi], d = DEF[p.hand[idx]];
  return !!(d && typeof d.gear === "number" && gearsOf(p) >= d.gear);
}
function playCard(pi, idx, targetsIn, useGear) {
  const p = S.players[pi], id = p.hand[idx], d = DEF[id];
  if (!d || !canPlay(pi, idx).ok) return false;
  const dud = jellyDud(pi, d);
  const targets = normTargets(pi, d, targetsIn);
  const roles = neededRoles(pi, d);
  const spend = d.gear === "all" ? gearsOf(p) : useGear && gearChoice(pi, idx) ? d.gear : 0;
  const gearKnown = typeof d.gear === "number" || d.gear === "all" ? spend > 0 : undefined;
  for (const r of roles) {
    if (!targetOpts(pi, r, d, gearKnown).includes(targets[r])) return false;
  }
  if (targets.enemy2 != null && targets.enemy2 === targets.enemy) return false;   // 2体目は1体目とちがうキャラ
  if (targets.push != null && targets.push === targets.pushFx) return false;   // 押し出すのは別々のキャラ
  const cost = effCost(pi, d, idx);
  const grow = handGrowAt(p, idx);
  handTake(p, idx);
  p.e -= cost;
  p.played = (p.played || 0) + 1;   // このターンに使ったカードの数（コンボの条件）
  p.discount = 0; p.discountT = 0;
  const tnames = roles.filter(r => !["sacrifice", "push", "pushFx"].includes(r)).map(r => { if (targets[r] === "face") return pname(opp(pi)); const u = findUnit(targets[r]); return u ? cname(u.id) : ""; }).filter(Boolean);
  log(`${pname(pi)}：${cname(id)}を${d.type === "char" ? "召喚" : "使用"}${tnames.length ? `（対象：${tnames.join("・")}）` : ""}。`);
  sfx("play");
  // 決め手の専用演出。大行進・召喚歌は出すキャラを選んだあとに見せる（11-30 オーナー）
  const finAfter = typeof FINISHERS !== "undefined" && FINISHERS[id] && FINISH_AFTER.includes(id);
  if (finAfter) { fx("cast", id, "cast" + pi); S.finPend = { pi, id }; }
  else if (typeof FINISHERS !== "undefined" && FINISHERS[id]) fx("finisher", id, "fin" + pi);
  else if (["ur", "legend"].includes(d.rarity) && !d.token) fx("cutin", id, "cutin" + pi);   // UR・レジェンドはカットイン
  else fx("cast", id, "cast" + pi);
  // 代償
  if (d.pay && d.pay.kind === "life") { p.hp -= d.pay.n; log(`代償として${pname(pi)}の体力を${d.pay.n}払った。`); fx(playerSel(pi), "-" + d.pay.n, "dmg"); }
  if (d.pay && d.pay.kind === "sacrifice") {
    const u = p.field.find(x => x.uid === targets.sacrifice);
    if (u) { log(`代償として${cname(u.id)}を破壊した。`); u.hp = 0; u.destroyed = true; fx(unitSel(u.uid), "破壊", "dmg"); p.field = p.field.filter(x => x !== u); onDeath(pi, u); }
  }
  // 押し出し：場を空けてから出す（倒された扱いではない）
  [targets.push, targets.pushFx].forEach(t => { if (t != null && t !== "skip") pushOut(pi, t); });
  if (spend) { spendGears(p, spend); log(`歯車を${spend}枚使った。`); fx(playerSel(pi), `歯車-${spend}`, "gear"); stat(pi, "gear", spend); }
  else if (d.gear === "all") log("使える歯車がなかった。");
  let self = null;
  if (d.type === "char") {
    self = addUnit(pi, id);
    if (grow && d.grow.stat) { self.atk += grow; self.hp += grow; self.maxHp += grow; }
    // 先にキャラが場に降り立つのを見せてから、登場時効果を発動する
    if (playEffects(d).length) fx(unitSel(self.uid), id, "land");
    if (kw(self, "guard")) fx(unitSel(self.uid), "守護", "guard");
  }
  S.gearSpent = spend; S.bouncedNow = 0; S.hitNow = 0; S.castWorld = d.world; S.milled = null; S.killNow = 0;
  S.dmgBonus = grow && d.grow.dmg ? grow : 0;
  S.numBonus = grow && d.grow.num ? grow : 0;
  // 揺らぎ：使ったときに中身が決まる（ランダム）
  let runD = d;
  if (Array.isArray(d.sway) && d.sway.length) {
    const opt = d.sway[Math.floor(Math.random() * d.sway.length)];
    if (DEF[opt]) { runD = DEF[opt]; log(`${cname(id)}の中身は「${cname(opt)}」だった！`); fx("reveal", opt, `reveal:${pi}:中身が決まった`); }
  }
  if (dud) log(`場に【クラゲ】がいないので、${cname(id)}は何も起こさなかった。`);
  else try { runEffects(pi, runD, runD === d ? targets : {}, self); } finally { S.gearSpent = 0; S.dmgBonus = 0; S.numBonus = 0; S.recycled = 0; S.milled = null; }
  if (S.finPend && !S.pick) finFire();   // 選ぶものがなかった（墓地に出せる亡霊がいない など）
  if (isJellySpell(d)) p.jellyN = (p.jellyN || 0) + 1;   // この対戦で使ったクラゲ魔法の数（満ち潮の夜）
  stat(pi, d.type === "spell" ? "spell" : "char");
  if (d.type === "spell") { trigUnits(pi, "spell"); (p.used || (p.used = [])).push(id); gyAdd(p, id); }   // 使った魔法（墓地の画面で見せる）
  trigUnits(pi, "cardPlay", self, { card: id });
  // 手札で小さくなるカード：使ったカードの世界・種類が合えば、手札にある間ずっとコストが下がる
  p.hand.forEach((hid, i) => { const h = DEF[hid], k = h && h.shrink;
    // k.card：そのカード（狐火など）を使ったときだけ
    if (k && (!k.card || k.card === id) && (!k.world || k.world === d.world) && (!k.ctype || k.ctype === d.type)) { (p.handCut || (p.handCut = []))[i] = ((p.handCut[i]) || 0) + k.n; }
    const g = h && h.grow;
    if (g && (!g.world || g.world === d.world) && (!g.ctype || g.ctype === d.type)) { (p.handGrow || (p.handGrow = []))[i] = ((p.handGrow[i]) || 0) + g.n; } });
  cleanup();
  if (!checkWin()) render();
  return true;
}

/* 場のキャラの「本当のカード」（写し取ったイドラはイドラ） */
const realId = u => (u && u.skin && DEF[u.skin]) ? u.skin : u.id;
function addUnit(pi, id) {
  const d = DEF[id];
  const u = { uid: ++S.uidN, id, atk: d.atk, hp: d.hp, maxHp: d.hp, born: S.turnNo, ready: (d.keywords.includes("haste") || d.keywords.includes("rush")) && !d.keywords.includes("noattack") && !calmOn(pi) };
  S.players[pi].field.push(u);
  if (S.boss && S.boss.bp && S.boss.phase === 1 && pi === 0) bpSee(id);
  trigUnits(pi, "allyEnter", u);
  return u;
}
/* ---------- 体力が2本のボス（アルビオン。11-30）----------
   設計図：ボスの横の装置（場のキャラではないので、何も触れられない）。プレイヤーが出したキャラのうち、
   コストが一番高いもの（同じなら攻撃力が高いもの）を覚える。特殊勝利のキャラ・トークンの顔などは読み取らない。
   前半の体力を0にすると本気：あふれたダメージは消える・プレイヤーのそのターンは終わる・両方の場を全体破壊（不壊は残る）・
   体力が後半の分になり結界が付く・設計図が崩れて「白い複製体」（元のカードの数値と能力。登場時の効果は出ない）が出る */
function bpSee(id) {
  const c = DEF[id]; if (!c || c.type !== "char" || /^b-/.test(id) || (c.effects || []).some(e => e.kind === "winTimer")) return;
  const r = S.boss.rec && DEF[S.boss.rec];
  if (!r || c.cost > r.cost || (c.cost === r.cost && (c.atk || 0) > (r.atk || 0))) S.boss.rec = id;
}
function bossPhase2() {
  const B = S.boss, b = S.players[1];
  B.phase = 2; B.trans = true; B.halt = true;   // trans：演出の途中（体力0のままでも決着にしない）
  const g = S;
  const st = {
    icon() { if (B.face2 && DEF[B.face2]) b.icon = B.face2; log(`${pname(1)}が本気になった！`); },
    wipe() { [0, 1].forEach(pi => S.players[pi].field.filter(u => u.hp > 0).forEach(u => fxDestroy(u))); cleanup(); },
    hp() { b.hp = B.hp2; b.maxHp = b.hp; log(`${pname(1)}の体力が${b.hp}に戻った。`); },
    ward() { b.ward = 1; log(`${pname(1)}は結界を張った。`); return true; },
    replica() {   // 12-01 オーナー：本気の直後に出すと実質速攻になるので、ボスの次のターンの始めに出す
      if (B.rec && DEF[B.rec]) { B.pendRep = B.rec; log(`設計図が赤く脈打つ……次のターン、${cname(B.rec)}の「白い複製体」が現れる。`); }
      else log("設計図は何も記録していなかった。");
      return null;
    },
    done() {
      delete B.rec; B.trans = false;
      // プレイヤーのターンの途中なら、そのターンはここで終わる
      if (S.turn === 0 && !S.over && !SIM) { ui = { sel: null, mode: null }; B.halt = false; endTurn(0); }
      else B.halt = false;
      if (!SIM) render();
    }
  };
  if (SIM || MODE !== "cpu" || typeof document === "undefined") { B.rage = true; st.icon(); st.wipe(); st.hp(); st.ward(); st.replica(); st.done(); return; }
  AlbionRise.play(g, B, st);
}
/* 再創造の演出（12-03）：白い光が墓地から山札へ還る。重ね板だけを動かす（#app には効果をかけない） */
function bossRecreateFx() {
  if (typeof document === "undefined") return;
  const R = Motion.reduced, ms = R ? 1100 : 2400;
  const v = document.createElement("div"); v.className = "alb-recreate" + (R ? " rd" : ""); v.setAttribute("role", "status");
  v.innerHTML = `<i class="rc-veil"></i><i class="rc-line"></i>${Array.from({ length: R ? 0 : 14 }, (_, i) => `<i class="rc-mote" style="--x:${(6 + (i * 37) % 88)}%;--d:${(i % 7) * 0.09}s;--s:${0.6 + (i % 4) * 0.25}"></i>`).join("")}
    <div class="rc-text"><b>再 創 造</b></div>`;
  document.body.appendChild(v);
  try { Sound.play("creak"); setTimeout(() => { try { Sound.play("wardUp"); } catch (e) {} }, R ? 300 : 900); } catch (e) {}
  setTimeout(() => v.remove(), ms + 100);
  Motion.hold(ms);
}
/* 設計図から白い複製体を出す（ボスの本気のあとの最初のターンの始め） */
function bossSpawnReplica() {
  const B = S.boss, id = B.pendRep, b = S.players[1]; delete B.pendRep;
  if (!id || !DEF[id]) return;
  if (fieldFull(b)) { log("場に空きがなく、白い複製体は現れなかった。"); return; }
  const go = () => {
    const u = addUnit(1, id); u.replica = true;
    log(`設計図が崩れ、${cname(id)}の「白い複製体」が現れた！`);
    if (!SIM) { fx(unitSel(u.uid), id, "land"); fx(unitSel(u.uid), "白い複製体", "trig"); try { Sound.play("rare", 2); Sound.play("burst"); } catch (e) {} }
  };
  if (SIM || typeof document === "undefined") return go();
  // 設計図の札から、白い光がボスの場へ飛ぶ
  const from = document.querySelector("#app .bp-badge"), to = document.querySelector('#app .field[data-zone="1"] .slot:not(:has([data-uid]))') || document.querySelector('#app .field[data-zone="1"]');
  if (from && to && !Motion.reduced) {
    const a = from.getBoundingClientRect(), c = to.getBoundingClientRect(), o = document.createElement("i"); o.className = "ar-orb"; document.body.appendChild(o);
    try { o.animate([{ left: a.left + a.width / 2 + "px", top: a.top + a.height / 2 + "px", opacity: 0, scale: .4 }, { opacity: 1, scale: 1.2, offset: .2 }, { left: c.left + c.width / 2 + "px", top: c.top + c.height / 2 + "px", opacity: 1, scale: 2 }], { duration: 700, easing: "cubic-bezier(.5,0,.3,1)", fill: "forwards" }); } catch (e) {}
    setTimeout(() => o.remove(), 760); try { Sound.play("flip"); } catch (e) {}
    Motion.hold(800);
  }
  go();
}
/* 本気の演出（11-30 オーナー：力を入れる）。順番：倒した……？→鼓動→本気の絵→両方の場を破壊→体力の回復→結界→設計図から白い複製体。
   タップで一気に最後まで進む。動きを減らす設定では短く */
const AlbionRise = {
  // 12-01 オーナー：倒したあとの間を長く、ひびと震えを鼓動のように、本気の前にボス登場と同じ帯（赤）、曲を一気に上げる、全体除去をわかりやすく
  play(g, B, st) {
    const R = Motion.reduced, k = R ? 0.35 : 1;
    const app = document.getElementById("app");
    const v = document.createElement("div"); v.className = "alb-rise"; v.setAttribute("role", "alert");
    const art = DEF[B.face2] && DEF[B.face2].art;
    // ひび：ボスの顔のあたり（上の真ん中）から、3回の鼓動で広がる。stage 1→2→3
    const cracks = [
      [1, [50, 2, 46, 12, 49, 20]], [1, [50, 2, 55, 10, 53, 18]], [1, [46, 12, 40, 16]], [1, [55, 10, 61, 13]],
      [2, [49, 20, 42, 34, 45, 46]], [2, [53, 18, 60, 30, 57, 42]], [2, [40, 16, 26, 24, 18, 22]], [2, [61, 13, 74, 20, 84, 18]], [2, [42, 34, 32, 38]], [2, [60, 30, 70, 36]],
      [3, [45, 46, 36, 62, 40, 80, 30, 100]], [3, [57, 42, 66, 58, 62, 76, 72, 100]], [3, [18, 22, 6, 30, 0, 28]], [3, [84, 18, 94, 26, 100, 24]], [3, [32, 38, 14, 50, 0, 56]], [3, [70, 36, 86, 48, 100, 54]], [3, [36, 62, 20, 70]], [3, [66, 58, 82, 66]]];
    const tape = `<span>${"DANGER ◆ DANGER ◆ ".repeat(10)}</span>`;
    v.innerHTML = `<i class="ar-gold"></i>
      <svg class="ar-crack" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${cracks.map(([st2, c], j) => `<g class="c${st2}" style="--d:${((j % 6) * .05).toFixed(2)}s"><polyline class="glow" points="${c.join(" ")}"/><polyline class="core" points="${c.join(" ")}"/></g>`).join("")}</svg>
      <i class="ar-tint"></i><i class="ar-vig"></i><i class="ar-slash"></i>
      <div class="ar-tape top">${tape}</div><div class="ar-tape bottom">${tape}</div>
      <div class="ar-reveal">${art ? `<div class="ar-art" style="background-image:url('${esc(art)}')"></div>` : ""}<i class="ar-flash"></i><i class="ar-redge"></i></div>
      <i class="ar-ring"></i><i class="ar-ring r2"></i><i class="ar-wipeflash"></i>
      <small class="ar-skip">タップで進む</small>`;
    document.body.appendChild(v);
    const snd = (n, l) => { try { Sound.play(n, l); } catch (e) {} };
    const vib = p => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} };
    const avatar = () => document.querySelector('#app .avatar[data-player="1"]');
    // 鼓動：画面全体（#app）を拡大すると iPhone で重く落ちるので、重ね板だけを揺らす（12-01）
    const beat = (n, strong) => { v.classList.remove("hb", "hb2"); void v.offsetWidth; v.classList.add(strong ? "hb2" : "hb"); snd("face"); vib(strong ? [70, 90, 110] : [40, 80, 60]); };
    let fast = false, i = 0, timer = null;
    const steps = [
      // 1. 倒した……ように見える（ボスの顔が灰色に沈み、勝ったような金の光）。長めの間
      [0, () => { const a = avatar(); if (a) a.classList.add("alb-crack"); v.classList.add("s-down"); snd("destroy"); vib(40); }],
      [600, () => snd("rare")],
      // 2. 鼓動3回：ひびが広がり、画面が震え、赤く沈んでいく
      [2000, () => { v.classList.add("s-c1"); beat(1); }],
      [2750, () => { v.classList.add("s-c2", "s-tint"); beat(2); snd("wardBreak"); }],
      [3450, () => { v.classList.add("s-c3", "s-beat"); beat(3, true); snd("wardBreak", 2); snd("hit"); }],
      // 3. 赤い帯がすべり込み、画面を斜めに裂く光。曲を「臨界」へ
      [4150, () => { B.rage = true; v.classList.add("s-tape"); snd("swing"); vib([30, 30, 30]); }],
      [4550, () => { v.classList.add("s-slash"); snd("burst"); }],
      // 4. 本気の絵
      [5000, () => { st.icon(); v.classList.remove("s-tint", "hb", "hb2"); const a = avatar(); if (a) a.classList.remove("alb-crack"); v.classList.remove("s-down", "s-beat", "s-c1", "s-c2", "s-c3", "s-slash"); v.classList.add("s-reveal"); render(); snd("burst", 2); vib([30, 40, 220]); }],
      [5250, () => snd("rare", 2)],
      // 5. 全体破壊：ボスの顔から赤い衝撃の輪が広がり、カードが赤く光って順に砕ける
      [6900, () => { v.classList.remove("s-reveal", "s-tape"); v.classList.add("s-wave");
        const a = avatar(); if (a) { const r = a.getBoundingClientRect(); v.style.setProperty("--rx", `${r.left + r.width / 2}px`); v.style.setProperty("--ry", `${r.top + r.height / 2}px`); }
        const els = [...document.querySelectorAll("#app .field [data-uid]")];
        els.forEach(el => el.classList.add("ar-doom"));
        els.forEach((el, j) => setTimeout(() => { if (!fast && S === g) { try { Motion.shatter(el); } catch (e) {} if (j < 5) snd("destroy"); } }, (350 + j * 110) * k));
        snd("burst", 2); vib([60, 40, 120]); v.classList.remove("hb", "hb2"); void v.offsetWidth; v.classList.add("hb2"); }],
      [8000, () => { st.wipe(); render(); }],
      // 6. 体力の回復 → 結界 → 設計図が赤く脈打つ（次のターンに白い複製体）
      [8600, () => { st.hp(); render(); fx(playerSel(1), `+${S.players[1].hp}`, "heal"); const a = avatar(); if (a) a.classList.add("alb-revive"); snd("heal", 2); }],
      [9300, () => { if (st.ward()) { render(); fx(playerSel(1), "結界", "wardup"); snd("wardUp"); } }],
      [10000, () => { st.replica(); render(); snd("creak"); const av = avatar(); if (av) av.classList.remove("alb-revive"); }],
      [10900, () => { v.classList.add("out"); setTimeout(() => v.remove(), 300); st.done(); }]
    ];
    const run = () => {
      if (S !== g) { v.remove(); return; }
      const [, fn] = steps[i++]; try { fn(); } catch (e) { console.error(e); }
      if (i >= steps.length) return;
      if (fast) return run();
      timer = setTimeout(run, (steps[i][0] - steps[i - 1][0]) * k);
    };
    v.addEventListener("click", () => { if (fast) return; fast = true; clearTimeout(timer); v.classList.add("fast"); run(); });
    timer = setTimeout(run, 0);
  }
};

function runEffects(pi, d, targets, self, list) {
  const prev = S.randUsed; S.randUsed = new Set();
  const L = list || playEffects(d);
  S.inPlay = (S.inPlay || 0) + 1;   // カードを使ったときの効果の中（自動で働く効果では押し出さない）
  try {
    for (let i = 0; i < L.length; i++) {
      const had = !!S.pick;
      effect(pi, L[i], targets, self);
      // 人が選ぶ画面を開いたら、残りの効果は選び終わってから（舟唄：捨ててから引く）
      if (!had && S.pick && S.pick.pi === pi) { if (i + 1 < L.length) S.pick.rest = { card: d.id, i: i + 1, targets: targets || {}, self: self ? self.uid : null }; break; }
    }
  } finally { S.randUsed = prev; S.inPlay = Math.max(0, (S.inPlay || 1) - 1); if (!S.inPlay) delete S.inPlay; }
}
/* 選ぶ画面のあとに、残っていた効果を続ける */
function runRest(pi, R) {
  const d = DEF[R.card]; if (!d) return;
  const self = R.self != null ? findUnit(R.self) : null;
  runEffects(pi, d, R.targets || {}, self, playEffects(d).slice(R.i));
}

/* 効果の条件を満たしているか */
function condOK(pi, e, self) {
  const p = S.players[pi];
  switch (e.cond) {
    case "hpLE": return p.hp <= e.cn;
    case "worldGE": return p.field.filter(u => u.hp > 0 && (!e.cworld || (DEF[u.id] && DEF[u.id].world === e.cworld))).length >= e.cn;
    case "combo": return (p.played || 0) >= 2;   // いま使っているカードを含めて2枚目以上
    case "playedGE": return (p.played || 0) - 1 >= e.cn;   // 詠唱N：このカードより先に N 枚
    case "handZero": return p.hand.length === 0;
    case "handGE": return p.hand.length >= e.cn;
    case "maxEGE": return p.maxE >= e.cn;
    case "gearPaid": return (S.gearSpent || 0) > 0;
    case "recycled": return (S.recycled || 0) > 0;
    case "bounced": return (S.bouncedNow || 0) > 0;
    case "hitEnemy": return (S.hitNow || 0) > 0;
    case "gearNone": return !(S.gearSpent > 0);
    case "hurtLT": return !!self && (self.hurt || 0) < e.cn;    // マモル：ダメージを受けて生き残った回数（survive のたびに1増える）
    case "hurtEQ": return !!self && (self.hurt || 0) === e.cn;
    case "milledGhost": return (S.milled || []).some(isGhostCard);
    case "killedNow": return (S.killNow || 0) > 0;
    case "tribeGE": return p.field.filter(u => u.hp > 0 && DEF[u.id] && DEF[u.id].tribe === e.ctribe).length >= e.cn;
    case "gyGhostGE": return gyChars(p).filter(isGhostCard).length >= e.cn;
    case "ghostArmy": return p.field.length > 0 && p.field.every(u => kw(u, "ghost")) && gyChars(p).length >= e.cn;
  }
  return true;
}
/* uid から場のキャラを探す（どちらの場でも） */
function findUnit(uid) { for (const p of S.players) { const u = p.field.find(x => x.uid === uid); if (u) return u; } return null; }
function sideOf(u) { return S.players.findIndex(p => p.field.includes(u)); }
/* 汎用「キャラに効果」の対象を集める */
function unitTargets(pi, e, targets, self) {
  const me = S.players[pi], en = S.players[opp(pi)];
  const wf = u => unitMatch(u, e);
  const rnd = a => a.length ? [a[Math.floor(Math.random() * a.length)]] : [];
  switch (e.to) {
    // 同じカードに「相手キャラか相手プレイヤー」の効果もあると、選んだ対象は enemyF に入る（歯車式カタパルトなど）
    case "enemy1": { const t = targets.enemy != null ? targets.enemy : targets.enemyF; const u = en.field.find(x => x.uid === t && wf(x)); return u ? [u] : []; }
    case "enemy2": { const u = en.field.find(x => x.uid === targets.enemy2 && x.uid !== targets.enemy && wf(x)); return u ? [u] : []; }
    case "enemyTop": { const L = en.field.filter(x => x.hp > 0 && wf(x)); if (!L.length) return []; const hi = Math.max(...L.map(x => x.atk)); return rnd(L.filter(x => x.atk === hi)); }
    case "enemyTough": { const L = en.field.filter(x => x.hp > 0 && wf(x)); if (!L.length) return []; const hi = Math.max(...L.map(x => x.hp)); return rnd(L.filter(x => x.hp === hi)); }   // 今の体力が一番高い（オルカ）
    case "enemyLow": { const L = en.field.filter(x => x.hp > 0 && wf(x)); if (!L.length) return []; const lo = Math.min(...L.map(x => DEF[x.id].cost)); return rnd(L.filter(x => DEF[x.id].cost === lo)); }
    case "own1": { const u = me.field.find(x => x.uid === targets.own && x !== self && wf(x)); return u ? [u] : []; }
    case "any1": { const u = findUnit(targets.any); return u && u !== self && wf(u) ? [u] : []; }
    case "enemyF": { if (targets.enemyF === "face") return ["face"]; const u = en.field.find(x => x.uid === targets.enemyF); return u ? [u] : []; }
    case "enemyRand": {
      // 1枚のカードで「ランダムな相手キャラ」を何回か選ぶとき、ダメージ以外（変身・凍結など）は同じキャラを2回選ばない
      const used = e.act !== "dmg" && S.randUsed;
      let pool = en.field.filter(x => x.hp > 0 && canRandom(x) && wf(x));
      if (used) { const rest = pool.filter(x => !used.has(x.uid)); if (rest.length) pool = rest; else if (used.size) pool = []; }
      const r = rnd(pool); if (used && r[0]) used.add(r[0].uid); return r;
    }
    case "enemyRandF": return rnd([...en.field.filter(x => x.hp > 0 && canRandom(x) && wf(x)), "face"]);
    case "enemyRandFC": { const L = en.field.filter(x => x.hp > 0 && canRandom(x) && wf(x)); return L.length ? rnd(L) : ["face"]; }   // キャラがいればキャラ、いなければ相手プレイヤー（スキュラ）
    case "anyRand": return rnd([...en.field.filter(x => x.hp > 0 && canRandom(x)), ...me.field.filter(x => x.hp > 0 && x !== self)].filter(wf));
    case "ownRand": return rnd(me.field.filter(x => x.hp > 0 && x !== self && wf(x)));
    case "enemyAll": return en.field.filter(wf);
    case "ownAll": return me.field.filter(wf);
    case "all": return [...en.field, ...me.field].filter(wf);
    case "foe": { const u = en.field.find(x => x.uid === targets.foe); return u ? [u] : []; }   // 攻撃する相手（strike のときだけ）
    case "self": return self && (self.hp > 0 || (DEF[self.id] && DEF[self.id].hp === 0 && !self.destroyed)) && me.field.includes(self) ? [self] : [];   // 0/0 から歯車で強くなるキャラも対象にする
  }
  return [];
}
function unitEffect(pi, e, targets, self) {
  const me = S.players[pi], n = e.n;
  const list = unitTargets(pi, e, targets, self);
  if (!list.length) return;
  if (list.some(u => u !== "face" && u !== self && sideOf(u) !== pi)) S.hitNow = (S.hitNow || 0) + 1;   // 「相手キャラに効果が当たったら」の条件用
  if (["enemyAll", "ownAll", "all"].includes(e.to)) log(`${e.to === "enemyAll" ? "相手キャラ全体" : e.to === "ownAll" ? "自分のキャラ全体" : "すべてのキャラ"}に効果。`);
  if (e.act === "dmg") boltFx(pi, self, list.map(u => (u === "face" ? playerSel(opp(pi)) : unitSel(u.uid))));
  // 全体・複数に効く効果は、演出をいっぺんに出して最後に1回だけ待つ
  const multi = list.length > 1 && !SIM;
  if (multi) S.fxMulti = true;
  try { unitEach(pi, e, list, self, me, n); } finally { if (multi) { S.fxMulti = false; if (["freeze", "silence", "transform", "bounce", "shuffle", "banish"].includes(e.act)) fx("wait", "", "wait:300"); } }
}
function unitEach(pi, e, list, self, me, n) {
  list.forEach(u => {
    if (u === "face") {
      if (e.act === "dmg") { log(`${pname(opp(pi))}に${n}ダメージ。`); hitPlayer(opp(pi), n); }
      return;
    }
    const side = sideOf(u); if (side < 0) return;
    switch (e.act) {
      case "dmg": if (e.to === "enemyRand" || e.to === "enemyRandF" || e.to === "enemyRandFC") log(`${cname(u.id)}に${n}ダメージ。`); { const was = u.hp; hitUnit(u, n); if (was > 0 && u.hp <= 0) S.killNow = (S.killNow || 0) + 1; } break;
      case "destroy": fxDestroy(u); break;
      case "bottom": bounce(side, u, "bottom"); break;
      case "freeze": freezeUnit(u); break;
      case "unfreeze": {
        if (!u.frozen && !u.thawed) break;   // 行動不能でないキャラには何もしない
        if (u.noThaw) { log(`${cname(u.id)}は呼び出されたばかりで、まだ動けない。`); break; }   // 召喚歌で出したキャラ：2ターンの猶予は解除できない（オーナー 11-27）
        u.frozen = false;
        if (u.thawed && S.turn === side && !u.swings && !kw(u, "noattack")) { u.ready = true; u.thawed = false; }
        u.thawed = false;
        log(`${cname(u.id)}の行動不能が解けた。`); fx(unitSel(u.uid), "解除", "heal");
        if (n > 0) buff(u, n, 0);   // 解除できたキャラだけ攻撃力を上げる
        break;
      }
      case "atk": if (n >= 0) { buff(u, n, 0); if (e.turn) u.tmpAtk = (u.tmpAtk || 0) + n; } else debuff(u, -n); break;
      case "hp": if (n >= 0) buff(u, 0, n); else shrinkHp(u, -n); break;
      case "both": if (n >= 0) buff(u, n, n); else { debuff(u, -n); shrinkHp(u, -n); } break;
      case "heal": { const h = Math.min(n, u.maxHp - u.hp); if (h > 0) { u.hp += h; fx(unitSel(u.uid), "+" + h, "heal"); } break; }
      case "grant": grant(u, e); break;
      case "silence": silenceUnit(u); break;
      case "mimic": {   // 白き虚像 イドラ（12-01）：このキャラが相手の元のカードになる（絵はそのまま）。+N/+N。相手は沈黙
        const c = DEF[u.id]; if (!self || self.hp <= 0 || !c || c.type !== "char") break;
        const was = realId(self);
        self.skin = was; self.id = c.id; self.atk = (c.atk || 0) + n; self.hp = (c.hp || 1) + n; self.maxHp = self.hp;
        self.kws = []; delete self.lostKws; self.silenced = false; self.shieldUsed = false; self.winIn = null;
        log(`${cname(was)}は${cname(c.id)}の姿と力を写し取った（${self.atk}/${self.hp}）。`); fx(unitSel(self.uid), "写し取り", "trig");
        silenceUnit(u);
        break;
      }
      case "eatKw": {   // 白き暴食 グラトニー（12-01）：攻撃する前に、相手の能力を奪う
        if (!self || self.hp <= 0) break;
        const has = k => kw(u, k) && !(k === "shield" && u.shieldUsed) && !(k === "stealth" && u.revealed);
        // 12-01 オーナー：欠点（死の宣告・亡霊・手札に戻る・不動）も例外なく奪う（不動を奪うと、そのあとはもう攻撃できない）
        const pool = [...new Set([...(DEF[u.id].keywords || []), ...(u.kws || [])])].filter(k => KEYWORDS[k] && has(k));
        if (!pool.length) { log(`${cname(u.id)}には奪えるキーワード能力がなかった。`); break; }
        // 1つなら、戦いに効く順（毒→聖盾→吸収→2回攻撃→…）。同じ順位はランダム
        const ORD = ["poison", "shield", "lifesteal", "twice", "unbreakable", "reef", "elusive", "steadfast", "pierce", "trample", "guard", "silenceproof", "regen", "haste", "rush", "stealth"];
        const rk = k => { const i = ORD.indexOf(k); return i < 0 ? 99 : i; };
        const take = n >= 9 ? pool : pool.sort(() => Math.random() - .5).sort((a, b) => rk(a) - rk(b)).slice(0, n);
        take.forEach(k => { u.lostKws = [...new Set([...(u.lostKws || []), k])]; u.kws = (u.kws || []).filter(x => x !== k); if (k === "shield") self.shieldUsed = false; grant(self, { kw: k }); });
        log(`${cname(self.id)}は${cname(u.id)}の${take.map(k => KEYWORDS[k].label).join("・")}を奪った！`); fx(unitSel(u.uid), "奪われた", "silence");
        break;
      }
      case "bounce": bounce(side, u, "hand"); break;
      case "shuffle": bounce(side, u, "deck"); break;
      case "banish": banishUnit(side, u); break;
      case "swap": swapStats(u); break;
      case "reset": {   // カードの元の攻撃力・体力に戻す（受けたダメージで元より低い体力は、そのまま）
        const d = DEF[u.id]; if (!d || d.type !== "char") break;
        stripAura(u);
        if (u.atk === d.atk && u.maxHp === d.hp) break;
        delete u.tmpAtk;
        u.atk = d.atk; u.maxHp = d.hp; u.hp = Math.min(u.hp, u.maxHp);
        log(`${cname(u.id)}の攻撃力と体力が元に戻った。`); fx(unitSel(u.uid), "元に戻る", "trig");
        break;
      }
      case "transform": {
        const t = DEF[e.card], before = cname(u.id);
        if (t && t.type === "char") { u.id = t.id; u.atk = t.atk; u.hp = t.hp; u.maxHp = t.hp; u.silenced = false; }
        else { u.atk = 1; u.hp = 1; u.maxHp = 1; u.silenced = true; }
        u.kws = []; u.armorPlus = 0; u.frozen = false; u.winIn = null; u.auraA = 0; u.auraH = 0; delete u.lostKws;
        log(`${before}は${t ? cname(t.id) : "1/1"}に変身した。`); fx(unitSel(u.uid), "変身", "poof");
        break;
      }
      case "copy": {
        if (fieldFull(me)) { log("場に空いている場所がなく、複製できなかった。"); break; }
        const c = addUnit(pi, u.id);
        // 受けたダメージ・強化・与えられた能力・沈黙も写す（行動不能と、特殊勝利の数は写さない）
        Object.assign(c, { atk: u.atk - (u.auraA || 0), hp: Math.max(1, u.hp - (u.auraH || 0)), maxHp: u.maxHp - (u.auraH || 0), ...(u.lostKws ? { lostKws: [...u.lostKws] } : {}), kws: [...(u.kws || [])], armorPlus: u.armorPlus || 0, silenced: !!u.silenced, shieldUsed: !!u.shieldUsed,
          ...(u.tmpKws ? { tmpKws: [...u.tmpKws] } : {}), ...(u.tmpArmor ? { tmpArmor: u.tmpArmor } : {}) });
        c.ready = false;
        log(`${cname(u.id)}の複製が現れた。`); fx(unitSel(c.uid), "複製", "heal");
        break;
      }
      case "steal": {
        if (side === pi) break;
        if (fieldFull(me)) { log("自分の場に空きがなく、奪えなかった。"); break; }
        S.players[side].field = S.players[side].field.filter(x => x !== u);
        u.ready = false; u.frozen = false;
        if (u.owner == null) u.owner = side;   // 元の持ち主（手札・山札に戻すときは持ち主へ）
        me.field.push(u);
        log(`${pname(pi)}は${cname(u.id)}を奪った！`); fx(unitSel(u.uid), "奪った", "heal");
        break;
      }
    }
  });
}
/* 効果のダメージ：出どころ（キャラ・魔法）から相手へ光の弾を飛ばす。全体のときは同時に飛ばして、最後の1つだけ待つ */
function boltFx(pi, self, sels) {
  if (SIM || !sels.length) return;
  const src = self && sideOf(self) >= 0 ? unitSel(self.uid) : `cast:${pi}`;
  const w = (self && DEF[self.id] && DEF[self.id].world) || S.castWorld || "myth";
  sels.forEach((t, i) => fx(src, t, `bolt:${w}${i < sels.length - 1 ? ":m" : ""}`));
}
/* 体力を下げる（最大値も下がる。0以下になったら倒れる） */
function shrinkHp(u, n) { if (unbowed(u)) return; u.maxHp = Math.max(0, u.maxHp - n); u.hp = Math.min(u.hp, u.maxHp); fx(unitSel(u.uid), `体力-${n}`, "dmg"); if (u.hp <= 0) u.destroyed = true; }
function playerEffect(pi, e, self) {
  const who = e.who === "self" ? [pi] : e.who === "both" ? [pi, opp(pi)] : [opp(pi)], n = e.n;
  if (e.act === "dmg") boltFx(pi, self, who.map(playerSel));
  who.forEach(q => {
    const p = S.players[q];
    switch (e.act) {
      case "dmg": log(`${pname(q)}に${n}ダメージ。`); hitPlayer(q, n); break;
      case "heal": p.hp += n; log(`${pname(q)}の体力が${n}回復。`); fx(playerSel(q), "+" + n, "heal"); trigUnits(q, "healed", null, { amt: n }); break;
      case "draw": for (let i = 0; i < n; i++) draw(q); break;
      case "discard":
        for (let i = 0; i < n && p.hand.length; i++) discardRandom(q, pi);
        break;
    }
  });
}
/* 歯車：手札に1枠だけ置き、枚数は p.gears で数える */
const gearsOf = p => (p.hand.includes(GEAR_ID) ? (p.gears || 0) : 0);
function addGears(pi, n) {
  const p = S.players[pi];
  if (!p.hand.includes(GEAR_ID)) {
    if (p.hand.length >= CONFIG.HAND_MAX) { log(`${pname(pi)}の手札がいっぱいで、歯車を加えられなかった。`); return; }
    p.hand.push(GEAR_ID); p.gears = 0;
  }
  p.gears = (p.gears || 0) + n;
  log(`${pname(pi)}は歯車を${n}枚手札に加えた（${p.gears}枚）。`);
}
function spendGears(p, n) {
  p.gears = Math.max(0, (p.gears || 0) - n);
  if (!p.gears) { const i = p.hand.indexOf(GEAR_ID); if (i >= 0) handTake(p, i); }
}
/* 墓地の表示用の記録（倒されたキャラ・使った魔法・捨てたカードを、起きた順にまとめる）。
   効果で使う p.grave（倒されたキャラ）・p.used（使った魔法）とは別。表示だけに使う */
function gyAdd(p, id) { (p.gy || (p.gy = [])).push(id); p.lastG = id; }
function gyDel(p, id) { if (!p.gy) return; const i = p.gy.lastIndexOf(id); if (i >= 0) p.gy.splice(i, 1); }
/* 墓地から取り出す（復活・山札に戻す）。倒されたキャラも捨てたキャラも対象（オーナー 11-20）。p.grave にあれば一緒に消す */
function gyChars(p) { return (p.gy || p.grave || []).filter(id => DEF[id] && DEF[id].type === "char" && (!DEF[id].token || isGhostCard(id))); }   // 亡霊のトークン（船幽霊）は亡霊として数え、復活でも出せる（11-29）
/* 自分の墓地のカードを全部山札に戻して切り直す（トークンは消える。亡者の大行進 11-29） */
function gyToDeck(pi) {
  const me = S.players[pi], ids = (me.gy || []).filter(id => DEF[id] && !DEF[id].token);
  me.deck.push(...ids); me.deck = shuffle(me.deck); me.gy = []; me.grave = []; me.used = [];
  log(`${pname(pi)}の墓地のカード${ids.length}枚が山札に戻った。`);
}
function gyTake(p, id) { gyDel(p, id); const g = p.grave || []; const i = g.lastIndexOf(id); if (i >= 0) g.splice(i, 1); }
/* 手札をランダムに1枚捨てる。重なった歯車に当たったら、歯車を1枚だけ失う */
function discardRandom(q, pi) {
  const p = S.players[q];
  if (!p.hand.length) return;
  const i = Math.floor(Math.random() * p.hand.length);
  if (p.hand[i] === GEAR_ID) { spendGears(p, 1); log(`${pname(q)}は歯車を1枚捨て${q === pi ? "た" : "させられた"}（残り${p.gears || 0}枚）。`); return; }
  const id = handTake(p, i); gyAdd(p, id);
  log(`${pname(q)}は${cname(id)}を捨て${q === pi ? "た" : "させられた"}。`);
  fx("reveal", id, `reveal:${q}:捨て${q === pi ? "た" : "させられた"}カード`);
}
function effect(pi, e, targets, self) {
  if (e.cond && !condOK(pi, e, self)) return;
  if (+e.rep > 1) { const one = { ...e, rep: 0, cond: null }; for (let i = 0; i < e.rep && !S.over; i++) effect(pi, one, targets, self); return; }   // N回くり返す（ランダムな対象を毎回選び直す。スキュラ）
  if (e.per === "gear") { const k = S.gearSpent || 0; if (!k) return; e = { ...e, n: e.n * k }; }
  if (e.per === "played") {
    const k = Math.max(0, (S.players[pi].played || 0) - 1); if (!k) return;
    if (e.split) { const one = { ...e, per: null, split: false }; for (let i = 0; i < k && !S.over; i++) { effect(pi, one, targets, self); } return; }   // 1回ずつ、ランダムな対象を選び直す
    e = { ...e, n: e.n * k };
  }
  if (e.per === "milledGhost") { const k = (S.milled || []).filter(isGhostCard).length; if (!k) return; e = { ...e, n: e.n * k }; }
  if (e.per === "tribe") { const k = Math.min(e.perMax || 3, S.players[pi].field.filter(u => u !== self && u.hp > 0 && DEF[u.id] && DEF[u.id].tribe === e.ctribe).length); if (!k) return; e = { ...e, n: e.n * k }; }
  if (e.plus) { const k = Math.min(e.plusMax || 2, S.players[pi].field.filter(u => u.hp > 0 && DEF[u.id] && DEF[u.id].tribe === e.plus).length); e = { ...e, n: e.n + k }; }
  if (S.dmgBonus && e.act === "dmg" && (e.kind === "unit" || e.kind === "player")) e = { ...e, n: e.n + S.dmgBonus };   // 妖気（ダメージ）
  else if (S.numBonus && e.n > 0 && e.act !== "dmg" && !["costDown", "winTimer", "merge", "tutor"].includes(e.kind)) e = { ...e, n: e.n + S.numBonus };   // 妖気（そのほかの数）
  if (e.kind === "unit") return unitEffect(pi, e, targets, self);
  if (e.kind === "player") return playerEffect(pi, e, self);
  const me = S.players[pi], en = S.players[opp(pi)], n = e.n;
  const enemyT = () => en.field.find(x => x.uid === targets.enemy);
  const ownT = () => me.field.find(x => x.uid === targets.own && x !== self);
  switch (e.kind) {
    case "draw": for (let i = 0; i < n; i++) draw(pi); break;
    case "dig": {   // 山札の上から n 枚を見て1枚を選ぶ（人は選ぶ画面、CPU・読みの計算はその場で一番よいもの）
      const k = Math.min(n || 3, me.deck.length); if (!k) { log("山札にカードがなかった。"); break; }
      const ids = me.deck.splice(me.deck.length - k, k).reverse();   // 山札の上（末尾）から順に
      if (S.dig) { me.deck.unshift(...ids); break; }   // 選んでいる途中にもう1回は起きない（念のため）
      S.dig = { pi, ids, ...(e.rest === "grave" ? { rest: "grave" } : {}) };
      if (SIM || digAuto(pi)) resolveDig(pi, digBest(pi, ids));
      else log(`${pname(pi)}は山札の上から${k}枚を見ている。`);
      break;
    }
    case "buffCard": {
      const L = me.field.filter(u => u.id === e.card && u.hp > 0);
      L.forEach(u => { u.atk += n; u.hp += n; u.maxHp += n; fx(unitSel(u.uid), `+${n}/+${n}`, "heal"); });
      if (L.length) log(`${cname(e.card)}が+${n}/+${n}された。`);
      break;
    }
    case "callCard": {
      if (!me.field.some(u => u.id === e.card && u.hp > 0) && DEF[e.card] && !fieldFull(me)) { addUnit(pi, e.card); log(`${cname(e.card)}が現れた。`); }
      break;
    }
    case "mendCard": {
      const L = me.field.filter(u => u.id === e.card && u.hp > 0);
      if (L.length) L.forEach(u => { u.hp = u.maxHp; u.atk += n; u.hp += n; u.maxHp += n; fx(unitSel(u.uid), `全回復 +${n}/+${n}`, "heal"); log(`${cname(e.card)}は繕われて、+${n}/+${n}された。`); });
      else if (DEF[e.card] && !fieldFull(me)) { addUnit(pi, e.card); log(`${cname(e.card)}が現れた。`); }
      break;
    }
    case "refresh": {
      const coins = me.hand.filter(id => id === "coin" || id === GEAR_ID);   // コインと歯車は手札に残す
      const k = me.hand.length - coins.length;
      me.deck.push(...me.hand.filter(id => id !== "coin" && id !== GEAR_ID)); me.hand = coins; handReset(me); shuffle(me.deck);
      for (let i = 0; i < k + n; i++) draw(pi, true);
      log(`${pname(pi)}は手札を入れ替えた（${me.hand.length}枚）。`);
      break;
    }
    case "discard": {
      for (let i = 0; i < n && en.hand.length; i++) discardRandom(opp(pi), pi);
      break;
    }
    case "dmgTarget": { const u = enemyT(); if (u) hitUnit(u, n); break; }
    case "dmgRandom": {
      // すでに倒れている（体力0以下の）キャラは選ばない
      const alive = en.field.filter(x => x.hp > 0 && canRandom(x));
      if (alive.length) {
        const u = alive[Math.floor(Math.random() * alive.length)];
        log(`${cname(u.id)}に${n}ダメージ。`);
        hitUnit(u, n);
      }
      break;
    }
    case "dmgAll": if (en.field.length) { log(`相手キャラ全体に${n}ダメージ。`); en.field.forEach(u => hitUnit(u, n)); } break;
    case "dmgAllBoth": log(`すべてのキャラに${n}ダメージ。`); [...en.field, ...me.field].forEach(u => hitUnit(u, n)); break;
    case "dmgFace": log(`${pname(opp(pi))}に${n}ダメージ。`); hitPlayer(opp(pi), n); break;
    case "destroyTarget": { const u = enemyT(); if (u) fxDestroy(u); break; }
    case "destroyAll": log("すべてのキャラが破壊された。"); [...en.field, ...me.field].forEach(fxDestroy); break;
    case "freezeTarget": { const u = enemyT(); if (u) freezeUnit(u); break; }
    case "freezeAll": en.field.forEach(freezeUnit); break;
    case "debuffTarget": { const u = enemyT(); if (u) debuff(u, n); break; }
    case "debuffAll": en.field.forEach(u => debuff(u, n)); break;
    case "buffAtk": { const u = ownT(); if (u) buff(u, n, 0); break; }
    case "buffHp": { const u = ownT(); if (u) buff(u, 0, n); break; }
    case "buffBoth": { const u = ownT(); if (u) buff(u, n, n); break; }
    case "buffAllAtk": me.field.forEach(u => buff(u, n, 0)); break;
    case "buffAllBoth": me.field.forEach(u => buff(u, n, n)); break;
    case "heal": me.hp += n; log(`${pname(pi)}の体力が${n}回復。`); fx(playerSel(pi), "+" + n, "heal"); trigUnits(pi, "healed", null, { amt: n }); break;
    case "buffSelfAtk": if (self && self.hp > 0) buff(self, n, 0); break;
    case "buffSelfBoth": if (self && self.hp > 0) buff(self, n, n); break;
    case "readySelf": if (self && self.hp > 0 && me.field.includes(self)) {
      // 2回攻撃でまだ攻撃が残っているときは、回数を1つ戻す（もう一度攻撃できる効果が無駄にならないように）
      if (self.ready) { if (!kw(self, "twice") || !self.swings) break; self.swings--; } else self.ready = true;
      log(`${cname(self.id)}はもう一度攻撃できる。`); fx(unitSel(self.uid), "もう一度", "heal"); } break;
    case "healUnits": me.field.forEach(u => { const h = Math.min(n, u.maxHp - u.hp); if (h > 0) { u.hp += h; fx(unitSel(u.uid), "+" + h, "heal"); } }); break;
    case "ramp": {
      const before = me.maxE;
      me.maxE = Math.min(CONFIG.ENERGY_MAX, me.maxE + n);
      if (me.maxE > before) { log(`${pname(pi)}のエナジー最大値が${me.maxE}に。`); fx(playerSel(pi), `エナジー+${me.maxE - before}`, "heal"); }
      break;
    }
    case "energyNow": me.e += n; log(`${pname(pi)}はエナジーを${n}得た。`); fx(playerSel(pi), `エナジー+${n}`, "heal"); break;
    case "banishOwn": banishOwn(pi); break;
    case "merge": {
      const parts = me.field.filter(u => u.id === e.card && u.hp > 0);
      if (parts.length < n || !DEF[e.into]) { log("合体に必要なキャラがそろっていなかった。"); break; }
      parts.slice(0, n).forEach(u => { u.hp = 0; u.destroyed = true; fx(unitSel(u.uid), "合体", "heal"); });
      me.field = me.field.filter(u => !parts.slice(0, n).includes(u));
      parts.slice(0, n).forEach(u => onDeath(pi, u));
      const c = addUnit(pi, e.into);
      log(`${cname(e.card)}が${n}体合体して、${cname(e.into)}になった！`); fx(unitSel(c.uid), "合体！", "heal");
      // 合体してできたキャラは、登場時の効果も発動する（対象を選ぶ効果はランダム）
      runEffects(pi, DEF[e.into], autoTargets(pi, c), c);
      break;
    }
    case "costDown": {
      const key = e.dur === "game" ? "handCut" : "handCutT";
      const arr = me[key] || (me[key] = []);
      let k = 0;
      me.hand.forEach((id, i) => { const c = DEF[id]; if (c && (!e.world || c.world === e.world) && (!e.ctype || c.type === e.ctype)) { arr[i] = (arr[i] || 0) + n; k++; } });
      log(k ? `${pname(pi)}の手札の${e.world ? WORLDS[e.world] + "の" : ""}${e.ctype === "char" ? "キャラ" : e.ctype === "spell" ? "魔法" : "カード"}${k}枚のコストが${n}下がった${e.dur === "game" ? "" : "（このターン）"}。` : "コストが下がるカードが手札になかった。");
      if (k) fx(playerSel(pi), `コスト-${n}`, "heal");
      break;
    }
    case "wakeTimer": if (self && self.hp > 0) { self.wakeIn = n; fx(unitSel(self.uid), `目覚めまで${n}`, "trig"); } break;
    case "recycle": {
      const pick = gyChars(me).filter(id => !DEF[id].token && (!e.world || DEF[id].world === e.world)).slice(-n);   // トークン（船幽霊）は山札に入れない
      pick.forEach(id => { gyTake(me, id); me.deck.splice(Math.floor(Math.random() * (me.deck.length + 1)), 0, id); });
      S.recycled = pick.length;
      log(pick.length ? `墓地の${pick.map(cname).join("・")}を山札に混ぜた。` : "山札に戻せるキャラがいなかった。");
      break;
    }
    case "peekDiscard": {
      const q = opp(pi), h = S.players[q].hand;
      if (!h.length) { log(`${pname(q)}の手札は0枚だった。`); break; }
      log(`${pname(q)}の手札：${h.map(cname).join("・")}`);
      fx("peek", h.filter(id => id !== GEAR_ID).join(","), `peek:${pi}`);
      const top = Math.max(...h.map(id => (DEF[id] ? DEF[id].cost : 0)));
      const cands = h.map((id, i) => i).filter(i => (DEF[h[i]] ? DEF[h[i]].cost : 0) === top);
      const i = cands[Math.floor(Math.random() * cands.length)];
      if (h[i] === GEAR_ID) { spendGears(S.players[q], 1); log(`${pname(q)}は歯車を1枚捨てさせられた。`); break; }
      const id = handTake(S.players[q], i); log(`${pname(q)}は${cname(id)}を捨てさせられた。`);
      fx("reveal", id, `reveal:${q}:捨てさせられたカード`);
      break;
    }
    case "winTimer": if (self && self.hp > 0) { self.winIn = n; log(`${cname(self.id)}：あと${n}回、自分のターンの始めをむかえると勝利。`); fx(unitSel(self.uid), `勝利まで${n}`, "trig"); } break;
    case "grantSelf": if (self && self.hp > 0) grant(self, e); break;
    case "grantOwn": { const u = ownT(); if (u) grant(u, e); break; }
    case "grantAll": me.field.filter(u => !e.world || (DEF[u.id] && DEF[u.id].world === e.world)).forEach(u => grant(u, e)); break;
    case "tokenField": {
      const t = DEF[e.card];
      if (!t || t.type !== "char") break;
      // 押し出し（11-30）：出す数が空きより多ければ、あふれる分だけ押し出すキャラを選べる（押し出さなくてもよい。そのぶん出る数が減る）
      { const free = Math.max(0, CONFIG.FIELD_MAX - me.field.length - voidOf(me).length), own = me.field.filter(u => u.hp > 0).map(u => u.uid);
        if (S.inPlay && pushOn() && n > free && own.length && !S.pick) {
          S.pick = { pi, kind: "push", uids: own, max: Math.min(n - free, own.length), opt: true, token: { card: t.id, n } };
          if (SIM || digAuto(pi)) resolvePick(pi, pickBest(pi), true);
          else log(`${pname(pi)}は押し出すキャラを選んでいる。`);
          break;
        } }
      let k = 0;
      for (let i = 0; i < n && !fieldFull(me); i++) { addUnit(pi, t.id); k++; }
      log(k ? `${cname(t.id)}が${k}体現れた。` : "場に空いている場所がなく、トークンを出せなかった。");
      break;
    }
    case "tokenHand": {
      if (!DEF[e.card]) break;
      if (e.card === GEAR_ID) { addGears(pi, n); break; }
      let k = 0;
      for (let i = 0; i < n && me.hand.length < CONFIG.HAND_MAX; i++) { me.hand.push(e.card); k++; if (e.free) (me.handCut || (me.handCut = []))[me.hand.length - 1] = 99; }   // free：コスト0にして加える
      if (k) log(`${pname(pi)}は${cname(e.card)}を${k}枚手札に加えた${e.free ? "（コスト0）" : ""}。`);
      break;
    }
    case "tutor": {
      const cands = me.deck.map((id, i) => ({ id, i })).filter(x => { const c = DEF[x.id]; return c && (e.card ? x.id === e.card : inCost(c, n, e)) && (!e.world || c.world === e.world) && (!e.ctype || c.type === e.ctype) && (!e.tribe || c.tribe === e.tribe); });
      if (!cands.length) { log("条件に合うカードが山札になかった。"); break; }
      const topC = e.top ? Math.max(...cands.map(x => DEF[x.id].cost)) : null;   // top：一番コストが大きいもの（同じならランダム。宝の地図 11-29）
      const pool = e.top ? cands.filter(x => DEF[x.id].cost === topC) : cands;
      const pick = pool[Math.floor(Math.random() * pool.length)];
      me.deck.splice(pick.i, 1);
      if (me.hand.length >= CONFIG.HAND_MAX) { gyAdd(me, pick.id); log(`手札がいっぱいで、${cname(pick.id)}は墓地へ。`); fx("reveal", pick.id, `reveal:${pi}:手札があふれて墓地へ行ったカード`); break; }
      me.hand.push(pick.id);
      log(`${pname(pi)}は山札からカードを1枚手札に加えた。`, { pi, msg: `${pname(pi)}は山札から${cname(pick.id)}を手札に加えた。` });
      break;
    }
    case "bounceEnemy": { const u = enemyT(); if (u) bounce(opp(pi), u, "hand"); break; }
    case "bounceOwn": { const u = ownT(); if (u) bounce(pi, u, "hand"); break; }
    case "shuffleEnemy": { const u = enemyT(); if (u) bounce(opp(pi), u, "deck"); break; }
    case "steal": {
      const u = enemyT(); if (!u) break;
      if (fieldFull(me)) { log("自分の場に空きがなく、奪えなかった。"); break; }
      en.field = en.field.filter(x => x !== u);
      u.ready = false; u.frozen = false;
      if (u.owner == null) u.owner = opp(pi);   // 元の持ち主（手札・山札に戻すときは持ち主へ）
      me.field.push(u);
      log(`${pname(pi)}は${cname(u.id)}を奪った！`); fx(unitSel(u.uid), "奪った", "heal");
      break;
    }
    case "silence": { const u = enemyT(); if (u) silenceUnit(u); break; }
    case "silenceAll": if (en.field.length) { log("相手キャラ全体が沈黙した。"); en.field.forEach(silenceUnit); } break;
    case "silenceOwn": { const u = ownT(); if (u) silenceUnit(u); break; }
    case "transform": {
      const u = enemyT(); if (!u) break;
      const t = DEF[e.card], before = cname(u.id);
      if (t && t.type === "char") { u.id = t.id; u.atk = t.atk; u.hp = t.hp; u.maxHp = t.hp; u.silenced = false; }
      else { u.atk = 1; u.hp = 1; u.maxHp = 1; u.silenced = true; }
      u.kws = []; u.armorPlus = 0; u.frozen = false;
      log(`${before}は${t ? cname(t.id) : "1/1"}に変身した。`); fx(unitSel(u.uid), "変身", "poof");
      break;
    }
    case "swapEnemy": { const u = enemyT(); if (u) swapStats(u); break; }
    case "swapOwn": { const u = ownT(); if (u) swapStats(u); break; }
    case "revive": {
      if (fieldFull(me)) { log("場に空いている場所がなく、復活できなかった。"); break; }
      const cands = gyChars(me).map(id => ({ id })).filter(x => inCost(DEF[x.id], n, e));
      if (!cands.length) { log("復活できるキャラがいなかった。"); break; }
      const pick = cands[Math.floor(Math.random() * cands.length)];
      gyTake(me, pick.id);
      queueTrig(pi, "revived", addUnit(pi, pick.id));
      log(`${cname(pick.id)}が復活した！`);
      break;
    }
    case "discount":   // e.turn：このターンだけ（使わずにターンを終えると消える。妖精の囁き 2026-11-27 案）
      if (e.turn) me.discountT = (me.discountT || 0) + n; else me.discount = (me.discount || 0) + n;
      log(`${pname(pi)}の${e.turn ? "このターンの" : ""}次のカードのコストが${n}下がる。`); break;
    /* ---------- 第3弾 ---------- */
    case "toss": case "cutOne": case "cheat": {   // 自分の手札から1枚選ぶ（捨てる・コストを下げる・無料で出す）
      if (e.kind === "cheat" && fieldFull(me)) { log("場に空いている場所がなかった。"); break; }
      const ok = id => id !== GEAR_ID && DEF[id] && (!e.ctype || DEF[id].type === e.ctype) && (!e.tribe || DEF[id].tribe === e.tribe) && (e.kind !== "cheat" || DEF[id].type === "char");
      const hand = me.hand.map((id, i) => ({ i, id })).filter(x => ok(x.id));
      if (!hand.length) { log(e.kind === "toss" ? "捨てるカードが手札になかった。" : e.kind === "cheat" ? "手札に出せるキャラがいなかった。" : "コストが下がるカードが手札になかった。"); break; }
      if (S.pick) break;
      S.pick = { pi, kind: "hand", act: e.kind, hand, max: e.kind === "toss" ? Math.min(n || 1, hand.length) : 1, n };
      if (PRECAP) { PRECAP.pick = S.pick; S.pick = null; break; }
      if (SIM || digAuto(pi)) resolvePick(pi, pickBest(pi), true);
      else if (!preSel(pi, targets)) log(`${pname(pi)}は手札からカードを選んでいる。`);
      break;
    }
    case "mill": {
      const k = Math.min(n, me.deck.length); if (!k) { log("山札にカードがなかった。"); S.milled = []; break; }
      const ids = me.deck.splice(me.deck.length - k, k).reverse();
      ids.forEach(id => gyAdd(me, id));
      S.milled = ids;
      log(`${pname(pi)}の山札の上から墓地へ：${ids.map(cname).join("・")}`);
      if (!SIM) fx(playerSel(pi), `墓地へ${k}枚`, "trig");
      break;
    }
    case "peekMill": {
      const id = me.deck[me.deck.length - 1]; if (!id) break;
      if (isGhostCard(id)) { me.deck.pop(); gyAdd(me, id); S.milled = [id]; log(`${pname(pi)}は山札の上の${cname(id)}を墓地へ送った。`); }
      else log(`${pname(pi)}は山札の上を見て、そのまま戻した。`, { pi, msg: `${pname(pi)}は山札の上の${cname(id)}を見て、そのまま戻した。` });
      break;
    }
    case "echo": {   // 白き月蛾 ルナリア（12-01。id は b-k-mater のまま）：墓地のキャラの「白き形代」（元の半分の攻撃力・体力＋効果はそのまま。墓地のカードはそのまま）
      for (let i = 0; i < (n || 1); i++) {
        const ids = gyChars(me).filter(id => DEF[id] && !/^b-/.test(id));
        if (!ids.length) { log("墓地に写せるキャラがいなかった。"); break; }
        if (fieldFull(me)) { log("場に空いている場所がなく、白き形代は出なかった。"); break; }
        const id = ids[Math.floor(Math.random() * ids.length)], c = DEF[id];
        const u = addUnit(pi, id); u.replica = true; u.ready = false;
        u.atk = Math.ceil((c.atk || 0) / 2); u.hp = Math.max(1, Math.ceil((c.hp || 1) / 2)); u.maxHp = u.hp;
        log(`${cname(id)}の「白き形代」（${u.atk}/${u.hp}）が現れた。`);
        if (!SIM) { fx(unitSel(u.uid), id, "land"); fx(unitSel(u.uid), "白き形代", "trig"); }
      }
      break;
    }
    case "reviveSel": {
      const ids = reviveCands(pi, e), free = CONFIG.FIELD_MAX - me.field.length - voidOf(me).length;
      // 押し出し：あふれる分は、選んだあとに自分のキャラを押し出して出せる（11-30 オーナー：ヴェールで2体まで選べるように）
      const canPush = pushOn() ? me.field.filter(u => u.hp > 0).length : 0;
      if (!ids.length) { log(`墓地に出せる${e.any ? "キャラ" : "亡霊"}がいなかった。`); if (e.gyDeck) gyToDeck(pi); break; }
      if (free <= 0 && !canPush) { log("場に空いている場所がなく、出せなかった。"); if (e.gyDeck) gyToDeck(pi); break; }
      if (S.pick) break;
      S.pick = { pi, kind: "revive", ids, max: Math.min(e.cnt || 1, Math.max(0, free) + canPush), total: e.total || 0, mod: e.mod || "", any: !!e.any, ...(e.gyDeck ? { gyDeck: true } : {}) };
      if (PRECAP) { PRECAP.pick = S.pick; S.pick = null; break; }
      if (SIM || digAuto(pi)) resolvePick(pi, pickBest(pi), true);
      else if (!preSel(pi, targets)) log(`${pname(pi)}は墓地から出すキャラを選んでいる。`);
      break;
    }
    case "pact": {
      const L = me.field.filter(u => u.hp > 0);
      if (!L.length || S.pick) break;
      // 自分のキャラをすべて破壊し、壊れた数だけ相手キャラをランダムに破壊（選ばない。オーナー 11-27）
      S.pick = { pi, kind: "pact", uids: L.map(u => u.uid), max: L.length };
      resolvePick(pi, L.map((_, i) => i), true);
      break;
    }
    case "gyBack": {   // 相手の墓地のカードを N 枚まで選んで、相手の山札に戻す（浜掃除ロボ。11-29）
      const ids = (en.gy || []).filter(id => DEF[id] && !DEF[id].token);
      if (!ids.length) { log("相手の墓地にカードがなかった。"); break; }
      if (S.pick) break;
      S.pick = { pi, kind: "gyBack", ids, max: Math.min(n, ids.length) };
      if (PRECAP) { PRECAP.pick = S.pick; S.pick = null; break; }
      if (SIM || digAuto(pi)) resolvePick(pi, pickBest(pi), true);
      else if (!preSel(pi, targets)) log(`${pname(pi)}は相手の墓地から山札に戻すカードを選んでいる。`);
      break;
    }
    case "graveHand": {
      if (e.card) {   // 決めたカード（例：深淵の召喚歌）を1枚
        if (!(me.gy || []).includes(e.card)) { log(`墓地に${cname(e.card)}がなかった。`); break; }
        if (me.hand.length >= CONFIG.HAND_MAX) { log("手札がいっぱいで、戻せなかった。"); break; }
        gyTake(me, e.card); me.hand.push(e.card); log(`${pname(pi)}は墓地の${cname(e.card)}を手札に戻した。`); break;
      }
      const ids = [...new Set(gyChars(me).filter(id => !DEF[id].token))];   // トークン（船幽霊）は手札に戻さない
      if (!ids.length) { log("墓地にキャラがいなかった。"); break; }
      if (S.pick) break;
      S.pick = { pi, kind: "revive", toHand: true, ids, max: Math.min(n || 1, CONFIG.HAND_MAX - me.hand.length), total: 0, mod: "" };
      if (S.pick.max <= 0) { S.pick = null; log("手札がいっぱいで、戻せなかった。"); break; }
      if (SIM || digAuto(pi)) resolvePick(pi, pickBest(pi), true);
      else log(`${pname(pi)}は墓地から手札に戻すキャラを選んでいる。`);
      break;
    }
    case "ward":
      if (me.ward) { log(`${pname(pi)}にはもう結界がある。`); break; }
      me.ward = 1; log(`${pname(pi)}は結界を張った（次のダメージを1回だけ防ぐ）。`); fx(playerSel(pi), "結界", "wardup"); break;
    case "jellyHand": {
      let k = 0;
      for (let i = 0; i < n && me.hand.length < CONFIG.HAND_MAX; i++) { const id = jellyPick(); if (!DEF[id]) break; me.hand.push(id); k++; }
      if (k) log(`${pname(pi)}はクラゲ魔法を${k}枚手札に加えた。`);
      else log(`${pname(pi)}の手札がいっぱいで、クラゲ魔法を加えられなかった。`);
      break;
    }
    case "tideUp": { me.jellyN = (me.jellyN || 0) + n; log(`満ち潮の夜で数えるクラゲ魔法が${n}つ増えた（いま${me.jellyN}）。`); break; }
    case "tide": {
      const k = tideDmg(pi, e);
      if (!k) { log("墓地にクラゲがいないので、満ち潮は起きなかった。"); break; }
      boltFx(pi, self, [playerSel(opp(pi))]);
      log(`満ち潮！${pname(opp(pi))}に${k}ダメージ。`); hitPlayer(opp(pi), k);
      if (S.players[opp(pi)].hp <= 0) fx("wait", "", "wait:500");   // とどめ：決め手の演出のすぐあとに勝敗が重ならないよう、ダメージを見せる間だけ置く（満ち潮の夜だけ。11-30）
      break;
    }
    case "handSteal": {
      const L = en.hand.map((id, i) => i).filter(i => en.hand[i] !== GEAR_ID && DEF[en.hand[i]]);
      if (!L.length) { log(`${pname(opp(pi))}の手札に奪えるカードがなかった。`); break; }
      const id = handTake(en, L[Math.floor(Math.random() * L.length)]);
      if (me.hand.length >= CONFIG.HAND_MAX) { gyAdd(me, id); log(`${cname(id)}を奪ったが、手札がいっぱいで墓地へ。`); break; }
      me.hand.push(id); (me.handCut || (me.handCut = []))[me.hand.length - 1] = n;
      log(`${pname(pi)}は${pname(opp(pi))}の手札から${cname(id)}を奪った！（コスト-${n}）`);
      fx("reveal", id, `reveal:${opp(pi)}:奪われたカード`);
      break;
    }
    case "handTax": {
      const L = en.hand.map((id, i) => i).filter(i => en.hand[i] !== GEAR_ID && DEF[en.hand[i]]);
      if (!L.length) { log(`${pname(opp(pi))}の手札は0枚だった。`); break; }
      const i = L[Math.floor(Math.random() * L.length)];
      (en.handCut || (en.handCut = []))[i] = (en.handCut[i] || 0) - n;
      log(`${pname(pi)}は${pname(opp(pi))}の手札を1枚見て、コストを${n}上げた。`, { pi, msg: `${pname(opp(pi))}の手札の${cname(en.hand[i])}のコストを${n}上げた。` });
      if (!SIM) fx("peek", en.hand[i], `peek:${pi}`);
      break;
    }
    case "scales": {
      S.players.forEach(q => {
        const L = q.field.filter(u => u.hp > 0); if (!L.length) return;
        const top = Math.max(...L.map(u => DEF[u.id].cost)), c = L.filter(u => DEF[u.id].cost === top);
        fxDestroy(c[Math.floor(Math.random() * c.length)]);
      });
      break;
    }
    case "summon": {
      if (fieldFull(me)) { log("場に空いている場所がなく、キャラを出せなかった。"); break; }
      const cands = me.deck.map((id, i) => ({ id, i })).filter(x => DEF[x.id] && DEF[x.id].type === "char" && inCost(DEF[x.id], n, e));
      if (!cands.length) { log("条件に合うキャラが山札にいなかった。"); break; }
      const pick = cands[Math.floor(Math.random() * cands.length)];
      me.deck.splice(pick.i, 1);
      const u = addUnit(pi, pick.id);
      log(`山札から${cname(pick.id)}が現れた！`);
      // 出てきたキャラの登場時効果は、対象をランダムに選んで発動する
      const auto = {};
      const et = en.field.filter(canRandom);
      if (et.length) auto.enemy = et[Math.floor(Math.random() * et.length)].uid;
      const others = me.field.filter(x => x !== u);
      if (others.length) auto.own = others[Math.floor(Math.random() * others.length)].uid;
      playEffects(DEF[pick.id]).filter(x => x.kind !== "summon").forEach(x => effect(pi, x, auto, u));
      break;
    }
  }
}

/* 能力を与える（装甲は数値を足す） */
function grant(u, e) {
  if (e.kw === "armor") { u.armorPlus = (u.armorPlus || 0) + e.n; if (e.turn) u.tmpArmor = (u.tmpArmor || 0) + e.n; log(`${cname(u.id)}は装甲${e.n}を得た${e.turn ? "（このターンだけ）" : ""}。`); fx(unitSel(u.uid), `装甲+${e.n}`, "heal"); return; }
  if (!KEYWORDS[e.kw]) return;
  if (e.turn && !(u.kws || []).includes(e.kw)) u.tmpKws = [...new Set([...(u.tmpKws || []), e.kw])];   // このターンだけ：ターンの終わりに消す
  if (e.mine && !(u.kws || []).includes(e.kw)) u.mineKws = [...new Set([...(u.mineKws || []), e.kw])];   // 次の自分のターンの始めに消す
  log(`${cname(u.id)}は${KEYWORDS[e.kw].label}を得た。`);
  u.kws = [...new Set([...(u.kws || []), e.kw])];
  if ((e.kw === "haste" || e.kw === "rush") && !u.frozen && !kw(u, "noattack") && !u.swings && !(u.born === S.turnNo && calmOn(sideOf(u)))) u.ready = true;
  if (e.kw === "shield") u.shieldUsed = false;
  if (e.kw === "stealth") u.revealed = false;
  // 効果で与えた死の宣告：相手のキャラなら、その持ち主の次のターンの終わりに破壊（自分のキャラなら次の自分のターンの終わり）
  if (e.kw === "doom") u.doomArmed = sideOf(u) !== S.turn;
  if (e.kw === "noattack") u.ready = false;
  fx(unitSel(u.uid), KEYWORDS[e.kw].label, "heal");
}
/* 場のキャラを手札（to="hand"）か山札（"deck"）へ。トークンは消える。手札があふれたら墓地 */
function bounce(pi, u, to) {
  S.players[pi].field = S.players[pi].field.filter(x => x !== u);
  // 奪われたキャラは、元の持ち主の手札・山札に戻る（2026-11-04）
  if (u.owner != null) pi = u.owner;
  const p = S.players[pi];
  fx(unitSel(u.uid), to === "hand" ? "手札へ" : "山札へ", `${to === "hand" ? "tohand" : "todeck"}:${pi}`);
  if (u.replica || (DEF[u.id] && DEF[u.id].token)) { log(`${cname(u.id)}（${u.replica ? "白い写し" : "トークン"}）は消えた。`); return; }
  if (u.skin && DEF[u.skin]) u = { ...u, id: u.skin };   // 写し取ったイドラは、イドラとして戻る
  if (to === "bottom") { p.deck.unshift(u.id); log(`${cname(u.id)}は${pname(pi)}の山札の一番下に戻った。`); return; }
  if (to === "deck") { p.deck.splice(Math.floor(Math.random() * (p.deck.length + 1)), 0, u.id); log(`${cname(u.id)}は${pname(pi)}の山札に混ざった。`); return; }
  if (p.hand.length >= CONFIG.HAND_MAX) { gyAdd(p, u.id); log(`${pname(pi)}の手札がいっぱいで、${cname(u.id)}は墓地へ。`); fx("reveal", u.id, `reveal:${pi}:手札があふれて墓地へ行ったカード`); return; }
  p.hand.push(u.id); log(`${cname(u.id)}は${pname(pi)}の手札に戻った。`);
  S.bouncedNow = (S.bouncedNow || 0) + 1;   // 「戻せたら」の条件用
  // 場から手札に戻ったとき の効果（対象はランダム。戻す効果が続けて起きすぎないように3回まで）
  const back = (DEF[u.id].effects || []).filter(e => whenOf(e) === "back");
  if (back.length && (S.backDepth || 0) < 3) {
    S.backDepth = (S.backDepth || 0) + 1;
    log(`${cname(u.id)}の効果（場から手札に戻ったとき）。`);
    try { back.forEach(e => effect(pi, e, autoTargets(pi, null), null)); } finally { S.backDepth--; }
  }
}
/* 沈黙：効果と能力をすべて失う（上がった攻撃力・体力はそのまま） */
function silenceUnit(u, force) {
  // 沈黙耐性：沈黙を受けない（目覚めの自分への沈黙だけは別。force）
  if (!force && kw(u, "silenceproof")) { log(`${cname(u.id)}は沈黙耐性で沈黙しなかった。`); fx(unitSel(u.uid), "沈黙耐性", "heal"); return; }
  u.winIn = null;
  const wasStill = kw(u, "noattack");
  u.silenced = true; u.kws = []; u.armorPlus = 0;
  // 不動で動けなかったキャラが自分のターン中に沈黙したら、そのターンから攻撃できる（前のターンから場にいて、凍結していなければ）
  if (wasStill && !kw(u, "noattack") && S.turn === ownerOf(u) && u.born < S.turnNo && !u.frozen && !u.thawed && !u.swings) u.ready = true;
  log(`${cname(u.id)}は沈黙した。`); fx(unitSel(u.uid), "沈黙", "silence");
}
function swapStats(u) {
  stripAura(u);
  const a = u.atk; u.atk = Math.max(0, u.hp); u.hp = a; u.maxHp = Math.max(u.maxHp, a);
  log(`${cname(u.id)}の攻撃力と体力が入れ替わった（${u.atk}/${u.hp}）。`); fx(unitSel(u.uid), "入れ替え", "heal");
}

function hitUnit(u, n) {
  if (n > 0 && !S.combat && kw(u, "reef")) { fx(unitSel(u.uid), "岩殻", "heal"); log(`${cname(u.id)}の岩殻が効果のダメージを防いだ。`); return 0; }
  if (n > 0 && shielded(u)) { u.shieldUsed = true; fx(unitSel(u.uid), "聖盾", "heal"); log(`${cname(u.id)}の聖盾がダメージを防いだ。`); return 0; }
  const dmg = Math.max(0, n - armorOf(u));
  u.hp -= dmg;
  if (dmg > 0) { const o = S.players.findIndex(p => p.field.includes(u)); if (o >= 0) statMax(opp(o), "maxHit", dmg); }
  fx(unitSel(u.uid), dmg < n ? `-${dmg}（装甲）` : "-" + dmg, "dmg");
  if (dmg > 0 && u.hp > 0) { const pi = S.players.findIndex(p => p.field.includes(u)); if (pi >= 0) queueTrig(pi, "survive", u); }
  return dmg;
}
/* 満ち潮の夜：自分の墓地の【クラゲ】のキャラ1体につき n（上限 max）。手札のカードに今のダメージを出すのにも使う */
function tideDmg(pi, e) {
  const p = S.players[pi], n = Math.abs(e.n || 1);
  return Math.min(e.max || 15, n * (p.gy || []).filter(id => DEF[id] && DEF[id].type === "char" && DEF[id].tribe === "jelly").length);
}
function hitPlayer(pi, n) {
  if (n > 0 && S.players[pi].ward) { S.players[pi].ward = 0; fx(playerSel(pi), "結界", "wardbreak"); log(`${pname(pi)}の結界がダメージを防いだ。`); return; }
  S.players[pi].hp -= n; fx(playerSel(pi), "-" + n, "dmg"); if (n > 0) { stat(opp(pi), "face", n); statMax(opp(pi), "maxHit", n); }}
/* 一番大きかった値を残す（称号の「一度に大きなダメージ」） */
function statMax(pi, k, n) { if (!S || pi == null || pi < 0) return; const st = S.stats || (S.stats = [{}, {}]); if (n > (st[pi][k] || 0)) st[pi][k] = n; }
/* クエスト用の数（この対戦で何をしたか）。S の中に持つので、CPU の読みの中の数は捨てられ、対人戦でも両方に届く */
function stat(pi, k, n = 1) { if (!S || pi == null) return; const st = S.stats || (S.stats = [{}, {}]); st[pi][k] = (st[pi][k] || 0) + n; }
const ownerOf = u => S.players.findIndex(p => p.field.includes(u));
function destroyUnit(u) { u.hp = 0; u.destroyed = true; fx(unitSel(u.uid), "破壊", "dmg"); }
/* 効果で破壊する（不壊は壊れない） */
function fxDestroy(u) { if (kw(u, "unbreakable")) { fx(unitSel(u.uid), "不壊", "heal"); log(`${cname(u.id)}は不壊で破壊されなかった。`); return false; } destroyUnit(u); return true; }
/* 不屈：弱体・行動不能を受けない */
function unbowed(u) { if (!kw(u, "steadfast")) return false; fx(unitSel(u.uid), "不屈", "heal"); log(`${cname(u.id)}は不屈で効かなかった。`); return true; }
function freezeUnit(u) { if (unbowed(u)) return; u.frozen = true; u.ready = false; fx(unitSel(u.uid), "凍結", "freeze"); const o = ownerOf(u); if (o >= 0) stat(opp(o), "freeze"); }
function debuff(u, n) { if (unbowed(u)) return; const b = u.atk; u.atk = Math.max(0, u.atk - n); fx(unitSel(u.uid), `攻撃-${b - u.atk}`, "dmg"); }
function buff(u, a, h) {
  u.atk += a; u.hp += h; u.maxHp += h;
  fx(unitSel(u.uid), a && h ? `+${a}/+${h}` : a ? `攻撃+${a}` : `体力+${h}`, "heal");
}

/* ---------- 効果の連鎖（倒されたとき・ターンの始めなど） ----------
   発動を S.q に積んでおき、cleanup で順番に処理する。倒れたキャラを場から外すと「倒されたとき」が積まれるので、
   積まれたものがなくなるまで繰り返す（無限に続く組み合わせは 60 回で打ち切る） */
const hasTrig = (u, when) => !!(u && !u.silenced && DEF[u.id] && DEF[u.id].effects.some(e => whenOf(e) === when));
function queueTrig(pi, when, u, extra) {
  if (!hasTrig(u, when)) return;
  // 倒されたとき・攻撃したとき（反撃で相打ちになっても発動する）は、その時の姿を写しておく
  const keep = when === "death" || when === "attack" || when === "kill" || when === "face" || when === "attacked";
  (S.q || (S.q = [])).push({ pi, when, uid: u.uid, snap: keep ? JSON.parse(JSON.stringify(u)) : null, ...(extra || {}) });
}
/* pi の場のキャラ全員（except 以外）に、そのタイミングの発動を積む */
function trigUnits(pi, when, except, extra) {
  if (!S || S.phase !== "play") return;
  S.players[pi].field.forEach(u => { if (u !== except) queueTrig(pi, when, u, extra); });
}
/* 登場時以外の効果の対象：ランダムに選ぶ（倒れかけのキャラは選ばない） */
/* 召喚歌で出したキャラの登場時効果のうち、対象を選ぶもの */
function cheatRoles(pi, d) { return cardTargetRoles(d).filter(r => r !== "sacrifice"); }
/* 召喚歌で出したキャラの対象を1つ選ぶ（"auto"＝おまかせ）。全部そろったら登場時効果を発動する */
function resolveCheatT(pi, pickV) {
  const C = S.cheatT; if (!C || C.pi !== pi) return false;
  const d = DEF[C.id], role = C.roles.find(r => C.t[r] === undefined);
  if (pickV === "auto") C.roles.forEach(r => { if (C.t[r] != null) return; const o = targetOpts(pi, r, d).filter(v => !(r === "enemy2" && v === C.t.enemy)); C.t[r] = o.length ? o[Math.floor(Math.random() * o.length)] : null; });   // 選ばずにターンが終わったとき（時間切れなど）だけ
  else { if (!role || !targetOpts(pi, role, d).includes(pickV) || (role === "enemy2" && pickV === C.t.enemy)) return false; C.t[role] = pickV; }
  if (C.roles.some(r => C.t[r] === undefined) && pickV !== "auto") {
    // 次の対象が1つしかなければ、そのまま決める
    const nr = C.roles.find(r => C.t[r] === undefined), o = targetOpts(pi, nr, d).filter(v => !(nr === "enemy2" && v === C.t.enemy));
    if (o.length > 1) { if (!SIM) render(); return true; }
    C.t[nr] = o.length ? o[0] : null; if (C.roles.some(r => C.t[r] === undefined)) { if (!SIM) render(); return true; }
  }
  S.cheatT = null;
  const u = S.players[pi].field.find(x => x.uid === C.uid);
  if (u) runEffects(pi, d, C.t, u);
  cleanup(); if (!checkWin() && !SIM) render();
  return true;
}
function doCheatT(v) {
  if (!S || !S.cheatT || S.cheatT.pi !== ME) return;
  if (MODE === "online" && Online.role === "guest") return Online.send({ t: "cheatT", v });
  resolveCheatT(ME, v);
}
function autoTargets(pi, self) {
  const pick = a => a.length ? a[Math.floor(Math.random() * a.length)] : undefined;
  const ens = S.players[opp(pi)].field.filter(x => x.hp > 0 && canRandom(x)).map(x => x.uid);
  const owns = S.players[pi].field.filter(x => x.hp > 0 && x !== self).map(x => x.uid);
  return { enemy: pick(ens), own: pick(owns), any: pick([...ens, ...owns]), enemyF: pick([...ens, "face"]) };
}
function fireTrig(t) {
  const p = S.players[t.pi];
  const live = p.field.find(x => x.uid === t.uid);
  const u = t.when === "death" ? t.snap : (live || t.snap);   // 生きていれば場のキャラ（自分を強くする効果など）、倒れていれば写し
  if (!u || u.silenced || !DEF[u.id]) return;
  if (t.when === "survive" && u.hp <= 0) return;
  const cd = t.card && DEF[t.card];
  const capOK = e => { if (!e.cap) return true; const k = `${t.when}|${e.cap}`, c = (live && live.capN) || {}; return !(c.t === S.turnNo && (c[k] || 0) >= e.cap); };
  const list = DEF[u.id].effects.filter(e => whenOf(e) === t.when && (t.when !== "cardPlay" || (cd && (!e.pw || cd.world === e.pw) && (!e.pt || cd.type === e.pt) && (!e.ptr || cd.tribe === e.ptr)))
    && (t.when !== "allyDeath" || !e.af || (e.af === "ghost" ? t.dGhost : t.dTribe === e.af)) && capOK(e));
  if (!list.length) return;
  // 1ターンに N 回まで（e.cap）：数える
  if (live && list.some(e => e.cap)) { if (!live.capN || live.capN.t !== S.turnNo) live.capN = { t: S.turnNo }; [...new Set(list.filter(e => e.cap).map(e => `${t.when}|${e.cap}`))].forEach(k => { live.capN[k] = (live.capN[k] || 0) + 1; }); }
  if (t.when === "survive" && live) live.hurt = (live.hurt || 0) + 1;   // 生き残った回数を数える（「N回目」の条件用）
  log(`${cname(u.id)}の効果（${t.when === "cardPlay" ? cardPlayHead(list[0]) : WHENS[t.when].label}）。`);
  fx(unitSel(u.uid), WHENS[t.when].label, "trig");
  const auto = autoTargets(t.pi, u);
  if (t.foe != null) auto.foe = t.foe;   // 攻撃してきたキャラ・亜空間から戻ったキャラ
  const prev = S.randUsed; S.randUsed = new Set();
  const pm = S.milled, pk = S.killNow; S.milled = null; S.killNow = 0;
  try { list.forEach(e => effect(t.pi, e.amt && t.amt != null ? { ...e, n: t.amt } : e, auto, u)); } finally { S.randUsed = prev; S.milled = pm; S.killNow = pk; }
}
/* キャラが場から消えたとき（倒れた・代償で破壊された） */
function onDeath(pi, u) {
  stat(opp(pi), "kill"); stat(pi, "lost");
  const p = S.players[u.owner != null ? u.owner : pi];   // 奪われたキャラは元の持ち主の墓地へ
  if (!u.replica) { (p.grave || (p.grave = [])).push(realId(u)); gyAdd(p, realId(u)); }   // この対戦で破壊された自分のキャラ（復活の効果で使う）。白い写しは消える
  queueTrig(pi, "death", u);
  trigUnits(pi, "allyDeath", u, { dGhost: kw(u, "ghost"), dTribe: (DEF[u.id] && DEF[u.id].tribe) || "" });
}
function reap() {
  let any = false;
  S.players.forEach((p, pi) => {
    const dead = p.field.filter(u => u.hp <= 0);
    if (!dead.length) return;
    any = true;
    p.field = p.field.filter(u => u.hp > 0);
    dead.forEach(u => {
      fx(unitSel(u.uid), "", "die");
      log(`${pname(pi)}の${cname(u.id)}は${u.destroyed ? "破壊された" : "倒れた"}。`);
      onDeath(pi, u);
    });
  });
  return any;
}
function cleanup() {
  for (let loop = 0; loop < 60; loop++) {
    if (reap()) continue;   // 先に倒れたキャラを場から外す（「倒されたとき」が積まれる）
    if (!S.q || !S.q.length) break;
    fireTrig(S.q.shift());
  }
  if (S.q && S.q.length) log("効果の連鎖が長すぎるため、ここで打ち切った。");
  S.q = [];
  applyAuras();
}

/* ---------- 攻撃 ---------- */
const guards = pi => S.players[pi].field.filter(u => kw(u, "guard") && !hidden(u));
/* 相手プレイヤーは、相手の場に守護がいなければいつでも攻撃できる（2026-10 ルール変更）。
   直撃を持つキャラは守護を無視できる */
/* 突進：場に出たターンは、キャラにしか攻撃できない（速攻も持っていれば制限なし） */
const rushOnly = u => !!(u && kw(u, "rush") && !kw(u, "haste") && u.born === S.turnNo);
function canAttackPlayer(pi, u) {
  if (rushOnly(u)) return false;
  if (!guards(opp(pi)).length) return true;
  return !!(u && kw(u, "pierce"));
}
/* 今、攻撃できる相手が1つでもいるか（光らせるかどうか） */
const canHitAny = (pi, u) => canAttackPlayer(pi, u) || S.players[opp(pi)].field.some(d => d.hp > 0 && canAttackUnit(pi, d, u));
/* 守護がいる間は、守護を持つキャラしか攻撃できない（直撃を持つキャラ u は例外） */
function canAttackUnit(pi, target, u) {
  if (hidden(target)) return false;
  const g = guards(opp(pi));
  return !g.length || g.includes(target) || !!(u && kw(u, "pierce"));
}
function selectedUnit() {
  return ui.sel && ui.sel.kind === "unit" ? S.players[ui.sel.owner].field.find(u => u.uid === ui.sel.uid) : null;
}

function attack(pi, uid, target) {
  if (S.over || S.phase !== "play" || S.turn !== pi) return false;
  const me = S.players[pi], en = S.players[opp(pi)];
  const a = me.field.find(u => u.uid === uid);
  if (!a || !a.ready || kw(a, "noattack")) return false;
  if (a.born === S.turnNo && calmOn(pi)) return false;   // 凪
  if (target === "player") {
    if (!canAttackPlayer(pi, a)) return false;
  } else {
    const d0 = en.field.find(u => u.uid === target);
    if (!d0 || !canAttackUnit(pi, d0, a)) return false;
  }
  // 2回攻撃は1ターンに2回まで。攻撃すると隠密は解ける
  a.swings = (a.swings || 0) + 1;
  a.ready = kw(a, "twice") && a.swings < 2;
  if (hidden(a)) { a.revealed = true; log(`${cname(a.id)}の隠密が解けた。`); }
  const steal = (u, pIdx, n) => { if (n > 0 && kw(u, "lifesteal")) { S.players[pIdx].hp += n; log(`吸収！${pname(pIdx)}の体力が${n}回復。`); fx(playerSel(pIdx), "+" + n, "heal"); trigUnits(pIdx, "healed", null, { amt: n }); } };
  if (target === "player") {
    fx(unitSel(a.uid), playerSel(opp(pi)), "lunge");
    log(`${cname(a.id)}が${pname(opp(pi))}に${a.atk}ダメージ！`);
    hitPlayer(opp(pi), a.atk);
    queueTrig(pi, "attack", a);
    if (a.atk > 0) queueTrig(pi, "face", a);
  } else {
    const d = en.field.find(u => u.uid === target);
    // 「キャラを攻撃するとき」：ダメージの前に、攻撃する相手へすぐ効く（沈黙で聖盾を消してから殴る、など）
    if (!a.silenced && DEF[a.id]) DEF[a.id].effects.filter(e => e.when === "strike").forEach(e => { log(`${cname(a.id)}の効果（キャラを攻撃するとき）。`); effect(pi, e, { foe: d.uid }, a); });
    fx(unitSel(a.uid), unitSel(d.uid), "lunge");
    log(`${cname(a.id)}（${a.atk}）が${cname(d.id)}（${d.atk}）を攻撃。`);
    const before = d.hp;
    S.combat = true;
    const dealt = hitUnit(d, a.atk);
    const dRealHit = Math.min(dealt, Math.max(0, before));   // 吸収は相手の残りの体力まで
    if (kw(a, "trample") && dealt > before && before > 0) {
      const over = dealt - before;
      log(`貫通！${pname(opp(pi))}に${over}ダメージ。`);
      fx(playerSel(opp(pi)), "貫通", "pierce");
      hitPlayer(opp(pi), over);
    }
    if (dealt > 0 && kw(a, "poison") && d.hp > 0) { log(`毒！${cname(d.id)}は破壊される。`); fx(unitSel(d.uid), "毒", "poison"); destroyUnit(d); stat(pi, "poison"); }
    steal(a, pi, dRealHit);
    const back = hitUnit(a, d.atk);
    S.combat = false;
    if (back > 0 && kw(d, "poison") && a.hp > 0) { log(`毒！${cname(a.id)}は破壊される。`); fx(unitSel(a.uid), "毒", "poison"); destroyUnit(a); stat(opp(pi), "poison"); }
    // 吸収は自分から攻撃したときだけ（反撃では回復しない。オーナー 11-10）
    queueTrig(pi, "attack", a);
    if (before > 0 && d.hp <= 0) queueTrig(pi, "kill", a);
    if (kw(a, "trample") && dealt > before && before > 0) queueTrig(pi, "face", a);
    queueTrig(opp(pi), "attacked", d, { foe: a.uid });
  }
  // 亡霊：攻撃したあと破壊される。波乗り：攻撃したあと手札に戻る
  if (a.hp > 0 && me.field.includes(a) && kw(a, "ghost")) { log(`${cname(a.id)}は攻撃を終えて消えた（亡霊）。`); destroyUnit(a); }
  else if (a.hp > 0 && me.field.includes(a) && kw(a, "surf")) bounce(pi, a, "hand");
  cleanup();
  if (!checkWin()) render();
  return true;
}

/* 降参・退出による決着 */
function forfeit(pi, reason) {
  if (!S || S.over) return;
  S.over = true;
  S.winner = opp(pi); S.endBy = reason;
  S.log.push({ sep: true, msg: `決着：${pname(pi)}が${reason}。${pname(opp(pi))}の勝利` });
  finishGame();
}

function checkWin() {
  const [a, b] = S.players;
  if (S.boss && S.boss.trans) return false;   // 本気の演出の途中
  if (S.boss && S.boss.phase === 1 && b.hp <= 0 && a.hp > 0 && S.specialWin == null) { bossPhase2(); return false; }   // 前半を削りきった：本気になる
  if (a.hp > 0 && b.hp > 0 && S.specialWin == null) return false;
  S.over = true;
  S.winner = S.specialWin != null ? S.specialWin : a.hp <= 0 && b.hp <= 0 ? "draw" : a.hp <= 0 ? 1 : 0;
  if (SIM) return true;
  S.log.push({ sep: true, msg: `決着：${S.winner === "draw" ? "引き分け" : pname(S.winner) + "の勝利"}` });
  finishGame();
  return true;
}

function finishGame() {
  ui = { sel: null, mode: null };
  busy = false;
  render();
  scheduleResult();
}

/* 自分から見た勝敗 */
function myResult() {
  if (!S || !S.over) return null;
  return S.winner === "draw" ? "draw" : S.winner === ME ? "win" : "lose";
}
let resultTimer = null;
function scheduleResult() {
  clearTimeout(resultTimer);
  const g = S;
  // 最後の攻撃などの演出が終わるのを待ってから、決着の演出（Finale）→ タップで結果の画面
  resultTimer = setTimeout(async () => {
    if (S !== g || !S.over) return;
    await Motion.idle();
    if (S !== g) return;
    Finale.play(myResult(), () => { if (S !== g) return; resultShown = true; render(); showResult(myResult()); });
  }, 450);
}

/* ---------- CPU ----------
   強さは3段階。中級・上級は「その手を打ったら盤面がどうなるか」を実際に試算して、一番よい手を選ぶ。
   初級はおおざっぱに、出せるカードを出して適当に攻撃する。 */
let SIM = false;      // 試算中は演出・描画・ログの確定をしない
let CPU_LEVEL = "normal";
const CPU_LEVELS = {
  easy:   { label: "初級", desc: "のんびり遊べる相手" },
  normal: { label: "中級", desc: "それなりに考えて戦う" },
  hard:   { label: "上級", desc: "先を読んで最善手を狙う" },
  ex:     { label: "超級", desc: "第2弾のカードを使いこなす強敵" },   // 考え方は上級と同じ。デッキが強い。第2弾をすべて開放すると出る
  kyoku:  { label: "極級", desc: "第3弾のカードを使いこなす、さらなる強敵" }   // 考え方は上級と同じ（2026-11-30 オーナー：いったんそのまま）。デッキはオーナーが組む。第3弾の開放戦に勝つと出る
};
const REWARD_KEY = { easy: "REWARD_EASY", normal: "REWARD_NORMAL", hard: "REWARD_HARD", ex: "REWARD_EX", kyoku: "REWARD_KYOKU" };
/* 極級の CPU デッキがそろったか（工房で強さ「極級」のデッキが1つもない間は「準備中」の札を出す） */
const kyokuReady = () => kyokuLive() && PRESETS.some(p => p.level === "kyoku" && !deckProblems(p, DEF, CONFIG).length);   // 公開（KYOKU_ON）までは準備中
const lvOpen = k => k === "ex" ? exOpen() : k === "kyoku" ? kyokuOpen() && kyokuReady() : true;
/* 選べる強さ（超級・極級は開いた人だけ）。AI だけを選ぶ画面（練習・世界限定）は超級・極級を出さない */
const cpuLevels = (withEx) => Object.entries(CPU_LEVELS).filter(([k]) => (k !== "ex" && k !== "kyoku") || (withEx && lvOpen(k)));

function simulate(fn) {
  const real = S, wasSim = SIM;
  const clone = JSON.parse(JSON.stringify({ ...real, log: [] }));
  S = clone; SIM = true;
  try { fn(); } catch (e) { console.error(e); }
  const result = S;
  S = real; SIM = wasSim;
  return result;
}

/* 盤面の評価（pi から見て大きいほど有利） */
/* 効果1つのおおまかな価値（CPU の盤面評価用。体力1点≒1） */
function effValue(e) {
  const n = Math.abs(e.n || 1), k = e.kind;
  if (k === "unit") {
    const many = ["enemyAll", "ownAll", "all"].includes(e.to), mine = sideOfTo(e.to) === "own", good = { dmg: !mine, destroy: !mine, freeze: !mine, silence: !mine, bounce: !mine, shuffle: !mine, transform: !mine, steal: true, copy: true, mimic: true, heal: true, grant: true, unfreeze: true, swap: true, banish: true, atk: (e.n > 0) === mine, hp: (e.n > 0) === mine, both: (e.n > 0) === mine }[e.act];
    const base = { dmg: n * 0.9, destroy: 3, freeze: 1.2, unfreeze: 0.8, atk: n * 0.9, hp: n * 0.9, both: n * 1.6, heal: n * 0.5, grant: 1.2, silence: 1.5, bounce: 2.5, shuffle: 3, transform: 3, swap: 1, copy: 3, steal: 3.5, mimic: 4, banish: 0.6 }[e.act] || 0.8;
    const v = base * (many ? 1.8 : 1) * (e.to === "all" ? 0.4 : 1);
    return good ? v : -v * 0.6;
  }
  if (k === "player") {
    const v = { dmg: n * 0.8, heal: n * 0.45, draw: n * 1.2, discard: n * 0.9 }[e.act] || 0.8;
    const good = e.who === "self" ? e.act !== "dmg" && e.act !== "discard" : e.who === "opp" ? e.act === "dmg" || e.act === "discard" : e.act === "draw";
    return good ? v : -v * 0.6;
  }
  if (k === "merge") return 4;
  if (k === "costDown") return n * (e.dur === "game" ? 2 : 0.8);
  if (k === "winTimer") return 6;
  if (k === "dig") return 1.8;
  if (k === "buffCard") return n * 1.6;
  if (k === "mendCard") return 3;
  if (k === "callCard") return 1.5;
  if (/^dmg(Target|Random)$/.test(k)) return n * 0.9;
  if (k === "dmgAll") return n * 1.6;
  if (k === "dmgFace") return n * 0.8;
  if (k === "draw" || k === "tutor") return n * 1.2;
  if (k === "heal") return n * 0.45;
  if (k === "healUnits") return n * 0.6;
  if (/^buff(Self)?(Atk|Hp)$/.test(k)) return n * 0.9;
  if (/^buff(Self)?Both$/.test(k)) return n * 1.6;
  if (/^buffAll/.test(k)) return n * 2.2;
  if (k === "tokenField") { const t = DEF[e.card]; return t ? n * (t.atk * 1.2 + t.hp * 0.9 + 1) : 0; }
  if (k === "tokenHand") return n * 1.0;
  if (k === "readySelf") return 1.5;
  if (/^(destroyTarget|transform|steal|bounceEnemy|shuffleEnemy|silence)$/.test(k)) return 3;
  if (k === "revive") return 3;
  // 第3弾
  if (k === "reviveSel") return 3 * (e.cnt || 1);
  if (k === "toss") return -0.8;
  if (k === "mill" || k === "peekMill") return 0.2 * n;
  if (k === "graveHand") return 1.2 * n;
  if (k === "ward") return 2.5;
  if (k === "jellyHand") return 1.1 * n;
  if (k === "cutOne") return 0.8 * n;
  if (k === "tideUp") return 0.5 * n;
  if (k === "handSteal") return 3;
  if (k === "handTax") return 0.6;
  if (k === "cheat") return 5;
  if (k === "pact" || k === "scales") return 2;
  if (/^(grant|freeze|debuff)/.test(k)) return 1.2;
  if (k === "ramp" || k === "energyNow") return n * 0.8;
  return 0.8;
}
/* 登場時以外の効果の価値。何度も働くタイミングは高く、倒されたときは1回分 */
const TRIG_WEIGHT = { death: 0.8, voidBack: 0.3, allyDeath: 0.6, kill: 0.6, survive: 0.7, revived: 0, attacked: 0.7, foeBack: 0.4 };
function trigValue(d) {
  return d.effects.filter(e => whenOf(e) !== "play").reduce((a, e) => a + effValue(e) * (TRIG_WEIGHT[whenOf(e)] ?? 1) * (e.cond ? 0.6 : 1), 0);
}
function unitValue(u) {
  const d = DEF[u.id]; if (!d) return 0;
  // 亡霊は1回攻撃すると消える「使い切り」。場に置いておく価値は低く見て、攻撃に使わせる（墓地に戻れば、また呼び戻せる）
  let v = kw(u, "ghost") ? u.atk * 0.8 + Math.max(0, u.hp) * 0.3 : u.atk * 1.2 + Math.max(0, u.hp) * 0.9 + 1;
  if (kw(u, "guard")) v += 1.5 + u.hp * 0.2;
  if (kw(u, "pierce")) v += u.atk * 0.4;
  if (kw(u, "trample")) v += 0.5;
  if (hidden(u)) v += 1 + u.atk * 0.3;
  if (kw(u, "twice")) v += u.atk * 0.8;
  if (shielded(u)) v += 1 + u.atk * 0.5;
  if (kw(u, "poison")) v += 2;
  if (kw(u, "lifesteal")) v += u.atk * 0.4;
  if (kw(u, "elusive")) v += 1;
  if (kw(u, "noattack")) v -= u.atk * 1.0;
  if (kw(u, "regen")) v += 1 + u.maxHp * 0.15;
  if (kw(u, "doom")) v -= (u.atk + u.hp) * (u.doomArmed ? 0.6 : 0.3);
  if (kw(u, "steadfast")) v += 0.8;
  if (kw(u, "unbreakable")) v += 1.5;
  if (kw(u, "silenceproof")) v += 1;
  if (kw(u, "reef")) v += 1;
  if (kw(u, "calm")) v += 1.5;
  if (kw(u, "dive") && (u.dives || 0) < DIVE_MAX) v += 2 + u.atk * 0.3;
  if (d.aura && !u.silenced) v += d.aura.kind === "cost" ? 2 : 1.5;
  v += armorOf(u) * 1.5;
  if (!u.silenced) v += trigValue(d);   // 場に残ると働く効果（倒されたとき・ターンの終わりなど）
  if (u.frozen) v -= u.atk * 0.6;
  return v;
}
function evaluate(st, pi) {
  const me = st.players[pi], en = st.players[1 - pi];
  if (en.hp <= 0 && me.hp > 0) return 100000;
  if (me.hp <= 0) return -100000;
  let s = 0;
  s += me.hp * 1.0 - en.hp * 1.6;
  s += me.field.reduce((a, u) => a + unitValue(u), 0) - en.field.reduce((a, u) => a + unitValue(u), 0) * 1.1;
  // 亜空間のキャラは、相手に倒されずに戻ってくる（少しだけ割り引いて数える）
  s += voidOf(me).reduce((a, v) => a + unitValue(v.u) * 0.9, 0) - voidOf(en).reduce((a, v) => a + unitValue(v.u), 0) * 1.0;
  s += Math.min(me.hand.length, 7) * 0.7 - en.hand.length * 0.35;
  s += gearsOf(me) * 0.3 - gearsOf(en) * 0.15;   // 手札の歯車（重なっている分）
  s += (me.ward ? 2.5 : 0) - (en.ward ? 2.5 : 0);   // 結界
  s += Math.min(8, gyChars(me).filter(isGhostCard).length) * 0.6;   // 墓地の亡霊（呼び戻す元手）
  s += Math.min(12, (me.jellyN || 0) * 2) * 0.25;   // 使ったクラゲ魔法（満ち潮の夜の元手）
  s += me.maxE * 0.9;
  // 相手の次の攻撃で負けそうなら大きく減点
  // 相手の次のターンに本体へ届きそうなダメージ（守護がいれば防げる）
  const myGuard = me.field.some(u => kw(u, "guard") && !hidden(u));
  const reach = en.field.reduce((a, u) => a + ((!myGuard || kw(u, "pierce")) && !u.frozen && !kw(u, "noattack") ? u.atk * (kw(u, "twice") ? 2 : 1) : 0), 0);
  if (reach >= me.hp) s -= 60;
  else s -= reach * 0.4;
  // 自分の次のターンに届くダメージ（とどめを狙う）
  const enGuard = en.field.some(u => kw(u, "guard") && !hidden(u));
  const myReach = me.field.reduce((a, u) => a + ((!enGuard || kw(u, "pierce")) && !kw(u, "noattack") ? u.atk * (kw(u, "twice") ? 2 : 1) : 0), 0);
  if (myReach >= en.hp) s += 25;
  // 特殊勝利（終刻の大時計など）：場に残るほど負けに近づく。体力を削るほど倒しやすくなるので、残りの体力も重く見る
  // 12-01 測定：重みを本体への1点より重くしても、時計を狙う回数で勝率は上がらなかった（12/12 の時計を殴ると、殴ったキャラが反撃で倒れる）。元のまま
  const timer = u => u.winIn != null && !u.silenced && u.hp > 0 ? (u.winIn <= 1 ? 40 : u.winIn === 2 ? 22 : 12) + u.hp * 1.3 : 0;
  s -= en.field.reduce((a, u) => a + timer(u), 0);
  s += me.field.reduce((a, u) => a + timer(u), 0) * 0.8;
  return s;
}

/* 打てる手をすべて挙げる */
function legalActions(pi) {
  const acts = [];
  const me = S.players[pi], en = S.players[opp(pi)];
  me.hand.forEach((id, idx) => {
    if (!canPlay(pi, idx).ok) return;
    // 写し取る（イドラ）キャラは、対象に選べる相手キャラがいないときは出さない（12-01 オーナー：呪文耐性の時計しかいないのに出していた）
    if ((DEF[id].effects || []).some(e => e.kind === "unit" && e.act === "mimic" && whenOf(e) === "play") && !targetOpts(pi, "enemy", DEF[id]).length) return;
    const roles = neededRoles(pi, DEF[id]);
    const gearOpts = gearChoice(pi, idx) ? [true, false] : [false];
    const gk = DEF[id].gear === "all" ? gearsOf(me) > 0 : null;
    gearOpts.forEach(g => {   // 歯車を使うかどうかで、選べる対象が変わることがある（歯車式カタパルトの顔）
      let combos = [{}];
      roles.forEach(r => {
        const opts = targetOpts(pi, r, DEF[id], typeof DEF[id].gear === "number" ? g : gk == null ? undefined : gk);
        combos = combos.flatMap(c => opts.map(o => ({ ...c, [r]: o })));
      });
      combos = combos.filter(c => c.enemy2 == null || c.enemy2 !== c.enemy);
      combos.slice(0, 24).forEach(t => acts.push({ t: "play", idx, id, targets: t, ...(g ? { gear: true } : {}) }));
    });
  });
  me.field.forEach(u => {
    if (!u.ready) return;
    // 攻撃力0で本体を殴っても何も起きない（攻撃したときの効果があるキャラは別）。むだな手としてCPUが選ばないように外す
    const noUse = u.atk <= 0 && (u.silenced || !(DEF[u.id].effects || []).some(e => ["attack", "face"].includes(whenOf(e))));
    if (canAttackPlayer(pi, u) && !noUse) acts.push({ t: "attack", uid: u.uid, target: "player" });
    en.field.forEach(d => { if (canAttackUnit(pi, d, u)) acts.push({ t: "attack", uid: u.uid, target: d.uid }); });
  });
  return acts;
}
function applyAction(pi, a) {
  return a.t === "play" ? playCard(pi, a.idx, a.targets, !!a.gear) : attack(pi, a.uid, a.target);
}

function cpuChoose(pi) {
  const acts = legalActions(pi);
  if (!acts.length) return null;
  // 初級：手の良し悪しはざっくり見るが、得になる手の上位3つからでたらめに選ぶ（2026-11-02：前の「完全にでたらめ」は弱すぎた）
  const easy = CPU_LEVEL === "easy";
  const base = evaluate(S, pi);
  const hard = CPU_LEVEL === "hard" || CPU_LEVEL === "ex" || CPU_LEVEL === "kyoku";
  const tries = hard ? 2 : 1; // ランダムな効果があるので、上級は複数回試して平均をとる
  // 上級は「この手のあとに続けて打てる一番よい手」まで読む（2手先）
  // エナジーを増やすだけのカード（境界の欠片・双子の妖精の効果など）は、それだけでは盤面が変わらないので、
  // 「そのあとに打てる一番よい手」まで読んで価値を決める（中級でも）
  const isResource = a => a.t === "play" && DEF[a.id] && DEF[a.id].type === "spell" && DEF[a.id].effects.length > 0 && DEF[a.id].effects.every(e => ["energyNow", "discount", "costDown"].includes(e.kind));
  const look = (st, force) => {
    let best = evaluate(st, pi);
    if ((!hard && !force) || st.over) return best;
    const real = S, wasSim = SIM; S = st; SIM = true;
    try {
      legalActions(pi).slice(0, 40).forEach(b => {
        const st2 = simulate(() => applyAction(pi, b));
        best = Math.max(best, evaluate(st2, pi));
      });
    } finally { S = real; SIM = wasSim; }
    return best;
  };
  const scored = acts.map(a => {
    let sum = 0;
    for (let i = 0; i < tries; i++) {
      const st = simulate(() => applyAction(pi, a));
      sum += look(st, isResource(a));
    }
    // 盤面の点数に表れない得（山札から選んで手札に加える＝手札の質が上がる）
    const bonus = a.t === "play" && DEF[a.id] ? playEffects(DEF[a.id]).filter(e => e.kind === "tutor").length * 0.9 : 0;
    return { a, v: sum / tries + bonus };
  }).sort((x, y) => y.v - x.v);
  // 特殊勝利のキャラ（終刻の大時計など）が、もうすぐ勝ちになるとき：本体を倒しきれないなら、攻撃をそのキャラに集める。
  // 1手ずつの点数では「削っても倒すまでは得にならない」ので、ここで決める（カードを出す手が一番よければ、そちらが先）
  if (!easy && (!scored[0] || scored[0].a.t !== "play" || scored[0].v <= base + 0.05)) {
    const me = S.players[pi], en = S.players[opp(pi)];
    const thr = en.field.filter(u => u.winIn != null && !u.silenced && u.hp > 0 && u.winIn <= 2).sort((x, y) => x.winIn - y.winIn || x.hp - y.hp)[0];
    if (thr) {
      const ready = me.field.filter(u => u.ready && u.atk > 0 && !kw(u, "noattack"));
      const face = ready.filter(u => canAttackPlayer(pi, u)).reduce((a, u) => a + u.atk * (kw(u, "twice") ? 2 : 1), 0);
      const hitters = ready.filter(u => canAttackUnit(pi, thr, u)).sort((x, y) => y.atk - x.atk);
      const canKill = hitters.reduce((a, u) => a + u.atk, 0) >= thr.hp;
      if (face < en.hp && hitters.length && (canKill || thr.winIn >= 2)) {
        // ちょうど倒せる一番小さい攻撃力のキャラがいればそれ、いなければ一番大きいキャラで削る
        const one = hitters.filter(u => u.atk >= thr.hp).pop();
        const u = one || hitters[0];
        const a = acts.find(x => x.t === "attack" && x.uid === u.uid && x.target === thr.uid);
        if (a) return a;
      }
    }
  }
  if (easy) {
    const ok = scored.filter(x => x.v > base + 0.05).slice(0, 3);
    return ok.length ? ok[Math.floor(Math.random() * ok.length)].a : null;
  }
  if (CPU_LEVEL === "normal") {
    // 中級：ときどき2番目以降の手を選ぶ
    const ok = scored.filter(x => x.v > base - 0.5 && !(isResource(x.a) && x.v <= base + 0.05));
    if (!ok.length) return null;
    if (ok.length > 1 && Math.random() < 0.3) return ok[1 + Math.floor(Math.random() * Math.min(2, ok.length - 1))].a;
    return ok[0].v > base + 0.05 ? ok[0].a : null;
  }
  return scored[0].v > base + 0.05 ? scored[0].a : null;
}

async function cpuTurn() {
  const g = S;
  busy = true; render();
  await sleep(300);
  if (typeof Cinema !== "undefined") await Cinema.idle();   // 「相手のターン」の表示が終わってから動く
  while (typeof Mull !== "undefined" && Mull.busy) await sleep(80);   // 手札を配り直している間は待つ
  await sleep(CPU_DELAY * 0.6);
  if (S !== g) return;
  const plan = typeof Tut !== "undefined" && Tut.on() ? Tut.cpuActions() : null;   // チュートリアルは決まった動き
  for (let guard = 0; guard < 30 && !S.over; guard++) {
    while (S === g && S.boss && S.boss.halt) await sleep(120);   // ボスの本気の演出の間は待つ
    if (S !== g || S.over) return;
    const a = plan ? (plan.length ? plan.shift()() : null) : cpuChoose(1);
    if (plan && !a && plan.length) continue;
    if (!a) break;
    if (!applyAction(1, a)) break;
    await sleep(CPU_DELAY);
    await Motion.idle();
    if (S !== g) return;
  }
  while (S === g && S.boss && S.boss.halt) await sleep(120);
  if (S !== g) return;
  busy = false;
  if (!S.over) endTurn(1);
}

/* ---------- 自分の操作（CPU戦・ホストはその場で処理、ゲストはホストに送る） ---------- */
function canAct() {
  return S && !S.over && S.phase === "play" && S.turn === ME && !busy && !S.dig && !S.pick && !S.cheatT && !(S.boss && S.boss.halt) && !(typeof Online !== "undefined" && Online.blocked());
}
function doPlay(idx, targets, gear) {
  if (!canAct()) return;
  if (typeof Tut !== "undefined" && !Tut.allow("play", { id: S.players[ME].hand[idx], targets })) return;
  if (!(targets && targets.pre) && !(typeof Tut !== "undefined" && Tut.on()) && prePickable(DEF[S.players[ME].hand[idx]])) {
    const P = prePickCapture(idx, targets, gear);
    if (P) { Pick.openPre(P, idx, targets || {}, gear); return; }
  }
  if (MODE === "online" && Online.role === "guest") return Online.send({ t: "play", idx, targets: targets || {}, hand: S.players[ME].hand[idx], ...(gear ? { gear: true } : {}) });
  playCard(ME, idx, targets || {}, !!gear);
}
function doAttack(uid, target) {
  if (!canAct()) return;
  if (typeof Tut !== "undefined" && Tut.on() && !Tut.allow("attack", { id: Tut.idOfUid(uid), target })) return;
  if (MODE === "online" && Online.role === "guest") return Online.send({ t: "attack", uid, target });
  attack(ME, uid, target);
}
function doEnd() {
  if (!canAct()) return;
  if (typeof Tut !== "undefined" && !Tut.allow("end")) return;
  ui = { sel: null, mode: null };
  if (MODE === "online" && Online.role === "guest") return Online.send({ t: "end" });
  endTurn(ME);
}

/* ---------- 描画 ---------- */
/* プレイヤーの顔（アイコン）にするカード。p.icon があればそれ、なければデッキでいちばんコストの高い絵付きキャラ */
function playerIcon(pi) {
  const p = S.players[pi];
  const face = id => id && DEF[id] && DEF[id].art && DEF[id].type === "char";   // 顔にするのはキャラの絵だけ（選定戦の相手が魔法の絵になっていた。2026-11-23）
  if (face(p.icon) || iconSkin(p.icon)) return p.icon;   // パラレル・別イラストのアイコンも
  // おまかせ：デッキでいちばんコストの高いキャラ（同じならレア度の高い方）。魔法は顔にしない（2026-11-18）
  const dk = S.decks && S.decks[pi];
  // CPU・ボスの顔は、工房で決めたデッキの代表カード（プレイヤーのおまかせだけ、いちばんコストの高いキャラ）
  if (MODE !== "online" && pi !== ME && dk && face(dk.key)) return dk.key;
  const deck = (dk && dk.cards) || {};
  const cands = Object.keys(deck).map(id => DEF[id]).filter(d => d && d.type === "char" && d.art);
  cands.sort((x, y) => y.cost - x.cost || RARITY_ORDER.indexOf(y.rarity) - RARITY_ORDER.indexOf(x.rarity));
  return cands[0] ? cands[0].id : null;
}
/* 対戦中の名前：長い名前は横に流して全部読めるようにする（12-01）。描き直しても流れが途切れないよう、時刻から位置を決める */
function nameMarquee(name) {
  const n = String(name || "");
  if (n.length <= 7) return `<b>${esc(n)}</b>`;
  const dur = Math.max(6, n.length * 0.55), d = -((Date.now() / 1000) % dur);
  return `<b class="mq" title="${esc(n)}"><span style="animation-duration:${dur.toFixed(1)}s;animation-delay:${d.toFixed(2)}s"><i>${esc(n)}</i><i>${esc(n)}</i></span></b>`;
}
const MENU_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h14"/></svg>';
/* 手札・山札の数のアイコン（12-04 オーナー：文字より小さくわかりやすく） */
const HAND_IC = `<img class="ic-img ic-hand" src="ui/bt/ic-hand.webp" alt="" aria-hidden="true">`;   // 扇に開いたカードの裏（12-05 Gemini の絵）
const DECK_IC = `<img class="ic-img ic-deck" src="ui/bt/ic-deck.webp" alt="" aria-hidden="true">`;   // 重なったカードの裏（12-05 Gemini の絵）
function pbarHTML(pi) {
  const p = S.players[pi];
  const tgt = (ui.mode === "attack" && pi === OP && canAttackPlayer(ME, selectedUnit())) || (ui.mode === "target" && pi === OP && curRole() === "enemyF" && faceOK(DEF[S.players[ME].hand[ui.sel.idx]], ui.gear));
  let pips = "";
  for (let i = 0; i < CONFIG.ENERGY_MAX; i++) {
    // 最大値までの分（紫）と、過充電・境界の欠片などで一時的に増えた分（水色）を分けて見せる（2026-11-27 オーナー）
    pips += `<span class="pip ${i < Math.min(p.e, p.maxE) ? "on" : i < p.maxE ? "used" : i < p.e ? "on tmp" : ""}"></span>`;
  }
  const icon = playerIcon(pi), art = iconOK(icon);
  const status = typeof Online !== "undefined" && MODE === "online" && pi === OP ? Online.oppStatusHTML() : "";
  // 歯車の枚数（相手のも見える）と、このターンに使ったカードの枚数（詠唱・タマモなどの目安）
  const gearN = gearsOf(p), usedN = S.phase === "play" && S.turn === pi && !S.over ? (p.played || 0) : 0;
  // 設計図（12-01）：ボスの顔の横の札。押すと記録したキャラを見られる。本気のあとは、複製体が出るまで赤く脈打つ
  const bpRec = S.boss && (S.boss.phase === 1 ? S.boss.rec : S.boss.pendRep);
  const bp = pi === 1 && S.boss && S.boss.bp && (S.boss.phase === 1 || S.boss.pendRep) ? `<button type="button" class="bp-badge ${S.boss.pendRep ? "pend" : ""}" data-act="bpInfo" aria-label="設計図：${bpRec ? esc(cname(bpRec)) : "記録なし"}">
      <span class="bp-card" ${bpRec && DEF[bpRec] && DEF[bpRec].art ? `style="background-image:url('${esc(DEF[bpRec].art)}')"` : ""}>${bpRec ? "" : "？"}</span><small>設計図</small></button>` : "";
  const extra = `${p.ward ? `<i class="cnt-ward">結界</i>` : ""}${gearN ? `<i class="cnt-gear">歯車 ${gearN}</i>` : ""}${usedN ? `<i class="cnt-used">使用 ${usedN}枚</i>` : ""}`;
  const left = pi === OP
    ? `<button type="button" class="menubtn" data-act="menu" aria-label="メニュー">${MENU_ICON}</button><span class="counts"><span class="cnt-row"><i class="cnt-h" aria-label="手札 ${p.hand.length}枚">${HAND_IC}<b>${p.hand.length}</b></i><i class="cnt-d" aria-label="山札 ${p.deck.length}枚">${DECK_IC}<b>${p.deck.length}</b></i></span>${extra ? `<span class="cnt-ex">${extra}</span>` : ""}</span>`
    : `${DATA_INFO.draft ? '<span class="draftbadge">試遊中</span>' : ""}${typeof Stamps !== "undefined" ? Stamps.btnHTML() : ""}<span class="counts"><span class="cnt-row"><i class="cnt-h" aria-label="手札 ${p.hand.length}枚（${CONFIG.HAND_MAX}枚まで）">${HAND_IC}<b>${p.hand.length}</b><small>/${CONFIG.HAND_MAX}</small></i></span>${extra ? `<span class="cnt-ex">${extra}</span>` : ""}</span>`;
  const hp = Math.max(0, p.hp);
  // スキン：その人のスリーブ（手札の裏）とアイコンの枠
  // 相手は相手のスリーブ（CPU は付けていないので初期の裏面）。変数の url は css/ 基準になるので絶対パスにする
  const look = p.sleeve ? ` style="--sleeve:url('${esc(new URL(p.sleeve, location.href).href)}')"` : pi === OP ? ` style="--sleeve:url('${esc(new URL("ui/card-back.webp", location.href).href)}')"` : "";
  return `<div class="pbar ${pi === OP ? "op" : "me"}${bp ? " has-bp" : ""} ${S.phase === "play" && S.turn === pi && !S.over ? "active" : ""}"${look}>
    <div class="pl-left">${left}</div>
    <button type="button" class="avatar ${tgt ? "tgt" : ""} ${S.over && resultShown && S.winner !== "draw" && S.winner !== pi ? "fin-broken" : ""}" data-player="${pi}" aria-label="${esc(p.name)}の体力 ${hp}">
      ${p.frame ? `<img class="frame-skin" src="${esc(p.frame)}" alt="" aria-hidden="true">` : `<span class="halo" aria-hidden="true"></span>`}
      <span class="face">${art ? iconImgHTML(icon) : `<span class="glyph">召</span>`}</span>
      ${wardHTML(pi, p.ward)}${hp <= 5 ? `<span class="hpglow" aria-hidden="true"></span>` : ""}<span class="hpgem ${hp <= 5 ? "low" : ""}"><b class="hpv">${hp}</b></span>
    </button>${bp}
    <div class="pl-right">
      <div class="pname">${nameMarquee(p.name)}${p.title && pi !== ME ? `<small class="ptitle">${esc(p.title)}</small>` : ""}${S.phase === "play" && S.turn === pi && !S.over ? `<span class="acting">行動中</span>` : ""}${status}</div>
      <div class="energy" aria-label="エナジー ${p.e}/${p.maxE}"><span class="pips">${pips}</span><span class="etext ${p.e > p.maxE ? "tmp" : ""}">${p.e}<small>/${p.maxE}</small></span></div>
    </div></div>`;
}

/* 結界（次のダメージを1回防ぐ）：アイコンを六角形の光のドームで包む。
   描き直しても動きが最初に戻らないよう、張った時刻からの経過をアニメの遅れ（負の値）にする */
const WardSince = {};
function wardHTML(pi, on) {
  if (!on) { delete WardSince[pi]; return ""; }
  const now = performance.now(); if (WardSince[pi] == null) WardSince[pi] = now;
  const t = -((now - WardSince[pi]) / 1000).toFixed(3);
  return `<span class="ward-dome" style="--wt:${t}s" aria-hidden="true">${WARD_HEX}<i class="ward-rune"></i><i class="ward-arc"></i><i class="ward-sheen"></i></span>`
    + `<span class="ward-badge" style="--wt:${t}s" title="結界：次のダメージを1回防ぐ" aria-hidden="true">${WARD_BADGE}</span>`;
}

/* 対象選択中の「今選んでいる役割」 */
function curRole() { return ui.mode === "target" ? ui.roles[Object.keys(ui.picked).length] : null; }
function isTargetable(pi, u) {
  if (ui.mode === "attack") return pi === OP && canAttackUnit(ME, u, selectedUnit());
  const r = curRole();
  if (r === "enemy2" && ui.picked.enemy === u.uid) return false;
  if (pi === ME && r !== "enemy2" && [ui.picked.push, ui.picked.pushFx, ui.picked.sacrifice].includes(u.uid)) return false;   // 押し出す・代償にするキャラは、ほかの対象に選べない
  if (r === "push" || r === "pushFx") return false;   // 押し出しは選ぶ画面で選ぶ
  return !!r && roleAllows(ME, r, pi, u, DEF[S.players[ME].hand[ui.sel.idx]]);
}
/* 手札のカードを使う操作を始める（対象が要るなら選択モードへ） */
/* ドラッグで対象に落としたあと、歯車を使うか選んでもらう（詳細の「歯車を使って出す／使わずに出す」。落とした対象はそのまま。12-04） */
function askGear(idx, targets) {
  ui = { sel: { kind: "hand", idx }, mode: null, preT: targets }; render();
  toast("歯車を使うかどうか選んでください", "info");
}
function beginPlay(idx, gear) {
  const d = DEF[S.players[ME].hand[idx]];
  const preT = ui && ui.preT && ui.sel && ui.sel.idx === idx ? ui.preT : null;
  if (preT && gear != null) {
    if (preT.enemyF === "face" && !faceOK(d, !!gear)) { ui = { sel: null, mode: null }; render(); toast("歯車を使わないと、相手プレイヤーには当たりません"); return; }
    ui = { sel: null, mode: null }; doPlay(idx, preT, !!gear); return;
  }
  if (typeof Tut !== "undefined" && !Tut.allow("begin", { id: S.players[ME].hand[idx] })) return;
  // 歯車を使うか選べるカードは、先に選んでもらう（詳細の「歯車を使って出す／使わずに出す」）
  if (gear == null && gearChoice(ME, idx)) { ui = { sel: { kind: "hand", idx }, mode: null }; render(); toast("歯車を使うかどうか選んでください", "info"); return; }
  const roles = neededRoles(ME, d);
  if (roles.length) { ui = { sel: { kind: "hand", idx }, mode: "target", roles, picked: {}, gear: !!gear }; render(); return; }
  ui = { sel: null, mode: null };
  doPlay(idx, {}, !!gear);
}
function pickTarget(uid) {
  const r = curRole(); if (!r) return;
  ui.picked[r] = uid;
  if (Object.keys(ui.picked).length >= ui.roles.length) {
    const idx = ui.sel.idx, t = ui.picked, g = ui.gear;
    ui = { sel: null, mode: null };
    doPlay(idx, t, g);
  } else render();
}

function fieldHTML(pi) {
  const p = S.players[pi];
  const myTurn = S.turn === ME && !S.over;
  let s = "";
  const layout = slotLayout(p);
  for (let i = 0; i < CONFIG.FIELD_MAX; i++) {
    const x = layout[i], u = x && x.u;
    if (!u) { s += `<div class="slot"><span class="empty"></span></div>`; continue; }
    if (x.void) {
      s += `<div class="slot voidslot" title="亜空間：次の${esc(p.name)}のターンに戻る" aria-label="亜空間（次の${esc(p.name)}のターンに戻る）"><span class="void-hole" aria-hidden="true"></span></div>`;   // 戻るまでカードは見せない
      continue;
    }
    const cls = [
      pi === ME && myTurn && canAct() && u.ready && canHitAny(pi, u) ? "ready" : "",   // 12-02 オーナー：攻撃できる相手がいないとき（突進で相手の場が空など）は光らせない
      pi === ME && myTurn && !u.ready ? "rest" : "",
      ui.mode && isTargetable(pi, u) ? "tgt" : "",
      ui.mode === "target" && Object.values(ui.picked).includes(u.uid) ? "sel" : "",
      ui.sel && ui.sel.kind === "unit" && ui.sel.uid === u.uid ? "sel" : ""
    ].join(" ");
    s += `<div class="slot">${cardHTML(unitFace(u), { unit: u, pi, cls: cls + (u.replica ? " replica" : "") + (u.skin ? " mimic" : ""), showCost: false, ...(u.skin ? { look: null } : {}), attrs: `data-uid="${u.uid}" data-owner="${pi}"` })}</div>`;
  }
  return `<div class="field" data-zone="${pi}" style="--cols:${CONFIG.FIELD_MAX}">${s}</div>`;
}

/* 友達対戦の持ち時間（ターン終了ボタンの下に出す） */
function ttHTML() {
  const sec = MODE === "online" && typeof Online !== "undefined" ? Online.secLeft() : null;
  return sec == null ? "" : `<b class="ttimer ${sec <= 15 ? "warn" : ""}" data-tt role="timer">残り${sec}秒</b>`;
}
function endButtonHTML() {
  // 12-04 オーナー：色で誰の番かがわかるように（自分＝金・相手＝赤）。文字は英語にそろえる
  if (S.over && resultShown) return `<button type="button" class="endbtn eb-me" data-act="showResult" aria-label="結果画面へ"><i class="eb-glow" aria-hidden="true"></i><span>RESULT</span></button>`;
  if (S.over) return `<button type="button" class="endbtn eb-wait" disabled aria-label="決着"><span>FINISH</span></button>`;
  if (S.phase !== "play") return `<button type="button" class="endbtn eb-wait" disabled aria-label="準備中"><span>WAIT</span></button>`;
  if (S.turn !== ME) return `<button type="button" class="endbtn eb-op" disabled aria-label="${MODE === "cpu" ? "CPU行動中" : "相手のターン"}"><span>ENEMY<br>TURN</span>${ttHTML()}</button>`;
  if (typeof Online !== "undefined" && Online.blocked()) return `<button type="button" class="endbtn eb-wait" disabled aria-label="送信中"><span>WAIT</span>${ttHTML()}</button>`;
  return `<button type="button" class="endbtn eb-me" data-act="end" aria-label="ターン終了" ${canAct() ? "" : "disabled"}>${canAct() ? `<i class="eb-glow" aria-hidden="true"></i>` : ""}<span>TURN<br>END</span>${ttHTML()}</button>`;
}

let renderDeferred = false;
let lastTurnKey = "";
let lastBannerKey = "";
/* 対戦中は描き直すたびに絵が作り直されるので、遅れて出る（一瞬消える）ことがないよう同期で描く */
let CARD_EAGER = false, lastBoardHTML = "";
const artCache = new Map();
function preloadArts(ids, extra = []) {
  // 前の対戦の絵は手放す（ずっと持っていると、何十戦も続けたときに iPhone のメモリが足りなくなり、画面が白くなって読み込み直しになる）
  // パラレル・別イラストの絵（自分と相手）も先に読む（11-30）
  const want = new Set([...ids.map(id => DEF[id] && DEF[id].art), ...extra].filter(Boolean));
  [...artCache.keys()].forEach(a => { if (!want.has(a)) artCache.delete(a); });
  want.forEach(a => { if (artCache.has(a)) return;
    const im = new Image(); im.src = a; artCache.set(a, im); if (im.decode) im.decode().catch(() => {}); });
}
let lastDraftHTML = "", lastPreHTML = "", lastPreKey = "";
/* 画面の作り直しで、変わっていない所はそのまま残す（相手が選んだだけで、じゃんけんの手の絵などが読み込み直されて瞬かないように）。
   同じ形の要素は中を比べて、違う所だけ入れ替える */
function morphInto(box, html) {
  const t = document.createElement("template"); t.innerHTML = html.trim();
  const sameEl = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && (a.nodeType !== 1 || (a.attributes.length === b.attributes.length && [...a.attributes].every(x => b.getAttribute(x.name) === x.value)));
  const walk = (oldP, newP, depth) => {
    const o = [...oldP.childNodes], n = [...newP.childNodes];
    if (o.length !== n.length || depth > 6) { oldP.replaceChildren(...n); return; }
    n.forEach((nn, i) => {
      const oo = o[i];
      if (oo.nodeType === 3 && nn.nodeType === 3) { if (oo.nodeValue !== nn.nodeValue) oo.nodeValue = nn.nodeValue; return; }
      if (oo.nodeType === 1 && nn.nodeType === 1 && oo.outerHTML === nn.outerHTML) return;
      if (sameEl(oo, nn)) walk(oo, nn, depth + 1);
      else if (oo.nodeType === 1 && nn.nodeType === 1 && oo.nodeName === nn.nodeName && oo.nodeName !== "IMG" && oo.childNodes.length === nn.childNodes.length) {
        // 選んだ印（class）が変わっただけなら、中の絵は作り直さない
        [...oo.attributes].forEach(x => { if (!nn.hasAttribute(x.name)) oo.removeAttribute(x.name); });
        [...nn.attributes].forEach(x => { if (oo.getAttribute(x.name) !== x.value) oo.setAttribute(x.name, x.value); });
        walk(oo, nn, depth + 1);
      }
      else oldP.replaceChild(nn, oo);
    });
  };
  if (box.childNodes.length === 1 && t.content.childNodes.length === 1 && box.firstChild.nodeType === 1 && t.content.firstChild.nodeName === box.firstChild.nodeName) {
    const a = box.firstChild, b = t.content.firstChild;
    [...a.attributes].forEach(x => { if (!b.hasAttribute(x.name)) a.removeAttribute(x.name); });
    [...b.attributes].forEach(x => { if (a.getAttribute(x.name) !== x.value) a.setAttribute(x.name, x.value); });
    walk(a, b, 0);
  } else box.replaceChildren(...t.content.childNodes);
}
function render() {
  if (!S || SIM) return;
  CARD_EAGER = true;
  if (MODE === "online" && Online.role === "host") Online.publish();
  // ドラッグ中に盤面を作り直すと、指の下のカードが消えて指を離した合図が届かなくなる（iPhoneなど）。
  // そのためドラッグが終わるまで描き直しを待つ
  // 指の操作の印だけが残っていたら外す（ドラッグの札が画面から消えた・長押しの表示が閉じている）
  if (drag && drag.started && drag.el && !document.body.contains(drag.el)) { try { endDrag(); } catch (e) {} drag = null; }
  if (press && press.shown && (!$("#preview") || $("#preview").hidden)) press = null;
  if ((drag && drag.started) || (press && press.shown)) { renderDeferred = true; return; }
  // 攻撃の演出中は、ぶつかる瞬間まで盤面を描き直さない
  if (Motion.holding()) { Motion.renderPending = true; return; }
  renderDeferred = false;
  clearDragLeftovers();
  hidePreview();
  if (typeof Cinema !== "undefined" && S.phase !== "draft") Cinema.watch();   // 試合開始・じゃんけん・先攻後攻・ターンの始めの大きな演出
  app.classList.add("battle");                       // 対戦前（じゃんけんなど）も同じ舞台を敷く
  app.classList.toggle("pre", S.phase !== "play");    // 対戦前は暗めに
  app.classList.toggle("sdmode", S.phase === "draft");   // 選定戦の取り合い：対戦の舞台は使わない
  if (S.phase === "draft" && typeof SenDraft !== "undefined") { Mull.close(); $("#sheet").hidden = true; const h = SenDraft.screenHTML(); if (h !== lastDraftHTML) { lastDraftHTML = h; morphInto(app, h); } return; }
  lastDraftHTML = "";
  // じゃんけん・先攻後攻は専用の画面。マリガンからは対戦の画面の上で行う（手札を配る演出：js/mull.js）
  if (S.phase === "rps" || S.phase === "choose") {
    Mull.close(); $("#sheet").hidden = true;
    // 相手が手を選んだだけで、じゃんけんの手などの登場の動きが出直さないように（同じ場面の描き直しでは動かさない）
    if (RK.busy) { RK.pend = true; return; }   // じゃんけんのカードを投げている途中は描き直さない（動きが消えるので）
    const k = `${S.gid}|${S.phase}|${S.rps.round}|${S.rps.picks[ME] || ""}`, h = pregameHTML(k === lastPreKey);
    lastPreKey = k;
    if (h !== lastPreHTML || !app.querySelector(":scope > .pg")) { lastPreHTML = h; morphInto(app, h); }   // 中身が同じでも、画面にじゃんけんがなければ描く
    return;
  }
  lastPreHTML = "";
  BattleSave.save();   // 落ちても続きから再開できるように（12-01）
  const tk = `${S.gid}-${S.turnNo}`;
  if (S.turn === ME && !S.over && tk !== lastTurnKey) { lastTurnKey = tk; }
  const me = S.players[ME];
  // 描き直しても絵が一瞬消えないように、前の画面の読み込み済みの絵（img）をそのまま使い回す
  const oldImgs = new Map();
  app.querySelectorAll("img").forEach(im => { if (im.complete && im.naturalWidth) { const k = im.getAttribute("src"); (oldImgs.get(k) || oldImgs.set(k, []).get(k)).push(im); } });
  const html = `
    ${pbarHTML(OP)}
    ${fieldHTML(OP)}
    <div class="mid">
      <div class="pile" aria-label="自分の山札 ${me.deck.length}枚"><span class="pback"></span><b>${me.deck.length}</b></div>
      <div class="graves">${graveBtnHTML(OP)}${graveBtnHTML(ME)}</div>
      ${endButtonHTML()}
    </div>
    ${fieldHTML(ME)}
    <div class="hand">${handOrder(me).map(i => {
      const id = me.hand[i];
      // 自分のターンに使えないカードは色を薄くする（相手のターン中は普通に見せる）
      const dim = !DEF[id] || (id !== GEAR_ID && S.turn === ME && !S.over && !canPlay(ME, i).ok);
      const sel = ui.sel && ui.sel.kind === "hand" && ui.sel.idx === i;
      return cardHTML(DEF[id], { cost: DEF[id] ? effCost(ME, DEF[id], i) : undefined, cls: `${dim ? "dim" : ""} ${sel ? "sel" : ""} ${id === GEAR_ID ? "gearstack" : ""}`, attrs: `data-hand="${i}"`, ...(id === GEAR_ID ? { count: me.gears || 0, showCost: false } : {}), ...(S.turn === ME && me.played && DEF[id] && (DEF[id].effects || []).some(e => e.per === "played") ? { perN: me.played } : {}), ...(handGrowAt(me, i) ? { grow: handGrowAt(me, i) } : {}), ...(DEF[id] && (DEF[id].effects || []).some(e => e.kind === "tide") ? { tideN: tideDmg(ME, DEF[id].effects.find(e => e.kind === "tide")) } : {}), ...(DEF[id] && (DEF[id].effects || []).some(e => e.cond === "gyGhostGE") ? { gyN: [gyChars(me).filter(isGhostCard).length, DEF[id].effects.find(e => e.cond === "gyGhostGE").cn] } : {}) });
    }).join("")}</div>
    ${pbarHTML(ME)}
    ${typeof Online !== "undefined" && MODE === "online" ? Online.bannerHTML() : ""}`;
  // 前と同じ画面なら作り直さない（作り直しはスマホでは重い）
  if (html === lastBoardHTML && app.querySelector(".pbar") && !app.querySelector('[style*="visibility: hidden"]')) { renderSheet(); Mull.after(); Dig.after(); Pick.after(); PushPick.after(); CheatPick.after(); return; }
  lastBoardHTML = html;
  app.innerHTML = html;
  if (oldImgs.size) app.querySelectorAll("img").forEach(im => { const l = oldImgs.get(im.getAttribute("src")); if (l && l.length) { const o = l.pop(); o.className = im.className; im.replaceWith(o); } });
  layoutHand();
  renderSheet();
  Motion.afterRender();
  Mull.after();
  Dig.after();
  Pick.after();
  PushPick.after();
  CheatPick.after();
}

/* ---------- 対戦前の画面（じゃんけん・先攻後攻・マリガン） ---------- */
const RPS_ICON = {
  g: '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M14 22c0-3 2-5 4.5-5S23 19 23 22v-1c0-3 2-5 4.5-5s4.5 2 4.5 5v1c0-2.5 2-4 4-4s4 1.5 4 4v8c0 7-5 12-12 12h-4c-6 0-11-5-11-11v-6c0-2 1.5-3.5 3.5-3.5"/><path d="M18 17v9M23 21v6M28 20v6M10 30c3-1 7-1 9 2"/></svg>',
  c: '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M19 27 14 7.5c-.6-2.4 1-4.5 3.2-4.5 1.6 0 2.9 1.1 3.3 2.7L25 22"/><path d="M27 22 31 5.5c.4-1.6 1.8-2.7 3.4-2.5 2.1.3 3.4 2.4 2.8 4.4L32 26"/><path d="M12 30c0-3 2-4.5 4.5-4.5h15c3 0 5 2 5 5v3c0 6-5 11-11 11h-3c-6 0-10.5-4.5-10.5-10.5z"/><path d="M17 33h13"/></svg>',
  p: '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M14 27V12c0-1.7 1.3-3 3-3s3 1.3 3 3v11M20 22V7c0-1.7 1.3-3 3-3s3 1.3 3 3v15M26 22V8c0-1.7 1.3-3 3-3s3 1.3 3 3v15M32 24v-9c0-1.7 1.3-3 3-3s3 1.3 3 3v15c0 8-6 14-14 14h-1c-5 0-8-2.5-11-6l-5-7c-1-1.5-.6-3.4.9-4.4 1.4-.9 3.2-.6 4.2.7L14 29"/></svg>'
};
/* その人のスリーブ（カードの裏）の絵。CPU や付けていない人は初期の裏面 */
function sleeveOf(pi) {
  const p = S && S.players && S.players[pi];
  if (p && typeof p.sleeve === "string" && p.sleeve) return p.sleeve;
  if (pi === ME && typeof Skins !== "undefined") { const s = Skins.equipped("sleeve"); if (s && s.art && !s.default) return s.art; }
  return "ui/card-back.webp";
}

/* ---------- じゃんけんのカードの選び方（2026-11-27 オーナー：シンプルに）----------
   ・タップ：そのカードで決定（投げる）
   ・「おまかせ」：3枚を裏返して短く混ぜ、1枚がめくれて決定 */
const RK = {
  f: 1, busy: false, pend: false, key: "", st: null,
  root() { return document.getElementById("rk"); },
  sync(k) { if (this.key !== k) { this.key = k; this.f = 1; this.busy = false; this.pend = false; } },
  focus(i, quiet) {
    const r = this.root(); if (!r || this.busy || r.classList.contains("off")) return;
    i = Math.max(0, Math.min(2, i)); if (i === this.f) return;
    this.f = i;
    r.querySelectorAll(".rk-card").forEach((b, k) => b.classList.toggle("on", k === i));
    if (!quiet) { Sound.play("flip"); try { navigator.vibrate && navigator.vibrate(6); } catch (e) {} }
  },
  done(v) {
    setTimeout(() => { this.busy = false; const p = this.pend; this.pend = false; if (S && S.phase === "rps" && !S.rps.picks[ME]) doRps(v); else if (p) render(); }, Motion.reduced ? 60 : 220);
  },
  go(i) {
    const r = this.root(); if (!r || this.busy || r.classList.contains("off")) return;
    if (typeof Tut !== "undefined" && !Tut.allow("rps")) return;
    if (i == null) i = this.f;
    const cards = [...r.querySelectorAll(".rk-card")], c = cards[i]; if (!c) return;
    this.busy = true; this.f = i;
    cards.forEach((b, k) => { b.classList.toggle("on", k === i); b.classList.toggle("gone", k !== i); });
    c.classList.add("thrown"); r.classList.add("sent");
    Sound.play("swing"); try { navigator.vibrate && navigator.vibrate(15); } catch (e) {}
    this.done(c.dataset.v);
  },
  rand() {
    const r = this.root(); if (!r || this.busy || r.classList.contains("off")) return;
    if (typeof Tut !== "undefined" && !Tut.allow("rps")) return;
    this.busy = true;
    const cards = [...r.querySelectorAll(".rk-card")], i = Math.floor(Math.random() * 3);
    r.classList.add("shuf", "sent"); cards.forEach(b => b.classList.remove("on"));
    const t = Motion.reduced ? 0 : 1;
    Sound.play("flip");
    setTimeout(() => { cards.forEach(b => b.classList.add("back")); }, 60 * t);
    [200, 380].forEach(ms => setTimeout(() => Sound.play("flip"), ms * t));
    setTimeout(() => { r.classList.remove("shuf"); cards[i].classList.add("on", "pick"); }, 560 * t);
    setTimeout(() => { cards[i].classList.remove("back"); Sound.play("rare"); }, 660 * t);
    setTimeout(() => { this.f = i; cards.forEach((b, k) => b.classList.toggle("gone", k !== i)); cards[i].classList.add("thrown"); r.classList.add("sent"); Sound.play("swing"); this.done(cards[i].dataset.v); }, 900 * t);
  },
  /* 指の動き */
  down(e) {
    const r = this.root(), c = e.target.closest && e.target.closest(".rk-card");
    if (!r || !c || this.busy || c.disabled || r.classList.contains("off")) return;
    this.st = { x: e.clientX, y: e.clientY, i: +c.dataset.rk, moved: false, id: e.pointerId };
  },
  move(e) {
    const st = this.st; if (!st || e.pointerId !== st.id) return;
    const dx = e.clientX - st.x, dy = e.clientY - st.y;
    if (Math.abs(dx) > 14 || Math.abs(dy) > 14) st.moved = true;   // 指が大きく動いたら、押すのをやめたとみなす
  },
  up(e) {
    const st = this.st; if (!st || e.pointerId !== st.id) return;
    this.st = null;
    if (st.moved) return;
    this.go(st.i);   // タップ1回で決定
  }
};
document.addEventListener("pointerdown", e => RK.down(e));
document.addEventListener("pointermove", e => RK.move(e), { passive: true });
document.addEventListener("pointerup", e => RK.up(e));
document.addEventListener("pointercancel", () => { RK.st = null; });
document.addEventListener("contextmenu", e => { if (e.target.closest && e.target.closest(".rk, .br-card, .pg-opt")) e.preventDefault(); });   // 長押しのメニューを出さない
document.addEventListener("click", e => { const c = e.target.closest && e.target.closest(".rk-card"); if (c && e.detail === 0) RK.go(+c.dataset.rk); });   // キーボードで押したとき

/* じゃんけんの手（Gemini の絵を切り分けたもの：ui/rps-g/c/p.webp） */
const rpsImg = k => `<img class="rpsimg" src="ui/bt/rps-${k}.webp" alt="" draggable="false">`;   // 2026-11-23：カードの絵に
function pregameHTML(still) {
  const me = S.players[ME], op = S.players[OP];
  const wait = typeof Online !== "undefined" && MODE === "online" && Online.blocked();
  const face = pi => { const id = playerIcon(pi); return `<span class="pg-face">${id ? iconImgHTML(id) : typeof DEFAULT_AVATAR_HTML !== "undefined" ? DEFAULT_AVATAR_HTML : `<span class="glyph">召</span>`}</span>`; };
  const plate = (pi, status) => { const p = S.players[pi];
    return `<div class="pg-plate ${pi === ME ? "me" : "op"}">${face(pi)}<span class="pg-name"><b>${esc(p.name)}</b>${p.title ? `<em class="pg-title">${esc(p.title)}</em>` : ""}<small>${esc(p.deckName || "")}</small></span>${status ? `<span class="pg-st">${status}</span>` : ""}</div>`; };
  const dots = `<span class="pg-dots"><i></i><i></i><i></i></span>`;
  let body = "", opSt = "", meSt = "", ph = S.phase;
  const last = S.rps.last;
  if (ph === "draft" && typeof SenDraft !== "undefined") body = SenDraft.bodyHTML();
  else if (ph === "rps") {
    const mine = S.rps.picks[ME];
    opSt = S.rps.picks[OP] ? `<em class="ok">選択済み</em>` : `<em>考え中${dots}</em>`;
    RK.sync(`${S.gid}|${S.rps.round}`);
    const sl = esc(sleeveOf(ME));
    if (typeof Cinema !== "undefined") Cinema.preload(["g", "c", "p"].map(k => `ui/bt/rps-${k}.webp`).concat([sleeveOf(ME), sleeveOf(OP), "ui/bt/first.webp", "ui/bt/second.webp"]));
    body = `<div class="pg-title"><b>${last ? "あいこ！" : "じゃんけん"}</b><small>${last ? "もう一度" : "勝てば先攻・後攻を選べる"}</small></div>
      ${mine ? `<div class="pg-chosen"><span class="rk-in"><img class="rk-front" src="ui/bt/rps-${mine}.webp" alt="" draggable="false"></span><span>${RPS[mine]}</span></div><p class="pg-wait">相手を待っています${dots}</p>`
        : `<div class="rk ${wait ? "off" : ""}" id="rk">
          <div class="rk-fan">${["g", "c", "p"].map((k, i) => `<button type="button" class="rk-card" style="--i:${i}" data-rk="${i}" data-v="${k}" ${wait ? "disabled" : ""} aria-label="${RPS[k]}を出す"><span class="rk-in"><img class="rk-front" src="ui/bt/rps-${k}.webp" alt="" draggable="false"><i class="rk-back" style="background-image:url('${sl}')"></i></span><b>${RPS[k]}</b></button>`).join("")}</div>
          <div class="rk-ctl"><button type="button" class="rk-rand" data-act="rkRand" ${wait ? "disabled" : ""}><i style="background-image:url('${sl}')"></i>おまかせ</button></div>
          <p class="rk-hint">出す手をタップ</p></div>`}`;
  } else if (ph === "choose") {
    const win = S.rpsWinner === ME;
    body = S.sen ? `<div class="pg-title ${win ? "win" : ""}"><b>デッキ完成！</b><small>${win ? "じゃんけんに負けたあなたが、先攻か後攻かを選べます" : "じゃんけんに負けた相手が、先攻・後攻を選びます"}</small></div>`
      : `<div class="pg-title ${win ? "win" : ""}"><b>${win ? "あなたの勝ち！" : "相手の勝ち"}</b><small>${win ? "先攻か後攻かを選んでください" : ""}</small></div>`;
    body += `
      ${win ? `<div class="pg-order">
          <button type="button" class="pg-opt first" data-act="choose" data-v="1" ${wait ? "disabled" : ""}><img class="pg-oemb" src="ui/bt/first.webp" alt="" draggable="false"><span class="pg-oen">FIRST</span><b>先攻</b><small>先に動ける<br>最初のターンは引かない</small></button>
          <button type="button" class="pg-opt second" data-act="choose" data-v="0" ${wait ? "disabled" : ""}><img class="pg-oemb" src="ui/bt/second.webp" alt="" draggable="false"><span class="pg-oen">SECOND</span><b>後攻</b><small>「境界の欠片」で<br>1回だけエナジー+1</small></button>
        </div>` : `<p class="pg-wait">相手が先攻・後攻を選んでいます${dots}</p>`}`;
  } else if (ph === "mulligan") {
    const done = S.mull[ME];
    opSt = S.mull[OP] != null ? `<em class="ok">準備完了</em>` : `<em>考え中${dots}</em>`;
    body = `<div class="pg-title sm"><span class="pg-chip ${S.first === ME ? "first" : "second"}">${S.first === ME ? "先攻" : "後攻"}</span><b>最初の手札</b></div>
      <div class="pg-hand5 ${done == null ? "deal" : ""}">${handOrder(me).map((i, k) => `<div class="pg-hc" style="--i:${k}">${cardHTML(DEF[me.hand[i]], { static: true, attrs: `data-hand="${i}"` })}</div>`).join("")}</div>
      ${done == null ? `<div class="pg-btns">
          <button type="button" class="btn primary" data-act="mull" data-v="0" ${wait ? "disabled" : ""}>このまま始める</button>
          <button type="button" class="btn pg-redo" data-act="mull" data-v="1" ${wait ? "disabled" : ""}>${RES_IC.again}引き直す</button>
        </div><p class="pg-hint">引き直しは1回だけ（全部入れ替え）</p>`
      : `<p class="pg-wait">${done ? "引き直しました。" : ""}相手を待っています${dots}</p>`}`;
  }
  const net = typeof Online !== "undefined" && MODE === "online" ? Online.bannerHTML() : "";
  return `<div class="pre pg pg-${ph} ${still ? "noanim" : ""}">
    <div class="pg-bg" aria-hidden="true"></div>
    <div class="pre-top"><button type="button" class="chip" data-act="menu">メニュー</button></div>
    ${plate(OP, opSt)}
    <div class="pg-center">${body}</div>
    ${plate(ME, meSt)}${net}</div>`;
}

function doRps(v) {
  if (typeof Tut !== "undefined" && !Tut.allow("rps")) return;
  if (MODE === "online" && Online.role === "guest") return Online.send({ t: "rps", v });
  rpsPick(ME, v);
}
function doChoose(first) {
  if (typeof Tut !== "undefined" && !Tut.allow("choose", { first })) return;
  if (MODE === "online" && Online.role === "guest") return Online.send({ t: "choose", first });
  chooseOrder(ME, first);
}
function doMull(redraw) {
  if (typeof Tut !== "undefined" && !Tut.allow("mull", { redraw })) return;
  const go = () => {
    if (MODE === "online" && Online.role === "guest") return Online.send({ t: "mull", redraw });
    mulligan(ME, redraw);
  };
  Mull.choose(redraw, go);
}

/* 手札が多いときはカードを重ねて、全部が手札の幅に収まるようにする */
/* 手札はコストの安い順に表示する（実際の手札の順番は変えない。data-hand は元の位置） */
function handOrder(p) {
  const key = i => p.hand[i] === GEAR_ID ? 100 : DEF[p.hand[i]] ? effCost(ME, DEF[p.hand[i]], i) : 99;   // 歯車はいちばん右
  return p.hand.map((id, i) => i).sort((a, b) => {
    const A = p.hand[a], B = p.hand[b];
    return key(a) - key(b) || (DEF[A] && DEF[B] ? (DEF[A].type === DEF[B].type ? 0 : DEF[A].type === "char" ? -1 : 1) || DEF[A].name.localeCompare(DEF[B].name, "ja") : 0) || a - b;
  });
}

function layoutHand() {
  const h = app.querySelector(".hand");
  if (!h || !h.children.length) return;
  const cs = [...h.children], n = cs.length;
  const w = cs[0].offsetWidth, box = h.clientWidth, gap = 6;
  // 扇形に並べる：横の間隔を決め、中央から離れるほど傾けて少し下げる
  // 傾けると端のカードが外に少しはみ出すので、その分だけ内側に詰める
  const step = n > 1 ? Math.min(w + gap, (box - w - 24) / (n - 1)) : 0;
  const fan = step < w; // 重なるときだけ扇にする
  const per = fan && n > 1 ? Math.min(4.5, 26 / (n - 1)) : 0;
  cs.forEach((c, i) => {
    const t = i - (n - 1) / 2;
    c.style.marginLeft = i ? (step - w) + "px" : "0";
    c.style.zIndex = i + 1;
    c.style.setProperty("--rot", (t * per).toFixed(2) + "deg");
    c.style.setProperty("--dy", (fan ? Math.abs(t) * Math.abs(t) * 1.3 : 0).toFixed(1) + "px");
  });
}

/* 写し取ったイドラ（12-01）：名前・レア度・世界・絵はイドラのまま、数値と能力は写したカード */
function unitFace(u) {
  const d = DEF[u.id]; if (!u.skin || !DEF[u.skin]) return d;
  const s = DEF[u.skin]; return { ...d, name: s.name, rarity: s.rarity, world: s.world, cost: s.cost, art: s.art, glyph: s.glyph };
}
function detailHTML(id, unit, owner, full) {
  const d = DEF[id];
  if (unit && unit.skin && DEF[unit.skin]) {   // 写し取ったイドラ
    const f = unitFace(unit);
    return `
    <div class="sheet-card">${cardHTML(f, { unit, static: true, pi: owner, look: null })}</div>
    <div class="sheet-body">
      <div class="sh-name">${esc(f.name)}</div>
      <div class="sh-meta">${WORLDS[f.world]} ・ ${TYPES[f.type]} ・ コスト${f.cost}</div>
      <div class="sh-stats">攻撃 ${unit.atk} ／ 体力 ${unit.hp}/${unit.maxHp}</div>
      <p class="sh-text"><b>写し取り：${esc(d.name)}</b>（${esc(d.name)}の攻撃力・体力・効果を写している）</p>
      ${unit.silenced ? `<p class="sh-text">沈黙：効果をすべて失っています。</p>` : `<p class="sh-text">${cardTextHTML(d, { full })}</p>`}
    </div>`;
  }
  const statLine = d.type === "char"
    ? `<div class="sh-stats">攻撃 ${unit ? unit.atk : d.atk} ／ 体力 ${unit ? `${unit.hp}/${unit.maxHp}` : d.hp}${unit && unit.frozen ? "（凍結：次のターンは攻撃できません）" : unit && !unit.ready && owner === ME ? "（このターンは攻撃できません）" : ""}</div>`
    : "";
  return `
    <div class="sheet-card">${cardHTML(d, { unit, static: true, pi: owner })}</div>
    <div class="sheet-body">
      <div class="sh-name">${esc(d.name)}</div>
      <div class="sh-meta">${WORLDS[d.world]} ・ ${TYPES[d.type]} ・ コスト${d.cost}</div>
      ${statLine}
      ${unit && unit.silenced ? `<p class="sh-text">沈黙：効果をすべて失っています。</p>` : `<p class="sh-text">${cardTextHTML(d, { full })}</p>`}
      ${unit && !unit.silenced && ((unit.kws || []).length || unit.armorPlus) ? `<p class="sh-text">与えられたキーワード能力：\n${kwChipsHTML([...(unit.kws || []).filter(k => KEYWORDS[k]).map(k => ({ label: KEYWORDS[k].label, text: KEYWORDS[k].text })), ...(unit.armorPlus ? [{ label: `装甲+${unit.armorPlus}`, text: `受けるダメージをさらに${unit.armorPlus}減らす。` }] : [])], full)}</p>` : ""}`;
}

function renderSheet() {
  const el = $("#sheet");
  if (!S || !ui.sel || S.over) { el.hidden = true; return; }
  if (ui.mode === "target" && PushPick.role()) { el.hidden = true; return; }   // 押し出しは選ぶ画面を出す
  if (ui.mode) {
    let msg;
    if (ui.mode === "target") {
      const d = DEF[S.players[ME].hand[ui.sel.idx]];
      if (!d) { ui = { sel: null, mode: null }; el.hidden = true; return; }
      const r = curRole();
      msg = r === "sacrifice" ? `${esc(d.name)}：代償として破壊する自分のキャラをタップしてください`
        : r === "enemyF" ? (faceOK(d, ui.gear) ? `${esc(d.name)}の対象にする相手キャラか、上の相手の顔をタップしてください` : `${esc(d.name)}の対象にする相手キャラをタップしてください`)
        : r === "any" ? `${esc(d.name)}の対象にするキャラ（自分か相手）をタップしてください`
        : r === "enemy2" ? `${esc(d.name)}：2体目の相手キャラをタップしてください`
        : `${esc(d.name)}の対象にする${r === "enemy" ? "相手" : "自分"}のキャラをタップしてください`;
    } else {
      const u = selectedUnit();
      msg = !S.players[OP].field.length ? "上の相手の顔をタップして直接攻撃"
        : guards(OP).length && u && kw(u, "pierce") ? "直撃：守護を無視して、好きな相手キャラか上の相手の顔をタップ"
        : guards(OP).length ? "守護を持つ相手キャラをタップしてください（守護がいる間は、ほかのキャラも本体も攻撃できません）"
        : "攻撃する相手キャラか、上の相手の顔をタップ";
    }
    el.className = "sheet banner";
    el.innerHTML = `<p>${msg}</p><button type="button" class="btn" data-act="cancel">やめる</button>`;
    el.hidden = false;
    return;
  }
  let id, unit = null, playable = null;
  if (ui.sel.kind === "hand") {
    id = S.players[ME].hand[ui.sel.idx];
    if (!id) { ui.sel = null; el.hidden = true; return; }
    playable = !canAct() ? { ok: false, reason: S.turn === ME ? "送信中です" : "相手のターンです" } : canPlay(ME, ui.sel.idx);
  } else {
    unit = S.players[ui.sel.owner].field.find(u => u.uid === ui.sel.uid);
    if (!unit) { ui.sel = null; el.hidden = true; return; }
    id = unit.id;
  }
  el.className = "sheet";
  el.innerHTML = detailHTML(id, unit, ui.sel.owner) + `
      <div class="sh-actions">
        ${playable && playable.ok && gearChoice(ME, ui.sel.idx) ? `<button type="button" class="btn primary" data-act="playGear">歯車を${DEF[id].gear}枚使って出す</button><button type="button" class="btn" data-act="play">使わずに出す</button>`
          : playable ? `<button type="button" class="btn primary" data-act="play" ${playable.ok ? "" : "disabled"}>${playable.ok ? "出す" : playable.reason}</button>` : ""}
        <button type="button" class="btn" data-act="cancel">閉じる</button>
      </div>
    </div>`;
  el.hidden = false;
}

/* ---------- ホバー（PC）／長押し（スマホ）で効果を表示 ---------- */
function cardInfoFromEl(card) {
  if (!S) return null;
  if (card.dataset.hand != null) { const id = S.players[ME].hand[+card.dataset.hand]; return id ? { id, unit: null, owner: ME } : null; }
  if (card.dataset.uid != null) {
    const owner = +card.dataset.owner;
    const unit = S.players[owner].field.find(u => u.uid === +card.dataset.uid);
    return unit ? { id: unit.id, unit, owner } : null;
  }
  return null;
}
function showPreview(card) {
  const info = cardInfoFromEl(card);
  if (!info || !DEF[info.id]) return;
  const p = $("#preview");
  p.innerHTML = detailHTML(info.id, info.unit, info.owner, true) + "</div>";
  p.hidden = false;
  const r = card.getBoundingClientRect(), ph = p.offsetHeight;
  const top = r.top > innerHeight / 2 ? r.top - ph - 14 : r.bottom + 14;
  p.style.top = Math.max(8, Math.min(innerHeight - ph - 8, top)) + "px";
}
function hidePreview() {
  const p = $("#preview"); if (p) p.hidden = true; hoverEl = null;
  document.querySelectorAll("#app .card.peek").forEach(c => c.classList.remove("peek"));
}

let hoverEl = null;
document.addEventListener("pointerover", e => {
  if (e.pointerType !== "mouse" || (drag && drag.started)) return;
  const c = e.target.closest("#app .card");
  if (c && c !== hoverEl) { hoverEl = c; showPreview(c); }
});
document.addEventListener("pointerout", e => {
  if (e.pointerType !== "mouse") return;
  const c = e.target.closest("#app .card");
  if (c && !c.contains(e.relatedTarget)) hidePreview();
});

/* ---------- ドラッグ＆ドロップ ---------- */
let drag = null, press = null, suppressClickUntil = 0;
const LONG_PRESS = 350;

/* 長押しで効果を見る（スマホ）。見ている間に指を滑らせると、指の下のカードの効果に切り替わる */
function peekAt(card) {
  if (!card || card === press.card) return;
  press.card = card;
  document.querySelectorAll("#app .card.peek").forEach(c => c.classList.remove("peek"));
  card.classList.add("peek");
  showPreview(card);
}

document.addEventListener("pointerdown", e => {
  if (!S || S.over || e.button > 0) return;
  const card = e.target.closest("#app .card");
  if (!card) return;
  if (e.pointerType !== "mouse") {
    press = { x: e.clientX, y: e.clientY, shown: false, card: null };
    press.timer = setTimeout(() => {
      if (!press || (drag && drag.started)) return;
      press.shown = true;
      drag = null; // 効果を見始めたら、このタッチではカードを動かさない
      ui = { sel: null, mode: null }; renderSheet();
      peekAt(card);
    }, LONG_PRESS);
  }
  if (!canAct()) return;
  if (card.dataset.hand != null) {
    drag = { kind: "hand", idx: +card.dataset.hand, el: card, sx: e.clientX, sy: e.clientY, started: false };
  } else if (+card.dataset.owner === ME) {
    const u = S.players[ME].field.find(x => x.uid === +card.dataset.uid);
    if (u && u.ready) drag = { kind: "unit", uid: u.uid, el: card, sx: e.clientX, sy: e.clientY, started: false };
  }
});

document.addEventListener("pointermove", e => {
  if (press) {
    if (press.shown) {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const c = el && el.closest("#app .card");
      if (c) peekAt(c);
      return;
    }
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) { clearTimeout(press.timer); press = null; }
  }
  if (!drag) return;
  if (!drag.started) {
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 8) return;
    if (press && press.shown) { drag = null; return; }
    startDrag();
  }
  moveDrag(e.clientX, e.clientY);
});

document.addEventListener("pointerup", e => finishPointer(e, true));
document.addEventListener("pointercancel", e => finishPointer(e, false));

function finishPointer(e, commit) {
  if (press) {
    clearTimeout(press.timer);
    const wasPeek = press.shown;
    press = null;
    if (wasPeek) { hidePreview(); blockClick(); if (renderDeferred) render(); }
  }
  if (drag && drag.started) {
    const action = commit ? dropAction(e.clientX, e.clientY) : null;
    endDrag();
    drag = null;
    blockClick();
    if (action) action();
    if (renderDeferred) render();
  }
  drag = null;
}

/* ドラッグの途中で取り残された絵（指を離した合図が届かなかった場合など）を片付ける */
function clearDragLeftovers() {
  document.querySelectorAll("#fx .ghost, #fx .arrow").forEach(el => el.remove());
}
function cancelDrag() {
  if (drag && drag.started) { endDrag(); drag = null; if (renderDeferred) render(); }
  drag = null;
  if (press) { clearTimeout(press.timer); press = null; }
  hidePreview();
  if (renderDeferred) render();
}
document.addEventListener("visibilitychange", () => { if (document.hidden) cancelDrag(); });
window.addEventListener("blur", cancelDrag);
/* 指を離した直後に届く「タップ」を無視する（iPhoneは少し遅れて届くので時間で判断する） */
function blockClick() { suppressClickUntil = Date.now() + 450; }

/* 手札をドラッグしたときに、どこへ落とせば使えるか */
function handDropSide(d) {
  const roles = neededRoles(ME, d);
  // 対象が1つだけの魔法は、対象のキャラに直接落とす。それ以外は自分の場に落として、必要なら対象を選ぶ
  if (d.type === "spell" && roles.length === 1 && ["enemy", "own"].includes(roles[0])) return { units: roleSide(ME, roles[0]), role: roles[0] };
  // 相手のキャラか相手プレイヤーに当てる魔法（直接ダメージなど）：相手のキャラにも、相手の顔にも直接落とせる（12-04 オーナー）
  if (d.type === "spell" && roles.length === 1 && roles[0] === "enemyF") {
    const idx = drag && drag.kind === "hand" ? drag.idx : -1, canGear = idx >= 0 && gearChoice(ME, idx);
    return { units: OP, role: "enemyF", face: faceOK(d, canGear || d.gear === "all" ? undefined : typeof d.gear === "number" ? false : undefined) };
  }
  return { field: true };
}

function startDrag() {
  clearDragLeftovers();
  drag.started = true;
  hidePreview();
  ui = { sel: null, mode: null };
  renderSheet();
  const zones = [];
  if (drag.kind === "hand") {
    const d = DEF[S.players[ME].hand[drag.idx]];
    if (!d) { drag = null; return; }
    const z = handDropSide(d);
    if (z.field) zones.push(app.querySelector(`.field[data-zone="${ME}"]`));
    else app.querySelectorAll(`[data-owner="${z.units}"]`).forEach(el => zones.push(el));
    if (z.face) zones.push(app.querySelector(`[data-player="${OP}"]`));
    const r = drag.el.getBoundingClientRect();
    const g = drag.el.cloneNode(true);
    g.classList.remove("dim", "sel");
    g.classList.add("ghost");
    g.style.width = drag.el.offsetWidth + "px"; g.style.height = drag.el.offsetHeight + "px"; g.style.margin = "0";
    $("#fx").appendChild(g);
    drag.ghost = g;
    drag.el.classList.add("lifted");
  } else {
    app.querySelectorAll(`[data-owner="${OP}"]`).forEach(el => zones.push(el));
    const u = S.players[ME].field.find(x => x.uid === drag.uid);
    if (canAttackPlayer(ME, u)) zones.push(app.querySelector(`[data-player="${OP}"]`));
    const r = drag.el.getBoundingClientRect();
    drag.ox = r.left + r.width / 2; drag.oy = r.top + r.height / 2;
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", "arrow");
    // 攻撃の矢印：まっすぐ伸びる線＋先の三角。狙えるものに重なると照準が出る（軽くするため、ぼかしや流れる模様は使わない）
    svg.innerHTML = `<line class="ar-glow" stroke="#ff7a5a" stroke-width="11" stroke-linecap="round" opacity=".25"/>
      <line class="ar-line" stroke="#ff6a4a" stroke-width="5" stroke-linecap="round"/>
      <path class="ar-head" d="M-14,-11 L10,0 L-14,11 L-8,0 Z" fill="#ff5a4a" stroke="#ffe0c0" stroke-width="1.5"/>
      <g class="ar-aim"><circle r="21" fill="none" stroke="#ff5a4a" stroke-width="3"/><circle r="5" fill="#ff5a4a"/></g>`;
    $("#fx").appendChild(svg);
    drag.svg = svg;
    drag.el.classList.add("sel");
  }
  drag.zones = zones.filter(Boolean);
  drag.zones.forEach(z => z.classList.add(z.classList.contains("field") ? "drop" : "tgt"));
}

function moveDrag(x, y) {
  if (!drag) return;
  if (drag.ghost) { drag.ghost.style.left = x + "px"; drag.ghost.style.top = y + "px"; }
  if (drag.svg) drawArrow(drag.svg, drag.ox, drag.oy, x, y);
  const el = document.elementFromPoint(x, y);
  const over = el ? drag.zones.find(z => z.contains(el)) : null;
  if (over !== drag.over) {
    if (drag.over) drag.over.classList.remove("over");
    if (over) over.classList.add("over");
    drag.over = over;
    if (drag.svg) drag.svg.classList.toggle("on", !!over);
  }
}

/* まっすぐの矢印。指の動きに合わせた描き直しは1フレームに1回まで */
let arrowRaf = 0, arrowTo = null;
function drawArrow(svg, x0, y0, x, y) {
  arrowTo = [svg, x0, y0, x, y];
  if (arrowRaf) return;
  arrowRaf = requestAnimationFrame(() => {
    arrowRaf = 0; const [sv, ax, ay, bx, by] = arrowTo;
    const ang = Math.atan2(by - ay, bx - ax), ex = bx - Math.cos(ang) * 8, ey = by - Math.sin(ang) * 8;
    sv.querySelectorAll("line").forEach(l => { l.setAttribute("x1", ax); l.setAttribute("y1", ay); l.setAttribute("x2", ex); l.setAttribute("y2", ey); });
    sv.querySelector(".ar-head").setAttribute("transform", `translate(${bx},${by}) rotate(${ang * 180 / Math.PI})`);
    sv.querySelector(".ar-aim").setAttribute("transform", `translate(${bx},${by})`);
  });
}

function endDrag() {
  if (drag.ghost) drag.ghost.remove();
  if (drag.svg) drag.svg.remove();
  drag.el.classList.remove("lifted", "sel");
  (drag.zones || []).forEach(z => z.classList.remove("drop", "tgt", "over"));
}

function dropAction(x, y) {
  const el = document.elementFromPoint(x, y);
  if (!el) return null;
  const unitEl = el.closest("[data-uid]"), plEl = el.closest("[data-player]"), fieldEl = el.closest(".field");
  if (drag.kind === "hand") {
    const idx = drag.idx, d = DEF[S.players[ME].hand[idx]], chk = canPlay(ME, idx);
    const z = handDropSide(d);
    if (z.face && plEl && +plEl.dataset.player === OP && !unitEl) {   // 相手の顔に落とした → 相手プレイヤーを対象に使う
      if (!chk.ok) return () => toast(chk.reason);
      const t = { enemyF: "face" };
      if (pushRoles(ME, d).length) return () => beginPlay(idx);
      if (gearChoice(ME, idx)) {
        // 顔に当たるのが歯車を使ったときだけなら、聞かずに歯車を使う。どちらでも当たるなら、使うか選んでもらう
        if (!faceOK(d, false)) return () => doPlay(idx, t, true);
        if (faceOK(d, true)) return () => askGear(idx, t);
        return () => doPlay(idx, t, false);
      }
      return () => doPlay(idx, t);
    }
    if (z.units != null) {
      if (!unitEl || +unitEl.dataset.owner !== z.units) return null;
      if (!chk.ok) return () => toast(chk.reason);
      const uid = +unitEl.dataset.uid, tu = S.players[z.units].field.find(x => x.uid === uid);
      if (isEnemyRole(z.role) && tu && !canTarget(tu)) return () => toast(hidden(tu) ? "隠密のキャラは対象に選べません" : "呪文耐性のキャラは対象に選べません");
      if (tu && !roleOK(tu, d, z.role)) return () => toast(roleNg(d, z.role));
      if (pushRoles(ME, d).length) return () => beginPlay(idx);   // 押し出しが要るときは選ぶ画面へ
      if (gearChoice(ME, idx)) return () => askGear(idx, { [z.role]: uid });   // 歯車を使うか選んでもらう（落としたキャラはそのまま対象）
      return () => doPlay(idx, { [z.role]: uid });
    }
    if (!fieldEl || +fieldEl.dataset.zone !== ME) return null;
    if (!chk.ok) return () => toast(chk.reason);
    // 対象（や代償）が必要なカード：場に置いたあと対象を選ぶ
    return () => beginPlay(idx);
  }
  const uid = drag.uid;
  if (unitEl && +unitEl.dataset.owner === OP) {
    const t = +unitEl.dataset.uid, tu = S.players[OP].field.find(x => x.uid === t);
    if (tu && !canAttackUnit(ME, tu, S.players[ME].field.find(x => x.uid === uid))) return () => toast(hidden(tu) ? "隠密のキャラは攻撃できません" : "守護を持つキャラを先に攻撃してください");
    return () => doAttack(uid, t);
  }
  if (plEl && +plEl.dataset.player === OP) {
    const u = S.players[ME].field.find(x => x.uid === uid);
    if (!canAttackPlayer(ME, u)) return () => toast(rushOnly(u) ? "突進：場に出たターンは、キャラにしか攻撃できません" : "守護を持つキャラがいるので、相手の本体は攻撃できません");
    return () => doAttack(uid, "player");
  }
  return null;
}

/* 真ん中に出る案内。kind：warn＝警告・注意（赤い枠）／info＝ふつうの知らせ（金の枠）。
   書かなければ文で決める（「〜できません」「足りません」「までです」「ください」など＝警告）。
   12-04 オーナー：前は全部赤い枠で、「◯◯を使うデッキにしました」まで警告に見えた */
const TOAST_WARN = /ません|ください|こえます|超え|までです|上限|いっぱい|時間切れ|失敗|エラー/;
function toast(msg, kind) {
  const t = document.createElement("div");
  msg = String(msg == null ? "" : msg);
  const k = kind || (TOAST_WARN.test(msg) ? "warn" : "info");
  t.className = `toast ${k}`; t.textContent = msg; t.setAttribute("role", k === "warn" ? "alert" : "status");
  document.body.appendChild(t);   // 12-03：#fx（重なり順30）の中だと、デッキ編成などの全画面（#overlay 40）の裏に隠れて見えなかった
  setTimeout(() => t.remove(), 1800);
}

/* 演出。対人戦のホストでは、相手の画面でも同じ演出を出すために記録しておく */
function fx(sel, text, cls) {
  if (SIM) return;
  if (S && S.fxMulti && /^(freeze|silence|poof|tohand|todeck|void|poison|guard)$/.test(cls)) cls += ":m";
  if (MODE === "online" && Online.role === "host") Online.queueFx(sel, text, cls);
  playFx(sel, text, cls);
}
/* 効果音だけを鳴らす（対人戦では相手の画面でも鳴る） */
function sfx(name) { fx("sfx", name, "sfx"); }
function playFx(sel, text, cls) {
  if (Motion.holding()) { Motion.queue.push([sel, text, cls]); return; }
  runFx(sel, text, cls);
}
function runFx(sel, text, cls) {
  if (/^(bolt|freeze|silence|poof|tohand|todeck|void|voidback|pierce|poison|guard|gear|reveal|peek|wait|wardup|wardbreak)(:|$)/.test(cls || "")) { Vfx.run(sel, text, cls); return; }
  if (sel === "sfx") { Sound.play(text); return; }
  if (cls === "lunge") { Motion.lunge(sel, text); return; }
  if (sel === "cast") { Motion.cast(text, +cls.slice(4)); return; }
  if (sel === "cutin") { const [n, label] = cls.slice(5).split("|"); Motion.cutin(text, +n, label); return; }   // cutin1|文 で下の文を替える
  if (sel === "finisher") { Motion.finisher(text, +cls.slice(3)); return; }
  if (sel === "draw") { Motion.draw(+text); return; }
  if (cls === "land") { Motion.land(); return; }
  if (cls === "die") { const el = document.querySelector(sel); if (el) Motion.shatter(el); return; }
  if (cls === "dmg") Sound.play(text === "破壊" ? "destroy" : sel.startsWith("[data-player") ? "face" : "hit");
  else if (cls === "trig") Sound.play("flip");
  else if (cls === "heal") Sound.play(/^[+＋]\d+$/.test(text) ? "heal" : "buff");
  const el = document.querySelector(sel);
  if (!el) return;
  let r = el.getBoundingClientRect();
  // 攻撃したキャラが受けた反撃の数字は、飛び込んだ先ではなく元の場所に出す（12-07 オーナー：装甲で1に減ったのに、相手の上に「-2」が見えた）
  const R = Motion.ret; if (R && Date.now() < R.end && el.matches && el.matches(R.sel)) r = { left: r.left - R.dx, top: r.top - R.dy, width: r.width, height: r.height };
  const layer = $("#fx");
  if (cls === "heal" && /^[+＋]\d+$/.test(text)) Vfx.heal(r);
  if (cls === "dmg") {
    const f = document.createElement("div");
    f.className = "flash";
    Object.assign(f.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    if (el.classList.contains("avatar")) f.style.borderRadius = "50%";
    layer.appendChild(f);
    setTimeout(() => f.remove(), 500);
    Motion.impact(r, el.classList.contains("avatar"), el);   // 攻撃の重さで光が変わる（12-04）
  }
  const t = document.createElement("span");
  t.className = "float " + cls + (cls === "trig" || /^[+\-−]?\d/.test(text) ? "" : " word") + (/^[+\-−]?\d+$/.test(text) && (cls === "dmg" || cls === "heal") ? " num" : "");   // 数字は大きく、言葉（解除・奪った など）は小さな札に
  t.textContent = text;
  t.style.left = r.left + r.width / 2 + "px";
  t.style.top = r.top + r.height / 2 + "px";
  layer.appendChild(t);
  if (cls === "trig") {
    // 効果の札はカードの上の縁に出す。画面の端からはみ出さないように寄せる
    const w = t.offsetWidth, vw = document.documentElement.clientWidth;
    t.style.left = Math.min(Math.max(r.left + r.width / 2, w / 2 + 6), vw - w / 2 - 6) + "px";
    t.style.top = Math.max(r.top + 4, 14) + "px";
  }
  setTimeout(() => t.remove(), cls === "trig" ? 1350 : 1150);
}

/* ---------- 画面（開始・メニュー・ルール・カード一覧・ログ・結果） ---------- */
const RULES_HTML = () => `
  <div class="rules">
    <h3>勝利条件</h3><p>相手の体力（初期${CONFIG.PLAYER_HP}）を0にすれば勝ち。</p>
    <h3>デッキ</h3><p>それぞれが自分で組んだ${CONFIG.DECK_SIZE}枚のデッキで戦います。同じカードは${CONFIG.COPY_MAX}枚まで（カードによってはそれより少ない）。山札が尽きたら、引くたびに${CONFIG.FATIGUE}ダメージ。</p>
    <h3>対戦の始め方</h3>
    <ul>
      <li>じゃんけんをして、勝った人が先攻か後攻かを選ぶ</li>
      <li>お互い${CONFIG.START_HAND}枚引く${CONFIG.SECOND_BONUS ? `（後攻は${CONFIG.START_HAND + CONFIG.SECOND_BONUS}枚）` : ""}。1回だけ、手札を全部山札に戻して引き直せる（マリガン）</li>
      ${CONFIG.SECOND_COIN ? `<li>後攻の人は「境界の欠片」を持って始まる。好きなときに使うと、そのターンだけエナジーが1増える（1回きり）</li>` : ""}
    </ul>
    <h3>ターンの流れ</h3>
    <ul>
      <li>エナジーが1増えて全回復（上限${CONFIG.ENERGY_MAX}）</li>
      <li>カードを1枚引く（先攻の最初のターンは引かない）</li>
      <li>エナジーを払ってカードを出す</li>
      <li>キャラで攻撃して、ターン終了</li>
    </ul>
    <h3>キャラクター</h3>
    <ul>
      <li>場に置けるのは${CONFIG.FIELD_MAX}体まで${pushOn() ? "。いっぱいのときは、自分のキャラ1体を墓地へ押し出して、手札のキャラを出せる（押し出したキャラは倒された扱いにならず、倒されたときの効果は発動しない）" : ""}</li>
      <li>出したターンは攻撃できない（速攻を除く）。効果で複製したキャラは、速攻や突進を持っていても、出たターンは攻撃できない</li>
      <li>攻撃すると、お互いの攻撃力ぶんのダメージを与え合う</li>
      <li>攻撃先は、相手のキャラか相手プレイヤー（本体）を選べる</li>
      <li>相手の場に守護を持つキャラがいる間は、守護を持つキャラしか攻撃できない（直撃を除く）</li>
    </ul>
    <h3>キーワード能力</h3>
    <ul>
      ${Object.values(KEYWORDS).map(k => `<li>${k.label}：${k.text}</li>`).join("")}
      <li>登場時：場に出たときに一度だけ発動する</li>
    </ul>
    <h3>操作</h3>
    <ul>
      <li>カードを出す：手札を自分の場までドラッグ。対象を選ぶ魔法は、対象のキャラまでドラッグ</li>
      <li>攻撃する：光っている自分のキャラを、攻撃先までドラッグ</li>
      <li>効果を見る：PCはカードにマウスを乗せる。スマホはカードを長押し</li>
      <li>タップで選んでから操作することもできます</li>
    </ul>
  </div>`;

/* 同じ画面を描き直すとき（カードを押して詳しく見る・枚数を変える など）は、スクロールの位置をそのままにする。
   別の画面に移るときだけ一番上へ */
let overlayKey = "";
function openOverlay(html, from, solid) {
  const o = $("#overlay");
  const t = /class="topbar"[\s\S]*?<b>([^<]*)<\/b>/.exec(html), key = `${from || ""}|${t ? t[1] : html.slice(0, 60)}`;
  const keep = !o.hidden && key === overlayKey ? o.scrollTop : 0;
  overlayKey = key;
  o.className = "overlay" + (solid ? " solid" : "");
  o.innerHTML = html;
  o.hidden = false;
  o.scrollTop = keep;
  if (from) overlayFrom = from;
  GNav.sync(html);
}
/* ---------- 下のメニュー（ホーム以外の画面でも出す）と、左下のデッキボタン（2026-11-20） ----------
   画面の panel に印を付けて出し分ける：nv-on＝下のメニューを出す、nv-t-◯◯＝光らせるタブ（play/decks/packs/shop/cards）、
   nv-fab＝左下にデッキボタン、nv-ret-◯◯＝デッキを選んだあとに戻る画面（data-act の名前）、nv-back-◯◯＝戻るボタンの行き先（無ければ上の帯の「戻る」と同じ） */
const GNav = {
  /* 左下のデッキボタンは、長押ししてから動かすと好きな場所へどかせる（場所は覚えておく） */
  posKey: "kyokai-fab-pos",
  place(fab) {
    let p = null; try { p = JSON.parse(localStorage.getItem(this.posKey) || "null"); } catch (e) {}
    if (p && typeof p.x === "number") {
      fab.style.left = `${Math.round(p.x * 100)}%`; fab.style.top = `${Math.round(p.y * 100)}%`; fab.style.bottom = "auto"; fab.classList.add("moved");
      requestAnimationFrame(() => {   // 画面の大きさが変わって、下のメニューや画面の外にはみ出したら戻す
        const r = fab.getBoundingClientRect(), nav = document.getElementById("gnav"), navH = nav && !nav.hidden ? nav.getBoundingClientRect().height : 0;
        const y = Math.max(40, Math.min(innerHeight - navH - r.height - 10, r.top)), x = Math.max(4, Math.min(innerWidth - r.width - 4, r.left));
        if (y !== r.top || x !== r.left) { fab.style.top = `${y}px`; fab.style.left = `${x}px`; }
      });
    }
    else { fab.style.left = ""; fab.style.top = ""; fab.style.bottom = ""; fab.classList.remove("moved"); }
    if (fab.dataset.bound) return; fab.dataset.bound = "1";
    let st = null, timer = null;
    fab.addEventListener("pointerdown", e => {
      st = { x: e.clientX, y: e.clientY, drag: false, id: e.pointerId };
      timer = setTimeout(() => { if (!st) return; st.drag = true; fab.classList.add("dragging"); try { fab.setPointerCapture(st.id); navigator.vibrate && navigator.vibrate(15); } catch (x) {} }, 230);
    });
    fab.addEventListener("pointermove", e => {
      if (!st) return;
      if (!st.drag) { if (Math.hypot(e.clientX - st.x, e.clientY - st.y) > 10) { clearTimeout(timer); st = null; } return; }
      e.preventDefault();
      const r = fab.getBoundingClientRect(), W = innerWidth, H = innerHeight;
      const nav = document.getElementById("gnav"), navH = nav && !nav.hidden ? nav.getBoundingClientRect().height : 0;   // 下のメニューにかからないところまで
      const x = Math.max(4, Math.min(W - r.width - 4, e.clientX - r.width / 2)), y = Math.max(40, Math.min(H - navH - r.height - 10, e.clientY - r.height / 2));
      fab.style.left = `${x}px`; fab.style.top = `${y}px`; fab.style.bottom = "auto"; fab.classList.add("moved");
    });
    const up = () => {
      clearTimeout(timer); if (!st) return;
      if (st.drag) {
        suppressClickUntil = Date.now() + 400; fab.classList.remove("dragging");
        const r = fab.getBoundingClientRect();
        try { localStorage.setItem(this.posKey, JSON.stringify({ x: r.left / innerWidth, y: r.top / innerHeight })); } catch (e) {}
        if (typeof placePrGo === "function") placePrGo();   // 練習の「はじめる」をデッキボタンに合わせて置き直す
      }
      st = null;
    };
    fab.addEventListener("pointerup", up); fab.addEventListener("pointercancel", up);
    fab.addEventListener("contextmenu", e => e.preventDefault());
  },
  sync(html) {
    const o = $("#overlay"), head = (/class="panel([^"]*)"/.exec(html) || ["", ""])[1], has = k => new RegExp(`(^|\\s)${k}(\\s|$)`).test(head);
    let nav = document.getElementById("gnav"), fab = document.getElementById("gfab");
    if (!nav) { nav = document.createElement("nav"); nav.id = "gnav"; nav.className = "homenav gnav-bar"; nav.setAttribute("aria-label", "メニュー"); o.after(nav); }
    if (!fab) { fab = document.createElement("button"); fab.id = "gfab"; fab.type = "button"; fab.className = "gfab"; fab.dataset.act = "fabDeck"; nav.after(fab); }
    const on = has("nv-on") && !DATA_INFO.draft;
    o.classList.toggle("gnav-on", on); nav.hidden = !on; if (!on) o.classList.remove("gnav-sub");
    if (on) {
      const tab = ((/(?:^|\s)nv-t-(\w+)/.exec(head)) || [])[1] || "";
      const back = ((/(?:^|\s)nv-back-(\w+)/.exec(head)) || [])[1] || ((/class="topbar"[^>]*>\s*<button[^>]*data-act="(\w+)"/.exec(html)) || [])[1] || "back";
      const goldOK = Account.status !== "none" && Account.status !== "free";
      const b = (act, ic, label, t) => `<button type="button" class="navbtn ${tab === t ? "on" : ""}" data-act="${act}" ${tab === t ? 'aria-current="page"' : ""}>${ic}<b>${label}</b></button>`;
      // 11-30 フィードバック：下のメニューはどの画面でも5つで固定（並びがずれないように）。戻るは上の帯の「戻る」に任せる。上に戻るボタンがない画面だけ、下に戻るを出す
      const topBack = /class="topbar"[^>]*>\s*<button/.test(html);
      // 上の帯の「戻る」は下のメニューの画面では隠しているので、ホームに戻るだけの画面（パック・ショップなどのタブの最初の画面）以外では見せる
      // 12-04 オーナー：CPU戦・練習・塔などから「一人で遊ぶ」へ戻るボタンがなく、ホームに戻るしかなかった
      const topAct = ((/class="topbar"[^>]*>\s*<button[^>]*data-act="(\w+)"/.exec(html)) || [])[1] || "";
      o.classList.toggle("gnav-sub", !!topAct && !["back", "goHome", "deckBack"].includes(topAct));
      nav.innerHTML = `${topBack ? "" : `<button type="button" class="navbtn gback" data-act="${back}" aria-label="戻る"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><b>戻る</b></button>`}
        ${b("goHome", HOME_IMG("home"), "ホーム", "home")}${b("decks", HOME_IMG("decks"), "デッキ", "decks")}${b("packs", HOME_IMG("packs"), "パック", "packs")}${goldOK ? b("shop", HOME_IMG("shop"), "ショップ", "shop") : `<button type="button" class="navbtn" disabled>${HOME_IMG("shop")}<b>ショップ</b></button>`}${b("cards", HOME_IMG("cards"), "カード", "cards")}`;
    }
    const f = on && has("nv-fab");
    fab.hidden = !f; o.classList.toggle("gfab-on", f);
    if (f) this.place(fab);
    if (f) {
      fab.dataset.ret = ((/(?:^|\s)nv-ret-(\w+)/.exec(head)) || [])[1] || "";
      this.refreshFab();
    }
  },
  refreshFab() {
    const fab = document.getElementById("gfab"); if (!fab) return;
    const d = Decks.selected(), k = d ? Decks.keyCard(d) : null;
    fab.innerHTML = `<span class="gfab-art" ${k && k.art ? `style="background-image:url('${esc(k.art)}')"` : ""}></span><span class="gfab-txt"><small>デッキ</small><b>${esc(d ? d.name : "未選択")}</b></span>`;
    fab.setAttribute("aria-label", `使うデッキ：${d ? d.name : "未選択"}（変更する）`);
  }
};
function goBack() {
  if (overlayFrom === "menu") showMenu();
  else if (overlayFrom === "result" && S && S.over) showResult(myResult());
  else if (overlayFrom === "game") $("#overlay").hidden = true;
  else if (overlayFrom === "lobby" && typeof Online !== "undefined") Online.showLobby();
  else if (overlayFrom === "options") showOptions();
  else showStart();
}

/* ホーム画面のアイコン（線画のSVG） */
/* Gemini で描いた紋章のアイコン（ui/ic/。緑の背景は抜いてある） */
const HOME_IMG = n => `<img class="nav-ic" src="ui/ic/${n}.webp" alt="" aria-hidden="true" draggable="false">`;
const HOME_ICON = {
  home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 11 12 4l8.5 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/></svg>',
  cpu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/><path d="M9.5 6.5 13 3h3v3l-3.5 3.5M5 14l4 4M7 17l-3 3M3 19l2 2"/></svg>',
  online: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="8" r="3.2"/><circle cx="16.5" cy="9" r="2.6"/><path d="M2.5 19.5c.6-3.4 2.8-5.3 5.5-5.3s4.9 1.9 5.5 5.3M13.6 14.6c.9-.6 1.9-.9 2.9-.9 2.3 0 4.2 1.6 4.8 4.6"/></svg>',
  decks: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="5" width="11" height="15" rx="1.6"/><path d="M4.5 16.5V4.8c0-.9.7-1.6 1.6-1.6h8.6"/><path d="M10.5 12.5l2 -2.5 2 2.5-2 2.5z"/></svg>',
  packs: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7.5h14l-1.2 13H6.2z"/><path d="M5 7.5 7 3h10l2 4.5M9.5 12.5h5"/></svg>',
  cards: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.2"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.2"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.2"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.2"/></svg>',
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.4M12 18.8v2.4M21.2 12h-2.4M5.2 12H2.8M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7M18.5 18.5l-1.7-1.7M7.2 7.2 5.5 5.5"/><circle cx="12" cy="12" r="6.6"/></svg>',
  shop: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8 18.5 9 12 21.2 5.5 9z"/><path d="M5.5 9h13M12 2.8 9.2 9 12 21.2 14.8 9z"/></svg>',
  mail: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5h16v10H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/></svg>',
  envelope: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.2" y="5.5" width="17.6" height="13" rx="1.6"/><path d="m3.8 6.5 8.2 6.3 8.2-6.3"/></svg>',
  bell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.6 1.8H4.4z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg>'
};

/* ホーム：上の段（所持・アイコン・設定）→ 背景の絵を見せる空き → 対戦の2つのボタン → 下のメニュー（片手で届くように下へ寄せる） */
/* ホームの左上（魔石の下）：今使っているデッキ。押すとデッキを選ぶ小さな窓（12-04 オーナー。ほかの物を置くまで） */
function homeDeckHTML() {
  const d = Decks.selected(), k = d ? Decks.keyCard(d) : null;
  return `<button type="button" class="hdeck" data-act="homeDeck" aria-label="使うデッキ：${esc(d ? d.name : "未選択")}（変更する）">
    <span class="hdeck-art" ${k && k.art ? `style="background-image:url('${esc(k.art)}')"` : ""}></span><span class="hdeck-txt"><small>使用デッキ</small>${d && d.name.length > 6 ? nameMarquee(d.name).replace("<b class=\"mq\"", "<b class=\"mq\" data-long") : `<b>${esc(d ? d.name : "未選択")}</b>`}</span></button>`;   // 長い名前は横に流す（12-04 オーナー）
}
function showStart() {
  if (!BattleSave.asked && BattleSave.has()) { BattleSave.asked = true; if (BattleSave.ask()) return; }   // 落ちた対戦の続き
  if (typeof Skins !== "undefined") try { Skins.apply(); } catch (e) { console.error(e); }
  if (typeof Maint !== "undefined" && Maint.pending && !Maint.pass()) { Maint.screen(); return; }   // メンテナンスが始まった
  if (typeof FirstRun !== "undefined" && FirstRun.go()) return;   // はじめての人：名前 → チュートリアル → 召喚士の証（js/first.js）
  if (typeof Inbox !== "undefined" && Inbox.checkLogin()) return;   // 今日初めて開いたら、先にログインボーナス
  if (typeof Arena !== "undefined") Arena.claim();   // 終わったアリーナの報酬（あれば小窓）
  const deck = Decks.selected();
  const goldOK = Account.status !== "none" && Account.status !== "free";
  const icon = goldOK ? Account.icon() : null;
  const tickets = goldOK ? Account.tickets : 0;
  const dupes = goldOK && typeof Shop !== "undefined" ? Shop.surplus().reduce((a, x) => a + x.n, 0) : 0;
  const badge = (n, label) => n ? `<span class="navbadge" aria-label="${label}">${n > 99 ? "99+" : n}</span>` : "";
  openOverlay(`<div class="homebg" aria-hidden="true"></div>
  <div class="panel home">
    <div class="homebar">
      <div class="hb-left">${goldOK ? `${goldTag(Account.gold)}${stoneTag(Account.stones)}` : ""}${homeDeckHTML()}${adminOn() ? `<button type="button" class="admin-badge" data-ops="open" title="運営用アカウント：押すと、G・魔石などを好きに変えられる">運営</button>` : ""}</div>
      <div class="hb-me">
        ${goldOK ? `<button type="button" class="homeicon" data-act="profile" data-from="start" aria-label="プロフィール（名前・称号・アイコン・スタンプ）">
          ${typeof Skins !== "undefined" && Skins.frameArt() ? `<img class="frame-skin" src="${esc(Skins.frameArt())}" alt="" aria-hidden="true">` : `<span class="halo" aria-hidden="true"></span>`}<span class="hface">${icon ? iconImgHTML(icon) : DEFAULT_AVATAR_HTML}</span></button>` : ""}
        ${goldOK ? (() => { const t = typeof Titles !== "undefined" ? Titles.curName() : ""; return `<button type="button" class="titleplate ${t ? "" : "none"}" data-act="profile" data-from="start" aria-label="称号：${esc(t || "なし")}（プロフィールへ）"><span>${esc(t || "称号を付ける")}</span></button>`; })() : ""}
      </div>
      <div class="hb-right">
        ${goldOK ? `<button type="button" class="iconbtn art" data-act="inboxMail" aria-label="メール"><img src="ui/btn-mail.webp" alt="" draggable="false">${Inbox.mailBadge()}</button>` : ""}
        <button type="button" class="iconbtn art" data-act="inboxNews" aria-label="お知らせ"><img src="ui/btn-bell.webp" alt="" draggable="false">${Inbox.newsBadge()}</button>
        <button type="button" class="iconbtn art" data-act="options" aria-label="オプション"><img src="ui/btn-gear.webp" alt="" draggable="false"></button>
      </div>
      ${goldOK ? questBoardSafe() : ""}
    </div>
    <div class="homemain">
      ${typeof Arena !== "undefined" && Arena.live() && !DATA_INFO.draft ? Arena.doorHTML() : Showcase.html()}
      ${goldOK && typeof Guide !== "undefined" ? Guide.html() : ""}
      ${Account.status === "none" ? `<p class="onl-msg">サーバーに接続できないため、スターターデッキだけで遊べます（カードやGは保存されません）。</p>` : ""}
      ${DATA_INFO.draft ? `<p class="datainfo">編集中のカードデータで試遊しています（対人戦は使えません）</p>` : ""}
    </div>
    <div class="battles">
      <button type="button" class="battlebtn cpu" data-act="solo">
        <span class="bart" aria-hidden="true"></span><span class="bicon img">${HOME_IMG("solo")}</span><b>一人で遊ぶ</b><small>CPU戦・選定戦・練習</small>
      </button>
      ${DATA_INFO.draft ? "" : `<button type="button" class="battlebtn online" data-act="online">
        <span class="bart" aria-hidden="true"></span><span class="bicon img">${HOME_IMG("online")}</span><b>オンラインで遊ぶ</b><small>アリーナ・友達と対戦</small>
      </button>`}
    </div>
    <nav class="homenav gnav-bar home5" aria-label="メニュー">
      <button type="button" class="navbtn on" data-act="goHome" aria-current="page">${HOME_IMG("home")}<b>ホーム</b></button>
      <button type="button" class="navbtn" data-act="decks">${HOME_IMG("decks")}<b>デッキ</b></button>
      <button type="button" class="navbtn" data-act="packs">${HOME_IMG("packs")}<b>パック</b>${badge(tickets, `パック券${tickets}枚`)}</button>
      ${goldOK ? `<button type="button" class="navbtn" data-act="shop">${HOME_IMG("shop")}<b>ショップ</b>${badge(dupes, `分解できるカード${dupes}枚`)}</button>` : `<button type="button" class="navbtn" disabled>${HOME_IMG("shop")}<b>ショップ</b></button>`}
      <button type="button" class="navbtn" data-act="cards">${HOME_IMG("cards")}<b>カード</b></button>
    </nav>
  </div>`, "start", true);
  Showcase.start();
  // はじめての人をチュートリアルに誘う（一度だけ。ログインボーナスなどが閉じてから）
  if (goldOK && typeof Tut !== "undefined" && !Tut.invited && Account.data && !Account.data.tut) setTimeout(() => { if (!S && document.querySelector("#overlay .homebar") && !document.querySelector(".dmodal")) Tut.invite(); }, 700);
}

/* 歯車ボタン：ルール・アカウント・音などの事務的なもの */
/* プレイヤー名：アカウントに保存（なければこの端末に覚えた友達対戦の名前）。決めていなければ「見習いプレイヤー」 */
const DEFAULT_NAME = "見習いプレイヤー";
function playerName(fallback = DEFAULT_NAME) {
  const a = Account.data && Account.data.name;
  let l = ""; try { l = localStorage.getItem("kyokai-name") || ""; } catch {}
  return (a || l) ? (a || l).slice(0, 10) : fallback;
}
function setPlayerName(n) {
  n = String(n || "").replace(/\s+/g, " ").trim().slice(0, 10);
  try { if (n) localStorage.setItem("kyokai-name", n); } catch {}
  if (Account.data && n) { Account.data.name = n; Account.saveNow(); }
  return n;
}
function showName(msg) {
  openOverlay(`<div class="panel">
    <div class="topbar"><button type="button" class="btn sm" data-act="${typeof Profile !== "undefined" && Profile.nameFrom ? "profile" : "options"}">← 戻る</button><b>プレイヤー名</b></div>
    <p class="lead small">対戦で相手に見える名前です（10文字まで）。</p>
    <div class="obox"><div class="ofield"><label for="pl-name">名前</label>
      <input class="otxt" id="pl-name" maxlength="10" placeholder="例：見習いプレイヤー" value="${esc(playerName(""))}" autocomplete="nickname"></div>
      <button type="button" class="btn primary" data-act="nameSave">決定</button>
      ${msg ? `<p class="callout">${esc(msg)}</p>` : ""}</div>
  </div>`, "options", true);
}
function showOptions() {
  const info = DATA_INFO.updated ? `カードデータ：v${DATA_INFO.version}（${esc(DATA_INFO.updated)} 更新）` : "";
  openOverlay(`<div class="panel">
    <div class="topbar"><button type="button" class="btn sm" data-act="optBack">← 戻る</button><b>オプション</b></div>
    <div class="optlist">
      <button type="button" class="optrow" data-act="profile" data-from="options"><b>プロフィール</b><small>名前・称号・アイコン・スタンプ</small></button>
      <button type="button" class="optrow" data-act="rules"><b>ルール</b><small>遊び方・キーワード能力</small></button>
      ${DATA_INFO.draft ? "" : `<button type="button" class="optrow" data-act="serial"><b>シリアルコード</b><small>配られたコードでGやカードを受け取る</small></button>`}
      <button type="button" class="optrow" data-act="account"><b>アカウント</b><small>引き継ぎコードの確認・別の端末から引き継ぐ</small></button>
      ${DATA_INFO.draft ? "" : `<button type="button" class="optrow" data-act="fbOpen"><b>ご意見・感想</b><small>不具合の報告や、ほしい機能を送る</small></button>`}
      <button type="button" class="optrow" data-act="soundPanel"><b>音の設定</b><small>現在：${Sound.on ? "オン" : "オフ"}</small></button>
      ${Account.data && Account.status !== "free" ? `<button type="button" class="optrow" data-act="scMode"><b>ホームの飾り棚</b><small>現在：${Account.data.scMode === "fav" ? `お気に入り1（${esc(Account.favName(1))}）のカードだけを回す` : "持っているカードをすべて回す"}（押すと切り替え）</small></button>` : ""}
      <button type="button" class="optrow" data-act="ecoToggle" aria-pressed="${Eco.on}"><b>省エネモード</b><small>現在：${Eco.on ? "オン（ずっと動き続ける光や回転を止めて、本体の発熱と電池の減りをおさえる）" : "オフ"}</small></button>
      ${adminOn() ? `<button type="button" class="optrow" data-act="trialStart"><b>体験モード（運営のみ）</b><small>まっさらな新規アカウントとして最初から遊ぶ。保存されず、「終わる」で元に戻る</small></button>` : ""}
      <button type="button" class="optrow" data-act="toTitleApp"><b>タイトル画面に戻る</b><small>起動したときの画面に戻る</small></button>
      <button type="button" class="optrow" data-act="appReload"><b>最新の状態に読み込み直す</b><small>アップデートが来たときに。アプリを閉じなくても、最新の状態でタイトル画面から始まります</small></button>
      <button type="button" class="optrow" data-act="fxToggle" aria-pressed="${Fx.on}"><b>カードの光の動き</b><small>現在：${Fx.on ? "オン" : "オフ（UR・レジェンドの光を止めて軽くする）"}</small></button>
    </div>
    <p class="datainfo">${info}</p>
  </div>`, "options", true);
}

function showMenu() {
  const online = MODE === "online";
  openOverlay(`<div class="panel">
    <h2 class="title sm">メニュー</h2>
    ${online ? `<div class="roombox"><span>部屋の合言葉</span><b class="roomcode-inline">${esc(Online.code || "")}</b></div>` : ""}
    <button type="button" class="btn primary" data-act="closeOverlay">対戦に戻る</button>
    <div class="menu list">
      <button type="button" class="mi" data-act="log"><span>プレイログ<small>これまでの行動を見る</small></span></button>
      <button type="button" class="mi" data-act="rules"><span>ルール<small>遊び方・キーワード能力</small></span></button>
      ${online && S && !S.over
        ? `<button type="button" class="mi danger" data-act="surrender"><span>降参してタイトルに戻る<small>この対戦は負けになります</small></span></button>`
        : `<button type="button" class="mi" data-act="toTitle"><span>タイトルに戻る<small>この対戦は終了します</small></span></button>`}
    </div>
  </div>`, "game");
  overlayFrom = "menu";
}

function showRules() {
  openOverlay(`<div class="panel"><div class="topbar"><button type="button" class="btn sm" data-act="back">← 戻る</button><b>ルール</b></div>${RULES_HTML()}
    <button type="button" class="btn primary" data-act="back">戻る</button></div>`, null, !S);
}

/* 図鑑：カードを絵で並べる（検索・絞り込み）。押すと効果。「効果も表示」で前の1行ずつの一覧にもできる */
const CL = { q: "", f: null, more: false, own: "", text: false, detail: null, ids: [] };   // f：CardFilter の条件（複数選択）
/* 詳細の窓の左右の矢印：開いたときの一覧（ids）の並びで、前後のカードへ移る。端まで行ったら反対の端へ回る */
function detailNavHTML(ids, cur, act) {
  const i = ids.indexOf(cur);
  if (i < 0 || ids.length < 2) return "";
  return `<button type="button" class="dm-nav prev" data-act="${act}" data-v="-1" aria-label="前のカード"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4 7 12l8 8"/></svg></button>
    <button type="button" class="dm-nav next" data-act="${act}" data-v="1" aria-label="次のカード"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4l8 8-8 8"/></svg></button>
    <span class="dm-pos">${i + 1} / ${ids.length}</span>`;
}
function stepId(ids, cur, d) { const i = ids.indexOf(cur); return i < 0 ? cur : ids[(i + d + ids.length) % ids.length]; }
function showCardList() {
  const usable = CARDS.filter(c => c.limit > 0 && cardShown(c));
  const collect = ["ready", "offline"].includes(Account.status);
  const hide = c => collect && Account.owned(c.id) <= 0;
  const ownedN = usable.filter(c => Account.owned(c.id) > 0).length;
  const q = CL.q.trim();
  if (!CL.f) CL.f = CardFilter.empty();
  const list = usable.filter(c => CardFilter.match(c, CL.f)
      && (!CL.own || (CL.own === "y" ? Account.owned(c.id) > 0 : Account.owned(c.id) <= 0))
      && (textHas(c.name, q) || textHas(cardText(c), q)))
    .sort((a, b) => a.cost - b.cost || (a.type > b.type ? 1 : -1) || a.name.localeCompare(b.name, "ja"));
  const chip = (k, v, label) => `<button type="button" data-act="clFilter" data-k="${k}" data-v="${v}" aria-pressed="${CL[k] === v}">${label}</button>`;
  const ownTxt = c => Account.status === "free" ? "" : `所持${Account.owned(c.id)}`;
  const grid = `<div class="dgrid cl-grid">${list.map(c => `<button type="button" class="dtile ${hide(c) ? "unowned" : ""}" data-act="clDetail" data-id="${esc(c.id)}" aria-label="${esc(c.name)}">
      ${cardHTML(c, { static: true, hidden: hide(c) })}<span class="dmeta"><span class="obadge">${ownTxt(c)}</span></span></button>`).join("")}</div>`;
  const rows = `<div class="clist">${list.map(c => `
      <div class="citem ${hide(c) ? "unowned" : ""}">
        ${cardHTML(c, { static: true, hidden: hide(c) })}
        <div class="cbody">
          <div class="chead"><span class="cname">${esc(c.name)}</span><span class="ccount">${ownTxt(c)}</span></div>
          <div class="cmeta">${WORLDS[c.world]} ・ ${RARITY[c.rarity]} ・ コスト${c.cost}${c.type === "char" ? ` ・ 攻撃${c.atk} ／ 体力${c.hp}` : ""}</div>
          <div class="ctext">${cardTextHTML(c)}</div>
        </div>
      </div>`).join("")}</div>`;
  const d = CL.detail && DEF[CL.detail];
  // カードの詳しい表示（12-05 作り直し）：入手方法は押すと開く・「1デッキに3枚まで」は3枚以外のときだけ・右上に×・買う前の魔光加工やイラストは大きな絵でお試し表示
  const pv = d && typeof Skins !== "undefined" && !S ? Skins.prevLook(d.id) : null;
  const srcs = d ? cardSources(d) : [];
  const lim = d ? cardLimit(d, CONFIG) : 0;
  const ownLine = d ? [Account.status === "free" ? "" : `所持 <b>${Account.owned(d.id)}</b>枚`, lim !== CONFIG.COPY_MAX ? `1デッキに${lim}枚まで` : ""].filter(Boolean).join(" ・ ") : "";
  const o = $("#overlay"), y = o.hidden ? 0 : o.scrollTop, keep = !o.hidden && o.querySelector(".cl-tools");
  openOverlay(`<div class="panel ${S ? "" : "nv-on nv-t-cards"} wide">
    <div class="topbar"><button type="button" class="btn sm" data-act="back">← 戻る</button><b>カード一覧</b>${helpBtn("カード一覧", `カードを押すと、効果や手に入れ方を見られます。<br>デッキは${CONFIG.DECK_SIZE}枚、同じカードは${CONFIG.COPY_MAX}枚まで入れられます。`)}</div>
    <div class="cl-total">${collect ? `<small>集めたカード</small><b>${ownedN}</b><i>/ ${usable.length}</i><span class="cl-bar"><s style="width:${usable.length ? Math.round(ownedN / usable.length * 100) : 0}%"></s></span>` : `<small>全</small><b>${usable.length}</b><i>種</i>`}</div>
    <div class="cl-tools">
      <input class="otxt" id="cl-q" type="search" placeholder="名前や効果で探す（例：守護、ドロー）" value="${esc(CL.q)}" autocomplete="off">
      ${collect ? `<div class="seg wide">${chip("own", "", "すべて")}${chip("own", "y", "所持")}${chip("own", "n", "未所持")}</div>` : ""}
      <button type="button" class="cl-more ${CardFilter.count(CL.f) ? "on" : ""}" data-act="clMore" aria-expanded="${CL.more}">絞り込み（種類・世界・コスト・レア・弾）${CardFilter.count(CL.f) ? `<b>${esc(CardFilter.words(CL.f).join("・"))}</b>` : ""}<i aria-hidden="true">${CL.more ? "▲" : "▼"}</i></button>
      ${CL.more ? `<div class="cl-filters">${CardFilter.rowsHTML(CL.f, "clFilterM", usable)}${CardFilter.count(CL.f) ? `<button type="button" class="btn sm" data-act="clFilterReset">絞り込みを解除</button>` : ""}</div>` : ""}
      <label class="cl-text"><input type="checkbox" data-act="clText" ${CL.text ? "checked" : ""}> 効果も一覧で表示</label>
    </div>
    <p class="cl-count">${list.length}種</p>
    ${list.length ? (CL.text ? rows : grid) : `<p class="callout">条件に合うカードがありません。</p>`}
    ${d ? `<div class="dmodal" data-act="clClose"><div class="dmodal-in cl-dm" role="dialog" aria-label="${esc(d.name)}" data-act="noop">
      <button type="button" class="dm-x" data-act="clClose" aria-label="閉じる"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      ${detailNavHTML(CL.ids, d.id, "clStep")}
      <div class="dmodal-card">${cardHTML(d, { static: true, hidden: hide(d), ...(pv ? { look: pv } : {}) })}${pv ? `<span class="dm-try">お試し表示</span>` : ""}</div>
      <div class="dmodal-body"><b class="dm-name">${esc(d.name)}${favBtnHTML(d)}</b>
        <span class="pmeta">${RARITY[d.rarity]} ・ ${WORLDS[d.world]} ・ ${TYPES[d.type]} ・ コスト${d.cost}${d.type === "char" ? ` ・ ${d.atk}/${d.hp}` : ""}</span>
        <p class="dm-text">${cardTextHTML(d)}</p>
        ${ownLine ? `<span class="dm-own">${ownLine}</span>` : ""}
        ${typeof Shop !== "undefined" && !S ? Shop.tradeHTML(d) : ""}
        ${typeof Skins !== "undefined" && !S ? Skins.detailHTML(d) : ""}
        ${srcs.length ? `<div class="srcs ${CL.src ? "open" : ""}"><button type="button" class="srcs-h" data-act="clSrc" aria-expanded="${!!CL.src}"><b>入手方法</b><i aria-hidden="true"></i></button>
          ${CL.src ? `<ul>${srcs.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</div>` : ""}
        <button type="button" class="btn dm-close" data-act="clClose">閉じる</button></div></div></div>` : ""}
  </div>`, null, !S);
  if (keep) o.scrollTop = y;
}

/* カードの入手方法（カード一覧の詳しい表示に出す。2026-11-14） */
function cardSources(d) {
  const out = [];
  if (d.token || !(d.limit > 0)) {
    const makers = CARDS.filter(c => c.id !== d.id && !c.token && cardShown(c) && JSON.stringify(c.effects || []).includes(`"${d.id}"`)).map(c => `「${c.name}」`);
    out.push(`トークン：${makers.length ? makers.slice(0, 4).join("") + (makers.length > 4 ? "など" : "") + "の効果で場に出る" : "効果で場に出る"}（デッキには入れられない）`);
    return out;
  }
  for (const [lv, B] of Object.entries(typeof BOSSES !== "undefined" ? BOSSES : {}))
    if ((B.legends || []).includes(d.id)) out.push(`ボス限定：${lv === "ex" ? "超級" : "上級"}の隠しボス「${B.name}」を倒すと、限定レジェンド${(B.legends || []).length}種のうち1枚が手に入る`);
  if (d.boss) { if (!out.length) out.push("ボス限定：隠しボスを倒すと手に入る"); return out; }
  if (d.shop) { out.push(`ショップ限定：ショップの「限定カード」で、魔石${typeof Shop !== "undefined" ? Shop.limitedPrice(d).toLocaleString() : ""}個で交換できる`); return out; }
  const packs = PACKS.filter(p => p.open && setOpen(p.set) && (p.cards.length ? p.cards.includes(d.id) : true));
  if (packs.length) out.push(`パック：${packs.map(p => `「${p.name}」`).join("")}から出る`);
  if (typeof Shop !== "undefined" && Shop.pool().some(c => c.id === d.id)) out.push(`交換所：魔石${Shop.costRate(d.rarity)}個で交換できる`);
  const st = PRESETS.find(p => p.id === CONFIG.STARTER_DECK);
  if (st && st.cards[d.id]) out.push("はじめから持っている（最初のデッキに入っている）");
  const gifts = PRESETS.filter(p => p.level === "gift" && p.cards[d.id]);
  if (gifts.length) out.push(`初心者歓迎クエストのギフトデッキ ${gifts.map(p => `「${p.name}」`).join("")}に入っている`);
  if (d.rarity === "legend" && (typeof PICKS !== "undefined") && PICKS.some(pk => pickPool(pk, CARDS).some(c => c.id === d.id))) out.push("選択券：メールで配られる選択券で選べることがある");
  return out;
}
function cardSourcesHTML(d) {
  const s = cardSources(d);
  return s.length ? `<div class="srcs"><b>入手方法</b><ul>${s.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : "";
}

/* 墓地：倒されたキャラ（grave）と使った魔法（used）。中央の段に、いちばん上の1枚と枚数を出す */
/* 墓地に見せるカード（起きた順）。古い対戦の記録で gy がなければ、倒されたキャラ＋使った魔法 */
const graveOf = pi => { const p = S.players[pi]; return p.gy ? p.gy : [...(p.grave || []), ...(p.used || [])]; };
function graveBtnHTML(pi) {
  const all = graveOf(pi), n = all.length;
  const top = n ? DEF[all[n - 1]] : null;
  return `<button type="button" class="grave ${pi === OP ? "op" : "me"}" data-act="grave" data-p="${pi}" aria-label="${pi === OP ? "相手" : "自分"}の墓地 ${n}枚">
    <span class="gv-top ${n ? "" : "empty"}" ${top && top.art ? `style="background-image:url('${esc(top.art)}')"` : ""}></span>
    <img class="gv-ic" src="ui/bt/ic-grave.webp" alt="" aria-hidden="true"><b class="gv-n">${n}</b></button>`;   // 12-05 オーナー：墓地は絵でわかるので文字は出さない（相手は赤・自分は金の縁で見分ける）
}
let GRAVE_TAB = null;
function showGrave(pi) {
  if (!S) return;
  if (pi != null) GRAVE_TAB = pi;
  const t = GRAVE_TAB == null ? OP : GRAVE_TAB, g = graveOf(t);
  const cell = id => DEF[id] ? `<button type="button" class="gv-card cdlink" data-tk="${esc(id)}" aria-label="${esc(DEF[id].name)}">${cardHTML(DEF[id], { static: true, pi: t })}</button>` : "";
  const sec = (label, ids, none) => `<h3 class="sec">${label}<small class="hint">${ids.length}枚</small></h3>${ids.length ? `<div class="gv-grid">${ids.slice().reverse().map(cell).join("")}</div>` : `<p class="hint">${none}</p>`}`;
  openOverlay(`<div class="panel wide gvp">
    <div class="topbar"><button type="button" class="btn sm" data-act="back">← 戻る</button><b>墓地</b></div>
    <div class="gv-tabs" role="tablist">${[OP, ME].map(x => `<button type="button" role="tab" data-act="grave" data-p="${x}" aria-selected="${x === t}">${x === OP ? "相手" : "自分"}（${graveOf(x).length}）</button>`).join("")}</div>
    ${sec("カード", g, "まだありません")}
  </div>`, "game");
}
/* ログの文の中のカード名を、押すと効果を見られる文字にする */
let LOG_NAMES = null;
function logLink(html) {
  if (!LOG_NAMES) {
    const m = new Map(); CARDS.forEach(c => { const n = esc(c.name); if (n.length >= 2 && !m.has(n)) m.set(n, c.id); });
    const keys = [...m.keys()].sort((a, b) => b.length - a.length).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    LOG_NAMES = { m, re: keys.length ? new RegExp(keys.join("|"), "g") : null };
  }
  return LOG_NAMES.re ? html.replace(LOG_NAMES.re, n => `<button type="button" class="cdlink" data-tk="${esc(LOG_NAMES.m.get(n))}">${n}</button>`) : html;
}
function showLog() {
  if (!S) return;
  const rows = S.log.map(l => l.sep
    ? `<div class="sep">${l.msg}</div>`
    : `<div class="${l.who === OP ? "cpu" : ""}">${logLink(logText(l))}</div>`).join("");
  openOverlay(`<div class="panel wide">
    <div class="topbar"><button type="button" class="btn sm" data-act="back">← 戻る</button><b>プレイログ</b></div>
    <div class="loglist" id="loglist">${rows}</div>
    <button type="button" class="btn primary" data-act="back">戻る</button>
  </div>`);
  const ll = $("#loglist"); ll.scrollTop = ll.scrollHeight;
}

/* 勝ったときのG（1試合につき1回だけ）。CPU戦は強さごとの連勝ボーナスを足す */
const rewarded = {};
function giveReward(res) {
  if (!S) return { g: 0 };
  if (rewarded[S.gid]) return rewarded[S.gid];
  BattleSave.clear();   // 報酬を確定したら、途中保存は消す（再開で二重にもらえないように）
  const r = { g: 0, bonus: 0, wins: 0, prev: 0, cpu: false, sample: false };
  // サンプルデッキで戦った試合は、Gも連勝もなし（全カードを試すための機能なので）
  r.sample = MODE === "online" ? !!(typeof Online !== "undefined" && Online.mySample) : !!S.mySample;
  const B = MODE === "cpu" && S.battle ? S.battle : null;   // 一人で対戦の設定（startBattle）
  if (B && B.test) { r.test = true; return (rewarded[S.gid] = r); }   // 検証の対戦：何も配らない
  const counts = Account.status !== "free" && Account.status !== "none" && !r.sample;
  const streak = MODE === "cpu" && (!B || B.streak);
  if (streak && counts) {
    Object.assign(r, Account.streakEnd(CPU_LEVEL, res === "win"), { cpu: true });
  }
  // 友達との対戦：勝ちでも負けでもGが出る。ただし短すぎる試合は出ない・1日の回数に上限（2台で結託して増やせないように）
  const senBeta = MODE === "online" && typeof Online !== "undefined" && Online.room && Online.room.rule === "sen" && typeof Sentei !== "undefined" && Sentei.beta();
  if (senBeta) r.senBeta = true;
  if (MODE === "online" && counts && typeof Arena !== "undefined" && Online.room && Online.room.arena) r.arena = Arena.record(res);   // アリーナの点
  if (MODE === "online" && counts && !senBeta) {
    const minT = CONFIG.ONLINE_MIN_TURNS ?? 6, max = CONFIG.ONLINE_DAY_MAX ?? 10;
    const t = Decks.today(), od = Account.data.onlDay, used = od && od.d === t ? od.n : 0;
    r.online = { used, max };
    if ((S.turnNo || 0) < minT) r.online.short = minT;
    else if (used >= max) r.online.capped = true;
    else {
      r.g = res === "win" ? (CONFIG.REWARD_ONLINE || 0) : (CONFIG.REWARD_ONLINE_LOSE || 0);
      if (r.g > 0) { Account.data.onlDay = { d: t, n: used + 1 }; r.online.used = used + 1; }
    }
  }
  if (res === "win" && counts && MODE !== "online") {
    const base = MODE === "online" ? CONFIG.REWARD_ONLINE
      : B && B.reward != null ? B.reward
      : CONFIG[REWARD_KEY[CPU_LEVEL]] || 0;
    r.bonus = r.cpu ? Account.streakBonus(r.wins) : 0;
    r.g = Math.round(base * (100 + r.bonus) / 100);
  }
  // 隠しボス：上級に勝つたびに、次の上級戦でボスが出るかを決める（天井つき）。ボスに勝つと報酬
  if (counts && B) {
    const BZ = BOSSES[CPU_LEVEL];
    if (B.kind === "cpu" && BZ && (CPU_LEVEL !== "ex" || bossExOn()) && (CPU_LEVEL !== "kyoku" || kyokuLive()) && (BZ.legends || []).length && res === "win" && !Account.data[BZ.next] && PRESETS.some(p => p.id === BZ.deck)) {
      const pity = (Account.data[BZ.pity] || 0) + 1;
      if (pity >= (CONFIG[BZ.cfg + "PITY"] || 20) || Math.random() * 100 < (CONFIG[BZ.cfg + "RATE"] || 0)) { Account.data[BZ.next] = true; Account.data[BZ.pity] = 0; r.bossSign = CPU_LEVEL; }
      else Account.data[BZ.pity] = pity;
    }
    if (B.kind === "boss" && !B.ticket && !B.test && BOSSES[B.boss || "hard"]) Account.data[BOSSES[B.boss || "hard"].next] = false;   // 乱入は1回きり（念のため、終わったときにも消す）
    if (B.kind === "boss" && res === "win") r.boss = bossReward(B.boss || "hard");
    if (B.kind === "gate" && res === "win") r.gate = gateReward();
    if (B.kind === "tutorial") r.tut = Tut.reward(res);
    if (B.kind === "sen" && typeof Sentei !== "undefined") r.sen = Sentei.onGame(res);
    if (B.kind === "tower" && typeof Tower !== "undefined") r.tower = Tower.onGame(res);
    if (B.kind === "ghost" && typeof Ghost !== "undefined") r.ghost = Ghost.onGame(res);
  }
  if (counts && !(B && B.kind === "tutorial") && typeof Titles !== "undefined") Titles.onGame(res, r, B);   // 通算の記録（称号）
  if (r.g) Account.addGold(r.g);       // 連勝数も一緒に保存される
  else if (counts) Account.saveNow();   // 負け：連勝が0になったこと・ボスの天井などを保存
  rewarded[S.gid] = r;   // 勝ち負けの音は決着の演出（Finale）で鳴らす
  return r;
}

/* 結果画面の連勝の表示 */
function streakHTML(r, res) {
  if (!r.cpu) return "";
  if (res === "win") {
    const next = Account.streakBonus(r.wins + 1);
    const now = r.wins >= 2 ? `${r.wins}連勝！${r.bonus ? `ボーナス +${r.bonus}%` : ""}` : "連勝スタート";
    const tail = next > r.bonus ? `次も勝てば +${next}%` : next ? `ボーナスは最大の +${next}%` : "";
    // 炎の列はやめて、炎のメダルに連勝数（10・20・30連勝で光の色が変わる。2026-11-23）
    const tier = r.wins >= 30 ? "t3" : r.wins >= 20 ? "t2" : r.wins >= 10 ? "t1" : "";
    return `<div class="streak res-streak">${r.wins >= 2 ? `<div class="res-medal ${tier}" aria-hidden="true"><img src="ui/bt/medal.webp" alt="" draggable="false"><b>${r.wins}</b><small>連勝</small></div>` : ""}<div class="res-st-txt"><b>${now}</b>${tail ? `<small>${tail}</small>` : ""}</div></div>`;
  }
  return r.prev >= 2 ? `<p class="streak lost">${r.prev}連勝で途切れました</p>` : "";
}

/* クエストの掲示板。ここで失敗してもホームは必ず出す */
function questBoardSafe() { try { return typeof Quest !== "undefined" ? Quest.boardHTML() : ""; } catch (e) { console.error(e); return ""; } }

function showResult(res) {
  if (!res) return;
  const online = MODE === "online";
  const r = giveReward(res), g = r.g;
  try { if (typeof Quest !== "undefined") Quest.onGame(res, r.sample); } catch (e) { console.error(e); }
  const en = { win: "VICTORY", lose: "DEFEAT", draw: "DRAW" }[res], ja = { win: "勝利", lose: "敗北", draw: "引き分け" }[res];
  const B = S && S.battle;
  const notes = [
    B && B.kind === "world" && !r.sample ? "世界限定戦（連勝ボーナスはありません）" : "",
    S && S.practice ? "練習対戦なので、Gと連勝はつきません" : r.sample && res === "win" ? "サンプルデッキの対戦なので、Gはもらえません" : "",
    r.online && r.online.short ? `${r.online.short}ターン目まで続かなかった対戦なので、Gはもらえません` : "",
    r.online && r.online.capped ? `友達との対戦でGを受け取れるのは1日${r.online.max}回までです（今日の分は受け取り済み）` : "",
    r.online && r.g ? `友達との対戦の報酬：今日 ${r.online.used}/${r.online.max}回目` : "",
    r.senBeta ? "選定戦β版のため、報酬はありません" : "",
    r.tower ? (r.tower.clear ? (r.tower.top ? `境界の塔：${r.tower.floor}階を突破！今週の塔を登りきりました` : `境界の塔：${r.tower.floor}階を突破！`) : r.tower.old ? "境界の塔：週が変わったので、この対戦は数えません" : `境界の塔：${r.tower.floor}階はもう一度挑めます`) : "",
    r.tower || r.ghost ? "β版のため、報酬はありません" : "",
    r.arena ? (r.arena.short ? "アリーナ：すぐに決着したので、点になりませんでした" : r.arena.capped ? `アリーナ：同じ相手からの点は1回の開催で${ARENA_VS_MAX}戦までです` : `アリーナ：+${r.arena.add}点（ランキングはアリーナの画面で）`) : ""
  ].filter(Boolean);
  // 次にすること：大きいボタン1つ＋小さいボタン
  const again = online
    ? (Online.room && Online.room.rule === "sen" ? `<p class="res-deck">選定戦ルール：次の対戦も、カードを取り合ってデッキを作り直します</p>`
      : `<p class="res-deck">次のデッキ：<b>${esc((Online.myDeck && Online.myDeck.name) || (S.decks && S.decks[ME] && S.decks[ME].name) || "—")}</b>${Online.oppDeckChanged ? `<small>相手はデッキを変更しました</small>` : ""}</p>`)
      + `<div id="res-again">${Online.againHTML()}</div>`
    : B && B.kind === "tutorial" ? Tut.resultButtons(r.tut)
    : B && B.kind === "gate" ? (r.gate ? "" : `<button type="button" class="btn primary res-main" data-act="cpuAgain">もう一度挑む</button>`)
    : B && B.kind === "sen" ? `<button type="button" class="btn primary res-main" data-act="cpuAgain">${r.sen && r.sen.done ? "選定戦の結果へ" : "選定戦へ戻る"}</button>`
    : B && B.kind === "tower" ? `<button type="button" class="btn primary res-main" data-act="cpuAgain">${r.tower && r.tower.clear ? (r.tower.top ? "塔へ戻る" : "次の階へ") : "もう一度挑む"}</button>`
    : B && B.kind === "ghost" ? `<button type="button" class="btn primary res-main" data-act="cpuAgain">分身戦へ戻る</button>`
    : B && B.kind === "boss" && B.ticket ? `<button type="button" class="btn primary res-main" data-act="cpuAgain">情報屋へ（挑戦状 残り${(Account.data && Account.data.btk && Account.data.btk[B.boss]) || 0}枚）</button>`
    : `<button type="button" class="btn primary res-main" data-act="cpuAgain">${resLvKind() === "cpu" && RES_LV && CPU_LEVELS[RES_LV] ? `${CPU_LEVELS[RES_LV].label}でもう一度` : "同じ強さでもう一度"}</button>`;
  // CPU 戦は、結果からデッキを変えられる（変えたら結果に戻り「同じ強さでもう一度」でそのデッキを使う。12-04 オーナー）
  const cpuDeck = !online && (!B || B.kind === "cpu" || (B.kind === "boss" && !B.ticket && !B.test)) && !(S && S.practice);
  const sub = [
    cpuDeck ? `<button type="button" class="res-sub" data-act="cpuDeck">${RES_IC.deck}<span>デッキ変更</span></button>` : "",
    !online && !(B && B.kind === "gate" && r.gate) && !(B && ["tutorial", "sen", "tower", "ghost"].includes(B.kind)) ? (resLvKind() ? `<button type="button" class="res-sub" data-act="resLv">${RES_IC.again}<span>強さを選ぶ</span></button>` : `<button type="button" class="res-sub" data-act="cpuReselect">${RES_IC.again}<span>${B && ["world", "gate"].includes(B.kind) ? "選び直す" : "強さを選ぶ"}</span></button>`) : "",
    online && !Online.oppLeft && !Online.closed && !(Online.room && Online.room.rule === "sen") ? `<button type="button" class="res-sub" data-act="onlDeck">${RES_IC.deck}<span>デッキ変更</span></button>` : "",
    !online && B && B.kind === "tutorial" ? `<button type="button" class="res-sub" data-act="tutorial">${RES_IC.again}<span>チュートリアル一覧</span></button>` : "",
    // ログは盤面にまとめた（盤面の左上のメニューから見られる。12-04 オーナー）
    `<button type="button" class="res-sub" data-act="closeOverlay">${RES_IC.board}<span>盤面・ログ</span></button>`,
    `<button type="button" class="res-sub" data-act="toTitle">${RES_IC.home}<span>${online ? "部屋を出る" : "タイトル"}</span></button>`
  ].join("");
  openOverlay(`<div class="panel res-panel res-${res}">
    <div class="res-head"><div class="res-crest"><img src="ui/bt/victory.webp" alt="" draggable="false"><span class="res-en">${en}</span></div><b class="res-ja">${ja}</b></div>
    ${g ? `<div class="res-reward">${curIcon("gold", "res-coin")}<b class="res-g" data-to="${g}">+0</b><span class="res-gl">G</span><small>所持 ${Account.gold.toLocaleString()}G</small></div>` : ""}
    ${streakHTML(r, res)}
    ${B && B.kind === "tutorial" && typeof Tut !== "undefined" ? Tut.resultHTML(r.tut) : ""}
    ${r.test ? `<p class="callout">検証用の対戦なので、報酬・クエスト・連勝はありません。</p>` : ""}
    ${r.boss ? bossRewardHTML(r.boss) : ""}
    ${r.sen && typeof Sentei !== "undefined" ? Sentei.resultHTML(r.sen) : ""}
    ${r.gate ? `<div class="gate-open"><b>「${esc(r.gate.name)}」が開放されました！</b><small>ショップに並びました。このパックのカードもカード一覧に出ます</small></div>` : ""}
    ${r.bossSign ? `<p class="boss-sign">${BOSSES[r.bossSign].sign}</p>` : ""}
    ${notes.map(t => `<p class="streak lost">${t}</p>`).join("")}
    <div class="res-acts">${cpuDeck ? `<p class="res-deck" id="res-cpudeck">次のデッキ：<b>${esc((Decks.selected() || {}).name || "—")}</b></p>` : ""}${again}<div class="res-subs">${sub}</div></div>
  </div>`, "result");
  // G を 0 から数え上げる
  const el = document.querySelector(".res-g");
  if (el) {
    const to = +el.dataset.to, t0 = performance.now(), dur = Motion.reduced ? 1 : 900;
    const step = t => { const k = Math.min(1, (t - t0) / dur), v = Math.round(to * (1 - Math.pow(1 - k, 3)));
      if (!el.isConnected) return; el.textContent = "+" + v.toLocaleString(); if (k < 1) requestAnimationFrame(step); else el.classList.add("done"); };
    requestAnimationFrame(step);
    Sound.play("rare", 1);
    // コインが上から飛んできて、コインの絵に吸い込まれる
    if (!Motion.reduced) { const box = document.querySelector(".res-reward"), ic = box && box.querySelector(".res-coin");
      if (box && ic) { const b = box.getBoundingClientRect(), c = ic.getBoundingClientRect();
        for (let i = 0; i < 12; i++) { const k = document.createElement("img"); k.src = "ui/cur-gold.webp"; k.className = "res-fly";
          k.style.cssText = `left:${c.left - b.left}px;top:${c.top - b.top}px;--sx:${Math.round((Math.random() - .5) * 260)}px;--sy:${Math.round(-160 - Math.random() * 160)}px;animation-delay:${(i * 55)}ms`;
          box.appendChild(k); setTimeout(() => k.remove(), 1400 + i * 55); } } }
  }
}
const RES_IC = {
  deck: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="3" width="12" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5 7v12a2 2 0 0 0 2 2h9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
  again: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M18 3v4h-4M6 21v-4h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  log: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v14H6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M9 11h7M9 15h7M9 7h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
  board: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 12h18M9 5v14M15 5v14" stroke="currentColor" stroke-width="1.6"/></svg>`,
  home: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11 12 4l9 7M5 10v10h5v-6h4v6h5V10" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`
};

/* ---------- 対戦の途中保存（12-01 オーナー：演出が重くてアプリが落ちると、連勝が切れて対戦も終わってしまう）----------
   CPU 相手の対戦は、盤面を描くたびに（1.2秒に1回まで）この端末に保存する。落ちて開き直したら「続きから再開」を選べる。
   再開すれば連勝も続く。やめれば今までどおり負け扱い。決着したあと結果の画面を閉じる（報酬が確定する）までは残す */
const BattleSave = {
  KEY: "kyokai-battle-v1", last: 0, asked: false,
  ok() { return !!(S && !SIM && MODE === "cpu" && !rewarded[S.gid] && S.battle && !["tutorial", "sen"].includes(S.battle.kind) && !S.sen && (S.phase === "play" || S.over) && !(S.boss && (S.boss.trans || S.boss.halt))); },
  save(force) {
    if (!this.ok()) return;
    const now = Date.now(); if (!force && now - this.last < 1200) return; this.last = now;
    try { localStorage.setItem(this.KEY, JSON.stringify({ v: 1, at: now, S, lv: CPU_LEVEL, me: ME })); } catch (e) {}
  },
  get() { try { const x = JSON.parse(localStorage.getItem(this.KEY)); return x && x.v === 1 && x.S && x.S.players && Date.now() - x.at < 12 * 3600e3 ? x : null; } catch (e) { return null; } },
  has() { return !!this.get(); },
  clear() { this.last = 0; try { localStorage.removeItem(this.KEY); } catch (e) {} },
  ask() {
    const x = this.get(); if (!x) return false;
    const opp = x.S.players[1 - (x.me || 0)];
    openOverlay(`<div class="panel"><div class="topbar"><b>対戦の再開</b></div>
      <p class="lead">前回の対戦が、途中で終わっています。</p>
      <p class="callout">相手：<b>${esc(opp ? opp.name : "")}</b>（${x.S.over ? "決着ずみ・結果の確認前" : `ターン${x.S.turnNo}`}）<br>続きから再開すると、連勝もそのまま続きます。やめると、今までどおり負けの扱いになり、連勝が途切れます。</p>
      <div class="pre-btns"><button type="button" class="btn primary" data-act="bsResume">続きから再開する</button><button type="button" class="btn" data-act="bsDrop">やめる</button></div></div>`, "start", true);
    return true;
  },
  resume() {
    const x = this.get(); if (!x) return showStart();
    S = x.S; CPU_LEVEL = x.lv || "normal"; MODE = "cpu"; setPerspective(x.me || 0);
    ui = { sel: null, mode: null }; busy = false; resultShown = false;
    try { Motion.reset(); } catch (e) {} try { Finale.reset(); } catch (e) {}
    $("#overlay").hidden = true;
    try { preloadArts(S.players.flatMap(p => [...p.hand, ...p.field.map(u => u.id), ...p.deck])); } catch (e) {}
    S.log.push({ sep: true, msg: "（対戦を再開した）" });
    render();
    if (S.over) { finishGame(); return; }
    if (S.turn !== ME) cpuTurn();
  }
};
function toTitle() {
  if (MODE === "online") Online.leave();
  // CPU戦：決着していれば報酬と連勝を確定。途中でやめたら連勝は途切れる
  if (MODE === "cpu" && S && S.over) giveReward(myResult());
  else if (MODE === "cpu" && S && !S.mySample) Account.streakAbandon();
  BattleSave.clear();
  MODE = "cpu"; setPerspective(0);
  S = null; busy = false; ui = { sel: null, mode: null };
  Preview.revert();
  Motion.reset();
  Finale.reset();
  Mull.close();
  CARD_EAGER = false;
  if (typeof Cinema !== "undefined") Cinema.reset();
  clearTimeout(resultTimer);
  app.innerHTML = ""; app.classList.remove("battle", "pre");
  $("#sheet").hidden = true;
  hidePreview();
  showStart();
}

/* 強さ選択に出す「◯連勝中」 */
function streakTag(level) {
  const w = Account.streak(level);
  if (!w) return "";
  const next = Account.streakBonus(w + 1);
  return `<span class="lvl-streak">${w}連勝中${next ? `・次は+${next}%` : ""}</span>`;
}

const CPU_FACE = { easy: "squire", normal: "wargod", hard: "n-seraph", ex: "f2-tamamo", kyoku: "m3-leviathan" };
const CPU_STARS = { easy: 1, normal: 2, hard: 3, ex: 3, kyoku: 3 };
const cpuFace = lv => { const c = DEF[CPU_FACE[lv]]; return c && c.art ? c.art : ""; };
/* ---------- 結果の画面から、強さだけ変える小さな窓（12-04 オーナー：「強さを選ぶ」で画面が変わり、結果に戻れなかった）
   選ぶと窓が閉じ、大きいボタンが「上級でもう一度」になる。CPU戦は RES_LV（次の対戦が始まると消す）、練習は PRACTICE.level */
let RES_LV = null;
function resLvKind() {
  const B = S && S.battle;
  if (!S || MODE !== "cpu") return "";
  if (S.practice || (B && B.kind === "practice")) return "practice";
  return !B || B.kind === "cpu" || (B.kind === "boss" && !B.ticket && !B.test) ? "cpu" : "";
}
function resLvCur() { return resLvKind() === "practice" ? PRACTICE.level : RES_LV || (S && S.battle && S.battle.kind === "boss" ? S.battle.boss : CPU_LEVEL); }
function openLvWin() {
  const pr = resLvKind() === "practice", cur = resLvCur();
  const tile = ([k, v]) => `<button type="button" class="lvw-t ${k === cur ? "on" : ""}" data-act="resLvPick" data-v="${k}" aria-pressed="${k === cur}">
      <span class="lvw-art" ${cpuFace(k) ? `style="background-image:url('${esc(cpuFace(k))}')"` : ""}></span>
      <span class="lvw-b"><b>${esc(v.label)}</b><i class="lvl-stars" aria-label="難しさ${CPU_STARS[k]}">${"★".repeat(CPU_STARS[k])}<s>${"★".repeat(3 - CPU_STARS[k])}</s></i></span>
      ${pr ? "" : `<span class="lvw-g">勝利で <b>${CONFIG[REWARD_KEY[k]]}</b>G${streakTag(k)}</span>`}
      ${k === cur ? `<span class="lvw-on">選択中</span>` : ""}
    </button>`;
  DkWin.open("lvpick", `<div class="dkw-in lvw" role="dialog" aria-label="次の対戦の強さ">
    <div class="dkw-head"><b>次の対戦の強さ</b><button type="button" class="dkw-x" data-dkw="close" data-for="lvpick" aria-label="閉じる">×</button></div>
    <div class="dkw-body"><div class="lvw-list">${cpuLevels(!pr).map(tile).join("")}</div>${pr ? `<p class="hint">練習対戦なので、報酬・連勝はありません。</p>` : ""}</div>
  </div>`);
  Sound.play("click");
}
function pickResLv(k) {
  if (!CPU_LEVELS[k]) return;
  const pr = resLvKind() === "practice";
  const same = S && S.battle && S.battle.kind === "boss" ? S.battle.boss : CPU_LEVEL;
  if (pr) PRACTICE.level = k; else RES_LV = k === same ? null : k;
  const b = document.querySelector(".res-panel [data-act=cpuAgain]");
  if (b) b.textContent = pr || RES_LV ? `${CPU_LEVELS[k].label}でもう一度` : "同じ強さでもう一度";
  document.querySelectorAll("#lvpick .lvw-t").forEach(x => { const on = x.dataset.v === k; x.classList.toggle("on", on); x.setAttribute("aria-pressed", on); });
  Sound.play("deckPick"); if (navigator.vibrate) navigator.vibrate(10);
  setTimeout(() => DkWin.close("lvpick"), 230);
}
function showCpuSelect() {
  if (!Decks.readyDeck(msg => Decks.showList(msg))) return;
  const deck = Decks.selected(), key = Decks.keyCard(deck);
  // 強さごとの見本の絵：その強さの CPU デッキの代表カード
  // 強さごとの見本の絵（オーナー指定：初級＝見習い剣士・中級＝戦神の化身・上級＝審判の熾天使）
  const face = cpuFace, stars = CPU_STARS;
  openOverlay(`<div class="panel nv-on nv-fab nv-t-play nv-ret-cpu">
    ${Decks.topbar("CPU戦", "solo", helpBtn("CPU戦", `勝つとGがもらえます。負けたときは0Gです。${CONFIG.STREAK_STEP && CONFIG.STREAK_MAX ? `<br>同じ強さで連勝すると、2連勝目から報酬が${CONFIG.STREAK_STEP}%ずつ増えます（最大${CONFIG.STREAK_MAX}%）。負けるか、途中でやめると0に戻ります。` : ""}<br>上級・超級に勝つと、まれに隠しボスが現れます。${Account.status === "free" || Account.status === "none" ? "<br>今の状態では、Gは保存されません。" : ""}`))}
    ${deck.free && Decks.sampleOK() && CONFIG.SAMPLE_CPU ? `<p class="callout warn"><b>サンプルデッキです</b>勝ってもGはもらえず、連勝や隠しボスにも数えません（CPU戦でも使えます）。</p>` : ""}
    ${deck.free && Decks.sampleOK() && !CONFIG.SAMPLE_CPU ? `<p class="callout warn"><b>サンプルデッキは CPU戦で使えません</b>サンプルデッキが使えるのは、練習対戦と友達との対戦だけです。「変更」から、自分のカードで組んだデッキを選んでください。</p>` : ""}
    <div class="lvls ${deck.free && Decks.sampleOK() && !CONFIG.SAMPLE_CPU ? "lvls-off" : ""}">${cpuLevels(true).map(([k, v]) => `
      <button type="button" class="lvl lvl-${k}" data-act="cpuLevel" data-v="${k}" ${deck.free && Decks.sampleOK() && !CONFIG.SAMPLE_CPU ? "disabled" : ""}>
        <span class="lvl-art" ${face(k) ? `style="background-image:url('${esc(face(k))}')"` : ""}></span>
        <span class="lvl-body">
          <span class="lvl-head"><b>${v.label}</b><i class="lvl-stars" aria-label="難しさ${stars[k]}">${"★".repeat(stars[k])}<s>${"★".repeat(3 - stars[k])}</s></i></span>
          <span class="lvl-desc">${v.desc}</span>
          ${k === "hard" ? `<span class="lvl-boss">まれに<b>隠しボス</b>が現れる</span>` : k === "ex" ? (bossExOn() ? `<span class="lvl-boss">まれに<b>冥府の剣鬼</b>が現れる</span>` : "") : k === "kyoku" ? `<span class="lvl-boss"><b>新しいボス</b>も登場予定</span>` : ""}
          <span class="lvl-foot"><em class="lvl-g">勝利で <b>${CONFIG[REWARD_KEY[k]]}</b>G</em>${streakTag(k)}</span>
        </span>
        <span class="lvl-go" aria-hidden="true">›</span>
      </button>`).join("")}
      ${kyokuOpen() && !kyokuReady() ? `<div class="lvl lvl-kyoku soon" aria-disabled="true">
        <span class="lvl-art" ${DEF["m3-leviathan"] && DEF["m3-leviathan"].art ? `style="background-image:url('${esc(DEF["m3-leviathan"].art)}')"` : ""}></span>
        <span class="lvl-body">
          <span class="lvl-head"><b>極級</b><i class="lvl-soon">準備中</i></span>
          <span class="lvl-desc">第3弾のカードを使いこなす、さらなる強敵</span>
          <span class="lvl-boss"><b>新しいボス</b>も登場予定</span>
        </span>
      </div>` : ""}</div>
  </div>`, "start", true);
}

/* 練習対戦：CPU に使わせるデッキ（自分のデッキ・サンプルデッキ・CPU用のデッキ）と強さを選ぶ。報酬・連勝なし */
const PRACTICE = { deck: null, level: "normal" };
function showPractice() {
  if (!Decks.readyDeck(msg => Decks.showList(msg))) return;
  const mine = Decks.mine().filter(d => !Decks.problems(d).length);
  const cpu = PRESETS.filter(p => !hiddenDeck(p) && !deckProblems(p, DEF, CONFIG).length);
  if (!PRACTICE.deck || ![...mine, ...cpu].some(d => d.id === PRACTICE.deck)) PRACTICE.deck = (mine[0] || cpu[0] || {}).id;
  const row = (d, tag) => { const k = Decks.keyCard(d);
    return `<button type="button" class="pr-deck ${PRACTICE.deck === d.id ? "on" : ""}" data-act="prDeck" data-id="${esc(d.id)}">
      <span class="cs-deck-art" ${k ? `style="background-image:url('${esc(k.art)}')"` : ""}></span>
      <span class="cs-deck-txt"><small>${tag}</small><b>${esc(d.name)}</b></span>${PRACTICE.deck === d.id ? `<span class="usingtag">CPU が使う</span>` : ""}</button>`; };
  const lv = cpuLevels(false).map(([k, v]) => `<button type="button" data-act="prLevel" data-v="${k}" aria-pressed="${PRACTICE.level === k}">${v.label}</button>`).join("");
  openOverlay(`<div class="panel nv-on nv-fab nv-t-play nv-ret-practice pr-panel">
    ${Decks.topbar("練習対戦", "solo", helpBtn("練習対戦", "自分のデッキやCPU用のデッキを、CPUに使わせて戦えます。あなたは左下のデッキで戦います。<br>練習なので、Gと連勝はつきません。"))}
    ${ruleChips(["Gなし", "連勝なし"])}
    <h3 class="sec">CPU の強さ</h3>
    <div class="seg wide">${lv}</div>
    <h3 class="sec">CPU に使わせるデッキ</h3>
    <div class="pr-list">${mine.map(d => row(d, d.free ? "サンプルデッキ" : "あなたのデッキ")).join("") || `<p class="hint">使えるデッキがありません。</p>`}</div>
    <details class="pr-more"><summary>CPU 用のデッキから選ぶ</summary><div class="pr-list">${cpu.map(d => row(d, `${CPU_LEVELS[d.level] ? CPU_LEVELS[d.level].label : ""}CPU用`)).join("")}</div></details>
    <div class="pr-go"><button type="button" class="deb-btn main" data-act="prStart" ${PRACTICE.deck ? "" : "disabled"}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19 15.5 8.5M15.5 8.5l1-4 3.5-1-1 3.5-4 1zM19 19 8.5 8.5M8.5 8.5l-1-4L4 3.5l1 3.5 4 1zM7 15l2 2M17 15l-2 2"/></svg><span>練習対戦をはじめる</span></button></div>
  </div>`, "start", true);
  placePrGo();
}
/* 「はじめる」は下のメニューのすぐ上。左下のデッキボタンが元の場所にあれば、その上（12-04 オーナー：デッキボタンを動かしていると高すぎた） */
function placePrGo() {
  // 「はじめる」は下のメニューのすぐ上。デッキボタンが下のメニューのすぐ上にあるときは、同じ段の空いている側に並べる
  // （12-04 オーナー：デッキボタンの上に積むと、はじめるが高く浮いて見えた）
  requestAnimationFrame(() => {
    const g = document.querySelector(".pr-go"); if (!g) return;
    const nav = document.getElementById("gnav"), fab = document.getElementById("gfab"), W = innerWidth, pad = 12;
    const top = nav && !nav.hidden ? nav.getBoundingClientRect().top : innerHeight;
    g.style.left = g.style.right = ""; g.style.bottom = `${Math.round(innerHeight - top + 10)}px`;
    if (!fab || fab.hidden) return;
    const r = fab.getBoundingClientRect(); if (!(r.bottom > top - 90 && r.top < top)) return;   // デッキボタンは別の高さ
    const L = r.left - pad - 8, R = W - r.right - pad - 8;
    g.style.bottom = `${Math.round(innerHeight - r.bottom + (r.height - 52) / 2)}px`;   // デッキボタンと高さをそろえる
    if (Math.max(L, R) >= 170) { if (R >= L) { g.style.left = `${Math.round(r.right + 8)}px`; g.style.right = `${pad}px`; } else { g.style.left = `${pad}px`; g.style.right = `${Math.round(W - r.left + 8)}px`; } }
    else g.style.bottom = `${Math.round(innerHeight - r.top + 8)}px`;   // 横に入らなければ上に
  });
}
function startPractice() {
  const mine = Decks.readyDeck(msg => Decks.showList(msg));
  if (!mine) return;
  const d = Decks.mine().find(x => x.id === PRACTICE.deck) || PRESETS.find(x => x.id === PRACTICE.deck);
  if (!d) return showPractice();
  // 練習：報酬・連勝の対象外（サンプルデッキと同じ扱い）
  startBattle({ kind: "practice", level: PRACTICE.level, mine, opp: d, oppName: `${d.name}（練習）`, practice: true, streak: false });
}

function startCpuGame(level) {
  const mine = Decks.readyDeck(msg => Decks.showList(msg));
  if (!mine) return;
  if (mine.sample && !CONFIG.SAMPLE_CPU) { toast("サンプルデッキは CPU戦では使えません（練習対戦と友達との対戦だけ）"); return showCpuSelect(); }
  const lv = CPU_LEVELS[level] && lvOpen(level) ? level : "normal";
  if (BOSSES[lv] && (lv !== "ex" || bossExOn()) && Account.data && Account.data[BOSSES[lv].next] && !mine.sample && ["ready", "offline"].includes(Account.status)) return startBossGame(mine, lv);
  const cpu = Decks.randomPreset(lv);
  if (!cpu) return Decks.showList("CPU用のサンプルデッキがありません");
  startBattle({ kind: "cpu", level: lv, mine, opp: cpu, streak: true });
}

/* ---------- 一人で対戦の共通の土台 ----------
   対戦の設定を1つにまとめて始める。spec：
     kind    … "cpu" | "world" | "practice"（あとで "unlock"（パック開放戦）・"boss"・"tutorial" を足す）
     level   … CPU の強さ（easy / normal / hard）
     mine    … 自分のデッキ（Decks.readyDeck の形）、opp … 相手のデッキ { name, cards }
     oppName … 相手の名前（省略するとデッキの名前）
     reward  … 勝ったときの G（省略すると強さごとの報酬）、streak … 連勝に数えるか
     practice… 報酬・連勝なしの練習
     setup(S)… 対戦を作った直後に呼ぶ（体力を変える・最初から場に出すなど、ボスやチュートリアル用） */
function startBattle(spec) {
  BattleSave.clear();
  RES_LV = null;
  if (spec.kind !== "tutorial" && typeof Tut !== "undefined") Tut.active = false;
  CPU_LEVEL = CPU_LEVELS[spec.level] ? spec.level : "normal";
  MODE = "cpu"; setPerspective(0);
  $("#overlay").hidden = true;
  // 相手の名前はデッキの名前（オーナー 11-12）。代表カード（key）は始まりの演出と相手の顔に使う
  newGame([playerName(), spec.oppName || spec.opp.name || `CPU（${CPU_LEVELS[CPU_LEVEL].label}）`], [spec.mine, { name: spec.opp.name, cards: { ...spec.opp.cards }, ...(spec.opp.icon ? { icon: spec.opp.icon } : {}), ...(spec.opp.key ? { key: spec.opp.key } : {}) }]);
  S.battle = { kind: spec.kind, level: CPU_LEVEL, ...(spec.reward != null ? { reward: spec.reward } : {}), streak: !!spec.streak, ...(spec.extra || {}) };
  if (spec.practice) { S.practice = true; S.mySample = true; }
  else S.mySample = !!spec.mine.sample;
  // サンプルデッキの試合は連勝に数えない（伸びも途切れもしない）
  if (spec.streak && !S.mySample) Account.streakStart(CPU_LEVEL);
  if (spec.setup) spec.setup(S);
}
/* 結果画面の「もう一度」「選び直す」 */
function battleAgain() {
  // 連打で何回も始まらないように（ボスの登場の演出のあいだなど）
  const now = Date.now(); if (battleAgain.t && now - battleAgain.t < 1500) return; battleAgain.t = now;
  const k = S && S.battle ? S.battle.kind : (S && S.practice ? "practice" : "cpu");
  if (k === "tutorial") Tut.start(S.battle && S.battle.lesson);
  else if (k === "sen") { const x = rewarded[S.gid] && rewarded[S.gid].sen; if (x && x.done) Sentei.showEnd(x); else Sentei.show(); }
  else if (k === "practice") startPractice();
  else if (k === "tower") Tower.show();
  else if (k === "ghost") Ghost.show();
  else if (k === "world") startWorldGame(CPU_LEVEL);
  else if (k === "gate") { if (gatePacks().some(p => p.id === GATE.pack)) startGateGame(); else showGate(); }
  else if (k === "boss" && S.battle.test) startBossTest(S.battle.boss || "ex");
  else if (k === "boss" && S.battle.ticket) { Shop.infoAsk = null; Shop.infoRead = null; Shop.msg = null; Shop.showInfo(); }   // 挑戦状の戦い：情報屋に戻る（続けて挑むなら、そこで「挑む」）
  else startCpuGame(RES_LV || (k === "boss" ? (S.battle.boss || "hard") : CPU_LEVEL));
}

/* ---------- 隠しボス ----------
   上級に勝つと BOSS_RATE% で（BOSS_PITY 回勝てば必ず）、次の上級戦にボスが乱入する。
   ボス：体力 BOSS_HP、最初から「境界の裂け目」が場にいる。勝つと SR以上確定パック券1枚＋ボス限定レジェンド1枚（3枚そろったら魔石） */
/* 隠しボスは強さごとに1体。上級＝境界王ネザル、超級＝冥府の剣鬼 黄泉丸（2026-11-13）
   next / pity：アカウントに残す「次に出る」「天井の数」の名前。cfg：設定の名前の頭（BOSS_RATE・BOSS_EX_RATE など）
   legends：倒すと手に入る限定レジェンド。field：最初から相手の場にいるカード */
const BOSSES = {
  hard: { deck: "boss-nezal", name: "虚ろなる境界王ネザル", field: "b-rift", face: "b-nezal", next: "bossNext", pity: "bossPity", cfg: "BOSS_", hp: 25,
    legends: ["b-janus", "b-nem", "b-abyss"], warn: "境界干渉", title: "境界が裂ける──", win: "境界王を退けた！",
    sign: "……境界が、揺らいでいる。<small>次の上級戦で、何かが起こるかもしれない</small>" },
  ex: { deck: "boss-yomi", name: "冥府の剣鬼 黄泉丸", field: "b-meifu", face: "b-yomimaru", next: "bossNextEx", pity: "bossPityEx", cfg: "BOSS_EX_", hp: 30,
    legends: ["b-y-valk", "b-y-murasame", "b-y-zantetsu"], warn: "冥府開門", title: "冥府の門が開く──", win: "冥府の剣鬼を斬り伏せた！", cls: "meifu",
    sign: "……どこかで、冥府の鐘が鳴っている。<small>次の超級戦で、何かが起こるかもしれない</small>" },
  // 極級（11-30 オーナー案）：体力が2本。前半を削りきると本気になる（顔が変わる・両方の場を全体破壊・結界・設計図が読み取ったキャラの「白い複製体」）。
  // 限定レジェンドが決まるまでは乱入しない（legends が空）。体力は BOSS_KY_HP（前半）・BOSS_KY_HP2（本気）
  kyoku: { deck: "boss-albion", name: "白き創造主 アルビオン", recreate: true, face: "b-albion", face2: "b-albion2", next: "bossNextKy", pity: "bossPityKy", cfg: "BOSS_KY_", hp: 15, hp2: 10, blueprint: true,
    legends: ["b-k-idola", "b-k-mater", "b-k-glutton"], warn: "未知の生命反応", title: "白き創造主が目覚める──", win: "白き創造主を退けた！", cls: "albion",
    sign: "……世界が、白に塗り潰されていく。<small>次の極級戦で、何かが起こるかもしれない</small>" }   // 12-01 オーナー：黄泉丸と似ない・短く厨二に。白＝アルビオン（白を統べ、白で塗り潰す者）
};
const bossLv = lv => lv === "ex" || lv === "kyoku" ? lv : "hard";
/* アルビオンの弱体の御札の中身（12-01：オーナーが決めるまでは「前半の体力が半分」） */
const charmKyText = () => `前半の体力が${CONFIG.CHARM_KY_HP || 10}になる`;
const BOSS = BOSSES.hard;   // 古い呼び方（上級のボス）
/* 検証用（シリアルの bossTest）：非公開のボスとも戦える。報酬・クエスト・連勝なし */
function startBossTest(lv) {
  const mine = Decks.readyDeck(); if (!mine) return;
  CPU_LEVEL = bossLv(lv);
  startBossGame(mine, lv, true);
}
/* ticket＝情報屋の挑戦状で挑む（ふだんの乱入の予定はそのまま残す） */
function startBossGame(mine, lv = "hard", test = false, ticket = false) {
  const B = BOSSES[lv], deck = B && PRESETS.find(p => p.id === B.deck);
  if (!deck) { if (test) { toast("ボスのデッキが見つかりません"); return; } if (B) Account.data[B.next] = false; return startCpuGame(lv); }
  if (!test && !ticket) { Account.data[B.next] = false; Account.saveNow(); }   // 会ったら消える（途中でやめても、もう一度は出ない）
  // 弱体の御札（情報屋）：持っていれば、このボス戦で使ってなくなる
  const charm = !test && Account.data && Account.data.charm && Account.data.charm[lv];
  if (charm) { delete Account.data.charm[lv]; Account.saveNow(); }
  bossIntro(B, () => startBattle({ kind: "boss", level: bossLv(lv), mine, opp: { ...deck, icon: B.face }, oppName: B.name, reward: test ? 0 : CONFIG[REWARD_KEY[lv]], streak: false, extra: { boss: lv, ...(test ? { test: true } : {}), ...(ticket ? { ticket: true } : {}) },
    setup: S => {
      const b = S.players[1];
      b.hp = charm ? (CONFIG.CHARM_HP || 20) : (CONFIG[B.cfg + "HP"] || B.hp); b.maxHp = b.hp;
      // 体力が2本のボス：前半の体力。弱体の御札は前半の体力を CHARM_KY_HP にする（12-01 オーナー：結界はなくさない）
      if (B.hp2) { b.hp = charm ? (CONFIG.CHARM_KY_HP || 10) : (CONFIG[B.cfg + "HP"] || B.hp); b.maxHp = b.hp;
        S.boss = { lv, phase: 1, hp2: CONFIG[B.cfg + "HP2"] || B.hp2, face2: B.face2, ...(B.blueprint ? { bp: true, rec: null } : {}) }; }
      if (charm) log(`弱体の御札の力で、${B.name}の体力が${b.hp}になった。`);
      if (DEF[B.field]) {
        const u = addUnit(1, B.field); u.ready = false;
        // 最初から場にいるカードは登場時の効果が出ないので、特殊勝利（winTimer）の数だけここで付ける
        const wt = DEF[B.field].effects.find(e => e.kind === "winTimer" && (!e.when || e.when === "play"));
        if (wt) u.winIn = wt.n;
      }
    } }));
}
/* 乱入の演出（約5秒・タップで飛ばせる）
   1. 上下に警告の帯が走り、画面のふちが心臓の鼓動のように赤く脈打つ
   2. 右上から左下へ、画面の端から端まで光の亀裂が走る
   3. 白く光って画面が揺れ、亀裂にそって世界が2つにずれて割れる。割れ目の奥（虚ろ）からボスの顔
   4. 「境界が裂ける──」と、ボスの名前（ノイズのように揺れる）
   5. 最後に2つの世界が画面の外まで割れて、ボスの全体が見える */
function bossIntro(B, done) {
  const v = document.createElement("div");
  v.className = `bossin ${B.cls || ""}`; v.setAttribute("role", "alert");
  const face = DEF[B.face] && DEF[B.face].art;
  const w = innerWidth, h = innerHeight;
  const ang = -Math.atan2(h, w) * 180 / Math.PI;            // 右上→左下の対角線の角度
  const nx = h / Math.hypot(w, h), ny = w / Math.hypot(w, h); // 対角線に垂直な向き（右下向き）
  const gap = Math.min(w, h) * 0.11;
  v.style.cssText = `--ang:${ang}deg;--dx:${nx * gap}px;--dy:${ny * gap}px;--diag:${Math.hypot(w, h) + 40}px`;
  const tape = `<span>${`${B.cls === "albion" ? "UNKNOWN ◇" : "WARNING ▲"} ${B.warn} ${B.cls === "albion" ? "◇" : "▲"} `.repeat(8)}</span>`;
  v.innerHTML = `
    <div class="bi-void">${face ? `<div class="bi-face" style="background-image:url('${esc(face)}')"></div><div class="bi-face full" style="background-image:url('${esc(face)}')"></div>` : ""}</div>
    <div class="bi-half a"></div><div class="bi-half b"></div>
    <div class="bi-crack"></div><div class="bi-edge a"></div><div class="bi-edge b"></div>
    <div class="bi-flash"></div>
    <div class="bi-pulse"></div>
    <div class="bi-tape top">${tape}</div><div class="bi-tape bottom">${tape}</div>
    <div class="bi-text">
      <p class="bi-warn">${B.cls === "albion" ? "UNKNOWN" : "WARNING"}</p>
      <p class="bi-t">${esc(B.title)}</p>
      <p class="bi-n" data-t="${esc(B.name)}">${esc(B.name)}</p>
      <p class="bi-s">が乱入した！</p>
    </div>
    <small class="bi-skip">タップで進む</small>`;
  let fin = false;
  // 先に対戦を裏で始めてから演出を消す（消えていく間に、前の画面が一瞬見えないように）
  const go = () => { if (fin) return; fin = true; try { done(); } catch (e) { console.error(e); } v.classList.add("out"); setTimeout(() => v.remove(), 260); };
  v.addEventListener("click", go);
  document.body.appendChild(v);
  // アルビオン（12-01 オーナー）：本気で盛り上げるので、登場は静かで不気味に。警報の音・強い振動はなし
  if (B.cls === "albion") {
    const at = (t, n) => setTimeout(() => { if (!fin) { try { Sound.play(n); } catch (e) {} } }, t);
    at(0, "creak"); at(1100, "flip"); at(2000, "open"); at(2900, "rare");
  } else {
    if (typeof Sound !== "undefined") { try { Sound.play("lose"); } catch (e) {} }
    if (navigator.vibrate) { try { navigator.vibrate([60, 120, 60, 500, 200]); } catch (e) {} }
  }
  setTimeout(go, B.cls === "albion" ? 5600 : 5200);
}
function bossReward(lv = "hard") {
  Account.data.srTickets = Account.srTickets + 1;
  const B = BOSSES[lv] || BOSSES.hard;
  const legends = CARDS.filter(c => c.boss && c.limit > 0 && B.legends.includes(c.id));
  const want = legends.filter(c => Account.owned(c.id) < (CONFIG.COPY_MAX || 3));
  if (want.length) {
    const c = want[Math.floor(Math.random() * want.length)];
    Account.addCards([c.id]);
    return { card: c.id, lv };
  }
  const st = CONFIG.STONE_GET_LEGEND || 0;
  Account.data.stones = Account.stones + st;
  return { stones: st, lv };
}
function bossRewardHTML(b) {
  const c = b.card && DEF[b.card];
  return `<div class="boss-reward">
    <p class="boss-win">${(BOSSES[b.lv] || BOSSES.hard).win}</p>
    <p>SR以上確定パック券 ×1（パックの画面で使えます）</p>
    ${c ? `<div class="boss-card">${cardHTML(c, { static: true })}</div><p>ボス限定レジェンド「${esc(c.name)}」を手に入れた！</p>`
      : `<p>ボス限定レジェンドはすべて3枚そろっているので、代わりに魔石 ${b.stones} 個</p>`}
  </div>`;
}
function battleReselect() {
  const k = S && S.battle ? S.battle.kind : "cpu";
  overlayFrom = "start";
  if (k === "practice") showPractice(); else if (k === "world") showWorldSelect(); else if (k === "gate") showGatePack(); else showCpuSelect();
}

/* ---------- 一人で対戦：モードを選ぶ画面 ---------- */
function showSolo() {
  const tile = (act, title, desc, opts = {}) => `<button type="button" class="lvl lvl-mode ${opts.cls || ""}" data-act="${act}" ${opts.off ? "disabled" : ""}>
      ${opts.art ? `<span class="lvl-art" style="background-image:url('${esc(opts.art)}')"></span>` : ""}
      <span class="lvl-body"><span class="lvl-head"><b>${title}</b>${opts.tag ? `<small class="ptag">${opts.tag}</small>` : ""}</span><span class="lvl-desc">${desc}</span></span>
      <span class="lvl-go" aria-hidden="true">${opts.off ? "" : "›"}</span></button>`;
  const art = id => (DEF[id] && DEF[id].art) || "";
  openOverlay(`<div class="panel nv-on nv-fab nv-t-play nv-ret-solo solo-panel">
    ${Decks.topbar("一人で遊ぶ", "back")}
    <div class="lvls solo-main">
      ${tile("start", "CPU戦", "勝つとGがもらえる", { art: art("wargod"), cls: "m-cpu" })}
      ${WORLD_MODE_OPEN ? tile("worldMode", "世界限定戦", "1つの世界だけのデッキで戦う", { off: !WORLD_MODE_OPEN, tag: WORLD_MODE_OPEN ? "" : "準備中", art: WORLD_MODE_OPEN ? art("x-gigas") || art("omega") : "", cls: WORLD_MODE_OPEN ? "m-world" : "m-off" }) : ""}
      ${typeof Sentei !== "undefined" && Sentei.on() ? tile("senOpen", "選定戦", `その場でデッキを作って${SEN_WIN}勝を目指す${Sentei.beta() ? "" : `（入場料${Sentei.fee()}G）`}`, { art: art("y2-kensei"), cls: "m-sen", tag: Sentei.run() ? "挑戦中" : !CONFIG.SEN_ON ? "運営のみ" : Sentei.beta() ? "β版" : "" }) : ""}
      ${typeof Tower !== "undefined" ? tile("tower", `境界の塔 <i class="beta-tag">β</i>`, "週替わりの30階を登る", { art: art("b-janus") || art("tk-gate"), cls: "m-tower" }) : ""}
    </div>
    <div class="lvls solo-sub">
      ${tile("practice", "練習対戦", "CPU に好きなデッキを使わせる", { cls: "m-prac", art: art("x-rush") })}
      ${TUTORIAL_OPEN ? tile("tutorial", "チュートリアル", "遊び方を1つずつ覚える", { tag: (() => { const n = ((Account.data && Account.data.tutL) || []).length, a = Tut.LESSONS.length; return n >= a ? "全部クリア" : `${n}/${a}`; })(), cls: "m-tut", art: art("squire") }) : ""}
      ${(() => { const g = gatePacks(), all = gatePacks(true);
        return tile("gate", "パック開放戦", "勝つと新しいパックが開く",
          { off: !g.length, tag: !all.length ? "第2弾から" : !g.length ? "すべて開放ずみ" : `あと${g.length}つ`, cls: g.length ? "m-gate" : "m-off", art: g.length ? gateArt(g[0]) : "" }); })()}
    </div>
  </div>`, "start", true);
  fitSolo();
}
/* 一人で遊ぶ：画面の高さにぴったり合わせて、縦に動かないようにする（12-05 オーナー：一画面に収まっているのに、スライドすると動いた）。
   下の端は、下のメニューの上。札の高さはその中で分ける */
function fitSolo() {
  requestAnimationFrame(() => {
    const pn = document.querySelector(".panel.solo-panel"); if (!pn) return;
    // 下の端は下のメニューの上。デッキボタンは動かせるので、重なってもよい（12-05 オーナー）
    const ov = document.getElementById("overlay"), nav = document.getElementById("gnav");
    const bottom = nav && !nav.hidden ? nav.getBoundingClientRect().top : innerHeight;
    const top = pn.getBoundingClientRect().top + ov.scrollTop;
    const h = Math.floor(bottom - top - 8);
    if (h < 420) { pn.classList.remove("fit"); pn.style.height = ""; return; }   // 小さすぎる画面は今まで通りスクロール
    pn.classList.add("fit"); pn.style.height = h + "px"; ov.scrollTop = 0;
  });
}

/* ---------- パック開放戦：第1弾以外のパックは、開放戦に勝つとショップに並ぶ ----------
   第1弾を集めずに新しいパックから集める人を避けるため。サンプルデッキでは挑めない。
   開放はパックの弾ごと（第2弾は 2-1・2-2・2-3 の3つ）。ルールはパックごとに決める（GATE_RULES：今は世界限定・制限なし）。
   相手：カード工房のパックで決めた CPU デッキ（gateDeck・gateLevel）。決めていなければ自動 */
const GATE = { pack: null, deck: null };
const gateOpened = p => !!(Account.data && (Account.data.opened || []).includes(p.set));
/* 開放戦のあるパック（all=true なら開放ずみも含む） */
/* オーナーの試し用：アドレスの末尾に ?gatetest を付けると、販売前のパックの開放戦にも挑める。
   試しでは勝っても開放しない（自分のアカウントに第2弾が開かないように）。何度でも挑める */
const GATE_TEST_URL = /[?&]gatetest\b/.test(location.search);
const gateTest = () => GATE_TEST_URL || (typeof adminOn === "function" && adminOn());   // 運営用アカウントも試しモード（11-29 オーナー：販売前の第3弾の開放戦を試す）
/* 前の弾をすべて開放するまで、次の弾の開放戦には挑めない（第2弾を飛ばして第3弾はだめ。11-29 オーナー） */
const setMajor = s => parseInt(String(s || "1"), 10) || 1;
function gateLockedBy(p) {
  if (gateTest()) return null;
  const prev = PACKS.filter(q => q.open && q.set && q.set !== "1" && setMajor(q.set) < setMajor(p.set) && !gateOpened(q));
  return prev.length ? `第${setMajor(prev[0].set)}弾のパックをすべて開放すると挑めます` : null;
}
function gatePacks(all) {
  return PACKS.filter(p => (p.open || gateTest()) && p.set && p.set !== "1" && (all || gateTest() || (!gateOpened(p) && !gateLockedBy(p))));
}
/* 開放戦の絵：相手デッキの代表カード → パックの表紙 → パックのレジェンド・UR の順（2026-11-13 オーナー） */
function gateArt(p) {
  const opp = gateOpponent(p), k = opp && Decks.keyCard(opp);
  if (k && k.art) return k.art;
  if (p.art) return p.art;
  const c = (p.cards || []).map(id => DEF[id]).filter(c => c && c.art && ["legend", "ur"].includes(c.rarity))[0];
  return c ? c.art : "";
}
const gateRule = p => GATE_RULES[p.gateRule] || GATE_RULES.world;
function gateDecks(p) {
  return Decks.mine().filter(d => !d.free && !Decks.problems(d).length && gateRule(p).deckOK(p, d));
}
function gateOpponent(p) {
  const ok = d => d && d.level !== "test" && d.level !== "boss" && !deckProblems(d, DEF, CONFIG).length;
  const fixed = PRESETS.find(d => d.id === p.gateDeck);
  if (ok(fixed)) return fixed;
  const pool = PRESETS.filter(d => ok(d) && (gateRule(p) !== GATE_RULES.world || deckWorld(d) === p.gateWorld));
  return pool.find(d => d.level === "gate") || pool.find(d => d.level === "hard") || pool[0] || PRESETS.find(d => ok(d) && d.level === "hard") || null;
}
/* 1つめの画面：どのパックの開放戦に挑むか */
function showGate() {
  const all = gatePacks(true);
  const row = x => { const done = gateOpened(x) && !gateTest(), art = gateArt(x), lock = !done && gateLockedBy(x);
    return `<button type="button" class="pr-deck gate-row ${done || lock ? "done" : ""}" data-act="gatePack" data-id="${esc(x.id)}" ${done || lock ? "disabled" : ""}>
      <span class="cs-deck-art" ${art ? `style="background-image:url('${esc(art)}')"` : ""}></span>
      <span class="cs-deck-txt"><small>${esc(setName(x.set))}・${gateRule(x).label}${x.gateRule !== "free" && x.gateWorld ? `（${WORLDS[x.gateWorld]}）` : ""}</small><b>${esc(x.name)}</b></span>
      ${done ? `<span class="usingtag done">開放ずみ</span>` : lock ? `<span class="usingtag done">${esc(lock)}</span>` : `<span class="lvl-go" aria-hidden="true">›</span>`}</button>`; };
  openOverlay(`<div class="panel nv-on nv-t-play">
    ${Decks.topbar("パック開放戦", "solo", helpBtn("パック開放戦", "新しいパックは、そのパックの開放戦に勝つとショップに並びます。それまでは、そのパックのカードはカード一覧にも出ず、交換もできません。"))}
    ${gateTest() ? `<p class="callout">試しモード（?gatetest か運営用アカウント）：販売前のパックにも挑めます。勝っても開放はされません。CPU戦の超級も出ます。</p>` : ""}
    ${all.length ? `<h3 class="sec">挑むパックを選ぶ</h3><div class="pr-list">${all.map(row).join("")}</div>` : `<p class="callout">開放戦のあるパックは、まだありません。</p>`}
  </div>`, "start", true);
}
/* 2つめの画面：ルールの説明・デッキを選ぶ・挑む */
function showGatePack() {
  const p = gatePacks().find(x => x.id === GATE.pack);
  if (!p) return showGate();
  const decks = gateDecks(p);
  if (!decks.some(d => d.id === GATE.deck)) GATE.deck = (decks[0] || {}).id || null;
  const lv = p.gateLevel || "hard", rule = gateRule(p);
  const deckRow = d => { const k = Decks.keyCard(d), w = deckWorld(d);
    return `<button type="button" class="pr-deck ${GATE.deck === d.id ? "on" : ""}" data-act="gateDeck" data-id="${esc(d.id)}">
      <span class="cs-deck-art" ${k ? `style="background-image:url('${esc(k.art)}')"` : ""}></span>
      <span class="cs-deck-txt">${w ? `<small class="wtag w-${w}">${WORLDS[w]}だけ</small>` : `<small>いろいろな世界</small>`}<b>${esc(d.name)}</b></span>${GATE.deck === d.id ? `<span class="usingtag">使う</span>` : ""}</button>`; };
  const art = gateArt(p);
  openOverlay(`<div class="panel nv-on nv-t-play">
    ${Decks.topbar("パック開放戦", "gateBack")}
    <div class="gate-head" ${art ? `style="--gart:url('${esc(art)}')"` : ""}><small>${esc(setName(p.set))}</small><b>${esc(p.name)}</b></div>
    <div class="gate-rule">
      <p class="gr-common">パック開放戦は、パックごとに決められたルールのもとで戦います。</p>
      <p class="gr-this"><span>今回のルール：${esc(rule.label)}</span>${esc(rule.text(p))}</p>
      <p class="gr-misc">サンプルデッキでは挑めません。相手は CPU（${CPU_LEVELS[lv].label}）。勝つとパックが開き、Gももらえます（${CONFIG[REWARD_KEY[lv]]}G）。負けても何度でも挑めます。</p>
    </div>
    <h3 class="sec">使うデッキ</h3>
    ${decks.length ? `<div class="pr-list">${decks.map(deckRow).join("")}</div>`
      : `<p class="callout warn"><b>ルールに合うデッキがありません</b>${esc(rule.text(p))}デッキ編成で作ってください（限定構築でも、ふつうのデッキでも構いません）。</p>
         <button type="button" class="btn" data-act="decks">デッキ編成へ</button>`}
    <button type="button" class="btn primary" data-act="gateGo" ${decks.length ? "" : "disabled"}>開放戦に挑む</button>
  </div>`, "start", true);
}
function startGateGame() {
  const p = gatePacks().find(x => x.id === GATE.pack && !gateLockedBy(x));
  const d = p && gateDecks(p).find(x => x.id === GATE.deck);
  if (!p || !d) return showGatePack();
  const opp = gateOpponent(p);
  if (!opp) { toast("開放戦の相手のデッキが見つかりません"); return showGatePack(); }
  const icon = Account.icon();
  const lv = p.gateLevel || "hard";
  startBattle({ kind: "gate", level: lv, mine: { name: d.name, cards: { ...d.cards }, ...(icon ? { icon } : {}), ...(d.key ? { key: d.key } : {}) }, opp,
    streak: false, extra: { pack: p.id, key: p.set } });
}
/* 開放戦に勝ったら、そのパックの弾を開く（結果画面で1回だけ呼ばれる） */
function gateReward() {
  const B = S && S.battle; if (!B || !B.key) return null;
  if (gateTest()) { toast("試しモードなので、パックは開放しません"); return null; }
  const o = Account.data.opened || (Account.data.opened = []);
  if (!o.includes(B.key)) o.push(B.key);
  const p = PACKS.find(x => x.id === B.pack);
  return { name: p ? p.name : "新しいパック" };
}

/* ---------- 世界限定戦：30枚すべて同じ世界のデッキ同士で戦う ----------
   CPU 用の世界限定デッキをオーナーが作るまでは、入口を閉じておく（中身はできている） */
const WORLD_MODE_OPEN = false;   // 世界限定戦。できるまで画面に出さない（デッキ編成の「限定構築」は、パック開放戦などでも使うので出したまま）
const TUTORIAL_OPEN = true;      // チュートリアル（js/tutorial.js）
const WORLDB = { deck: null };
function worldDecks() {
  return Decks.mine().filter(d => Decks.isWorld(d) && !Decks.problems(d).length);
}
function showWorldSelect() {
  const list = worldDecks();
  if (!list.some(d => d.id === WORLDB.deck)) {
    const sel = Decks.selected();
    WORLDB.deck = (sel && list.some(d => d.id === sel.id) ? sel : list[0] || {}).id || null;
  }
  const row = d => { const k = Decks.keyCard(d), w = deckWorld(d);
    return `<button type="button" class="pr-deck ${WORLDB.deck === d.id ? "on" : ""}" data-act="wbDeck" data-id="${esc(d.id)}">
      <span class="cs-deck-art" ${k ? `style="background-image:url('${esc(k.art)}')"` : ""}></span>
      <span class="cs-deck-txt"><small class="wtag w-${w}">${WORLDS[w]}${d.free ? "・サンプル" : ""}</small><b>${esc(d.name)}</b></span>${WORLDB.deck === d.id ? `<span class="usingtag">使う</span>` : ""}</button>`; };
  const stars = { easy: 1, normal: 2, hard: 3 };
  openOverlay(`<div class="panel nv-on nv-t-play">
    ${Decks.topbar("世界限定戦", "solo", helpBtn("世界限定戦", "30枚すべて同じ世界のカードで組んだデッキ（限定構築）で戦います。相手のCPUも、1つの世界だけのデッキを使います。<br>勝ったときのGはCPU戦と同じで、連勝ボーナスはありません。"))}
    <h3 class="sec">使うデッキ</h3>
    ${list.length ? `<div class="pr-list">${list.map(row).join("")}</div>`
      : `<p class="callout">使える限定構築のデッキがありません。デッキ編成の「限定構築」で作ってください。</p>
         <button type="button" class="btn" data-act="decks">デッキ編成へ</button>`}
    ${list.length ? `<h3 class="sec">相手の強さ</h3>
    <div class="lvls">${cpuLevels(false).map(([k, v]) => `
      <button type="button" class="lvl lvl-${k}" data-act="wbLevel" data-v="${k}">
        <span class="lvl-body">
          <span class="lvl-head"><b>${v.label}</b><i class="lvl-stars" aria-label="難しさ${stars[k]}">${"★".repeat(stars[k])}<s>${"★".repeat(3 - stars[k])}</s></i></span>
          <span class="lvl-foot"><em class="lvl-g">勝利で <b>${CONFIG[REWARD_KEY[k]]}</b>G</em></span>
        </span><span class="lvl-go" aria-hidden="true">›</span>
      </button>`).join("")}</div>` : ""}
  </div>`, "start", true);
}
/* 相手：その強さの CPU 用デッキのうち、1つの世界だけのもの（なければ、ほかの強さから） */
function worldOpponent(level) {
  const ok = PRESETS.filter(p => !hiddenDeck(p) && deckWorld(p) && !deckProblems(p, DEF, CONFIG).length);
  const at = ok.filter(p => p.level === level);
  const pool = at.length ? at : ok;
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
}
function startWorldGame(level) {
  const d = worldDecks().find(x => x.id === WORLDB.deck);
  if (!d) return showWorldSelect();
  const icon = Account.icon();
  const mine = { name: d.name, cards: { ...d.cards }, ...(d.free && Decks.sampleOK() ? { sample: true } : {}), ...(icon ? { icon } : {}), ...(d.key ? { key: d.key } : {}) };
  const lv = CPU_LEVELS[level] ? level : "normal";
  const opp = worldOpponent(lv);
  if (!opp) return showWorldSelect();
  startBattle({ kind: "world", level: lv, mine, opp, oppName: opp.name, streak: false });
}

/* ---------- 入力（タップ操作） ---------- */
function handleAct(act, el) {
  switch (act) {
    case "practice": showPractice(); return;
    case "prDeck": PRACTICE.deck = el.dataset.id; showPractice(); return;
    case "prLevel": PRACTICE.level = el.dataset.v; showPractice(); return;
    case "prStart": startPractice(); return;
    case "cpu": showCpuSelect(); return;
    case "clFilter": CL[el.dataset.k] = el.dataset.v; showCardList(); return;
    case "clFilterM": CardFilter.toggle(CL.f, el.dataset.k, el.dataset.v); showCardList(); return;
    case "clFilterReset": CL.f = CardFilter.empty(); showCardList(); return;
    case "clMore": CL.more = !CL.more; showCardList(); return;
    case "clText": CL.text = !!el.checked; showCardList(); return;
    case "clStep": CL.detail = stepId(CL.ids, CL.detail, +el.dataset.v); if (typeof Shop !== "undefined") Shop.tradeAsk = null; showCardList(); return;
    case "clDetail": CL.detail = el.dataset.id; CL.ids = [...document.querySelectorAll("#overlay [data-act=clDetail]")].map(x => x.dataset.id).filter((v, k, a) => a.indexOf(v) === k); if (typeof Shop !== "undefined") Shop.tradeAsk = null; showCardList(); return;
    case "clSrc": { CL.src = !CL.src; Sound.play("tap"); const sc = document.querySelector(".dmodal-in"), ty = sc ? sc.scrollTop : 0; showCardList(); const sc2 = document.querySelector(".dmodal-in"); if (sc2) sc2.scrollTop = ty; return; }
    case "clClose": CL.detail = null; if (typeof Shop !== "undefined") Shop.tradeAsk = null; if (typeof Skins !== "undefined") Skins.dAsk = null; showCardList(); return;
    case "start": showCpuSelect(); break;
    case "cpuLevel": startCpuGame(el && el.dataset.v); break;
    case "cpuAgain": battleAgain(); break;
    case "cpuReselect": battleReselect(); break;
    case "resLv": openLvWin(); return;
    case "resLvPick": pickResLv(el.dataset.v); return;
    case "cpuDeck": DeckPick.open({ title: "次の対戦のデッキ", noEdit: true,
      why: d => Decks.problems(d)[0] || (d.free && Decks.sampleOK() && !CONFIG.SAMPLE_CPU ? "サンプルデッキは CPU戦では使えません（練習対戦と友達との対戦だけ）" : ""),
      after: d => { const b = document.querySelector("#res-cpudeck b"); if (b) b.textContent = d.name; } }); break;
    case "solo": showSolo(); return;
    case "help": {
      const o = $("#overlay"); if (!o || !el) return;
      const old = o.querySelector(".helpbox"); if (old) old.remove();
      o.insertAdjacentHTML("beforeend", `<div class="dmodal helpbox" data-act="helpClose"><div class="dmodal-in" role="dialog" aria-label="${esc(el.dataset.t)}" data-act="noop"><b class="hb-t">${esc(el.dataset.t)}</b><div class="hb-h">${el.dataset.h}</div><button type="button" class="btn" data-act="helpClose">閉じる</button></div></div>`);
      return;
    }
    case "helpClose": { const m = document.querySelector(".helpbox"); if (m) m.remove(); return; }
    case "goHome": if (typeof Decks !== "undefined") Decks.ret = null; showStart(); return;
    case "fabDeck": {   // 12-04 オーナー：デッキ編成へ飛ばずに、その場の小さな窓でデッキを選ぶ
      const ret = (el && el.dataset.ret) || "";
      DeckPick.open({ ret, after: () => { GNav.refreshFab(); if (["cpu", "practice", "solo"].includes(ret) && !$("#overlay").hidden) handleAct(ret); } });
      return;
    }
    case "homeDeck": DeckPick.open({ after: () => { const el2 = document.querySelector(".hdeck"); if (el2) el2.outerHTML = homeDeckHTML(); } }); return;
    case "worldMode": showWorldSelect(); return;
    case "gate": showGate(); return;
    case "gatePack": GATE.pack = el.dataset.id; showGatePack(); return;
    case "gateBack": showGate(); return;
    case "gateDeck": GATE.deck = el.dataset.id; showGatePack(); return;
    case "gateGo": startGateGame(); return;
    case "wbDeck": WORLDB.deck = el.dataset.id; showWorldSelect(); return;
    case "wbLevel": startWorldGame(el.dataset.v); return;
    case "online": Online.showLobby(); break;
    case "rules": if (!S) { if (overlayFrom !== "lobby" && overlayFrom !== "options") overlayFrom = "start"; } else if (overlayFrom !== "menu" && overlayFrom !== "result") overlayFrom = "game"; showRules(); break;
    case "cards": if (!S) overlayFrom = "start"; showCardList(); break;
    case "log": if ($("#overlay").hidden) overlayFrom = "game"; showLog(); break;
    case "back": goBack(); break;
    case "menu": showMenu(); break;
    case "toTitle": toTitle(); break;
    case "toTitleApp": $("#overlay").hidden = true; Splash.show(); Splash.setReady(() => showStart()); break;
    case "appReload": {   // 保存待ちを先に書いてから読み込み直す（サービスワーカーは通信優先なので、読み込み直せば最新になる）
      const go = () => location.reload();
      try { if (Account.saveTimer) { clearTimeout(Account.saveTimer); Account.saveTimer = null; Promise.race([Account.saveNow(), new Promise(r => setTimeout(r, 2000))]).then(go); } else go(); } catch (e) { go(); }
      break;
    }
    case "surrender": Online.surrender(); break;
    case "closeOverlay": $("#overlay").hidden = true; if (S && S.over && typeof Finale !== "undefined") Finale.reset(); break;   // 結果から「盤面」で戻ったら、負けの灰色を外す（12-04）
    case "showResult": if (S && S.over) showResult(myResult()); break;
    case "cancel": ui = { sel: null, mode: null }; render(); break;
    case "pushSkip": if (ui.mode === "target" && curRole() === "pushFx") pickTarget("skip"); break;
    case "end": doEnd(); break;
    case "rps": if (S && el) doRps(el.dataset.v); break;
    case "rkGo": RK.go(); break;
    case "rkRand": RK.rand(); break;
    case "choose": if (S && el) doChoose(el.dataset.v === "1"); break;
    case "mull": if (S && el) doMull(el.dataset.v === "1"); break;
    case "dig": doDig(+el.dataset.i); break;
    case "pickT": Pick.toggle(+el.dataset.i); break;
    case "pickGo": doPick(); break;
    case "pickPeek": PickUI.peek(); return;
    case "pickCancel": Pick.closePre(); ui = { sel: null, mode: null }; Sound.play("click"); render(); return;
    case "pushT": PushPick.toggle(+el.dataset.uid); break;
    case "pushGo": PushPick.go(); break;
    case "cheatT": CheatPick.toggle(+el.dataset.uid); break;
    case "cheatGo": CheatPick.go(); break;
    case "cheatFace": doCheatT("face"); break;
    case "play": case "playGear": {
      if (!ui.sel || ui.sel.kind !== "hand" || !canAct()) return;
      const idx = ui.sel.idx;
      if (!canPlay(ME, idx).ok) return;
      beginPlay(idx, act === "playGear");
      break;
    }
    case "account": Account.showScreen(); break;
    case "soundPanel": Sound.showPanel(); break;
    case "grave": showGrave(+el.dataset.p); break;
    case "fxToggle": Fx.toggle(); showOptions(); break;
    case "scMode": if (Account.data) { if (Account.data.scMode === "fav") delete Account.data.scMode; else Account.data.scMode = "fav"; Account.save(); toast(Account.data.scMode === "fav" ? (CARDS.some(c => Account.isFav(c.id, 1) && Account.owned(c.id) > 0) ? "飾り棚にお気に入り1のカードだけを回します" : "飾り棚にお気に入り1のカードだけを回します（まだ入れていないので、今はすべてのカード）") : "飾り棚に持っているカードをすべて回します"); } showOptions(); break;
    case "favNames": FavNames.show(); return;
    case "bsResume": BattleSave.resume(); return;
    case "bsDrop": BattleSave.clear(); Account.streakAbandon(); showStart(); return;
    case "bpInfo": {   // 設計図：記録したキャラと、しくみの説明
      const id = S && S.boss && (S.boss.phase === 1 ? S.boss.rec : S.boss.pendRep), c = id && DEF[id];
      document.body.insertAdjacentHTML("beforeend", `<div class="dmodal helpbox bp-help" data-act="helpClose"><div class="dmodal-in" role="dialog" aria-label="設計図" data-act="noop"><b class="hb-t">設計図</b>
        ${c ? `<div class="bp-show">${cardHTML(c, { static: true })}</div>` : ""}
        <div class="hb-h">${S.boss.phase === 1 ? `あなたが出したキャラのうち、<b>コストが一番高いもの</b>（同じなら攻撃力が高いもの）を記録しています。<br>アルビオンの体力を0にすると本気になり、その次のターンの始めに、記録したキャラの<b>白い複製体</b>（同じ攻撃力・体力・効果）が現れます。<br>今の記録：<b>${c ? esc(c.name) : "なし"}</b>` : `次のアルビオンのターンの始めに、<b>${c ? esc(c.name) : ""}</b>の白い複製体が現れます。`}</div>
        <button type="button" class="btn" data-act="helpClose">閉じる</button></div></div>`);
      return;
    }
    case "favNamesSave": FavNames.save(); return;
    case "favNamesClose": FavNames.close(); return;
    case "cardFav": { const id = el.dataset.id, g = +el.dataset.g || 1; if (!DEF[id] || !(Account.owned(id) > 0)) break; Account.toggleFav(id, g); Sound.play("click");
      { const on = Account.isFav(id, g); el.classList.toggle("on", on); el.setAttribute("aria-pressed", on); el.firstChild.textContent = on ? "★" : "☆"; }   // その場で見た目を切り替える
      if (typeof Shop !== "undefined") Shop.tradeRedraw(); break; }
    case "ecoToggle": Eco.toggle(); showOptions(); break;
    case "nameEdit": showName(); break;
    case "nameSave": { const n = setPlayerName($("#pl-name") && $("#pl-name").value); showName(n ? `「${n}」にしました` : "名前を入れてください"); break; }
    case "options": showOptions(); break;
    case "optBack": showStart(); break;
    case "sound": Sound.toggle(); Sound.showPanel(); break;
    case "soundTest": Sound.unlock(); Sound.play("win"); setTimeout(() => Sound.showPanel(), 300); break;
    case "soundLoud": Sound.toggleLoud(); Sound.showPanel(); break;
    case "bgmToggle": BgmSet.toggle(); Sound.showPanel(); break;
    case "bgmBattle": BgmSet.setBattle(el.dataset.v); Sound.showPanel(); break;
    case "bgmHome": BgmSet.setHome(el.dataset.v); Sound.showPanel(); break;
    case "bgmPreview": BgmSet.preview = BgmSet.preview === el.dataset.v ? null : el.dataset.v; Sound.listOpen = true; Sound.unlock(); BgmSet.tick(); Sound.showPanel(); break;
    default:
      if (Splash.handleAct(act, el)) return;
      if (typeof Profile !== "undefined" && Profile.handleAct(act, el)) return;
      if (typeof Skins !== "undefined" && Skins.handleAct(act, el)) return;
      if (typeof Sentei !== "undefined" && Sentei.handleAct(act, el)) return;
      if (Account.handleAct(act, el)) return;
      if (Feedback.handleAct(act, el)) return;
      if (Serial.handleAct(act, el)) return;
      if (Packs.handleAct(act, el)) return;
      if (typeof Quest !== "undefined" && Quest.handleAct(act, el)) return;
      if (typeof FirstRun !== "undefined" && FirstRun.handleAct(act, el)) return;
      if (typeof Tut !== "undefined" && Tut.handleAct(act, el)) return;
      if (typeof Maint !== "undefined" && Maint.handleAct(act, el)) return;
      if (Shop.handleAct(act, el)) return;
      if (Inbox.handleAct(act, el)) return;
      if (Showcase.handleAct(act, el)) return;
      if (Decks.handleAct(act, el)) return;
      if (typeof Arena !== "undefined" && Arena.handleAct(act, el)) return;
      if (typeof Tower !== "undefined" && Tower.handleAct(act, el)) return;
      if (typeof Ghost !== "undefined" && Ghost.handleAct(act, el)) return;
      if (typeof Online !== "undefined") Online.handleAct(act, el);
  }
}

/* 詳細に出ているカードをタップすると、効果や枠のないイラストだけを大きく見られる（もう一度タップで閉じる） */
function showArtView(card) {
  const img = card.querySelector(".art img"); if (!img) return;
  const v = document.createElement("div");
  v.className = "artview"; v.setAttribute("role", "dialog"); v.setAttribute("aria-label", card.getAttribute("aria-label") || "イラスト");
  v.innerHTML = `<img src="${esc(img.getAttribute("src"))}" alt="${esc(card.getAttribute("aria-label") || "")}"><b>${esc(card.getAttribute("aria-label") || "")}</b><small>タップで閉じる</small>`;
  v.addEventListener("click", ev => { ev.stopPropagation(); v.remove(); });
  document.body.appendChild(v);
}
/* ---------- 押した手ごたえ（2026-11-24）----------
   対戦を始めるボタン：ボタンが沈み、押した所から光の輪がはじけ、「ガッ」と鳴って、ひと呼吸おいてから進む
   メニューの大きなボタン（金色のボタン・タイル）：沈んで光の輪だけ（すぐ進む） */
const Punch = {
  BIG: new Set(["cpuLevel", "cpuAgain", "prStart", "gateGo", "senStart", "senFight", "arenaSearch", "arenaNext", "onlCreate", "onlJoin", "tutorial", "rkGo", "choose", "towerGo", "ghostGo"]),
  busy: false,
  ring(el, e, big) {
    const r = el.getBoundingClientRect(), x = e && e.clientX ? e.clientX : r.left + r.width / 2, y = e && e.clientY ? e.clientY : r.top + r.height / 2;
    const d = document.createElement("i");
    d.className = "punch" + (big ? " big" : ""); d.style.left = `${x}px`; d.style.top = `${y}px`;
    document.body.appendChild(d); setTimeout(() => d.remove(), 700);
  },
  press(el, e, fn) {
    if (Motion.reduced || (typeof DATA_INFO !== "undefined" && DATA_INFO.draft && new URLSearchParams(location.search).has("sim"))) return fn();
    const act = el.dataset.act;
    if (this.BIG.has(act)) {
      if (this.busy) return;
      this.busy = true;
      try { el.animate([{ scale: 1, filter: "brightness(1)" }, { scale: .93, filter: "brightness(1.45)", offset: .35 }, { scale: .98, filter: "brightness(1.15)" }], { duration: 190, easing: "ease-out", fill: "forwards" }); } catch (x) {}
      this.ring(el, e, true); Sound.play("press");
      try { navigator.vibrate && navigator.vibrate(18); } catch (x) {}
      setTimeout(() => { this.busy = false; fn(); try { el.getAnimations().forEach(a => { if (a instanceof CSSAnimation) return; a.cancel(); }); } catch (x) {} }, 190);
      return;
    }
    if (el.matches(".btn.primary, .lvl, .hub-btn, .hub-hero, .bart, .pg-opt, .ar-go")) { try { el.animate([{ scale: 1 }, { scale: .96, offset: .4 }, { scale: 1 }], { duration: 240, easing: "ease-out" }); } catch (x) {} this.ring(el, e, false); }
    fn();
  }
};
document.addEventListener("click", e => {
  if (Date.now() < suppressClickUntil) { e.preventDefault(); return; }
  const zc = e.target.closest(".dmodal-card .card.has-art, #sheet .sheet-card .card.has-art");
  if (zc) { showArtView(zc); return; }
  const act = e.target.closest("[data-act]");
  if (act) { if (!act.disabled) Punch.press(act, e, () => handleAct(act.dataset.act, act)); return; }
  if (!S || S.over) return;
  if (Pick.pre) return;   // 選んでから使う画面の途中（盤面を見ている間）は、盤面を操作しない
  const myTurn = canAct();

  const h = e.target.closest("[data-hand]");
  if (h) { hidePreview(); ui = { sel: { kind: "hand", idx: +h.dataset.hand }, mode: null }; render(); return; }

  const c = e.target.closest("[data-uid]");
  if (c) {
    const uid = +c.dataset.uid, owner = +c.dataset.owner;
    if (myTurn && ui.mode === "attack" && owner === OP) {
      const tu = S.players[OP].field.find(x => x.uid === uid);
      if (tu && !canAttackUnit(ME, tu, selectedUnit())) { toast(hidden(tu) ? "隠密のキャラは攻撃できません" : "守護を持つキャラを先に攻撃してください"); return; }
      const a = ui.sel.uid; ui = { sel: null, mode: null }; doAttack(a, uid); return;
    }
    if (myTurn && ui.mode === "target") {
      const r = curRole();
      const tu = S.players[owner].field.find(x => x.uid === uid);
      if (r && tu && (r === "any" || owner === roleSide(ME, r))) {
        if (r === "enemy2" && ui.picked.enemy === uid) { toast("1体目とちがうキャラを選んでください"); return; }
        if (!roleAllows(ME, r, owner, tu, DEF[S.players[ME].hand[ui.sel.idx]])) { if (tu && !roleOK(tu, DEF[S.players[ME].hand[ui.sel.idx]], r)) { toast(roleNg(DEF[S.players[ME].hand[ui.sel.idx]], r)); return; } toast(hidden(tu) ? "隠密のキャラは対象に選べません" : "呪文耐性のキャラは対象に選べません"); return; }
        pickTarget(uid); return;
      }
      return;
    }
    const u = S.players[owner].field.find(x => x.uid === uid);
    if (myTurn && owner === ME && u && u.ready) { ui = { sel: { kind: "unit", owner, uid }, mode: "attack" }; render(); return; }
    ui = { sel: { kind: "unit", owner, uid }, mode: null }; render(); return;
  }

  const pl = e.target.closest("[data-player]");
  if (pl && myTurn && ui.mode === "target" && curRole() === "enemyF" && +pl.dataset.player === OP) { if (faceOK(DEF[S.players[ME].hand[ui.sel.idx]], ui.gear)) pickTarget("face"); else toast("歯車を使わないと、相手プレイヤーには当たりません"); return; }
  if (pl && myTurn && ui.mode === "attack" && +pl.dataset.player === OP && canAttackPlayer(ME, selectedUnit())) {
    const a = ui.sel.uid; ui = { sel: null, mode: null }; doAttack(a, "player");
  }
});

window.addEventListener("resize", () => { if (S && !(drag && drag.started)) render(); });

/* 図鑑の検索：入力のたびに絞り込む（文字入力中にカーソルが飛ばないよう、入力欄を戻す） */
// 日本語の入力（変換中）の途中で画面を作り直すと、スマホで文字が二重に入って打てなくなるので、変換が終わってから絞り込む（2026-11-16）
const clSearch = t => {
  if (CL.q === t.value) return;
  CL.q = t.value; const pos = t.selectionStart;
  showCardList();
  const n = document.getElementById("cl-q"); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch {} }
};
document.addEventListener("input", e => { if (e.target.id === "cl-q" && !e.isComposing && !IME.on) clSearch(e.target); });
document.addEventListener("compositionend", e => { if (e.target.id === "cl-q") setTimeout(() => clSearch(e.target), 0); });
document.addEventListener("keydown", e => { if (e.key === "Escape") document.querySelectorAll(".artview").forEach(v => v.remove()); });

/* ---- カードの光の動き（UR・レジェンド）を軽くする ----
   ・オプションでオフにできる（この端末だけ。html に nofx を付ける）
   ・一覧（カード一覧・デッキ編成・ショップ・パックの中身）では、画面に見えているカードだけ光らせる（vis）
   ・スクロールしている間は、すべて止める（scrolling。止まって 0.2 秒で戻る） */
const Fx = {
  on: (() => { try { return localStorage.getItem("kyokai-fx") !== "off"; } catch (e) { return true; } })(),
  apply() { document.documentElement.classList.toggle("nofx", !this.on); },
  toggle() { this.on = !this.on; try { localStorage.setItem("kyokai-fx", this.on ? "on" : "off"); } catch (e) {} this.apply(); }
};
Fx.apply();
(() => {
  const o = document.getElementById("overlay"); if (!o) return;
  let t = 0;
  o.addEventListener("scroll", () => {
    o.classList.add("scrolling"); clearTimeout(t);
    t = setTimeout(() => o.classList.remove("scrolling"), 200);
  }, { passive: true });
  if (!("IntersectionObserver" in window)) { document.documentElement.classList.add("noio"); return; }
  const io = new IntersectionObserver(es => es.forEach(e => e.target.classList.toggle("vis", e.isIntersecting)), { root: o, rootMargin: "120px 0px" });
  new MutationObserver(ms => {
    if (ms.some(m => m.target === o)) io.disconnect();   // 画面ごと作り直したら、前の一覧の見張りをやめる
    o.querySelectorAll(".dgrid > :not([data-io]), .pl-grid > :not([data-io])").forEach(el => { el.dataset.io = "1"; io.observe(el); });
  }).observe(o, { childList: true, subtree: true });
})();

/* 詳細の窓を左右にスワイプしても、前後のカードへ移れる */
(() => {
  let sx = 0, sy = 0, on = false;
  document.addEventListener("pointerdown", e => { on = !!e.target.closest(".dmodal-in") && !!document.querySelector(".dmodal .dm-nav"); sx = e.clientX; sy = e.clientY; }, true);
  document.addEventListener("pointerup", e => {
    if (!on) return; on = false;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const b = document.querySelector(`.dmodal .dm-nav.${dx < 0 ? "next" : "prev"}`);
    if (b) { blockClick(); handleAct(b.dataset.act, b); }
  }, true);
})();

/* ---------- 運営用アカウント：自分の持ち物を好きに変える（ホームの「運営」を押す） ---------- */
const OpsPanel = {
  F: [["gold", "G"], ["stones", "魔石"], ["tickets", "パック券"], ["srTickets", "SR以上確定パック券"], ["senTickets", "選定戦の無料挑戦チケット"], ["btk.hard", "挑戦状（上級）"], ["btk.ex", "挑戦状（超級）"], ["btk.kyoku", "挑戦状（極級）"], ["bossPity", "上級ボスの天井カウント"], ["bossPityEx", "超級ボスの天井カウント"], ["bossPityKy", "極級ボスの天井カウント"]],
  get(k) { const [a, b] = k.split("."); const d = Account.data || {}; return Math.max(0, Math.floor(+(b ? (d[a] || {})[b] : d[a]) || 0)); },
  set(k, v) { const [a, b] = k.split("."); v = Math.max(0, Math.min(99999999, Math.floor(+v || 0))); if (b) Account.data[a] = { ...(Account.data[a] || {}), [b]: v }; else Account.data[a] = v; },
  show(msg) {
    if (!adminOn() || !Account.data) return;
    const d = Account.data, flag = (k, l) => `<label class="ownchk"><input type="checkbox" data-opsf="${k}" ${k.includes(".") ? ((d[k.split(".")[0]] || {})[k.split(".")[1]] ? "checked" : "") : d[k] ? "checked" : ""}> ${l}</label>`;
    openOverlay(`<div class="panel wide">
      <div class="topbar"><button type="button" class="btn sm" data-act="back">← 戻る</button><b>運営：持ち物</b></div>
      <p class="hint">運営用アカウントだけの画面です。数字を変えて「保存」を押すと、このアカウントの持ち物になります（ほかのプレイヤーには関係ありません）。</p>
      ${msg ? `<p class="shopmsg" role="status">${esc(msg)}</p>` : ""}
      <div class="ops-grid">${this.F.map(([k, l]) => `<label class="ops-f"><span>${l}</span><input class="txt" type="number" min="0" inputmode="numeric" data-opsn="${k}" value="${this.get(k)}">
        <span class="ops-q">${[1000, 10000, 100000].map(n => `<button type="button" class="btn sm" data-ops="add" data-k="${k}" data-v="${k === "gold" || k === "stones" ? n : Math.max(1, n / 1000)}">+${(k === "gold" || k === "stones" ? n : Math.max(1, n / 1000)).toLocaleString()}</button>`).join("")}</span></label>`).join("")}</div>
      <div class="ops-flags">${flag("bossNext", "次の上級戦でネザルが乱入する")}${flag("bossNextEx", "次の超級戦で黄泉丸が乱入する")}${flag("charm.hard", "弱体の御札（上級）を持っている")}${flag("charm.ex", "弱体の御札（超級）を持っている")}${flag("bossNextKy", "次の極級戦でアルビオンが乱入する")}${flag("charm.kyoku", "弱体の御札（極級）を持っている")}</div>
      <div class="pre-btns"><button type="button" class="btn" data-ops="live">いま開いている人・アリーナのデッキを見る</button></div>
      <div class="pre-btns"><button type="button" class="btn primary" data-ops="save">保存</button><button type="button" class="btn" data-ops="clearInfo">情報屋で買った情報を未購入に戻す</button><button type="button" class="btn" data-ops="clearWeek">挑戦状の今週の購入数を0に</button></div>
    </div>`, "start", true);
  },
  save() {
    document.querySelectorAll("[data-opsn]").forEach(el => this.set(el.dataset.opsn, el.value));
    document.querySelectorAll("[data-opsf]").forEach(el => {
      const [a, b] = el.dataset.opsf.split(".");
      if (b) { const o = { ...(Account.data[a] || {}) }; if (el.checked) o[b] = true; else delete o[b]; Account.data[a] = o; }
      else if (el.checked) Account.data[a] = true; else delete Account.data[a];
    });
    Account.saveNow();
    this.show("保存しました。");
  }
};
/* 運営：いまアプリを開いている人（presence）と、アリーナで使われたデッキ（arena/d） */
const OpsLive = {
  off: null, pres: null, sid: null,
  W: { home: "ホーム", cpu: "CPU戦", sen: "選定戦", online: "友達と対戦", arena: "アリーナ" },
  show() {
    if (!adminOn()) return;
    const ses = typeof Arena !== "undefined" ? [...(Arena.current() ? [Arena.current()] : []), ...Arena.past()] : [];
    if (!this.sid && ses[0]) this.sid = ses[0].sid;
    openOverlay(`<div class="panel wide ops-live">
      <div class="topbar"><button type="button" class="btn sm" data-ops="open">← 戻る</button><b>運営：サーバー</b></div>
      <h3 class="ol-h">いまアプリを開いている人 <b id="ol-n">…</b></h3>
      <div id="ol-pres" class="ol-pres"><p class="hint">読み込み中…</p></div>
      <p class="hint">アプリを閉じる・通信が切れると、数十秒〜数分で消えます。</p>
      <h3 class="ol-h">アリーナで使われたデッキ</h3>
      <div class="seg ol-ses">${ses.map(x => `<button type="button" data-ops="olSes" data-v="${esc(x.sid)}" aria-pressed="${x.sid === this.sid}">${x.test ? "テスト" : `${Arena.dayLabel(x.start)} ${Arena.hm(x.start)}`}<small>${esc(ARENA_RULES[x.rule] ? ARENA_RULES[x.rule].name : "")}</small></button>`).join("")}</div>
      <div id="ol-decks" class="ol-decks"><p class="hint">読み込み中…</p></div>
    </div>`, "start", true);
    this.watch(); this.loadDecks();
  },
  watch() {
    if (this.off) { try { this.off(); } catch (e) {} this.off = null; }
    Net.init().then(() => { this.off = Net.on("presence", v => { if (!document.getElementById("ol-pres")) { if (this.off) { this.off(); this.off = null; } return; } this.pres = v || {}; this.paint(); }); })
      .catch(() => { const el = document.getElementById("ol-pres"); if (el) el.innerHTML = `<p class="hint">サーバーに接続できませんでした。</p>`; });
  },
  paint() {
    const el = document.getElementById("ol-pres"), nEl = document.getElementById("ol-n"); if (!el) return;
    const now = Date.now(), L = Object.values(this.pres || {}).filter(x => x && now - (x.at || 0) < 15 * 60e3).sort((a, b) => (b.at || 0) - (a.at || 0));
    if (nEl) nEl.textContent = `${L.length}人`;
    const cnt = {}; L.forEach(x => { cnt[x.w] = (cnt[x.w] || 0) + 1; });
    el.innerHTML = L.length ? `<div class="rchips">${Object.entries(cnt).map(([w, n]) => `<span class="rchip">${esc(this.W[w] || w)} ${n}人</span>`).join("")}</div>
      <ul class="ol-list">${L.map(x => `<li><b>${esc(x.n || "？")}</b><span>${esc(this.W[x.w] || x.w || "")}</span></li>`).join("")}</ul>` : `<p class="hint">いまは誰もいません。</p>`;
  },
  async loadDecks() {
    const el = document.getElementById("ol-decks"); if (!el || !this.sid) { if (el) el.innerHTML = `<p class="hint">まだ回がありません。</p>`; return; }
    let v; try { await Net.init(); v = await Net.get(`arena/d/${this.sid}`); } catch (e) { el.innerHTML = `<p class="hint">読み込めませんでした（サーバーのルールの更新がまだかもしれません）。</p>`; return; }
    // 人ごと・デッキごとにまとめる（同じ中身なら1つ）
    const rows = {};
    Object.entries(v || {}).forEach(([uid, games]) => Object.values(games || {}).forEach(g => {
      const key = uid + "|" + Object.keys(g.c || {}).sort().map(id => id + g.c[id]).join(",");
      const r = rows[key] || (rows[key] = { n: g.n, dk: g.dk, c: g.c || {}, w: 0, l: 0, d: 0, ops: [] });
      r[g.res === "win" ? "w" : g.res === "lose" ? "l" : "d"]++; if (g.op) r.ops.push(`${g.op}${g.res === "win" ? "○" : g.res === "lose" ? "●" : "△"}`);
    }));
    const L = Object.values(rows).sort((a, b) => b.w - a.w || a.l - b.l);
    el.innerHTML = L.length ? L.map(r => { const ids = Object.keys(r.c).filter(id => DEF[id]).sort((a, b) => DEF[a].cost - DEF[b].cost || a.localeCompare(b));
      return `<details class="ol-deck"><summary><b>${esc(r.n || "？")}</b><span>${r.w}勝${r.l}敗${r.d ? `${r.d}分` : ""}</span><small>${esc(r.dk || "")}</small></summary>
        <p class="ol-vs">${esc(r.ops.join("　"))}</p>
        <ul>${ids.map(id => `<li><i>${DEF[id].cost}</i>${esc(DEF[id].name)}<em>×${r.c[id]}</em></li>`).join("")}</ul></details>`; }).join("")
      : `<p class="hint">この回のデッキの記録はありません（記録は 11-24 の更新から）。</p>`;
  }
};
document.addEventListener("click", e => {
  const el = e.target.closest && e.target.closest("[data-ops]"); if (!el || !adminOn()) return;
  e.preventDefault(); e.stopPropagation();
  const k = el.dataset.ops;
  if (k === "open") OpsPanel.show();
  else if (k === "live") OpsLive.show();
  else if (k === "olSes") { OpsLive.sid = el.dataset.v; document.querySelectorAll('[data-ops="olSes"]').forEach(b => b.setAttribute("aria-pressed", b === el)); const d = document.getElementById("ol-decks"); if (d) d.innerHTML = `<p class="hint">読み込み中…</p>`; OpsLive.loadDecks(); }
  else if (k === "add") { const inp = document.querySelector(`[data-opsn="${el.dataset.k}"]`); if (inp) inp.value = Math.max(0, Math.floor(+inp.value || 0)) + (+el.dataset.v || 0); }
  else if (k === "save") OpsPanel.save();
  else if (k === "clearInfo") { Account.data.infoBuy = {}; Account.saveNow(); OpsPanel.show("情報屋で買った情報を、未購入に戻しました。"); }
  else if (k === "clearWeek") { delete Account.data.btkWeek; Account.saveNow(); OpsPanel.show("挑戦状の今週の購入数を0にしました。"); }
}, true);
