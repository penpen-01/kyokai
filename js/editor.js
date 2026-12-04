/* =========================================================
   境界の召喚士 — カード工房（オーナー用の編集ページ）
   編集内容はこのブラウザに自動保存し、「書き出す」で game-data.json を作る。
   公開中のゲームには、書き出したファイルをサイトに置くまで反映されない。
   ========================================================= */

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

let DATA = null;          // 編集中のデータ
let curId = null;         // 選択中のカード
let filter = "all";
let setFilter = "all";   // 弾で絞る（"all" か "1"・"2-1"…）
const inSet = c => setFilter === "all" || (c.set || "1") === setFilter;
let saveState = "ok";     // ok | err
let exportedSnap = "";    // 最後に書き出した（または公開版の）内容
let confirmDelete = false;
let saveTimer = null;
let notice = "";

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const snap = () => JSON.stringify({ config: DATA.config, cards: DATA.cards, packs: DATA.packs, decks: DATA.decks, serials: DATA.serials, news: DATA.news, mail: DATA.mail, login: DATA.login, picks: DATA.picks, quests: DATA.quests, daily: DATA.daily, beginner: DATA.beginner, keepers: DATA.keepers, info: DATA.info, titles: DATA.titles, stamps: DATA.stamps, skins: DATA.skins, sen: DATA.sen, arena: DATA.arena });
const curCard = () => DATA.cards.find(c => c.id === curId) || null;
const newId = () => "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const fmtBytes = n => n > 1048576 ? (n / 1048576).toFixed(1) + "MB" : Math.max(1, Math.round(n / 1024)) + "KB";

/* ---------- 読み込み・保存 ---------- */
async function boot() {
  let published = null;
  try { published = normalizeData(await fetchPublished()); } catch { /* オフライン等 */ }
  let draft = readDraft();
  // サイトのデータのほうが新しい場合は、そちらを読み込む（古い編集内容は控えに残して「その他」から戻せる）
  if (draft && published && (+draft.version || 0) < published.version) {
    try { localStorage.setItem(DRAFT_KEY + "-backup", JSON.stringify(draft)); localStorage.removeItem(DRAFT_KEY); } catch {}
    draft = null;
    notice = "サイトのカードデータが新しくなっていたため、そちらを読み込みました。前の編集内容は「その他」→「以前の編集内容に戻す」で戻せます。";
  }
  if (draft) {
    DATA = normalizeData(draft);
    if (!DATA.decks.length && published) DATA.decks = published.decks;
    if (!DATA.packs.length && published) DATA.packs = published.packs;
    if (!DATA.serials.length && published) DATA.serials = published.serials;
    if (!DATA.news.length && published) DATA.news = published.news;
    if (!DATA.mail.length && published) DATA.mail = published.mail;
    if (!DATA.picks.length && published) DATA.picks = published.picks;
    ["keepers", "info", "titles", "stamps", "skins"].forEach(k => { if (!(DATA[k] || []).length && published && (published[k] || []).length) DATA[k] = published[k]; });
    if (!(DATA.sen && DATA.sen.rewards && DATA.sen.rewards.length) && published && published.sen) DATA.sen = published.sen;
    if (!DATA.arena && published && published.arena) DATA.arena = published.arena;
    exportedSnap = draft._exportedSnap || (published ? JSON.stringify({ config: published.config, cards: published.cards }) : "");
  } else if (published) {
    DATA = published;
    exportedSnap = snap();
  } else {
    DATA = normalizeData({ config: DEFAULT_CONFIG, cards: [] });
  }
  WsCards.setPublished(published);
  curId = DATA.cards[0] ? DATA.cards[0].id : null;
  renderAll();
  if (typeof WsNav !== "undefined") WsNav.start();
}

function saveDraft() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...DATA, _exportedSnap: exportedSnap }));
      saveState = "ok";
    } catch {
      saveState = "err";
    }
    renderStatus();
  }, 250);
  renderStatus();
}

function changed() {
  saveDraft();
  renderSummary();
  renderList();
  renderPreview();
}

/* ---------- 描画 ---------- */
function renderAll() {
  WsCards.paint();
  renderStatus();
  renderSummary();
  renderList();
  renderEditor();
  renderRules();
  renderPacks();
  renderEco();
}

function renderStatus() {
  const size = new Blob([JSON.stringify(DATA)]).size;
  const dirty = snap() !== exportedSnap;
  $("#status").innerHTML = `
    ${saveState === "err"
      ? `<span class="dot err">ブラウザに自動保存できませんでした。早めに書き出してください</span>`
      : `<span class="dot ${dirty ? "dirty" : ""}">${dirty ? "未公開の変更あり（このブラウザには自動保存済み）" : "公開中の内容と同じです"}</span>`}
    ${Publish.ready() ? "" : `<button type="button" class="linkbtn" data-act="pubSettings">公開設定がまだです</button>`}
    <span>データ ${fmtBytes(size)}</span>
    ${notice ? `<span class="dot dirty">${esc(notice)}</span>` : ""}`;
}

function poolStats() {
  const usable = DATA.cards.filter(c => c.limit > 0 && inSet(c));
  const kinds = f => usable.filter(f).length;
  const curve = Array(9).fill(0);
  usable.forEach(c => { curve[Math.min(8, Math.max(0, c.cost))]++; });
  return {
    kinds: usable.length, all: DATA.cards.filter(c => !c.token && inSet(c)).length, tokens: DATA.cards.filter(c => c.token && inSet(c)).length,
    chars: kinds(c => c.type === "char"), spells: kinds(c => c.type === "spell"),
    myth: kinds(c => c.world === "myth"), fan: kinds(c => c.world === "fan"), mech: kinds(c => c.world === "mech"),
    rar: Object.fromEntries(Object.keys(RARITY).map(r => [r, kinds(c => (c.rarity || "common") === r)])),
    curve
  };
}

function renderSummary() {
  const s = poolStats();
  const max = Math.max(1, ...s.curve);
  $("#summary").innerHTML = `
    <div class="sum-row">
      <span class="big">${setFilter === "all" ? "" : setName(setFilter) + "の"}使えるカード <b>${s.kinds}</b>種</span>
      <span>キャラ <b>${s.chars}</b> ・ 魔法 <b>${s.spells}</b>${s.all > s.kinds ? ` ・ 使用不可 <b>${s.all - s.kinds}</b>` : ""}${s.tokens ? ` ・ トークン <b>${s.tokens}</b>` : ""}</span>
    </div>
    <div class="sum-row">
      <span style="color:var(--w-myth)">神話 <b>${s.myth}</b></span>
      <span style="color:var(--w-fan)">幻想 <b>${s.fan}</b></span>
      <span style="color:var(--w-mech)">機械 <b>${s.mech}</b></span>
      <span>${Object.keys(RARITY).map(r => `${RARITY_SHORT[r]} <b>${s.rar[r]}</b>`).join(" ・ ")}</span>
    </div>
    <div>
      <div class="curve" aria-label="コスト別の種類数">
        ${s.curve.map(n => `<div class="bar"><span class="n">${n || ""}</span><span class="fill" style="height:${(n / max) * 52}px"></span></div>`).join("")}
      </div>
      <div class="curve" style="height:auto">${s.curve.map((_, i) => `<div class="bar">${i === 8 ? "8+" : i}</div>`).join("")}</div>
      <div class="curve-cap"><span>コスト別の種類数</span><span>デッキ${DATA.config.DECK_SIZE}枚・同名${DATA.config.COPY_MAX}枚まで</span></div>
    </div>`;
}

let search = "";   // 一覧の検索（名前か効果の文）
/* 一覧に並ぶカード（絞り込み・検索・並べ替えのあと）。「前へ／次へ」もこの順に動く */
function listCards() {
  const q = search.trim();
  return DATA.cards
    .filter(c => filter === "all" || (filter === "token" ? c.token : c.type === filter && !c.token))
    .filter(inSet)
    .filter(c => textHas(c.name, q) || textHas(cardText(c), q))
    .filter(c => WsCards.pass(c))   // 12-04：世界・コスト・レア・能力・効果・種族・印（wscards.js）
    .slice().sort(WsCards.sorter());
}
function renderList() {
  const list = listCards();
  $("#list").innerHTML = list.length ? list.map(c => `
    <li class="row ${c.id === curId ? "cur" : ""} ${c.limit ? "" : "out"} w-${c.world}" data-pick="${esc(c.id)}">
      ${cardHTML(c, { static: true })}
      <div class="row-main">
        <span class="row-name">${esc(c.name)}</span>
        <span class="row-meta"><span class="setb s${String(c.set || "1").split("-")[0]}">${setName(c.set)}</span> コスト${c.cost} ・ <span class="w">${WORLDS[c.world]}</span> ・ ${c.type === "char" ? `${c.atk}/${c.hp}` : "魔法"}${c.token ? " ・ トークン" : c.limit ? "" : " ・ 使用不可"}</span>
      </div>
      <span class="row-marks">${WsCards.marks(c).map(([k, t]) => `<i class="rm rm-${k}">${t}</i>`).join("")}${c.limit !== 3 && !c.token ? `<span class="row-lim ${c.limit ? "" : "out"}">${c.limit ? `上限${c.limit}枚` : "使用不可"}</span>` : ""}</span>
    </li>`).join("") : `<li class="hint" style="padding:12px">${DATA.cards.length ? "絞り込みに合うカードがありません。" : "カードがありません。「新しいカード」から作れます。"}</li>`;
  const cnt = $("#cfCount"); if (cnt) cnt.textContent = list.length === DATA.cards.length ? `全${list.length}種` : `${DATA.cards.length}種のうち ${list.length}種`;
}

