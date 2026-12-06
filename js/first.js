/* =========================================================
   はじめての人の流れ（2026-12-07。友達が始めて「始めの画面が今のクオリティに合っていない」）
   タイトル → ① 名前 → ② チュートリアルの誘い（全画面） → チュートリアル → ③ 召喚士の証（引き継ぎコード） → ホーム（ログボ）
   進み具合は Account.data.fr（"name" → "tut" → "cert"。無ければ終わっている）。前からのアカウントには無いので出ない
   案内役は「見習い剣士」（チュートリアルと同じ顔。名前は付けない：オーナー）

   体験モード（運営だけ）：今のデータを横によけ、まっさらな新規アカウントとして最初から遊ぶ。
   その間はサーバーにも端末にも保存しない。「終わる」か読み込み直しで、元のデータに戻る
   ========================================================= */

/* 体験モードのあとに読み込み直したら、端末の保存（localStorage）を体験の前に戻す。ほかの何かが読む前に（このファイルは最初に読む） */
(function trialRestore() {
  try {
    const snap = sessionStorage.getItem("kyokai-trial");
    if (!snap) return;
    const o = JSON.parse(snap);
    localStorage.clear();
    Object.entries(o).forEach(([k, v]) => localStorage.setItem(k, v));
    sessionStorage.removeItem("kyokai-trial");
  } catch (e) { try { sessionStorage.removeItem("kyokai-trial"); } catch (x) {} }
})();

const Trial = {
  on: false,
  start() {
    if (!(typeof adminOn === "function" && adminOn())) return;
    if (typeof S !== "undefined" && S && !S.over) { toast("対戦中は始められません"); return; }
    // 端末の保存をまるごと控える（戻すときに使う）
    try {
      const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); }
      sessionStorage.setItem("kyokai-trial", JSON.stringify(o));
    } catch (e) { toast("この端末では体験モードを始められませんでした（保存の控えが取れない）"); return; }
    this.on = true;
    // 保存を止める（サーバーにも端末にも書かない）
    if (Account.saveTimer) { clearTimeout(Account.saveTimer); Account.saveTimer = null; }
    if (Account.unwatch) { try { Account.unwatch(); } catch (e) {} Account.unwatch = null; }
    Account.save = () => {}; Account.saveNow = async () => true; Account.writeCache = () => {}; Account.remember = () => {}; Account.watch = () => {};
    ["set", "update", "remove", "push", "pushWait"].forEach(k => { if (typeof Net[k] === "function") Net[k] = () => Promise.resolve(null); });
    Net.tx = async () => ({ committed: false, val: null });
    Ops.admin = false;   // 運営の特別扱い（全カード所持など）を外して、ふつうの人と同じにする
    // まっさらなアカウント（Account.create と同じ中身。保存はしない）
    const starter = PRESETS.find(p => p.id === CONFIG.STARTER_DECK) || PRESETS[0];
    Account.code = Array.from({ length: 16 }, () => ACCT_CHARS[Math.floor(Math.random() * ACCT_CHARS.length)]).join("");
    Account.data = Account.fix({ gold: CONFIG.STARTING_GOLD, cards: starter ? { ...starter.cards } : {}, decks: starter ? [{ id: "d-starter", name: starter.name, cards: { ...starter.cards } }] : [], created: Date.now() });
    Account.data.fr = "name";
    Account.status = "ready"; Account.isNew = true;
    // はじめての人と同じに見えるよう、端末の「見た・選んだ」の印を消す
    try { ["kyokai-guide", "kyokai-name", DECK_SEL_KEY].forEach(k => localStorage.removeItem(k)); localStorage.setItem(DECK_SEL_KEY, "d-starter"); } catch (e) {}
    if (typeof Tut !== "undefined") Tut.invited = false;
    if (typeof Inbox !== "undefined") Inbox.loginShown = null;
    this.badge();
    FirstRun.go();
  },
  end() { location.reload(); },   // 読み込み直すと、最初の trialRestore が端末の保存を戻す
  badge() {
    let b = document.getElementById("trialbadge");
    if (!b) { b = document.createElement("div"); b.id = "trialbadge"; document.body.appendChild(b); }
    b.innerHTML = `<span>体験モード</span><button type="button" data-act="trialEnd">終わる</button>`;
    document.documentElement.classList.add("trial");
  }
};

