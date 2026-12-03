/* =========================================================
   カード工房：ページの切り替え・設定を探す・見出しの折りたたみ（2026-12-04 作り直し）
   ・ページは仕事ごとに11個（WS_PAGES）。前の「報酬・CPU・シーズン」は、報酬・お店／配布・お知らせ／遊びの設定／見た目の品／運営 に分けた
   ・上の「設定・カードを探す」：設定の名前・見出し・カードの名前から探して、その場所へ飛ぶ
   ・カード・検証以外のページは、見出し（.fgroup の .gl）を押すと開く・閉じる。開いた見出しは覚えておく
   editor.js の showTab・select・mobileEdit・DATA を使う
   ========================================================= */

const WS_PAGES = [
  ["cards", "カード", "#tab-cards"], ["decks", "デッキ", "#pg-decks"], ["packs", "パック", "#pg-packs"],
  ["shop", "報酬・お店", "#pg-shop"], ["dist", "配布・お知らせ", "#pg-dist"], ["play", "遊びの設定", "#pg-play"],
  ["looks", "見た目の品", "#pg-looks"], ["quests", "クエスト", "#pg-quests"], ["rules", "ルール", "#pg-rules"],
  ["sim", "検証", "#pg-sim"], ["ops", "運営", "#pg-ops"]
];
const WS_ALIAS = { eco: "shop" };          // 前の名前で呼ばれたとき
const WS_NOFOLD = ["cards", "sim"];        // 見出しを折りたたまないページ
const WS_OPEN_KEY = "kyokai-ws-open", WS_PAGE_KEY = "kyokai-ws-page";

