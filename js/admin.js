/* =========================================================
   カード工房：管理者向けの設定（パック・報酬・CPUデッキ・シーズン）
   editor.js から呼ばれる。DATA / saveDraft / renderStatus / stepper は editor.js のもの
   ========================================================= */

const RARITY_KEYS = ["common", "rare", "sr", "ur", "legend"];

const Admin = {
  packId: null,
  confirm: null,   // { kind, id }
  importMsg: "",
  sd: { label: "", gold: 0, cards: {}, until: "" },   // 作りかけのシリアルコード
  serialMsg: "",
  lastCode: null,

  pack() { return (DATA.packs || []).find(p => p.id === this.packId) || (DATA.packs || [])[0] || null; },
  touch(re) { saveDraft(); renderStatus(); if (re) re.call(this); },

  /* ---------- パック ---------- */
  renderPacks() {
    const el = $("#tab-packs"); if (!el) return;
    if (!DATA.packs) DATA.packs = [];
    const p = this.pack();
    if (p) this.packId = p.id;
    const sumN = p ? RARITY_KEYS.reduce((a, r) => a + (+p.odds.normal[r] || 0), 0) : 0;
    const sumL = p ? RARITY_KEYS.reduce((a, r) => a + (+p.odds.last[r] || 0), 0) : 0;
    const inPack = p ? new Set(p.cards) : new Set();
    const pset = p ? p.set || "1" : "1";
    const byR = r => DATA.cards.filter(c => c.rarity === r && c.limit > 0 && (c.set || "1") === pset);   // このパックの弾のカードだけ並べる
    el.innerHTML = `
      <h2>パック</h2>
      <p class="hint">パックの中身・値段・排出率を決めます。「販売中」を外すと、ゲームのパック一覧に出なくなります（持っているカードは消えません）。</p>
      <div class="packtabs">
        ${DATA.packs.map(x => `<button type="button" class="chipbtn ${p && x.id === p.id ? "on" : ""}" data-act="packSel" data-id="${esc(x.id)}">${esc(x.name)}${x.open ? "" : "（停止中）"}</button>`).join("")}
        <button type="button" class="btn sm" data-act="packAdd">＋ 新しいパック</button>
      </div>
      ${!p ? `<p class="hint">パックがありません。</p>` : `
      <div class="fgroup">
        <span class="gl">基本</span>
        <div class="frow">
          <div class="field grow"><label for="pk-name">名前</label><input class="txt" id="pk-name" data-admin="pk-name" value="${esc(p.name)}" maxlength="24"></div>
          <div class="field"><span class="lab">値段（G）</span>${stepper("pk-price", p.price, "値段")}</div>
          <div class="field"><span class="lab">1パックの枚数</span>${stepper("pk-size", p.size, "枚数")}</div>
        </div>
        <label class="check" style="max-width:320px"><input type="checkbox" data-admin="pk-open" ${p.open ? "checked" : ""}><span><b>販売中</b><span>ゲームのパック一覧に表示する</span></span></label>
        <div class="field"><span class="lab">弾</span><div class="seg" role="group" aria-label="パックの弾">${SET_KEYS.map(k => [k, SETS[k]]).map(([k, v]) => `<button type="button" data-act="pkSet" data-v="${k}" aria-pressed="${pset === k}">${v}</button>`).join("")}</div>
          <span class="hint small">下のカード一覧は、この弾のカードだけ出ます。第2弾は世界ごとに 2-1・2-2・2-3 の3つに分かれます。</span></div>
      </div>
      ${pset !== "1" ? `<div class="fgroup">
        <span class="gl">パック開放戦</span>
        <p class="hint">このパックは、プレイヤーが開放戦に勝つまでショップに出ません（${esc(setName(pset))}のカードも、一覧や交換に出ません）。開放戦はパックごとにルールを決めます。プレイヤーには「指定されたルールのもとで戦う」ことと、このパックのルールを毎回表示します。</p>
        <div class="field"><span class="lab">ルール</span><div class="seg" role="group" aria-label="開放戦のルール">${Object.entries(GATE_RULES).map(([k, v]) => `<button type="button" data-act="pkGRule" data-v="${k}" aria-pressed="${(p.gateRule || "world") === k}">${v.label}</button>`).join("")}</div></div>
        ${(p.gateRule || "world") === "world" ? `<div class="field"><span class="lab">世界</span><div class="seg" role="group" aria-label="世界限定の世界">${Object.entries(WORLDS).map(([k, v]) => `<button type="button" data-act="pkGWorld" data-v="${k}" aria-pressed="${p.gateWorld === k}">${v}</button>`).join("")}</div>
          ${p.gateWorld ? "" : `<span class="hint small warn">世界を決めてください（決めないと、だれも挑めません）。</span>`}</div>` : ""}
        <p class="hint">プレイヤーに見えるルール：${esc(GATE_RULES[p.gateRule || "world"].text(p))}</p>
        <div class="frow">
          <div class="field grow"><label for="pk-gdeck">相手（CPU のデッキ）</label>
            <select class="txt" id="pk-gdeck" data-admin="pk-gdeck"><option value="">自動（世界限定なら、その世界だけの CPU デッキ。なければ上級のデッキ）</option>${(DATA.decks || []).filter(d => d.level !== "test").map(d => `<option value="${esc(d.id)}" ${p.gateDeck === d.id ? "selected" : ""}>${esc(d.name)}</option>`).join("")}</select></div>
          <div class="field"><span class="lab">強さ</span><div class="seg" role="group" aria-label="開放戦の強さ">${[["easy", "初級"], ["normal", "中級"], ["hard", "上級"]].map(([k, v]) => `<button type="button" data-act="pkGLevel" data-v="${k}" aria-pressed="${(p.gateLevel || "hard") === k}">${v}</button>`).join("")}</div></div>
        </div>
      </div>` : ""}
      <div class="fgroup">
        <span class="gl">排出率（%）</span>
        <div class="oddsgrid">
          <span></span>${RARITY_KEYS.map(r => `<b>${RARITY[r]}</b>`).join("")}<b>合計</b>
          <span>1〜${p.size - 1}枚目</span>${RARITY_KEYS.map(r => `<input class="txt num" type="number" step="0.1" min="0" data-num="pk-odds-normal-${r}" id="f-pk-odds-normal-${r}" value="${p.odds.normal[r]}" aria-label="通常枠の${RARITY[r]}">`).join("")}<span class="${Math.abs(sumN - 100) < 0.01 ? "ok" : "bad"}">${+sumN.toFixed(2)}%</span>
          <span>${p.size}枚目</span>${RARITY_KEYS.map(r => `<input class="txt num" type="number" step="0.1" min="0" data-num="pk-odds-last-${r}" id="f-pk-odds-last-${r}" value="${p.odds.last[r]}" aria-label="最後の枠の${RARITY[r]}">`).join("")}<span class="${Math.abs(sumL - 100) < 0.01 ? "ok" : "bad"}">${+sumL.toFixed(2)}%</span>
        </div>
        <p class="hint">合計が100%でなくても動きます（比率として使います）が、表示が分かりにくくなるので100%にそろえるのがおすすめです。入っていないレア度が出たときは、1つ下のレア度から選ばれます。</p>
      </div>
      <div class="fgroup">
        <span class="gl">入っているカード（${p.cards.length}種）</span>
        <div class="frow">
          <button type="button" class="btn sm" data-act="pkAll">すべて入れる</button>
          <button type="button" class="btn sm" data-act="pkNoStarter">スターター用（効果なしの st- カード）以外を入れる</button>
          <button type="button" class="btn sm" data-act="pkNone">すべて外す</button>
        </div>
        ${RARITY_KEYS.map(r => `<div class="pkr"><b>${RARITY[r]}（${byR(r).filter(c => inPack.has(c.id)).length}/${byR(r).length}）</b>
          <div class="pkcards">${byR(r).map(c => `<label class="pkc ${inPack.has(c.id) ? "on" : ""}"><input type="checkbox" data-pk-card="${esc(c.id)}" ${inPack.has(c.id) ? "checked" : ""}>${esc(c.name)}<small>${c.cost}</small></label>`).join("")}</div></div>`).join("")}
      </div>
      <div class="frow">
        ${this.confirm && this.confirm.kind === "pack" ? `<span class="warn">「${esc(p.name)}」を削除します。</span><button type="button" class="btn sm danger" data-act="packDelYes">削除する</button><button type="button" class="btn sm" data-act="cancelConfirm">やめる</button>`
          : `<button type="button" class="btn sm danger" data-act="packDel">このパックを削除</button>`}
      </div>`}`;
  },

  /* ---------- 報酬・CPU・シーズン ---------- */
  renderEco() {
    const el = $("#tab-eco"); if (!el) return;
    const cfg = DATA.config;
    const decks = DATA.decks || [];
    const cards = Object.fromEntries(DATA.cards.map(c => [c.id, c]));
    const SUBS = [["money", "G・ログインボーナス"], ["cpu", "CPU・デッキ"], ["mail", "メール・お知らせ・配布"], ["ops", "メンテナンス・運営"], ["keeper", "ショップの店員"], ["info", "情報屋"], ["titles", "称号"], ["stamps", "スタンプ"], ["skins", "スキン"], ["sen", "選定戦"], ["season", "シーズン（リセット）"]];
    const sub = this.ecoSub || "money";
    const nav = `<div class="seg ecosub" role="tablist">${SUBS.map(([k, l]) => `<button type="button" role="tab" data-act="ecoSub" data-v="${k}" aria-pressed="${sub === k}">${l}</button>`).join("")}</div>`;
    const S = {};
    S.money = `
      <div class="fgroup">
        <span class="gl">G（ゴールド）</span>
        <div class="cfg">
          ${Object.entries(CONFIG_INFO).filter(([k, v]) => v.group === "eco" && !k.startsWith("MAKO_") && !k.startsWith("SEN_")).map(([k, v]) => `<div class="item">
            <label for="f-cfg-${k}">${v.label}<small>初期値 ${DEFAULT_CONFIG[k]}</small></label>
            ${stepper("cfg-" + k, cfg[k], v.label)}
          </div>`).join("")}
        </div>
        <p class="hint">負けたときは0Gです。「始めたときに配るG」は、新しく始めた人にだけ配られます。</p>
      </div>
      <div class="fgroup">
        <span class="gl">ログインボーナス</span>
        <p class="hint">1日1回、ホームを開いたときにもらえます。上から順に1日ずつ進み、最後まで行ったら最初に戻ります。休んでも進んだ分は消えません。</p>
        <table class="lbtbl"><tr><th>日</th><th>G</th><th>魔石</th><th>パック券</th></tr>
          ${(DATA.login || []).map((x, i) => `<tr><td>${i + 1}日目</td>${["gold", "stones", "tickets"].map(k => `<td><input class="txt" type="number" min="0" step="${k === "tickets" ? 1 : 10}" value="${x[k] || 0}" data-login="${i}" data-k="${k}" style="width:90px" aria-label="${i + 1}日目の${k}"></td>`).join("")}</tr>`).join("")}
        </table>
      </div>`;
    S.cpu = `
      <div class="fgroup">
        <span class="gl">サンプルデッキ（ベータ用）</span>
        <label class="check" style="max-width:560px"><input type="checkbox" data-admin="sample" ${cfg.SAMPLE_DECKS ? "checked" : ""}><span><b>全カードで組める「サンプルデッキ」を許可する</b><span>オンの間は、遊ぶ人が持っていないカードも使ってデッキを組めます（カードの調整用）。オフにすると、サンプルデッキは対戦に使えなくなります（所持カード・Gには影響しません）。</span></span></label>
      </div>
      <div class="fgroup">
        <span class="gl">スターターデッキ（新しく始めた人に配るカード）</span>
        <select class="txt" data-admin="starter" aria-label="スターターデッキ">
          ${decks.map(d => `<option value="${esc(d.id)}" ${cfg.STARTER_DECK === d.id ? "selected" : ""}>${esc(d.name)}（${deckCount(d)}枚）</option>`).join("")}
        </select>
        <p class="hint">下の「CPU・サンプルデッキ」の中から選びます。中身は「デッキ」タブで組めます。</p>
      </div>
      <div class="fgroup">
        <span class="gl">CPU・サンプルデッキ</span>
        <p class="hint">CPUは、選ばれた強さのデッキの中からランダムに1つ使います。<b>中身の編集・新しいデッキは「デッキ」タブ</b>でできます。 <button type="button" class="btn sm" data-tab="decks">デッキタブを開く</button></p>
        <div class="cpudecks">${decks.map(d => {
          const pr = deckProblems(d, cards, cfg);
          const isStarter = cfg.STARTER_DECK === d.id;
          return `<div class="cpudeck">
            <div class="frow">
              <input class="txt" data-admin="deck-name" data-id="${esc(d.id)}" value="${esc(d.name)}" maxlength="16" aria-label="デッキ名" style="flex:1;min-width:140px">
              <select class="txt" data-admin="deck-level" data-id="${esc(d.id)}" aria-label="CPUの強さ" style="width:auto">
                ${["easy", "normal", "hard", "ex", "kyoku", "gift"].map(l => `<option value="${l}" ${d.level === l ? "selected" : ""}>${{ easy: "初級", normal: "中級", hard: "上級", ex: "超級", kyoku: "極級", gift: "初心者の贈り物" }[l]}</option>`).join("")}
              </select>
              ${isStarter ? `<span class="tagS">スターター</span>` : ""}
            </div>
            <div class="frow"><label class="small" for="dk-key-${esc(d.id)}">代表カード</label>
              <select class="txt" id="dk-key-${esc(d.id)}" data-admin="deck-key" data-id="${esc(d.id)}" style="flex:1;min-width:160px">
                <option value="">おまかせ（いちばんコストの高いキャラ）</option>
                ${Object.keys(d.cards).map(id => cards[id]).filter(c => c && c.type === "char").sort((a, b) => b.cost - a.cost).map(c => `<option value="${esc(c.id)}" ${d.key === c.id ? "selected" : ""}>${esc(c.name)}（${RARITY[c.rarity] || ""}・${c.cost}）</option>`).join("")}
              </select></div>
            <span class="${pr.length ? "bad" : "ok"} small">${deckCount(d)}枚${pr.length ? " ・ " + esc(pr[0]) : ""}</span>
            <details><summary>中身を見る</summary><p class="hint">${Object.entries(d.cards).map(([id, n]) => `${esc(cards[id] ? cards[id].name : "（不明）")}×${n}`).join("、")}</p></details>
            <div class="frow">
              <button type="button" class="btn sm" data-act="cpuCopyCode" data-id="${esc(d.id)}">デッキコードをコピー</button>
              ${this.confirm && this.confirm.kind === "deck" && this.confirm.id === d.id
                ? `<button type="button" class="btn sm danger" data-act="cpuDelYes" data-id="${esc(d.id)}">削除する</button><button type="button" class="btn sm" data-act="cancelConfirm">やめる</button>`
                : `<button type="button" class="btn sm danger" data-act="cpuDel" data-id="${esc(d.id)}" ${isStarter ? "disabled title=\"スターターに選ばれているデッキは削除できません\"" : ""}>削除</button>`}
            </div>
          </div>`;
        }).join("")}</div>
        <div class="field">
          <label for="cpu-code">デッキコードから追加</label>
          <textarea class="txt" id="cpu-code" rows="3" placeholder="KYK1:..."></textarea>
          <div class="frow">
            <select class="txt" id="cpu-level" style="width:auto">
              <option value="easy">初級</option><option value="normal" selected>中級</option><option value="hard">上級</option><option value="ex">超級</option><option value="kyoku">極級</option>
            </select>
            <button type="button" class="btn sm primary" data-act="cpuAdd">追加</button>
            <span class="warn">${esc(this.importMsg)}</span>
          </div>
        </div>
      </div>`;
    S.mail = `
      <div class="fgroup ecoguide">
        <span class="gl">どれを使う？</span>
        <ul class="hint">
          <li><b>カードの調整を知らせたい</b> → ①「お知らせの下書き」。変わったカードが自動で並ぶので、確かめて「メールにする」→ 上の「公開する」</li>
          <li><b>文だけのお知らせ・G やカードを配るメール</b> → ②「お知らせ・メールを書く」</li>
          <li><b>決まった人にだけ配りたい</b>（友達に教えるコード） → ③「シリアルコード」</li>
          <li><b>クエストを変えたい・期間限定を出したい</b> → 上の「クエスト」タブ</li>
        </ul>
        <p class="hint">どれも、上の「公開する」を押すまでゲームには届きません。</p>
      </div>
      <div class="fgroup" id="notice-box">${Notice.html()}</div>
      <div class="fgroup" id="inbox-box">${this.inboxHTML()}</div>
      <div class="fgroup" id="serial-box">${this.serialHTML()}</div>
      <div class="fgroup"><span class="gl">④ クエスト</span><p class="hint">デイリー・初心者歓迎・期間限定は、上の「クエスト」タブで作ります。</p><button type="button" class="btn sm" data-tab="quests">クエストタブを開く</button></div>`;
    S.ops = `
      <div class="fgroup">
        <span class="gl">メンテナンス</span>
        <p class="hint">「メンテナンス中にする」にして公開すると、プレイヤーは入れなくなります。遊んでいる人は、対戦が終わってホームに戻ったところで止まります。終わったら「ふつうに戻す」にして公開してください。</p>
        <div class="seg"><button type="button" data-act="maintSet" data-v="1" aria-pressed="${+cfg.MAINT === 1}">メンテナンス中にする</button><button type="button" data-act="maintSet" data-v="0" aria-pressed="${+cfg.MAINT !== 1}">ふつうに戻す</button></div>
        <label class="fl" for="maint-note">メンテナンス画面に出す文（終わる予定など。80文字まで）</label>
        <input class="txt" id="maint-note" maxlength="80" value="${esc(cfg.MAINT_NOTE || "")}" placeholder="例：終了予定 11月16日 15:00ごろ">
        <p class="hint">空にすると出しません。</p>
      </div>
      <div class="fgroup">
        <span class="gl">運営用アカウント</span>
        <p class="hint">登録したアカウントだけ、<b>メンテナンス中も入れる・全カードを3枚ずつ持っている扱い・まだ開放していない弾や非公開のボスも見える</b>ようになります（持ち物そのものは増えません）。公開データにはコードそのものではなく、暗号化した形だけを載せます。</p>
        <div class="frow"><input class="txt" id="admin-code" maxlength="24" placeholder="引き継ぎコード（16文字）" style="max-width:260px" autocomplete="off"><button type="button" class="btn sm" data-act="adminAdd">登録する</button></div>
        ${this.adminMsg ? `<p class="hint"><b>${esc(this.adminMsg)}</b></p>` : ""}
        <p class="hint">登録済み：${(cfg.ADMINS || []).length}件 ${(cfg.ADMINS || []).length ? `<button type="button" class="btn sm danger" data-act="adminClear">全部消す</button>` : ""}</p>
        <p class="hint">引き継ぎコードは、運営に使う端末のゲームで「設定（歯車）」→「アカウント」に出ます。登録したら「公開する」を押して、その端末でゲームを開き直してください（ホームに「運営」と出ます）。</p>
      </div>`;
    S.keeper = this.keeperHTML();
    S.info = this.infoHTML();
    S.titles = this.titlesHTML();
    S.stamps = this.stampsHTML();
    S.skins = this.skinsHTML();
    S.sen = this.senHTML();
    S.season = `
      <div class="fgroup">
        <span class="gl">シーズン</span>
        <p class="hint">シーズン名を変えて書き出し・アップロードすると、<b>全員の所持カード・G・デッキがリセット</b>され、新規スタートになります（前のシーズンのデータはFirebaseに残ります）。正式公開のときに使います。</p>
        <div class="frow">
          <input class="txt" id="season-in" value="${esc(cfg.SEASON)}" maxlength="24" style="max-width:220px" aria-label="シーズン名">
          ${this.confirm && this.confirm.kind === "season"
            ? `<span class="warn">本当に「${esc(this.confirm.id)}」に変えますか？</span><button type="button" class="btn sm danger" data-act="seasonYes">変える</button><button type="button" class="btn sm" data-act="cancelConfirm">やめる</button>`
            : `<button type="button" class="btn sm" data-act="seasonSet">シーズン名を変える</button>`}
        </div>
        <p class="hint">今のシーズン：<b>${esc(cfg.SEASON)}</b>（半角英数字と - _ のみ）</p>
      </div>`;
    el.innerHTML = `<h2>報酬・CPU・シーズン</h2>${nav}${S[sub]}`;
  },

  /* ---------- シリアルコード ---------- */
  localCodes() { try { return JSON.parse(localStorage.getItem("kyokai-serial-codes")) || {}; } catch { return {}; } },
  saveLocalCode(h, code) { const m = this.localCodes(); m[h] = code; try { localStorage.setItem("kyokai-serial-codes", JSON.stringify(m)); } catch {} },
  readSerialForm() {
    const v = id => { const el = $("#" + id); return el ? el.value : ""; };
    this.sd.label = v("sd-label").slice(0, 30);
    this.sd.gold = Math.max(0, Math.floor(+v("sd-gold") || 0));
    this.sd.until = v("sd-until");
  },
  /* ---------- クエストタブ：デイリーの候補・初心者歓迎・期間限定 ----------
     どれも「内容（type）・CPUの強さ（winLv のとき）・回数・報酬（G・魔石・パック券）」。行の欄を変えるとすぐ反映 */
  qRowHTML(list, i, x, opts = {}) {
    const k = `${list}:${i}`;
    const opt = (o, cur) => Object.entries(o).map(([v, l]) => `<option value="${v}" ${cur === v ? "selected" : ""}>${esc(typeof l === "string" ? l : l.label)}</option>`).join("");
    return `<div class="qe-row">
      ${opts.order ? `<span class="qe-no">${i + 1}</span>` : ""}
      <select class="txt" data-qe="${k}:type" aria-label="内容">${opt(QUEST_TYPES, x.type)}</select>
      ${QUEST_TYPES[x.type] && QUEST_TYPES[x.type].lv ? `<select class="txt" data-qe="${k}:lv" aria-label="CPUの強さ">${opt(QUEST_TYPES[x.type].boss ? { hard: "上級", ex: "超級", kyoku: "極級" } : CPU_LV_NAMES, x.lv)}</select>` : ""}
      <label class="small">回数<input class="txt" type="number" min="1" max="999" data-qe="${k}:n" value="${x.n}"></label>
      <label class="small">G<input class="txt" type="number" min="0" step="100" data-qe="${k}:gold" value="${x.gold || 0}"></label>
      <label class="small">魔石<input class="txt" type="number" min="0" step="50" data-qe="${k}:stones" value="${x.stones || 0}"></label>
      <label class="small">券<input class="txt" type="number" min="0" data-qe="${k}:tickets" value="${x.tickets || 0}"></label>
      ${opts.dates ? `<label class="small">始まり<input class="txt" type="date" data-qe="${k}:from" value="${esc(x.from || "")}"></label><label class="small">終わり<input class="txt" type="date" data-qe="${k}:until" value="${esc(x.until || "")}"></label><label class="small"><input type="checkbox" data-qe="${k}:ky" ${x.ky ? "checked" : ""}> 極級を開くまで出さない</label>` : ""}
      <input class="txt qe-title" data-qe="${k}:title" maxlength="30" placeholder="名前（空なら内容が名前）" value="${esc(x.title || "")}">
      <span class="qe-prev hint">${esc(questText(x))} → ${esc(questReward(x) || "報酬なし")}</span>
      <span class="qe-btns">${opts.order ? `<button type="button" class="btn sm" data-act="qeUp" data-k="${k}" ${i ? "" : "disabled"} aria-label="上へ">↑</button>` : ""}<button type="button" class="btn sm danger" data-act="qeDel" data-k="${k}">消す</button></span>
    </div>`;
  },
  renderQuests() {
    const el = $("#tab-quests"); if (!el) return;
    if (!DATA.daily || !DATA.daily.length) DATA.daily = DAILY_POOL.map(x => ({ ...x }));
    if (!DATA.beginner || !DATA.beginner.length) DATA.beginner = BEGINNER.map(x => ({ ...x }));
    DATA.quests = DATA.quests || [];
    const gifts = (DATA.decks || []).filter(d => d.level === "gift");
    el.innerHTML = `<h2>クエスト</h2>
      <p class="hint">ゲームのホームの掲示板に出ます。どれも上の「公開する」でゲームに届きます。報酬を受け取ったかどうかはプレイヤーごとに残るので、すでに受け取ったクエストの報酬を変えても、もう一度はもらえません。</p>
      <div class="fgroup">
        <span class="gl">デイリー（毎日この中から抽選）</span>
        <div class="cfg"><div class="item"><label for="f-cfg-DAILY_N">${CONFIG_INFO.DAILY_N.label}<small>初期値 ${DEFAULT_CONFIG.DAILY_N}</small></label>${stepper("cfg-DAILY_N", DATA.config.DAILY_N || 3, CONFIG_INFO.DAILY_N.label)}</div></div>
        <p class="hint">人ごと・日ごとに、この候補から ${DATA.config.DAILY_N || 3} 個がランダムに出ます。日付が変わると入れ替わります。候補は ${DATA.daily.length} 個。</p>
        <div class="qe-list">${DATA.daily.map((x, i) => this.qRowHTML("daily", i, x)).join("")}</div>
        <button type="button" class="btn sm" data-act="qeAdd" data-v="daily">＋ 候補を足す</button>
      </div>
      <div class="fgroup">
        <span class="gl">初心者歓迎（上から順に表示）</span>
        <p class="hint">全部の報酬を受け取ると、贈り物のデッキ（${gifts.map(d => `「${esc(d.name)}」`).join("") || "まだありません"}）から1つ選べます。贈り物のデッキは「報酬・CPU・シーズン」→「CPU・デッキ」で強さを「初心者の贈り物」にしたデッキです。</p>
        <div class="qe-list">${DATA.beginner.map((x, i) => this.qRowHTML("beginner", i, x, { order: true })).join("")}</div>
        <button type="button" class="btn sm" data-act="qeAdd" data-v="beginner">＋ クエストを足す</button>
      </div>
      <div class="fgroup">
        <span class="gl">期間限定</span>
        <p class="hint">期間中だけ「期間限定」に出ます。日付を空にすると、始まり＝すぐ／終わり＝ずっと。</p>
        <div class="qe-list">${DATA.quests.length ? DATA.quests.map((x, i) => this.qRowHTML("quests", i, x, { dates: true })).join("") : `<p class="hint">まだありません。</p>`}</div>
        <button type="button" class="btn sm" data-act="qeAdd" data-v="quests">＋ 期間限定クエストを足す</button>
      </div>`;
  },
  /* ---------- スキン ---------- */
  skinsHTML() {
    const L = DATA.skins = DATA.skins || [];
    const K = { sleeve: "スリーブ", frame: "アイコンの枠", icon: "限定アイコン", bg: "対戦の背景", home: "ホームの背景", keeper: "店員", art: "別イラスト（カードの絵）", bgm: "BGM" };
    const opt = (o, cur) => Object.entries(o).map(([k, v]) => `<option value="${k}" ${cur === k ? "selected" : ""}>${esc(v)}</option>`).join("");
    const mako = ["MAKO_U", "MAKO_L"].map(k => `<div class="item"><label for="f-cfg-${k}">${CONFIG_INFO[k].label}<small>初期値 ${DEFAULT_CONFIG[k]}</small></label>${stepper("cfg-" + k, DATA.config[k] ?? DEFAULT_CONFIG[k], CONFIG_INFO[k].label)}</div>`).join("");
    return `<div class="fgroup"><span class="gl">魔光加工の値段</span>
        <p class="hint">カード一覧・デッキ編成のカードの詳細で買う「光」の値段です（カード1種類・光1種類ごと）。UR風はSR以下に、レジェンド風はUR以下に付けられます。</p>
        <div class="cfg">${mako}</div></div>
      <div class="fgroup"><span class="gl">スキン</span>
        <p class="hint">ショップの「スキン」で魔石で売る見た目の品です。「最初から持っている」にした品は、全員が持っていて選び直せます（今の初期の絵など）。絵の場所は ui/xxx.webp のように書きます（絵は Claude に渡せば置きます）。絵がない品は「準備中」として並びます。限定アイコンは「カードのID」にボスなどのカードのIDを書くと、その絵がアイコンになります。店員は「店員のID」に dorgan・weiss・ruu などを書きます。カードの光とスタンプの値段は、それぞれの設定・スタンプの欄で決めます。</p></div>
      ${Object.entries(K).map(([kind, label]) => `<div class="fgroup"><span class="gl">${label}</span>
        ${L.map((x, i) => x.kind !== kind ? "" : `<div class="inf-ed"><div class="frow">
          <label class="fl">名前<input class="txt" data-skn="${i}:name" maxlength="30" value="${esc(x.name || "")}"></label>
          <label class="fl">魔石<input class="txt" type="number" min="0" data-skn="${i}:price" value="${+x.price || 0}" style="max-width:110px"></label>
          ${kind === "icon" ? `<label class="fl">カードのID<input class="txt" data-skn="${i}:card" value="${esc(x.card || "")}" style="max-width:160px"></label>`
            : kind === "keeper" ? `<label class="fl">店員のID<input class="txt" data-skn="${i}:ref" value="${esc(x.ref || "")}" style="max-width:140px"></label>`
            : kind === "art" ? `<label class="fl">カードのID<input class="txt" data-skn="${i}:card" value="${esc(x.card || "")}" style="max-width:160px"></label><label class="fl">絵の場所<input class="txt" data-skn="${i}:art" value="${esc(x.art || "")}" placeholder="ui/alt/xxx.webp"></label>`
            : `<label class="fl">絵の場所<input class="txt" data-skn="${i}:art" value="${esc(x.art || "")}" placeholder="ui/xxx.webp"></label>`}
          <label class="ownchk"><input type="checkbox" data-skn="${i}:default" ${x.default ? "checked" : ""}> 最初から持っている</label>
          <label class="ownchk"><input type="checkbox" data-skn="${i}:admin" ${x.admin ? "checked" : ""}> ${kind === "art" ? "パラレル（売り場に並べず、パックから低い確率で出す）" : "運営のみ（試し置き）"}</label>
          <button type="button" class="btn sm danger" data-act="sknDel" data-i="${i}">消す</button></div>
          <label class="fl">説明<input class="txt" data-skn="${i}:desc" maxlength="80" value="${esc(x.desc || "")}"></label></div>`).join("")}
        <button type="button" class="btn sm" data-act="sknAdd" data-v="${kind}">＋ ${label}を足す</button></div>`).join("")}`;
  },
  /* ---------- 選定戦 ---------- */
  senHTML() {
    const S0 = DATA.sen = DATA.sen && Array.isArray(DATA.sen.rewards) && DATA.sen.rewards.length === 8 ? DATA.sen : (typeof normalizeData === "function" ? normalizeData({ sen: DATA.sen }).sen : { rewards: [], ban: [] });
    S0.ban = S0.ban || [];
    const cfgs = ["SEN_ON", "SEN_BETA", "SEN_FEE"].map(k => `<div class="item"><label for="f-cfg-${k}">${CONFIG_INFO[k].label}<small>初期値 ${DEFAULT_CONFIG[k]}</small></label>${stepper("cfg-" + k, DATA.config[k] ?? DEFAULT_CONFIG[k], CONFIG_INFO[k].label)}</div>`).join("");
    const F = [["gold", "G"], ["stones", "魔石"], ["tickets", "パック券"], ["srTickets", "SR以上確定券"]];
    const all = (DATA.cards || []).filter(c => c.limit > 0 && !c.token && !c.boss && !c.shop);
    // 出禁の一覧：パック・レア度・種類で絞って、絵をタップで外す／戻す
    const F0 = this.senF || (this.senF = { set: "all", rar: "all", type: "all", only: false });
    const setKey = c => c.set || "1";
    const packs = (DATA.packs || []).map(p => ({ key: p.set || "1", name: p.name || p.id }));
    const keys = [...new Set(all.map(setKey))];
    keys.forEach(k => { if (!packs.some(p => p.key === k)) packs.push({ key: k, name: k === "1" ? "第1弾" : k }); });
    S0.checked = S0.checked || [];
    const unchecked = packs.filter(p => keys.includes(p.key) && !S0.checked.includes(p.key));
    const ban = new Set(S0.ban), q = (this.senQ || "").trim(), RARITY_ORDER = Object.keys(RARITY_SHORT);
    const shown = all.filter(c => (F0.set === "all" || setKey(c) === F0.set) && (F0.rar === "all" || c.rarity === F0.rar) && (F0.type === "all" || c.type === F0.type)
      && (!F0.only || ban.has(c.id)) && (textHas(c.name, q) || textHas(c.id, q)))
      .sort((x, y) => x.cost - y.cost || RARITY_ORDER.indexOf(y.rarity) - RARITY_ORDER.indexOf(x.rarity));
    const chip = (k, v, label) => `<button type="button" class="chip ${F0[k] === v ? "on" : ""}" data-act="senF" data-k="${k}" data-v="${v}">${label}</button>`;
    const banHTML = `<div class="fgroup"><span class="gl">選定戦に出さないカード（${S0.ban.length}枚）</span>
        <p class="hint">絵をタップすると、出す／出さないが切り替わります（暗くて ✕ がついているのが出さないカード）。プレイヤーにも CPU にも出ません。ボス限定のカードは、もともと出ません。</p>
        ${unchecked.length ? `<div class="sen-warn">${unchecked.map(p => `<div><b>まだ出禁を確認していないパック：${esc(p.name)}</b><span><button type="button" class="btn sm" data-act="senF" data-k="set" data-v="${esc(p.key)}">このパックを見る</button><button type="button" class="btn sm primary" data-act="senChecked" data-v="${esc(p.key)}">確認した</button></span></div>`).join("")}<small>新しいパックを足したら、ここに出ます。強すぎるカードや、組み合わせがないと働かないカードがないか見てから「確認した」を押してください。</small></div>` : ""}
        <div class="sen-filt">
          <div class="chips">${chip("set", "all", "すべてのパック")}${packs.filter(p => keys.includes(p.key)).map(p => chip("set", p.key, esc(p.name))).join("")}</div>
          <div class="chips">${chip("rar", "all", "すべて")}${RARITY_ORDER.map(r => chip("rar", r, RARITY_SHORT[r])).join("")}<span class="sen-sp"></span>${chip("type", "all", "キャラも魔法も")}${chip("type", "char", "キャラ")}${chip("type", "spell", "魔法")}</div>
          <div class="chips"><label class="ownchk"><input type="checkbox" data-act="senOnly" ${F0.only ? "checked" : ""}> 出さないカードだけ見る</label>
            <input class="txt" id="sen-q" placeholder="名前で探す" value="${esc(this.senQ || "")}" autocomplete="off" style="max-width:180px"></div>
          <div class="chips"><span class="hint">表示中の <b id="sen-cnt">${shown.length}</b>枚：</span><button type="button" class="btn sm" data-act="senBulk" data-v="ban">全部 出さない</button><button type="button" class="btn sm" data-act="senBulk" data-v="ok">全部 出す</button></div>
        </div>
        <div class="sen-bgrid">${shown.map(c => `<button type="button" class="sen-bt ${ban.has(c.id) ? "ban" : ""} r-${c.rarity}" data-act="senToggle" data-v="${esc(c.id)}" title="${esc(c.name)}" aria-pressed="${ban.has(c.id)}">
          ${c.art ? `<img src="${esc(c.art)}" alt="" loading="lazy">` : `<span class="sen-bg0"></span>`}<i>${c.cost}</i><em>${RARITY_SHORT[c.rarity] || ""}</em><b>${esc(c.name)}</b></button>`).join("") || `<p class="hint">条件に合うカードはありません。</p>`}</div>
      </div>`;
    return `<div class="fgroup"><span class="gl">選定戦</span>
        <p class="hint">「一人で対戦」の選定戦です。入場料（G）を払い、3枚ずつの2つのセットから1つを選ぶのを10回くり返してデッキを作り、7勝か2敗まで CPU と戦います。</p>
        <div class="cfg">${cfgs}</div></div>
      <div class="fgroup"><span class="gl">勝った数ごとの報酬</span>
        <p class="hint">途中でやめたときも、その時点の勝った数の報酬を受け取ります。</p>
        ${S0.rewards.map((x, i) => `<div class="frow inf-ed"><b style="min-width:3em">${i}勝</b>${F.map(([k, l]) => `<label class="fl">${l}<input class="txt" type="number" min="0" data-senr="${i}:${k}" value="${+x[k] || 0}" style="max-width:100px"></label>`).join("")}</div>`).join("")}
      </div>
      ${banHTML}`;
  },
  /* ---------- スタンプ ---------- */
  stampsHTML() {
    const L = DATA.stamps = DATA.stamps || [];
    return `<div class="fgroup"><span class="gl">スタンプ</span>
        <p class="hint">対戦中に送れるスタンプです。文字は12文字まで。絵を使うときは「絵の場所」に ui/stamp/xxx.webp のように書きます（絵は Claude に渡せば置きます）。「最初から持っている」にしないものは、あとでショップで売る予定です。</p></div>
      <div class="fgroup">${L.map((x, i) => `<div class="frow inf-ed">
          <label class="fl">文字<input class="txt" data-stp="${i}:text" maxlength="12" value="${esc(x.text || "")}" style="max-width:180px"></label>
          <label class="fl">絵の場所（なければ文字だけ）<input class="txt" data-stp="${i}:art" value="${esc(x.art || "")}" placeholder="ui/stamp/xxx.webp"></label>
          <label class="fl">値段（魔石）<input class="txt" type="number" min="0" data-stp="${i}:price" value="${+x.price || 0}" style="max-width:110px"></label>
          <label class="ownchk"><input type="checkbox" data-stp="${i}:free" ${x.free ? "checked" : ""}> 最初から持っている</label>
          <button type="button" class="btn sm danger" data-act="stpDel" data-i="${i}">消す</button>
        </div>`).join("")}
        <button type="button" class="btn sm" data-act="stpAdd">＋ スタンプを足す</button></div>`;
  },
  /* ---------- 称号 ---------- */
  titlesHTML() {
    const L = DATA.titles = DATA.titles || [];
    const opt = (o, cur) => Object.entries(o).map(([k, v]) => `<option value="${k}" ${cur === k ? "selected" : ""}>${esc(typeof v === "string" ? v : v.label)}</option>`).join("");
    return `<div class="fgroup">
        <span class="gl">称号</span>
        <p class="hint">プレイヤーが手に入れる称号です。名前は12文字まで。条件を満たすと自動で手に入り、画面の上にお知らせが出ます。「配布だけ」はメールやシリアルで配る称号です。「条件を隠す」にすると、手に入れるまでプロフィールに条件が「？？？」と出ます。通算の回数は、記録を始めた日（2026年11月16日）からの分を数えます。</p>
        <p class="callout"><b>見直すタイミング</b>新しいボスを出したとき（そのボスを倒す称号）、新しいパックを出したとき（そのパックの図鑑の称号）、新しい売り場や遊び方を足したとき（それに合う称号）は、ここにも足してください。</p>
      </div>
      ${L.map((x, i) => { x.cond = x.cond || { type: "gift" }; const T = TITLE_CONDS[x.cond.type] || TITLE_CONDS.gift;
        return `<div class="fgroup inf-ed">
          <div class="frow">
            <label class="fl">名前<input class="txt" data-ttl="${i}:name" maxlength="12" value="${esc(x.name || "")}" style="max-width:200px"></label>
            <label class="fl">手に入れ方<select class="txt" data-ttl="${i}:type">${opt(TITLE_CONDS, x.cond.type)}</select></label>
            ${T.n ? `<label class="fl">回数<input class="txt" type="number" min="1" data-ttl="${i}:n" value="${+x.cond.n || 1}" style="max-width:110px"></label>` : ""}
            ${T.lv ? `<label class="fl">強さ<select class="txt" data-ttl="${i}:lv">${opt(x.cond.type === "bossWin" ? { hard: "上級", ex: "超級", kyoku: "極級" } : CPU_LV_NAMES, x.cond.lv)}</select></label>` : ""}
            ${T.set ? `<label class="fl">パック<select class="txt" data-ttl="${i}:set">${opt(Object.fromEntries((DATA.packs || []).map(p => [p.id, p.name])), x.cond.set)}</select></label>` : ""}
            <label class="ownchk"><input type="checkbox" data-ttl="${i}:hidden" ${x.hidden ? "checked" : ""}> 条件を隠す</label>
            <label class="ownchk"><input type="checkbox" data-ttl="${i}:ky" ${x.ky ? "checked" : ""}> 極級を開くまで出さない</label>
          </div>
          <label class="fl">説明（プロフィールに出る一言。60文字まで）<input class="txt" data-ttl="${i}:desc" maxlength="60" value="${esc(x.desc || "")}"></label>
          <p class="hint">条件：${esc(T.text(x.cond.n || 1, x.cond))}</p>
          <p>${this.confirm && this.confirm.kind === "title" && this.confirm.id === x.id ? `<b>消しますか？</b> <button type="button" class="btn sm danger" data-act="ttlDelYes" data-id="${esc(x.id)}">消す</button> <button type="button" class="btn sm" data-act="cancelConfirm">やめる</button>` : `<button type="button" class="btn sm danger" data-act="ttlDel" data-id="${esc(x.id)}">この称号を消す</button>`}</p>
        </div>`; }).join("")}
      <div class="fgroup"><button type="button" class="btn sm" data-act="ttlAdd">＋ 称号を足す</button></div>`;
  },
  /* ---------- 情報屋の情報 ---------- */
  infoHTML() {
    const L = DATA.info = DATA.info || [];
    const opt = (o, cur) => Object.entries(o).map(([k, v]) => `<option value="${k}" ${cur === k ? "selected" : ""}>${esc(v)}</option>`).join("");
    return `<div class="fgroup">
        <span class="gl">情報屋</span>
        <p class="hint">ショップの情報屋で売る情報です。「今の状態」以外は、買ってから設定の時間（今は${DATA.config.INFO_HOURS || 24}時間）読めます。本文に <b>{BOSS_RATE}</b> のように設定の名前を書くと、その数字が入ります。「超級のみ」にした情報は、超級のボスを公開している間だけ並びます。弱体の御札・挑戦状の値段は「G・ログインボーナス」の欄で変えます。</p>
        <p class="callout"><b>見直すタイミング</b>CPUのデッキを変えたとき（CPUのデッキ帳）、ボスやボスの限定レジェンドを足したり調整したとき（ボスの秘密・限定レジェンド）、新しいパックやパック開放戦を出したとき（噂の強カード・開放戦の攻略）、カードの数値を変えたとき（その名前が出てくる情報）は、ここの文も直してください。</p>
      </div>
      ${Object.entries(INFO_CATS).map(([cat, label]) => `<div class="fgroup"><span class="gl">${esc(label)}</span>
        ${L.map((x, i) => x.cat !== cat ? "" : `<div class="inf-ed">
          <div class="frow">
            <label class="fl">名前<input class="txt" data-inf="${i}:title" maxlength="40" value="${esc(x.title || "")}"></label>
            <label class="fl">値段（G）<input class="txt" type="number" min="0" data-inf="${i}:price" value="${+x.price || 0}" style="max-width:110px"></label>
            <label class="fl">種類<select class="txt" data-inf="${i}:cat">${opt(INFO_CATS, x.cat)}</select></label>
            <label class="ownchk"><input type="checkbox" data-inf="${i}:ex" ${x.ex ? "checked" : ""}> 超級のみ</label>
            <label class="ownchk"><input type="checkbox" data-inf="${i}:ky" ${x.ky ? "checked" : ""}> 極級のみ</label>
          </div>
          <label class="fl">説明（一覧に出る一言）<input class="txt" data-inf="${i}:sub" maxlength="60" value="${esc(x.sub || "")}"></label>
          ${x.cat === "peek" ? `<label class="fl">見せる内容<select class="txt" data-inf="${i}:peek">${opt(INFO_PEEKS, x.peek)}</select></label>`
            : `<label class="fl">本文<textarea class="txt" data-inf="${i}:body" rows="${Math.min(14, Math.max(4, String(x.body || "").split("\n").length + 1))}">${esc(x.body || "")}</textarea></label>`}
          <p>${this.confirm && this.confirm.kind === "info" && this.confirm.id === x.id ? `<b>消しますか？</b> <button type="button" class="btn sm danger" data-act="infDelYes" data-id="${esc(x.id)}">消す</button> <button type="button" class="btn sm" data-act="cancelConfirm">やめる</button>` : `<button type="button" class="btn sm danger" data-act="infDel" data-id="${esc(x.id)}">この情報を消す</button>`}</p>
        </div>`).join("")}
        <button type="button" class="btn sm" data-act="infAdd" data-v="${cat}">＋ ${esc(label)}を足す</button></div>`).join("")}`;
  },
  /* ---------- ショップの店員とセリフ ---------- */
  keeperHTML() {
    const L = DATA.keepers = DATA.keepers || [];
    if (!L.length) return `<div class="fgroup"><p class="hint">店員がいません。</p><button type="button" class="btn sm primary" data-act="kpAdd">＋ 店員を足す</button></div>`;
    const i = Math.min(this.kpI || 0, L.length - 1), k = L[i];
    k.lines = k.lines || {};
    return `<div class="fgroup">
        <span class="gl">ショップの店員</span>
        <p class="hint">ショップに立つ店員と、場面ごとのセリフです。<b>1行に1つのセリフ</b>を書き、その場面になると行の中から1つがランダムに出ます。いちばん上の店員が最初からいる店員で、ほかの店員はスキンとして魔石で買えるようにする予定です。</p>
        <div class="seg">${L.map((x, j) => `<button type="button" data-act="kpSel" data-v="${j}" aria-pressed="${j === i}">${esc(x.name || "店員")}</button>`).join("")}<button type="button" data-act="kpAdd">＋ 足す</button></div>
      </div>
      <div class="fgroup">
        <div class="frow">
          <label class="fl">名前<input class="txt" data-kp="name" maxlength="20" value="${esc(k.name || "")}"></label>
          <label class="fl">肩書き<input class="txt" data-kp="title" maxlength="30" value="${esc(k.title || "")}"></label>
          <span class="hint">値段は「スキン」の「店員」の欄で決めます（いま魔石${(((DATA.skins || []).find(s => s.kind === "keeper" && s.ref === k.id) || {}).price || 0).toLocaleString()}）。</span>
        </div>
        <p class="hint">内部の名前：${esc(k.id)}（絵の名前に使います。変えられません）</p>
        ${Object.entries(KEEPER_SCENES).map(([s, info]) => { const v = (k.lines[s] || []).join("\n");
          return `<label class="fl" for="kp-${s}">${esc(info.label)}（${(k.lines[s] || []).length}個）${info.hint ? `<small class="hint"> ${esc(info.hint)}</small>` : ""}</label>
            <textarea class="txt" id="kp-${s}" data-kpl="${s}" rows="${Math.max(2, (k.lines[s] || []).length + 1)}">${esc(v)}</textarea>`; }).join("")}
        ${i > 0 ? `<p>${this.confirm && this.confirm.kind === "keeper" ? `<b>「${esc(k.name)}」を消しますか？</b> <button type="button" class="btn sm danger" data-act="kpDelYes">消す</button> <button type="button" class="btn sm" data-act="cancelConfirm">やめる</button>` : `<button type="button" class="btn sm danger" data-act="kpDel">この店員を消す</button>`}</p>` : ""}
      </div>`;
  },
  qeSet(key, value) {
    const [list, i, f] = key.split(":"), x = DATA[list] && DATA[list][+i]; if (!x) return;
    if (["n", "gold", "stones", "tickets"].includes(f)) x[f] = Math.max(f === "n" ? 1 : 0, Math.floor(+value || 0));
    else if (f === "type") { x.type = value; if (QUEST_TYPES[value] && QUEST_TYPES[value].lv) x.lv = QUEST_TYPES[value].boss ? (x.lv === "ex" || x.lv === "kyoku" ? x.lv : "hard") : x.lv || "normal"; else delete x.lv; }
    else if (f === "ky") { if (document.querySelector(`[data-qe="${key}"]`).checked) x.ky = true; else delete x.ky; }
    else if (f === "title") { if (value.trim()) x.title = value.trim().slice(0, 30); else delete x.title; }
    else x[f] = value;
    this.touch();
    if (f === "type") this.renderQuests();
    else { const row = document.querySelector(`[data-qe="${key}"]`); const pv = row && row.closest(".qe-row").querySelector(".qe-prev"); if (pv) pv.textContent = `${questText(x)} → ${questReward(x) || "報酬なし"}`; }
  },
  /* ---------- 期間限定クエスト（前の形。今は使っていない） ---------- */
  qd: { title: "", type: "winLv", lv: "hard", n: 3, from: "", until: "", gold: 1000, stones: 0, tickets: 0 },
  questHTML() {
    const q = this.qd, list = DATA.quests || [];
    const opt = (o, cur) => Object.entries(o).map(([k, v]) => `<option value="${k}" ${cur === k ? "selected" : ""}>${esc(typeof v === "string" ? v : v.label)}</option>`).join("");
    return `<span class="gl">④ 期間限定クエスト</span>
      <p class="hint">ホームの掲示板の「期間限定」に、期間中だけ出ます。デイリー（毎日3つ）と初心者歓迎は自動で出るので、作らなくてかまいません。</p>
      ${list.length ? `<ul class="qadm">${list.map(x => `<li><b>${esc(x.title || questText(x))}</b> <span class="hint">${esc(questText(x))}・${esc(questReward(x) || "報酬なし")}・${esc(x.from || "今日")}〜${esc(x.until || "ずっと")}</span>
        <button type="button" class="btn sm danger" data-act="qDel" data-id="${esc(x.id)}">消す</button></li>`).join("")}</ul>` : `<p class="hint">まだありません。</p>`}
      <div class="frow"><input class="txt" id="qd-title" placeholder="名前（空なら内容がそのまま名前）" maxlength="30" value="${esc(q.title)}" style="flex:1;min-width:180px"></div>
      <div class="frow"><select class="txt" id="qd-type" style="width:auto">${opt(QUEST_TYPES, q.type)}</select>
        <select class="txt" id="qd-lv" style="width:auto" aria-label="CPUの強さ（CPUに勝つのときだけ）">${opt(CPU_LV_NAMES, q.lv)}</select>
        <label class="small">回数 <input class="txt" type="number" id="qd-n" min="1" max="999" value="${q.n}" style="width:80px"></label></div>
      <div class="frow"><label class="small">始まり <input class="txt" type="date" id="qd-from" value="${esc(q.from)}"></label><label class="small">終わり <input class="txt" type="date" id="qd-until" value="${esc(q.until)}"></label></div>
      <div class="frow"><label class="small">G <input class="txt" type="number" id="qd-gold" min="0" step="100" value="${q.gold}" style="width:100px"></label>
        <label class="small">魔石 <input class="txt" type="number" id="qd-stones" min="0" step="50" value="${q.stones}" style="width:90px"></label>
        <label class="small">パック券 <input class="txt" type="number" id="qd-tickets" min="0" value="${q.tickets}" style="width:70px"></label></div>
      <button type="button" class="btn primary sm" data-act="qAdd">このクエストを足す</button>
      <p class="hint">足したあと、上の「公開する」で届きます。</p>`;
  },
  serialHTML() {
    if (!DATA.serials) DATA.serials = [];
    const cards = Object.fromEntries(DATA.cards.map(c => [c.id, c]));
    const codes = this.localCodes();
    const rew = s => [s.gold ? `${s.gold}G` : "", ...Object.entries(s.cards).map(([id, n]) => `${cards[id] ? cards[id].name : "（不明）"}×${n}`)].filter(Boolean).join("、") || "（なし）";
    const today = localDate();
    const sd = this.sd;
    return `
      <span class="gl">③ シリアルコード（G・カードの配布）</span>
      <p class="hint">作ったコードを友達に教えると、ゲームの「オプション → シリアルコード」で入力して受け取れます。<b>1つのアカウントにつき1回まで</b>。公開しないとゲームでは使えません。公開されるデータにはコードそのものは入りません（暗号化した形だけ）。<b>コードはこのブラウザにだけ控えられる</b>ので、作ったらすぐコピーしてください。</p>
      <div class="cpudeck">
        <div class="frow">
          <label class="small" for="sd-label" style="min-width:70px">名前</label>
          <input class="txt" id="sd-label" maxlength="30" value="${esc(sd.label)}" placeholder="例：ベータ参加のお礼" style="flex:1;min-width:160px">
        </div>
        <div class="frow">
          <label class="small" for="sd-gold" style="min-width:70px">配るG</label>
          <input class="txt" id="sd-gold" type="number" min="0" step="10" value="${sd.gold}" style="max-width:120px">
          <label class="small" for="sd-until">有効期限</label>
          <input class="txt" id="sd-until" type="date" value="${esc(sd.until)}" min="${today}" style="max-width:170px">
          <span class="hint">空欄なら期限なし</span>
        </div>
        <div class="frow">
          <label class="small" for="sd-card" style="min-width:70px">配るカード</label>
          <select class="txt" id="sd-card" style="flex:1;min-width:160px">${DATA.cards.filter(c => c.limit > 0).map(c => `<option value="${esc(c.id)}">${esc(c.name)}（${RARITY[c.rarity] || ""}）</option>`).join("")}</select>
          <input class="txt" id="sd-n" type="number" min="1" max="9" value="1" style="max-width:70px" aria-label="枚数">
          <button type="button" class="btn sm" data-act="sdAddCard">追加</button>
        </div>
        ${Object.keys(sd.cards).length ? `<div class="frow">${Object.entries(sd.cards).map(([id, n]) => `<span class="tagS">${esc(cards[id] ? cards[id].name : id)}×${n} <button type="button" class="btn sm" data-act="sdDelCard" data-id="${esc(id)}" aria-label="外す">×</button></span>`).join("")}</div>` : ""}
        <div class="frow">
          <button type="button" class="btn sm primary" data-act="sdCreate">コードを作る</button>
          <span class="warn">${esc(this.serialMsg)}</span>
        </div>
        ${this.lastCode ? `<div class="frow"><span>作ったコード：</span><b style="font-size:20px;letter-spacing:.08em">${esc(serialFmt(this.lastCode))}</b><button type="button" class="btn sm" data-act="sdCopy" data-code="${esc(this.lastCode)}">コピー</button></div>` : ""}
      </div>
      ${DATA.serials.length ? `<div class="cpudecks">${DATA.serials.map(s => {
        const expired = s.until && s.until < today;
        return `<div class="cpudeck">
          <div class="frow"><b style="flex:1">${esc(s.label)}</b>${expired ? `<span class="bad small">期限切れ</span>` : s.until ? `<span class="small">${esc(s.until)}まで</span>` : `<span class="small">期限なし</span>`}</div>
          <span class="small">中身：${esc(rew(s))}</span>
          <div class="frow">
            ${codes[s.h] ? `<code>${esc(serialFmt(codes[s.h]))}</code><button type="button" class="btn sm" data-act="sdCopy" data-code="${esc(codes[s.h])}">コピー</button>` : `<span class="hint">コードはこのブラウザに控えがありません</span>`}
            ${this.confirm && this.confirm.kind === "serial" && this.confirm.id === s.h
              ? `<button type="button" class="btn sm danger" data-act="sdDelYes" data-id="${s.h}">削除する</button><button type="button" class="btn sm" data-act="cancelConfirm">やめる</button>`
              : `<button type="button" class="btn sm danger" data-act="sdDel" data-id="${s.h}">削除</button>`}
          </div>
        </div>`;
      }).join("")}</div>` : `<p class="hint">まだシリアルコードはありません。</p>`}`;
  },
  renderSerials() { const el = $("#serial-box"); if (el) el.innerHTML = this.serialHTML(); },

  /* ---------- お知らせ・メール（ゲームのホーム右上に届く） ---------- */
  ib: { kind: "news", title: "", body: "", gold: 0, stones: 0, tickets: 0, until: "", cards: {}, picks: {}, to: "before" },
  pk: { name: "", rarity: "legend", sets: ["1"] },
  readIb() {
    const v = id => { const el = $("#" + id); return el ? el.value : ""; };
    const b = this.ib; b.title = v("ib-title").slice(0, 40); b.body = v("ib-body").slice(0, 4000);
    if (b.kind === "mail") { b.gold = Math.max(0, Math.floor(+v("ib-gold") || 0)); b.stones = Math.max(0, Math.floor(+v("ib-stones") || 0)); b.tickets = Math.max(0, Math.floor(+v("ib-tickets") || 0)); b.senTickets = Math.max(0, Math.min(99, Math.floor(+v("ib-sent") || 0))); b.until = v("ib-until"); b.to = v("ib-to") || "before"; }
  },
  inboxHTML() {
    if (!DATA.news) DATA.news = []; if (!DATA.mail) DATA.mail = [];
    const b = this.ib, cards = Object.fromEntries(DATA.cards.map(c => [c.id, c]));
    if (!DATA.picks) DATA.picks = [];
    const pickName = id => (DATA.picks.find(p => p.id === id) || {}).name || id;
    const gift = m => [m.gold ? `${m.gold}G` : "", m.stones ? `魔石${m.stones}` : "", m.tickets ? `パック券${m.tickets}` : "", m.senTickets ? `選定戦チケット${m.senTickets}` : "", ...Object.entries(m.cards || {}).map(([id, n]) => `${cards[id] ? cards[id].name : id}×${n}`), ...Object.entries(m.picks || {}).map(([id, n]) => `${pickName(id)}×${n}`)].filter(Boolean).join("、");
    const item = (m, kind) => `<div class="cpudeck"><div class="frow"><span class="small">${esc(m.date)}</span><b style="flex:1">${esc(m.title)}</b>
        ${this.confirm && this.confirm.kind === kind && this.confirm.id === m.id ? `<button type="button" class="btn sm danger" data-act="ibDelYes" data-k="${kind}" data-id="${esc(m.id)}">削除する</button><button type="button" class="btn sm" data-act="cancelConfirm">やめる</button>`
          : `<button type="button" class="btn sm danger" data-act="ibDel" data-k="${kind}" data-id="${esc(m.id)}">削除</button>`}</div>
        ${kind === "mail" ? `<span class="small">宛先：${esc(MAIL_TO[m.to || "all"])} ・ ${gift(m) ? `付けたもの：${esc(gift(m))}` : "付けたものなし"}${m.until && m.to !== "new" ? ` ・ ${esc(m.until)}まで` : ""}</span>` : ""}
        <span class="hint" style="white-space:pre-wrap">${esc(m.body.slice(0, 120))}${m.body.length > 120 ? "…" : ""}</span></div>`;
    return `<span class="gl">② お知らせ・メールを書く</span>
      <p class="hint">ゲームのホーム右上に届きます。<b>お知らせ</b>はアップデート内容など読むだけのもの。<b>メール</b>は宛先を選べ、G・魔石・パック券・カード・選択券を付けると1アカウント1回だけ受け取れます。公開するとゲームに届きます。</p>
      <div class="cpudeck">
        <div class="seg"><button type="button" data-act="ibKind" data-v="news" aria-pressed="${b.kind === "news"}">お知らせ</button><button type="button" data-act="ibKind" data-v="mail" aria-pressed="${b.kind === "mail"}">メール</button></div>
        <div class="frow"><label class="small" for="ib-title" style="min-width:70px">題名</label><input class="txt" id="ib-title" maxlength="40" value="${esc(b.title)}" placeholder="${b.kind === "news" ? "例：ver.1.2 アップデート" : "例：ベータ参加のお礼"}" style="flex:1;min-width:160px"></div>
        <div class="frow"><label class="small" for="ib-body" style="min-width:70px">本文</label><textarea class="txt" id="ib-body" rows="5" maxlength="4000" style="flex:1;min-width:200px" placeholder="改行もそのまま表示されます">${esc(b.body)}</textarea></div>
        ${b.kind === "mail" ? `<div class="frow"><label class="small" for="ib-to" style="min-width:70px">宛先</label>
            <select class="txt" id="ib-to" style="flex:1;min-width:200px">${Object.entries(MAIL_TO).map(([k, t]) => `<option value="${k}" ${b.to === k ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>
          <p class="hint">お詫び・告知は「送った日までに始めた人だけ」。歓迎のプレゼントは「送った日から後に始めた人」（期限は付かず、ずっと届く）。</p>
          <div class="frow">
            <label class="small" for="ib-gold">G</label><input class="txt" id="ib-gold" type="number" min="0" step="10" value="${b.gold}" style="max-width:100px">
            <label class="small" for="ib-stones">魔石</label><input class="txt" id="ib-stones" type="number" min="0" step="10" value="${b.stones}" style="max-width:100px">
            <label class="small" for="ib-tickets">パック券</label><input class="txt" id="ib-tickets" type="number" min="0" value="${b.tickets}" style="max-width:80px">
            <label class="small" for="ib-sent">選定戦チケット</label><input class="txt" id="ib-sent" type="number" min="0" max="99" value="${b.senTickets || 0}" style="max-width:80px">
            <label class="small" for="ib-until">受け取り期限</label><input class="txt" id="ib-until" type="date" value="${esc(b.until)}" style="max-width:170px"><span class="hint">空欄なら期限なし</span></div>
          <div class="frow"><label class="small" for="ib-card" style="min-width:70px">カード</label>
            <select class="txt" id="ib-card" style="flex:1;min-width:160px">${DATA.cards.filter(c => c.limit > 0).map(c => `<option value="${esc(c.id)}">${esc(c.name)}（${RARITY[c.rarity] || ""}）</option>`).join("")}</select>
            <input class="txt" id="ib-n" type="number" min="1" max="9" value="1" style="max-width:70px" aria-label="枚数"><button type="button" class="btn sm" data-act="ibAddCard">追加</button></div>
          ${DATA.picks.length ? `<div class="frow"><label class="small" for="ib-pick" style="min-width:70px">選択券</label>
            <select class="txt" id="ib-pick" style="flex:1;min-width:160px">${DATA.picks.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select><button type="button" class="btn sm" data-act="ibAddPick">追加</button></div>` : ""}
          ${Object.keys(b.picks).length ? `<div class="frow">${Object.entries(b.picks).map(([id, n]) => `<span class="tagS">${esc(pickName(id))}×${n} <button type="button" class="btn sm" data-act="ibDelPick" data-id="${esc(id)}" aria-label="外す">×</button></span>`).join("")}</div>` : ""}
          ${Object.keys(b.cards).length ? `<div class="frow">${Object.entries(b.cards).map(([id, n]) => `<span class="tagS">${esc(cards[id] ? cards[id].name : id)}×${n} <button type="button" class="btn sm" data-act="ibDelCard" data-id="${esc(id)}" aria-label="外す">×</button></span>`).join("")}</div>` : ""}` : ""}
        <div class="frow"><button type="button" class="btn sm primary" data-act="ibCreate">${b.kind === "news" ? "お知らせを追加" : "メールを追加"}</button><span class="warn">${esc(this.ibMsg || "")}</span></div>
      </div>
      ${this.pickHTML()}
      <b class="small">お知らせ（${DATA.news.length}件）</b>
      ${DATA.news.length ? `<div class="cpudecks">${DATA.news.slice().reverse().map(m => item(m, "news")).join("")}</div>` : `<p class="hint">まだありません。</p>`}
      <b class="small">メール（${DATA.mail.length}件）</b>
      ${DATA.mail.length ? `<div class="cpudecks">${DATA.mail.slice().reverse().map(m => item(m, "mail")).join("")}</div>` : `<p class="hint">まだありません。</p>`}`;
  },
  renderInbox() { const el = $("#inbox-box"); if (el) el.innerHTML = this.inboxHTML(); },
  /* 選択券：好きなカード1枚と交換できる券。特別なものなので、作るたびに名前を付ける（例：リリース記念レジェンド選択券） */
  pickHTML() {
    const k = this.pk, n = c => pickPool({ rarity: [k.rarity], sets: k.sets }, DATA.cards).length;
    return `<b class="small">選択券（${DATA.picks.length}種類）</b>
      <p class="hint">メールに付けると、受け取った人が決められたレア度・弾から好きなカード1枚と交換できます。作るたびに名前を変えてください（例：リリース記念レジェンド選択券）。一度メールで配ったものは消さないでください。</p>
      ${DATA.picks.length ? `<div class="cpudecks">${DATA.picks.map(p => `<div class="cpudeck"><div class="frow"><b style="flex:1">${esc(p.name)}</b><span class="small">${p.rarity.map(r => RARITY[r]).join("・")} ／ ${p.sets.length ? p.sets.map(setName).join("・") : "全部の弾"} ／ ${pickPool(p, DATA.cards).length}種類から選ぶ</span></div></div>`).join("")}</div>` : ""}
      <div class="cpudeck"><div class="frow"><label class="small" for="pk-name" style="min-width:70px">名前</label><input class="txt" id="pk-name" maxlength="30" value="${esc(k.name)}" placeholder="例：リリース記念レジェンド選択券" style="flex:1;min-width:200px"></div>
        <div class="frow"><label class="small" for="pk-rar" style="min-width:70px">レア度</label><select class="txt" id="pk-rar" style="max-width:160px">${Object.keys(RARITY).map(r => `<option value="${r}" ${k.rarity === r ? "selected" : ""}>${RARITY[r]}</option>`).join("")}</select>
          <span class="small">弾</span>${SET_KEYS.map(s => `<label class="small"><input type="checkbox" class="pk-set" value="${s}" ${k.sets.includes(s) ? "checked" : ""}> ${esc(setName(s))}</label>`).join("")}</div>
        <div class="frow"><button type="button" class="btn sm primary" data-act="pkCreate">選択券を作る</button><span class="hint">今の設定で選べるのは ${n()} 種類</span><span class="warn">${esc(this.pkMsg || "")}</span></div></div>`;
  },

  /* ---------- 値の変更 ---------- */
  step(name, d) {
    if (name === "pk-price") { const p = this.pack(); p.price = Math.max(0, p.price + d * 10); this.touch(this.renderPacks); return true; }
    if (name === "pk-size") { const p = this.pack(); p.size = Math.max(1, Math.min(10, p.size + d)); this.touch(this.renderPacks); return true; }
    return false;
  },
  setNum(name, value) {
    const p = this.pack();
    if (name === "pk-price") { p.price = Math.max(0, Math.round(+value || 0)); this.touch(this.renderPacks); return true; }
    if (name === "pk-size") { p.size = Math.max(1, Math.min(10, Math.round(+value || 1))); this.touch(this.renderPacks); return true; }
    const m = name.match(/^pk-odds-(normal|last)-(\w+)$/);
    if (m) { p.odds[m[1]][m[2]] = Math.max(0, Math.round((+value || 0) * 100) / 100); this.touch(this.renderPacks); return true; }
    if (name.startsWith("cfg-") && CONFIG_INFO[name.slice(4)] && ["eco", "quest"].includes(CONFIG_INFO[name.slice(4)].group)) {
      const k = name.slice(4), info = CONFIG_INFO[k], was = DATA.config[k] ?? DEFAULT_CONFIG[k];
      DATA.config[k] = Math.max(info.min, Math.min(info.max, Math.round(+value || 0)));
      // 12-01 オーナー：極級を開いたら、期間が空の「極級を開くまで出さない」期間限定クエストに、今日から2週間の期間を入れる
      if (k === "KYOKU_ON" && !was && DATA.config[k]) {
        const d = new Date(), e = new Date(); e.setDate(e.getDate() + 13);
        (DATA.quests || []).filter(q => q.ky && !q.from && !q.until).forEach(q => { q.from = localDate(d); q.until = localDate(e); });
      }
      this.touch(info.group === "quest" ? this.renderQuests : this.renderEco); return true;
    }
    return false;
  },

  act(name, el) {
    const id = el && el.dataset.id;
    switch (name) {
      case "packSel": this.packId = id; this.confirm = null; this.renderPacks(); return true;
      case "packAdd": {
        const p = { id: "pack" + Date.now().toString(36), name: "新しいパック", price: 100, size: 5, cards: [], open: false,
          odds: { normal: { ...DEFAULT_ODDS.normal }, last: { ...DEFAULT_ODDS.last } } };
        DATA.packs.push(p); this.packId = p.id; this.touch(this.renderPacks); return true;
      }
      case "packDel": this.confirm = { kind: "pack" }; this.renderPacks(); return true;
      case "packDelYes": DATA.packs = DATA.packs.filter(p => p.id !== this.packId); this.packId = null; this.confirm = null; this.touch(this.renderPacks); return true;
      case "pkAll": { const ps = this.pack().set || "1"; this.pack().cards = DATA.cards.filter(c => c.limit > 0 && (c.set || "1") === ps).map(c => c.id); this.touch(this.renderPacks); return true; }
      case "pkGWorld": this.pack().gateWorld = el.dataset.v; this.touch(this.renderPacks); return true;
      case "pkGRule": this.pack().gateRule = el.dataset.v; this.touch(this.renderPacks); return true;
      case "pkGLevel": this.pack().gateLevel = el.dataset.v; this.touch(this.renderPacks); return true;
      case "pkSet": { const p = this.pack(), n = normSet(el.dataset.v); if (n) { p.set = n; p.gateRule = p.gateRule || "world"; } else delete p.set; this.touch(this.renderPacks); return true; }
      case "pkNoStarter": this.pack().cards = DATA.cards.filter(c => c.limit > 0 && !c.id.startsWith("st-")).map(c => c.id); this.touch(this.renderPacks); return true;
      case "pkNone": this.pack().cards = []; this.touch(this.renderPacks); return true;
      case "cancelConfirm": this.confirm = null; this.renderPacks(); this.renderEco(); return true;
      case "ibKind": this.readIb(); this.ib.kind = el.dataset.v; this.ibMsg = ""; this.renderInbox(); return true;
      case "ibAddCard": { this.readIb(); const cid = $("#ib-card").value, n = Math.max(1, Math.min(9, +$("#ib-n").value || 1)); this.ib.cards[cid] = Math.min(9, (this.ib.cards[cid] || 0) + n); this.renderInbox(); return true; }
      case "ibDelCard": this.readIb(); delete this.ib.cards[id]; this.renderInbox(); return true;
      case "ibAddPick": { this.readIb(); const pid = $("#ib-pick").value; this.ib.picks[pid] = Math.min(9, (this.ib.picks[pid] || 0) + 1); this.renderInbox(); return true; }
      case "ibDelPick": this.readIb(); delete this.ib.picks[id]; this.renderInbox(); return true;
      case "pkCreate": {
        this.readIb();
        const k = this.pk; k.name = ($("#pk-name").value || "").trim().slice(0, 30); k.rarity = $("#pk-rar").value; k.sets = [...document.querySelectorAll(".pk-set:checked")].map(x => x.value);
        if (!k.name) { this.pkMsg = "名前を入れてください"; this.renderInbox(); return true; }
        if (DATA.picks.some(p => p.name === k.name)) { this.pkMsg = "同じ名前の選択券があります。名前を変えてください"; this.renderInbox(); return true; }
        if (!pickPool({ rarity: [k.rarity], sets: k.sets }, DATA.cards).length) { this.pkMsg = "選べるカードがありません"; this.renderInbox(); return true; }
        DATA.picks.push({ id: "pick" + Date.now().toString(36), name: k.name, rarity: [k.rarity], sets: [...k.sets] });
        this.pk = { name: "", rarity: "legend", sets: ["1"] }; this.pkMsg = "作りました。メールに付けて配れます";
        this.touch(this.renderInbox); return true;
      }
      case "ibCreate": {
        this.readIb(); const b = this.ib;
        if (!b.title.trim()) { this.ibMsg = "題名を入れてください"; this.renderInbox(); return true; }
        const base = { id: (b.kind === "news" ? "n" : "m") + Date.now().toString(36), date: localDate(), title: b.title.trim(), body: b.body };
        if (b.kind === "news") DATA.news.push(base);
        else DATA.mail.push({ ...base, to: b.to, until: b.to === "new" ? "" : b.until, gold: b.gold, stones: b.stones, tickets: b.tickets, ...(b.senTickets ? { senTickets: b.senTickets } : {}), cards: { ...b.cards }, picks: { ...b.picks } });
        this.ib = { kind: b.kind, title: "", body: "", gold: 0, stones: 0, tickets: 0, until: "", cards: {}, picks: {}, to: b.to };
        this.ibMsg = "追加しました。「公開する」でゲームに届きます"; this.touch(this.renderInbox); return true;
      }
      case "ibDel": this.confirm = { kind: el.dataset.k, id }; this.renderInbox(); return true;
      case "ibDelYes": { const k = el.dataset.k; DATA[k] = DATA[k].filter(m => m.id !== id); this.confirm = null; this.touch(this.renderInbox); return true; }
      case "cpuDel": this.confirm = { kind: "deck", id }; this.renderEco(); return true;
      case "cpuDelYes": DATA.decks = DATA.decks.filter(d => d.id !== id); this.confirm = null; this.touch(this.renderEco); return true;
      case "cpuCopyCode": {
        const d = DATA.decks.find(x => x.id === id); if (!d) return true;
        copyText(deckToCode(d)).then(ok => { this.importMsg = ok ? "コピーしました" : "コピーできませんでした"; this.renderEco(); });
        return true;
      }
      case "ecoSub": this.ecoSub = el.dataset.v; this.renderEco(); return true;
      case "sknAdd": DATA.skins = DATA.skins || []; DATA.skins.push({ id: "k" + Date.now().toString(36), kind: el.dataset.v, name: "新しいスキン", price: 5000 }); this.touch(this.renderEco); return true;
      case "senF": { const F0 = this.senF || (this.senF = {}); F0[el.dataset.k] = el.dataset.v; this.renderEco(); return true; }
      case "senOnly": { (this.senF || (this.senF = {})).only = el.checked; this.renderEco(); return true; }
      case "senToggle": { const b = DATA.sen.ban = DATA.sen.ban || [], id = el.dataset.v; DATA.sen.ban = b.includes(id) ? b.filter(x => x !== id) : [...b, id]; this.touch(this.renderEco); return true; }
      case "senBulk": {
        const ids = [...document.querySelectorAll(".sen-bt:not([hidden])")].map(x => x.dataset.v), b = new Set(DATA.sen.ban || []);
        ids.forEach(id => el.dataset.v === "ban" ? b.add(id) : b.delete(id)); DATA.sen.ban = [...b]; this.touch(this.renderEco); return true;
      }
      case "senChecked": { const c = DATA.sen.checked = DATA.sen.checked || []; if (!c.includes(el.dataset.v)) c.push(el.dataset.v); this.touch(this.renderEco); return true; }
      case "senBan": { const b = DATA.sen.ban = DATA.sen.ban || []; if (!b.includes(el.dataset.v)) b.push(el.dataset.v); this.touch(this.renderEco); return true; }
      case "senUnban": DATA.sen.ban = (DATA.sen.ban || []).filter(x => x !== el.dataset.v); this.touch(this.renderEco); return true;
      case "sknDel": (DATA.skins || []).splice(+el.dataset.i, 1); this.touch(this.renderEco); return true;
      case "stpAdd": DATA.stamps = DATA.stamps || []; DATA.stamps.push({ id: "s" + Date.now().toString(36), text: "新しいスタンプ", free: true, price: 0 }); this.touch(this.renderEco); return true;
      case "stpDel": (DATA.stamps || []).splice(+el.dataset.i, 1); this.touch(this.renderEco); return true;
      case "ttlAdd": DATA.titles = DATA.titles || []; DATA.titles.push({ id: "t" + Date.now().toString(36), name: "新しい称号", desc: "", cond: { type: "winAny", n: 10 } }); this.touch(this.renderEco); return true;
      case "ttlDel": this.confirm = { kind: "title", id: el.dataset.id }; this.renderEco(); return true;
      case "ttlDelYes": DATA.titles = (DATA.titles || []).filter(x => x.id !== el.dataset.id); this.confirm = null; this.touch(this.renderEco); return true;
      case "infAdd": { const cat = el.dataset.v; DATA.info = DATA.info || []; DATA.info.push({ id: "i" + Date.now().toString(36), cat, title: "新しい情報", sub: "", price: 100, ...(cat === "peek" ? { peek: "pityHard" } : { body: "" }) }); this.touch(this.renderEco); return true; }
      case "infDel": this.confirm = { kind: "info", id: el.dataset.id }; this.renderEco(); return true;
      case "infDelYes": DATA.info = (DATA.info || []).filter(x => x.id !== el.dataset.id); this.confirm = null; this.touch(this.renderEco); return true;
      case "kpSel": this.kpI = +el.dataset.v; this.confirm = null; this.renderEco(); return true;
      case "kpAdd": { const L = DATA.keepers = DATA.keepers || []; L.push({ id: "k" + Date.now().toString(36), name: "新しい店員", title: "", price: 3000, lines: {} }); this.kpI = L.length - 1; this.touch(this.renderEco); return true; }
      case "kpDel": this.confirm = { kind: "keeper" }; this.renderEco(); return true;
      case "kpDelYes": { const L = DATA.keepers || []; if ((this.kpI || 0) > 0) L.splice(this.kpI, 1); this.kpI = 0; this.confirm = null; this.touch(this.renderEco); return true; }
      case "cpuAdd": {
        const d = codeToDeck($("#cpu-code").value);
        if (!d) { this.importMsg = "デッキコードを読み取れませんでした"; this.renderEco(); return true; }
        DATA.decks.push({ id: "cpu" + Date.now().toString(36), name: d.name, cards: d.cards, level: $("#cpu-level").value });
        this.importMsg = `「${d.name}」を追加しました`;
        this.touch(this.renderEco); return true;
      }
      case "maintSet": DATA.config.MAINT = +el.dataset.v; this.touch(this.renderEco); return true;
      case "adminAdd": {
        const code = ($("#admin-code").value || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
        if (code.length !== 16) { this.adminMsg = "引き継ぎコードは16文字です（ハイフンはあってもなくても大丈夫です）"; this.renderEco(); return true; }
        adminHash(code).then(h => {
          const list = DATA.config.ADMINS = (DATA.config.ADMINS || []);
          if (list.includes(h)) this.adminMsg = "このアカウントは登録済みです";
          else { list.push(h); this.adminMsg = "登録しました。「公開する」を押すと有効になります"; }
          this.touch(this.renderEco);
        });
        return true;
      }
      case "adminClear": DATA.config.ADMINS = []; this.adminMsg = "運営用アカウントを全部消しました"; this.touch(this.renderEco); return true;
      case "seasonSet": {
        const v = ($("#season-in").value || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24);
        if (!v || v === DATA.config.SEASON) return true;
        this.confirm = { kind: "season", id: v }; this.renderEco(); return true;
      }
      case "qeAdd": { const L = el.dataset.v; DATA[L] = DATA[L] || []; DATA[L].push({ id: (L === "daily" ? "d" : L === "beginner" ? "b" : "q") + Date.now().toString(36), type: "winLv", lv: "normal", n: 1, gold: 300, stones: 0, tickets: 0 }); this.touch(this.renderQuests); return true; }
      case "qeDel": { const [L, i] = el.dataset.k.split(":"); DATA[L].splice(+i, 1); this.touch(this.renderQuests); return true; }
      case "qeUp": { const [L, i] = el.dataset.k.split(":"); const a = DATA[L], j = +i; if (j > 0) [a[j - 1], a[j]] = [a[j], a[j - 1]]; this.touch(this.renderQuests); return true; }
      case "qAdd": {
        const v = id => { const el = $("#" + id); return el ? el.value : ""; };
        const q = { title: v("qd-title").trim().slice(0, 30), type: v("qd-type"), lv: v("qd-lv"), n: Math.max(1, Math.floor(+v("qd-n") || 1)), from: v("qd-from"), until: v("qd-until"),
          gold: Math.max(0, Math.floor(+v("qd-gold") || 0)), stones: Math.max(0, Math.floor(+v("qd-stones") || 0)), tickets: Math.max(0, Math.floor(+v("qd-tickets") || 0)) };
        this.qd = { ...q };
        if (!QUEST_TYPES[q.type]) return true;
        if (!(QUEST_TYPES[q.type] && QUEST_TYPES[q.type].lv)) delete q.lv;
        DATA.quests = [...(DATA.quests || []), { id: "q" + Date.now().toString(36), ...q }];
        this.touch(); this.renderEco(); return true;
      }
      case "qDel": DATA.quests = (DATA.quests || []).filter(x => x.id !== el.dataset.id); this.touch(); this.renderEco(); return true;
      case "sdAddCard": {
        this.readSerialForm();
        const id = $("#sd-card").value, n = Math.max(1, Math.min(9, Math.floor(+$("#sd-n").value || 1)));
        if (id) this.sd.cards[id] = n;
        this.renderSerials(); return true;
      }
      case "sdDelCard": this.readSerialForm(); delete this.sd.cards[id]; this.renderSerials(); return true;
      case "sdCreate": {
        this.readSerialForm();
        const sd = this.sd;
        if (!sd.gold && !Object.keys(sd.cards).length) { this.serialMsg = "Gかカードを1つ以上入れてください"; this.renderSerials(); return true; }
        const code = serialMake();
        serialHash(code).then(h => {
          DATA.serials.push({ h, label: sd.label || "シリアルコード", gold: sd.gold, cards: { ...sd.cards }, until: sd.until, created: localDate() });
          this.saveLocalCode(h, code);
          this.lastCode = code;
          this.sd = { label: "", gold: 0, cards: {}, until: "" };
          this.serialMsg = "作りました。公開すると使えるようになります";
          this.touch(this.renderSerials);
        });
        return true;
      }
      case "sdCopy": {
        const c = serialFmt(el.dataset.code);
        copyText(c).then(ok => { this.serialMsg = ok ? "コピーしました" : "コピーできませんでした。手で控えてください"; this.renderSerials(); });
        return true;
      }
      case "sdDel": this.readSerialForm(); this.confirm = { kind: "serial", id }; this.renderSerials(); return true;
      case "sdDelYes": DATA.serials = DATA.serials.filter(s => s.h !== id); this.confirm = null; this.touch(this.renderSerials); return true;
      case "seasonYes": DATA.config.SEASON = this.confirm.id; this.confirm = null; this.touch(this.renderEco); return true;
    }
    return false;
  }
};

function renderPacks() { Admin.renderPacks(); }
function renderEco() { Admin.renderEco(); }

document.addEventListener("input", e => {
  const t = e.target, k = t.dataset && t.dataset.admin;
  if (!k) return;
  if (k === "pk-name") {
    Admin.pack().name = t.value; saveDraft(); renderStatus();
    const chip = document.querySelector(`.chipbtn.on`); if (chip) chip.textContent = t.value;
  }
  if (k === "deck-name") { const d = DATA.decks.find(x => x.id === t.dataset.id); if (d) { d.name = t.value; saveDraft(); renderStatus(); } }
});
document.addEventListener("change", e => {
  const t = e.target;
  if (t.dataset && t.dataset.pkCard) {
    const p = Admin.pack(), id = t.dataset.pkCard;
    p.cards = t.checked ? [...new Set([...p.cards, id])] : p.cards.filter(x => x !== id);
    Admin.touch(Admin.renderPacks); return;
  }
  const k = t.dataset && t.dataset.admin;
  if (k === "pk-open") { Admin.pack().open = t.checked; Admin.touch(Admin.renderPacks); }
  if (k === "pk-gdeck") { const p = Admin.pack(); if (t.value) p.gateDeck = t.value; else delete p.gateDeck; Admin.touch(Admin.renderPacks); }
  if (k === "starter") { DATA.config.STARTER_DECK = t.value; Admin.touch(Admin.renderEco); }
  if (k === "sample") { DATA.config.SAMPLE_DECKS = t.checked; Admin.touch(Admin.renderEco); }
  if (k === "deck-key") { const d = DATA.decks.find(x => x.id === t.dataset.id); if (d) { if (t.value) d.key = t.value; else delete d.key; Admin.touch(); } }
  if (k === "deck-level") { const d = DATA.decks.find(x => x.id === t.dataset.id); if (d) { d.level = t.value; Admin.touch(); } }
});

document.addEventListener("change", e => {
  const t = e.target; if (t.dataset.login == null) return;
  const x = DATA.login[+t.dataset.login]; if (!x) return;
  x[t.dataset.k] = Math.max(0, Math.floor(+t.value || 0)); t.value = x[t.dataset.k];
  saveDraft(); renderStatus();
});

/* クエストタブの欄を変えたら、その場で反映 */
document.addEventListener("change", e => { const k = e.target && e.target.dataset && e.target.dataset.qe; if (k) Admin.qeSet(k, e.target.value); });
document.addEventListener("change", e => { if (e.target && e.target.id === "maint-note" && typeof DATA !== "undefined") { DATA.config.MAINT_NOTE = e.target.value.slice(0, 80); Admin.touch(() => {}); } });

/* ショップの店員：名前などの欄と、セリフ（1行1つ） */
document.addEventListener("change", e => {
  const t = e.target; if (!t || !t.dataset || typeof DATA === "undefined" || !DATA.keepers) return;
  const k = DATA.keepers[Math.min(Admin.kpI || 0, DATA.keepers.length - 1)]; if (!k) return;
  if (t.dataset.kp) {
    const f = t.dataset.kp;
    if (f === "price") k.price = Math.max(0, Math.floor(+t.value || 0)); else k[f] = t.value.trim().slice(0, f === "name" ? 20 : 30);
    Admin.touch(f === "name" ? Admin.renderEco : null);
  } else if (t.dataset.kpl) {
    k.lines = k.lines || {};
    k.lines[t.dataset.kpl] = t.value.split("\n").map(x => x.trim().slice(0, 120)).filter(Boolean).slice(0, 20);
    Admin.touch(Admin.renderEco);
  }
});

/* 情報屋の情報の欄 */
document.addEventListener("change", e => {
  const t = e.target, k = t && t.dataset && t.dataset.inf; if (!k || typeof DATA === "undefined" || !DATA.info) return;
  const [i, f] = k.split(":"), x = DATA.info[+i]; if (!x) return;
  if (f === "price") x.price = Math.max(0, Math.floor(+t.value || 0));
  else if (f === "ex") { if (t.checked) x.ex = true; else delete x.ex; }
  else if (f === "ky") { if (t.checked) x.ky = true; else delete x.ky; }
  else if (f === "cat") { x.cat = t.value; if (x.cat === "peek") { x.peek = x.peek || "pityHard"; } else if (x.body == null) x.body = ""; }
  else x[f] = f === "body" ? t.value : t.value.trim();
  Admin.touch(f === "cat" ? Admin.renderEco : null);
});

/* 称号の欄 */
document.addEventListener("change", e => {
  const t = e.target, k = t && t.dataset && t.dataset.ttl; if (!k || typeof DATA === "undefined" || !DATA.titles) return;
  const [i, f] = k.split(":"), x = DATA.titles[+i]; if (!x) return;
  x.cond = x.cond || { type: "gift" };
  if (f === "name") x.name = t.value.trim().slice(0, 12);
  else if (f === "desc") x.desc = t.value.trim().slice(0, 60);
  else if (f === "hidden") { if (t.checked) x.hidden = true; else delete x.hidden; }
  else if (f === "ky") { if (t.checked) x.ky = true; else delete x.ky; }
  else if (f === "type") { const T = TITLE_CONDS[t.value]; x.cond = { type: t.value, ...(T.n ? { n: x.cond.n || 10 } : {}), ...(T.lv ? { lv: t.value === "bossWin" ? "hard" : "normal" } : {}), ...(T.set ? { set: "pack1" } : {}) }; }
  else if (f === "set") x.cond.set = t.value;
  else if (f === "n") x.cond.n = Math.max(1, Math.floor(+t.value || 1));
  else if (f === "lv") x.cond.lv = t.value;
  Admin.touch(["type", "n", "lv"].includes(f) ? Admin.renderEco : null);
});

/* スタンプの欄 */
document.addEventListener("change", e => {
  const t = e.target, k = t && t.dataset && t.dataset.stp; if (!k || typeof DATA === "undefined" || !DATA.stamps) return;
  const [i, f] = k.split(":"), x = DATA.stamps[+i]; if (!x) return;
  if (f === "free") { if (t.checked) x.free = true; else delete x.free; }
  else if (f === "price") x.price = Math.max(0, Math.floor(+t.value || 0));
  else if (f === "art") { const v = t.value.trim(); if (v) x.art = v; else delete x.art; }
  else x.text = t.value.trim().slice(0, 12);
  Admin.touch(null);
});

/* スキンの欄 */
document.addEventListener("change", e => {
  const t = e.target, k = t && t.dataset && t.dataset.skn; if (!k || typeof DATA === "undefined" || !DATA.skins) return;
  const [i, f] = k.split(":"), x = DATA.skins[+i]; if (!x) return;
  if (f === "default" || f === "admin") { if (t.checked) x[f] = true; else delete x[f]; }
  else if (f === "price") x.price = Math.max(0, Math.floor(+t.value || 0));
  else { const v = t.value.trim(); if (v || f === "name") x[f] = v; else delete x[f]; }
  Admin.touch(null);
});

/* 選定戦の欄 */
document.addEventListener("change", e => {
  const t = e.target, k = t && t.dataset && t.dataset.senr; if (!k || typeof DATA === "undefined" || !DATA.sen) return;
  const [i, f] = k.split(":"), x = DATA.sen.rewards[+i]; if (!x) return;
  x[f] = Math.max(0, Math.floor(+t.value || 0)); Admin.touch(null);
});
// 出禁の名前検索：画面を作り直さず、絵の表示・非表示だけ切り替える（作り直すと日本語の入力が途切れて、検索が効かなかった）
function senApplyQ() {
  const q = Admin.senQ || ""; let n = 0;
  document.querySelectorAll(".sen-bt").forEach(b => { const hit = textHas(b.title, q) || textHas(b.dataset.v, q); b.hidden = !hit; if (hit) n++; });
  const c = document.getElementById("sen-cnt"); if (c) c.textContent = n;
}
document.addEventListener("input", e => {
  if (!e.target || e.target.id !== "sen-q" || typeof Admin === "undefined") return;
  Admin.senQ = e.target.value; senApplyQ();
});
