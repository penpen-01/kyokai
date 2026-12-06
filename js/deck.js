/* =========================================================
   デッキ編成
   ・デッキはアカウントに保存（試遊モードのときだけ、この端末に保存）
   ・入れられる枚数は「所持数」と「1デッキの投入上限」の少ないほう
   ・ベータ中（SAMPLE_DECKS）は、所持に関係なく全カードで組める「サンプルデッキ」も作れる
   ・操作：一覧のカードをタップで1枚追加、デッキの中のカードをタップで1枚減らす、長押しで詳細
   ・持っていないカードも入れて保存できる（目指すデッキ）。イラストは隠れたまま。全部そろうまで対戦には使えない
   ========================================================= */

const DECKS_KEY = "kyokai-decks-v1";
const DECK_SEL_KEY = "kyokai-deck-sel";
/* カードの絞り込み（デッキ編成・カード一覧で共通）。どの項目も複数選べる。同じ項目の中は「どれか」、項目どうしは「かつ」
   例：世界［神話・幻想］× コスト［2・5］→ 神話か幻想の、2コストか5コストのカード */
const CardFilter = {
  KEYS: ["fav", "type", "world", "cost", "rarity", "pack"],
  COSTS: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"],   // 10 は「10以上」
  empty() { return { fav: [], type: [], world: [], cost: [], rarity: [], pack: [] }; },
  costKey(c) { return String(Math.min(10, Math.max(0, c.cost | 0))); },
  packKey(c) { return c.boss ? "boss" : c.shop ? "shop" : String(c.set || "1"); },
  packs(cards) {   // 今見えているカードがある弾だけ（まだ開放していない弾は出さない）
    const keys = [...new Set(cards.map(c => this.packKey(c)))];
    const label = k => { if (k === "boss") return "ボス限定"; if (k === "shop") return "ショップ限定";
      const p = (typeof PACKS !== "undefined" ? PACKS : []).find(x => String(x.set || (x.id === "pack1" ? "1" : "")) === k);
      return p ? p.name : `第${k}弾`; };
    const order = k => k === "boss" ? "zz" : k === "shop" ? "zy" : k;
    return keys.sort((a, b) => order(a).localeCompare(order(b))).map(k => [k, label(k)]);
  },
  match(c, f) {
    const has = (k, v) => !f[k] || !f[k].length || f[k].includes(v);
    // お気に入り：選んだ番号のどれかに入っているカード（y＝1。11-30 に3つに分けた）
    return (!(f.fav && f.fav.length) || f.fav.some(v => Account.isFav(c.id, v === "y" ? 1 : +v))) && has("type", c.type) && has("world", c.world) && has("cost", this.costKey(c)) && has("rarity", c.rarity) && has("pack", this.packKey(c));
  },
  toggle(f, k, v) {
    if (!Array.isArray(f[k])) f[k] = [];
    if (v === "all") f[k] = [];
    else f[k] = f[k].includes(v) ? f[k].filter(x => x !== v) : [...f[k], v];
  },
  count(f, skip = []) { return this.KEYS.filter(k => !skip.includes(k) && f[k] && f[k].length).length; },
  /* 選んだ条件を短い言葉に */
  words(f, skip = []) {
    const w = [];
    const lab = { fav: v => Account.favName(v === "y" ? 1 : +v), type: v => TYPES[v], world: v => WORLDS[v], cost: v => v === "10" ? "10+" : v, rarity: v => RARITY_SHORT[v],
      pack: v => (this.packs(CARDS).find(x => x[0] === v) || [v, v])[1] };
    this.KEYS.forEach(k => { if (skip.includes(k) || !f[k] || !f[k].length) return;
      const s = f[k].map(lab[k]).join("・"); w.push(k === "cost" ? `コスト${s}` : s); });
    return w;
  },
  /* 1段分（12-04 作り直し）：見出し＋その段の「解除」、ボタンは中身に合わせて作り分ける。
     何も選ばなければ全部が出る（前の「すべて」のボタンはやめた）。押すと act に data-k / data-v（v="all" はその段を解除） */
  IC: {
    char: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5 5.5 6v5.2c0 4 2.8 7.4 6.5 9.3 3.7-1.9 6.5-5.3 6.5-9.3V6z"/><path d="M9 11.5l2.2 2.2L15.5 9"/></svg>`,
    spell: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z"/><path d="M18.5 15.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/></svg>`,
    star: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.8z"/></svg>`
  },
  row(f, k, label, opts, act) {
    const sel = f[k] || [];
    const chip = (v, t) => {
      const on = sel.includes(v), A = `type="button" data-act="${act}" data-k="${k}" data-v="${esc(v)}" aria-pressed="${on}"`;
      if (k === "cost") return `<button ${A} class="cf-gem">${esc(t)}</button>`;
      if (k === "world") return `<button ${A} class="cf-chip w-${esc(v)}"><i class="cf-wg">${esc(String(t).slice(0, 1))}</i>${esc(t)}</button>`;
      if (k === "rarity") return `<button ${A} class="cf-chip cf-rar r-${esc(v)}"><i class="cf-rt">${esc(t)}</i><span>${esc(RARITY[v] || t)}</span></button>`;
      if (k === "type") return `<button ${A} class="cf-chip cf-type">${this.IC[v] || ""}${esc(t)}</button>`;
      if (k === "fav") return `<button ${A} class="cf-chip cf-fav">${this.IC.star}${esc(t)}</button>`;
      return `<button ${A} class="cf-chip">${esc(t)}</button>`;
    };
    return `<section class="cf-sec cf-s-${k}">
      <div class="cf-h"><b>${label}</b>${sel.length ? `<button type="button" class="cf-clear" data-act="${act}" data-k="${k}" data-v="all">解除</button>` : ""}</div>
      <div class="cf-chips">${opts.map(([v, t]) => chip(v, t)).join("")}</div>
    </section>`;
  },
  rowsHTML(f, act, cards, skip = []) {
    const rows = [
      ...(Account.data && Account.status !== "free" ? [["fav", "お気に入り", [["y", 1], ["2", 2], ["3", 3]].map(([v, g]) => [v, `${g}${(Account.data.favNames || [])[g - 1] ? " " + Account.favName(g) : ""}`])]] : []),
      ["type", "種類", Object.entries(TYPES)],
      ["world", "世界", Object.entries(WORLDS)],
      ["cost", "コスト", this.COSTS.map(v => [v, v === "10" ? "10+" : v])],
      ["rarity", "レア", Object.keys(RARITY).map(k => [k, RARITY_SHORT[k]])],
      ["pack", "弾", this.packs(cards)]
    ];
    return `<p class="cf-note">同じ段で2つ以上選ぶと、どれかに当てはまるカードが出ます。何も選ばなければ全部出ます。</p>` + rows.filter(r => !skip.includes(r[0])).map(r => this.row(f, r[0], r[1], r[2], act) + (r[0] === "fav" ? `<button type="button" class="fav-rename" data-act="favNames">お気に入りの名前を変える</button>` : "")).join("");
  }
};

/* お気に入りの名前を変える窓（11-30）。どの画面の上にも出す */
const FavNames = {
  show() {
    this.close();
    const el = document.createElement("div");
    el.className = "dmodal favnames"; el.dataset.act = "favNamesClose";
    el.innerHTML = `<div class="dmodal-in" role="dialog" aria-label="お気に入りの名前" data-act="noop">
      <b class="dm-name">お気に入りの名前</b>
      <p class="hint">10文字まで。空にすると「お気に入り1」などに戻ります。</p>
      ${[1, 2, 3].map(g => `<label class="fn-row"><i class="fn-star f${g}">★<small>${g}</small></i><input class="otxt" id="fn-${g}" maxlength="10" value="${esc(((Account.data && Account.data.favNames) || [])[g - 1] || "")}" placeholder="お気に入り${g}" autocomplete="off"></label>`).join("")}
      <div class="pre-btns"><button type="button" class="btn primary" data-act="favNamesSave">決定</button><button type="button" class="btn" data-act="favNamesClose">やめる</button></div>
    </div>`;
    document.body.appendChild(el);
  },
  close() { document.querySelectorAll(".dmodal.favnames").forEach(x => x.remove()); },
  save() {
    if (!Account.data) return this.close();
    Account.data.favNames = [1, 2, 3].map(g => String((document.getElementById("fn-" + g) || {}).value || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 10));
    Account.save(); this.close(); Sound.play("click"); toast("お気に入りの名前を変えました");
    // 開いている画面の表示をそろえる（絞り込みの★・カードの詳細の★）
    document.querySelectorAll('[data-k="fav"][data-v]').forEach(b => { if (b.dataset.v === "all") return; const g = b.dataset.v === "y" ? 1 : +b.dataset.v; b.textContent = `★${g}${Account.data.favNames[g - 1] ? " " + Account.favName(g) : ""}`; });
    document.querySelectorAll(".favbtn[data-g]").forEach(b => { const n = Account.favName(+b.dataset.g); b.title = n; });
  }
};