function stepper(name, value, label) {
  return `<div class="stepper" aria-label="${label}">
    <button type="button" data-step="${name}" data-d="-1" aria-label="${label}を1減らす">−</button>
    <input type="text" inputmode="numeric" value="${value}" data-num="${name}" id="f-${name}" aria-label="${label}">
    <button type="button" data-step="${name}" data-d="1" aria-label="${label}を1増やす">＋</button>
  </div>`;
}

function renderPreview() {
  const c = curCard();
  const p = $("#edPreview");
  if (!c || !p) return;
  p.innerHTML = `
    ${cardHTML(c, { static: true })}
    <div class="ed-text"><span class="lbl">カードの説明（自動で作られます）</span>${esc(cardText(c))}</div>
    <div class="ed-id">ID：${esc(c.id)}</div>`;
  const h = $("#edName");
  if (h) h.textContent = c.name;
  const t = $("#artThumb");
  if (t) { t.style.backgroundImage = c.art ? `url("${c.art}")` : ""; t.textContent = c.art ? "" : "なし"; }
}

function renderEditor() {
  const c = curCard();
  const el = $("#editor");
  if (!c) { el.innerHTML = `<div class="empty-ed">左の一覧からカードを選ぶか、「新しいカード」を作ってください。</div>`; return; }
  const isChar = c.type === "char";
  el.innerHTML = `
    ${edNavHTML()}
    ${WsCards.diffHTML(c)}
    <div class="ed">
      <div class="ed-preview" id="edPreview"></div>
      <div class="ed-form">
        <div class="ed-head">
          <h2 id="edName">${esc(c.name)}</h2>
          <div class="acts">
            <button type="button" class="btn sm" data-act="dup">複製</button>
            <button type="button" class="btn sm danger" data-act="del">削除</button>
          </div>
        </div>
        ${confirmDelete ? `<div class="confirm"><span style="flex:1">「${esc(c.name)}」を削除します。元に戻せません。</span>
          <button type="button" class="btn sm danger" data-act="delYes">削除する</button>
          <button type="button" class="btn sm" data-act="delNo">やめる</button></div>` : ""}

        <div class="fgroup">
          <span class="gl">基本</span>
          <div class="field grow">
            <label for="f-name">名前</label>
            <input class="txt" id="f-name" data-text="name" value="${esc(c.name)}" maxlength="14" autocomplete="off">
          </div>
          <div class="frow">
            <div class="field grow">
              <span class="lab">種類</span>
              <div class="seg wide" role="group" aria-label="種類">
                ${Object.entries(TYPES).map(([k, v]) => `<button type="button" data-type="${k}" aria-pressed="${c.type === k}">${v}</button>`).join("")}
              </div>
            </div>
            <div class="field grow">
              <span class="lab">世界</span>
              <div class="seg wide" role="group" aria-label="世界">
                ${Object.entries(WORLDS).map(([k, v]) => `<button type="button" class="w-${k}" data-world="${k}" aria-pressed="${c.world === k}">${v}</button>`).join("")}
              </div>
            </div>
          </div>
          <div class="field grow">
            <span class="lab">弾</span>
            <div class="seg wide" role="group" aria-label="弾">
              ${SET_KEYS.map(k => [k, SETS[k]]).map(([k, v]) => `<button type="button" data-set="${k}" aria-pressed="${(c.set || "1") === k}">${v}</button>`).join("")}
            </div>
            <span class="hint small">第1弾以外のカードは、プレイヤーがその弾（第2弾-1など）のパック開放戦に勝つまで、カード一覧・デッキ作り・交換に出ません（試遊中は見えます）。</span>
          </div>
          <div class="frow">
            <div class="field"><span class="lab">コスト</span>${stepper("cost", c.cost, "コスト")}</div>
            ${isChar ? `<div class="field"><span class="lab">攻撃力</span>${stepper("atk", c.atk, "攻撃力")}</div>
            <div class="field"><span class="lab">体力</span>${stepper("hp", c.hp, "体力")}</div>` : ""}
            <div class="field"><span class="lab">1デッキの投入上限</span><div class="limit">${stepper("limit", c.limit, "投入上限")}</div></div>
          </div>
          <label class="check"><input type="checkbox" data-token ${c.token ? "checked" : ""}><span><b>トークン</b><span>効果で出すだけのカード。デッキに入らず、パックからも出ません（投入上限は0になります）。</span></span></label>
          ${c.token ? "" : `<label class="check"><input type="checkbox" data-boss ${c.boss ? "checked" : ""}><span><b>ボス限定</b><span>パックやショップの交換では手に入らず、隠しボスを倒したときだけ手に入ります（パックの封入カードからは外してください）。</span></span></label>`}
          ${c.token || c.boss ? "" : `<label class="check"><input type="checkbox" data-shoponly ${c.shop ? "checked" : ""}><span><b>ショップ限定</b><span>パックからは出ず、ショップの「限定カード」で魔石と交換して手に入ります（店員のカードなど。パックの封入カードからは外してください）。</span></span></label>
            ${c.shop ? `<div class="field"><span class="lab">限定カードの値段（魔石）</span><input class="txt" type="number" min="0" step="100" data-shopprice value="${+c.shopPrice || ""}" placeholder="空ならレア度の標準" style="max-width:160px"></div>` : ""}`}
          <p class="hint">投入上限は、1つのデッキに何枚まで入れられるか。ルール設定の「同じカードを入れられる上限」（今は${DATA.config.COPY_MAX}枚）より大きくしても、そちらが優先されます。0にすると、データには残りますがデッキに入れられなくなります。</p>
          <div class="field grow">
            <span class="lab">レア度</span>
            <div class="seg wide" role="group" aria-label="レア度">
              ${Object.entries(RARITY).map(([k, v]) => `<button type="button" data-rarity="${k}" aria-pressed="${c.rarity === k}">${v}</button>`).join("")}
            </div>
          </div>
        </div>

        ${isChar ? `<div class="fgroup">
          <span class="gl">キーワード能力</span>
          <div class="checks">
            ${Object.entries(KEYWORDS).map(([k, v]) => `<label class="check"><input type="checkbox" data-kw="${k}" ${c.keywords.includes(k) ? "checked" : ""}><span><b>${v.label}</b><span>${v.text}</span></span></label>`).join("")}
          </div>
          <div class="frow">
            <div class="field"><span class="lab">装甲（受けるダメージを減らす。0でなし）</span>${stepper("armor", c.armor || 0, "装甲")}</div>
          </div>
        </div>` : ""}

        ${specialHTML(c, isChar)}

        <div class="fgroup">
          <span class="gl">代償</span>
          <p class="hint">カードを使うときに支払う追加のコストです。コストの割に強い効果をつけるときに使います。</p>
          <div class="frow">
            <div class="seg wide" role="group" aria-label="代償の種類" style="flex:1;min-width:240px">
              <button type="button" data-pay="" aria-pressed="${!c.pay}">なし</button>
              ${Object.entries(PAYS).map(([k, v]) => `<button type="button" data-pay="${k}" aria-pressed="${!!c.pay && c.pay.kind === k}">${v.label}</button>`).join("")}
            </div>
            ${c.pay && c.pay.kind === "life" ? `<div class="field"><span class="lab">払う体力</span>${stepper("pay", c.pay.n, "払う体力")}</div>` : ""}
          </div>
        </div>

        <div class="fgroup">
          <span class="gl">効果</span>
          <p class="hint">${isChar ? "キャラの効果は、効果ごとに発動するタイミングを選べます（ふつうは登場時）。登場時以外で対象を選ぶ効果は、対象がランダムになります。" : "魔法の効果は、使ったときに発動します。"}上から順に発動します。</p>
          <div class="effects">
            ${c.effects.map((e, i) => { const def = EFFECTS[e.kind]; return `<div class="eff">
              ${isChar ? `<select class="eff-when" data-eff-when="${i}" aria-label="効果${i + 1}のタイミング" id="ef-w-${i}">
                ${Object.entries(WHENS).map(([k, v]) => `<option value="${k}" ${whenOf(e) === k ? "selected" : ""}>${v.label}</option>`).join("")}
              </select>` : ""}
              <select data-eff-kind="${i}" aria-label="効果${i + 1}の種類" id="ef-k-${i}">
                ${[...new Set(Object.values(EFFECTS).filter(v => !v.legacy && (isChar || !v.self)).map(v => v.group))].map(g => `<optgroup label="${g}">${Object.entries(EFFECTS).filter(([, v]) => !v.legacy && v.group === g && (isChar || !v.self)).map(([k, v]) => `<option value="${k}" ${e.kind === k ? "selected" : ""}>${v.label}</option>`).join("")}</optgroup>`).join("")}
              </select>
              ${effNoN(def, e) ? "" : stepper("eff-" + i, e.n, `効果${i + 1}の数値`)}
              <button type="button" class="iconbtn" data-eff-del="${i}" aria-label="効果${i + 1}を削除">✕</button>
              ${effOptsHTML(e, i)}
              ${effCondHTML(e, i)}
            </div>`; }).join("")}
          </div>
          ${targetWarn(c)}
          <div><button type="button" class="btn sm" data-act="addEff">＋ 効果を追加</button></div>
          <div class="field">
            <label for="f-note">補足テキスト（任意・ゲームの処理には影響しません）</label>
            <textarea class="txt" id="f-note" data-text="note" maxlength="80" placeholder="例：フレーバーテキストなど">${esc(c.note)}</textarea>
          </div>
        </div>

        <div class="fgroup">
          <span class="gl">イラスト</span>
          <div class="artbox">
            <div class="artthumb" id="artThumb"></div>
            <div class="field" style="flex:1;min-width:200px">
              <p class="hint">縦横比 5:7 に切り抜いて、カード全面に表示します。下の約3分の1には名前と数値が重なります。</p>
              <div class="acts">
                <button type="button" class="btn sm primary" data-act="pickArt">${c.art ? "差し替える" : "画像を選ぶ"}</button>
                ${c.art ? `<button type="button" class="btn sm" data-act="clearArt">外す</button>` : ""}
              </div>
            </div>
            <div class="field">
              <label for="f-glyph">イラストがないときの文字</label>
              <input class="txt glyph-in" id="f-glyph" data-text="glyph" value="${esc(c.glyph)}" maxlength="2" autocomplete="off">
            </div>
          </div>
        </div>
      </div>
    </div>`;
  renderPreview();
}