const FirstRun = {
  face() { return DEF.squire && DEF.squire.art ? `style="background-image:url('${esc(DEF.squire.art)}')"` : ""; },
  say(html, small) {
    return `<div class="fr-guide ${small ? "sm" : ""}"><p class="fr-who">見習い剣士</p><div class="fr-row"><span class="fr-face" ${this.face()} aria-hidden="true"></span><div class="fr-bub">${html}</div></div></div>`;
  },
  head(en, ja) { return `<h2 class="fr-h"><small>${en}</small>${ja}</h2><div class="fr-orn" aria-hidden="true"></div>`; },
  frame(bg, inner) { return `<div class="fr"><div class="fr-bg" style="background-image:url('${bg}')" aria-hidden="true"></div><div class="fr-in">${inner}</div></div>`; },
  set(v) { if (!Account.data) return; if (v) Account.data.fr = v; else delete Account.data.fr; Account.saveNow(); },

  /* いまの段階の画面を出す（なければ false） */
  go() {
    const st = Account.data && Account.data.fr;
    if (!st) return false;
    if (st === "name") this.showName();
    else if (st === "tut") this.showInvite();
    else this.showCert();
    return true;
  },

  showName(msg) {
    const cur = (Account.data && Account.data.name) || "";
    openOverlay(this.frame("ui/bg-splash.webp", `
      ${this.head("PROLOGUE", "境界へ、ようこそ")}
      <div class="fr-fill"></div>
      ${this.say(`神話・幻想・機械。三つの世界がまじわるこの地で、カードの仲間を呼び出す者――それが<b>召喚士</b>だ。<br>まずは、きみの名前を教えてくれ！`)}
      <label class="fr-fld"><input id="fr-name" size="1" maxlength="10" placeholder="名前（10文字まで）" value="${esc(cur)}" autocomplete="nickname" enterkeyhint="done"><i id="fr-cnt">${cur.length}/10</i></label>
      <p class="fr-hint">${msg ? `<span class="fr-err">${esc(msg)}</span>` : "対戦で相手に見える名前です。あとで変えられます"}</p>
      <button type="button" class="btn primary fr-btn" data-act="frName">この名前で始める</button>
      <div class="fr-fill"></div>`), "start", true);   // 下にも空きを置いて、吹き出しと入力欄を画面の真ん中に（12-07 オーナー）
  },
  showInvite() {
    const r = typeof TUT_REWARD !== "undefined" ? TUT_REWARD : { tickets: 1, gold: 0 };
    const art = id => DEF[id] && DEF[id].art ? `style="background-image:url('${esc(DEF[id].art)}')"` : "";
    openOverlay(this.frame("ui/bg-battle.webp", `
      ${this.head("TUTORIAL", "まずは1戦、いっしょに")}
      <div class="fr-fan" aria-hidden="true"><span class="c1" ${art("squire")}></span><span class="c2"></span><span class="c3" ${art("f-twins")}></span></div>
      ${this.say(`カードの見かた・出しかた・攻撃のしかたを、ぼくが横で教えるよ。基本の6つで<b>10分</b>くらい！`)}
      <div class="fr-fill"></div>
      <p class="fr-hint gold">チュートリアルの「基本」を全部クリアすると</p>
      <div class="fr-chips">${r.gold ? `<span class="fr-chip">${curIcon("gold")}${r.gold.toLocaleString()}G（30連分）</span>` : ""}</div>
      <button type="button" class="btn primary fr-btn" data-act="frTut">チュートリアルを始める</button>
      <button type="button" class="fr-skip" data-act="frSkip">カードゲームに慣れているのでスキップ</button>`), "start", true);
  },
  showCert() {
    const nm = playerName();
    openOverlay(this.frame("ui/bg-home.webp", `
      ${this.head("CERTIFICATE", "召喚士の証")}
      <div class="fr-cert" id="fr-cert">
        <span class="fr-seal" aria-hidden="true"></span>
        <div class="fr-ctitle">見習い召喚士</div>
        <div class="fr-cname">${esc(nm)}</div>
        <div class="fr-code">${esc(Account.fmt(Account.code))}</div>
        <div class="fr-clab">引き継ぎコード</div>
        <div class="fr-row2"><button type="button" class="btn" data-act="acctCopy">コピー</button><button type="button" class="btn" data-act="frCertSave">画像で保存</button></div>
      </div>
      ${this.say(`これは<b>きみだけの証</b>。機種を変えたときに、カードを取り戻す鍵になる。<b>保存しておいて</b>、人には見せないでね。`)}
      <div class="fr-fill"></div>
      <button type="button" class="btn primary fr-btn" data-act="frCertOk">保存した</button>
      <p class="fr-hint">設定の「アカウント」からいつでも見られます</p>`), "start", true);
  },

  /* 証を画像にする（名前とコードを描いた PNG。iPhone は長押しで保存できるよう、画面に出す） */
  async certImage() {
    const W = 720, H = 440, c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d");
    const grd = g.createRadialGradient(W / 2, 140, 20, W / 2, 200, 460); grd.addColorStop(0, "#22305e"); grd.addColorStop(1, "#0f1430");
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    g.strokeStyle = "#d8b468"; g.lineWidth = 6; g.strokeRect(14, 14, W - 28, H - 28);
    g.strokeStyle = "rgba(216,180,104,.4)"; g.lineWidth = 2; g.strokeRect(30, 30, W - 60, H - 60);
    const ser = `"Shippori Mincho B1","Hiragino Mincho ProN","Yu Mincho","Noto Serif CJK JP",serif`;
    g.textAlign = "center"; g.fillStyle = "#d8b468";
    g.font = `700 30px ${ser}`; g.fillText("境界の召喚士　召喚士の証", W / 2, 92);
    g.fillStyle = "#c9b88a"; g.font = `500 22px ${ser}`; g.fillText("見習い召喚士", W / 2, 160);
    g.fillStyle = "#fff"; g.font = `700 48px ${ser}`; g.fillText(playerName(), W / 2, 218);
    g.fillStyle = "#d8b468"; g.font = `700 46px ${ser}`; g.fillText(Account.fmt(Account.code), W / 2, 310);
    g.fillStyle = "#9195b4"; g.font = `500 20px sans-serif`; g.fillText("引き継ぎコード（人に見せないでください）", W / 2, 352);
    const url = c.toDataURL("image/png");
    const box = document.createElement("div"); box.className = "dmodal fr-imgbox";
    box.innerHTML = `<div class="dmodal-in"><img src="${url}" alt="召喚士の証（引き継ぎコード）"><p class="fr-hint">画像を長押しして「写真に保存」してください</p>
      <a class="btn" href="${url}" download="kyokai-code.png">ダウンロード</a> <button type="button" class="btn primary" data-act="frImgClose">閉じる</button></div>`;
    document.body.appendChild(box);
  },

  handleAct(act, el) {
    if (Tour.handleAct(act)) return true;
    switch (act) {
      case "frName": {
        const v = (document.getElementById("fr-name") || {}).value || "";
        const n = String(v).replace(/\s+/g, " ").trim();
        if (!n) { this.showName("名前を入れてください"); return true; }
        setPlayerName(n); this.set("tut"); this.showInvite(); return true;
      }
      case "frTut": this.set("cert"); if (typeof Tut !== "undefined") { Tut.invited = true; Tut.start("card"); } else this.showCert(); return true;
      case "frSkip": if (Account.data && !Account.data.tut) Account.data.tut = "skip"; this.set("cert"); this.showCert(); return true;
      case "frCertSave": this.certImage(); return true;
      case "frImgClose": document.querySelectorAll(".fr-imgbox").forEach(e => e.remove()); return true;
      case "frCertOk": Account.isNew = false; this.set(null); Guide.fresh = true; showStart(); return true;
      case "trialStart": Trial.start(); return true;
      case "guideHide": Guide.mark(el && el.dataset.k); showStart(); return true;
      case "guideGo": Guide.mark(el && el.dataset.k); handleAct(el.dataset.to, el); return true;
      case "questBegin": Quest.show("beginner"); return true;
      case "trialEnd": Trial.end(); return true;
    }
    return false;
  }
};
document.addEventListener("input", e => { if (e.target && e.target.id === "fr-name") { const c = document.getElementById("fr-cnt"); if (c) c.textContent = `${e.target.value.length}/10`; } });