const Decks = {
  editing: null,     // 編集中のデッキ（コピー）
  viewing: null,     // 閲覧中のデッキid
  detail: null,      // 詳細を開いているカードid
  filter: { ...CardFilter.empty(), owned: false, q: "" },

  free() { return Account.status === "free"; },
  sampleOK() { return !!CONFIG.SAMPLE_DECKS; },
  /* サンプルデッキが使えるのは、練習対戦と友達との対戦（1日 SAMPLE_ONLINE_DAY 回まで）だけ */
  today() { return new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }); },
  sampleLeft() {
    const lim = CONFIG.SAMPLE_ONLINE_DAY ?? 3, sd = Account.data && Account.data.sampleDay;
    return Math.max(0, lim - (sd && sd.d === this.today() ? sd.n : 0));
  },
  useSample() {
    if (!Account.data) return;
    const t = this.today(), sd = Account.data.sampleDay;
    Account.data.sampleDay = { d: t, n: (sd && sd.d === t ? sd.n : 0) + 1 };
    Account.saveNow();
  },
  /* このデッキは所持数を気にせず組めるか */
  unbound(deck) { return this.free() || !!(deck && deck.free && this.sampleOK()); },
  mine() {
    if (this.free()) {
      try { const v = JSON.parse(localStorage.getItem(DECKS_KEY)); return Array.isArray(v) ? v.map(d => ({ ...d, cards: cleanDeckCards(d.cards) })) : []; }
      catch { return []; }
    }
    return Account.decks().map(d => ({ ...d, cards: { ...d.cards } }));
  },
  /* 初心者クエストの贈り物：デッキをマイデッキに足す（枠がいっぱいでも足す） */
  /* 新しいデッキの ID。今あるデッキと絶対にかぶらないようにする（時刻＋乱数、かぶったら作り直す） */
  newId(prefix) {
    const used = new Set(this.mine().map(x => x.id));
    let id; do { id = prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); } while (used.has(id));
    return id;
  },
  addGiftDeck(d) {
    const list = this.mine().slice();
    const id = this.newId("g");
    list.push({ id, name: d.name, cards: { ...d.cards }, ...(d.key ? { key: d.key } : {}) });
    this.saveMine(list);
    if (!this.isValid(this.selected())) this.select(id);
  },
  saveMine(list) {
    if (this.free()) { try { localStorage.setItem(DECKS_KEY, JSON.stringify(list)); return true; } catch { return false; } }
    if (Account.status === "none") return false;
    return Account.setDecks(list);
  },
  /* 作れるデッキの数の上限。いっぱいなら知らせて true を返す（新しく作るときだけ使う） */
  /* 作れる数：基本の数＋ショップで増やした枠（サンプルは増えない） */
  max(kind) { return (CONFIG.DECK_MAX || 10) + (kind === "sample" ? 0 : Account.deckSlots || 0); },
  full(kind) {
    kind = kind === true ? "sample" : kind || "mine";
    const n = this.mine().filter(d => this.kindOf(d) === kind).length, max = this.max(kind);
    if (n < max) return false;
    toast(`${{ sample: "サンプルデッキ", world: "限定構築のデッキ" }[kind] || "デッキ"}は${max}個までです。いらないデッキを消すか、ショップでデッキ枠を増やしてください`);
    return true;
  },
  /* 保存できない理由。30枚に足りないのは「未完成」として保存できる（対戦には使えない） */
  saveProblems(deck) {
    const n = deckCount(deck), size = CONFIG.DECK_SIZE;
    return this.problems(deck).filter(p => !(n < size && p.startsWith(`${size}枚ちょうど`)) && !p.startsWith(MISSING_PREFIX));
  },
  /* デッキの状態の一文。30枚に足りないときは「未完成」と伝える */
  probText(deck, all) {
    const pr = this.problems(deck), n = deckCount(deck), size = CONFIG.DECK_SIZE;
    if (!pr.length) return "";
    if (n < size && pr.length === 1) return `未完成：あと${size - n}枚。${size}枚そろうと対戦に使えます`;
    if (n < size) return [`未完成：あと${size - n}枚`, ...pr.filter(p => !p.startsWith(`${size}枚ちょうど`))].map(esc).join(all ? "<br>" : "／");
    return all ? pr.map(esc).join("<br>") : esc(pr[0]);
  },
  wantCount(deck) { return Object.values((deck && deck.want) || {}).reduce((a, b) => a + b, 0); },
  /* まだ持っていないカードの一覧（タイル） */
  wantHTML(deck, editable) {
    const w = Object.entries((deck && deck.want) || {}).filter(([id, n]) => n > 0 && DEF[id]);
    if (!w.length) return "";
    return `<h3 class="sec">まだ持っていないカード <small class="hint">${editable ? "手に入れたら、タップでデッキに入れられます" : "手に入れると、このデッキに入れられます"}</small></h3>
      <div class="dstrips want">${w.map(([id, n]) => {
        const c = DEF[id], can = editable && this.maxFor(c, deck) > (deck.cards[id] || 0);
        return this.stripHTML(c, n, editable ? "deckWantAdd" : "deckDetail", false, can ? "can" : "notown");
      }).join("")}</div>`;
  },
  find(id) { return this.mine().find(d => d.id === id) || (this.free() ? PRESETS.find(d => d.id === id) : null) || null; },
  owned(id) { return Account.owned(id); },
  problems(deck) {
    const pr = deckProblems(deck, DEF, CONFIG, this.unbound(deck) ? null : id => this.owned(id));
    // 限定構築（世界限定）のデッキ：30枚すべて決めた世界のカード
    return pr;
  },
  // 限定構築はやめた（2026-11-29 オーナー）。前に作った限定構築のデッキも、ふつうのマイデッキとして扱う（データは書き換えない）
  isWorld(deck) { return false; },
  /* 限定構築のデッキか（縛りのあるルール用の別枠。世界限定 world と、縛りなし ltd） */
  isLtd(deck) { return false; },
  fmtOf(deck) { return {}; },
  kindOf(d) { return d.free ? "sample" : this.isLtd(d) ? "world" : "mine"; },
  isValid(deck) { return !!deck && this.problems(deck).length === 0; },
  // 入れられる枚数：持っていないカードも上限まで入れられる（保存はできる・対戦には使えない）
  maxFor(c, deck) { return cardLimit(c, CONFIG, deck); },
  missing(deck) { return this.unbound(deck) ? 0 : deckMissing(deck, id => this.owned(id)); },

  selectedId() { try { return localStorage.getItem(DECK_SEL_KEY); } catch { return null; } },
  select(id) { try { localStorage.setItem(DECK_SEL_KEY, id); } catch {} },
  selected() {
    // 限定構築のデッキは、ふつうの対戦（CPU戦・オンライン）では使わない。縛りのある対戦で、その場で選ぶ
    const d = this.find(this.selectedId());
    if (d && !this.isLtd(d)) return d;
    const mine = this.mine().filter(x => !this.isLtd(x));
    return mine.find(x => this.isValid(x)) || mine[0] || (this.free() ? PRESETS.find(p => this.isValid(p)) : null) || null;
  },
  readyDeck(onFail) {
    const d = this.selected();
    if (!d) { onFail("デッキがありません。デッキ編成で作ってください。"); return null; }
    const pr = this.problems(d);
    if (pr.length) { onFail(`「${d.name}」はまだ使えません：${pr[0]}`); return null; }
    // sample：サンプルデッキ（所持に関係なく組んだデッキ）。勝ってもGはもらえない
    const icon = Account.icon();
    const title = typeof Titles !== "undefined" ? Titles.curName() : "";
    return { name: d.name, cards: { ...d.cards }, ...(d.free && this.sampleOK() ? { sample: true } : {}), ...(icon ? { icon } : {}), ...(d.key ? { key: d.key } : {}), ...(title ? { title } : {}), ...(typeof Skins !== "undefined" ? Skins.deckLook(d.cards) : {}) };
  },
  randomPreset(level) {
    const ok0 = PRESETS.filter(p => !hiddenDeck(p) && deckProblems(p, DEF, CONFIG).length === 0);
    let ok = ok0.filter(p => !level || p.level === level);
    if (!ok.length) ok = ok0;
    return ok.length ? ok[Math.floor(Math.random() * ok.length)] : null;
  },

  /* 並べるときの順番（コスト→名前） */
  sorted(cards) {
    return Object.entries(cards).map(([id, n]) => ({ c: DEF[id], id, n }))
      .sort((a, b) => (a.c ? a.c.cost : 99) - (b.c ? b.c.cost : 99) || (a.c && b.c ? a.c.name.localeCompare(b.c.name, "ja") : 0));
  },
  curveHTML(cards) {
    const curve = Array(9).fill(0);
    let chars = 0, total = 0;
    this.sorted(cards).forEach(({ c, n }) => { if (c) { curve[Math.min(8, c.cost)] += n; if (c.type === "char") chars += n; } total += n; });
    const max = Math.max(1, ...curve);
    return `<div class="dsum">
      <div class="dcurve">${curve.map((k, i) => `<div><span class="n">${k || ""}</span><span class="fill" style="height:${(k / max) * 40}px"></span><span class="c">${i === 8 ? "8+" : i}</span></div>`).join("")}</div>
      <div class="dsplit">キャラ <b>${chars}</b> ・ 魔法 <b>${total - chars}</b></div>
    </div>`;
  },
  /* まだ持っていないカードはイラストを隠す（サンプルデッキ・試遊では隠さない） */
  hideArt(c, deck) {
    return ["ready", "offline"].includes(Account.status) && !this.unbound(deck) && Account.owned(c.id) <= 0;
  },
  /* カードのタイル。枚数などの札はカードに重ねず、下の1行に並べる */
  tileHTML(c, badge, cls = "", act = "deckDetail", hidden = false) {
    return `<button type="button" class="dtile ${cls}" data-act="${act}" data-id="${esc(c.id)}" aria-label="${esc(c.name)}">
      ${cardHTML(c, { static: true, hidden })}<span class="dmeta">${badge}</span></button>`;
  },
  /* デッキの中身の1行（コスト・名前・絵の帯・枚数）。重ならず、名前がはっきり読める */
  stripHTML(c, n, act, hidden = false, cls = "", miss = 0) {
    const art = c.art && !hidden ? `style="background-image:url('${esc(artOf(c))}')"` : "";   // パラレルの絵も
    return `<button type="button" class="dstrip w-${esc(c.world)} r-${esc(c.rarity || "common")} ${cls}" data-act="${act}" data-id="${esc(c.id)}" aria-label="${esc(c.name)} ${n}枚">
      <span class="ds-cost">${c.cost}</span><span class="ds-art" ${art}></span>
      <span class="ds-name">${esc(c.name)}${c.type === "spell" ? `<small>魔法</small>` : `<small>${c.atk}/${c.hp}</small>`}</span>
      <span class="ds-n">×${n}${miss ? `<small>未所持${miss}</small>` : ""}</span></button>`;
  },
  stripsHTML(cards, act, deck) {
    const list = this.sorted(cards), unb = this.unbound(deck);
    return list.length ? `<div class="dstrips">${list.map(({ c, n, id }) => c
      ? this.stripHTML(c, n, act, this.hideArt(c, deck), !unb && n > this.owned(id) ? "short" : "", !unb && n > this.owned(id) ? n - this.owned(id) : 0)
      : `<button type="button" class="dstrip missing" data-act="${act === "deckTapDec" ? "deckDec" : "noop"}" data-id="${esc(id)}"><span class="ds-cost">？</span><span class="ds-name">今は使えないカード</span><span class="ds-n">×${n}</span></button>`).join("")}</div>` : "";
  },
  /* デッキの代表カード：自分で選んだカード（deck.key）。選んでいなければレア度・コストの高い、絵のあるカード */
  //   自分のデッキ（level のないもの）なら、パラレル・別イラストの絵にして返す（11-30）。CPU 用のデッキは元の絵
  keyCard(deck) {
    const R = RARITY_ORDER;
    const look = c => c && !deck.level && artOf(c) !== c.art ? { ...c, art: artOf(c) } : c;
    const k = deck.key && DEF[deck.key];
    if (k && k.art && ((deck.cards[k.id] || 0) + ((deck.want || {})[k.id] || 0)) > 0 && !this.hideArt(k, deck)) return look(k);
    return look(this.sorted(deck.cards).map(x => x.c).filter(c => c && c.art && !this.hideArt(c, deck))
      .sort((a, b) => R.indexOf(b.rarity) - R.indexOf(a.rarity) || b.cost - a.cost)[0] || null);
  },
  worldBar(deck) {
    const n = { myth: 0, fan: 0, mech: 0 }; let t = 0;
    this.sorted(deck.cards).forEach(({ c, n: k }) => { if (c) { n[c.world] += k; t += k; } });
    return t ? `<span class="dworlds" aria-label="${Object.keys(n).map(w => `${WORLDS[w]}${n[w]}枚`).join("・")}">${Object.keys(n).filter(w => n[w]).map(w => `<i class="w-${w}" style="flex:${n[w]}"></i>`).join("")}</span>` : "";
  },
  topbar(title, backAct, extra = "") {
    return `<div class="topbar"><button type="button" class="btn sm" data-act="${backAct}">← 戻る</button><b>${title}</b>${extra}</div>`;
  },

  /* ---------- 一覧 ----------
     「マイデッキ」「サンプル」（「CPU用」）をタブで分ける。デッキは絵の大きい札で2列に並べる。
     札を長押しすると持ち上がり、指でずらして順番を入れ替えられる（離すと保存） */
  listTab: "mine",
  deckTileHTML(d, sel, movable) {
    const pr = this.problems(d), n = deckCount(d), size = CONFIG.DECK_SIZE;
    const using = sel && sel.id === d.id, key = this.keyCard(d);
    const miss = this.missing(d);
    const st = n < size ? `<span class="dbt-st wip">未完成 ${n}/${size}</span>`
      : miss && pr.length === 1 ? `<span class="dbt-st miss">未所持 ${miss}枚</span>`
      : pr.length ? `<span class="dbt-st bad" title="${esc(pr[0])}">⚠ 使えない</span>` : `<span class="dbt-st ok">${n}/${size}</span>`;
    return `<div class="dbt ${using ? "using" : ""}" ${movable ? `data-deck="${esc(d.id)}"` : ""}>
      <button type="button" class="dbt-open" data-act="${this.sortMode ? "noop" : "deckMenu"}" data-id="${esc(d.id)}" aria-label="${esc(d.name)}${using ? "（使用中）" : ""}">
        ${this.sortMode && movable ? `<span class="dbt-grip" aria-hidden="true">⠿</span>` : ""}
        <span class="dbt-art" ${key ? `style="background-image:url('${esc(key.art)}')"` : ""}></span>
        ${using ? `<span class="dbt-using">使用中</span>` : ""}
        ${st}
        <span class="dbt-foot">${this.isWorld(d) ? `<small class="wtag w-${d.world}">限定・${WORLDS[d.world]}</small>` : this.isLtd(d) ? `<small class="wtag w-ltd">限定・縛りなし</small>` : ""}<b class="dbt-name">${esc(d.name)}</b>${this.worldBar(d)}</span>
      </button>
    </div>`;
  },
  showList(msg) {
    this.editing = null; this.viewing = null; this.detail = null; this.codeFor = null;
    const sel = this.selected(), all = this.mine();
    const samp = this.sampleOK() && !this.free();
    if (this.listTab === "sample" && !samp) this.listTab = "mine";
    if (this.listTab === "cpu" && !this.free()) this.listTab = "mine";
    if (this.listTab === "world") this.listTab = "mine";
    const tab = this.listTab;
    const list = tab === "cpu" ? PRESETS : all.filter(d => this.kindOf(d) === tab);
    const tabBtn = (v, label, n) => `<button type="button" role="tab" data-act="deckListTab" data-v="${v}" aria-pressed="${tab === v}">${label}${n != null ? ` <small>${n}</small>` : ""}</button>`;
    if (tab === "cpu" || list.length < 2) this.sortMode = false;
    // 上の帯（スクロールしても残す）：作る・コードから作る・並び替え（12-04 オーナー）
    const acts = tab === "cpu" ? "" : this.sortMode
      ? `<div class="dl-acts sorting"><span class="dl-sorthint">少し押さえてから動かすと並び替えられます（離すと保存）</span><button type="button" class="btn sm primary" data-act="deckSortDone">完了</button></div>`
      : `<div class="dl-acts">
          <button type="button" class="dl-act main" data-act="${{ sample: "deckNewSample", world: "deckNewWorld" }[tab] || "deckNew"}">${DL_IC.new}<span>新しく作る</span></button>
          <button type="button" class="dl-act" data-act="deckImport">${DL_IC.code}<span>コードで作成</span></button>
          ${tab === "sample" ? `<button type="button" class="dl-act" data-act="deckPresets">${DL_IC.cpu}<span>CPUから作成</span></button>` : ""}
        </div>`;
    // 並び替えは見出しの行の右に小さく（12-04 オーナー：上のボタンが大きくて、デッキの見える所が狭い）
    const sortBtn = tab === "cpu" || this.sortMode ? "" : `<button type="button" class="dl-sortbtn" data-act="deckSort" ${list.length < 2 ? "disabled" : ""} aria-label="並び替え">${DL_IC.sort}<span>並び替え</span></button>`;
    openOverlay(`<div class="panel wide nv-on nv-t-decks">
      <div class="dl-head">
      ${this.topbar("デッキ編成", "deckBack", sortBtn + helpBtn("デッキ編成", `${tab === "world" ? "限定構築は、開放戦などの縛りがあるルール用のデッキです。作るときに縛りを選びます（あとから変えられません）。"
        : tab === "sample" ? `サンプルデッキは、持っていないカードも含めて、すべてのカードで組めます。勝ってもGはもらえません。<br>使える場所：練習対戦と、友達との対戦（1日${CONFIG.SAMPLE_ONLINE_DAY ?? 3}回まで）${CONFIG.SAMPLE_CPU ? "、CPU戦" : ""}。`
        : `デッキは${CONFIG.DECK_SIZE}枚、同じカードは${CONFIG.COPY_MAX}枚まで。持っていないカードも入れて保存できます（そろうまで対戦には使えません）。`}<br>デッキを押すと、使う・編集・中身を見る・複製・デッキコードのメニューが出ます。<br>デッキを長押しすると、そのデッキを使います。<br>順番は、上の「並び替え」から入れ替えられます。<br>マイデッキ・サンプルは、下のボタンか、一覧を横に払って切り替えます。`))}
      ${acts}
      </div>
      ${msg ? `<p class="onl-msg">${esc(msg)}</p>` : ""}
      ${true ? `<div class="seg wide dl-tabs" role="tablist">
        ${tabBtn("mine", this.free() ? "自分のデッキ" : "マイデッキ", `${all.filter(d => this.kindOf(d) === "mine").length}/${this.max("mine")}`)}
        ${samp ? tabBtn("sample", "サンプル", `${all.filter(d => d.free).length}/${CONFIG.DECK_MAX}`) : ""}
        ${this.free() ? tabBtn("cpu", "CPU用") : ""}
      </div>` : ""}
      <div class="dbgrid ${this.sortMode ? "sortmode" : ""}" id="dbgrid" data-tab="${tab}">${list.map(d => this.deckTileHTML(d, sel, tab !== "cpu")).join("")}</div>
      ${list.length ? "" : `<p class="hint dl-empty">まだデッキがありません。上の「新しく作る」から作れます。</p>`}
      ${tab === "sample" ? `<p class="hint dl-note">サンプルデッキは、持っていないカードも含めてすべてのカードで組めます。勝ってもGはもらえません。使える場所：練習対戦、友達との対戦（今日あと${this.sampleLeft()}回）${CONFIG.SAMPLE_CPU ? "、CPU戦" : ""}。</p>` : ""}
    </div>`, "start", true);
    this.bindTabSwipe();
    if (typeof Tour !== "undefined") Tour.maybe("decks");
  },
  /* デッキ一覧：横にさっと払うと、マイデッキ・限定構築・サンプルのタブを切り替える（パックの選択と同じ感覚） */
  bindTabSwipe() {
    const pn = document.querySelector("#overlay .panel"); if (!pn) return;
    const tabs = [...pn.querySelectorAll('[data-act="deckListTab"]')].map(b => b.dataset.v); if (tabs.length < 2) return;
    let st = null;
    pn.addEventListener("pointerdown", e => { if (e.target.closest("input,textarea,select")) return; st = { x: e.clientX, y: e.clientY, t: Date.now() }; });
    pn.addEventListener("pointerup", e => {
      if (!st) return; const dx = e.clientX - st.x, dy = e.clientY - st.y, dt = Date.now() - st.t; st = null;
      if (dt > 600 || Math.abs(dx) < 70 || Math.abs(dy) > 50 || document.querySelector(".dbt.lift") || this.sortMode) return;
      const i = tabs.indexOf(this.listTab || "mine"), j = i + (dx < 0 ? 1 : -1);
      if (j < 0 || j >= tabs.length) return;
      suppressClickUntil = Date.now() + 350;
      this.listTab = tabs[j]; Sound.play("click"); this.showList();
    });
  },
  /* 並び替えたあとの順番を保存する（同じタブのデッキだけを、画面の並びのとおりにする） */
  saveOrder(ids) {
    // 前は「サンプルかどうか」だけで同じタブとみなしていたので、マイデッキを並び替えると限定構築のデッキの場所にも
    // マイデッキが入り、限定構築のデッキが消えて、マイデッキが2つになっていた（2026-11-20 オーナー報告）。
    // 今は、タブの種類（mine / world / sample）で同じものだけを並べ替え、数が合わないときは何もしない
    const list = this.mine(), tab = this.listTab || "mine";
    const same = list.filter(d => this.kindOf(d) === tab);
    const moved = ids.map(id => same.find(d => d.id === id)).filter(Boolean);
    if (moved.length !== same.length || new Set(moved.map(d => d.id)).size !== moved.length) return;
    let k = 0;
    const next = list.map(d => (this.kindOf(d) === tab ? moved[k++] : d));
    if (next.length !== list.length || new Set(next.map(d => d.id)).size !== next.length) return;
    if (!this.saveMine(next)) toast("保存できませんでした（サーバーに接続できていません）");
  },

  /* 限定構築：新しいデッキの縛りを選ぶ（今は世界限定だけ。コスト縛りなどはここに足す） */
  showWorldPick() {
    openOverlay(`<div class="panel">
      ${this.topbar("限定構築：縛りを選ぶ", "decks")}
      <p class="lead small">縛りを選んでください（あとから変えられません）。</p>
      <div class="lvls">${Object.entries(WORLDS).map(([k, v]) => `<button type="button" class="lvl lvl-mode wpick w-${k}" data-act="deckNewWorldGo" data-v="${k}">
        <span class="lvl-body"><span class="lvl-head"><b>${v}</b></span><span class="lvl-desc">世界限定：${v}のカードだけで30枚を組む</span></span><span class="lvl-go" aria-hidden="true">›</span></button>`).join("")}</div>
    </div>`, "start", true);
  },

  showPresets() {
    openOverlay(`<div class="panel wide">
      ${this.topbar("用意されたデッキから作る", "decks")}
      <p class="lead small">CPUが使っているデッキをコピーして、サンプルデッキとして編集できます。</p>
      <ul class="dlist">${PRESETS.filter(d => !hiddenDeck(d) || d.pub || adminOn()).map(d => `<li class="drow"><span class="drow-main"><b>${esc(d.name)}</b><span class="hint">${d.pub ? `<i class="adm-tag">期間限定</i>検証用・まだ手に入らないカードも試せます` : hiddenDeck(d) ? `<i class="adm-tag">運営のみ</i>${{ test: "検証用", gate: "関門", gift: "配布用", boss: "ボス", ex: "超級", kyoku: "極級" }[d.level] || ""}` : `${{ easy: "初級", normal: "中級", hard: "上級", ex: "超級", kyoku: "極級" }[d.level] || ""}CPU用`} ・ ${deckCount(d)}枚</span></span>
        <div class="drow-acts"><button type="button" class="btn sm" data-act="deckFromPreset" data-id="${esc(d.id)}">コピーして編集</button></div></li>`).join("")}</ul>
    </div>`, "start", true);
  },

  showImport(msg) {
    openOverlay(`<div class="panel">
      ${this.topbar("デッキコードから作る", "decks")}
      <p class="lead small">友達から届いたデッキコードを貼り付けてください（メッセージごとでも大丈夫です）。</p>
      <textarea class="otxt" id="deck-code" rows="4" placeholder="KYK2:..." autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"></textarea>
      ${this.sampleOK() && !this.free() ? `<label class="ownchk"><input type="checkbox" id="deck-code-sample"> サンプルデッキとして作る（全カード使用可）</label>` : ""}
      ${msg ? `<p class="onl-msg">${esc(msg)}</p>` : ""}
      <div class="pre-btns"><button type="button" class="btn" data-act="decks">やめる</button><button type="button" class="btn primary" data-act="deckImportGo">作る</button></div>
    </div>`, "start", true);
  },

  /* ---------- 閲覧 ---------- */
  showView(id) {
    const d = this.find(id); if (!d) return this.showList();
    this.viewing = id;
    const pr = this.problems(d), n = deckCount(d);
    const isPreset = !this.mine().some(x => x.id === id);
    const sel = this.selected();
    openOverlay(`<div class="panel wide">
      ${this.topbar("デッキ", "decks")}
      <div class="dview-head"><h2 class="title sm">${esc(d.name)}${d.free ? `<small class="ptag">サンプル</small>` : ""}</h2><span class="dcount ${n === CONFIG.DECK_SIZE ? "ok" : "bad"}">${n}<small>/${CONFIG.DECK_SIZE}</small></span></div>
      <p class="dprob ${pr.length ? "bad" : "ok"}">${pr.length ? this.probText(d, true) : this.isLtd(d) ? "限定構築のデッキです。パック開放戦など、ルールに合う対戦のときに選んで使います（ふつうの CPU戦・オンライン対戦では使えません）" : "このデッキで対戦できます"}</p>
      ${this.curveHTML(d.cards)}
      <div class="dview-acts">
        ${this.isLtd(d) ? "" : sel && sel.id === id ? `<span class="usingtag big">使用中</span>` : `<button type="button" class="btn primary" data-act="deckUse" data-id="${esc(id)}" ${pr.length ? "disabled" : ""}>このデッキを使う</button>`}
        ${isPreset ? `<button type="button" class="btn" data-act="deckCopy" data-id="${esc(id)}">コピーして編集</button>`
          : `<button type="button" class="btn" data-act="deckEdit" data-id="${esc(id)}">編集</button>
             <button type="button" class="btn" data-act="deckCopy" data-id="${esc(id)}">複製</button>`}
        <button type="button" class="btn" data-act="deckCode" data-id="${esc(id)}">デッキコードを送る</button>
      </div>
      <p class="hint">押すと効果を見られます。${isPreset ? "" : "代表カード（一覧に出る絵）もそこで選べます。"}</p>
      ${this.stripsHTML(d.cards, "deckDetail", d)}
      ${this.wantHTML(d, false)}
      ${this.codeHTML(d)}
      ${this.detailHTML(false)}
    </div>`, "start", true);
  },

  /* デッキコードの窓：コードを見せて、コピーか共有（LINE など）で送る */
  codeHTML(d) {
    if (this.codeFor !== d.id) return "";
    const code = deckToCode(d), canShare = !!navigator.share;
    return `<div class="dmodal" data-act="deckCodeClose">
      <div class="dmodal-in codebox" role="dialog" aria-label="デッキコード" data-act="noop">
        <b class="dm-name">デッキコード</b>
        <p class="hint">友達に送ると、同じデッキを作れます。${this.wantCount(d) ? "持っていないカードも含みます。" : ""}</p>
        <textarea class="otxt codetxt" id="deck-code-out" rows="4" readonly>${esc(code)}</textarea>
        <div class="pre-btns">
          ${canShare ? `<button type="button" class="btn primary" data-act="deckCodeShare">LINE などで送る</button>` : ""}
          <button type="button" class="btn ${canShare ? "" : "primary"}" data-act="deckCodeCopy">コピー</button>
          <button type="button" class="btn" data-act="deckCodeClose">閉じる</button>
        </div>
      </div>
    </div>`;
  },

  /* ---------- 編集 ---------- */
  startEdit(deck, isNew) {
    if (Account.data && !Account.data.dk) { Account.data.dk = 1; Account.save(); }   // 進め方の「自分のデッキを作る」（12-07 オーナー：開いたらクリア）
    // 前の「まだ持っていないカード（want）」は、デッキの中身にまとめる（今は持っていないカードもそのまま入れられるため）
    const cards = { ...deck.cards };
    Object.entries(deck.want || {}).forEach(([id, n]) => {
      const c = DEF[id]; if (!c || c.limit <= 0) return;
      const room = Math.min(cardLimit(c, CONFIG, deck) - (cards[id] || 0), CONFIG.DECK_SIZE - deckCount({ cards }));
      if (room > 0) cards[id] = (cards[id] || 0) + Math.min(n, room);
    });
    this.editing = { id: deck.id, name: deck.name, cards, want: {}, key: deck.key || null, isNew, free: !!deck.free, ...this.fmtOf(deck), confirmDel: false };
    this.editing.orig = this.editSig(this.editing);
    if (this.isWorld(deck)) this.filter.world = [deck.world];   // 限定構築は、その世界のカードだけを出す
    else if (this.lastWorldEdit) this.filter.world = [];
    this.lastWorldEdit = this.isWorld(deck);
    this.editTab = isNew && !deckCount(deck) ? "pool" : (deckCount(deck) ? "deck" : "pool");
    this.detail = null;
    this.renderEdit();
  },

  /* 組む画面に並べるカード：サンプルデッキだけ、まだ開放していない第3弾も（sampleShown）。ほかのデッキはこれまでどおり */
  shownFor(ed) { return ed && ed.free && this.sampleOK() ? sampleShown : cardShown; },
  poolCards() {
    const f = this.filter, q = f.q.trim(), ed = this.editing;
    const unb = this.unbound(ed);
    return CARDS.filter(c => c.limit > 0 && this.shownFor(ed)(c))
      .filter(c => CardFilter.match(c, f))
      .filter(c => !this.isWorld(ed) || c.world === ed.world)
      .filter(c => !f.owned || unb || this.owned(c.id) > 0)
      .filter(c => textHas(c.name, q) || textHas(cardText(c), q))
      .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name, "ja"));
  },
  poolHTML() {
    const ed = this.editing, list = this.poolCards(), unb = this.unbound(ed);
    return list.length ? list.map(c => {
      const k = ed.cards[c.id] || 0, own = this.owned(c.id), max = this.maxFor(c, ed);
      const none = !unb && own <= 0;
      return this.tileHTML(c, `<span class="dmrow">${k ? `<span class="dminus" role="button" data-act="deckTapDec" data-id="${esc(c.id)}" aria-label="${esc(c.name)}を1枚抜く">−</span>` : ""}<span class="dbadge ${k ? "in" : ""}" aria-label="デッキに${k}枚（${max}枚まで）">${k ? k : "＋"}<small>/${max}</small></span></span>${unb ? "" : `<span class="obadge">所持${own}</span>`}`,
        `${none ? "unowned" : k ? "has" : ""} ${k >= max ? "maxed" : ""} ${!unb && k > own ? "short" : ""}`, "deckTapAdd", this.hideArt(c, ed));
    }).join("") : `<p class="hint">条件に合うカードがありません。</p>`;
  },

  renderEdit() {
    if (!this.editing) return;
    const o = $("#overlay");
    const keepScroll = o.scrollTop;
    openOverlay(this.editHTML(), "start", true);
    if (typeof Tour !== "undefined") Tour.maybe("edit");
    o.scrollTop = keepScroll;
    this.fitPop();
  },
  /* 絞り込みの窓は、画面の下の操作バーより上に収める（項目が増えて、下の「結果を見る」に届かなかったため 2026-11-14） */
  fitPop() {
    const pop = document.querySelector("#overlay .dfpop:not(.dfs-body)"); if (!pop) return;   // 下から出る窓（12-04）は高さを合わせなくてよい
    const bar = document.querySelector("#overlay .dedit-bar");
    const bottom = bar ? bar.getBoundingClientRect().top : window.innerHeight;
    const top = pop.getBoundingClientRect().top;
    pop.style.maxHeight = Math.max(180, Math.floor(bottom - top - 8)) + "px";
  },
  /* カードを1枚足したり減らしたりしたときは、画面を作り直さずに変わったところだけ差し替える
     （一覧のカードの絵を作り直さないので、絵が消えたり重くなったりしない） */
  refreshEdit() {
    const o = $("#overlay"), cur = o.querySelector(".dedit");
    if (!cur || this.detail || cur.querySelector(".dmodal")) return this.renderEdit();
    const tmp = document.createElement("div"); tmp.innerHTML = this.editHTML();
    const nu = tmp.querySelector(".dedit");
    const row = cur.querySelector(".dmini-row"), sx = row ? row.scrollLeft : 0;   // 上の列の横の位置は、描き直しても戻さない
    [".dtop", ".dwant", ".dedit-bar"].forEach(sel => {
      const a = cur.querySelector(sel), b = nu.querySelector(sel);
      if (a && b) a.replaceWith(b);
    });
    const row2 = cur.querySelector(".dmini-row"); if (row2) row2.scrollLeft = sx;
    nu.querySelectorAll("#deck-pool .dtile[data-id]").forEach(nt => {
      const ot = cur.querySelector(`#deck-pool .dtile[data-id="${CSS.escape(nt.dataset.id)}"]`);
      if (!ot) return;
      ot.className = nt.className;
      const a = ot.querySelector(".dmeta"), b = nt.querySelector(".dmeta");
      if (a && b && a.innerHTML !== b.innerHTML) a.innerHTML = b.innerHTML;
    });
  },
  /* 上に固定する「デッキの中身」：小さなカードを横に並べる（タップで詳しく・上へはじくと1枚増やす・下へはじくと1枚減らす。12-03 オーナー） */
  miniHTML(ed) {
    const list = this.sorted(ed.cards), unb = this.unbound(ed);
    if (!list.length) return `<p class="dmini-empty">下のカードをタップすると、ここに入ります</p>`;
    return list.map(({ c, n, id }) => {
      if (!c) return `<button type="button" class="dmini missing" data-act="deckDec" data-id="${esc(id)}" aria-label="今は使えないカード"><span class="dm-c">？</span><span class="dm-n">×${n}</span></button>`;
      const hid = this.hideArt(c, ed), short = !unb && n > this.owned(id);
      return `<button type="button" class="dmini r-${esc(c.rarity)} ${short ? "short" : ""}" data-act="deckDetail" data-id="${esc(id)}" aria-label="${esc(c.name)} ${n}枚（タップで詳しく・上へはじくと1枚増やす・下へはじくと1枚減らす）"
        ${c.art && !hid ? `style="background-image:url('${esc(artOf(c))}')"` : ""}><span class="dm-c">${c.cost}</span><span class="dm-nm">${esc(c.name)}</span><span class="dm-n">×${n}</span></button>`;
    }).join("");
  },
  /* コストのグラフ（編集中。右上の枚数をタップで開く・閉じる。12-03 オーナー：普段はたたんで、上の列のカードを大きく） */
  curveBig(cards) {
    // コストごとに、キャラと魔法を積み上げた棒（12-04 オーナー：前は4枚以上がどれも同じ高さで、参考にならなかった）
    const ch = Array(9).fill(0), sp = Array(9).fill(0); let total = 0, sum = 0;
    this.sorted(cards).forEach(({ c, n }) => { if (!c) return; const k = Math.min(8, c.cost); (c.type === "char" ? ch : sp)[k] += n; sum += c.cost * n; total += n; });
    const tot = ch.map((x, i) => x + sp[i]), top = Math.max(6, ...tot), scale = Math.ceil(top / 2) * 2, H = 92;   // 目盛りは2枚ずつ・最低6枚
    const px = n => Math.round(n / scale * H);
    const lines = []; for (let v = 2; v <= scale; v += scale > 8 ? 4 : 2) lines.push(v);
    const chars = ch.reduce((a, b) => a + b, 0);
    return `<div class="dcb" aria-label="コストの分布">
      <div class="dcb-plot" style="--h:${H}px">
        ${lines.map(v => `<i class="dcb-line" style="bottom:${px(v)}px"><small>${v}</small></i>`).join("")}
        <div class="dcb-cols">${tot.map((t, i) => `<div class="dcb-col${t ? "" : " zero"}">
          <em>${t || ""}</em>
          <div class="dcb-bar" aria-label="コスト${i === 8 ? "8以上" : i}：${t}枚（キャラ${ch[i]}・魔法${sp[i]}）">${sp[i] ? `<i class="sp" style="height:${px(sp[i])}px"></i>` : ""}${ch[i] ? `<i class="ch" style="height:${px(ch[i])}px"></i>` : ""}</div>
        </div>`).join("")}</div>
      </div>
      <div class="dcb-axis">${tot.map((t, i) => `<b>${i === 8 ? "8+" : i}</b>`).join("")}</div>
      <p class="dcb-sum"><span><i class="lg ch"></i>キャラ <b>${chars}</b></span><span><i class="lg sp"></i>魔法 <b>${total - chars}</b></span><span>平均コスト <b>${total ? (sum / total).toFixed(1) : "−"}</b></span></p>
    </div>`;
  },
  /* コストの棒グラフ（小さく1行） */
  curveMini(cards) {
    const curve = Array(9).fill(0); let chars = 0, total = 0;
    this.sorted(cards).forEach(({ c, n }) => { if (c) { curve[Math.min(8, c.cost)] += n; if (c.type === "char") chars += n; } total += n; });
    const max = Math.max(1, ...curve);
    return `<div class="dcm" aria-label="コストの分布">${curve.map((k, i) => `<span><i style="height:${Math.round(k / max * 100)}%"></i><b>${i === 8 ? "8+" : i}</b></span>`).join("")}<em>キャラ${chars}・魔法${total - chars}</em></div>`;
  },
  filterSkip() { return this.isWorld(this.editing) ? ["world"] : []; },
  filterCount() { const f = this.filter; return CardFilter.count(f, this.filterSkip()) + (f.owned ? 1 : 0) + (f.q.trim() ? 1 : 0); },
  /* 今の絞り込みを短い言葉で（上のバーに1行で出す） */
  filterWords() {
    const f = this.filter, w = [];
    if (f.q.trim()) w.push(`「${f.q.trim()}」`);
    w.push(...CardFilter.words(f, this.filterSkip()));
    if (f.owned) w.push("所持のみ");
    return w;
  },
  filterBtnHTML() {
    const fc = this.filterCount();
    return `<button type="button" class="dfbtn ${fc ? "on" : ""} ${this.showFilters ? "open" : ""}" data-act="deckFilters" aria-expanded="${!!this.showFilters}" aria-label="絞り込み">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18l-7 8v6l-4 2v-8z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg><span>絞り込み</span>${fc ? `<b>${fc}</b>` : ""}</button>`;
  },
  filterStateHTML() {
    const w = this.filterWords();
    return `<div class="dfstate" ${w.length ? "" : "hidden"}><span>絞り込み中：${esc(w.join("・"))}</span><button type="button" class="cf-clear" data-act="deckFilterReset">リセット</button></div>`;
  },
  /* 絞り込みの窓（12-04 作り直し）：下から出る大きな窓。編集画面の下のボタンより手前に出す（前は iPhone で重なっていた）。
     押した条件はすぐ一覧に反映し、上の「該当 ◯種」と下の「絞り込む」の数も変わる */
  filterPopHTML() {
    const ed = this.editing, f = this.filter, unb = this.unbound(ed);
    return `<label class="cf-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 20 20"/></svg><input class="otxt dsearch" id="deck-q" type="search" placeholder="名前や効果で探す（例：守護）" value="${esc(f.q)}" autocomplete="off"></label>
      ${unb ? "" : `<label class="cf-switch"><input type="checkbox" id="deck-owned" role="switch" ${f.owned ? "checked" : ""}><i aria-hidden="true"></i><span>持っているカードだけ</span></label>`}
      ${CardFilter.rowsHTML(f, "deckFilter", CARDS.filter(c => c.limit > 0 && this.shownFor(ed)(c)), this.filterSkip())}`;
  },
  filterSheetHTML() {
    const n = this.poolCards().length, fc = this.filterCount();
    return `<div class="dfs" role="dialog" aria-label="絞り込み">
      <div class="dfs-back" data-act="deckFilters"></div>
      <div class="dfs-in">
        <div class="dfs-head"><b>絞り込み</b><span class="dfs-sub">該当 <b class="dfs-n">${n}</b>種</span><button type="button" class="dkw-x" data-act="deckFilters" aria-label="閉じる">×</button></div>
        <div class="dfs-body dfpop">${this.filterPopHTML()}</div>
        <div class="dfs-foot">
          <button type="button" class="deb-btn" data-act="deckFilterReset" ${fc ? "" : "disabled"}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4 4.5v4h4"/></svg><span>リセット</span></button>
          <button type="button" class="deb-btn main" data-act="deckFilters"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16l-6.2 7.2V18l-3.6 1.8v-7.6z"/></svg><span>絞り込む<small><b class="dfs-n">${n}</b>種</small></span></button>
        </div>
      </div>
    </div>`;
  },
  /* 絞り込みを変えたら、一覧と上のバーの表示だけ差し替える（窓は開いたまま） */
  applyFilter(keepPop) {
    const o = $("#overlay"), pool = $("#deck-pool");
    if (!pool) return this.renderEdit();
    pool.innerHTML = this.poolHTML();
    const b = o.querySelector(".dfbtn"); if (b) b.outerHTML = this.filterBtnHTML();
    const st = o.querySelector(".dfstate"); if (st) st.outerHTML = this.filterStateHTML();
    const pop = o.querySelector(".dfpop");
    if (pop && !keepPop) { const y = pop.scrollTop; pop.innerHTML = this.filterPopHTML(); pop.scrollTop = y; }   // 選ぶたびに窓の一番上へ戻らないように
    const nn = this.poolCards().length; o.querySelectorAll(".dfs-n").forEach(x => { x.textContent = nn; });
    const rs = o.querySelector('.dfs-foot [data-act="deckFilterReset"]'); if (rs) rs.disabled = !this.filterCount();
    o.scrollTop = 0;
    this.fitPop();
  },
  editHTML() {
    const ed = this.editing;
    const n = deckCount(ed), pr = this.problems(ed);
    return `<div class="panel wide dedit dedit2">
      <div class="dtop">
        <div class="dtop-row">
          <button type="button" class="dname-btn" data-act="deckRename" aria-label="デッキの名前を変える">${esc(ed.name)}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg></button>
          ${this.filterBtnHTML()}
          <button type="button" class="dcount dcbtn ${n === CONFIG.DECK_SIZE ? "ok" : "bad"} ${this.showCurve ? "open" : ""}" data-act="deckCurve" aria-expanded="${!!this.showCurve}" aria-label="${n}枚。タップでコストのグラフを${this.showCurve ? "閉じる" : "開く"}"><i class="dcb-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 19V13M10 19V7M15 19V10M20 19V15M3 19.5h18"/></svg></i><span class="dcb-n">${n}<small>/${CONFIG.DECK_SIZE}</small></span></button>
        </div>
        <div class="dmini-row" id="deck-in">${this.miniHTML(ed)}</div>
        ${this.showCurve ? this.curveBig(ed.cards) : ""}
        <div class="dtop-foot"><p class="dprob ${pr.length ? "bad" : "ok"}">${pr.length ? this.probText(ed) : "このデッキで対戦できます"}</p></div>
        ${this.filterStateHTML()}
      </div>
      ${this.showFilters ? this.filterSheetHTML() : ""}
      ${ed.free ? `<p class="hint">サンプルデッキ：持っていないカードも入れられます。</p>` : ""}
      ${this.isWorld(ed) ? `<p class="hint">限定構築（${WORLDS[ed.world]}）：${WORLDS[ed.world]}のカードだけを出しています。</p>` : ""}
      <div class="dwant">${this.wantHTML(ed, true)}</div>
      <p class="hint dpool-hint">タップで1枚入れる・「−」で1枚抜く・長押しで詳しく</p>
      <div class="dgrid pool" id="deck-pool">${this.poolHTML()}</div>

      ${this.detailHTML(true)}
      ${this.renaming ? `<div class="dmodal" data-act="deckRenameNo"><div class="dmodal-in confirmbox" role="dialog" aria-label="デッキの名前" data-act="noop">
          <b>デッキの名前</b><input class="otxt" id="deck-name" maxlength="16" value="${esc(ed.name)}" autocomplete="off">
          <div class="pre-btns"><button type="button" class="btn primary" data-act="deckRenameYes">決定</button><button type="button" class="btn" data-act="deckRenameNo">やめる</button></div>
        </div></div>` : ""}

      ${ed.confirmLeave ? `<div class="dmodal" data-act="deckLeaveNo"><div class="dmodal-in confirmbox" role="dialog" aria-label="保存せずに戻る" data-act="noop">
          <b>保存せずに戻りますか？</b><p class="hint">このデッキで変えたところは保存されません。</p>
          <div class="pre-btns"><button type="button" class="btn" data-act="deckLeaveYes">保存せず戻る</button><button type="button" class="btn primary" data-act="deckLeaveNo">編集を続ける</button></div>
        </div></div>` : ""}

      <div class="dedit-bar">
        <button type="button" class="deb-btn" data-act="deckCancel"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 6 4 12l6 6M4.5 12H20"/></svg><span>保存せず戻る</span></button>
        <button type="button" class="deb-btn main" data-act="deckSave" ${this.saveProblems(ed).length ? "disabled" : ""}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg><span>${n === CONFIG.DECK_SIZE ? (this.missing(ed) ? `保存（未所持${this.missing(ed)}枚）` : "保存する") : n < CONFIG.DECK_SIZE ? `未完成で保存（あと${CONFIG.DECK_SIZE - n}枚）` : `保存（${CONFIG.DECK_SIZE}枚にすると押せます）`}</span></button>
      </div>
    </div>`;
  },
  /* 編集で変えたか（保存せずに戻るときに確かめる）。新しいデッキは1枚でも入っていれば変えた扱い */
  editSig(ed) { return JSON.stringify([ed.name, ed.key || null, Object.keys(ed.cards).sort().map(k => [k, ed.cards[k]])]); },
  editChanged(ed) { return ed.isNew ? deckCount(ed) > 0 : this.editSig(ed) !== ed.orig; },
  /* 名前を決めていない新しいデッキは、多い世界と代表カードから名前を付ける（例：機械デッキ・ゴッドギア） */
  autoName(ed) {
    const w = {}; this.sorted(ed.cards).forEach(({ c, n }) => { if (c) w[c.world] = (w[c.world] || 0) + n; });
    const top = Object.entries(w).sort((a, b) => b[1] - a[1])[0];
    const k = this.keyCard({ cards: ed.cards, key: ed.key });
    const base = top ? `${WORLDS[top[0]]}デッキ` : "デッキ";
    return (k ? `${base}・${k.name}` : base).slice(0, 16);
  },

  /* 代表カード（デッキ一覧の絵）にするボタン：自分のデッキに入っている、絵のあるカードだけ */
  keyBtn(c) {
    const d = this.editing || (this.viewing && this.mine().find(x => x.id === this.viewing));
    if (!d || !c.art || !((d.cards[c.id] || 0) + ((d.want || {})[c.id] || 0)) || this.hideArt(c, d)) return "";
    return d.key === c.id ? `<span class="hint keyon">★ このデッキの代表カードです（一覧に絵が出ます）</span>`
      : `<button type="button" class="btn" data-act="deckKey" data-id="${esc(c.id)}">★ 代表カードにする</button>`;
  },
  /* カードの詳細（編集中は枚数を変えられる） */
  detailHTML(editable) {
    const c = this.detail && DEF[this.detail];
    if (!c) return "";
    const ed = this.editing, unb = this.unbound(ed || this.find(this.viewing));
    const k = ed ? ed.cards[c.id] || 0 : 0, max = this.maxFor(c, ed);
    return `<div class="dmodal" data-act="deckDetailClose">
      <div class="dmodal-in" role="dialog" aria-label="${esc(c.name)}" data-act="noop">
        ${detailNavHTML(this.detailIds || [], c.id, "deckStep")}
        <div class="dmodal-card">${cardHTML(c, { static: true, hidden: this.hideArt(c, ed || this.find(this.viewing)) })}</div>
        <div class="dmodal-body">
          <b class="dm-name">${esc(c.name)}${favBtnHTML(c)}</b>
          <span class="pmeta">${RARITY[c.rarity]} ・ ${WORLDS[c.world]} ・ ${TYPES[c.type]} ・ コスト${c.cost}${c.type === "char" ? ` ・ ${c.atk}/${c.hp}` : ""}</span>
          <p class="dm-text">${cardTextHTML(c)}</p>
          <span class="pmeta">${unb ? "" : `所持 ${this.owned(c.id)}枚 ・ `}1デッキに${cardLimit(c, CONFIG, ed)}枚まで</span>
          ${editable ? `<div class="dm-step">
            <button type="button" class="btn" data-act="deckDec" data-id="${esc(c.id)}" ${k ? "" : "disabled"}>−</button>
            <span class="dm-k">デッキに <b>${k}</b> 枚</span>
            <button type="button" class="btn primary" data-act="deckInc" data-id="${esc(c.id)}" ${k >= max ? "disabled" : ""}>＋</button>
          </div>
          ${this.detailMini ? `<span class="hint dm-swhint">上の列のカードは、上へはじくと1枚増え、下へはじくと1枚減ります</span>` : ""}
          ${!unb && k > this.owned(c.id) ? `<span class="hint">持っていない分（${k - this.owned(c.id)}枚）が入っています。そろうまで、このデッキは対戦に使えません。</span>` : ""}` : ""}
          ${this.unbound(ed || this.find(this.viewing)) ? "" : Shop.tradeHTML(c)}
          ${this.unbound(ed || this.find(this.viewing)) || typeof Skins === "undefined" ? "" : Skins.detailHTML(c)}
          ${this.keyBtn(c)}
          <button type="button" class="btn" data-act="deckDetailClose">閉じる</button>
        </div>
      </div>
    </div>`;
  },

  /* 詳細を開いたときに画面に並んでいたカードの順番（左右の矢印で使う） */
  snapIds(from) {
    const sel = from && from.closest(".dgrid") ? "#overlay #deck-pool [data-id]"
      : from && from.closest(".dmini-row") ? "#overlay .dmini-row [data-id]"
      : from && from.closest(".dstrips") ? "#overlay .dstrips [data-id]" : "#overlay .dstrips [data-id], #overlay #deck-pool [data-id]";
    this.detailMini = !!(from && from.closest(".dmini-row"));   // 上の列から開いた（はじく操作の説明を出す）
    this.detailIds = [...document.querySelectorAll(sel)].map(x => x.dataset.id).filter((v, k, a) => v && DEF[v] && a.indexOf(v) === k);
  },
  rerender() { if (this.editing) this.renderEdit(); else if (this.viewing) this.showView(this.viewing); },

  inc(id, quick) {
    const ed = this.editing, c = DEF[id]; if (!c || !ed) return;
    const k = ed.cards[id] || 0, max = this.maxFor(c, ed);
    if (k >= max) { if (quick) toast(`${c.name}は1デッキに${cardLimit(c, CONFIG, ed)}枚までです`); return; }
    if (quick && !this.unbound(ed) && this.owned(id) <= k) toast(`${c.name}はまだ${this.owned(id) ? `${this.owned(id)}枚しか` : ""}持っていません。保存はできますが、そろうまで対戦には使えません`);
    ed.cards[id] = k + 1;
    if (ed.want && ed.want[id] > 0 && --ed.want[id] <= 0) delete ed.want[id];   // 欲しかったカードを入れたら、その分を減らす
    Sound.play("cardIn");
    if (quick) { this.refreshEdit(); this.pulse(id); } else this.renderEdit();
  },
  dec(id) {
    const ed = this.editing; if (!ed || !ed.cards[id]) return;
    ed.cards[id]--; if (ed.cards[id] <= 0) delete ed.cards[id];
    Sound.play("cardOut");
    if (this.detail) this.renderEdit(); else this.refreshEdit();
  },
  /* 入れたカードがデッキのどこに入ったか分かるように光らせる */
  pulse(id) {
    [`#deck-in [data-id="${CSS.escape(id)}"]`, `#deck-pool [data-id="${CSS.escape(id)}"]`, `.dtabs [data-v="deck"]`].forEach(sel => {
      const el = document.querySelector(sel);
      if (el) { el.classList.add("pulse"); setTimeout(() => el.classList.remove("pulse"), 500); }
    });
    const m = document.querySelector(`#deck-in [data-id="${CSS.escape(id)}"]`);   // 上の列で、入れたカードが見えるように横に送る
    if (m) m.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
  },

  handleAct(act, el) {
    const id = el && el.dataset.id;
    const ed = this.editing;
    switch (act) {
      case "decks": if (!(el && el.closest && el.closest("#gfab"))) this.ret = null; this.sortMode = false; this.showList(); return true;
      case "deckListTab": this.listTab = el.dataset.v; this.sortMode = false; this.showList(); return true;
      case "deckMenu": DeckMenu.open(id); return true;
      case "deckSort": this.sortMode = true; Sound.play("click"); this.showList(); return true;
      case "deckSortDone": this.sortMode = false; Sound.play("click"); this.showList(); return true;
      case "deckBack": { this.editing = null; this.viewing = null; this.sortMode = false; const r = this.ret; this.ret = null; if (r) handleAct(r); else showStart(); return true; }   // 左下のデッキボタンから来たら、元の画面へ
      case "deckUse": this.select(id); if (this.viewing) this.showView(this.viewing); else this.showList(); return true;
      case "deckView": this.detail = null; this.codeFor = null; this.showView(id); return true;
      case "deckNew": if (this.full(false)) return true; this.startEdit({ id: this.newId("d"), name: "新しいデッキ", cards: {} }, true); return true;
      case "deckNewWorld": if (this.full("world")) return true; this.showWorldPick(); return true;
      case "deckNewWorldGo": {
        const w = el.dataset.v; if ((!WORLDS[w] && w !== "ltd") || this.full("world")) return true;
        if (w === "ltd") this.startEdit({ id: this.newId("w"), name: "限定デッキ", cards: {}, fmt: "ltd" }, true);
        else this.startEdit({ id: this.newId("w"), name: `${WORLDS[w]}の限定デッキ`, cards: {}, fmt: "world", world: w }, true);
        return true;
      }
      case "deckNewSample": if (this.full(true)) return true; this.startEdit({ id: this.newId("s"), name: "サンプルデッキ", cards: {}, free: true }, true); return true;
      case "deckPresets": this.showPresets(); return true;
      case "deckFromPreset": {
        const p = PRESETS.find(x => x.id === id); if (!p || this.full(true)) return true;
        this.startEdit({ id: this.newId("s"), name: p.name.slice(0, 16), cards: p.cards, free: true }, true);
        return true;
      }
      case "deckImport": this.showImport(); return true;
      case "deckImportGo": {
        const raw = $("#deck-code") ? $("#deck-code").value : "";
        const d = codeToDeck(raw);
        if (!d) {
          // 何が貼り付けられたかを見せる（原因を伝えやすくするため）
          const t = normCodeText(raw), at = t.search(/KYK[12]:/i);
          const seen = !raw.trim() ? "何も貼り付けられていません。"
            : at < 0 ? `「KYK2:」が見つかりません。貼り付けた文字の始め：「${t.slice(0, 24)}」（全${t.length}文字）`
            : `「${t.slice(at, at + 24)}…」（コードの部分 ${t.length - at}文字）を読みましたが、途中で切れているか、文字が変わっています。`;
          this.showImport("デッキコードを読み取れませんでした。" + seen + " 送ってもらったコードを、もう一度すべてコピーして貼り付けてください。");
          return true;
        }
        const asSample = !!($("#deck-code-sample") && $("#deck-code-sample").checked);
        if (this.full(asSample)) return true;
        // 今は使えないカード・持っていないカードは外して、何を外したかを知らせる
        const draftDeck = { free: asSample };
        // 持っていないカードもそのまま入れる（保存はできる。そろうまで対戦には使えない）
        const cards = {}, want = {};
        let gone = 0, wantN = 0;
        Object.entries(d.cards).forEach(([cid, n]) => {
          const c = DEF[cid];
          if (!c || c.limit <= 0) { gone += n; return; }
          const cap = Math.min(n, cardLimit(c, CONFIG, draftDeck));
          if (cap > 0) cards[cid] = cap;
          if (!asSample && !this.free()) wantN += Math.max(0, cap - this.owned(cid));
        });
        this.startEdit({ id: this.newId(asSample ? "s" : "d"), name: d.name, cards, want, free: asSample }, true);
        if (wantN) toast(`持っていないカードが${wantN}枚入っています。保存はできます。そろうと対戦に使えます`);
        if (gone) setTimeout(() => toast(`今は使えないカード${gone}枚は外しました`), 1900);
        return true;
      }
      case "deckCode": { this.codeFor = id; this.showView(id); return true; }
      case "deckCodeClose": { const v = this.codeFor; this.codeFor = null; if (v) this.showView(v); return true; }
      case "deckCodeCopy": {
        const d = this.find(this.codeFor); if (!d) return true;
        copyText(deckToCode(d)).then(ok => toast(ok ? "デッキコードをコピーしました" : "コピーできませんでした。上の文字を長押しして選んでください"));
        return true;
      }
      case "deckCodeShare": {
        const d = this.find(this.codeFor); if (!d || !navigator.share) return true;
        navigator.share({ text: `境界の召喚士のデッキ「${d.name}」\n${deckToCode(d)}` }).catch(() => {});
        return true;
      }
      case "deckWantAdd": {
        const c = DEF[id]; if (!ed || !c) return true;
        if (this.maxFor(c, ed) <= (ed.cards[id] || 0)) { this.detail = id; this.renderEdit(); return true; }   // まだ持っていない：詳細を見せる
        ed.cards[id] = (ed.cards[id] || 0) + 1;
        if (--ed.want[id] <= 0) delete ed.want[id];
        this.renderEdit();
        return true;
      }
      case "deckCopy": {
        const p = this.find(id); if (!p || this.full(this.kindOf(p))) return true;
        this.startEdit({ id: this.newId(p.free ? "s" : this.isLtd(p) ? "w" : "d"), name: (p.name + "（複製）").slice(0, 16), cards: p.cards, want: p.want, free: !!p.free, ...this.fmtOf(p) }, true);
        return true;
      }
      case "deckEdit": { const d = this.find(id); if (d) { this.viewing = null; this.startEdit(d, false); } return true; }
      case "deckDetail": this.snapIds(el); this.detail = id; Shop.tradeAsk = null; this.rerender(); return true;
      case "deckStep": this.detail = stepId(this.detailIds || [], this.detail, +el.dataset.v); Shop.tradeAsk = null; this.rerender(); return true;
      case "deckKey": {
        if (this.editing) { this.editing.key = id; this.rerender(); toast("代表カードにしました（保存すると一覧に反映されます）"); return true; }
        const list = this.mine(), d = list.find(x => x.id === this.viewing);
        if (!d) return true;
        d.key = id;
        if (!this.saveMine(list)) { toast("保存できませんでした（サーバーに接続できていません）"); return true; }
        this.rerender(); toast("代表カードにしました"); return true;
      }
      case "deckDetailClose": this.detail = null; Shop.tradeAsk = null; this.rerender(); return true;
      case "deckFilter": CardFilter.toggle(this.filter, el.dataset.k, el.dataset.v); this.applyFilter(); return true;
      case "deckTab": this.editTab = el.dataset.v; this.renderEdit(); return true;
      case "deckCurve": this.showCurve = !this.showCurve; this.refreshEdit(); return true;
      case "deckFilters": this.showFilters = !this.showFilters; this.renderEdit(); return true;
      case "deckFilterReset": Object.assign(this.filter, { q: "", fav: [], type: [], cost: [], rarity: [], pack: [], owned: false, ...(this.isWorld(ed) ? {} : { world: [] }) }); this.applyFilter(); return true;
      case "deckRename": this.renaming = true; this.renderEdit(); setTimeout(() => { const i = $("#deck-name"); if (i) { i.focus(); i.select(); } }, 30); return true;
      case "deckRenameYes": { const v = ($("#deck-name") ? $("#deck-name").value : "").trim().slice(0, 16); if (v) { ed.name = v; ed.named = true; } this.renaming = false; this.renderEdit(); return true; }
      case "deckRenameNo": this.renaming = false; this.renderEdit(); return true;
      case "deckTapAdd": this.inc(id, true); return true;
      case "deckTapDec": this.dec(id); return true;
      case "deckInc": this.inc(id, false); return true;
      case "deckDec": this.dec(id); return true;
      case "deckSave": {
        if (!ed) return true;   // 保存ボタンの二度押し
        if (ed.isNew && !ed.named && (["新しいデッキ", "サンプルデッキ", "限定デッキ"].includes(ed.name) || /の限定デッキ$/.test(ed.name)) && deckCount(ed)) ed.name = (this.isLtd(ed) ? "限定・" : "") + this.autoName(ed);
        ed.name = (ed.name || "").trim().slice(0, 16) || "デッキ";
        const pr = this.saveProblems(ed);
        if (pr.length) { toast(pr[0]); return true; }
        // 12-02 オーナー：直して保存しても、一覧の同じ場所に残す（新しいデッキだけ一番下に足す）
        const list = this.mine().slice(), at = list.findIndex(d => d.id === ed.id);
        const want = cleanDeckCards(ed.want);
        const row = { id: ed.id, name: ed.name, cards: ed.cards, ...(ed.free ? { free: true } : {}), ...this.fmtOf(ed), ...(ed.key ? { key: ed.key } : {}), ...(Object.keys(want).length ? { want } : {}) };
        if (at >= 0) list[at] = row; else list.push(row);
        if (!this.saveMine(list)) { this.editing = null; this.showList("保存できませんでした（サーバーに接続できていません）"); return true; }
        // 対戦に使えるデッキになったときだけ「使用中」にする（未完成のデッキは選ばない）
        if (!this.isLtd(ed) && (ed.isNew || !this.isValid(this.selected())) && !this.problems(this.mine().find(d => d.id === ed.id) || ed).length) this.select(ed.id);
        const saved = ed;
        if (deckCount(ed) === CONFIG.DECK_SIZE && typeof Quest !== "undefined") Quest.add("deck", 1);
        this.editing = null; this.detail = null;
        this.showList();   // 12-04：デッキの画面はやめた（一覧に戻る。押すとメニュー）
        const ms = this.missing(saved);
        toast(deckCount(saved) < CONFIG.DECK_SIZE ? `未完成のまま保存しました（あと${CONFIG.DECK_SIZE - deckCount(saved)}枚）`
          : ms ? `保存しました。持っていないカード${ms}枚がそろうと対戦に使えます` : "保存しました");
        return true;
      }
      case "deckCancel": {   // 変えたところがあれば確かめる（12-04：作ったデッキが消えないように）
        if (ed && this.editChanged(ed)) { ed.confirmLeave = true; this.renderEdit(); return true; }
        this.editing = null; this.detail = null; this.showFilters = false; this.showList(); return true;
      }
      case "deckLeaveYes": this.editing = null; this.detail = null; this.showFilters = false; this.showList(); return true;
      case "deckLeaveNo": if (ed) { ed.confirmLeave = false; this.renderEdit(); } return true;
      case "deckDel": ed.confirmDel = true; this.renderEdit(); return true;
      case "deckDelNo": ed.confirmDel = false; this.renderEdit(); return true;
      case "deckDelYes": {
        this.saveMine(this.mine().filter(d => d.id !== ed.id));
        if (this.selectedId() === ed.id) this.select("");
        this.editing = null; this.showList("削除しました"); return true;
      }
    }
    return false;
  }
};