const WsNav = {
  page: "cards",
  open: new Set(),
  hits: [],

  start() {
    try { (JSON.parse(localStorage.getItem(WS_OPEN_KEY)) || []).forEach(k => this.open.add(k)); } catch (e) {}
    // 探せるように、開いたときだけ描くページも先に描いておく
    try { Admin.renderQuests(); } catch (e) { console.error(e); }
    try { WDecks.render(); } catch (e) { console.error(e); }
    const mo = new MutationObserver(() => { if (!this.foldReq) this.foldReq = requestAnimationFrame(() => { this.foldReq = 0; this.fold(); }); });
    mo.observe($("#main"), { childList: true, subtree: true });
    let last = null; try { last = localStorage.getItem(WS_PAGE_KEY); } catch (e) {}
    showTab(last && WS_PAGES.some(p => p[0] === last) ? last : "cards");
    window.addEventListener("scroll", () => { const u = $("#wsUp"); if (u) u.hidden = window.scrollY < 700; }, { passive: true });
  },

  shown(name) {
    this.page = name;
    try { localStorage.setItem(WS_PAGE_KEY, name); } catch (e) {}
    $("#wsFold").hidden = WS_NOFOLD.includes(name);
    this.fold();
  },

  /* 見出しの開け閉め */
  key(page, h) { return page + ":" + h.textContent.replace(/\s+/g, " ").trim().slice(0, 40); },
  groups(page) {
    const sec = this.secOf(page); if (!sec || WS_NOFOLD.includes(page)) return [];
    return [...sec.querySelectorAll(".fgroup")].filter(g => !g.closest(".wd-wrap") && g.firstElementChild && g.firstElementChild.classList.contains("gl"));
  },
  secOf(page) { const p = WS_PAGES.find(x => x[0] === page); return p ? $(p[2]) : null; },
  fold() {
    WS_PAGES.forEach(([page]) => {
      this.groups(page).forEach(g => {
        const h = g.firstElementChild, k = this.key(page, h), on = this.open.has(k);
        h.dataset.fk = k; h.setAttribute("role", "button"); h.tabIndex = 0;
        if (h.getAttribute("aria-expanded") !== String(on)) h.setAttribute("aria-expanded", String(on));
        if (g.classList.contains("fold") === on) g.classList.toggle("fold", !on);
      });
      // 見出しのない箱（称号・スタンプ・店員の1つずつの欄など）は、すぐ前の見出しといっしょに開け閉めする
      const sec = this.secOf(page); if (!sec || WS_NOFOLD.includes(page)) return;
      sec.querySelectorAll(":scope > div, :scope > div > .danger-zone").forEach(slot => {
        let shut = false;
        [...slot.children].forEach(el => {
          if (!el.classList.contains("fgroup")) return;
          const h = el.firstElementChild;
          if (h && h.classList.contains("gl") && h.dataset.fk) { shut = el.classList.contains("fold"); return; }
          if (el.classList.contains("fold-hide") !== shut) el.classList.toggle("fold-hide", shut);
        });
      });
    });
  },
  saveOpen() { try { localStorage.setItem(WS_OPEN_KEY, JSON.stringify([...this.open])); } catch (e) {} },
  toggle(h) { const k = h.dataset.fk; if (this.open.has(k)) this.open.delete(k); else this.open.add(k); this.saveOpen(); this.fold(); },
  setAll(on) { this.groups(this.page).forEach(g => { const k = this.key(this.page, g.firstElementChild); if (on) this.open.add(k); else this.open.delete(k); }); this.saveOpen(); this.fold(); },

  /* 設定・カードを探す */
  index() {
    const out = [], clean = el => { const c = el.cloneNode(true); c.querySelectorAll("small,.hint,button,select,input").forEach(x => x.remove()); return c.textContent.replace(/\s+/g, " ").trim(); };
    WS_PAGES.forEach(([page, label, sel]) => {
      const sec = $(sel); if (!sec) return;
      out.push({ kind: "page", page, text: label, where: "ページ" });
      if (page === "cards" || page === "sim") return;
      sec.querySelectorAll(".fgroup").forEach(g => {
        if (g.closest(".wd-wrap")) return;
        const h = g.firstElementChild && g.firstElementChild.classList.contains("gl") ? g.firstElementChild : null;
        const head = h ? clean(h) : "";
        if (h) out.push({ kind: "group", page, head, text: head, where: label });
        g.querySelectorAll("label[for^='f-cfg-']").forEach(l => out.push({ kind: "item", page, head, id: l.htmlFor, text: clean(l), where: label + (head ? " › " + head : "") }));
        g.querySelectorAll("label.check b").forEach(b => out.push({ kind: "item", page, head, text: clean(b), el: b, where: label + (head ? " › " + head : "") }));
      });
    });
    (DATA.cards || []).forEach(c => out.push({ kind: "card", page: "cards", id: c.id, text: c.name, where: `カード › ${setName(c.set)}・コスト${c.cost}${c.token ? "・トークン" : ""}` }));
    return out;
  },
  find(q) {
    const box = $("#wsFindList");
    q = (q || "").trim();
    if (!q) { box.hidden = true; box.innerHTML = ""; this.hits = []; return; }
    const all = this.index().filter(x => textHas(x.text, q) || (x.kind === "card" && textHas(cardText(DATA.cards.find(c => c.id === x.id) || {}), q) && q.length >= 2));
    const rank = { page: 0, group: 1, item: 2, card: 3 };
    all.sort((a, b) => rank[a.kind] - rank[b.kind]);
    this.hits = all.slice(0, 40);
    box.innerHTML = this.hits.length
      ? this.hits.map((x, i) => `<button type="button" role="option" data-act="wsGo" data-i="${i}"><b>${esc(x.text)}</b><small>${esc(x.where)}</small></button>`).join("") + (all.length > 40 ? `<p class="hint">ほかに ${all.length - 40} 件。言葉を足して絞ってください</p>` : "")
      : `<p class="hint">見つかりませんでした</p>`;
    box.hidden = false;
  },
  go(x) {
    $("#wsFindList").hidden = true;
    if (x.kind === "card") {
      showTab("cards");
      if (typeof filter !== "undefined") { filter = "all"; setFilter = "all"; search = ""; const s = $("#cardSearch"); if (s) s.value = ""; $$("[data-filter]").forEach(b => b.setAttribute("aria-pressed", b.dataset.filter === "all")); $$("[data-setf]").forEach(b => b.setAttribute("aria-pressed", b.dataset.setf === "all")); renderSummary(); renderList(); }
      select(x.id);
      return;
    }
    showTab(x.page);
    if (x.head) { this.open.add(x.page + ":" + x.head.slice(0, 40)); this.saveOpen(); }
    this.fold();
    requestAnimationFrame(() => {
      const sec = this.secOf(x.page);
      let el = null;
      if (x.id) el = document.getElementById(x.id);
      if (!el && x.head) el = [...sec.querySelectorAll(".fgroup > .gl:first-child")].find(h => h.dataset.fk === x.page + ":" + x.head.slice(0, 40)) || null;
      if (!el && x.kind === "item") el = [...sec.querySelectorAll("label.check b")].find(b => b.textContent.replace(/\s+/g, " ").trim() === x.text) || null;
      if (!el) return;
      const box = el.closest(".item") || el.closest("label") || el;
      box.scrollIntoView({ block: "center" });
      box.classList.remove("ws-hit"); void box.offsetWidth; box.classList.add("ws-hit");
      setTimeout(() => box.classList.remove("ws-hit"), 1800);
    });
  },

  act(name, el) {
    switch (name) {
      case "wsGo": { const x = this.hits[+el.dataset.i]; if (x) { $("#wsFind").value = ""; this.go(x); } return true; }
      case "wsOpenAll": this.setAll(true); return true;
      case "wsCloseAll": this.setAll(false); return true;
      case "wsUp": window.scrollTo({ top: 0, behavior: "smooth" }); return true;
    }
    return false;
  }
};

/* 見出しを押す（中のボタンや入力欄を押したときは開け閉めしない） */
document.addEventListener("click", e => {
  const h = e.target.closest(".fgroup > .gl[data-fk]");
  if (!h || e.target.closest("button,input,select,textarea,a,label")) return;
  e.stopPropagation(); WsNav.toggle(h);
}, true);
document.addEventListener("keydown", e => {
  const h = e.target.closest && e.target.closest(".fgroup > .gl[data-fk]");
  if (h && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); WsNav.toggle(h); }
  if (e.target.id === "wsFind" && e.key === "Escape") { e.target.value = ""; WsNav.find(""); }
  if (e.target.id === "wsFind" && e.key === "Enter" && WsNav.hits[0]) { e.preventDefault(); const x = WsNav.hits[0]; e.target.value = ""; WsNav.go(x); }
});
document.addEventListener("input", e => { if (e.target.id === "wsFind") WsNav.find(e.target.value); });
document.addEventListener("click", e => { if (!e.target.closest(".wsfind")) { const b = $("#wsFindList"); if (b) b.hidden = true; } });
