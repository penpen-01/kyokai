/* =========================================================
   カード工房：アリーナの設定（2026-12-04。前は工房に画面がなく、Claude が game-data.json を直接書き換えていた）
   DATA.arena = { on, start, end, days[7]（日〜土。"" は開かない）, extra[{date,start,end,rule}], rewards{since, part, rank[]} }
   形は shared.js の normalizeData（アリーナ）に合わせる。時刻は日本時間
   「遊びの設定」ページに出す（admin.js の renderEco から呼ぶ）
   ========================================================= */
const WS_AR_RULES = { std: "通常戦", sen: "選定戦", set1: "第1弾限定" };
const WS_DOW = ["日", "月", "火", "水", "木", "金", "土"];

const WsArena = {
  A() { if (!DATA.arena) DATA.arena = normalizeData({}).arena; return DATA.arena; },
  JST: 9 * 3600e3,
  at(date, hm) { const [y, m, d] = date.split("-").map(Number), [h, mi] = hm.split(":").map(Number); return Date.UTC(y, m - 1, d, h, mi) - this.JST; },
  ymd(ms) { const t = new Date(ms + this.JST); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`; },
  /* これからの回（ゲームの Arena.sessions と同じ決め方） */
  next(n = 8) {
    const A = this.A(), now = Date.now(), L = [];
    if (!A.on) return L;
    for (let i = 0; i <= 14; i++) {
      const ms = now + i * 86400e3, date = this.ymd(ms), dow = new Date(ms + this.JST).getUTCDay(), rule = A.days[dow];
      if (rule) { const s = this.at(date, A.start); let e = this.at(date, A.end); if (e <= s) e += 86400e3; L.push({ s, e, rule }); }
    }
    A.extra.forEach(x => { const s = this.at(x.date, x.start); let e = this.at(x.date, x.end); if (e <= s) e += 86400e3; L.push({ s, e, rule: x.rule, x: true }); });
    return L.filter(x => x.e > now).sort((a, b) => a.s - b.s).slice(0, n);
  },
  fmt(ms) { const t = new Date(ms + this.JST); return `${t.getUTCMonth() + 1}/${t.getUTCDate()}（${WS_DOW[t.getUTCDay()]}）${String(t.getUTCHours()).padStart(2, "0")}:${String(t.getUTCMinutes()).padStart(2, "0")}`; },
  ruleSel(attr, v, withOff) {
    return `<select class="txt" ${attr}>${withOff ? `<option value="" ${v === "" ? "selected" : ""}>休み</option>` : ""}${Object.entries(WS_AR_RULES).map(([k, l]) => `<option value="${k}" ${v === k ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  },
  rwRow(label, r, path) {
    const f = (k, unit) => `<label class="war-n">${unit}<input class="txt" type="number" min="0" step="1" inputmode="numeric" value="${r[k] || 0}" data-ar="rw" data-p="${path}" data-k="${k}"></label>`;
    return `<div class="war-rw"><b>${label}</b>${f("gold", "G")}${f("stones", "魔石")}${f("tickets", "パック券")}</div>`;
  },
  html() {
    const A = this.A(), R = A.rewards, nx = this.next();
    return `
      <div class="fgroup"><span class="gl">アリーナ：開く日と時間</span>
        <p class="hint">日本時間です。曜日ごとに「休み」かルールを選びます。終わりの時刻が始まりより前なら、次の日の朝までになります。</p>
        <label class="check"><input type="checkbox" data-ar="on" ${A.on ? "checked" : ""}><span><b>アリーナを開く</b><small>外すと、どの曜日も開きません（ホームのアリーナの案内も消えます）</small></span></label>
        <div class="frow"><label class="small">始まり<input class="txt" type="time" data-ar="start" value="${A.start}"></label><label class="small">終わり<input class="txt" type="time" data-ar="end" value="${A.end}"></label></div>
        <div class="war-days">${WS_DOW.map((d, i) => `<label class="war-day"><span>${d}</span>${this.ruleSel(`data-ar="day" data-i="${i}" aria-label="${d}曜日"`, A.days[i], true)}</label>`).join("")}</div>
      </div>
      <div class="fgroup"><span class="gl">アリーナ：特別に開く日時</span>
        <p class="hint">いつもの曜日とは別に開く回です（お試し・お祝いなど）。過ぎた回は、残しておいても何も起きません。</p>
        ${A.extra.length ? A.extra.map((x, i) => `<div class="war-x"><input class="txt" type="date" data-ar="x" data-i="${i}" data-k="date" value="${x.date}" aria-label="日付"><input class="txt" type="time" data-ar="x" data-i="${i}" data-k="start" value="${x.start}" aria-label="始まり"><span>〜</span><input class="txt" type="time" data-ar="x" data-i="${i}" data-k="end" value="${x.end}" aria-label="終わり">${this.ruleSel(`data-ar="x" data-i="${i}" data-k="rule" aria-label="ルール"`, x.rule, false)}<button type="button" class="btn sm danger" data-act="warDel" data-i="${i}">消す</button></div>`).join("") : `<p class="hint">ありません。</p>`}
        <div class="frow"><button type="button" class="btn sm" data-act="warAdd">＋ 特別な回を足す</button></div>
      </div>
      <div class="fgroup"><span class="gl">アリーナ：報酬</span>
        <p class="hint">回が終わって1時間後から、ホームで受け取れます。参加賞は、点の入った対戦を1回以上した人に配ります。「この日より後の回から配る」より前の回には配りません。</p>
        <label class="small">この日より後の回から配る<input class="txt" type="date" data-ar="since" value="${R.since}"></label>
        ${this.rwRow("参加賞", R.part, "part")}
        ${R.rank.map((r, i) => this.rwRow(`${i + 1}位`, r, "rank." + i)).join("")}
        <div class="frow"><button type="button" class="btn sm" data-act="warRankAdd" ${R.rank.length >= 10 ? "disabled" : ""}>＋ ${R.rank.length + 1}位の報酬を足す</button>${R.rank.length ? `<button type="button" class="btn sm" data-act="warRankDel">${R.rank.length}位の報酬を消す</button>` : ""}</div>
      </div>
      <div class="fgroup"><span class="gl">アリーナ：これからの回（確かめ用）</span>
        ${nx.length ? `<ul class="war-next">${nx.map(x => `<li><b>${this.fmt(x.s)}〜${this.fmt(x.e).slice(-5)}</b>${WS_AR_RULES[x.rule]}${x.x ? "（特別）" : ""}</li>`).join("")}</ul>` : `<p class="hint">開く回はありません。</p>`}
      </div>`;
  },
  done() { saveDraft(); renderStatus(); Admin.renderEco(); },
  hm(v) { return /^\d{2}:\d{2}$/.test(v) ? v : null; },
  change(t) {
    const A = this.A(), k = t.dataset.ar, i = +t.dataset.i;
    if (k === "on") A.on = t.checked ? 1 : 0;
    else if (k === "start" || k === "end") { const v = this.hm(t.value); if (!v) return toastIn("時刻を入れてください"); A[k] = v; }
    else if (k === "day") A.days[i] = t.value;
    else if (k === "x") {
      const x = A.extra[i]; if (!x) return;
      if (t.dataset.k === "date") { if (!/^\d{4}-\d{2}-\d{2}$/.test(t.value)) return toastIn("日付を入れてください"); x.date = t.value; }
      else if (t.dataset.k === "rule") x.rule = t.value;
      else { const v = this.hm(t.value); if (!v) return toastIn("時刻を入れてください"); x[t.dataset.k] = v; }
    }
    else if (k === "since") { if (!/^\d{4}-\d{2}-\d{2}$/.test(t.value)) return toastIn("日付を入れてください"); A.rewards.since = t.value; }
    else if (k === "rw") {
      const p = t.dataset.p, r = p === "part" ? A.rewards.part : A.rewards.rank[+p.split(".")[1]];
      if (r) r[t.dataset.k] = Math.max(0, Math.floor(+t.value || 0));
    }
    this.done();
  },
  act(name, el) {
    const A = this.A();
    switch (name) {
      case "warAdd": A.extra.push({ date: this.ymd(Date.now() + 86400e3), start: A.start, end: A.end, rule: "std" }); this.done(); return true;
      case "warDel": A.extra.splice(+el.dataset.i, 1); this.done(); return true;
      case "warRankAdd": if (A.rewards.rank.length < 10) A.rewards.rank.push({ gold: 0, stones: 0, tickets: 0 }); this.done(); return true;
      case "warRankDel": A.rewards.rank.pop(); this.done(); return true;
    }
    return false;
  }
};
document.addEventListener("change", e => { if (e.target.dataset && e.target.dataset.ar) WsArena.change(e.target); });

/* =========================================================
   境界の塔の設定（2026-12-04。前は tower.js に書いてあり、変えるにはゲームを直す必要があった）
   DATA.tower = { floors, tiers[{to, level, pool, mods, guard?, hp?}], mods{id:{min, off?}} }（shared.js の towerData）
   週の途中で変えると、その週の各階の相手・試練も変わる（登った階の数はそのまま）
   ========================================================= */
const WS_TW_LV = { normal: "中級の考え方", hard: "上級の考え方", ex: "超級の考え方" };
const WsTower = {
  T() { if (!DATA.tower) DATA.tower = towerData(); return DATA.tower; },
  poolSel(i, v) {
    const lv = typeof WD_LEVELS !== "undefined" ? WD_LEVELS : {};
    return `<select class="txt" data-tw="pool" data-i="${i}" aria-label="使うデッキ"><optgroup label="使い道のデッキから選ぶ">${Object.entries(lv).map(([k, l]) => `<option value="${k}" ${v === k ? "selected" : ""}>${esc(l)}</option>`).join("")}</optgroup>
      <optgroup label="このデッキだけ">${DATA.decks.map(d => `<option value="${esc(d.id)}" ${v === d.id ? "selected" : ""}>${esc(d.name)}</option>`).join("")}</optgroup></select>`;
  },
  html() {
    const T = this.T();
    let from = 1;
    const rows = T.tiers.map((x, i) => {
      const a = from; from = x.to + 1;
      return `<div class="wtw-row">
        <div class="wtw-head"><b>${a}〜</b><label class="small">階まで<input class="txt" type="number" min="1" max="${T.floors}" value="${x.to}" data-tw="to" data-i="${i}"></label><button type="button" class="btn sm danger" data-act="twDel" data-i="${i}" ${T.tiers.length <= 1 ? "disabled" : ""}>消す</button></div>
        <div class="wtw-body">
          <label class="small">相手<select class="txt" data-tw="level" data-i="${i}" aria-label="CPU の考え方">${Object.entries(WS_TW_LV).map(([k, l]) => `<option value="${k}" ${x.level === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
          <label class="small">デッキ${this.poolSel(i, x.pool)}</label>
          <label class="small">試練の数<input class="txt" type="number" min="0" max="4" value="${x.mods}" data-tw="mods" data-i="${i}"></label>
          <label class="small">相手の体力<small>0＝ふつう</small><input class="txt" type="number" min="0" max="99" value="${x.hp || 0}" data-tw="hp" data-i="${i}"></label>
          <label class="check"><input type="checkbox" data-tw="guard" data-i="${i}" ${x.guard ? "checked" : ""}><span><b>番人の階</b></span></label>
        </div></div>`;
    }).join("");
    const gap = T.tiers.length && T.tiers[T.tiers.length - 1].to < T.floors ? `<p class="hint warn">${T.tiers[T.tiers.length - 1].to + 1}階から上は、いちばん下の段（${T.tiers[T.tiers.length - 1].to}階まで）と同じ相手になります。</p>` : "";
    return `
      <div class="fgroup"><span class="gl">境界の塔：階と相手</span>
        <p class="hint">毎週月曜0時に1階からやり直しです。各階の相手のデッキと試練は、週と階から自動で決まります。週の途中で変えると、その週の相手も変わります（登った階の数はそのまま）。</p>
        <div class="item"><label for="tw-floors">階の数<small>初期値 ${TOWER_DEF.floors}</small></label><input class="txt" id="tw-floors" type="number" min="5" max="60" value="${T.floors}" data-tw="floors"></div>
        ${rows}${gap}
        <div class="frow"><button type="button" class="btn sm" data-act="twAdd">＋ 段を足す</button><button type="button" class="btn sm" data-act="twReset">はじめの決まりに戻す</button></div>
      </div>
      <div class="fgroup"><span class="gl">境界の塔：試練</span>
        <p class="hint">試練は相手が有利になる条件です。「この階から」より上の階で、上の「試練の数」だけ選ばれます。</p>
        ${Object.keys(T.mods).map(id => `<div class="wtw-mod"><label class="check"><input type="checkbox" data-tw="modOn" data-id="${id}" ${T.mods[id].off ? "" : "checked"}><span><b>${esc(TOWER_MOD_NAMES[id] || id)}</b></span></label><label class="small">この階から<input class="txt" type="number" min="1" max="${T.floors}" value="${T.mods[id].min}" data-tw="modMin" data-id="${id}"></label></div>`).join("")}
      </div>`;
  },
  done() { DATA.tower = towerData(DATA.tower); saveDraft(); renderStatus(); Admin.renderEco(); },
  change(t) {
    const T = this.T(), k = t.dataset.tw, i = +t.dataset.i, x = T.tiers[i], n = Math.floor(+t.value || 0);
    if (k === "floors") T.floors = n;
    else if (k === "to" && x) x.to = n;
    else if (k === "level" && x) x.level = t.value;
    else if (k === "pool" && x) x.pool = t.value;
    else if (k === "mods" && x) x.mods = n;
    else if (k === "hp" && x) { if (n > 0) x.hp = n; else delete x.hp; }
    else if (k === "guard" && x) { if (t.checked) x.guard = true; else delete x.guard; }
    else if (k === "modOn") { const m = T.mods[t.dataset.id]; if (t.checked) delete m.off; else m.off = true; }
    else if (k === "modMin") T.mods[t.dataset.id].min = n;
    this.done();
  },
  act(name, el) {
    const T = this.T();
    switch (name) {
      case "twAdd": { const last = T.tiers[T.tiers.length - 1] || { to: 0, level: "normal", pool: "normal", mods: 0 }; T.tiers.push({ ...last, to: Math.min(T.floors, last.to + 1) }); this.done(); return true; }
      case "twDel": if (T.tiers.length > 1) T.tiers.splice(+el.dataset.i, 1); this.done(); return true;
      case "twReset": DATA.tower = towerData(); this.done(); toastIn("はじめの決まりに戻しました"); return true;
    }
    return false;
  }
};
document.addEventListener("change", e => { if (e.target.dataset && e.target.dataset.tw) WsTower.change(e.target); });