/* 名前・検索・所持のみの切り替え */
document.addEventListener("input", e => {
  if (e.target.id === "deck-name" && Decks.editing && !Decks.renaming) Decks.editing.name = e.target.value;
  if (e.target.id === "deck-q" && Decks.editing && !e.isComposing && !IME.on) {
    Decks.filter.q = e.target.value;
    Decks.applyFilter(true);   // 入力中の欄は作り直さない
  }
});
document.addEventListener("compositionend", e => {
  if (e.target.id === "deck-q" && Decks.editing) setTimeout(() => { if (Decks.filter.q !== e.target.value) { Decks.filter.q = e.target.value; Decks.applyFilter(true); } }, 0);
});
document.addEventListener("change", e => {
  if (e.target.id === "deck-owned" && Decks.editing) { Decks.filter.owned = e.target.checked; Decks.applyFilter(); }
});

/* カードの長押しで詳細を開く（デッキ編成・パック開封の画面） */
(() => {
  let t = null, sx = 0, sy = 0, fired = false;
  const clear = () => { if (t) { clearTimeout(t); t = null; } };
  // 長押しで詳細を開いたあと、指を離したときの「タップ」で閉じたり1枚追加されたりしないようにする
  document.addEventListener("pointerup", () => { if (fired) { fired = false; blockClick(); } }, true);
  // 長押しのあと指が動いてスクロールに変わると pointerup ではなく pointercancel で終わる。印が残ると、次のタップが1回消えていた（12-03）
  document.addEventListener("pointercancel", () => { fired = false; }, true);
  document.addEventListener("pointerdown", e => {
    fired = false;
    const tile = e.target.closest("#overlay .dtile[data-id], #overlay .dstrip[data-id], #overlay .dmini[data-id], #overlay .oslot.up[data-id]");
    if (!tile || tile.closest(".dminus") || (Decks.editing && tile.closest("#deck-in"))) return;   // 編集中の上の列は、長押し＝つかんで増減（下の処理）
    sx = e.clientX; sy = e.clientY;
    clear();
    t = setTimeout(() => {
      t = null;
      fired = true;
      blockClick();
      const id = tile.dataset.id;
      if (tile.classList.contains("oslot")) Packs.showDetail(id);
      else { Decks.snapIds(tile); Decks.detail = id; Decks.rerender(); }
    }, 420);
  });
  document.addEventListener("pointermove", e => { if (t && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) clear(); });
  ["pointerup", "pointercancel", "scroll"].forEach(ev => document.addEventListener(ev, clear, true));
  document.addEventListener("contextmenu", e => { if (e.target.closest("#overlay .dtile, #overlay .dmini, #overlay .oslot")) e.preventDefault(); });
})();

