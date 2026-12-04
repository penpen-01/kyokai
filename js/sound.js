/* =========================================================
   効果音（音声ファイルを使わず、その場で音を作る）
   スマホは画面に触れるまで音を出せないため、最初のタッチで準備する
   ========================================================= */

const SOUND_KEY = "kyokai-sound";

const Sound = {
  ctx: null,
  master: null,
  on: (() => { try { return localStorage.getItem(SOUND_KEY) !== "off"; } catch { return true; } })(),
  // マナーモード中も鳴らすか（オンにすると、iPhoneのロック画面に「再生中」の表示が出る）
  // 設定はなくした（2026-11-16）。全員オフ＝マナーモードでは鳴らない
  loud: (() => { try { localStorage.removeItem(SOUND_KEY + "-loud"); } catch {} return false; })(),
  sessionType() { return this.on && this.loud ? "playback" : "ambient"; },
  lastAt: {},

  unlock() {
    // iPhone：通常はゲームの効果音として扱う（マナーモードでは鳴らず、ロック画面に再生表示も出ない）
    try { if (navigator.audioSession) navigator.audioSession.type = this.sessionType(); } catch {}
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.35;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state !== "running") {
      try { this.ctx.resume(); } catch {}
      // iPhone は、指を離したタイミングで無音を1回鳴らすと音が出せるようになる
      try {
        const b = this.ctx.createBuffer(1, 1, 22050), s = this.ctx.createBufferSource();
        s.buffer = b; s.connect(this.ctx.destination); s.start(0);
      } catch {}
    }
  },
  toggle() {
    this.on = !this.on;
    try { localStorage.setItem(SOUND_KEY, this.on ? "on" : "off"); } catch {}
    try { if (navigator.audioSession) navigator.audioSession.type = this.sessionType(); } catch {}
    if (this.on) { this.unlock(); setTimeout(() => this.play("click"), 50); }
  },
  toggleLoud() {
    this.loud = !this.loud;
    try { localStorage.setItem(SOUND_KEY + "-loud", this.loud ? "on" : "off"); } catch {}
    try { if (navigator.audioSession) navigator.audioSession.type = this.sessionType(); } catch {}
  },

  tone(freq, start, dur, type = "sine", vol = 0.5, slideTo) {
    const c = this.ctx, t = c.currentTime + start;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  },
  noise(start, dur, vol = 0.4, freq = 1200) {
    const c = this.ctx, t = c.currentTime + start;
    const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = buf; f.type = "bandpass"; f.frequency.value = freq; f.Q.value = 0.8;
    g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t);
  },

  /* 帯域がずれていくノイズ（紙や袋が裂ける「シャッ」・風の「ヒュッ」） */
  sweep(start, dur, vol, f0, f1, q = 1, type = "bandpass") {
    const c = this.ctx, t = c.currentTime + start;
    const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) { const k = i / d.length; d[i] = (Math.random() * 2 - 1) * Math.min(1, k * 12) * (1 - k); }
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = buf; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.value = vol; src.connect(f); f.connect(g); g.connect(this.master); src.start(t);
  },
  play(name, level = 0) {
    if (!this.on) return;
    if (!this.ctx) { this.unlock(); if (!this.ctx) return; }
    if (this.ctx.state !== "running") {
      // まだ準備中なら、準備ができ次第鳴らす（すぐに鳴らせないときはあきらめる）
      const t0 = performance.now();
      try { this.ctx.resume().then(() => { if (performance.now() - t0 < 400 && this.ctx.state === "running") this.play(name, level); }).catch(() => {}); } catch {}
      return;
    }
    // 同じ音が一度にたくさん重ならないように
    const now = performance.now();
    if (now - (this.lastAt[name] || 0) < 60) return;
    this.lastAt[name] = now;
    try {
      switch (name) {
        case "click": this.tone(880, 0, 0.05, "triangle", 0.15); break;
        case "play": this.noise(0, 0.18, 0.25, 900); this.tone(330, 0, 0.18, "triangle", 0.3, 660); break;
        case "swing": this.noise(0, 0.16, 0.22, 1800); this.tone(520, 0, 0.14, "sine", 0.08, 260); break;
        case "hit": this.noise(0, 0.12, 0.5, 400); this.tone(140, 0, 0.14, "square", 0.18, 70); break;
        case "face": this.noise(0, 0.25, 0.6, 250); this.tone(110, 0, 0.3, "sawtooth", 0.22, 50); break;
        case "heal": [523, 659, 784].forEach((f, i) => this.tone(f, i * 0.06, 0.25, "sine", 0.25)); break;
        case "buff": this.tone(440, 0, 0.15, "triangle", 0.25, 880); break;
        case "wardUp": [660, 880, 1175, 1568].forEach((f, i) => this.tone(f, i * 0.05, 0.4, "sine", 0.16)); this.sweep(0, 0.45, 0.12, 1800, 6400, 4); break;   // 結界：澄んだ音が上へ重なる
        case "wardBreak": this.noise(0, 0.08, 0.5, 5200); for (let i = 0; i < 4; i++) this.sweep(0.02 + i * 0.03, 0.12, 0.28, 7000 - i * 700, 2600, 5); [1568, 1175, 880].forEach((f, i) => this.tone(f, 0.04 + i * 0.05, 0.3, "triangle", 0.14, f * 0.7)); break;   // ガラスが割れる
        case "destroy": this.noise(0, 0.35, 0.6, 180); this.tone(200, 0, 0.35, "sawtooth", 0.2, 40); break;
        case "turn": this.tone(587, 0, 0.18, "sine", 0.3); this.tone(880, 0.12, 0.25, "sine", 0.3); break;
        case "bell": {   // ターンが変わった「ゴーン」（12-04 オーナー：重厚な鐘。1回目は小さく軽かった → 低く・長く・響きを足した）。level 0＝自分の番・1＝相手の番（さらに低い）
          const c = this.ctx, t = c.currentTime, f = level ? 62 : 78;
          if (!this.bellVerb) {   // 響き（大きな石の聖堂のような残響）を一度だけ作る
            const len = Math.floor(c.sampleRate * 3.4), b = c.createBuffer(2, len, c.sampleRate);
            for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let k = 0; k < len; k++) d[k] = (Math.random() * 2 - 1) * Math.pow(1 - k / len, 2.4); }
            this.bellVerb = b;
          }
          const out = c.createGain(), comp = c.createDynamicsCompressor(), cv = c.createConvolver(), wet = c.createGain();
          out.gain.value = 0.9; comp.threshold.value = -14; comp.ratio.value = 4; cv.buffer = this.bellVerb; wet.gain.value = 0.5;
          out.connect(comp); comp.connect(this.master); comp.connect(cv); cv.connect(wet); wet.connect(this.master);
          const part = (k, v, d, type = "sine") => { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f * k;
            g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
            o.connect(g); g.connect(out); o.start(t); o.stop(t + d + 0.05); };
          // 鐘の倍音（ハム・基音・短三度・五度・ナミナル…）。少しずらした組でうなりを出す
          [[0.5, .5, 6], [0.504, .28, 6], [1, .55, 4.8], [1.005, .3, 4.6], [1.19, .36, 3.4], [1.5, .2, 2.8], [2, .38, 2.8], [2.012, .18, 2.6], [2.5, .14, 1.8], [2.66, .12, 1.6], [3, .12, 1.3], [4.08, .07, .8], [5.3, .04, .5]]
            .forEach(([k, v, d]) => part(k, v, d));
          // 打った瞬間の重い「ドン」
          const o = c.createOscillator(), g = c.createGain(); o.type = "triangle";
          o.frequency.setValueAtTime(f * 2, t); o.frequency.exponentialRampToValueAtTime(f * 0.5, t + 0.3);
          g.gain.setValueAtTime(0.8, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
          o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.45);
          this.noise(0, 0.05, 0.3, 700);
          break;
        }
        case "win": [523, 659, 784, 1047].forEach((f, i) => this.tone(f, i * 0.12, 0.35, "triangle", 0.3)); break;
        case "lose": [392, 349, 311, 262].forEach((f, i) => this.tone(f, i * 0.16, 0.4, "sine", 0.25)); break;
        case "open": this.noise(0, 0.4, 0.3, 2400); this.tone(220, 0, 0.4, "triangle", 0.2, 440); break;
        case "rip": {   // なぞっている途中の「ピリッ」：細かいノイズを3つ重ねて、銀の袋が裂ける感じ
          for (let i = 0; i < 3; i++) this.sweep(i * 0.018, 0.045 + Math.random() * 0.02, 0.22, 5200 + Math.random() * 1500, 3200, 3);
          break;
        }
        case "burst": {   // 開いた瞬間：「ビリッ」と裂ける→ふわっと風→きらっと鈴の音（level 1＝UR、2＝レジェンドの気配で豪華に）
          this.sweep(0, 0.16, 0.5, 6000, 2200, 1.4);
          this.sweep(0.06, 0.55, 0.16, 500, 3800, 0.7, "lowpass");
          this.tone(95, 0.02, 0.22, "sine", 0.35, 60);
          const notes = level >= 2 ? [0, 4, 7, 11, 14, 19, 24] : level >= 1 ? [0, 4, 7, 12, 16] : [0, 7, 12, 16];
          notes.forEach((st, i) => { const f = 1046 * Math.pow(2, st / 12); this.tone(f, 0.12 + i * 0.055, 0.5 + level * 0.25, "sine", 0.14); this.tone(f * 2, 0.12 + i * 0.055, 0.25, "triangle", 0.03); });
          if (level >= 1) { this.sweep(0.15, 1.1, 0.08, 7000, 11000, 2, "highpass"); this.tone(523, 0.15, 1.3, "sine", 0.1); this.tone(784, 0.15, 1.3, "sine", 0.08); }
          break;
        }
        case "creak": {   // 重い扉がきしむ「キィィ…」：ゆらぐ高めの音を細かくつなぐ＋低い木の響き
          let t = 0; for (let i = 0; i < 16; i++) { const f = 520 + Math.sin(i * 1.7) * 120 - i * 14, d = 0.07 + (i % 3) * 0.02; this.tone(f, t, d + 0.03, "sawtooth", 0.045, f * 0.93); t += d; }
          this.tone(70, 0, 1.6, "triangle", 0.18, 52); this.noise(0.05, 1.4, 0.07, 500);
          break;
        }
        case "deckPick": this.tone(587, 0, 0.09, "triangle", 0.16); this.tone(880, 0.075, 0.16, "triangle", 0.15); this.tone(440, 0.075, 0.18, "sine", 0.08); break;   // 使うデッキを決めた（レ→ラの短いチャイム。12-04）
        case "cardIn": this.sweep(0, 0.085, 0.42, 6800, 2600, 1.1); break;   // デッキに入れる「シュッ」：抜く音と同じく下がる流れで、少し高く（12-03 夕方：上がる音は変に聞こえた）
        case "cardOut": this.sweep(0, 0.085, 0.42, 4600, 1300, 1.1); break;   // デッキから抜く「シュッ」（低い方へ）
        case "flip": this.noise(0, 0.08, 0.3, 3000); this.tone(660, 0, 0.08, "triangle", 0.15); break;
        case "go": {   // 「BATTLE START」：低い衝撃＋風が吹き抜ける＋金管の和音
          this.noise(0, 0.22, 0.55, 260); this.tone(98, 0, 0.55, "sawtooth", 0.22, 46);
          this.sweep(0, 0.45, 0.3, 300, 5200, 0.8);
          [392, 523, 659, 784].forEach((f, i) => { this.tone(f, 0.04 + i * 0.015, 0.7, "triangle", 0.13); this.tone(f * 2, 0.04 + i * 0.015, 0.35, "sine", 0.04); });
          break;
        }
        case "press": {   // 大事なボタンを押した「ガッ」：短い低音＋金属の響き
          this.tone(170, 0, 0.1, "square", 0.13, 80); this.noise(0, 0.07, 0.3, 1800);
          this.tone(1318, 0.02, 0.16, "sine", 0.1); this.tone(1976, 0.03, 0.12, "sine", 0.05);
          break;
        }
        case "rare": {
          // レア度が高いほど高く、長く
          const base = 523 * Math.pow(1.12, level);
          [0, 4, 7, 12, 16].slice(0, 2 + level).forEach((st, i) => this.tone(base * Math.pow(2, st / 12), i * 0.08, 0.5, "sine", 0.28));
          this.noise(0, 0.5, 0.2, 5000);
          break;
        }
      }
    } catch (e) { /* 音が出せない環境では何もしない */ }
  }
};

