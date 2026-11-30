/* =========================================================
   シリアルコードの入力（オプション → シリアルコード）
   カード工房で作ったコードを入力すると、G・カードを受け取れる。1アカウント1回まで。
   公開データ（game-data.json）にはコードのハッシュだけがあり、入力したコードのハッシュと照らし合わせる。
   ※ アカウントのデータは端末が書き込むので、詳しい人ならズルはできる（友達同士で遊ぶ前提）
   ========================================================= */

const Serial = {
  busy: false,
  result: null,   // { label, gold, cards: {id: n} }

  show(msg, ok) {
    const usable = Account.status === "ready";
    openOverlay(`<div class="panel">
      <div class="topbar"><button type="button" class="btn sm" data-act="back">← 戻る</button><b>シリアルコード</b></div>
      ${Account.status === "free" ? `<p class="onl-msg">試遊モードでは使えません。</p>`
        : !usable ? `<p class="onl-msg">サーバーに接続できていないため使えません。通信できる場所で開き直してください。</p>` : ""}
      <p class="lead">配られたシリアルコード（12文字）を入力すると、Gやカードを受け取れます。同じコードは1回だけ使えます。</p>
      <div class="joinrow">
        <input class="otxt code serialin" id="serial-in" placeholder="XXXX-XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="16" ${usable ? "" : "disabled"}>
      </div>
      <button type="button" class="btn primary" data-act="serialGo" ${usable && !this.busy ? "" : "disabled"}>受け取る</button>
      <p class="onl-msg ${ok ? "okmsg" : ""}" id="serial-msg" role="status">${msg ? esc(msg) : ""}</p>
    </div>`, "options", true);
  },

  showResult() {
    const r = this.result; if (!r) return;
    const list = Object.entries(r.cards).filter(([id]) => DEF[id]);
    openOverlay(`<div class="panel">
      <h2 class="title sm">受け取りました</h2>
      <p class="lead">「${esc(r.label)}」</p>
      ${r.gold ? `<p class="serialgold">＋${r.gold}G</p>` : ""}
      ${r.bossTest ? `<p class="boss-sign">検証用：${esc(BOSSES[r.bossTest].name)}と戦えます。<small>報酬・クエスト・連勝はありません。使用中のデッキで戦います</small></p>
        <button type="button" class="btn primary" data-act="bossTestGo" data-v="${esc(r.bossTest)}">${esc(BOSSES[r.bossTest].name)}と戦う</button>` : ""}
      ${r.boss ? `<p class="boss-sign">……境界が、揺らいでいる。<small>次の上級戦で、隠しボスが乱入します</small></p>` : ""}
      ${list.length ? `<div class="serialcards">${list.map(([id, n]) => `<div class="serialcard">${cardHTML(DEF[id], { static: true })}<span>${esc(DEF[id].name)} ×${n}</span></div>`).join("")}</div>` : ""}
      <p class="datainfo">所持G：${Account.gold}G</p>
      <button type="button" class="btn primary" data-act="optBack">ホームに戻る</button>
    </div>`, "options", true);
  },

  async redeem() {
    if (this.busy || Account.status !== "ready") return;
    const code = serialNorm(($("#serial-in") || {}).value);
    const say = (m, ok) => { const el = $("#serial-msg"); if (el) { el.textContent = m; el.classList.toggle("okmsg", !!ok); } };
    if (code.length !== 12) { say("12文字のコードを入力してください（ハイフンはなくても大丈夫です）"); return; }
    this.busy = true;
    say("確認しています…");
    try {
      // 起動後に新しく作られたコードにも対応するため、最新の公開データを読み直す
      let list = SERIALS;
      try { list = normalizeData(await fetchPublished()).serials; SERIALS = list; } catch { /* 読めなければ手元のもので確認 */ }
      const h = await serialHash(code);
      const s = list.find(x => x.h === h);
      if (!s) { say("このコードは使えません。入力が正しいか確かめてください"); return; }
      const today = localDate();
      if (s.until && today > s.until) { say(`このコードの有効期限（${s.until}）は過ぎています`); return; }
      if (!Account.data.redeemed) Account.data.redeemed = {};
      if (Account.data.redeemed[h] && !s.repeat) { say("このコードはもう受け取っています"); return; }
      // パラレルを手放す（11-30）：一覧を出して選んでもらう。手放したときに「使った」にする
      if (s.paraUndo) { this.undo = { h, label: s.label, repeat: !!s.repeat, sel: null }; this.showUndo(); return; }
      // 受け取り
      if (!s.repeat) Account.data.redeemed[h] = Date.now();
      if (s.boss) Account.data.bossNext = true;
      if (s.bossTest) {   // 検証用：何も配らず、その場でボスと戦うボタンを出す
        if (!s.repeat) { Account.data.redeemed[h] = Date.now(); await Account.saveNow(); }
        this.result = { label: s.label, gold: 0, cards: {}, bossTest: s.bossTest };
        this.showResult();
        return;
      }
      Account.data.gold += s.gold;
      Object.entries(s.cards).forEach(([id, n]) => { if (DEF[id]) Account.data.cards[id] = (Account.data.cards[id] || 0) + n; });
      const saved = await Account.saveNow();
      if (!saved) {
        // 保存できなければ元に戻す
        delete Account.data.redeemed[h];
        Account.data.gold -= s.gold;
        Object.entries(s.cards).forEach(([id, n]) => { if (DEF[id]) Account.data.cards[id] -= n; if (Account.data.cards[id] <= 0) delete Account.data.cards[id]; });
        Account.writeCache();
        say("保存できませんでした。通信状態を確認して、もう一度試してください");
        return;
      }
      Sound.play("rare", 3);
      this.result = { label: s.label, gold: s.gold, cards: s.cards, boss: !!s.boss };
      this.showResult();
    } finally {
      this.busy = false;
    }
  },

  /* ---------- パラレルを手放す（11-30）---------- */
  undo: null,
  undoList() { return typeof Skins === "undefined" ? [] : SKINS.filter(s => Skins.isPara(s) && Skins.owned(s)); },
  showUndo(msg) {
    const U = this.undo; if (!U) return this.show();
    const list = this.undoList();
    if (U.sel == null) U.sel = list.map(s => s.id);   // 最初は全部選んだ状態
    U.sel = U.sel.filter(id => list.some(s => s.id === id));
    openOverlay(`<div class="panel">
      <div class="topbar"><button type="button" class="btn sm" data-act="serial">← 戻る</button><b>${esc(U.label)}</b></div>
      ${msg ? `<p class="callout">${esc(msg)}</p>` : ""}
      <p class="lead small">持っているパラレルです。<b>手放すものにチェック</b>を付けて、下のボタンを押してください。手放したパラレルは、またパックから出るようになります。元のカードはなくなりません。</p>
      ${list.length ? `<div class="undo-list">${list.map(s => { const on = U.sel.includes(s.id), c = DEF[s.card];
        return `<button type="button" class="undo-row ${on ? "on" : ""}" data-act="undoSel" data-id="${esc(s.id)}" aria-pressed="${on}">
          <span class="undo-pic">${c ? cardHTML(c, { static: true, look: { a: s.art } }) : ""}</span>
          <span class="undo-txt"><b>${esc(c ? c.name : s.card)}</b><small>${esc(s.name || "")}</small></span><i class="undo-ck">${on ? "✓" : ""}</i></button>`; }).join("")}</div>
        <button type="button" class="btn primary" data-act="undoGo" ${U.sel.length ? "" : "disabled"}>${U.sel.length}種を手放す</button>`
        : `<p class="callout">パラレルは持っていません。</p>`}
    </div>`, "options", true);
  },
  async undoGo() {
    const U = this.undo; if (!U || !U.sel.length || Account.status !== "ready") return;
    const d = Account.data, ids = new Set(U.sel);
    const before = { skins: [...(d.skins || [])], alt: { ...(d.alt || {}) }, icon: d.icon };
    d.skins = (d.skins || []).filter(x => !ids.has(x));
    const alt = { ...(d.alt || {}) }; Object.keys(alt).forEach(k => { if (ids.has(alt[k])) delete alt[k]; }); d.alt = alt;
    if (d.icon && ids.has(d.icon)) delete d.icon;   // パラレルのアイコンを付けていたら、おまかせに戻す
    if (!U.repeat) { d.redeemed = d.redeemed || {}; d.redeemed[U.h] = Date.now(); }
    const saved = await Account.saveNow();
    if (!saved) {
      d.skins = before.skins; d.alt = before.alt; if (before.icon) d.icon = before.icon; if (!U.repeat) delete d.redeemed[U.h];
      Account.writeCache(); return this.showUndo("保存できませんでした。通信状態を確認して、もう一度試してください");
    }
    if (typeof Skins !== "undefined") Skins.apply();
    const n = ids.size; this.undo = null;
    toast(`パラレルを${n}種手放しました`); this.show(`パラレルを${n}種手放しました。`, true);
  },

  handleAct(act, el) {
    switch (act) {
      case "undoSel": { const U = this.undo; if (!U) return true; const id = el.dataset.id; U.sel = U.sel.includes(id) ? U.sel.filter(x => x !== id) : [...U.sel, id]; this.showUndo(); return true; }
      case "undoGo": this.undoGo(); return true;
      case "serial": this.show(); return true;
      case "serialGo": this.redeem(); return true;
      case "bossTestGo": $("#overlay").hidden = true; startBossTest(el.dataset.v); return true;
    }
    return false;
  }
};

document.addEventListener("input", e => {
  if (e.target.id === "serial-in") e.target.value = serialFmt(e.target.value).slice(0, 14);
});
document.addEventListener("keydown", e => {
  if (e.key === "Enter" && e.target.id === "serial-in") Serial.redeem();
});