function renderRules() {
  const cfg = DATA.config;
  $("#tab-rules").innerHTML = `
    <h2>ルール設定</h2>
    <p class="hint">対戦の基本となる数値です。変更は「この内容で試遊」ですぐ試せます。</p>
    <div class="cfg">
      ${Object.entries(CONFIG_INFO).filter(([, v]) => !v.group).map(([k, v]) => `<div class="item">
        <label for="f-cfg-${k}">${v.label}<small>初期値 ${DEFAULT_CONFIG[k]} ・ ${v.min}〜${v.max}</small></label>
        ${stepper("cfg-" + k, cfg[k], v.label)}
      </div>`).join("")}
    </div>
    <div><button type="button" class="btn sm" data-act="cfgReset">すべて初期値に戻す</button></div>`;
}

/* 効果の追加の設定（トークン・与える能力・世界・カードの種類） */
function effOptsHTML(e, i) {
  const def = EFFECTS[e.kind], o = def.opts || [];
  const isChar = curCard() && curCard().type === "char";
  const sel = (opt, label, items, val) => `<label class="eff-opt"><span>${label}</span><select data-eff-opt="${i}" data-opt="${opt}" id="ef-${opt}-${i}">${items.map(([k, v]) => `<option value="${esc(k)}" ${val === k ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>`;
  const tokSel = (opt, label, type, optional) => {
    const toks = DATA.cards.filter(c => (c.token || c.id === e[opt]) && (!type || c.type === type));   // トークンでないカード（バルバの宝箱など）が入っていても、そのまま見せる
    return toks.length || e[opt]
      ? sel(opt, label, [["", optional ? "（なし：1/1にする）" : "選んでください"], ...toks.map(c => [c.id, `${c.name}（${c.type === "char" ? `${c.atk}/${c.hp}` : "魔法"}）`])], e[opt] || "")
      : `<span class="hint small">トークンのカードがまだありません。新しいカードを作って「トークン」にチェックを入れてください${type === "char" ? "（キャラ）" : ""}。</span>`;
  };
  const out = [];
  // 「自分がカードを使ったとき」：どの世界・種類のカードで発動するか
  if (whenOf(e) === "cardPlay") {
    out.push(sel("pw", "使ったカードの世界", [["", "すべて"], ...Object.entries(WORLDS)], e.pw || ""));
    out.push(sel("pt", "使ったカードの種類", [["", "すべて"], ...Object.entries(TYPES)], e.pt || ""));
  }
  if (e.kind === "unit") {
    const ua = UACTS[e.act] || {};
    out.push(sel("act", "何をする", Object.entries(UACTS).map(([k, v]) => [k, v.label]), e.act || "dmg"));
    const tos = Object.entries(UTOS).filter(([k, v]) => (isChar || !v.charOnly) && (!v.faceOnly || ua.faceOK) && (!ua.enemyOnly || v.side === "enemy"));
    out.push(sel("to", "対象", tos.map(([k, v]) => [k, v.label + (v.role ? "（使うときに選ぶ）" : "")]), e.to || "enemy1"));
    if (ua.kw) {
      out.push(sel("kw", "キーワード能力", [["", "選んでください"], ...Object.entries(KEYWORDS).map(([k, v]) => [k, v.label]), ["armor", "装甲（数値）"]], e.kw || ""));
      out.push(`<label class="eff-opt chk"><input type="checkbox" data-eff-turn="${i}" ${e.turn ? "checked" : ""}><span>このターンだけ</span></label>`);
    }
    if (e.act === "atk") out.push(`<label class="eff-opt chk"><input type="checkbox" data-eff-turn="${i}" ${e.turn ? "checked" : ""}><span>このターンだけ</span></label>`);
    if (ua.token) out.push(tokSel("card", "変身先", "char", true));
    if (UTOS[e.to] && (UTOS[e.to].world || ["enemy1", "own1", "any1"].includes(e.to))) out.push(sel("world", "世界で絞る", [["", "すべて"], ...Object.entries(WORLDS)], e.world || ""));
    if (ua.signed) out.push(`<span class="hint small">数値を−にすると下げます（例：−2で攻撃力-2）。</span>`);
  } else if (e.kind === "player") {
    out.push(sel("act", "何をする", Object.entries(PACTS), e.act || "draw"));
    out.push(sel("who", "だれに", Object.entries(PWHO), e.who || "opp"));
  } else {
    if (o.includes("token")) out.push(tokSel("card", e.kind === "merge" ? "部品（トークン）" : "トークン", def.tokenType, def.tokenOptional));
    if (o.includes("into")) out.push(sel("into", "合体してできるキャラ", [["", "選んでください"], ...DATA.cards.filter(c => c.type === "char").map(c => [c.id, `${c.name}（${c.atk}/${c.hp}）${c.token ? "・トークン" : ""}`])], e.into || ""));
    if (o.includes("kw")) out.push(sel("kw", "キーワード能力", [["", "選んでください"], ...Object.entries(KEYWORDS).map(([k, v]) => [k, v.label]), ["armor", "装甲（数値）"]], e.kw || ""));
    if (o.includes("world")) out.push(sel("world", "世界", [["", "すべて"], ...Object.entries(WORLDS)], e.world || ""));
    if (o.includes("ctype")) out.push(sel("ctype", "種類", [["", "すべて"], ...Object.entries(TYPES)], e.ctype || ""));
    if (o.includes("cmin")) out.push(sel("cmin", "コストの下限（数値が上限。10以上で上限なし）", [["", "なし（上限だけ）"], ...Array.from({ length: 10 }, (_, k) => [String(k + 1), `${k + 1}以上`])], e.cmin ? String(e.cmin) : ""));
    if (o.includes("dur")) out.push(sel("dur", "期間", [["turn", "このターンだけ"], ["game", "この対戦中ずっと"]], e.dur || "turn"));
  }
  // ---- 第3弾の細かい設定（11-27） ----
  const trib = [["", "なし"], ...Object.entries(TRIBES)];
  const num = (f, label, v) => `<label class="eff-opt"><span>${label}</span>${stepper(`efx-${i}-${f}`, v, label)}</label>`;
  const chk = (f, on, label) => `<label class="eff-opt chk"><input type="checkbox" data-eff-flag="${i}" data-opt="${f}" ${on ? "checked" : ""}><span>${label}</span></label>`;
  const allCards = (type) => DATA.cards.filter(c => !c.token && (!type || c.type === type)).map(c => [c.id, `${c.name}（${c.cost}）`]);
  if (e.kind === "reviveSel") {
    out.push(num("cnt", "出す体数（まで）", e.cnt || 1), num("total", "合計コストの上限（0＝なし）", e.total || 0));
    out.push(sel("any", "出せるキャラ", [["", "亡霊だけ"], ["1", "どのキャラでも"]], e.any ? "1" : ""));
    if (e.any) out.push(sel("world", "世界で絞る", [["", "すべて"], ...Object.entries(WORLDS)], e.world || ""));
    out.push(sel("mod", "出したキャラに", [["", "何もしない"], ["rush", "突進を与える"], ["rusty", "亡霊を消して装甲1"]], e.mod || ""));
  }
  if (e.kind === "tutor") out.push(sel("card", "名前を決める（選ぶと、そのカードだけ）", [["", "決めない"], ...allCards()], e.card || ""));
  if (e.kind === "graveHand") out.push(sel("card", "戻すカード（決めないと、墓地のキャラから選ぶ）", [["", "決めない（選ぶ）"], ...allCards()], e.card || ""));
  if (e.kind === "tokenHand") out.push(chk("free", !!e.free, "コスト0にして加える"));
  if (e.kind === "tide") out.push(num("max", "ダメージの上限", e.max || 15));
  if (e.kind === "dig") out.push(sel("rest", "残りのカード", [["", "ランダムな順番で山札の下へ"], ["grave", "墓地へ"]], e.rest || ""));
  if (e.kind === "unit" && /enemy|any|own/.test(e.to || "")) out.push(num("cmax", "対象のコストの上限（0＝なし）", e.cmax ?? 0));
  if (e.kind === "unit" && e.act === "dmg") { out.push(sel("plus", "場の（種族の）キャラ1体につき+1", trib, e.plus || "")); if (e.plus) out.push(num("plusMax", "+の上限（9＝なし）", e.plusMax || 2)); }
  if (whenOf(e) === "allyDeath") out.push(sel("af", "倒されたのが", [["", "どのキャラでも"], ["ghost", "亡霊のキャラ"], ...Object.entries(TRIBES).map(([k, v]) => [k, `【${v}】のキャラ`])], e.af || ""));
  if (whenOf(e) === "cardPlay") out.push(sel("ptr", "使ったカードの種族", trib, e.ptr || ""));
  if (e.kind === "unit") out.push(num("rep", "くり返す回数（1＝1回）", e.rep || 1));
  if (whenOf(e) !== "play") out.push(sel("cap", "1ターンに", [["", "何回でも"], ["1", "1回まで"], ["2", "2回まで"], ["3", "3回まで"]], e.cap ? String(e.cap) : ""));
  return out.length ? `<div class="eff-opts">${out.join("")}</div>` : "";
}
/* 効果の条件（なし／体力N以下 など） */
function effCondHTML(e, i) {
  const cd = CONDS[e.cond];
  return `<div class="eff-opts eff-cond">
    <label class="eff-opt"><span>条件</span><select data-eff-cond="${i}" id="ef-cond-${i}">
      <option value="">なし（いつも発動）</option>${Object.entries(CONDS).map(([k, v]) => `<option value="${k}" ${e.cond === k ? "selected" : ""}>${v.label}</option>`).join("")}
    </select></label>
    ${cd && !cd.noN ? `<label class="eff-opt"><span>N</span>${stepper("cnd-" + i, e.cn ?? 1, `効果${i + 1}の条件の数値`)}</label>` : ""}
    ${cd && cd.world ? `<label class="eff-opt"><span>世界</span><select data-eff-opt="${i}" data-opt="cworld" id="ef-cworld-${i}"><option value="">すべて</option>${Object.entries(WORLDS).map(([k, v]) => `<option value="${k}" ${e.cworld === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>` : ""}
    ${EFFECTS[e.kind] && !effNoN(EFFECTS[e.kind], e) ? `<label class="eff-opt"><span>数を掛ける</span><select data-eff-per="${i}"><option value="">なし</option><option value="played" ${e.per === "played" ? "selected" : ""}>先に使ったカード1枚につき</option><option value="gear" ${e.per === "gear" ? "selected" : ""}>使った歯車1枚につき</option><option value="tribe" ${e.per === "tribe" ? "selected" : ""}>自分の場のほかの（種族の）キャラ1体につき（3体まで）</option>${e.per === "milledGhost" ? `<option value="milledGhost" selected>墓地へ送った亡霊1体につき</option>` : ""}</select></label>` : ""}
    ${e.cond === "tribeGE" || e.per === "tribe" ? `<label class="eff-opt"><span>種族</span><select data-eff-opt="${i}" data-opt="ctribe" id="ef-ctribe-${i}"><option value="">選んでください</option>${Object.entries(TRIBES).map(([k, v]) => `<option value="${k}" ${e.ctribe === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>` : ""}
  </div>`;
}
function targetWarn(c) {
  const sides = playEffects(c).map(effRole).filter(Boolean).map(r => r === "enemy" || r === "enemyF" ? "enemyUnit" : r === "own" ? "ownUnit" : "anyUnit");
  const msgs = [];
  if (sides.filter(x => x === "enemyUnit").length > 1) msgs.push("相手キャラを選ぶ効果が複数あります。対象は1回だけ選ぶので、同じキャラにすべてかかります。");
  if (sides.filter(x => x === "ownUnit").length > 1) msgs.push("自分のキャラを選ぶ効果が複数あります。対象は1回だけ選ぶので、同じキャラにすべてかかります。");
  c.effects.forEach((e, i) => {
    const o = EFFECTS[e.kind].opts || [];
    if (o.includes("token") && !e.card && !EFFECTS[e.kind].tokenOptional) msgs.push(`効果${i + 1}：出すトークンを選んでください。`);
    if ((o.includes("kw") || (e.kind === "unit" && e.act === "grant")) && !e.kw) msgs.push(`効果${i + 1}：与えるキーワード能力を選んでください。`);
    if (e.kind === "merge" && (!e.card || !e.into)) msgs.push(`効果${i + 1}：合体の部品と、合体してできるキャラを選んでください。`);
    if ((e.cond === "tribeGE" || e.per === "tribe") && !TRIBES[e.ctribe]) msgs.push(`効果${i + 1}：種族を選んでください（選ばないと発動しません）。`);
    if (e.kind === "unit" && e.act === "copy" && whenOf(e) !== "play" && e.to === "self") msgs.push(`効果${i + 1}：「このキャラ」を複製すると、同じキャラが増え続けることがあります。`);
  });
  if (c.pay && c.pay.kind === "sacrifice" && sides.includes("ownUnit")) msgs.push("代償でキャラを破壊するカードでは、「自分のキャラを選ぶ効果」は発動しません。");
  return msgs.map(m => `<p class="warn">${m}</p>`).join("");
}

/* ---------- 値の変更 ---------- */
/* 手札と使い方の特別なきまり：化かし・妖気・使える条件・歯車 */
function specialHTML(c, isChar) {
  const wsel = (key, val) => `<select class="txt sm" data-sp="${key}"><option value="">どの世界のカードでも</option>${Object.entries(WORLDS).map(([k, v]) => `<option value="${k}" ${val === k ? "selected" : ""}>${v}のカード</option>`).join("")}</select>`;
  const chk = (key, on, label) => `<label class="eff-opt chk"><input type="checkbox" data-sp="${key}" ${on ? "checked" : ""}><span>${label}</span></label>`;
  const g = c.grow || {}, r = c.req || {};
  return `<div class="fgroup">
    <span class="gl">手札と使い方の特別なきまり</span>
    <p class="hint">化かし＝手札にある間、決めた世界のカードを使うたびにコストが1下がる（ずっと）。妖気＝このターン、決めた世界のカードを使うたびに、手札のこのカードが1ずつ強くなる（ターンの終わりに元に戻る）。使える条件＝自分の場の状態で使えるかが決まる。</p>
    <div class="eff-opts">${chk("shrink", !!c.shrink, "<b>化かし</b>")}${c.shrink ? wsel("shrinkWorld", c.shrink.world) : ""}</div>
    <div class="eff-opts">${chk("grow", !!c.grow, "<b>妖気</b>")}${c.grow ? wsel("growWorld", g.world) + (isChar ? chk("growStat", g.stat, "攻撃力と体力") : "") + chk("growDmg", g.dmg, "効果のダメージ") + chk("growNum", g.num, "そのほかの効果の数") : ""}</div>
    <div class="eff-opts">${chk("req", !!c.req, "<b>使える条件</b>")}${c.req ? `<span class="eff-opt">自分の場に</span>${wsel("reqWorld", r.world).replace("どの世界のカードでも", "どの世界でも").replace(/のカード</g, "の<")}<span class="eff-opt">キャラが</span>${stepper("reqn", r.n || 1, "条件の体数")}<span class="eff-opt">体以上</span>${chk("reqEmpty", r.orEmpty, "または自分の場にキャラがいないとき")}` : ""}</div>
    <div class="eff-opts"><label class="eff-opt"><span><b>種族</b></span><select class="txt sm" data-sp="tribe"><option value="">なし</option>${Object.entries(TRIBES).map(([k, v]) => `<option value="${k}" ${c.tribe === k ? "selected" : ""}>${v}</option>`).join("")}</select></label></div>
    ${auraEdHTML(c)}
    <div class="eff-opts"><label class="eff-opt"><span><b>歯車を使う</b></span><select class="txt sm" data-sp="gear"><option value="">使わない</option><option value="n" ${typeof c.gear === "number" ? "selected" : ""}>決めた枚数を使ってもよい</option><option value="all" ${c.gear === "all" ? "selected" : ""}>手札の歯車をすべて使う</option></select></label>${typeof c.gear === "number" ? stepper("gearn", c.gear, "使う歯車の枚数") : ""}</div>
  </div>`;
}
/* 場にいる間ずっと働く力（card.aura）の編集欄 */
function auraEdHTML(c) {
  const a = c.aura || null, ak = !a ? "" : a.kind === "cost" ? (a.tribe ? "costTribe" : a.spell ? "costSpell" : "costJelly") : a.kind;
  const opts = [["", "なし"], ["stat", "ほかの味方を強くする"], ["costJelly", "クラゲ魔法のコストを下げる"], ["costSpell", "魔法すべてのコストを下げる"], ["costTribe", "手札の（種族の）キャラのコストを下げる"], ["self", "墓地の亡霊の数だけ自分の攻撃力+1"]];
  const tsel = (key, val, none) => `<select class="txt sm" data-sp="${key}"><option value="">${none}</option>${Object.entries(TRIBES).map(([k, v]) => `<option value="${k}" ${val === k ? "selected" : ""}>${v}</option>`).join("")}</select>`;
  let more = "";
  if (a && a.kind === "stat") more = `<select class="txt sm" data-sp="auraWorld"><option value="">どの世界でも</option>${Object.entries(WORLDS).map(([k, v]) => `<option value="${k}" ${a.world === k ? "selected" : ""}>${v}</option>`).join("")}</select>${tsel("auraTribe", a.tribe, "どの種族でも")}<span class="eff-opt">攻撃力+</span>${stepper("aura-atk", a.atk || 0, "攻撃力")}<span class="eff-opt">体力+</span>${stepper("aura-hp", a.hp || 0, "体力")}`;
  if (a && a.kind === "cost") more = `${ak === "costTribe" ? tsel("auraTribe", a.tribe, "種族を選ぶ") : ""}<span class="eff-opt">下げる数</span>${stepper("aura-n", a.n || 1, "下げる数")}<label class="eff-opt"><input type="checkbox" data-sp="auraOnce" ${a.once ? "checked" : ""}> 何体いても重ならない</label>`;
  if (a && a.kind === "self") more = `<span class="eff-opt">上限+</span>${stepper("aura-max", a.max || 4, "上限")}`;
  return `<div class="eff-opts"><label class="eff-opt"><span><b>場にいる間ずっと</b></span><select class="txt sm" data-sp="aura">${opts.map(([k, v]) => `<option value="${k}" ${ak === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>${more}</div>`;
}
function spChange(c, t) {
  const k = t.dataset.sp, on = t.checked, v = t.value;
  if (k === "shrink") { if (on) c.shrink = { n: 1, world: c.world }; else delete c.shrink; }
  else if (k === "shrinkWorld") { if (v) c.shrink.world = v; else delete c.shrink.world; }
  else if (k === "grow") { if (on) c.grow = { n: 1, world: c.world, ...(c.type === "char" ? { stat: true } : { dmg: true }) }; else delete c.grow; }
  else if (k === "growWorld") { if (v) c.grow.world = v; else delete c.grow.world; }
  else if (k === "growStat") c.grow.stat = on;
  else if (k === "growDmg") c.grow.dmg = on;
  else if (k === "growNum") c.grow.num = on;
  else if (k === "req") { if (on) c.req = { n: 2, world: c.world }; else delete c.req; }
  else if (k === "reqWorld") { if (v) c.req.world = v; else delete c.req.world; }
  else if (k === "reqEmpty") { if (on) c.req.orEmpty = true; else delete c.req.orEmpty; }
  else if (k === "gear") { if (v === "all") c.gear = "all"; else if (v === "n") c.gear = 2; else delete c.gear; }
  else if (k === "tribe") { if (v) c.tribe = v; else delete c.tribe; }
  else if (k === "aura") {
    if (!v) delete c.aura;
    else if (v === "stat") c.aura = { kind: "stat", atk: 1 };
    else if (v === "self") c.aura = { kind: "self", max: 4 };
    else c.aura = { kind: "cost", n: (c.aura && c.aura.n) || 1, ...(v === "costSpell" ? { spell: true } : {}), ...(v === "costTribe" ? { tribe: Object.keys(TRIBES)[0] } : {}) };
  }
  else if (k === "auraWorld") { if (v) c.aura.world = v; else delete c.aura.world; }
  else if (k === "auraTribe") { if (v) c.aura.tribe = v; else delete c.aura.tribe; }
  else if (k === "auraOnce") { if (on) c.aura.once = true; else delete c.aura.once; }
  changed(); renderEditor();
}
function clamp(v, lo, hi) { v = Math.round(+v); if (!isFinite(v)) v = lo; return Math.min(hi, Math.max(lo, v)); }

function setNum(name, value) {
  if (Admin.setNum(name, value)) return;
  if (name.startsWith("cfg-")) {
    const k = name.slice(4), info = CONFIG_INFO[k];
    DATA.config[k] = clamp(value, info.min, info.max);
    const inp = document.getElementById("f-" + name);
    if (inp) inp.value = DATA.config[k];
    saveDraft(); renderSummary(); renderStatus();
    return;
  }
  const c = curCard();
  if (!c) return;
  let v;
  if (name.startsWith("aura-") && c.aura) {
    const f = name.slice(5); v = c.aura[f] = clamp(value, f === "n" || f === "max" ? 1 : 0, 9);
    if (f === "atk" || f === "hp") { if (!v) delete c.aura[f]; }
  } else if (name.startsWith("efx-")) {
    const [, i, f] = name.split("-"), ef = c.effects[+i]; if (!ef) return;
    const lim = { cnt: [1, 4], total: [0, 40], max: [1, 40], plusMax: [1, 9], rep: [1, 9] }[f] || [0, 20];
    v = clamp(value, lim[0], lim[1]); if (((f === "total" || f === "cmax") && !v) || (f === "rep" && v <= 1)) delete ef[f]; else ef[f] = v;
  } else if (name.startsWith("cnd-")) {
    v = c.effects[+name.slice(4)].cn = clamp(value, 0, 30);
  } else if (name.startsWith("eff-")) {
    const i = +name.slice(4);
    const ef = c.effects[i], signed = ef.kind === "unit" && UACTS[ef.act] && UACTS[ef.act].signed;
    const zero = ef.kind === "unit" && UACTS[ef.act] && UACTS[ef.act].zero;
    v = clamp(value, signed ? -20 : zero ? 0 : Math.max(1, EFFECTS[ef.kind].min ?? 1), 20);
    if (signed && v === 0) v = (ef.n || 1) > 0 ? -1 : 1;   // 0は意味がないので飛ばす
    ef.n = v;
  } else if (name === "cost") v = c.cost = clamp(value, 0, 15);
  else if (name === "atk") v = c.atk = clamp(value, 0, 30);
  else if (name === "armor") v = c.armor = clamp(value, 0, 9);
  else if (name === "pay") v = c.pay.n = clamp(value, 1, 30);
  else if (name === "reqn") v = c.req.n = clamp(value, 1, 5);
  else if (name === "gearn") v = c.gear = clamp(value, 1, 10);
  else if (name === "hp") v = c.hp = clamp(value, 1, 30);
  else if (name === "limit") {
    const was = c.limit;
    v = c.limit = clamp(value, 0, 10);
    if ((was === 0) !== (v === 0)) { changed(); renderEditor(); return; }
  }
  const inp = document.getElementById("f-" + name);
  if (inp && document.activeElement !== inp) inp.value = v;
  changed();
}

function setCopies(id, value) {
  const c = DATA.cards.find(x => x.id === id);
  if (!c) return;
  c.limit = clamp(value, 0, 10);
  changed();
  if (id === curId) renderEditor();
}

/* スマホ（幅820px以下）では、一覧と編集を1画面ずつ切り替える。一覧のスクロール位置は戻ったときに復元する */
const isNarrow = () => matchMedia("(max-width:820px)").matches;
let listScrollY = 0;
function mobileEdit(on) {
  if (on === document.body.classList.contains("m-edit")) return;
  if (on) listScrollY = window.scrollY;
  document.body.classList.toggle("m-edit", on);
  window.scrollTo(0, on ? 0 : listScrollY);
}
function select(id, keepScroll) {
  curId = id; confirmDelete = false;
  renderList(); renderEditor();
  if (isNarrow()) { if (keepScroll) window.scrollTo(0, 0); else mobileEdit(true); }
  else {
    window.scrollTo(0, 0);   // PC：左の一覧はその場に残り、右の編集は上から
    const L = $("#list"), r = L && L.querySelector(`[data-pick="${CSS.escape(id)}"]`);   // 一覧の中だけ動かして、選んだカードを見える位置に
    if (r) { const top = r.offsetTop - L.offsetTop; if (top < L.scrollTop || top + r.offsetHeight > L.scrollTop + L.clientHeight) L.scrollTop = top - L.clientHeight / 2; }
  }
}
/* 編集の上の段：一覧に戻る・前へ・次へ（PC は ← → キーでも動く） */
function edNavHTML() {
  const L = listCards(), i = L.findIndex(c => c.id === curId);
  return `<div class="ed-nav">
    <button type="button" class="m-back" data-act="mBack">← 一覧</button>
    <button type="button" class="btn sm" data-act="edPrev" ${i > 0 ? "" : "disabled"} aria-label="前のカード">◀ 前へ</button>
    <span class="ed-pos">${i >= 0 ? `${i + 1} / ${L.length}` : "一覧の外"}</span>
    <button type="button" class="btn sm" data-act="edNext" ${i >= 0 && i < L.length - 1 ? "" : "disabled"} aria-label="次のカード">次へ ▶</button>
  </div>`;
}
function edStep(d) {
  const L = listCards(), i = L.findIndex(c => c.id === curId);
  const n = L[i < 0 ? 0 : i + d]; if (n && n.id !== curId) select(n.id, true);
}
document.addEventListener("keydown", e => {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const tag = (e.target && e.target.tagName) || "";
  if (/INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable)) return;   // 入力中は動かさない
  if (!$("#tab-cards") || $("#tab-cards").hidden) return;
  if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); edStep(1); }
  else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); edStep(-1); }
});
document.addEventListener("input", e => { if (e.target && e.target.id === "cardSearch") { search = e.target.value; renderList(); } });

/* ---------- イベント ---------- */
document.addEventListener("click", e => {
  const t = e.target;
  if (!t.closest("#more") && !t.closest("#moreBtn")) toggleMore(false);

  const tab = t.closest("[data-tab]");
  if (tab) { showTab(tab.dataset.tab); return; }
  const f = t.closest("[data-filter]");
  if (f) { filter = f.dataset.filter; $$("[data-filter]").forEach(b => b.setAttribute("aria-pressed", b === f)); renderList(); return; }

  const cp = t.closest("[data-limit]");
  if (cp) { const c = DATA.cards.find(x => x.id === cp.dataset.id); setCopies(cp.dataset.id, c.limit + +cp.dataset.limit); return; }
  if (t.closest("[data-limit-in]")) return;
  const pick = t.closest("[data-pick]");
  if (pick) { select(pick.dataset.pick); return; }

  const st = t.closest("[data-step]");
  if (st) {
    const name = st.dataset.step, inp = document.getElementById("f-" + name);
    const stepBy = name.startsWith("cfg-") && CONFIG_INFO[name.slice(4)] && CONFIG_INFO[name.slice(4)].step || 1;
    if (Admin.step(name, +st.dataset.d)) return;
    setNum(name, (+inp.value || 0) + +st.dataset.d * stepBy);
    if (inp) inp.value = name.startsWith("cfg-") ? DATA.config[name.slice(4)] : inp.value;
    const c = curCard();
    if (c && inp) {
      if (name === "cost") inp.value = c.cost;
      if (name === "atk") inp.value = c.atk;
      if (name === "hp") inp.value = c.hp;
      if (name === "limit") inp.value = c.limit;
      if (name.startsWith("eff-")) inp.value = c.effects[+name.slice(4)].n;
      if (name.startsWith("cnd-")) inp.value = c.effects[+name.slice(4)].cn;
    }
    return;
  }

  const ty = t.closest("[data-type]");
  if (ty) {
    const c = curCard(); const nt = ty.dataset.type;
    if (c.type !== nt) {
      c.type = nt;
      if (nt === "char") { c.atk = c.atk ?? 2; c.hp = c.hp ?? 2; }
      else { c.keywords = []; c.armor = 0; c.effects = c.effects.filter(e => !EFFECTS[e.kind].self).map(({ when, ...e }) => e); }
      changed(); renderEditor();
    }
    return;
  }
  const py = t.closest("[data-pay]");
  if (py) { const k = py.dataset.pay; const c = curCard(); c.pay = k ? { kind: k, n: c.pay && c.pay.n || 2 } : null; changed(); renderEditor(); return; }
  const rr = t.closest("[data-rarity]");
  if (rr) { curCard().rarity = rr.dataset.rarity; changed(); renderEditor(); return; }
  const stEl = t.closest("[data-set]");
  if (stEl) { const c = curCard(); const n = normSet(stEl.dataset.set); if (n) c.set = n; else delete c.set; changed(); renderEditor(); return; }
  const sf = t.closest("[data-setf]");
  if (sf) { setFilter = sf.dataset.setf; $$("[data-setf]").forEach(b => b.setAttribute("aria-pressed", b === sf)); renderSummary(); renderList(); return; }
  const w = t.closest("[data-world]");
  if (w) { curCard().world = w.dataset.world; changed(); renderEditor(); return; }

  const ed = t.closest("[data-eff-del]");
  if (ed) { curCard().effects.splice(+ed.dataset.effDel, 1); changed(); renderEditor(); return; }

  const a = t.closest("[data-act]");
  if (a) act(a.dataset.act, a);
});

document.addEventListener("input", e => {
  const t = e.target;
  if (t.dataset.wd && WDecks.input(t)) return;
  if (t.dataset.text) {
    const c = curCard(); if (!c) return;
    c[t.dataset.text] = t.value;
    changed();
  }
});

document.addEventListener("change", e => {
  const t = e.target;
  if (t.dataset.num) { setNum(t.dataset.num, t.value); return; }
  if (t.dataset.limitIn) { setCopies(t.dataset.limitIn, t.value); return; }
  if (t.dataset.shoponly != null && t.type === "checkbox") { const c = curCard(); c.shop = t.checked; if (!t.checked) delete c.shopPrice; changed(); renderEditor(); renderList(); return; }
  if (t.dataset.shopprice != null) { const c = curCard(), v = Math.max(0, Math.floor(+t.value || 0)); if (v) c.shopPrice = v; else delete c.shopPrice; changed(); return; }
  if (t.dataset.boss != null && t.type === "checkbox") { const c = curCard(); c.boss = t.checked; changed(); renderEditor(); renderList(); return; }
  if (t.dataset.token != null && t.type === "checkbox") {
    const c = curCard(); c.token = t.checked; if (c.token) c.limit = 0; else if (!c.limit) c.limit = 3;
    changed(); renderEditor(); renderList(); return;
  }
  if (t.dataset.kw) {
    const c = curCard(), k = t.dataset.kw;
    c.keywords = t.checked ? [...new Set([...c.keywords, k])] : c.keywords.filter(x => x !== k);
    changed(); return;
  }
  if (t.dataset.effOpt != null) {
    const c = curCard(), e = c.effects[+t.dataset.effOpt];
    if (t.value) e[t.dataset.opt] = ["cap"].includes(t.dataset.opt) ? +t.value : t.dataset.opt === "any" ? true : t.value; else delete e[t.dataset.opt];
    if (t.dataset.opt === "plus" && t.value && !e.plusMax) e.plusMax = 2;
    if (e.kind === "unit") {
      // 何をするか・対象を変えたら、組み合わせを整える（normEffect と同じきまり）
      const n = normEffect(e, c.type);
      ["act", "to", "n", "kw", "turn", "card", "world"].forEach(k => { if (n[k] === undefined) delete e[k]; else e[k] = n[k]; });
    }
    changed(); renderEditor(); return;
  }
  if (t.dataset.sp != null) { spChange(curCard(), t); return; }
  if (t.dataset.effFlag != null) { const e = curCard().effects[+t.dataset.effFlag]; if (t.checked) e[t.dataset.opt] = true; else delete e[t.dataset.opt]; changed(); renderEditor(); return; }
  if (t.dataset.effPer != null) { const e = curCard().effects[+t.dataset.effPer]; if (t.value) e.per = t.value; else delete e.per; changed(); renderEditor(); return; }
  if (t.dataset.effTurn != null) { const e = curCard().effects[+t.dataset.effTurn]; if (t.checked) e.turn = true; else delete e.turn; changed(); renderEditor(); return; }
  if (t.dataset.effCond != null) { const e = curCard().effects[+t.dataset.effCond]; if (t.value) { e.cond = t.value; if (e.cn == null) e.cn = 1; } else { delete e.cond; delete e.cn; delete e.cworld; } changed(); renderEditor(); return; }
  if (t.dataset.effWhen != null) { const e = curCard().effects[+t.dataset.effWhen]; if (t.value === "play") delete e.when; else e.when = t.value; changed(); renderEditor(); return; }
  if (t.dataset.effKind != null) {
    const c = curCard(), i = +t.dataset.effKind, old = c.effects[i];
    const base = { kind: t.value, n: Math.max(1, Math.abs(old.n || 1)), ...(old.when ? { when: old.when } : {}), ...(old.pw ? { pw: old.pw } : {}), ...(old.pt ? { pt: old.pt } : {}), ...(old.cond ? { cond: old.cond, cn: old.cn, cworld: old.cworld, ...(old.ctribe ? { ctribe: old.ctribe } : {}) } : {}), ...(old.cap ? { cap: old.cap } : {}), ...(old.af ? { af: old.af } : {}), ...(old.ptr ? { ptr: old.ptr } : {}) };
    if (t.value === "unit") Object.assign(base, { act: "dmg", to: "enemy1" });
    if (t.value === "player") Object.assign(base, { act: "draw", who: "self" });
    if (t.value === "merge") base.n = Math.max(2, base.n);
    if (t.value === "costDown") base.dur = "turn";
    c.effects[i] = base;
    changed(); renderEditor(); return;
  }
  if (t.dataset.text === "name" || t.dataset.text === "glyph") {
    const c = curCard();
    if (!c[t.dataset.text].trim()) { c[t.dataset.text] = t.dataset.text === "name" ? "名前なし" : "？"; t.value = c[t.dataset.text]; changed(); }
  }
  if (t.id === "importFile") { importFile(t.files[0]); t.value = ""; }
  if (t.id === "artFile") { openCrop(t.files[0]); t.value = ""; }
});

document.addEventListener("keydown", e => {
  if (e.key === "Escape") { toggleMore(false); if (!$("#modal").hidden && !cropState) closeModal(); else if (cropState) closeModal(); }
  if (e.key === "Enter" && e.target.matches("input[data-num],input[data-limit-in]")) e.target.blur();
});

/* ページを切り替える（ほかのページから呼ぶこともある）。12-04：11ページに分け直した（ページの一覧は wsnav.js の WS_PAGES） */
function showTab(name) {
  name = WS_ALIAS[name] || name;
  if (!WS_PAGES.some(p => p[0] === name)) name = "cards";
  $$(".tabs [data-tab]").forEach(b => b.setAttribute("aria-selected", b.dataset.tab === name));
  WS_PAGES.forEach(([k, , sel]) => { const el = $(sel); if (el) el.hidden = k !== name; });
  if (name === "quests") Admin.renderQuests();
  if (name === "sim") Lab.render();
  if (name === "decks") WDecks.render();
  if (typeof WsNav !== "undefined") WsNav.shown(name);
  window.scrollTo(0, 0);
}

function toggleMore(open) {
  $("#more").hidden = !open;
  $("#moreBtn").setAttribute("aria-expanded", String(open));
}

function act(name, el) {
  if (["pubSettings", "pubHistory", "export", "import", "revert", "restoreBackup"].includes(name)) toggleMore(false);
  if (typeof WsNav !== "undefined" && WsNav.act(name, el)) return;
  if (Admin.act(name, el)) return;
  if (Notice.act(name, el)) return;
  if (WDecks.handleAct(name, el)) return;
  if (WsCards.act(name, el)) return;
  if (typeof WsArena !== "undefined" && WsArena.act(name, el)) return;
  if (typeof WsTower !== "undefined" && WsTower.act(name, el)) return;
  if (Lab.act(name, el)) return;
  if (Publish.act(name, el)) return;
  const c = curCard();
  switch (name) {
    case "more": toggleMore($("#more").hidden); break;
    case "mBack": mobileEdit(false); break;
    case "edPrev": edStep(-1); break;
    case "edNext": edStep(1); break;
    case "new": {
      const card = normalizeData({ cards: [{ id: newId(), name: "新しいカード", world: "fan", type: "char", cost: 2, atk: 2, hp: 2, glyph: "新", limit: 3, set: setFilter === "all" ? "1" : setFilter }] }).cards[0];   // 絞っている弾のカードとして作る
      DATA.cards.push(card);
      if (filter === "spell") { filter = "all"; $$("[data-filter]").forEach(b => b.setAttribute("aria-pressed", b.dataset.filter === "all")); }
      changed();
      if (!listCards().some(x => x.id === card.id)) { search = ""; const cs = $("#cardSearch"); if (cs) cs.value = ""; WsCards.act("cfClear"); }   // 絞り込みで見えないときは解除する
      select(card.id);
      setTimeout(() => { const n = $("#f-name"); if (n) { n.focus(); n.select(); } }, 50);
      break;
    }
    case "dup": {
      const copy = JSON.parse(JSON.stringify(c));
      copy.id = newId(); copy.name = (c.name + "（複製）").slice(0, 14);
      DATA.cards.push(copy); changed(); select(copy.id);
      break;
    }
    case "del": confirmDelete = true; renderEditor(); break;
    case "delNo": confirmDelete = false; renderEditor(); break;
    case "delYes": {
      DATA.cards = DATA.cards.filter(x => x.id !== curId);
      confirmDelete = false;
      curId = DATA.cards[0] ? DATA.cards[0].id : null;
      changed(); renderEditor();
      break;
    }
    case "addEff": c.effects.push({ kind: "player", act: "draw", who: "self", n: 1 }); changed(); renderEditor(); break;
    case "pickArt": $("#artFile").click(); break;
    case "clearArt": c.art = ""; changed(); renderEditor(); break;
    case "cfgReset": DATA.config = { ...DEFAULT_CONFIG }; saveDraft(); renderRules(); renderSummary(); break;
    case "playtest": flushSave(); window.open("index.html?draft", "_blank"); break;
    case "export": doExport(); break;
    case "import": toggleMore(false); $("#importFile").click(); break;
    case "revert": toggleMore(false); confirmRevert(); break;
    case "restoreBackup": {
      toggleMore(false);
      let b = null; try { b = JSON.parse(localStorage.getItem(DRAFT_KEY + "-backup")); } catch {}
      if (!b) { notice = "戻せる編集内容はありません。"; renderStatus(); break; }
      pendingImport = normalizeData(b);
      if (!pendingImport.decks.length) pendingImport.decks = DATA.decks;
      ["keepers", "info", "titles", "stamps", "skins"].forEach(k => { if (!(pendingImport[k] || []).length && (DATA[k] || []).length) pendingImport[k] = DATA[k]; });
      if (DATA.sen && !(b.sen && b.sen.rewards)) pendingImport.sen = DATA.sen;
      if (DATA.arena && !b.arena) pendingImport.arena = DATA.arena;
      openModal(`<div class="dialog" role="dialog"><h3>以前の編集内容に戻しますか？</h3>
        <p>今の内容は、以前このブラウザで編集していた内容（${pendingImport.cards.length}種）で置き換わります。古い形式のデータは、新しい形式（投入上限・レア度）に変換されます。</p>
        <div class="acts"><button type="button" class="btn" data-act="closeModal">やめる</button><button type="button" class="btn primary" data-act="importYes">戻す</button></div></div>`);
      break;
    }
    case "closeModal": closeModal(); break;
    case "cropOk": finishCrop(); break;
    case "revertYes": revert(); break;
    case "importYes": applyImport(); break;
    case "copyJson": copyJson(); break;
  }
}

function flushSave() {
  clearTimeout(saveTimer);
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...DATA, _exportedSnap: exportedSnap })); saveState = "ok"; }
  catch { saveState = "err"; }
  renderStatus();
}

