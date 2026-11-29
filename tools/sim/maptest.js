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
    const base = () => { startBattle({ kind: 'practice', level: 'normal', mine: { name: 'a', cards: filler }, opp: { name: 'b', cards: filler }, streak: false, practice: true });
      S.phase = 'play'; S.turn = ME; S.over = false; const me = S.players[ME]; me.maxE = 9; me.e = 9; me.field = []; S.players[OP].field = []; return me; };
    let me = base(); me.hand = ['tk-s-map']; me.deck = ['squire', 'garm', 'st-golem', 'bolt', 'm3-leviathan', 'archer']; playCard(ME, 0, {});
    ok('地図：一番重いキャラ', me.hand.includes('m3-leviathan'), me.hand);
    ok('地図テキスト', cardText(DEF['tk-s-map']), cardText(DEF['tk-s-map']));
    me = base(); me.hand = ['f3-barba']; playCard(ME, 0, {}); ok('バルバ登場で宝箱', me.hand.filter(x => x === 'f3-takarabako').length === 1, me.hand);
    me.hand = []; S.players[ME].field.forEach(u => u.born = 0); startTurn(ME, true); ok('ターン開始でも宝箱(コスト0)', me.hand.join() === 'f3-takarabako' && effCost(ME, DEF['f3-takarabako'], 0) === 0, [me.hand, effCost(ME, DEF['f3-takarabako'], 0)]);
    ok('バルバテキスト', cardText(DEF['f3-barba']), cardText(DEF['f3-barba']));
    return out;
  });
  R.forEach(x => console.log(x)); if (errs.length) console.log('PAGE ERRORS', [...new Set(errs)].slice(0, 5));
  await b.close();
})();
