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
    const setup = gy => { startBattle({ kind: 'practice', level: 'normal', mine: { name: 'a', cards: filler }, opp: { name: 'b', cards: filler }, streak: false, practice: true });
      S.phase = 'play'; S.turn = ME; S.over = false; const me = S.players[ME], en = S.players[OP]; me.maxE = 5; me.e = 5; me.hand = ['x3-hamasouji']; me.field = []; en.field = []; en.gy = gy.slice(); };
    setup([]); const d0 = S.players[OP].deck.length; playCard(ME, 0, {}); ok('墓地0：選ぶ画面なし・出せる', !S.pick && S.players[ME].field.length === 1 && S.players[OP].deck.length === d0);
    setup(['squire', 'archer', 'garm', 'pegasus']); const d1 = S.players[OP].deck.length; playCard(ME, 0, {}); ok('選ぶ画面', S.pick && S.pick.kind === 'gyBack' && S.pick.max === 3);
    render(); Pick.after(); Pick.toggle(0); Pick.toggle(1); Pick.toggle(2); Pick.toggle(3); ok('4枚目は選べない', Pick.sel.length === 3, Pick.sel);
    ok('見出し', /山札に戻すカードを3枚まで/.test(Pick.el.innerText) && /戻さない|これで決定/.test(Pick.el.innerText), Pick.el.innerText.slice(0,80));
    resolvePick(ME, [0, 2]); const en = S.players[OP]; ok('2枚戻る', !S.pick && en.gy.join() === 'archer,pegasus' && en.deck.length === d1 + 2 && en.deck.includes('garm'), [en.gy, en.deck.length - d1]);
    // CPU：亡霊・重いの優先
    const gh = CARDS.filter(c => c.type === 'char' && (c.keywords || []).includes('ghost')).map(c => c.id).slice(0, 2);
    setup(['squire', gh[0], 'archer', gh[1], 'st-golem']); S.pick = null; const P0 = { pi: ME, kind: 'gyBack', ids: S.players[OP].gy.slice(), max: 3 }; S.pick = P0;
    const best = pickBest(ME).map(i => P0.ids[i]); ok('CPUは亡霊を優先', gh.every(g => best.includes(g)), best); S.pick = null;
    ok('テキスト', cardText(DEF['x3-hamasouji']).includes('山札に戻す'), cardText(DEF['x3-hamasouji']));
    return out;
  });
  R.forEach(x => console.log(x)); if (errs.length) console.log('PAGE ERRORS', [...new Set(errs)].slice(0, 5));
  await b.close();
})();