/* =========================================================
   ホームの「次はこれ」（チュートリアルのあと、何をすればいいか見習い剣士が言う。12-07 オーナー）
   進め方（js/quest.js の guideSteps）の今のステップと、その中の小さな一歩を出す
   ========================================================= */
const Guide = {
  fresh: false,
  /* 今の一歩：{ key, say, act, label } か null。上から順に、まだのものを1つだけ。
     一度ボタンを押したか×で閉じた案内（Account.data.gdone）は、もう出さない（12-07 オーナー：遊ぶペースは人それぞれ。後回しにしたものをずっと勧めない） */
  next() {
    if (!Account.data || !["ready", "offline"].includes(Account.status) || typeof Quest === "undefined" || !Quest.ok || !Quest.ok()) return null;
    if (Account.data.guideOff) return null;
    const d = Account.data;
    if (d.created && Date.now() - d.created > 14 * 864e5) return null;   // 始めて2週間までの人だけ（前から遊んでいる人のホームに出し続けない）
    const done = new Set(d.gdone || []), ok = k => !done.has(k);
    const packs = (d.packLog || []).length;
    const wins = Object.values(((d.st || {}).winLv) || {}).reduce((a, n) => a + (+n || 0), 0);   // CPU戦で勝った数（強さごと。チュートリアルは数えない）
    const tutL = d.tutL || [];
    const L = [];
    if (typeof Tut !== "undefined" && !Tut.FIRST.every(x => tutL.includes(x)) && d.tut !== "done") L.push({ key: "tut", say: "まずは<b>チュートリアル</b>で遊び方を覚えよう！", act: "tutorial", label: "チュートリアルへ" });
    const picks = typeof Inbox !== "undefined" && Inbox.myPicks ? Inbox.myPicks() : [];
    if (picks.length) { const pd = Inbox.pickDef(picks[0][0]); L.push({ key: "pick", say: `<b>${esc((pd && pd.name) || "選択券")}</b>を持っているよ！好きなカードを1枚もらえる。`, act: "inboxMail", label: "メールへ" }); }
    else if (typeof Inbox !== "undefined" && Inbox.unclaimed && Inbox.unclaimed() > 0) L.push({ key: "mail", say: "<b>メール</b>に贈り物が届いているよ。", act: "inboxMail", label: "メールへ" });
    if (!packs && (Account.gold >= 100 || Account.tickets > 0)) L.push({ key: "packs", say: `持っている<b>${Account.gold.toLocaleString()}G</b>${Account.tickets ? `と<b>パック券${Account.tickets}枚</b>` : ""}で、<b>パックを開けて</b>カードを増やそう！`, act: "packs", label: "パックへ" });
    if (packs && !d.dk) L.push({ key: "deck", say: "パックで出たカードを、<b>デッキ</b>に入れてみよう。強いカードと入れかえるだけでOK！", act: "decks", label: "デッキへ" });
    if (!wins) L.push({ key: "cpu", say: "<b>CPU戦の初級</b>で1勝してみよう。勝つとGがもらえるよ。", act: "cpu", label: "CPU戦へ" });
    if (Quest.showBeginner && Quest.showBeginner() && !Quest.beginnerDone()) L.push({ key: "begin", say: "<b>初心者歓迎クエスト</b>を全部クリアすると、<b>レジェンド入りのデッキ</b>がもらえるよ。", act: "questBegin", label: "クエストへ" });
    if (typeof Tut !== "undefined" && !d.tutAll) L.push({ key: "tutall", say: `チュートリアルの<b>基本</b>を全部クリアすると<b>${TUT_ALL_GOLD.toLocaleString()}G</b>（30連分）！`, act: "tutorial", label: "チュートリアルへ" });
    const st = Quest.guideOrdered(), i = st.findIndex(x => !x.done);
    if (i >= 0) { const x = st[i]; L.push({ key: "step" + i, say: x.short || `次は「<b>${esc(x.t)}</b>」だ。`, act: (x.go[0] || [])[0] || "quests", label: (x.go[0] || [])[1] || "クエストへ" }); }
    return L.find(x => ok(x.key)) || null;
  },
  mark(k) { const d = Account.data; if (!d || !k) return; d.gdone = [...new Set([...(d.gdone || []), k])]; Account.save(); },
  /* パックの画面：はじめて開く人に、どのパックをどう引くかを示す */
  packHint() {
    const d = Account.data; if (!d || (d.packLog || []).length || !["ready", "offline"].includes(Account.status)) return;
    const box = document.querySelector("#overlay .pkshop"); if (!box || box.querySelector(".pk-guide")) return;
    const p = PACKS.find(x => x.id === Packs.cur), ten = p ? p.price * 10 : 1000, canTen = Account.gold >= ten;
    const btn = box.querySelector(`.pk2.on .pk-btn.${canTen ? "ten" : "one"}`); if (btn) btn.classList.add("tut-point");
    box.insertAdjacentHTML("beforeend", `<div class="pk-guide hguide" role="note"><span class="hg-face" ${FirstRun.face()} aria-hidden="true"></span>
      <div class="hg-bub"><p><small>見習い剣士</small>${box.querySelectorAll(".pk2").length > 1 ? `はじめは<b>${esc(p ? Packs.shortName(p) : "第1弾")}</b>がおすすめ。` : ""}${canTen ? `<b>10パック</b>をまとめて開けてみよう！` : `<b>1パック</b>開けてみよう！`}</p></div></div>`);
  },
  html() {
    const n = this.next(); if (!n) return "";
    return `<div class="hguide" role="note"><span class="hg-face" ${FirstRun.face()} aria-hidden="true"></span>
      <div class="hg-bub"><p><small>見習い剣士</small>${n.say}</p><button type="button" class="btn sm primary" data-act="guideGo" data-k="${esc(n.key)}" data-to="${esc(n.act)}">${esc(n.label)}</button></div>
      <button type="button" class="hg-x" data-act="guideHide" data-k="${esc(n.key)}" aria-label="この案内を閉じる">×</button></div>`;
  }
};