/* 編集中の上の列（デッキの中身）のカードの増減（12-03 オーナー）
   ・タップ：詳しく見る
   ・上下にはじく：1回で1枚（18px）。続けて「シュッシュッシュッ」と減らせるように、長押しはいらない
   ・横スクロールのぶれで増減しないように、指が動き始めた最初の10pxで向きを決める：縦が横の2倍以上なら縦、ほかは横スクロール。
     一度横に決まったら、その操作の間は上下にぶれても増減しない（.dmini は touch-action:pan-x なので、横はブラウザがスクロールする）
   ・長押し（0.3秒）してから上下でも1枚（24px）。つかんでいる間は画面がスクロールしない
   ・下の一覧は、タップで1枚入れる・札の「−」で1枚抜く・長押しで詳しく（上の長押しの処理） */
(() => {
  const HOLD = 300, STEP = 24, FLICK = 18, LOCK = 10;
  let g = null;
  const find = () => g && document.querySelector(`#deck-in .dmini[data-id="${CSS.escape(g.id)}"]`);
  const pop = (txt, up) => {
    const el = find(), r = el ? el.getBoundingClientRect() : g.rect, b = document.createElement("i");
    b.className = `dmini-pop ${up ? "up" : "dn"}`; b.textContent = txt;
    b.style.left = `${r.left + r.width / 2}px`; b.style.top = `${up ? r.top + 10 : r.bottom - 10}px`;
    document.body.appendChild(b); setTimeout(() => b.remove(), 600);
  };
  const look = (dy) => { const el = find(); if (!el) return; el.classList.toggle("grab", g.mode === "hold"); el.style.setProperty("--gy", `${Math.max(-6, Math.min(6, dy / 2))}px`); };
  const step = up => {
    const ed = Decks.editing; if (!ed) return;
    const k = ed.cards[g.id] || 0;
    if (up) { Decks.inc(g.id, true); if ((Decks.editing.cards[g.id] || 0) > k) pop("+1", true); }
    else { if (!k) return; pop("−1", false); Decks.dec(g.id); }
    if (navigator.vibrate) navigator.vibrate(8);
  };
  const end = () => {
    if (!g) return;
    clearTimeout(g.t);
    if (g.mode !== "wait") blockClick();
    const el = find(); if (el) { el.classList.remove("grab"); el.style.removeProperty("--gy"); }
    g = null;
  };
  document.addEventListener("pointerdown", e => {
    end();
    const el = e.target.closest("#overlay #deck-in .dmini[data-id]");
    if (!el || !Decks.editing || Decks.detail || e.button > 0) return;
    g = { id: el.dataset.id, x: e.clientX, y: e.clientY, mode: "wait", lock: "", rect: el.getBoundingClientRect() };
    g.t = setTimeout(() => {
      if (!g || g.mode !== "wait" || g.lock) return;
      g.mode = "hold"; look(0);
      blockClick(); if (navigator.vibrate) navigator.vibrate(12);
    }, HOLD);
  });
  document.addEventListener("pointermove", e => {
    if (!g || g.mode === "done") return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (g.mode === "hold") {
      if (Math.abs(dy) >= STEP) { g.mode = "done"; look(0); step(dy < 0); return; }   // 1回で1枚
      look(dy); return;
    }
    if (!g.lock && Math.hypot(dx, dy) >= LOCK) { g.lock = Math.abs(dy) >= Math.abs(dx) * 2 ? "v" : "h"; clearTimeout(g.t); }
    if (g.lock === "h") { end(); return; }   // 横スクロール
    if (g.lock !== "v") return;
    look(dy);
    if (Math.abs(dy) >= FLICK) { g.mode = "done"; look(0); step(dy < 0); }
  });
  document.addEventListener("pointerup", end, true);
  document.addEventListener("pointercancel", end, true);
  document.addEventListener("touchmove", e => { if (g && g.mode === "hold") e.preventDefault(); }, { passive: false });   // つかんでいる間はスクロールしない（iPhone）
})();

