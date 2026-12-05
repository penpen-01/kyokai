// CPU デッキの強さの並び（開発用。11-30）
// node tools/sim/ladder.js 組あたり試合数 [前のカード.json] [出力.json]
// 初級〜超級・開放戦・極級の CPU デッキを、上級・開放戦・超級の14デッキと戦わせる（両方とも上級の考え方なので、デッキの強さだけを比べる）。
// 前のカード.json（カードの配列）を渡すと、そのカードに差し替え、押し出しもなし（PUSH_OUT=0）で測る＝調整前の世界。サーバーは要らない
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const [,, nStr, oldFile, outFile] = process.argv;
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.webmanifest': 'application/json' };
(async () => {
  const old = oldFile && oldFile !== '-' ? JSON.parse(fs.readFileSync(oldFile, 'utf8')) : null;
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.route('http://kyokai.local/**', r => {
    const u = new URL(r.request().url()); const f = path.join(ROOT, decodeURIComponent(u.pathname));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.fulfill({ status: 404, body: '' });
    r.fulfill({ status: 200, contentType: MIME[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
  });
  await p.route(/^(?!http:\/\/kyokai\.local)/, r => r.abort());
  await p.goto('http://kyokai.local/index.html?draft');
  await p.waitForFunction(() => typeof CARDS !== 'undefined' && CARDS.length > 0);
  await p.addScriptTag({ content: fs.readFileSync(ROOT + '/tools/sim/harness.js', 'utf8') });
  const out = await p.evaluate(([n, old, process_ONLY]) => {
    if (old) { CONFIG.PUSH_OUT = 0; normalizeData({ cards: old }).cards.forEach(c => { const cur = DEF[c.id]; if (!cur) return; const art = cur.art; Object.keys(cur).forEach(k => delete cur[k]); Object.assign(cur, c, { art }); }); }
    else CONFIG.PUSH_OUT = 1;
    const ORDER = ['easy', 'normal', 'hard', 'gate', 'ex', 'kyoku'];
    const ONLY = (process_ONLY || '').split(',').filter(Boolean); const decks = PRESETS.filter(d => ORDER.includes(d.level) && (!ONLY.length || ONLY.includes(d.id))).sort((a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level));
    const pool = PRESETS.filter(d => ['hard', 'gate', 'ex'].includes(d.level));
    const res = [];
    for (const d of decks) {
      let w = 0, t = 0;
      for (const o of pool) for (let g = 0; g < n; g++) { let s; try { s = SimDev.game(d, o, 'hard'); } catch (e) { continue; } t++; if (s.winner === 0) w++; }
      res.push({ id: d.id, level: d.level, name: d.name, win: Math.round(100 * w / t), games: t });
    }
    return res;
  }, [+nStr || 10, old, process.env.ONLY || '']);
  console.log(out.map(x => `${x.level}\t${x.win}%\t${x.name}`).join('\n'));
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
  await b.close();
})();