/* =========================================================
   はじめて開いた画面の案内（12-07 オーナー：デッキ編成・ショップ・プロフィールも、パックと同じ形で。
   ずっと見習い剣士だと飽きるので、画面ごとに案内役を変える）
   ・Account.data.tips（見た案内のキー）。始めて2週間までの人だけ
   ・見た目はチュートリアルと同じ部品（#tutbox・暗幕・指）を使う。画面のどこをタップしても次へ
   ========================================================= */
const Tour = {
  key: null, i: 0, timer: 0,
  who(k) {
    const d = id => DEF[id] && DEF[id].art ? DEF[id].art : "";
    if (k === "shop" && typeof Keeper !== "undefined") { const kp = Keeper.cur(); if (kp) return { name: kp.name, face: Keeper.src(kp, "talk1"), keeper: true }; }
    if (k === "decks" || k === "edit") return { name: "知識の神官", face: d("sage") };
    if (k === "profile") return { name: "双子の妖精", face: d("f-twins") };
    if (k === "packres") return { name: "花摘みの少女", face: d("n-flowergirl") };
    return { name: "見習い剣士", face: d("squire") };
  },
  STEPS: {
    decks: [
      { say: "わしは<b>知識の神官</b>。ここは<b>デッキ編成</b>じゃ。対戦に使う<b>30枚</b>のデッキを作る場所じゃよ。" },
      { sel: ".dl-act.main", say: "「<b>新しく作る</b>」から、自分だけのデッキを組めるぞ。" },
      { sel: "#dbgrid .dbt-open", say: "デッキを押すと、<b>使う・編集・中身を見る</b>などが選べる。<b>長押し</b>なら、すぐそのデッキを使うぞ。" },
      { sel: ".dl-head .helpbtn", say: "迷ったら「<b>？</b>」を押せば、説明が読めるのじゃ。" }
    ],
    edit: [
      { sel: "#deck-pool", say: "下の一覧のカードを<b>タップ</b>すると、デッキに1枚入る。<b>長押し</b>で、くわしく見られるぞ。" },
      { sel: "#deck-in", say: "上に並ぶのが、今のデッキじゃ。「<b>−</b>」で1枚抜ける。" },
      { sel: ".dcount", say: "これが枚数。<b>30枚</b>ちょうどで対戦に使える。押すと、コストのグラフも見られるぞ。" },
      { sel: ".dfbtn", say: "「<b>絞り込み</b>」で、世界やコストでカードを探せる。" },
      { sel: '[data-act="deckSave"]', say: "できたら「<b>保存</b>」。はじめは<b>1つの世界</b>にしぼると、カードどうしがかみ合いやすいぞ。" }
    ],
    shop: [
      { say: "おう、新入りか。ここは<b>ショップ</b>だ。<b>魔石</b>やGで、いろんな物と交換できるぜ。" },
      { sel: ".sh-cat.c-trade", say: "<b>カードと交換</b>。欲しいカードを、魔石で1枚ずつ手に入れられる。" },
      { sel: ".sh-cat.c-dis", say: "<b>分解</b>。デッキに入れられる枚数より多いダブりは、ここで<b>魔石</b>に変えちまいな。" },
      { sel: ".sh-cat.c-ticket", say: "魔石は<b>パック券</b>にも替えられるぜ。" },
      { sel: ".sh-cat.c-info", say: "<b>情報屋</b>じゃ、ボス戦の攻略や便利な品をGで売ってる。また来な！" }
    ],
    packres: [
      { sel: ".ms-grid, .rs-grid", say: "おめでとう！出たカードは、もう<b>きみのもの</b>。カードを押すと効果が見られるよ。" },
      { sel: '.msb-btns [data-act="packs"], .rs-btns [data-act="packs"]', say: "ここを押すと、<b>パックの一覧</b>に戻れる。" },
      { sel: '.ms-panel .topbar .btn, .rs .topbar .btn', say: "出たカードは<b>デッキ</b>に入れて使おう。パックの画面の下の「<b>デッキ</b>」から行けるよ！" }
    ],
    profile: [
      { sel: ".pf-card", say: "ここは<b>プロフィール</b>！対戦の相手に見える、きみの<b>名前・称号・アイコン</b>だよ。" },
      { sel: '[data-act="nameEdit"]', say: "名前はここから、<b>いつでも変えられる</b>よ！" },
      { sel: ".pf-tabs", say: "<b>称号</b>は条件を満たすと手に入る。<b>アイコン</b>は持っているキャラの絵から選べて、<b>スタンプ</b>は対戦中に送れるよ！" },
      { sel: '.pf-tabs [data-v="icon"]', say: "さっそく<b>アイコン</b>を変えてみよう！ねー！" }
    ]
  },
  /* 画面を開いたときに呼ぶ */
  maybe(k) {
    const d = Account.data;
    if (!d || !this.STEPS[k] || this.key || !["ready", "offline"].includes(Account.status) || d.fr) return;
    if ((d.tips || []).includes(k) || (d.created && Date.now() - d.created > 14 * 864e5)) return;
    if (typeof Tut !== "undefined" && Tut.on && Tut.on()) return;
    if (typeof DeckLesson !== "undefined" && DeckLesson.on) return;   // デッキを組むチュートリアルの最中は、ほかの案内を出さない
    this.key = k; this.i = 0;
    clearInterval(this.timer);
    this.timer = setInterval(() => this.draw(), 250);
    setTimeout(() => this.draw(), 60);
  },
  steps() { return (this.STEPS[this.key] || []).filter(s => !s.sel || document.querySelector(s.sel)); },
  /* 案内を始めてよいか（10連のめくりの演出が終わるまで待つ） */
  ready(k) { return k !== "packres" || (!document.querySelector("#overlay .hidden-until") && !document.getElementById("cutin") && !document.getElementById("ms-skip")); },
  draw() {
    if (!this.key) return;
    if (document.getElementById("overlay").hidden || (typeof S !== "undefined" && S && !S.over)) { this.end(false); return; }
    if (!this.ready(this.key)) { Tut.hide(); return; }
    const L = this.steps(), s = L[this.i];
    if (!s) { this.end(true); return; }
    const W = this.who(this.key), k = `${this.key}-${this.i}`;
    let b = document.getElementById("tutbox");
    if (!b) { b = document.createElement("div"); b.id = "tutbox"; b.setAttribute("role", "status"); document.body.appendChild(b); }
    if (b.dataset.k !== k) {
      b.dataset.k = k;
      b.innerHTML = `<div class="tut-in"><span class="tut-face ${W.keeper ? "kp" : ""}" aria-hidden="true" style="background-image:url('${esc(W.face)}')"></span>
        <div class="tut-txt"><small>${esc(W.name)}　${this.i + 1} / ${L.length}</small><p>${s.say}</p><span class="tut-tapnext">${this.i === L.length - 1 ? "タップで終わる" : "タップで次へ"} ▶</span></div>
        <button type="button" class="tut-x" data-act="tourSkip" aria-label="案内をとじる">とじる</button></div>`;
      b.classList.remove("in"); void b.offsetWidth; b.classList.add("in");
    }
    b.hidden = false; b.classList.remove("hint", "faded");   // 対戦で薄くした印が残っていると、案内が暗く見えた（12-07）
    const els = s.sel ? [document.querySelector(s.sel)].filter(Boolean) : [];
    if (els[0] && this._sc !== k) { this._sc = k; const r = els[0].getBoundingClientRect(); if (r.top < 60 || r.bottom > innerHeight - 90) { const o = document.getElementById("overlay"); o.scrollTop += r.bottom - (innerHeight - 96); } }   // 下の帯の上に来るように（ショップは上の店員が貼りついているので、真ん中だと隠れる）   // 画面の外なら見える所まで
    Tut.drawSpot(Tut.merge(els.map(e => e.getBoundingClientRect()).filter(r => r.width && r.height)), true);
    Tut.drawFinger(els.length ? { tap: true, hl: () => s.sel } : {}, null);
    let c = document.getElementById("tutcatch");
    if (!c) { c = document.createElement("button"); c.type = "button"; c.id = "tutcatch"; c.setAttribute("aria-label", "次へ"); document.body.appendChild(c); }
    c.dataset.act = "tourNext"; c.hidden = false;
    Tut.place(b, {}, els);
  },
  next() { this.i++; this.draw(); },
  end(seen) {
    clearInterval(this.timer);
    const k = this.key; this.key = null;
    Tut.hide();
    const c = document.getElementById("tutcatch"); if (c) c.dataset.act = "tutNext";
    if (seen && k && Account.data) { Account.data.tips = [...new Set([...(Account.data.tips || []), k])]; Account.save(); }
  },
  handleAct(act) {
    if (act === "tourNext") { this.next(); return true; }
    if (act === "tourSkip") { this.end(true); return true; }
    return false;
  }
};