/* ---------- 書き出し・読み込み ---------- */
function exportJSON() {
  const out = { version: (DATA.version || 0) + 1, updated: today(), config: DATA.config, packs: DATA.packs || [], decks: DATA.decks || [], serials: DATA.serials || [], news: DATA.news || [], mail: DATA.mail || [], login: DATA.login || [], picks: DATA.picks || [], quests: DATA.quests || [], daily: DATA.daily || [], beginner: DATA.beginner || [],
    // 店員・情報屋・称号・スタンプ（書き出しに入れ忘れると、公開したときに消えてしまう）
    keepers: DATA.keepers || [], info: DATA.info || [], titles: DATA.titles || [], stamps: DATA.stamps || [], skins: DATA.skins || [], sen: DATA.sen || { rewards: [], ban: [] }, arena: DATA.arena || undefined, tower: DATA.tower || undefined, cards: DATA.cards.map(exportCard) };
  return out;
}

/* 公開するときのカードの形（公開中との違いを比べるときも、この形で比べる） */
function exportCard(c) {
    const o = { id: c.id, name: c.name, world: c.world, type: c.type, cost: c.cost };
    if (c.type === "char") { o.atk = c.atk; o.hp = c.hp; }
    Object.assign(o, { glyph: c.glyph, limit: c.limit, rarity: c.rarity, keywords: c.type === "char" ? c.keywords : [], effects: c.effects });
    if (c.type === "char" && c.armor) o.armor = c.armor;
    if (c.token) o.token = true;
    if (c.boss) o.boss = true;
    if (c.shop && !c.boss && !c.token) { o.shop = true; if (+c.shopPrice > 0) o.shopPrice = Math.floor(+c.shopPrice); }
    if (c.pay) o.pay = c.pay;
    if (c.set) o.set = c.set;     // 弾（第1弾は書かない）
    if (c.gear) o.gear = c.gear;  // 歯車を使うカード
    if (c.shrink) o.shrink = c.shrink;   // 化かし（手札で小さくなる）
    if (c.grow) o.grow = c.grow;         // 妖気（手札で強くなる）
    if (c.req) o.req = c.req;            // 使える条件
    if (c.tribe) o.tribe = c.tribe;      // 種族（クラゲ・海獣など）
    if (c.aura) o.aura = c.aura;         // 場にいる間ずっと効く効果
    if (c.sway) o.sway = c.sway;         // 使ったときにランダムで中身が決まる魔法
    if (c.note) o.note = c.note;
    if (c.art) o.art = c.art;
    return o;
}