/* デッキ一覧の札（12-04 オーナー）
   ・ふつう：長押し（0.45秒）でそのデッキを使う（使えないデッキは理由を出す）
   ・並び替えモード（上の「並び替え」）：少し押さえて（0.18秒）持ち上げ、指でずらして並び替える（離すと保存）。すばやくなぞればスクロール */
(() => {
  let t = null, drag = null, sx = 0, sy = 0;
  const clear = () => { if (t) { clearTimeout(t); t = null; } };
  const place = (x, y) => {
    const el = drag.el, r = el.getBoundingClientRect();
    drag.tx += x - drag.ox - r.left; drag.ty += y - drag.oy - r.top;
    el.style.transform = `translate(${drag.tx}px,${drag.ty}px) scale(1.04)`;
  };
  const useDeck = el => {
    const id = el.dataset.deck, d = Decks.find(id);
    blockClick(); if (navigator.vibrate) navigator.vibrate(15);
    if (!d || Decks.isLtd(d)) return;
    const pr = Decks.problems(d);
    if (pr.length) { toast(`「${d.name}」はまだ使えません：${pr[0]}`); return; }
    if (Decks.selectedId() === id) { toast(`「${d.name}」を使っています`); return; }
    Decks.select(id); Sound.play("deckPick"); toast(`「${d.name}」を使うデッキにしました`);
    const sc = document.getElementById("overlay").scrollTop;
    Decks.showList();
    document.getElementById("overlay").scrollTop = sc;
    const n = document.querySelector(`#dbgrid .dbt[data-deck="${CSS.escape(id)}"]`); if (n) n.classList.add("justused");
  };
  document.addEventListener("pointerdown", e => {
    const el = e.target.closest("#dbgrid .dbt[data-deck]");
    if (!el || drag) return;
    sx = e.clientX; sy = e.clientY; clear();
    const sorting = !!Decks.sortMode;
    t = setTimeout(() => {
      t = null;
      if (!sorting) { useDeck(el); return; }
      const r = el.getBoundingClientRect();
      drag = { el, ox: sx - r.left, oy: sy - r.top, tx: 0, ty: 0, x: sx, y: sy, moved: false };
      el.classList.add("lift"); document.getElementById("dbgrid").classList.add("sorting");
      if (navigator.vibrate) navigator.vibrate(15);
      blockClick();
    }, sorting ? 180 : 450);
  });
  document.addEventListener("pointermove", e => {
    if (t && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) clear();
    if (!drag) return;
    drag.x = e.clientX; drag.y = e.clientY;
    const grid = document.getElementById("dbgrid"); if (!grid) return;
    // 指の下の札と入れ替える
    const over = [...grid.querySelectorAll(".dbt[data-deck]")].find(o => {
      if (o === drag.el) return false;
      const r = o.getBoundingClientRect();
      return e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom;
    });
    if (over) {
      const items = [...grid.querySelectorAll(".dbt[data-deck]")];
      grid.insertBefore(drag.el, items.indexOf(over) > items.indexOf(drag.el) ? over.nextSibling : over);
      drag.moved = true;
    }
    place(e.clientX, e.clientY);
    // 画面の上下の端に近づいたら、少しずつスクロールする
    const o = document.getElementById("overlay");
    if (e.clientY < 150) o.scrollTop -= 12; else if (e.clientY > innerHeight - 170) o.scrollTop += 12;
  });
  const end = () => {
    clear(); if (!drag) return;
    const { el, moved } = drag; drag = null;
    el.classList.remove("lift"); el.style.transform = "";
    const grid = document.getElementById("dbgrid"); if (grid) grid.classList.remove("sorting");
    blockClick();
    if (moved && grid) { Decks.saveOrder([...grid.querySelectorAll(".dbt[data-deck]")].map(x => x.dataset.deck)); Sound.play("click"); }
  };
  document.addEventListener("pointerup", end, true);
  document.addEventListener("pointercancel", end, true);
  // 持ち上げている間は、画面がスクロールしないようにする（iPhone）
  document.addEventListener("touchmove", e => { if (drag) e.preventDefault(); }, { passive: false });
  document.addEventListener("contextmenu", e => { if (e.target.closest("#dbgrid .dbt")) e.preventDefault(); });
})();
window.addEventListener("resize", () => { if (typeof Decks !== "undefined" && Decks.showFilters) Decks.fitPop(); });

