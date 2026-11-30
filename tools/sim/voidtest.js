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
      S.phase = 'play'; S.turn = ME; S.over = false; const me = S.players[ME]; me.maxE = 10; me.e = 10; me.field = []; S.players[OP].field = []; return me; };
    let me = base(); const A = addUnit(ME, 'squire'), O = addUnit(ME, 'x3-orca'); cleanup(); const a0 = A.atk;
    banishUnit(ME, O); cleanup(); ok('オルカが亜空間：味方の攻撃+1が消える', A.atk === a0 - 1, [a0, A.atk]);
    returnFromVoid(ME); cleanup(); ok('戻ると+1が戻る', A.atk === a0, A.atk);
    me = base(); const N = addUnit(ME, 'x3-lux'), R = addUnit(ME, 'x3-iruka'); cleanup(); const h0 = R.maxHp; banishUnit(ME, N); cleanup(); ok('ルクスが亜空間：HP+1が消える', R.maxHp === h0 - 1, [h0, R.maxHp]);
    me = base(); const Oc = addUnit(ME, 'f3-octa'); const c0 = effCost(ME, DEF['bolt'], -1); banishUnit(ME, Oc); const c1 = effCost(ME, DEF['bolt'], -1); ok('オクタが亜空間：魔法のコスト軽減なし', c1 === c0 + 2, [c0, c1]);
    me = base(); const B = addUnit(ME, 'squire'), O2 = addUnit(ME, 'x3-orca'); cleanup(); banishUnit(ME, B); O2.hp = 0; destroyUnit && destroyUnit(O2); cleanup(); returnFromVoid(ME); cleanup(); ok('亜空間の間にオルカが倒れた：戻ったとき+1なし', B.atk === DEF['squire'].atk, B.atk);
    me = base(); me.gy = ['tk-funa', 'squire']; me.hand = ['x3-haizai']; playCard(ME, 0, {}); ok('廃材あさり：船幽霊は選べない', !S.pick ? me.hand.includes('squire') : !S.pick.ids.includes('tk-funa'), S.pick && S.pick.ids); S.pick = null;
    me = base(); me.gy = ['x3-senkan']; me.hand = ['m3-touro']; playCard(ME, 0, {}); if (S.pick) resolvePick(ME, [0]); ok('灯籠で幽霊戦艦（7）', me.field.some(u => u.id === 'x3-senkan'), me.field.map(u => u.id));
    me = base(); me.gy = ['x3-senkan']; me.hand = ['x3-rusty']; playCard(ME, 0, {}); if (S.pick) resolvePick(ME, [0]); const sk = me.field.find(u => u.id === 'x3-senkan');
    ok('ラスティ：亡霊を失う・突進なし・装甲なし', sk && !kw(sk, 'ghost') && !kw(sk, 'rush') && !sk.armorPlus, sk && [kw(sk, 'ghost'), kw(sk, 'rush'), sk.armorPlus]); ok('ラスティ文', true, cardText(DEF['x3-rusty']));
    { const g0 = gyChars(me).filter(isGhostCard).length; sk.hp = 0; destroyUnit(sk); cleanup(); ok('ラスティで出した戦艦が墓地へ：亡霊として数える・また出せる', gyChars(me).filter(isGhostCard).length === g0 + 1 && reviveCands(ME, { n: 7 }).includes('x3-senkan'), me.gy); }
    me = base(); me.hand = ['m3-eiji']; me.hp = 10; playCard(ME, 0, {}); ok('兵長：登場時2回復', me.hp === 12, me.hp);
    ok('文', true, [cardText(DEF['m3-eiji']), cardText(DEF['m3-hatamochi']), cardText(DEF['x3-rusty'])]);
    me = base(); const tryToss = h => { S.pick = { pi: ME, kind: 'hand', act: 'toss', hand: h.map((id, i) => ({ i, id })), max: 1 }; const r = pickBest(ME).map(i => h[i]); S.pick = null; return r[0]; };
    ok('CPU捨てる：骸骨（墓地から出たとき）を捨てる', tryToss(['m3-hotaru', 'f3-veil', 'f3-grave', 'f3-gaikotsu', 'm3-funauta']) === 'f3-gaikotsu', tryToss(['m3-hotaru', 'f3-veil', 'f3-grave', 'f3-gaikotsu', 'm3-funauta']));
    ok('CPU捨てる：亡霊がいなくてもホタルは捨てない', tryToss(['m3-hotaru', 'm3-funauta', 'x3-iruka']) !== 'm3-hotaru', tryToss(['m3-hotaru', 'm3-funauta', 'x3-iruka']));
    ok('CPU捨てる：ヴェール・グレイヴより普通の亡霊', !['f3-veil', 'f3-grave'].includes(tryToss(['f3-veil', 'f3-grave', 'x3-shinsui'])), tryToss(['f3-veil', 'f3-grave', 'x3-shinsui']));
    me = base(); const en2 = S.players[OP]; ['tk-chibi', 'st-golem'].forEach(id => { const u = addUnit(OP, id); u.born = 0; }); me.hand = ['x3-shinsui']; playCard(ME, 0, { enemy: en2.field[1].uid }); cleanup();
    ok('浸水警備機：全体1＋1体に3', !en2.field.some(u => u.id === 'tk-chibi') || en2.field.find(u => u.id === 'tk-chibi').hp <= 0, en2.field.map(u => [u.id, u.hp])); ok('浸水文', true, cardText(DEF['x3-shinsui']));
    return out;
  });
  R.forEach(x => console.log(x)); if (errs.length) console.log('PAGE ERRORS', [...new Set(errs)].slice(0, 5));
  await b.close();
})();