function doExport() {
  const out = exportJSON();
  const text = JSON.stringify(out, null, 1);
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = "game-data.json";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  DATA.version = out.version; DATA.updated = out.updated;
  exportedSnap = snap();
  flushSave();
  openModal(`<div class="dialog" role="dialog" aria-labelledby="exT">
    <h3 id="exT">game-data.json を書き出しました</h3>
    <p>この時点では、まだ遊ぶ人には反映されていません。次のどちらかで公開してください。</p>
    <ol>
      <li>GitHubのリポジトリを開き、「Add file」→「Upload files」で <code>game-data.json</code> を上書きアップロードして「Commit changes」を押す。1〜2分で反映されます。</li>
      <li>または、このファイルをClaudeとのチャットに添付して「反映して」と頼む。</li>
    </ol>
    <p class="hint">ダウンロードが始まらない場合は、内容をコピーして game-data.json として保存してください。</p>
    <div class="acts">
      <button type="button" class="btn" data-act="copyJson">内容をコピー</button>
      <button type="button" class="btn primary" data-act="closeModal">閉じる</button>
    </div>
  </div>`);
}

async function copyJson() {
  const text = JSON.stringify(exportJSON(), null, 1);
  try { await navigator.clipboard.writeText(text); toastIn("コピーしました"); }
  catch { toastIn("コピーできませんでした"); }
}
function toastIn(msg) {
  const d = $(".dialog .acts"); if (!d) return;
  let s = d.querySelector(".hint"); if (!s) { s = document.createElement("span"); s.className = "hint"; s.style.marginRight = "auto"; d.prepend(s); }
  s.textContent = msg;
}