/* =========================================================
   小さなウィンドウ（12-04 オーナー）
   ・DeckPick：使うデッキを選ぶ窓。代表カードの絵とデッキ名を小さく並べ、押すと選んで自動で閉じる。
     1人で遊ぶなどの左下のデッキボタン・ホームの左上・対戦の結果の「デッキ変更」から開く
   ・DeckMenu：デッキ編成の一覧でデッキをタップしたときの窓（使う・編集・中身を見る・複製・コードをコピー）
   ・DeckPeek：デッキの中身を見る窓（カードを押すと効果）
   どれも body に直接置く（下の画面はそのまま）。デッキのデータは読むだけで、書くのは「使うデッキ」の印（Decks.select）だけ。
   複製・編集は今までどおり編集画面へ進み、保存するまで一覧は変わらない
   ========================================================= */
/* デッキ一覧の上のボタンのアイコン（金の線。結果画面の小さいボタンと同じ描き方。12-04） */
const DL_IC = {
  new: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2.2"/><path d="M12 8.5v7M8.5 12h7"/></svg>`,
  code: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 7 3.5 12l5 5M15.5 7l5 5-5 5M13.5 5l-3 14"/></svg>`,
  cpu: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4.5" y="7.5" width="15" height="11" rx="2.5"/><path d="M12 7.5V4M10.5 3.5h3M9 12.5v.5M15 12.5v.5M9.5 15.8h5M4.5 12H3M21 12h-1.5"/></svg>`,
  sort: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 20V4M4.5 7.5 8 4l3.5 3.5M16 4v16M12.5 16.5 16 20l3.5-3.5"/></svg>`,
  key: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8l4 4 4-6 4 6 4-4-1.6 10H5.6z"/><path d="M6 20.5h12"/></svg>`
};
const DkWin = {
  /* 窓を開く（id の層を作る）。中身は html、閉じるときは close(id) */
  open(id, html, cls = "") {
    let el = document.getElementById(id);
    const first = !el;
    if (!el) { el = document.createElement("div"); el.id = id; document.body.appendChild(el); }
    el.className = `dkwin ${cls} ${first ? "" : "show"}`;
    el.innerHTML = `<div class="dkw-back" data-dkw="close" data-for="${id}"></div>${html}`;
    if (first) { void el.offsetWidth; requestAnimationFrame(() => el.classList.add("show")); }
    return el;
  },
  close(id, after) {
    const el = document.getElementById(id); if (!el) { if (after) after(); return; }
    el.classList.remove("show"); el.classList.add("hide");
    setTimeout(() => { el.remove(); if (after) after(); }, (typeof Motion !== "undefined" && Motion.reduced) ? 0 : 170);
  },
  isOpen(id) { return !!document.getElementById(id); }
};
/* デッキの状態を短く（窓の札に出す） */
function deckShortWhy(d, why) {
  if (!why) return "";
  const n = deckCount(d), size = CONFIG.DECK_SIZE, ms = Decks.missing(d);
  return n < size ? `未完成 ${n}/${size}` : ms ? `未所持 ${ms}枚` : "使えません";
}
const DeckPick = {
  opts: null,
  /* opts：title（見出し）・why(d)（使えない理由。空なら使える）・onPick(d)（選んだとき。なければ Decks.select）・after(d)（閉じたあと）・ret（「デッキ編成へ」から戻る画面）・noEdit（「デッキ編成へ」を出さない。対戦の結果から開いたとき） */
  open(opts = {}) { this.opts = opts; this.render(); Sound.play("click"); },
  why(d) { return this.opts && this.opts.why ? this.opts.why(d) || "" : (Decks.problems(d)[0] || ""); },
  render() {
    const cur = Decks.selectedId(), L = Decks.mine().filter(d => !Decks.isLtd(d));
    const tile = d => {
      const why = this.why(d), on = d.id === cur, k = Decks.keyCard(d);
      return `<div class="dkp-t ${on ? "on" : ""} ${why ? "ng" : ""}" data-id="${esc(d.id)}">
        <button type="button" class="dkp-pick" data-dkw="pick" data-id="${esc(d.id)}" aria-label="${esc(d.name)}${on ? "（使用中）" : why ? `（${esc(why)}）` : ""}">
          <span class="dkp-art" ${k && k.art ? `style="background-image:url('${esc(k.art)}')"` : ""}></span>
          ${on ? `<span class="dkp-on">使用中</span>` : why ? `<span class="dkp-ng">${esc(deckShortWhy(d, why))}</span>` : ""}
          <b class="dkp-name">${esc(d.name)}</b>
        </button>
        <button type="button" class="dkp-peek" data-dkw="peek" data-id="${esc(d.id)}" aria-label="${esc(d.name)}の中身を見る">中身</button>
      </div>`;
    };
    const mine = L.filter(d => !d.free), samp = L.filter(d => d.free);
    DkWin.open("dkpick", `<div class="dkw-in dkp" role="dialog" aria-label="${esc((this.opts && this.opts.title) || "使うデッキを選ぶ")}">
      <div class="dkw-head"><b>${esc((this.opts && this.opts.title) || "使うデッキを選ぶ")}</b><button type="button" class="dkw-x" data-dkw="close" data-for="dkpick" aria-label="閉じる">×</button></div>
      <div class="dkw-body">
        ${mine.length ? `<div class="dkp-grid">${mine.map(tile).join("")}</div>` : `<p class="hint">デッキがありません。デッキ編成で作ってください。</p>`}
        ${samp.length ? `<p class="dkp-sec">サンプル</p><div class="dkp-grid">${samp.map(tile).join("")}</div>` : ""}
      </div>
      ${this.opts && this.opts.noEdit ? "" : `<div class="dkw-foot"><button type="button" class="btn sm" data-dkw="toDecks">デッキ編成へ</button></div>`}
    </div>`);
  },
  pick(id) {
    const d = Decks.find(id); if (!d) return;
    const why = this.why(d);
    if (why) { toast(why); return; }
    const o = this.opts || {};
    if (o.onPick) o.onPick(d);   // 友達対戦：Online.setDeck が知らせる
    else if (d.id !== Decks.selectedId()) { Decks.select(d.id); toast(`「${d.name}」を使います`); }
    Sound.play("deckPick"); if (navigator.vibrate) navigator.vibrate(10);
    const t = document.querySelector(`#dkpick .dkp-t[data-id="${CSS.escape(d.id)}"]`);
    document.querySelectorAll("#dkpick .dkp-t.on").forEach(x => x.classList.remove("on"));
    if (t) t.classList.add("on", "picked");
    setTimeout(() => DkWin.close("dkpick", () => { DeckPeek.close(); if (o.after) o.after(d); }), 230);   // 選んだ札が光るのを見せてから閉じる
  }
};
const DeckPeek = {
  id: null, keyMode: false,
  /* 自分のデッキなら、ここで代表カード（一覧に出る絵）を選べる（12-04 オーナー：編集からしか選べなかった） */
  open(id, keyMode) {
    const d = Decks.find(id) || PRESETS.find(x => x.id === id); if (!d) return;
    this.id = id; this.keyMode = !!keyMode;
    const n = deckCount(d), pr = Decks.problems(d), own = Decks.mine().some(x => x.id === id);
    const key = own ? Decks.keyCard(d) : null;
    const el = DkWin.open("dkpeek", `<div class="dkw-in dkpk ${this.keyMode ? "keymode" : ""}" role="dialog" aria-label="${esc(d.name)}の中身">
      <div class="dkw-head"><b>${esc(d.name)}${d.free ? `<small class="ptag">サンプル</small>` : ""}</b><span class="dcount ${n === CONFIG.DECK_SIZE ? "ok" : "bad"}">${n}<small>/${CONFIG.DECK_SIZE}</small></span><button type="button" class="dkw-x" data-dkw="close" data-for="dkpeek" aria-label="閉じる">×</button></div>
      <div class="dkw-body">
        ${own ? `<div class="dkpk-key"><button type="button" class="deb-btn ${this.keyMode ? "main" : ""}" data-dkw="keyMode" data-id="${esc(id)}">${DL_IC.key}<span>${this.keyMode ? "選ぶのをやめる" : "代表カードを選ぶ"}</span></button>
          <p class="hint">${this.keyMode ? "代表カード（一覧に出る絵）にするカードを押してください。" : `代表カード：${key ? esc(key.name) : "（おまかせ）"}`}</p></div>` : ""}
        ${this.keyMode ? "" : pr.length ? `<p class="dprob bad">${esc(Decks.probText(d, true))}</p>` : ""}
        ${this.keyMode ? "" : Decks.curveBig(d.cards)}
        ${this.keyMode ? "" : `<p class="hint">カードを押すと効果を見られます。</p>`}
        ${Decks.stripsHTML(d.cards, "noop", d)}
      </div>
    </div>`, "peek");
    if (key) { const k = el.querySelector(`.dstrip[data-id="${CSS.escape(key.id)}"]`); if (k) k.classList.add("iskey"); }
    if (this.keyMode) el.querySelectorAll(".dstrip[data-id]").forEach(x => { const c = DEF[x.dataset.id]; if (!c || !c.art || Decks.hideArt(c, d)) x.classList.add("nokey"); });
  },
  setKey(cid) {
    const list = Decks.mine(), d = list.find(x => x.id === this.id), c = DEF[cid];
    if (!d || !c) return;
    if (!c.art || Decks.hideArt(c, d)) { toast("絵のないカードは代表カードにできません"); return; }
    d.key = cid;
    if (!Decks.saveMine(list)) { toast("保存できませんでした（サーバーに接続できていません）"); return; }
    Sound.play("deckPick"); toast(`「${c.name}」を代表カードにしました`, "info");
    const id = this.id;
    this.open(id, false);
    // 下の画面の絵も変える
    if (DkWin.isOpen("dkmenu") && DeckMenu.id === id) DeckMenu.open(id);
    if (DkWin.isOpen("dkpick")) DeckPick.render();
    if (document.querySelector("#overlay:not([hidden]) #dbgrid")) { const o = document.getElementById("overlay"), sc = o.scrollTop; Decks.showList(); o.scrollTop = sc; }
    const hd = document.querySelector(".hdeck"); if (hd && typeof homeDeckHTML === "function") hd.outerHTML = homeDeckHTML();
    if (typeof GNav !== "undefined" && GNav.refreshFab) GNav.refreshFab();
  },
  close() { if (DkWin.isOpen("dkpeek")) DkWin.close("dkpeek"); this.id = null; this.keyMode = false; }
};
const DeckMenu = {
  id: null,
  open(id) {
    const d = Decks.find(id); if (!d) return;
    this.id = id;
    const isPreset = !Decks.mine().some(x => x.id === id), pr = Decks.problems(d), on = Decks.selectedId() === id, k = Decks.keyCard(d);
    const st = deckShortWhy(d, pr[0]);
    const b = (act, label, cls = "", dis = "") => `<button type="button" class="btn ${cls}" data-dkw="${act}" data-id="${esc(id)}" ${dis ? "disabled" : ""}>${label}</button>`;
    DkWin.open("dkmenu", `<div class="dkw-in dkm" role="dialog" aria-label="${esc(d.name)}">
      <div class="dkm-head"><span class="dkm-art" ${k && k.art ? `style="background-image:url('${esc(k.art)}')"` : ""}></span>
        <span class="dkm-tt"><b>${esc(d.name)}</b><small>${on ? "使用中" : pr.length ? esc(st || pr[0]) : `${deckCount(d)}枚 ・ 対戦に使えます`}${d.free ? " ・ サンプル" : ""}</small></span>
        <button type="button" class="dkw-x" data-dkw="close" data-for="dkmenu" aria-label="閉じる">×</button></div>
      ${this.confirm === id ? `<div class="dkm-del">
        <p><b>「${esc(d.name)}」を削除しますか？</b><br>元に戻せません。</p>
        <div class="dkm-row">${b("delNo", "やめる")}${b("delYes", "削除する", "danger")}</div>
      </div>` : `<div class="dkm-acts">
        ${Decks.isLtd(d) ? "" : on ? `<span class="dkm-using"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>使用中のデッキ</span>` : b("use", "このデッキを使う", "primary", pr.length)}
        ${isPreset ? b("copy", "コピーして編集") : b("edit", "編集")}
        ${b("peek", "中身を見る")}   <!-- 代表カードは中身の窓の上で選ぶ（12-04 オーナー：メニューの2つ並びは釣り合いが悪い） -->
        ${isPreset ? "" : b("copy", "複製")}
        ${isPreset ? "" : b("del", "デッキを削除", "danger")}
      </div>
      ${pr.length && !on ? `<p class="hint dkm-why">${esc(Decks.probText(d, true))}</p>` : ""}
      <div class="dkm-row dkm-code">${b("code", "コードをコピー", "sm")}${navigator.share ? b("share", "LINE などで送る", "sm") : ""}</div>`}
    </div>`, "menu");
  },
  confirm: null,
  close(after) { this.id = null; this.confirm = null; DkWin.close("dkmenu", after); }
};
/* 窓の中のボタン（data-act ではなく data-dkw で受ける。下の画面のボタンには届かない） */
document.addEventListener("click", e => {
  const pk = e.target.closest && e.target.closest("#dkpeek .dstrip[data-id]");
  if (pk) {
    e.stopPropagation(); e.preventDefault();
    if (DeckPeek.keyMode) { DeckPeek.setKey(pk.dataset.id); return; }
    if (cardRef(pk.dataset.id)) TokenPop.show(pk.dataset.id); return;
  }
  const b = e.target.closest && e.target.closest("[data-dkw]"); if (!b) return;
  e.stopPropagation(); e.preventDefault();
  if (Date.now() < suppressClickUntil) return;
  const a = b.dataset.dkw, id = b.dataset.id;
  switch (a) {
    case "close": {
      const f = b.dataset.for || "";
      if (f === "dkpeek") DeckPeek.close(); else if (f === "dkmenu") DeckMenu.close(); else DkWin.close(f || "dkpick");
      Sound.play("click"); return;
    }
    case "pick": DeckPick.pick(id); return;
    case "peek": Sound.play("click"); DeckPeek.open(id); return;
    case "keyPick": Sound.play("click"); DeckPeek.open(id, true); return;
    case "keyMode": Sound.play("click"); DeckPeek.open(id, !DeckPeek.keyMode); return;
    case "toDecks": { const r = DeckPick.opts && DeckPick.opts.ret; DkWin.close("dkpick", () => { Decks.ret = r || null; Decks.showList(); }); return; }
    // デッキ編成のメニュー
    case "use": {
      const d = Decks.find(id); if (!d || Decks.problems(d).length) return;
      Decks.select(id); Sound.play("deckPick"); toast(`「${d.name}」を使うデッキにしました`);
      DeckMenu.close(() => Decks.showList()); return;
    }
    case "edit": DeckMenu.close(() => handleAct("deckEdit", { dataset: { id } })); return;
    case "copy": DeckMenu.close(() => handleAct("deckCopy", { dataset: { id } })); return;
    // 削除は確認してから。消すのはそのデッキ1つだけ（数が合わないときは何もしない）。保存できなかったら消さない
    case "del": Sound.play("click"); DeckMenu.confirm = id; DeckMenu.open(id); return;
    case "delNo": Sound.play("click"); DeckMenu.confirm = null; DeckMenu.open(id); return;
    case "delYes": {
      const list = Decks.mine(), d = list.find(x => x.id === id); if (!d || DeckMenu.confirm !== id) return;
      const next = list.filter(x => x.id !== id);
      if (next.length !== list.length - 1) return;
      if (!Decks.saveMine(next)) { toast("削除できませんでした（サーバーに接続できていません）"); return; }
      if (Decks.selectedId() === id) Decks.select("");
      Sound.play("destroy"); toast(`「${d.name}」を削除しました`);
      DeckMenu.close(() => Decks.showList()); return;
    }
    case "code": { const d = Decks.find(id); if (!d) return; copyText(deckToCode(d)).then(ok => toast(ok ? "デッキコードをコピーしました" : "コピーできませんでした")); return; }
    case "share": { const d = Decks.find(id); if (!d || !navigator.share) return; navigator.share({ text: `境界の召喚士のデッキ「${d.name}」\n${deckToCode(d)}` }).catch(() => {}); return; }
  }
}, true);
