// 隠しボスの強さ（開発用。12-01）
// node tools/sim/boss_eval.js 組あたり試合数 [ボス（hard,ex,kyoku をカンマで）] [挑戦するデッキの強さ（kyoku,ex など。省略は kyoku,ex）]
// 実際のボス戦と同じ準備（ボスの体力・最初から場にいるキャラ・体力2本と設計図）で、挑戦するデッキとボスを上級の考え方どうしで戦わせる。
// ボスの勝率・本気まで行った割合・平均ターン数を出す。サーバーは要らない。EVAL で数値を試せる（例：EVAL='CONFIG.BOSS_KY_HP=20'）
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const [,, nStr, bossArg, chalArg] = process.argv;
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.webmanifest': 'application/json' };
(async () => {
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
  if (process.env.EVAL) await p.evaluate(process.env.EVAL);
  const out = await p.evaluate(([n, bosses, chals]) => {
    CONFIG.PUSH_OUT = 1;
    const res = {};
    for (const lv of bosses) {
      const B = BOSSES[lv], bd = PRESETS.find(d => d.id === B.deck); if (!bd) continue;
      const pool = PRESETS.filter(d => chals.includes(d.level));
      const r = res[`${lv} ${B.name}`] = { boss: 0, games: 0, phase2: 0, turns: 0, by: {} };
      for (const ch of pool) {
        const x = r.by[ch.name] = [0, 0];
        for (let g = 0; g < n; g++) {
          // SimDev.game と同じ流れに、ボス戦の準備を足す
          CPU_LEVEL = "hard"; MODE = "sim"; SIM = true;
          S = { gid: "sim", phase: "play", players: [mkPlayer("挑戦者", ch), mkPlayer(B.name, bd)], rps: { picks: [null, null], round: 1, last: null },
            rpsWinner: null, first: Math.random() < 0.5 ? 0 : 1, mull: [true, true], decks: [ch, bd], turn: 0, turnNo: 0, over: false, winner: null, log: [], uidN: 0, seq: 0 };
          const bp = S.players[1];
          bp.hp = CONFIG[B.cfg + "HP"] || B.hp; bp.maxHp = bp.hp;
          if (B.hp2) S.boss = { lv, phase: 1, hp2: CONFIG[B.cfg + "HP2"] || B.hp2, face2: B.face2, ...(B.blueprint ? { bp: true, rec: null } : {}) };
          if (DEF[B.field]) { const u = addUnit(1, B.field); u.ready = false; const wt = DEF[B.field].effects.find(e => e.kind === "winTimer" && (!e.when || e.when === "play")); if (wt) u.winIn = wt.n; }
          for (let i = 0; i < CONFIG.START_HAND; i++) { draw(0, true); draw(1, true); }
          for (const pi of [0, 1]) { const q = S.players[pi]; if (q.hand.filter(id => DEF[id].cost <= 3).length < 2) { q.deck.push(...q.hand); q.hand = []; shuffle(q.deck); for (let i = 0; i < CONFIG.START_HAND; i++) draw(pi, true); } }
          for (let i = 0; i < (CONFIG.SECOND_COIN || 0); i++) S.players[1 - S.first].hand.push("coin");
          startTurn(S.first, true);
          try {
            while (!S.over && S.turnNo < 60) {
              const pi = S.turn;
              CPU_LEVEL = pi === 1 ? lv : "hard";
              for (let k = 0; k < 30 && !S.over; k++) { const a = cpuChoose(pi); if (!a) break; if (!applyAction(pi, a)) break; }
              if (S.over) break;
              endTurn(pi);
            }
          } catch (e) { continue; }
          r.games++; x[1]++; r.turns += S.turnNo;
          if (S.boss && S.boss.phase === 2) r.phase2++;
          if (S.over && S.winner === 1) { r.boss++; x[0]++; }
        }
      }
    }
    return res;
  }, [+nStr || 10, (bossArg || 'hard,ex,kyoku').split(','), (chalArg || 'kyoku,ex').split(',')]);
  for (const [k, r] of Object.entries(out)) {
    console.log(`${k}：ボスの勝率 ${Math.round(100 * r.boss / r.games)}%（${r.games}戦）` + (r.phase2 ? `・本気まで行った ${Math.round(100 * r.phase2 / r.games)}%` : '') + `・平均 ${(r.turns / r.games).toFixed(1)} ターン`);
    console.log('   ' + Object.entries(r.by).map(([n, [w, g]]) => `${n} ${Math.round(100 * w / g)}%`).join(' / '));
  }
  await b.close();
})();
