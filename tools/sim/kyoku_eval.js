// 極級の候補デッキの勝率（開発用。11-30）
// node tools/sim/kyoku_eval.js 組あたり試合数 コード一覧.txt [何番目だけ（1始まり、カンマ区切り）] [出力.json]
// 候補デッキ（デッキコード）を、上級・開放戦・超級の CPU デッキと、上級の考え方どうしで戦わせる（先後はランダム）。サーバーは要らない
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const [,, nStr, codeFile, only, outFile] = process.argv;
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.webmanifest': 'application/json' };
(async () => {
  const codes = fs.readFileSync(codeFile, 'utf8').split(/\s+/).filter(x => x.startsWith('KYK2:'));
  const pick = only ? only.split(',').map(x => +x - 1) : codes.map((_, i) => i);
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
  if (process.env.EVAL) await p.evaluate(process.env.EVAL);   // 例：EVAL='DEF["b-k-glutton"].effects[0].n=9'
  const out = await p.evaluate(([n, codes, pick]) => {
    CONFIG.PUSH_OUT = 1;
    const cands = pick.map(i => ({ i: i + 1, ...codeToDeck(codes[i]) }));
    const opps = PRESETS.filter(d => ['hard', 'gate', 'ex'].includes(d.level));
    const res = {};
    for (const c of cands) {
      const r = res[`${c.i} ${c.name}`] = { w: 0, l: 0, d: 0, by: {} };
      for (const o of opps) {
        const k = `${o.level}:${o.name}`, x = r.by[k] = [0, 0];
        for (let g = 0; g < n; g++) {
          let s; try { s = SimDev.game({ name: c.name, cards: c.cards }, o, 'hard'); } catch (e) { continue; }
          x[1]++;
          if (s.winner === 0) { r.w++; x[0]++; } else if (s.winner === 1) r.l++; else r.d++;
        }
      }
    }
    return { opps: opps.length, res };
  }, [+nStr || 10, codes, pick]);
  const lines = Object.entries(out.res).map(([k, r]) => { const t = r.w + r.l + r.d, lv = {};
    Object.entries(r.by).forEach(([kk, [w, n]]) => { const L = kk.split(':')[0]; lv[L] = lv[L] || [0, 0]; lv[L][0] += w; lv[L][1] += n; });
    return `${k}: ${(100 * r.w / t).toFixed(0)}%（${r.w}勝${r.l}敗${r.d}分）  ` + Object.entries(lv).map(([L, [w, n]]) => `${L} ${(100 * w / n).toFixed(0)}%`).join(' / '); });
  console.log(lines.join('\n'));
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
  await b.close();
})();