// スマホでは「指を離したとき」でないと音の準備ができないため、複数の合図で準備する
["pointerdown", "pointerup", "touchstart", "touchend", "click", "keydown"].forEach(ev => document.addEventListener(ev, () => { if (Sound.on) Sound.unlock(); }, { passive: true, capture: true }));

/* ボタンを押したときの音（独自の音があるものは除く） */
const SILENT_ACTS = new Set(["soundLoud", "packOpen", "packFlip", "packFlipAll", "deckTapAdd", "deckTapDec", "deckInc", "deckDec", "sound", "soundTest", "noop"]);
document.addEventListener("click", e => {
  const b = e.target.closest("button, .btn, [data-act]");
  if (!b || b.disabled) return;
  if (b.dataset && SILENT_ACTS.has(b.dataset.act)) return;
  if (e.target.closest("#app .card")) return; // 盤面のカードは対戦の音に任せる
  Sound.play("click");
}, true);

/* 音の設定とテスト（鳴らないときに状態を確認するため） */
Sound.diag = function () {
  const AC = window.AudioContext || window.webkitAudioContext;
  const standalone = window.navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  return [
    `音の機能：${AC ? "あり" : "なし"}`,
    `状態：${this.ctx ? { running: "再生できる", suspended: "停止中（タップ待ち）", interrupted: "中断中（他のアプリが音を使用中）", closed: "終了" }[this.ctx.state] || this.ctx.state : "未準備"}`,
    `マナーモード中の再生：${navigator.audioSession ? (navigator.audioSession.type === "playback" ? "鳴らす" : "鳴らさない") : "この端末は設定できません（マナーモード中は鳴りません）"}`,
    `起動方法：${standalone ? "ホーム画面のアイコン" : "ブラウザ"}`,
    `音量の設定：${this.on ? "オン" : "オフ"}`
  ];
};
/* 音の設定：「効果音」「BGM」「曲を聞く」「鳴らないとき」の4つに分ける */
Sound.showPanel = function () {
  const sw = (act, on, label, sub) => `<div class="snd-row"><span>${label}${sub ? `<small>${sub}</small>` : ""}</span>
    <button type="button" class="snd-sw ${on ? "on" : ""}" role="switch" aria-checked="${on}" aria-label="${label}" data-act="${act}"><i></i></button></div>`;
  const B = typeof BgmSet !== "undefined";
  const pick = (label, act, cur, opts) => `<div class="bgm-pick"><span>${label}</span><div role="group" aria-label="${label}">${opts.map(([v, l]) => `<button type="button" data-act="${act}" data-v="${v}" aria-pressed="${cur === v}">${l}</button>`).join("")}</div></div>`;
  const groups = [["place", "場所の曲"], ["battle", "対戦の曲"], ["boss", "ボスの曲"]];
  const short = n => n.replace(/^対戦\d/, "").replace(/[「」]/g, "");
  openOverlay(`<div class="panel snd-panel">
    <div class="topbar"><button type="button" class="btn sm" data-act="back">← 戻る</button><b>音の設定</b></div>
    <section class="snd-card">
      <h3>効果音</h3>
      ${sw("sound", this.on, "効果音", this.on ? "" : "オフにすると BGM も止まります")}
      <div class="snd-row"><span>テスト音</span><button type="button" class="btn sm" data-act="soundTest">鳴らす</button></div>

    </section>
    ${B ? `<section class="snd-card">
      <h3>BGM</h3>
      ${sw("bgmToggle", BgmSet.on, "BGM")}
      <label class="snd-row bgm-vol"><span>音量</span><input type="range" id="bgm-vol" min="0" max="1" step="0.05" value="${Bgm.volume}"></label>
      ${pick("ホームの曲", "bgmHome", BgmSet.home, [["home", "ホーム"], ["title", "起動画面"]])}
      ${pick("対戦の曲", "bgmBattle", BgmSet.battle, [...BgmSet.BATTLES.map(id => [id, short(Bgm.TRACKS[id].name)]), ["random", "おまかせ"]])}
      <p class="snd-note">「おまかせ」は対戦ごとに3曲から選びます。</p>
    </section>
    <details class="snd-card" id="snd-list" ${this.listOpen ? "open" : ""}>
      <summary>曲を聞く<small>${Object.keys(Bgm.TRACKS).length}曲</small></summary>
      ${groups.map(([g, gl]) => `<h4>${gl}</h4><div class="bgm-list">${Object.entries(Bgm.TRACKS).filter(([, t]) => t.group === g).map(([id, t]) => `<button type="button" data-act="bgmPreview" data-v="${id}" aria-pressed="${BgmSet.preview === id}"><i aria-hidden="true">${BgmSet.preview === id ? "■" : "▶"}</i>${esc(t.name)}</button>`).join("")}</div>`).join("")}
      <p class="snd-note">この画面を閉じると、いつもの曲に戻ります。</p>
    </details>` : ""}
    <details class="snd-card">
      <summary>音が鳴らないとき</summary>
      <ul class="diag">${this.diag().map(x => `<li>${esc(x)}</li>`).join("")}</ul>
      <p class="snd-note">テスト音が聞こえないときは、本体の音量ボタンで音量を上げて、もう一度押してください。それでも鳴らないときは、この画面のスクリーンショットを送ってください。</p>
    </details>
  </div>`, null, true);
};
document.addEventListener("toggle", e => { if (e.target && e.target.id === "snd-list") Sound.listOpen = e.target.open; }, true);

/* アプリを閉じた・裏に回したときは音を止める（ロック画面に再生表示が残らないように） */
document.addEventListener("visibilitychange", () => {
  if (!Sound.ctx) return;
  try { document.hidden ? Sound.ctx.suspend() : (Sound.on && Sound.ctx.resume()); } catch {}
});

document.addEventListener("input", e => { if (e.target && e.target.id === "bgm-vol" && typeof Bgm !== "undefined") Bgm.setVolume(+e.target.value); });