let pendingImport = null;
function importFile(file) {
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const data = normalizeData(JSON.parse(r.result));
      if (!data.cards.length) throw new Error("カードが入っていません");
      pendingImport = data;
      openModal(`<div class="dialog" role="dialog" aria-labelledby="imT">
        <h3 id="imT">ファイルを読み込みますか？</h3>
        <p>「${esc(file.name)}」には ${data.cards.length}種のカードが入っています。今編集中の内容は、この読み込んだ内容で置き換わります。</p>
        <div class="acts">
          <button type="button" class="btn" data-act="closeModal">やめる</button>
          <button type="button" class="btn primary" data-act="importYes">読み込む</button>
        </div></div>`);
    } catch (err) {
      openModal(`<div class="dialog"><h3>読み込めませんでした</h3><p>カードデータのファイル（game-data.json）を選んでください。（${esc(err.message)}）</p>
        <div class="acts"><button type="button" class="btn primary" data-act="closeModal">閉じる</button></div></div>`);
    }
  };
  r.readAsText(file);
}
function applyImport() {
  if (!pendingImport) return;
  DATA = pendingImport; pendingImport = null;
  curId = DATA.cards[0] ? DATA.cards[0].id : null;
  closeModal(); saveDraft(); renderAll();
}

function confirmRevert() {
  openModal(`<div class="dialog" role="dialog" aria-labelledby="rvT">
    <h3 id="rvT">公開中のデータに戻しますか？</h3>
    <p>このブラウザで編集した内容をすべて捨てて、サイトに置いてある game-data.json の内容に戻します。元に戻せません。</p>
    <div class="acts">
      <button type="button" class="btn" data-act="closeModal">やめる</button>
      <button type="button" class="btn danger" data-act="revertYes">戻す</button>
    </div></div>`);
}
async function revert() {
  try {
    DATA = normalizeData(await fetchPublished());
    WsCards.setPublished(normalizeData(JSON.parse(JSON.stringify(DATA))));
    exportedSnap = snap();
    try { localStorage.removeItem(DRAFT_KEY); } catch {}
    curId = DATA.cards[0] ? DATA.cards[0].id : null;
    closeModal(); renderAll();
  } catch (e) {
    openModal(`<div class="dialog"><h3>戻せませんでした</h3><p>${esc(e.message)}</p>
      <div class="acts"><button type="button" class="btn primary" data-act="closeModal">閉じる</button></div></div>`);
  }
}

