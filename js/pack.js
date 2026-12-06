/* =========================================================
   パック開封
   ・1パック size 枚（標準5枚）。最後の1枚はレア以上の排出率表（odds.last）で引く
   ・被ったカードもそのまま所持数に加算（ストック）
   ・パックの中身はこの端末で決めるため、詳しい人ならズルはできる（友達同士で遊ぶ前提）
   ========================================================= */

let PACKS = [];
const RARITY_ORDER = ["common", "rare", "sr", "ur", "legend"];

const Packs = {
  last: null, // 直前に開けた結果 { pack, cards: [{id, isNew}] , flipped: [] }

  /* パックの表の絵。パックごとに art があればそれ、なければ第1弾の絵（Gemini：ui/pack-art.webp） */
  /* 銀の袋のパック（上下のギザギザ・光の反射）。shop＝選ぶ画面、big＝開ける画面、mini＝10連の扇 */
  foilHTML(p, cls = "", extra = "") {
    const art = this.art(p), m = p.name.match(/^(第\S+)\s+(.+)$/), no = m ? m[1] : "", nm = m ? m[2] : p.name;
    const bg = art ? `style="background-image:url('${esc(art)}')"` : "";
    // 上の切り口より上（foil-cap）は別の部品。なぞると、そこだけが破れて持ち上がる
    return `<span class="foil ${cls}">
      <span class="foil-body ${art ? "has-art" : ""}" ${bg}>
        <span class="foil-logo"><small>境界の召喚士</small><b>${esc(nm)}</b>${no ? `<em>${esc(no)}</em>` : ""}</span>
        ${extra}
        <span class="foil-metal"></span><span class="foil-shine"></span>
      </span>
      <span class="foil-crimp b"></span>
      <span class="foil-cap"><span class="foil-crimp t"></span><span class="foil-capbody" ${bg}><span class="foil-metal"></span></span></span>
      <span class="foil-rip"></span>
      ${cls === "big" ? `<span class="foil-guide"><i></i></span>` : ""}
    </span>`;
  },
  art(pack) { return pack.art || (pack.id === "pack1" ? "ui/pack-art.webp" : ""); },

  pool(pack) {
    const ids = pack.cards.length ? pack.cards : CARDS.map(c => c.id);
    return ids.map(id => DEF[id]).filter(c => c && c.limit > 0);
  },

  rollRarity(table) {
    const ent = RARITY_ORDER.map(r => [r, Math.max(0, +table[r] || 0)]);
    const total = ent.reduce((a, [, w]) => a + w, 0);
    let x = Math.random() * (total || 1);
    for (const [r, w] of ent) { if ((x -= w) < 0) return r; }
    return "common";
  },

  rollCard(pack, table) {
    const pool = this.pool(pack);
    let r = this.rollRarity(table);
    // そのレア度のカードが入っていなければ、1つ下のレア度から選ぶ
    for (let i = RARITY_ORDER.indexOf(r); i >= 0; i--) {
      const list = pool.filter(c => c.rarity === RARITY_ORDER[i]);
      if (list.length) return list[Math.floor(Math.random() * list.length)].id;
    }
    return pool.length ? pool[Math.floor(Math.random() * pool.length)].id : null;
  },

  /* パラレル：1パックごとに PARA_RATE（0.1%単位）で当たりを引き、当たったら、まだ持っていないパラレルから1つを選ぶ。
     出せるパラレルがないパックでは引かない。当たると最後の1枚が「元のカード＋別イラスト」になる */
  paraRate() { return Math.max(0, Math.min(1000, +CONFIG.PARA_RATE || 0)) / 1000; },
  rollPara(pack, skip, test) {
    if (typeof Skins === "undefined" || !this.paraRate()) return null;
    // test（運営のテスト開封）：持っているかは見ない（何も持っていない人と同じ条件）
    const cands = test ? SKINS.filter(s => Skins.isPara(s) && Skins.ready(s) && this.pool(pack).some(c => c.id === s.card) && !(skip && skip.has(s.id))) : Skins.paraCands(this.pool(pack).map(c => c.id), skip);
    if (!cands.length || (!(test && this.forcePara) && Math.random() >= this.paraRate())) return null;
    return cands[Math.floor(Math.random() * cands.length)];
  },
  /* このパックから出るパラレル（絵があるものだけ）と、そのうち持っているもの */
  paraList(pack) { if (typeof Skins === "undefined") return []; const ids = new Set(this.pool(pack).map(c => c.id)); return SKINS.filter(s => Skins.isPara(s) && Skins.ready(s) && ids.has(s.card)); },
  paraOwned(pack) { return this.paraList(pack).filter(s => Skins.owned(s)); },
  paraArt(x) { const s = x && x.para && typeof Skins !== "undefined" && Skins.get(x.para); return s && s.art ? s.art : ""; },
  /* カードの絵（パラレルなら別イラスト）と、パラレルの印 */
  cardOf(x) { const a = this.paraArt(x); return cardHTML(DEF[x.id], { look: a ? { a } : null, static: true }); },
  paraTag(x) { return x && x.para ? `<span class="paratag">★パラレル</span>` : ""; },

  /* n パックまとめて開ける（10連は n=10）。結果は1パックずつ（rows）にも分けて持つ */
  open(pack, byTicket, n = 1, test = false) {
    if (test) return this.openTest(pack, n);
    if (Account.status !== "ready" && Account.status !== "offline") return { ok: false, msg: "アカウントを読み込めていないため、パックを開けられません。" };
    const sr = byTicket === "sr";   // SR以上確定パック券：最後の1枚が必ず SR 以上
    if (sr && Account.srTickets < n) return { ok: false, msg: "SR以上確定パック券を持っていません。" };
    if (byTicket && !sr && Account.tickets < n) return { ok: false, msg: n > 1 ? `パック券が${n}枚ありません。` : "パック券を持っていません。" };
    if (!byTicket && Account.gold < pack.price * n) return { ok: false, msg: `Gが足りません（あと${pack.price * n - Account.gold}G）` };
    const before = { ...Account.data.cards };
    const seen = {};
    const rows = [], ids = [], paras = new Set();
    for (let k = 0; k < n; k++) {
      const row = [];
      const para = this.rollPara(pack, paras);
      for (let i = 0; i < pack.size; i++) {
        const isLast = i === pack.size - 1;
        const last = sr ? { ...pack.odds.last, common: 0, rare: 0 } : pack.odds.last;
        const id = para && isLast ? para.card : this.rollCard(pack, isLast ? last : pack.odds.normal);   // パラレルは最後の1枚
        if (!id) continue;
        const isNew = !before[id] && !seen[id]; seen[id] = true;
        row.push({ id, isNew, ...(para && isLast ? { para: para.id } : {}) }); ids.push(id);
      }
      if (para) paras.add(para.id);
      rows.push(row);
    }
    // パラレル：別イラストを持ち物にして、そのカードの絵にしておく（カードの詳細で元の絵に戻せる）
    if (paras.size) {
      Account.data.skins = [...new Set([...(Account.data.skins || []), ...paras])];
      const alt = { ...(Account.data.alt || {}) }; paras.forEach(pid => { const s = Skins.get(pid); if (s) alt[s.card] = pid; }); Account.data.alt = alt;
      if (typeof Skins.apply === "function") Skins.apply();
    }
    if (typeof Quest !== "undefined") Quest.add("pack", n);
    if (typeof Titles !== "undefined") Titles.bump("packs", n);
    // 開封の履歴（直近100パック分）。カードと同じ保存で一緒に残す
    const log = Array.isArray(Account.data.packLog) ? Account.data.packLog : [];
    const t = Date.now();
    rows.forEach(row => { const pp = row.find(x => x.para); log.push({ t, p: pack.id, c: row.map(x => x.id), ...(pp ? { pp: pp.para } : {}) }); });
    Account.data.packLog = log.slice(-100);
    if (n > 1) {
      if (byTicket) Account.data.tickets -= n; else Account.data.gold -= pack.price * n;
      Account.addCards(ids);
      this.last = { pack, rows, multi: n, stage: "pack", shown: false, byTicket: !!byTicket, ready: this.preload(ids, [...paras]) };
      this.detailId = null;
      return { ok: true };
    }
    const cards = rows[0];
    // めくる順番：レア度の低い順（いちばんレアなカードが最後に出る）
    const rank = x => x.para ? 99 : RARITY_ORDER.indexOf(DEF[x.id].rarity);   // パラレルはいちばん最後
    cards.sort((a, b) => rank(a) - rank(b));
    if (sr) Account.data.srTickets -= 1; else if (byTicket) Account.data.tickets -= 1; else Account.data.gold -= pack.price;
    Account.addCards(cards.map(x => x.id));
    // stage: pack（未開封）→ reveal（1枚ずつ）→ done（一覧）
    this.last = { pack, cards, stage: "pack", idx: 0, faceUp: false, byTicket: !!byTicket, ready: this.preload(cards.map(x => x.id), [...paras]) };
    this.detailId = null;
    return { ok: true };
  },

  /* ---------- 運営のテスト開封（11-30）：G・カード・パラレル・履歴はどれも増えない。閉じているパック（公開前）も引ける ---------- */
  rollPack(pack, paras) {
    const para = this.rollPara(pack, paras, true), row = [];
    for (let i = 0; i < pack.size; i++) {
      const isLast = i === pack.size - 1;
      const id = para && isLast ? para.card : this.rollCard(pack, isLast ? pack.odds.last : pack.odds.normal);
      if (id) row.push({ id, isNew: false, ...(para && isLast ? { para: para.id } : {}) });
    }
    if (para) paras.add(para.id);
    return row;
  },
  openTest(pack, n) {
    const paras = new Set(), rows = Array.from({ length: n }, () => this.rollPack(pack, paras));
    if (n > 1) { this.last = { pack, rows, multi: n, stage: "pack", shown: false, test: true, ready: this.preload(rows.flat().map(x => x.id), [...paras]) }; this.detailId = null; return { ok: true }; }
    const cards = rows[0], rank = x => x.para ? 99 : RARITY_ORDER.indexOf(DEF[x.id].rarity);
    cards.sort((a, b) => rank(a) - rank(b));
    this.last = { pack, cards, stage: "pack", idx: 0, faceUp: false, test: true, ready: this.preload(cards.map(x => x.id), [...paras]) };
    this.detailId = null;
    return { ok: true };
  },
  /* 1000パック分を引いた集計（画面には出さず、数だけ） */
  testStats(pack, n = 1000) {
    const paras = new Set(), byR = {}, byId = {}; let legendPacks = 0, paraN = 0;
    for (let k = 0; k < n; k++) {
      const row = this.rollPack(pack, paras);
      if (row.some(x => x.para)) paraN++;
      if (row.some(x => DEF[x.id].rarity === "legend")) legendPacks++;
      row.forEach(x => { const r = DEF[x.id].rarity; byR[r] = (byR[r] || 0) + 1; if (r === "legend" || r === "ur") byId[x.id] = (byId[x.id] || 0) + 1; });
    }
    this.stat = { pack, n, byR, byId, legendPacks, paraN, paraKinds: paras.size };
  },
  statHTML() {
    const T = this.stat; if (!T) return "";
    const all = T.n * T.pack.size, pct = (a, b) => (a / b * 100).toFixed(2) + "%";
    const list = r => this.pool(T.pack).filter(c => c.rarity === r).map(c => `<li>${esc(c.name)}<b>${T.byId[c.id] || 0}枚</b></li>`).join("");
    return `<div class="dmodal" data-act="packStatClose"><div class="dmodal-in pk-oddsbox pk-stat" role="dialog" aria-label="テスト集計" data-act="noop">
      <b class="dm-name">テスト集計（運営用）</b><small class="hint">${esc(T.pack.name)}・${T.n}パック（${all}枚）。G もカードも増えていません</small>
      <table><tr><th>レア度</th><th>枚数</th><th>割合</th></tr>${RARITY_ORDER.map(r => `<tr><td>${RARITY_SHORT[r]}</td><td>${T.byR[r] || 0}</td><td>${pct(T.byR[r] || 0, all)}</td></tr>`).join("")}</table>
      <p>レジェンドが1枚以上出たパック：<b>${T.legendPacks}</b>（${pct(T.legendPacks, T.n)}）<br>パラレルが出たパック：<b>${T.paraN}</b>（${pct(T.paraN, T.n)}。設定は ${+(this.paraRate() * 100).toFixed(2)}%）<br><small>パラレルは同じものが2回出ないので、種類がなくなると出なくなります（今回 ${T.paraKinds} 種）</small></p>
      <details><summary>レジェンド・UR の内訳</summary><ul class="pk-statlist">${list("legend")}${list("ur")}</ul></details>
      <div class="pre-btns"><button type="button" class="btn" data-act="packStat" data-id="${esc(T.pack.id)}">もう一度 ${T.n}パック</button><button type="button" class="btn" data-act="packStatClose">閉じる</button></div></div></div>`;
  },

  /* ---------- 画面 ---------- */
  /* パックの選択：弾ごとのパックを横に並べ、スワイプ（またはタブ）で選ぶ */
  shortName(p) { return p.set ? `第${p.set.replace("-", "弾-")}${p.set.includes("-") ? "" : "弾"}` : "第1弾"; },   // 「第3」ではなく「第3弾」（11-30）
  showShop(msg) {
    this.logOpen = false;
    const admin = typeof adminOn === "function" && adminOn();
    const open = PACKS.filter(p => (p.open && setOpen(p.set)) || admin);   // 運営は公開前のパックも見られる（テスト開封だけできる）
    const acctNote = Account.status === "ready" ? "" : Account.status === "offline" ? `<p class="callout warn"><b>オフラインです</b>通信できるところで開き直してから、パックを開けてください。</p>`
      : Account.status === "free" ? `<p class="callout"><b>試遊モード</b>パックは開けません（すべてのカードを使えます）。</p>`
      : `<p class="callout warn"><b>アカウントを読み込めていません</b>通信状態を確認して、開き直してください。</p>`;
    const can = ["ready", "offline"].includes(Account.status);
    if (!open.some(p => p.id === this.cur)) this.cur = open.length ? open[open.length - 1].id : null;   // 初めは最新の弾
    if (can && Account.data && !(Account.data.packLog || []).length && !this.firstSet && open.length) { this.firstSet = true; this.cur = open[0].id; }   // はじめて開く人は第1弾から（CPU戦の初級〜上級も第1弾のカードだけ）
    const title = p => { const m = p.name.match(/^(第\S+)\s+(.+)$/); return m ? { no: m[1], nm: m[2] } : { no: "", nm: p.name }; };
    const slide = p => {
      const pool = this.pool(p), cnt = r => pool.filter(c => c.rarity === r).length;
      const got = Account.status === "free" ? 0 : pool.filter(c => Account.owned(c.id) > 0).length;
      const ten = p.price * 10, t = title(p), art = this.art(p);
      const tk = Account.tickets, srt = Account.srTickets;
      return `<section class="pk2 ${p.id === this.cur ? "on" : ""} ${this.paraList(p).length ? "" : "nopara"}" data-pk="${esc(p.id)}" aria-label="${esc(p.name)}">
        <div class="pk2-stage">${this.foilHTML(p, "shop", `<span class="foil-size">${p.size}枚入り</span>`)}</div>
        <div class="pk2-meta">
          ${Account.status === "free" ? "" : `<div class="pk2-got"><span>集めたカード <b>${got}</b>/${pool.length}</span><i><s style="width:${pool.length ? Math.round(got / pool.length * 100) : 0}%"></s></i></div>`}
          <div class="pk2-rar">${RARITY_ORDER.map(r => `<span><i class="rtag r-${r}">${RARITY_SHORT[r]}</i>${cnt(r)}</span>`).join("")}</div>
          ${(() => { const pl = this.paraList(p); // パラレルのないパックにも同じ高さの空きを置く（パックごとに絵の大きさが変わらないように。11-30）
            return pl.length ? `<div class="pk2-para"><span>★パラレル（別イラスト）入り</span><span>ゲット <b>${Account.status === "free" ? 0 : this.paraOwned(p).length}</b>/${pl.length}種</span></div>` : ""; })()}
        </div>
        <div class="pk-buy">
          <button type="button" class="pk-btn one pkb" data-act="packOpen" data-id="${esc(p.id)}" ${Account.gold < p.price || !can ? "disabled" : ""}><span class="pkb-ic"><img src="ui/ic/packs.webp" alt="" draggable="false"></span><span class="pkb-t"><small>1パック</small><b><img class="pkb-g" src="ui/cur-gold.webp" alt="" draggable="false">${p.price.toLocaleString()}</b></span></button>
          <button type="button" class="pk-btn ten pkb" data-act="packOpen10" data-id="${esc(p.id)}" ${Account.gold < ten || !can ? "disabled" : ""}><span class="pkb-ic ten"><img src="ui/ic/packs.webp" alt="" draggable="false"><img src="ui/ic/packs.webp" alt="" draggable="false"><i>×10</i></span><span class="pkb-t"><small>10パック</small><b><img class="pkb-g" src="ui/cur-gold.webp" alt="" draggable="false">${ten.toLocaleString()}</b></span></button>
        </div>
        ${tk > 0 || srt > 0 ? `<div class="pk-tk">
          ${srt > 0 ? `<button type="button" class="pk-chip sr" data-act="packOpenSR" data-id="${esc(p.id)}" ${can ? "" : "disabled"}>SR確定券で開ける<small>${srt}枚</small></button>` : ""}
          ${tk > 0 ? `<button type="button" class="pk-chip" data-act="packOpenTicket" data-id="${esc(p.id)}" ${can ? "" : "disabled"}>券で1パック<small>${tk}枚</small></button>` : ""}
          ${tk >= 10 ? `<button type="button" class="pk-chip" data-act="packOpenTicket10" data-id="${esc(p.id)}" ${can ? "" : "disabled"}>券で10パック</button>` : ""}
        </div>` : ""}
        ${admin ? `<div class="pk-admin"><small>運営テスト（G・カードは増えない）${p.open && setOpen(p.set) ? "" : "・<b>公開前</b>"}</small>
          <button type="button" class="pk-chip" data-act="packTest" data-id="${esc(p.id)}">1パック</button>
          <button type="button" class="pk-chip" data-act="packTest10" data-id="${esc(p.id)}">10パック</button>
          <button type="button" class="pk-chip" data-act="packStat" data-id="${esc(p.id)}">1000パック集計</button>
          <button type="button" class="pk-chip" data-act="packTestPara" data-id="${esc(p.id)}" ${this.paraList(p).length ? "" : "disabled"}>パラレル確定で1パック</button></div>` : ""}
        <div class="pk2-links">
          <button type="button" class="linkbtn" data-act="packList" data-id="${esc(p.id)}">封入カード</button>
          <button type="button" class="linkbtn" data-act="packOdds" data-id="${esc(p.id)}">排出率</button>
          <button type="button" class="linkbtn" data-act="packLog">開封履歴</button>
        </div>
      </section>`;
    };
    openOverlay(`<div class="panel wide pkshop nv-on nv-t-packs">
      <div class="topbar"><button type="button" class="btn sm" data-act="back">← 戻る</button><b>パック</b>${goldTag(Account.gold)}</div>
      ${acctNote}
      ${msg ? `<p class="callout warn">${esc(msg)}</p>` : ""}
      ${open.length ? `
        <div class="pk2-tabs ${open.length === 1 ? "one" : ""}" role="tablist">${open.map(p => `<button type="button" role="tab" data-act="packPick" data-id="${esc(p.id)}" aria-selected="${p.id === this.cur}"><small>${esc(this.shortName(p))}</small>${esc(title(p).nm)}</button>`).join("")}</div>
        <div class="pk2-track ${open.length === 1 ? "one" : ""}" id="pk-track">${open.map(slide).join("")}</div>
        ${this.oddsHTML()}${this.statHTML()}`
        : `<p class="callout">今は買えるパックがありません。</p>`}
    </div>`, "start", true);
    this.bindTrack();
    if (typeof Guide !== "undefined") try { Guide.packHint(); } catch (e) { console.error(e); }
  },
  /* 排出率の小窓 */
  oddsHTML() {
    const p = this.oddsId && PACKS.find(x => x.id === this.oddsId); if (!p) return "";
    return `<div class="dmodal" data-act="packOddsClose"><div class="dmodal-in pk-oddsbox" role="dialog" aria-label="排出率" data-act="noop">
      <b class="dm-name">排出率</b><small class="hint">${esc(p.name)}・最後の1枚はレア以上</small>
      <table><tr><th></th>${RARITY_ORDER.map(r => `<th>${RARITY_SHORT[r]}</th>`).join("")}</tr>
        <tr><td>1〜${p.size - 1}枚目</td>${RARITY_ORDER.map(r => `<td>${p.odds.normal[r]}%</td>`).join("")}</tr>
        <tr><td>${p.size}枚目</td>${RARITY_ORDER.map(r => `<td>${p.odds.last[r]}%</td>`).join("")}</tr></table>
      ${this.paraOddsHTML(p)}
      <button type="button" class="btn" data-act="packOddsClose">閉じる</button></div></div>`;
  },
  paraOddsHTML(p) {
    if (typeof Skins === "undefined" || !this.paraRate()) return "";
    const all = SKINS.filter(s => Skins.isPara(s) && Skins.ready(s) && this.pool(p).some(c => c.id === s.card));
    if (!all.length) return "";
    const left = Skins.paraCands(this.pool(p).map(c => c.id)).length;
    return `<p class="pk-para"><b>★パラレル</b>1パックにつき${+(this.paraRate() * 100).toFixed(2)}%で、最後の1枚が別イラスト付きのカードになります（元のカード1枚＋別イラスト）。持っていないパラレルから選ばれます。<small>このパックのパラレル：まだ持っていない ${left}/${all.length}種${left ? "" : "（全部持っているので、もう出ません）"}</small></p>`;
  },
  /* パックの画面の高さを、下のメニューのすぐ上までに合わせる（12-05 オーナー：iPhone では下に空きがあり、パックが小さかった。
     100dvh の計算はアプリとして開いたときに合わないことがあるので、実際の位置から決める） */
  fitShop() {
    const pn = document.querySelector(".panel.pkshop"); if (!pn) return;
    const nav = document.getElementById("gnav");
    const bottom = nav && !nav.hidden ? nav.getBoundingClientRect().top : innerHeight;
    const top = pn.getBoundingClientRect().top + (document.getElementById("overlay").scrollTop || 0);
    const h = Math.floor(bottom - top - 8);
    if (h > 300) pn.style.height = h + "px";
  },
  /* 横並びのパック：真ん中に来たパックを「選択中」にして、タブと合わせる */
  bindTrack() {
    const tr = $("#pk-track"); if (!tr) return;
    this.fitShop();
    if (!this.fitBound) { this.fitBound = true; addEventListener("resize", () => this.fitShop()); }
    const slides = [...tr.querySelectorAll(".pk2")];
    const center = (el, smooth) => tr.scrollTo({ left: el.offsetLeft - (tr.clientWidth - el.clientWidth) / 2, behavior: smooth && !Motion.reduced ? "smooth" : "auto" });
    const cur = slides.find(s => s.dataset.pk === this.cur);
    if (cur) center(cur, false);
    // 上の弾のタブ：選んでいる弾を真ん中へ（開いたとき第3弾が右に隠れていた 11-30）。ページごと動かさないよう scrollLeft で動かす
    const tabTo = (id, smooth) => {
      const bar = document.querySelector(".pk2-tabs"), tab = bar && bar.querySelector(`[data-id="${CSS.escape(id)}"]`);
      if (tab) bar.scrollTo({ left: tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2, behavior: smooth && !Motion.reduced ? "smooth" : "auto" });
    };
    tabTo(this.cur, false);
    this.pickTo = (id) => { const el = slides.find(s => s.dataset.pk === id); if (el) center(el, true); };
    let raf = 0;
    const mark = () => {
      raf = 0;
      const mid = tr.scrollLeft + tr.clientWidth / 2;
      let best = slides[0], bd = Infinity;
      slides.forEach(s => { const d = Math.abs(s.offsetLeft + s.clientWidth / 2 - mid); if (d < bd) { bd = d; best = s; } });
      if (!best || best.dataset.pk === this.cur && best.classList.contains("on")) return;
      this.cur = best.dataset.pk;
      slides.forEach(s => s.classList.toggle("on", s === best));
      document.querySelectorAll(".pk2-tabs [role=tab]").forEach(b => b.setAttribute("aria-selected", b.dataset.id === this.cur));
      tabTo(this.cur, true);
    };
    tr.addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(mark); }, { passive: true });
    // 横にはみ出しているパックを押したら、そのパックを真ん中へ
    tr.addEventListener("click", e => {
      const s = e.target.closest(".pk2");
      if (s && !s.classList.contains("on")) { e.stopPropagation(); e.preventDefault(); center(s, true); }
    }, true);
  },

  /* 当たったカードの絵を先に読み込んでおく（めくったときに絵が遅れて出ないように） */
  preload(ids, paras = []) {
    const arts = [...new Set([...ids.map(id => DEF[id] && DEF[id].art), ...paras.map(p => (Skins.get(p) || {}).art)].filter(Boolean))];
    return Promise.all(arts.map(src => { const im = new Image(); im.decoding = "async"; im.src = src; return (im.decode ? im.decode() : Promise.resolve()).catch(() => {}); }));
  },
  whenReady(L, fn) {
    let done = false;
    const go = () => { if (done) return; done = true; if (this.last === L) fn(); };
    (L.ready || Promise.resolve()).then(go);
    setTimeout(go, 1500);   // 通信が遅くても1.5秒で先へ
  },

  /* 開封履歴：直近100パック。新しい順、10連は1つにまとめる */
  showLog() {
    this.listId = null;
    const log = (Account.data && Account.data.packLog) || [];
    const groups = [];
    log.slice().reverse().forEach(e => { const g = groups[groups.length - 1]; if (g && g.t === e.t && g.p === e.p) g.rows.push(e.c); else groups.push({ t: e.t, p: e.p, rows: [e.c] }); });
    const fmt = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
    openOverlay(`<div class="panel wide">
      <div class="topbar"><button type="button" class="btn sm" data-act="packs">← パック</button><b>開封履歴</b></div>
      <p class="lead small">直近${Math.min(log.length, 100)}パック分（最大100パック）。新しい順です。名前を押すと効果を見られます。</p>
      ${groups.length ? groups.map(g => {
        const all = g.rows.flat(), pk = PACKS.find(x => x.id === g.p);
        return `<section class="lg-item"><div class="lg-head"><b>${g.rows.length > 1 ? `${g.rows.length}パック` : "1パック"}</b><span>${esc(pk ? pk.name : g.p)}</span><time>${fmt(g.t)}</time></div>
          <div class="lg-cards">${[...all].sort((a, b) => RARITY_ORDER.indexOf((DEF[b] || {}).rarity) - RARITY_ORDER.indexOf((DEF[a] || {}).rarity)).map(id => DEF[id] ? `<button type="button" class="lg-c r-${DEF[id].rarity}" data-act="packDetail" data-id="${esc(id)}"><i class="rtag r-${DEF[id].rarity}">${RARITY_SHORT[DEF[id].rarity]}</i>${esc(DEF[id].name)}</button>` : "").join("")}</div></section>`;
      }).join("") : `<p class="callout">まだ履歴はありません（この機能を入れたあとに開けたパックから残ります）。</p>`}
      ${this.detailHTML()}
    </div>`, "start", true);
    this.logOpen = true;
  },

  /* 封入カードの一覧（レア度ごと） */
  showList(id) {
    const p = PACKS.find(x => x.id === id); if (!p) return this.showShop();
    this.listId = id; this.logOpen = false;
    const pool = this.pool(p);
    const byCost = (a, b) => a.cost - b.cost || a.name.localeCompare(b.name, "ja");
    openOverlay(`<div class="panel wide">
      <div class="topbar"><button type="button" class="btn sm" data-act="packs">← パック</button><b>封入カード</b></div>
      <p class="lead small">「${esc(p.name)}」から出るカード、全${pool.length}種です。カードを押すと効果を見られます。</p>
      ${(() => { const pl = this.paraList(p); if (!pl.length) return ""; const got = pl.filter(s => Skins.owned(s));
        return `<h3 class="sec"><span class="pl-paratag">★パラレル</span>別イラスト<small class="hint">ゲット ${got.length}/${pl.length}種</small></h3>
          <p class="hint small">1パックにつき${+(this.paraRate() * 100).toFixed(2)}%で、最後の1枚が別イラスト付きになります。まだ出ていないパラレルは、絵が見えません。</p>
          <div class="pl-grid pl-paras">${pl.map(s => { const c = DEF[s.card], own = Skins.owned(s);
            return `<div class="pl-para ${own ? "own" : "no"}">${own ? `<img src="${esc(s.art)}" alt="${esc(s.name)}" loading="lazy">` : `<span class="pl-q">？</span>`}<small>${esc(c ? c.name : "")}</small><b>${own ? esc(s.name) : "未入手"}</b></div>`; }).join("")}</div>`; })()}
      ${[...RARITY_ORDER].reverse().map(r => {
        const list = pool.filter(c => c.rarity === r).sort(byCost);
        if (!list.length) return "";
        return `<h3 class="sec"><i class="rtag r-${r}">${RARITY_SHORT[r]}</i>${RARITY[r]}<small class="hint">${list.length}種</small></h3>
          <div class="pl-grid">${list.map(c => `<button type="button" class="pl-card" data-act="packDetail" data-id="${esc(c.id)}" aria-label="${esc(c.name)}">${cardHTML(c, { look: null, static: true })}${Account.owned(c.id) ? `<span class="pl-own">所持${Account.owned(c.id)}</span>` : ""}</button>`).join("")}</div>`;
      }).join("")}
      ${this.detailHTML()}
    </div>`, "start", true);
  },

  showOpening() {
    const L = this.last; if (!L) return;
    if (L.multi) return L.stage === "pack" ? this.showPack() : this.showMulti();
    if (L.stage === "pack") return this.showPack();
    if (L.stage === "reveal") return this.showReveal();
    this.showSummary();
  },

  /* 未開封のパック。タップで破る */
  showPack() {
    const L = this.last;
    // iPhone：前の画面の慣性スクロールが残って、パックが画面外に出たままになるのを防ぐ
    const ov = $("#overlay"); ov.style.overflow = "hidden"; ov.scrollTop = 0;
    requestAnimationFrame(() => { ov.scrollTop = 0; requestAnimationFrame(() => { ov.scrollTop = 0; ov.style.overflow = ""; }); });
    // 開ける前からパックが光る：レジェンドかパラレルが入っていると、2回に1回（11-30。試しの間は運営だけ）
    if (L.pre == null) { const all = L.multi ? L.rows.flat() : L.cards, para = all.some(x => x.para), leg = all.some(x => DEF[x.id].rarity === "legend");
      L.pre = !(typeof adminOn === "function" && adminOn()) || Motion.reduced ? "" : para && Math.random() < .5 ? "pre-para" : leg && Math.random() < .5 ? "pre-legend" : ""; }
    openOverlay(`<div class="openstage ${L.pre}">
      <div class="os-top">${goldTag(Account.gold)}</div>
      <div class="bp-wrap ${L.multi ? "fan" : ""}">
        ${L.multi ? Array.from({ length: L.multi }, (_, i) => `<span class="fan-i" style="--k:${i - (L.multi - 1) / 2};--d:${i}">${this.foilHTML(L.pack, "mini")}</span>`).join("") : ""}
        <button type="button" class="bigpack ${L.multi ? "multi" : ""}" data-act="packTear" aria-label="パックを開ける（横になぞる）">
          ${L.multi ? "" : this.foilHTML(L.pack, "big", `<span class="foil-size">${L.pack.size}枚入り</span>`)}
        </button>
      </div>
      <p class="os-hint">${Motion.reduced ? "タップして開ける" : L.multi ? "パックの上を横になぞって、全部開けよう" : "上の線を横になぞって開けよう"}</p>
      <button type="button" class="os-skip" data-act="packQuick" aria-label="すぐに開けて結果を見る">すぐ開ける<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l7 7-7 7M12 5l7 7-7 7"/></svg></button>
    </div>`, "start", true);
    if (!Motion.reduced) this.bindTear();
  },

  /* 1枚ずつめくる */
  showReveal(burst) {
    const L = this.last, x = L.cards[L.idx], c = DEF[x.id];
    const r = x.para ? 4 : RARITY_ORDER.indexOf(c.rarity);   // パラレルはレジェンドと同じ演出
    // パラレル：表にする前に専用の演出をはさむ（めくらずに表で出る流れでも必ず通る）
    if (!L.faceUp && x.para && !Motion.reduced && !L.pfDone) { L.pfDone = true; this.busy = true; this.paraFx(() => { this.busy = false; this.showReveal(burst); }); return; }
    // 全部表のまま出す（1枚につき1回のタップか、横に払うだけで次へ）。SR以上が出てきた瞬間は光と音で知らせる（オーナー 11-20）
    if (!L.faceUp) { L.faceUp = true; burst = r >= 2; Sound.play(r >= 2 ? "rare" : "flip", r); if (r >= 3 && !Motion.reduced && typeof Motion.cutin === "function") Motion.cutin(x.id, ME, x.para ? "パラレル 獲得！" : x.isNew ? "NEW 獲得！" : "獲得！", { art: this.paraArt(x) }); }
    const isLast = L.idx === L.cards.length - 1;
    openOverlay(`<div class="openstage">
      <div class="os-top">
        <span class="os-count">${L.idx + 1} / ${L.cards.length}</span>
      </div>
      <div class="os-slot r-${c.rarity} ${L.faceUp ? "shown" : ""} ${burst ? "burst" : ""}">
        <span class="os-stack" aria-hidden="true">${Array.from({ length: Math.min(4, L.cards.length - L.idx - 1) }, (_, i) => `<i style="--i:${i + 1}"></i>`).join("")}</span>
        ${L.faceUp
          ? `<button type="button" class="os-card ${x.para ? "para" : ""}" data-act="packNext" aria-label="次へ">${this.cardOf(x)}</button>
             <div class="os-info">
               ${this.paraTag(x)}<span class="rtag r-${c.rarity}">${RARITY[c.rarity]}</span>${x.isNew ? `<span class="newtag">NEW</span>` : ""}
               <b>${esc(c.name)}</b>
             </div>`
          : `<button type="button" class="os-back ${r >= 2 ? "glow" : ""} ${isLast && L.cards.length > 1 ? "last" : ""}" data-act="packFlip" aria-label="めくる">
             </button>`}
      </div>
      <p class="os-hint">${L.faceUp ? (isLast ? "タップで結果へ" : "タップで次のカード") : isLast && L.cards.length > 1 ? "最後の1枚（レア以上）" : "タップしてめくる"}</p>
      <button type="button" class="os-skip" data-act="packSkip" aria-label="飛ばして結果を見る">飛ばす<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l7 7-7 7M12 5l7 7-7 7"/></svg></button>
      <div class="os-dots">${L.cards.map((_, i) => `<i class="${i < L.idx || (i === L.idx && L.faceUp) ? "on" : ""}"></i>`).join("")}</div>
    </div>`, "start", true);
    if (L.faceUp) this.bindSwipe();
  },

  /* めくったカードを横に払うと次へ（タップでも次へ） */
  bindSwipe() {
    const card = $(".os-card"); if (!card) return;
    let st = null;
    card.addEventListener("pointerdown", e => { st = { x: e.clientX, y: e.clientY, dx: 0 }; try { card.setPointerCapture(e.pointerId); } catch (x) {} card.style.transition = "none"; });
    card.addEventListener("pointermove", e => { if (!st) return; st.dx = e.clientX - st.x; card.style.transform = `translateX(${st.dx}px) rotate(${st.dx / 18}deg)`; });
    const up = e => {
      if (!st) return; const dx = st.dx; st = null; card.style.transition = "";
      if (Math.abs(dx) > 60) { suppressClickUntil = Date.now() + 400; card.style.transform = `translateX(${dx > 0 ? 130 : -130}vw) rotate(${dx > 0 ? 30 : -30}deg)`; Sound.play("flip"); setTimeout(() => this.next(), 220); }
      else card.style.transform = "";
    };
    card.addEventListener("pointerup", up); card.addEventListener("pointercancel", up);
  },
  /* 開封結果：4枚入りは2×2、5枚入りは上3枚＋下2枚。カードごとに NEW か「所持 1→2」と、デッキに入れられる数の丸 */
  showSummary() {
    const L = this.last, n = L.cards.length;
    const inPack = {}; L.cards.forEach(x => inPack[x.id] = (inPack[x.id] || 0) + 1);
    const seen = {};
    const best = L.cards.find(x => x.para) || L.cards.reduce((a, x) => RARITY_ORDER.indexOf(DEF[x.id].rarity) > RARITY_ORDER.indexOf(DEF[a.id].rarity) ? x : a, L.cards[0]);
    const newN = L.cards.filter(x => x.isNew).length;
    const card = x => {
      const c = DEF[x.id], now = Account.owned(x.id);
      seen[x.id] = (seen[x.id] || 0) + 1;
      const after = now - inPack[x.id] + seen[x.id], before = after - 1;   // 同じカードが2枚出たときも1枚ずつ数える
      const lim = cardLimit(c, CONFIG), pips = Math.max(1, Math.min(lim, 3));
      const pip = Array.from({ length: pips }, (_, i) => `<i class="${i < after ? "on" : ""} ${i === after - 1 ? "nw" : ""}"></i>`).join("");
      return `<button type="button" class="rs-card r-${c.rarity}" data-act="packDetail" data-id="${esc(c.id)}" aria-label="${esc(c.name)}の効果を見る">
        <span class="rs-fr ${x.para ? "para" : ""}">${this.cardOf(x)}${x.isNew ? `<span class="rs-new">NEW</span>` : ""}</span>
        <span class="rs-tag"><i class="rtag r-${c.rarity}">${RARITY_SHORT[c.rarity]}</i>${this.paraTag(x)}</span>
        <span class="rs-own">${x.isNew ? `<em>NEW</em>` : `所持 ${before}<span aria-hidden="true">→</span><b>${after}</b>`}<span class="rs-pip" aria-label="デッキに入れられるのは${lim}枚まで">${pip}</span>${after > CONFIG.COPY_MAX ? `<small>余り${after - CONFIG.COPY_MAX}</small>` : ""}</span>
      </button>`;
    };
    openOverlay(`<div class="panel wide rs">
      <div class="topbar"><button type="button" class="btn sm" data-act="packs">← パック</button><b>${L.test ? "テスト開封（運営）" : "開封結果"}</b>${goldTag(Account.gold)}</div>
      <div class="rs-head"><small>${esc(L.pack.name)}</small>
        <p>${newN ? `<b class="rs-newn">NEW ${newN}枚</b>` : ""}いちばんの当たり：${best.para ? `<b class="rs-para">★パラレル</b>` : ""}<i class="rtag r-${DEF[best.id].rarity}">${RARITY_SHORT[DEF[best.id].rarity]}</i>${esc(DEF[best.id].name)}</p></div>
      <div class="rs-grid n${n}">${L.cards.map(card).join("")}</div>
      <div class="pre-btns rs-btns">
        ${L.test ? `<button type="button" class="btn primary" data-act="packTest" data-id="${esc(L.pack.id)}">もう1パック（テスト）</button>` : Account.tickets > 0 ? `<button type="button" class="btn primary" data-act="packOpenTicket" data-id="${esc(L.pack.id)}">もう1パック<small>（券 残り${Account.tickets}）</small></button>`
          : `<button type="button" class="btn primary" data-act="packOpen" data-id="${esc(L.pack.id)}" ${Account.gold < L.pack.price ? "disabled" : ""}>もう1パック（${L.pack.price}G）</button>`}
        <button type="button" class="btn" data-act="packs">パック一覧へ</button>
      </div>
      ${this.detailHTML()}
    </div>`, "start", true);
    if (!L.test && typeof Tour !== "undefined") Tour.maybe("packres");
  },

  /* 10連の結果：1パック＝1行で、上から順に一気にめくれる。SR 以上は光る。上に当たりのまとめ */
  showMulti(anim) {
    this.logOpen = false;
    const L = this.last;
    const all = L.rows.flat();
    const cnt = r => all.filter(x => DEF[x.id].rarity === r).length;
    const newN = all.filter(x => x.isNew).length;
    const best = all.filter(x => x.para || RARITY_ORDER.indexOf(DEF[x.id].rarity) >= 2).sort((a, b) => (b.para ? 9 : 0) - (a.para ? 9 : 0) || RARITY_ORDER.indexOf(DEF[b.id].rarity) - RARITY_ORDER.indexOf(DEF[a.id].rarity));
    const play = anim && !L.shown && !Motion.reduced;
    L.shown = true;
    let k = 0;
    const cell = x => { const c = DEF[x.id];
      return `<button type="button" class="mslot r-${c.rarity} ${x.para ? "para" : ""} ${play ? "wait" : ""}" data-n="${k++}" data-act="packDetail" data-id="${esc(c.id)}" aria-label="${esc(c.name)}${x.para ? "（パラレル）" : ""}">${x.isNew ? `<span class="newtag">NEW</span>` : ""}${x.para ? `<span class="newtag para">★</span>` : ""}${this.cardOf(x)}</button>`; };
    // 下に固定する帯（12-04 オーナー：下までスクロールしないと押せない・ボタンがダサい）。枠はデッキ編集の下と同じ ui/tab-on・tab-off
    const icPack = `<img class="msb-ic" src="ui/ic/packs.webp" alt="" draggable="false">`;
    const price = L.test ? `<small>テスト</small>` : L.byTicket ? `<small>券 残り<b>${Account.tickets}</b></small>` : `<small class="msb-g"><img src="ui/cur-gold.webp" alt="" draggable="false"><b>${L.pack.price * 10}</b></small>`;
    const can = L.test || (L.byTicket ? Account.tickets >= 10 : Account.gold >= L.pack.price * 10);
    const again = `<button type="button" class="deb-btn main msb-again" data-act="${L.test ? "packTest10" : L.byTicket ? "packOpenTicket10" : "packOpen10"}" data-id="${esc(L.pack.id)}" ${can ? "" : "disabled"}>${icPack}<span>もう10パック${price}</span></button>`;
    const back = `<button type="button" class="deb-btn" data-act="packs"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6.5" height="6.5" rx="1.2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2"/></svg><span>パック一覧へ</span></button>`;
    openOverlay(`<div class="panel wide ms-panel">
      <div class="topbar"><button type="button" class="btn sm" data-act="packs">← パック</button><b>${L.test ? "テスト10パック（運営）" : "10パック"}</b>${goldTag(Account.gold)}</div>
      <div class="ms-grid n${L.pack.size}">${L.rows.map((row, i) => `<div class="ms-row"><span class="ms-no">${i + 1}</span>${row.map(cell).join("")}</div>`).join("")}</div>
      ${best.length ? `<div class="ms-sum ${play ? "hidden-until" : ""}"><div class="ms-best"><small>SR以上</small><div>${best.map(x => `<button type="button" class="ms-b r-${DEF[x.id].rarity} ${x.para ? "para" : ""}" data-act="packDetail" data-id="${esc(x.id)}">${x.para ? "★" : ""}${esc(DEF[x.id].name)}</button>`).join("")}</div></div></div>` : ""}
      <div class="ms-bar ${play ? "hidden-until" : ""}">
        <div class="ms-counts">${RARITY_ORDER.map(r => `<span class="r-${r}"><i class="rtag r-${r}">${RARITY_SHORT[r]}</i>${cnt(r)}</span>`).join("")}<span class="ms-new">NEW ${newN}</span></div>
        <div class="msb-btns">${again}${back}</div>
      </div>
      ${this.detailHTML()}
    </div>`, "start", true);
    if (play) this.revealMulti(all);
    if (!L.test && typeof Tour !== "undefined") Tour.maybe("packres");
  },

  /* 10連：上から順にめくる。UR・レジェンドの番が来たら、めくる直前にカットインを入れる。画面をタップすると残りを一気に表示 */
  stopReveal() { if (this.revealStop) this.revealStop(); this.revealStop = null; const c = document.getElementById("cutin"); if (c) c.remove(); const k = document.getElementById("ms-skip"); if (k) k.remove(); },
  revealMulti(all) {
    this.stopReveal();
    const L = this.last, slots = [...document.querySelectorAll(".mslot.wait")];
    let i = 0, stop = false, t = null;
    // 全部めくり終わったら、当たりのまとめと「もう10パック」を出す（先に見せるとネタばれになる）
    // めくり終わった直後の連打で、カードの詳細が開いたり「もう10パック」を押したりしないよう、少しの間だけ押せなくする（12-04 オーナー：誤タップ）
    const done = () => {
      this.tapGuard = Date.now() + 800;
      document.querySelectorAll(".hidden-until").forEach(el => { el.classList.remove("hidden-until"); el.classList.add("pop"); });
      const bar = $(".ms-bar"); if (bar) { bar.classList.add("arm"); setTimeout(() => bar.classList.remove("arm"), 1000); }
      const k = $("#ms-skip"); if (k) k.remove(); off();
    };
    // めくっている間は、どこを押しても（カットイン・パラレルの演出の上でも）「全部めくる」（12-04 オーナー：カットインで押せない）
    const fxGone = () => ["cutin", "parafx"].forEach(n => { const e = document.getElementById(n); if (e) e.remove(); });
    const finish = () => { if (stop) return; stop = true; clearTimeout(t); fxGone(); setTimeout(fxGone, 300); document.querySelectorAll(".mslot.wait").forEach(el => el.classList.remove("wait")); done(); };
    const tap = e => { if (stop || this.last !== L) { off(); return; } e.preventDefault(); e.stopPropagation(); finish(); };
    const off = () => window.removeEventListener("click", tap, true);
    this.finishMulti = finish;
    document.body.insertAdjacentHTML("beforeend", `<button type="button" id="ms-skip" class="os-skip fixed" data-act="packMsSkip" aria-label="全部めくる">全部めくる<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l7 7-7 7M12 5l7 7-7 7"/></svg></button>`);
    this.revealStop = () => { stop = true; clearTimeout(t); off(); };
    window.addEventListener("click", tap, true);
    const ov = $("#overlay");
    const follow = el => { const r = el.getBoundingClientRect(), h = window.innerHeight; if (r.bottom > h * .82 || r.top < 60) ov.scrollBy({ top: r.top - h * .45, behavior: "smooth" }); };
    const step = () => {
      if (stop || this.last !== L) return;
      if (i >= slots.length) { stop = true; done(); return; }
      const x = all[i], el = slots[i], c = DEF[x.id], r = x.para ? 4 : RARITY_ORDER.indexOf(c.rarity);
      // 行の始めで、めくっている行が画面に入るよう追いかける
      if (i % 5 === 0) follow(el);
      i++;
      const show = () => { el.classList.remove("wait"); el.classList.add("pop"); if (r >= 2) Sound.play("rare", r); t = setTimeout(step, r >= 2 ? 160 : 45); };
      const cut = () => { Motion.cutin(x.id, ME, x.para ? "パラレル 獲得！" : x.isNew ? "NEW 獲得！" : "獲得！", { art: this.paraArt(x) }); t = setTimeout(show, 760); };
      // パラレルの番：めくるのを止めて専用の演出 → カットイン → 続きをめくる（11-30 オーナー）
      if (x.para && !Motion.reduced) { this.paraFx(() => { if (!stop) cut(); }); }
      else if (r >= 3) cut();
      else show();
    };
    step();
  },

  showDetail(id) { this.detailId = id; this.showOpening(); },
  detailHTML() {
    const c = this.detailId && DEF[this.detailId];
    if (!c) return "";
    return `<div class="dmodal" data-act="packDetailClose">
      <div class="dmodal-in" role="dialog" aria-label="${esc(c.name)}" data-act="noop">
        <div class="dmodal-card">${cardHTML(c, { look: null, static: true })}</div>
        <div class="dmodal-body">
          <b class="dm-name">${esc(c.name)}</b>
          <span class="pmeta">${RARITY[c.rarity]} ・ ${WORLDS[c.world]} ・ ${TYPES[c.type]} ・ コスト${c.cost}${c.type === "char" ? ` ・ ${c.atk}/${c.hp}` : ""}</span>
          <p class="dm-text">${cardTextHTML(c)}</p>
          <span class="pmeta">所持 ${Account.owned(c.id)}枚 ・ 1デッキに${cardLimit(c, CONFIG)}枚まで</span>
          <button type="button" class="btn" data-act="packDetailClose">閉じる</button>
        </div>
      </div>
    </div>`;
  },

  /* なぞって開ける（2026-11-20 オーナー要望：タップで勝手に開くと、開けている感じが薄い）。
     1パック：横になぞった長さだけ上が破れていき、端まで行くと開く。指を離しても途中まで破れたまま。
     10パック：扇の上を横になぞると、指が通ったパックから1つずつ破れる。全部破れたら開く */
  bindTear() {
    const L = this.last, wrap = $(".bp-wrap"), bp = $(".bigpack"), stage = $(".openstage"); if (!wrap || !bp || !stage) return;
    bp.removeAttribute("data-act");   // タップだけでは開かない（キーボードの Enter だけは開ける）
    bp.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.tear(); } });
    const buzz = ms => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} };
    const hint = () => { const h = $(".os-hint"); if (h) { h.classList.remove("nudge"); void h.offsetWidth; h.classList.add("nudge"); } };
    let st = null;
    // 画面のどこからなぞり始めてもよい（パックの外から入ってきてもよい）。指の動きは画面全体で受け取る
    const on = (ev, fn) => stage.addEventListener(ev, fn);
    if (!L.multi) {
      /* 切れ目（T）は端から始まり、指が「切れ目のすぐ先」を進んだときだけ伸びる。
         戻ったり、離れたところを触ったりしても伸びない（往復で開けられないように） */
      const foil = bp.querySelector(".foil"); let T = null, dir = 0, step = 0;
      const box = () => foil.getBoundingClientRect();
      const set = (r) => { const p = Math.max(0, Math.min(1, dir > 0 ? (T - r.left) / r.width : (r.right - T) / r.width)); foil.style.setProperty("--p", p.toFixed(3)); return p; };
      on("pointerdown", e => { if (this.busy || e.target.closest("button:not(.bigpack)")) return; st = { x: e.clientX, moved: false }; try { stage.setPointerCapture(e.pointerId); } catch (x) {} });
      on("pointermove", e => {
        if (!st || this.busy) return;
        const r = box(), x = e.clientX, y = e.clientY, inY = y > r.top - 70 && y < r.bottom + 20;
        if (Math.abs(x - st.x) > 6) st.moved = true;
        if (!dir) {   // 最初に動いた向きで、どちらの端から破るかを決める
          if (!st.moved || !inY) return;
          dir = x > st.x ? 1 : -1; T = dir > 0 ? r.left : r.right;
          foil.style.setProperty("--s", dir); foil.style.setProperty("--ho", dir > 0 ? "100%" : "0%"); foil.style.setProperty("--ro", dir > 0 ? "0%" : "100%"); foil.classList.add("opening");
        }
        // 指が切れ目より先にあり、先へ進みすぎていない（パックの幅の4分の1まで）ときだけ、切れ目を指まで伸ばす
        if (inY && (x - T) * dir > 0 && (x - T) * dir < r.width * .25) T = x;
        const p = set(r);
        const k = Math.floor(p * 8); if (k > step) { step = k; buzz(5); Sound.play("rip"); }
        if (p >= .97) { st = null; this.tear(); }
      });
      const up = () => { if (!st) return; if (!st.moved) hint(); st = null; };
      on("pointerup", up); on("pointercancel", up);
      return;
    }
    // 10パック：指が各パックの真ん中を横切ったら、そのパックを破る（外からなぞってきてもよい）
    const items = [...wrap.querySelectorAll(".fan-i")];
    const mid = () => items.map(el => { const r = el.getBoundingClientRect(); return { el, cx: r.left + r.width / 2, top: r.top, bot: r.bottom }; });
    let M = null, last = null;
    const tearOne = it => { if (it.el.classList.contains("cut")) return; it.el.classList.add("cut"); it.el.querySelector(".foil").classList.add("torn"); buzz(8); Sound.play("rip");
      if (items.every(x => x.classList.contains("cut"))) { st = null; setTimeout(() => this.tear(), 300); } };
    on("pointerdown", e => { if (this.busy || e.target.closest("button:not(.bigpack)")) return; M = mid(); last = e.clientX; st = { moved: false, x: e.clientX }; try { stage.setPointerCapture(e.pointerId); } catch (x) {} });
    on("pointermove", e => {
      if (!st || !M) return;
      if (Math.abs(e.clientX - st.x) > 6) st.moved = true;
      M.forEach(it => { if ((last - it.cx) * (e.clientX - it.cx) <= 0 && e.clientY > it.top - 70 && e.clientY < it.bot + 40) tearOne(it); });
      last = e.clientX;
    });
    const up = () => { if (st && !st.moved) hint(); st = null; };
    on("pointerup", up); on("pointercancel", up);
  },
  tear() {
    const L = this.last; if (!L || L.stage !== "pack" || this.busy) return;
    const bp = $(".bigpack");
    // 高レアの気配：レジェンドなら4回に3回、URなら2回に1回、開いた瞬間の光が変わる（毎回ではない＝出たら「おっ」となる）
    const all = L.multi ? L.rows.flat() : L.cards, best = Math.max(...all.map(x => RARITY_ORDER.indexOf(DEF[x.id].rarity)));
    // パラレル入りなら3回に2回、レジェンドとは別の「プリズムの気配」（11-30 オーナー：毎回でなくてよい）
    const hasPara = all.some(x => x.para);
    if (L.hi == null) L.hi = hasPara && Math.random() < .67 ? 3 : best >= 4 && Math.random() < .75 ? 2 : best >= 3 && Math.random() < .5 ? 1 : 0;
    Sound.play("burst", L.hi);
    if (bp && !Motion.reduced) {
      this.busy = true;
      bp.classList.add("tearing");
      const stg = $(".openstage"); if (stg && L.hi) stg.classList.add(L.hi === 3 ? "hi-para" : L.hi >= 2 ? "hi-legend" : "hi-ur");
      if (stg) stg.insertAdjacentHTML("beforeend", L.hi === 3 ? `<span class="os-burst para" aria-hidden="true"></span><span class="os-prism" aria-hidden="true">${Array.from({ length: 18 }, (_, i) => `<i style="--x:${Math.round(Math.random() * 100)}%;--d:${(Math.random() * .8).toFixed(2)}s;--s:${(6 + Math.random() * 10).toFixed(0)}px"></i>`).join("")}</span>`
        : `<span class="os-burst ${L.hi >= 2 ? "legend" : L.hi ? "ur" : ""}" aria-hidden="true"></span>`);
      document.querySelectorAll(".bp-wrap .foil").forEach(f => f.classList.add("torn"));
      setTimeout(() => this.whenReady(L, () => { this.busy = false; if (L.multi) { L.stage = "done"; this.multiReveal(L); } else { L.stage = "reveal"; L.idx = 0; L.faceUp = false; this.showReveal(); } }), L.hi ? 1500 : 900);
    } else this.whenReady(L, () => { if (L.multi) { L.stage = "done"; this.multiReveal(L); } else { L.stage = "reveal"; this.showReveal(); } });
  },

  flip() {
    const L = this.last; if (!L || L.stage !== "reveal" || L.faceUp || this.busy) return;
    const x = L.cards[L.idx], c = DEF[x.id], r = RARITY_ORDER.indexOf(c.rarity);
    const go = () => { L.faceUp = true; Sound.play(r >= 2 ? "rare" : "flip", r); this.showReveal(r >= 2); };
    // パラレル：めくる前に専用の演出（プリズムの光 → 白い閃光 → 「PARALLEL」）。約1.9秒、タップで飛ばせる
    if (x.para && !Motion.reduced) { this.busy = true; this.paraFx(() => { this.busy = false; go(); }); return; }
    // SR以上は、めくる前に少しためる
    const back = $(".os-back");
    if (r >= 2 && back && !Motion.reduced) {
      this.busy = true;
      back.classList.add("charge");
      setTimeout(() => { this.busy = false; go(); }, 650);
    } else go();
  },

  /* 10連：パラレルが入っているときだけ、めくる前に専用の演出をはさむ（11-30） */
  multiReveal(L) {
    this.showMulti(true);   // パラレルの演出は、めくっている途中でパラレルの番が来たときにはさむ（revealMulti）
  },
  paraFx(done) {
    const old = document.getElementById("parafx"); if (old) old.remove();
    const w = document.createElement("div");
    w.id = "parafx"; w.className = "parafx";
    w.innerHTML = `<i class="pf-dim"></i><i class="pf-rays"></i><i class="pf-rays r2"></i><i class="pf-core"></i><i class="pf-flash"></i>
<i class="pf-veil"></i>`;   // 文字は出さない（11-30 オーナー：説明はいらない）
    let fin = false; const end = () => { if (fin) return; fin = true; done(); setTimeout(() => w.remove(), 60); };   // 先に次の画面を描いてから消す（前のカードが一瞬見えないように）
    w.addEventListener("click", e => { e.stopPropagation(); end(); });
    document.body.appendChild(w);
    if (typeof Sound !== "undefined") { Sound.play("rare", 4); setTimeout(() => fin || Sound.play("burst", 1), 520); }
    setTimeout(end, 1200);   // 11-30 オーナー：長い・まぶしい → 1.2秒・やわらかい光の輪に
  },

  next() {
    const L = this.last; if (!L || L.stage !== "reveal" || !L.faceUp) return;
    if (L.idx >= L.cards.length - 1) { L.stage = "done"; this.showSummary(); return; }
    L.idx++; L.faceUp = false; this.showReveal();
  },

  skip() {
    const L = this.last; if (!L) return;
    const best = Math.max(...L.cards.map(x => RARITY_ORDER.indexOf(DEF[x.id].rarity)));
    Sound.play(best >= 2 ? "rare" : "flip", best);
    L.stage = "done"; this.showSummary();
  },

  handleAct(act, el) {
    switch (act) {
      case "packs": this.listId = null; this.stopReveal(); this.showShop(); return true;
      case "packLog": this.stopReveal(); this.showLog(); return true;
      case "packOpen": case "packOpenTicket": case "packOpen10": case "packOpenTicket10": case "packOpenSR": {
        const p = PACKS.find(x => x.id === (el && el.dataset.id));
        if (!p) return true;
        // 連打で2回開けないように（2026-11-03：10連のあと「もう10パック」でGだけ減った報告への対策）
        if (Date.now() < (this.lockUntil || 0)) return true;
        this.lockUntil = Date.now() + 1200;
        this.stopReveal();
        this.listId = null;
        const r = this.open(p, act === "packOpenSR" ? "sr" : act.startsWith("packOpenTicket"), act.endsWith("10") ? 10 : 1);
        if (!r.ok) { this.showShop(r.msg); return true; }
        this.showOpening();
        return true;
      }
      case "packTestPara": case "packTest": case "packTest10": {   // 運営のテスト開封（packTestPara：パラレルの演出を見るため、必ずパラレルが出る）
        const p = PACKS.find(x => x.id === (el && el.dataset.id));
        if (!p || !(typeof adminOn === "function" && adminOn())) return true;
        this.stopReveal(); this.listId = null;
        this.forcePara = act === "packTestPara";
        this.open(p, false, act === "packTest10" ? 10 : 1, true);
        this.forcePara = false;
        this.showOpening();
        return true;
      }
      case "packStat": { const p = PACKS.find(x => x.id === (el && el.dataset.id)); if (p && typeof adminOn === "function" && adminOn()) { this.cur = p.id; this.testStats(p); this.showShop(); } return true; }
      case "packStatClose": this.stat = null; this.showShop(); return true;
      case "packOdds": this.oddsId = el.dataset.id; this.cur = el.dataset.id; this.showShop(); return true;
      case "packOddsClose": this.oddsId = null; this.showShop(); return true;
      case "packPick": if (this.pickTo) this.pickTo(el.dataset.id); return true;
      case "packTear": this.tear(); return true;
      case "packFlip": this.flip(); return true;
      case "packNext": this.next(); return true;
      case "packSkip": this.skip(); return true;
      case "packQuick": { const L = this.last; if (!L || L.stage !== "pack") return true; Sound.play("burst", 0); this.whenReady(L, () => { L.stage = "done"; if (L.multi) { L.shown = true; this.showMulti(false); } else this.showSummary(); }); return true; }
      case "packMsSkip": this.finishMulti && this.finishMulti(); return true;
      case "packDetail": { if (this.tapGuard && Date.now() < this.tapGuard) return true; this.detailId = el.dataset.id; const o = $("#overlay"), y = o.scrollTop; if (this.logOpen) this.showLog(); else if (this.listId) this.showList(this.listId); else this.showOpening(); o.scrollTop = y; return true; }
      case "packDetailClose": this.detailId = null; if (this.logOpen) this.showLog(); else if (this.listId) this.showList(this.listId); else this.showOpening(); return true;
      case "packList": this.listId = el.dataset.id; this.detailId = null; this.showList(this.listId); return true;
    }
    return false;
  }
};
