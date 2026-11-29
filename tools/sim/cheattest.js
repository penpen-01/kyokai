// 召喚歌で出したキャラの対象の選び方（手札から出したときと同じ）の確認。サーバー不要：node tools/sim/cheattest.js
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path'); const ROOT = path.resolve(__dirname, '../..');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.route('http://kyokai.local/**', r => { const u = new URL(r.request().url()); const f = path.join(ROOT, decodeURIComponent(u.pathname)); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.fulfill({ status: 404, body: '' }); const e = path.extname(f); r.fulfill({ status: 200, contentType: { '.js': 'application/javascript', '.html': 'text/html', '.json': 'application/json', '.css': 'text/css' }[e] || 'application/octet-stream', body: fs.readFileSync(f) }); });
  await p.route(/^(?!http:\/\/kyokai\.local)/, r => r.abort());
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://kyokai.local/index.html?draft'); await p.waitForFunction(() => typeof CARDS !== 'undefined' && CARDS.length > 0);
  const R = await p.evaluate(() => {
    const out = [], ok = (n, c, i) => out.push((c ? 'OK   ' : 'FAIL ') + n + (i !== undefined ? '  ' + JSON.stringify(i) : ''));
    const filler = Object.fromEntries(['squire', 'st-recruit', 'pegasus', 'archer', 'st-golem'].map(id => [id, 6]));
    Account.status = 'ready'; Account.data = Account.fix({ gold: 5 }); Account.data.tut = 1; Account.save = () => {}; Account.saveNow = () => {};
    const setup = enemy => { startBattle({ kind: 'practice', level: 'normal', mine: { name: 'a', cards: filler }, opp: { name: 'b', cards: filler }, streak: false, practice: true });
      S.phase = 'play'; S.turn = ME; S.over = false; const me = S.players[ME], en = S.players[OP]; me.maxE = 5; me.e = 5; me.hand = ['m3-shoukan', 'm3-ketos']; me.field = []; en.field = [];
      enemy.forEach(([id, o]) => { const u = addUnit(OP, id); u.born = 0; Object.assign(u, o || {}); }); };
    const cast = () => { playCard(ME, 0, {}); resolvePick(ME, [0]); };
    // 隠密しかいない：選ぶ画面なし・破壊されない
    setup([['squire', { kws: ['stealth'] }]]); cast(); ok('隠密しかいない：選ぶ画面なし・破壊しない', !S.cheatT && S.players[OP].field.length === 1, [!!S.cheatT, S.players[OP].field.map(u => u.id)]);
    // 1体だけ：選ぶ画面なしで破壊
    setup([['squire']]); cast(); ok('1体だけ：選ぶ画面なしで破壊', !S.cheatT && S.players[OP].field.length === 0);
    // 隠密＋普通の1体：選べるのは1体なので、そのまま普通のほうを破壊
    setup([['garm', { kws: ['stealth'] }], ['squire']]); cast(); ok('隠密＋1体：普通のほうを破壊', !S.cheatT && S.players[OP].field.map(u => u.id).join() === 'garm', S.players[OP].field.map(u => u.id));
    // 2体以上：選ぶ画面。おまかせは受け付けない（画面にボタンがない）・選んだ相手を破壊
    setup([['squire'], ['garm']]); cast(); ok('2体：選ぶ画面', !!S.cheatT); render(); CheatPick.after(); ok('おまかせのボタンがない', !document.querySelector('[data-act="cheatAuto"]'));
    const g = S.players[OP].field.find(u => u.id === 'garm'); resolveCheatT(ME, g.uid); ok('選んだ相手を破壊', S.players[OP].field.map(u => u.id).join() === 'squire' && !S.cheatT);
    return out;
  });
  R.forEach(x => console.log(x)); if (errs.length) console.log('PAGE ERRORS', [...new Set(errs)].slice(0, 5));
  await b.close();
})();
