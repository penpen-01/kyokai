/* =========================================================
   カード工房：カードの一覧の絞り込み・並び順・印と、公開中との違い（2026-12-04 作り直し②）
   ・絞り込み：種類・弾（editor.js の filter / setFilter）＋ 世界・コスト・レア・能力・効果・種族・印
   ・並び順：コスト／弾／レア／名前／公開中と違うものを上に
   ・印：絵なし・新しい（まだ公開していない）・公開中と違う・使用不可・上限・ショップ限定・ボス・パラレルあり
   ・カードの編集の上に「公開中との違い」（変えた欄と、前→今）。そのカードだけ公開中に戻せる
   比べるときは、公開するときの形（editor.js の exportCard）にそろえる
   ========================================================= */

let PUBLISHED = null;   // 公開中のデータ（editor.js の boot・公開のあとで入れる）

const WsCards = {
  f: { world: "all", cost: [], rar: [], kw: "", eff: "", tribe: "", mark: "" },
  sort: "cost",
  open: false,
  pubSig: null,

  /* ---------- 公開中との違い ---------- */
  stable(o) {
    if (Array.isArray(o)) return "[" + o.map(x => this.stable(x)).join(",") + "]";
    if (o && typeof o === "object") return "{" + Object.keys(o).filter(k => o[k] !== undefined).sort().map(k => JSON.stringify(k) + ":" + this.stable(o[k])).join(",") + "}";
    return JSON.stringify(o);
  },
  setPublished(pub) {
    PUBLISHED = pub ? JSON.parse(JSON.stringify(pub)) : null;   // 写しを持つ（DATA と同じものを指すと、編集で公開中の側まで変わってしまう）
    this.pubSig = PUBLISHED ? Object.fromEntries(PUBLISHED.cards.map(c => [c.id, this.stable(exportCard(c))])) : null;
    this.memo = new Map();
  },
  pubCard(id) { return PUBLISHED ? PUBLISHED.cards.find(c => c.id === id) || null : null; },
  /* "new"（まだ公開していない）・"dirty"（公開中と違う）・""（同じ）。公開中を読めなかったときは "" */
  memo: new Map(),
  state(c) {
    if (!this.pubSig) return "";
    const p = this.pubSig[c.id];
    if (p == null) return "new";
    // 毎回 stable で比べると、名前を1文字打つたびに全カード分かかるので、中身が変わっていないカードは前の答えを使う
    const raw = JSON.stringify(c), m = this.memo.get(c.id);
    if (m && m.raw === raw && m.p === p) return m.st;
    const st = p === this.stable(exportCard(c)) ? "" : "dirty";
    this.memo.set(c.id, { raw, p, st });
    return st;
  },
  LABEL: { name: "名前", world: "世界", type: "種類", cost: "コスト", atk: "攻撃力", hp: "体力", glyph: "絵がないときの文字", limit: "デッキに入れられる枚数", rarity: "レア度",
    keywords: "能力", effects: "効果", armor: "装甲", token: "トークン", boss: "ボス", shop: "ショップ限定", shopPrice: "ショップの値段", pay: "代償", set: "弾", gear: "歯車",
    shrink: "化かし", grow: "妖気", req: "使える条件", tribe: "種族", aura: "場にいる間の効果", sway: "ランダムで決まる中身", note: "特別なきまり", art: "イラスト" },
  short(k, v) {
    if (v === undefined || v === null || v === "") return "なし";
    if (k === "world") return WORLDS[v] || v;
    if (k === "type") return v === "char" ? "キャラ" : "魔法";
    if (k === "rarity") return RARITY[v] || v;
    if (k === "set") return setName(v);
    if (k === "tribe") return TRIBES[v] || v;
    if (k === "keywords") return v.length ? v.map(x => (KEYWORDS[x] && KEYWORDS[x].label) || x).join("・") : "なし";
    if (k === "art") return String(v).startsWith("data:") ? "新しい絵" : "あり";
    if (typeof v === "boolean") return v ? "あり" : "なし";
    if (typeof v === "object") return "";
    return String(v);
  },
  changedLabels(p, c) {
    const a = exportCard(p), b = exportCard(c);
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => k !== "id" && this.stable(a[k]) !== this.stable(b[k])).map(k => this.LABEL[k] || k);
  },
  diffHTML(c) {
    if (!PUBLISHED) return "";
    const p = this.pubCard(c.id);
    if (!p) return `<div class="ws-diff new"><b>新しいカード</b><span>まだ公開していません。「公開する」でゲームに出ます。</span></div>`;
    const a = exportCard(p), b = exportCard(c);
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => k !== "id" && this.stable(a[k]) !== this.stable(b[k]));
    if (!keys.length) return "";
    const rows = keys.map(k => {
      const sa = this.short(k, a[k]), sb = this.short(k, b[k]);
      return `<li><b>${esc(this.LABEL[k] || k)}</b>${sa || sb ? `<span>${esc(sa)} → ${esc(sb)}</span>` : `<span>変えました</span>`}</li>`;
    });
    const ta = cardText({ ...p }), tb = cardText({ ...c });
    return `<div class="ws-diff"><div class="frow"><b style="flex:1">公開中との違い</b><button type="button" class="btn sm" data-act="wsCardRevert">このカードを公開中に戻す</button></div>
      <ul>${rows.join("")}</ul>
      ${ta !== tb ? `<details><summary class="small">カードの文を比べる</summary><p class="small"><b>公開中</b> ${esc(ta) || "（なし）"}</p><p class="small"><b>今</b> ${esc(tb) || "（なし）"}</p></details>` : ""}
    </div>`;
  },

  /* ---------- 絞り込み ---------- */
  hasPara(c) { return (DATA.skins || []).some(x => x.kind === "art" && x.card === c.id); },
  marks(c) {
    const m = [], st = this.state(c);
    if (st === "new") m.push(["new", "新"]); else if (st === "dirty") m.push(["dirty", "未公開"]);
    if (!c.art && !c.token) m.push(["noart", "絵なし"]);
    if (c.boss) m.push(["boss", "ボス"]);
    if (c.shop) m.push(["shop", "ショップ限定"]);
    if (this.hasPara(c)) m.push(["para", "パラレル"]);
    return m;
  },
  MARKS: { new: "新しい（まだ公開していない）", dirty: "公開中と違う", changed: "新しい・公開中と違う", noart: "絵なし", out: "使用不可（上限0）", lim: "上限が3以外", shop: "ショップ限定", boss: "ボス", para: "パラレルあり", token: "トークン" },
  effKinds(c) { return (c.effects || []).map(e => e && e.kind).filter(Boolean); },
  pass(c) {
    const f = this.f;
    if (f.world !== "all" && c.world !== f.world) return false;
    if (f.cost.length && !f.cost.includes(Math.min(8, Math.max(0, c.cost)))) return false;
    if (f.rar.length && !f.rar.includes(c.rarity || "common")) return false;
    if (f.kw && !(c.keywords || []).includes(f.kw)) return false;
    if (f.eff && !this.effKinds(c).includes(f.eff)) return false;
    if (f.tribe && tribeOf(c) !== f.tribe) return false;
    if (f.mark) {
      const st = this.state(c);
      const ok = { new: st === "new", dirty: st === "dirty", changed: !!st, noart: !c.art && !c.token, out: !c.limit && !c.token, lim: !c.token && c.limit !== 3,
        shop: !!c.shop, boss: !!c.boss, para: this.hasPara(c), token: !!c.token }[f.mark];
      if (!ok) return false;
    }
    return true;
  },
  RANK: { legend: 0, ur: 1, sr: 2, rare: 3, common: 4 },
  sorter() {
    const byCost = (a, b) => a.cost - b.cost || (a.type > b.type ? 1 : a.type < b.type ? -1 : 0) || a.name.localeCompare(b.name, "ja");
    const setI = c => SET_KEYS.indexOf(c.set || "1");
    switch (this.sort) {
      case "set": return (a, b) => setI(a) - setI(b) || byCost(a, b);
      case "rar": return (a, b) => (this.RANK[a.rarity] ?? 9) - (this.RANK[b.rarity] ?? 9) || byCost(a, b);
      case "name": return (a, b) => a.name.localeCompare(b.name, "ja");
      case "dirty": { const r = c => ({ new: 0, dirty: 1 }[this.state(c)] ?? 2); return (a, b) => r(a) - r(b) || byCost(a, b); }
      default: return byCost;
    }
  },
  /* 今かかっている絞り込みの数（種類・弾も数える） */
  count() {
    const f = this.f;
    return (filter !== "all") + (setFilter !== "all") + (f.world !== "all") + (f.cost.length > 0) + (f.rar.length > 0) + !!f.kw + !!f.eff + !!f.tribe + !!f.mark;
  },
  chips() {
    const f = this.f, out = [];
    if (filter !== "all") out.push({ char: "キャラ", spell: "魔法", token: "トークン" }[filter]);
    if (setFilter !== "all") out.push(setName(setFilter));
    if (f.world !== "all") out.push(WORLDS[f.world]);
    if (f.cost.length) out.push("コスト" + f.cost.map(n => n === 8 ? "8+" : n).join("・"));
    if (f.rar.length) out.push(f.rar.map(r => RARITY_SHORT[r]).join("・"));
    if (f.kw) out.push((KEYWORDS[f.kw] || {}).label || f.kw);
    if (f.eff) out.push("効果：" + ((EFFECTS[f.eff] || {}).label || f.eff).slice(0, 16));
    if (f.tribe) out.push(TRIBES[f.tribe]);
    if (f.mark) out.push(this.MARKS[f.mark]);
    return out;
  },
  panelHTML() {
    const f = this.f;
    const seg = (act, v, label, on) => `<button type="button" data-act="${act}" data-v="${esc(String(v))}" aria-pressed="${on}">${label}</button>`;
    const kws = Object.keys(KEYWORDS).filter(k => DATA.cards.some(c => (c.keywords || []).includes(k)));
    const effs = [...new Set(DATA.cards.flatMap(c => this.effKinds(c)))].filter(k => EFFECTS[k]).sort((a, b) => (EFFECTS[a].group || "").localeCompare(EFFECTS[b].group || "", "ja") || EFFECTS[a].label.localeCompare(EFFECTS[b].label, "ja"));
    const tribes = Object.keys(TRIBES).filter(t => DATA.cards.some(c => tribeOf(c) === t));
    return `
      <div class="cf-row"><span class="cf-l">種類</span><div class="seg">${[["all", "すべて"], ["char", "キャラ"], ["spell", "魔法"], ["token", "トークン"]].map(([v, l]) => seg("cfType", v, l, filter === v)).join("")}</div></div>
      <div class="cf-row"><span class="cf-l">弾</span><div class="seg">${seg("cfSet", "all", "全弾", setFilter === "all")}${SET_KEYS.map(k => seg("cfSet", k, setName(k), setFilter === k)).join("")}</div></div>
      <div class="cf-row"><span class="cf-l">世界</span><div class="seg">${seg("cfWorld", "all", "すべて", f.world === "all")}${Object.entries(WORLDS).map(([k, l]) => seg("cfWorld", k, l, f.world === k)).join("")}</div></div>
      <div class="cf-row"><span class="cf-l">コスト</span><div class="seg">${[0, 1, 2, 3, 4, 5, 6, 7, 8].map(n => seg("cfCost", n, n === 8 ? "8+" : n, f.cost.includes(n))).join("")}</div></div>
      <div class="cf-row"><span class="cf-l">レア</span><div class="seg">${Object.keys(RARITY).map(r => seg("cfRar", r, RARITY_SHORT[r], f.rar.includes(r))).join("")}</div></div>
      <div class="cf-row"><span class="cf-l">印</span><select class="txt" data-cf="mark" aria-label="印で絞る"><option value="">すべて</option>${Object.entries(this.MARKS).map(([k, l]) => `<option value="${k}" ${f.mark === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div class="cf-row"><span class="cf-l">能力</span><select class="txt" data-cf="kw" aria-label="能力で絞る"><option value="">すべて</option>${kws.map(k => `<option value="${k}" ${f.kw === k ? "selected" : ""}>${esc(KEYWORDS[k].label)}</option>`).join("")}</select></div>
      <div class="cf-row"><span class="cf-l">効果</span><select class="txt" data-cf="eff" aria-label="効果の種類で絞る"><option value="">すべて</option>${effs.map(k => `<option value="${k}" ${f.eff === k ? "selected" : ""}>${esc((EFFECTS[k].group ? EFFECTS[k].group + "：" : "") + EFFECTS[k].label)}</option>`).join("")}</select></div>
      ${tribes.length ? `<div class="cf-row"><span class="cf-l">種族</span><div class="seg">${seg("cfTribe", "", "すべて", !f.tribe)}${tribes.map(t => seg("cfTribe", t, TRIBES[t], f.tribe === t)).join("")}</div></div>` : ""}
      <div class="cf-row"><span class="cf-l"></span><button type="button" class="btn sm" data-act="cfClear" ${this.count() ? "" : "disabled"}>絞り込みを全部解除</button><button type="button" class="btn sm" data-act="cfToggle">閉じる</button></div>`;
  },
  barHTML() {
    const n = this.count(), ch = this.chips();
    return `<button type="button" class="btn sm ${n ? "on" : ""}" data-act="cfToggle" aria-expanded="${this.open}">絞り込み${n ? `（${n}）` : ""}</button>
      <select class="txt cf-sort" data-cf="sort" aria-label="並び順">${[["cost", "コスト順"], ["set", "弾の順"], ["rar", "レアの高い順"], ["name", "名前順"], ["dirty", "新しい・公開中と違うを上に"]].map(([v, l]) => `<option value="${v}" ${this.sort === v ? "selected" : ""}>${l}</option>`).join("")}</select>
      ${ch.length ? `<div class="cf-chips">${ch.map(t => `<span>${esc(t)}</span>`).join("")}<button type="button" class="linkbtn" data-act="cfClear">解除</button></div>` : ""}`;
  },
  paint() {
    const bar = $("#cfBar"), pn = $("#cfPanel");
    if (bar) bar.innerHTML = this.barHTML();
    if (pn) { pn.hidden = !this.open; if (this.open) pn.innerHTML = this.panelHTML(); }
  },
  refresh() { this.paint(); renderSummary(); renderList(); },
  toggleIn(arr, v) { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); },

  act(name, el) {
    const v = el && el.dataset.v;
    switch (name) {
      case "cfToggle": this.open = !this.open; this.paint(); return true;
      case "cfType": filter = v; this.refresh(); return true;
      case "cfSet": setFilter = v; this.refresh(); return true;
      case "cfWorld": this.f.world = v; this.refresh(); return true;
      case "cfCost": this.toggleIn(this.f.cost, +v); this.refresh(); return true;
      case "cfRar": this.toggleIn(this.f.rar, v); this.refresh(); return true;
      case "cfTribe": this.f.tribe = v; this.refresh(); return true;
      case "cfClear": filter = "all"; setFilter = "all"; this.f = { world: "all", cost: [], rar: [], kw: "", eff: "", tribe: "", mark: "" }; this.refresh(); return true;
      case "wsCardRevert": {
        const c = curCard(), p = c && this.pubCard(c.id); if (!p) return true;
        const i = DATA.cards.findIndex(x => x.id === c.id);
        DATA.cards[i] = JSON.parse(JSON.stringify(p));
        changed(); renderEditor(); toastIn("公開中の内容に戻しました");
        return true;
      }
    }
    return false;
  },
  input(t) {
    const k = t.dataset.cf; if (!k) return false;
    if (k === "sort") { this.sort = t.value; renderList(); return true; }
    this.f[k] = t.value; this.refresh(); return true;
  }
};
document.addEventListener("change", e => { if (e.target.dataset && e.target.dataset.cf) WsCards.input(e.target); });