/* ---------- モーダル ---------- */
function openModal(html) { const m = $("#modal"); m.innerHTML = html; m.hidden = false; const b = m.querySelector(".btn.primary,.btn"); if (b) b.focus(); }
function closeModal() { $("#modal").hidden = true; $("#modal").innerHTML = ""; cropState = null; }
$("#modal").addEventListener("click", e => { if (e.target.id === "modal") closeModal(); });

/* ---------- イラストの切り抜き ---------- */
const OUT_W = 400, OUT_H = 560;
let cropState = null;

function openCrop(file) {
  if (!file) return;
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    cropState = { img, url, zoom: 1, x: 0, y: 0 };
    openModal(`<div class="dialog" role="dialog" aria-labelledby="crT">
      <h3 id="crT">イラストの位置を決める</h3>
      <p class="hint">ドラッグで位置を動かし、スライダーで拡大します。</p>
      <div class="crop-stage" id="cropStage"><canvas id="cropCv" width="${OUT_W}" height="${OUT_H}"></canvas><div class="crop-guide">ここに名前と数値が重なります</div></div>
      <div class="zoom"><span>拡大</span><input type="range" id="cropZoom" min="1" max="4" step="0.01" value="1" aria-label="拡大率"></div>
      <div class="acts">
        <button type="button" class="btn" data-act="closeModal">やめる</button>
        <button type="button" class="btn primary" data-act="cropOk">決定</button>
      </div></div>`);
    drawCrop();
    const stage = $("#cropStage");
    let start = null;
    stage.addEventListener("pointerdown", e => { start = { px: e.clientX, py: e.clientY, x: cropState.x, y: cropState.y }; stage.setPointerCapture(e.pointerId); });
    stage.addEventListener("pointermove", e => {
      if (!start || !cropState) return;
      const k = OUT_W / stage.clientWidth;
      cropState.x = start.x + (e.clientX - start.px) * k;
      cropState.y = start.y + (e.clientY - start.py) * k;
      drawCrop();
    });
    stage.addEventListener("pointerup", () => start = null);
    stage.addEventListener("wheel", e => {
      e.preventDefault();
      cropState.zoom = clampF(cropState.zoom * (e.deltaY < 0 ? 1.06 : 1 / 1.06), 1, 4);
      $("#cropZoom").value = cropState.zoom; drawCrop();
    }, { passive: false });
    $("#cropZoom").addEventListener("input", e => { cropState.zoom = +e.target.value; drawCrop(); });
  };
  img.onerror = () => openModal(`<div class="dialog"><h3>画像を開けませんでした</h3><p>PNG・JPEG・WebP などの画像ファイルを選んでください。</p>
    <div class="acts"><button type="button" class="btn primary" data-act="closeModal">閉じる</button></div></div>`);
  img.src = url;
}
function clampF(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

/* 画像をカードいっぱいに覆う大きさを基準に、拡大と位置ずれを反映して描く */
function cropGeom() {
  const { img, zoom } = cropState;
  const base = Math.max(OUT_W / img.width, OUT_H / img.height);
  const s = base * zoom, w = img.width * s, h = img.height * s;
  const maxX = (w - OUT_W) / 2, maxY = (h - OUT_H) / 2;
  cropState.x = clampF(cropState.x, -maxX, maxX);
  cropState.y = clampF(cropState.y, -maxY, maxY);
  return { w, h, dx: (OUT_W - w) / 2 + cropState.x, dy: (OUT_H - h) / 2 + cropState.y };
}
function drawCrop() {
  const cv = $("#cropCv"); if (!cv || !cropState) return;
  const ctx = cv.getContext("2d"), g = cropGeom();
  ctx.fillStyle = "#0d0f1c"; ctx.fillRect(0, 0, OUT_W, OUT_H);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(cropState.img, g.dx, g.dy, g.w, g.h);
}
function finishCrop() {
  if (!cropState) return;
  const cv = document.createElement("canvas"); cv.width = OUT_W; cv.height = OUT_H;
  const ctx = cv.getContext("2d"), g = cropGeom();
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(cropState.img, g.dx, g.dy, g.w, g.h);
  let url = cv.toDataURL("image/webp", 0.82);
  if (!url.startsWith("data:image/webp")) url = cv.toDataURL("image/jpeg", 0.85); // WebPに対応していないブラウザ
  URL.revokeObjectURL(cropState.url);
  curCard().art = url;
  closeModal(); changed(); renderEditor();
}

window.addEventListener("beforeunload", flushSave);
boot();
