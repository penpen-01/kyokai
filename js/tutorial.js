/* ============================================================
   チュートリアル（2026-12-07 作り直し）
   前は1戦にすべてを詰めていて「文字が小さくて多い・どこを押すか分からない・説明の前に言葉が出る」（オーナー・友達）。
   1つのチュートリアルで教えることは1つだけにして、一覧から選べるようにした。
   ・はじめての人の流れ（js/first.js）では基本の全部（FIRST）を続けて遊ぶ
   ・「基本」を全部クリアで TUT_ALL_GOLD（30連分のG）と Account.data.tut = "done"（12-07 オーナー：応用はこれから増やすので、報酬は基本だけ）
   ・クリアしたもの：Account.data.tutL（IDの一覧）。基本クリアの報酬を受け取った：Account.data.tutAll
   ・free：true のチュートリアル（練習試合）は操作を止めない。案内は hint（暗くしない・止めない吹き出し）
   見せ方：吹き出しはいつも一番手前・文字は大きく短く。押す場所だけ明るくして（ほかは暗く）指の絵で示す。
   ドラッグは指がカードを運ぶ動きで見せる。説明だけの場面は画面のどこをタップしても進む
   ============================================================ */
const TUT_ALL_GOLD = 3000;   // 基本を全部クリアの報酬（30連分。12-07 オーナー）
const TUT_REWARD = { tickets: 0, gold: TUT_ALL_GOLD };   // はじめての流れの「ごほうび」表示用

const Tut = {
  i: 0, timer: 0, cpuN: 0, active: false, L: null, chain: false,

  on() { return !!(this.active && S && MODE === "cpu" && (!S.battle || S.battle.kind === "tutorial")); },
  done() { return !!(Account.data && Account.data.tut === "done"); },
  cleared(id) { return !!(Account.data && (Account.data.tutL || []).includes(id)); },
  me() { return S.players[ME]; },
  op() { return S.players[OP]; },
  myUnit(id) { return this.me().field.find(u => u.id === id); },
  opUnit(id) { return this.op().field.find(u => u.id === id); },
  idOfUid(uid) { for (const p of S.players) { const u = p.field.find(x => x.uid === uid); if (u) return u.id; } return null; },

  /* 山札の余り（引くことはほとんどない）。チュートリアルで使うカードとかぶらないもの */
  FILL: ["eye", "st-guard", "sage", "archer", "st-rockman", "stargaze", "rally", "st-knight"],
  pile(top, fill) {   // top：上から引く順。山札は pop で上から引くので逆に並べる
    const rest = []; while (rest.length + top.length < CONFIG.DECK_SIZE) rest.push(fill[rest.length % fill.length]);
    return [...rest, ...top.slice().reverse()].filter(id => DEF[id]);
  },
  deckOf(ids, name) { const cards = {}; this.pile(ids, this.FILL).forEach(id => cards[id] = (cards[id] || 0) + 1); return { name, cards }; },

  /* ---------- 場所（光らせる・指で示す） ---------- */
  sel: {
    hand: id => { const i = Tut.me().hand.indexOf(id); return i >= 0 ? `#app .hand [data-hand="${i}"]` : ""; },
    unit: (side, id) => { const u = (side === "me" ? Tut.me() : Tut.op()).field.find(x => x.id === id); return u ? `#app [data-uid="${u.uid}"]` : ""; },
    face: pi => `#app .avatar[data-player="${pi}"]`,
    energy: () => "#app .pbar.me .energy",
    field: pi => `#app .field[data-zone="${pi}"]`,
    grave: pi => `#app .grave.${pi === OP ? "op" : "me"}`,
    end: () => "#app .endbtn",
    handAll: () => "#app .hand"
  },

  /* ---------- チュートリアルの一覧 ----------
     setup：途中の場面から始める（me / op：hp・e（このターンのエナジー）・hand・field［{id, ready}］・draws［このあと引く順］、turnNo）。
     start：true なら、じゃんけんから始める（deck：上から引く順）
     cpu：相手のターンごとの動き（[] なら何もしない）
     steps(T, s)：案内。say・show()・done()・next（タップで進む）・allow（できる操作）・hl()（光らせる）・
                  drag()［から, へ］（指で引っぱる動き）・tap（光らせた所を指でトン）・hold（長押し）・card｛id, part｝（カードを大きく）・final（終わり） */
  LESSONS: [
    { id: "card", group: "基本", title: "カードと盤面を見よう", desc: "コスト・攻撃力・体力と、体力・エナジー・手札・場・墓地の場所", icon: "squire",
      setup: { turnNo: 1, me: { e: 1, hand: ["squire", "st-recruit", "st-water"] }, op: { field: [{ id: "st-golem" }] } },
      steps: (T, s) => [
        { card: { id: "squire" }, next: true, say: "これが<b>カード</b>。どこに何が書いてあるか、見ていこう。" },
        { card: { id: "squire", part: "cost" }, next: true, say: "左上の数字は<b>コスト</b>。カードを出すのに使う<b>エナジー</b>の量だよ。" },
        { card: { id: "squire", part: "atk" }, next: true, say: "左下は<b>攻撃力</b>。攻撃したとき、相手に与えるダメージ。" },
        { card: { id: "squire", part: "hp" }, next: true, say: "右下は<b>体力</b>。ダメージを受けて0になると倒れる。" },
        { card: { id: "st-recruit", part: "mark" }, next: true, say: "右上の<b>印</b>は、そのカードの<b>能力</b>。くわしくは、あとのチュートリアルで！" },
        { card: { id: "st-water", part: "text" }, next: true, say: "<b>魔法</b>のカードには、攻撃力と体力がない。下の文が<b>効果</b>。" },
        { hl: () => s.face(ME), next: true, say: "ここが<b>あなたの体力</b>。はじめは<b>20</b>。0になったら負け。" },
        { hl: () => s.face(OP), next: true, say: "上は<b>相手の体力</b>。相手を0にしたら<b>勝ち</b>！" },
        { hl: () => s.energy(), next: true, say: "これが<b>エナジー</b>。今は<b>1</b>。自分のターンが来るたびに1ずつ増える。" },
        { hl: () => s.handAll(), next: true, say: "いちばん下が<b>手札</b>。ここからカードを出す。" },
        { hl: () => `${s.field(OP)}, ${s.field(ME)}`, next: true, say: "まん中が<b>場</b>。<b>上が相手</b>、<b>下があなた</b>。出したキャラはここに並ぶ。" },
        { hl: () => `${s.grave(OP)}, ${s.grave(ME)}`, next: true, say: "これは<b>墓地</b>。倒れたキャラや使った魔法が行く。<b>赤い縁が相手</b>、<b>金の縁があなた</b>。" },
        { hl: () => s.end(), next: true, say: "右の大きなボタンを押すと、<b>ターンを終わる</b>。" },
        { next: true, final: true, say: "盤面の見かたは、これでばっちり！次は、カードを出してみよう。" }
      ] },

    { id: "summon", group: "基本", title: "キャラを召喚しよう", desc: "エナジーを使って、カードを場に出す", icon: "n-flowergirl",
      setup: { turnNo: 3, me: { e: 2, hand: ["squire", "n-flowergirl", "st-giant"], draws: ["eye"] }, op: {} }, cpu: [[]],
      steps: (T, s) => {
        const myTurn = n => S.phase === "play" && S.turn === ME && !busy && S.turnNo === n;
        return [
          { show: () => myTurn(3), hl: () => s.energy(), next: true, say: "今のエナジーは<b>2</b>。コストの合計が2になるまで、カードを出せる。" },
          { show: () => myTurn(3), drag: () => [s.hand("squire"), s.field(ME)], allow: { play: "squire" }, done: () => !!T.myUnit("squire"),
            say: "<b>見習い剣士</b>（コスト1）を、指のように<b>下の場まで引っぱって</b>出そう。" },
          { show: () => myTurn(3), hl: () => s.energy(), next: true, say: "エナジーが<b>1</b>減って、残り<b>1</b>。" },
          { show: () => myTurn(3), hl: () => s.hand("n-flowergirl"), tap: true, allow: { play: "n-flowergirl" }, done: () => !!T.myUnit("n-flowergirl"),
            say: "引っぱるのが苦手なら、<b>カードをタップ</b>して「出す」でもOK。<b>花摘みの少女</b>を出そう。" },
          { show: () => myTurn(3), hl: () => s.hand("st-giant"), next: true, say: "<b>丘の巨人</b>はコスト<b>5</b>。エナジーが足りないので、今は出せない。" },
          { show: () => myTurn(3), hl: () => s.end(), tap: true, allow: { end: true }, done: () => S.turn !== ME,
            say: "出したキャラは、そのターンは<b>攻撃できない</b>。右のボタンで<b>ターンを終わろう</b>。" },
          { show: () => myTurn(5), hl: () => s.energy(), next: true, final: true,
            say: "あなたのターンが戻ってきた！エナジーが<b>1増えて3</b>に。これで召喚はばっちり！" }
        ];
      } },

    { id: "attack", group: "基本", title: "攻撃しよう", desc: "相打ち・一方的な勝ち・相手への直接攻撃", icon: "st-wolf",
      setup: { turnNo: 5, me: { e: 3, hand: [], field: [{ id: "squire" }, { id: "st-knight" }, { id: "st-wolf" }] }, op: { hp: 4, field: [{ id: "squire" }, { id: "eye" }] } },
      steps: (T, s) => [
        { hl: () => s.face(OP), next: true, say: "相手の体力は残り<b>4</b>（練習なので少なめ）。場のキャラで攻撃しよう。" },
        { drag: () => [s.unit("me", "squire"), s.unit("op", "squire")], allow: { attack: "squire", to: "squire" }, done: () => !T.myUnit("squire"),
          say: "まずは<b>同じ強さ</b>どうし。あなたの<b>見習い剣士</b>（攻撃2・体力1）を、相手の見習い剣士まで引っぱる。" },
        { hl: () => `${s.grave(OP)}, ${s.grave(ME)}`, next: true,
          say: "戦うと、<b>お互いに相手の攻撃力ぶんのダメージ</b>。どちらも体力が0になって、<b>両方倒れた</b>（相打ち）。" },
        { drag: () => [s.unit("me", "st-knight"), s.unit("op", "eye")], allow: { attack: "st-knight", to: "eye" }, done: () => !T.opUnit("eye"),
          say: "次は強い<b>若き騎士</b>（攻撃4・体力5）で、<b>偵察機アイ</b>（攻撃1・体力1）を攻撃。" },
        { hl: () => s.unit("me", "st-knight"), next: true,
          say: "アイは倒れ、騎士は<b>1ダメージ</b>だけ。強いキャラなら<b>一方的に勝てる</b>。" },
        { drag: () => [s.unit("me", "st-wolf"), s.face(OP)], allow: { attack: "st-wolf", to: "player" }, done: () => S.over,
          say: "最後は<b>森の狼</b>（攻撃4）を<b>相手の顔</b>まで引っぱって、とどめ！" }
      ] },

    { id: "spell", group: "基本", title: "魔法を使おう", desc: "相手のキャラにダメージ・自分の体力を回復", icon: "st-spark",
      setup: { turnNo: 5, me: { hp: 12, e: 2, hand: ["st-spark", "st-water"] }, op: { field: [{ id: "archer" }] } },
      steps: (T, s) => [
        { card: { id: "st-spark", part: "text" }, next: true, say: "<b>魔法</b>は、使うとすぐ効果が出るカード。<b>小さな火花</b>は、相手キャラ1体に<b>2ダメージ</b>。" },
        { drag: () => [s.hand("st-spark"), s.unit("op", "archer")], allow: { play: "st-spark", to: "archer" }, done: () => !T.opUnit("archer"),
          say: "火花を、<b>相手のキャラの上まで</b>引っぱって離そう。" },
        { hl: () => s.grave(ME), next: true, say: "倒した！使い終わった魔法は、<b>あなたの墓地</b>へ。" },
        { card: { id: "st-water", part: "text" }, next: true, say: "<b>癒しの水</b>は、自分の体力を<b>2回復</b>する魔法。相手を選ばない魔法だよ。" },
        { drag: () => [s.hand("st-water"), s.field(ME)], allow: { play: "st-water" }, done: () => T.me().hp > 12,
          say: "相手を選ばない魔法は、<b>場まで引っぱる</b>だけで使える。癒しの水を使おう。" },
        { hl: () => s.face(ME), next: true, final: true, say: "体力が<b>14</b>に回復した！魔法はばっちり！" }
      ] },

    { id: "start", group: "基本", title: "対戦の始まり", desc: "じゃんけん・先攻と後攻・最初の手札（マリガン）・境界の欠片", icon: "coin",
      start: true, deck: ["st-golem", "squire", "n-flowergirl", "st-water", "eye", "pegasus"], opDeck: ["squire", "eye", "st-guard", "archer", "st-recruit"],
      cpu: [[{ play: "squire" }]],
      steps: (T, s) => {
        const myTurn = () => S.phase === "play" && S.turn === ME && !busy;
        return [
          { show: () => S.phase === "rps", done: () => S.phase !== "rps", allow: { rps: true }, hl: () => "#app .rk-card", one: 1, nodim: true, tap: true,
            say: "対戦は<b>じゃんけん</b>から。グー・チョキ・パーの<b>どれか1つ</b>をタップしよう。" },
          { show: () => S.phase === "choose" && S.rpsWinner === ME, done: () => S.phase !== "choose", allow: { second: true }, hl: () => ".pg-opt.second", tap: true,
            say: "勝つと<b>先攻・後攻</b>を選べる。先攻は先に動ける。後攻は<b>境界の欠片</b>がもらえる。今回は<b>後攻</b>！" },
          { show: () => S.phase === "mulligan" && S.mull[ME] == null && !!document.querySelector(".mullp .pg-btns"), done: () => S.mull[ME] != null, allow: { keep: true }, hl: () => '.mullp [data-act="mull"][data-v="0"]', tap: true,
            say: "最初の手札。気に入らなければ<b>1回だけ全部引き直せる</b>（マリガン）。今回は「<b>このまま始める</b>」。" },
          { show: () => myTurn() && !!T.opUnit("squire"), hl: () => s.unit("op", "squire"), next: true,
            say: "先攻の相手は、もう<b>見習い剣士</b>（攻撃2）を出してきた。" },
          { show: myTurn, hl: () => `${s.hand("st-golem")}, ${s.energy()}`, next: true,
            say: "守りに<b>ゴーレム</b>（体力3）を出したい。でもコストは<b>2</b>、エナジーは<b>1</b>。<b>あと1足りない！</b>" },
          { show: myTurn, card: { id: "coin", part: "text" }, next: true, say: "そこで、後攻だけの<b>境界の欠片</b>。使うと、このターンだけエナジーが<b>1増える</b>。" },
          { show: myTurn, drag: () => [s.hand("coin"), s.field(ME)], allow: { play: "coin" }, done: () => !T.me().hand.includes("coin"),
            say: "欠片を<b>場まで引っぱって</b>使おう。" },
          { show: myTurn, hl: () => s.energy(), next: true, say: "エナジーが<b>2</b>になった！" },
          { show: myTurn, drag: () => [s.hand("st-golem"), s.field(ME)], allow: { play: "st-golem" }, done: () => !!T.myUnit("st-golem"),
            say: "<b>ゴーレム</b>を出そう。" },
          { show: myTurn, next: true, final: true, say: "体力3のゴーレムなら、見習い剣士に攻撃されても倒れない。後攻でも、欠片で追いつける！" }
        ];
      } },

    { id: "battle", group: "基本", title: "練習試合をしよう", desc: "ここまでの全部を使って、最後まで1戦する", icon: "pegasus", free: true,
      setup: { turnNo: 1, me: { e: 1, hand: ["squire", "eye", "pegasus", "st-spark", "st-golem"], draws: ["sage", "st-wolf", "dragon", "st-knight", "garm", "st-water", "pegasus", "bolt", "st-wolf", "st-giant"] },   // 引くカード（アイ・神官）と全体攻撃（炎竜）で、気持ちよく勝てるように
        op: { hp: 10, hand: ["eye", "st-recruit", "squire"], draws: ["st-golem", "archer", "st-recruit", "st-spark", "eye", "squire", "st-golem", "archer", "squire", "st-recruit"] } },   // 相手は少し弱め・同じカードは3枚まで（12-07 オーナー：アイだらけだと、何枚でも入れられると思われる）
      steps: (T, s) => {
        const myTurn = () => S.phase === "play" && S.turn === ME && !busy;
        /* その場に合った一言（止めない）。上から順に、当てはまる最初の1つ。同じ一言は1回だけ・5秒で消える（12-07 オーナー：毎回は出さなくていい） */
        const seen = new Set();
        let cur = null, at = 0;
        const once = (k, t) => { if (cur && cur.k === k) return t; if (seen.has(k)) return null; seen.add(k); cur = { k }; at = Date.now(); return t; };
        const tipNow = () => { const t = tip(); if (cur && Date.now() - at > 5000) { cur = null; return ""; } return t || ""; };
        const tip = () => {
          const me = T.me(), op = T.op(), can = id => DEF[id] && DEF[id].cost <= me.e;
          if (S.turnNo <= 2 && !me.played) return once("play", "エナジーの範囲で、カードを<b>場へ引っぱって</b>出そう。");
          if (me.hand.includes("dragon") && can("dragon") && op.field.length >= 2) return once("dragon", "<b>炎竜</b>は、出すと<b>相手キャラ全体に2ダメージ</b>。小さいキャラがたくさんいる今がチャンス！");
          const kill = [["st-spark", 2], ["bolt", 4]].find(([id, n]) => me.hand.includes(id) && can(id) && op.field.some(u => u.hp <= n));
          if (kill) return once("kill", `<b>${DEF[kill[0]].name}</b>で、相手のキャラを倒せるよ。相手のキャラの上まで引っぱろう。`);
          const ready = me.field.some(u => u.ready), guard = op.field.find(u => kw(u, "guard"));
          if (guard && ready) return once("guard", `相手の<b>${esc(DEF[guard.id].name)}</b>は<b>守護</b>。先に倒さないと、顔を攻撃できない。`);
          if (ready) return once("attack", "<b>光っているキャラ</b>で攻撃！相手のキャラか、<b>相手の顔</b>まで引っぱろう。");
          if (me.hp <= 12 && me.hand.includes("st-water") && can("st-water")) return once("heal", "体力が減ってきたら、<b>癒しの水</b>で回復しよう。");
          if (S.turnNo <= 4 && !me.hand.some(id => can(id))) return once("end", "やることがなくなったら、右のボタンで<b>ターン終了</b>。");
          return null;
        };
        return [
          { show: myTurn, next: true, say: "ここからは<b>自由に</b>戦ってみよう！相手の体力は練習なので<b>10</b>。先に0にしたほうが勝ち。" },
          { show: myTurn, hint: true, done: () => false, say: tipNow }
        ];
      } },

    { id: "enter", group: "応用", title: "登場時の効果", desc: "場に出た瞬間に起きる効果（3つの例）", icon: "turret",
      setup: { turnNo: 9, me: { e: 5, hand: ["eye", "archer", "turret"], draws: ["st-water"] }, op: { hp: 2, field: [{ id: "st-recruit" }] } },
      steps: (T, s) => [
        { next: true, say: "カードに「<b>登場時</b>」と書いてあったら、場に出た<b>その瞬間</b>に効果が起きる。3つ見てみよう。" },
        { card: { id: "eye", part: "text" }, next: true, say: "1つめ。<b>偵察機アイ</b>は、出すと<b>カードを1枚引く</b>。" },
        { drag: () => [s.hand("eye"), s.field(ME)], allow: { play: "eye" }, done: () => !!T.myUnit("eye"), say: "偵察機アイを場に出そう。" },
        { hl: () => s.handAll(), next: true, say: "手札が<b>1枚増えた</b>！" },
        { card: { id: "archer", part: "text" }, next: true, say: "2つめ。<b>森の射手</b>は、出すと<b>相手キャラ1体に2ダメージ</b>。" },
        { drag: () => [s.hand("archer"), s.field(ME)], allow: { play: "archer" }, done: () => !T.opUnit("st-recruit"), say: "森の射手を出して、相手の見習い兵を倒そう。" },
        { card: { id: "turret", part: "text" }, next: true, say: "3つめ。<b>砲台ユニット</b>は、出すと<b>相手に2ダメージ</b>。相手の体力は残り<b>2</b>…！" },
        { drag: () => [s.hand("turret"), s.field(ME)], allow: { play: "turret" }, done: () => S.over, say: "砲台ユニットを出して、とどめだ！" }
      ] },

    { id: "guard", group: "応用", title: "守護", desc: "守護のキャラがいると、ほかを攻撃できない", icon: "st-recruit",
      setup: { turnNo: 5, me: { e: 3, hand: ["st-recruit"], field: [{ id: "pegasus" }, { id: "st-golem" }] }, op: { field: [{ id: "st-recruit" }, { id: "st-wolf", ready: false }] } },
      cpu: [[{ attack: "st-wolf", to: "st-recruit" }]],
      steps: (T, s) => {
        const myTurn = n => S.phase === "play" && S.turn === ME && !busy && (!n || S.turnNo === n);
        return [
          { show: () => myTurn(5), card: { id: "st-recruit", part: "mark" }, next: true, say: "「守」の印は<b>守護</b>。守護のキャラがいる間、相手は<b>守護のキャラしか攻撃できない</b>。" },
          { show: () => myTurn(5), hl: () => `${s.unit("op", "st-recruit")}, ${s.face(OP)}`, next: true, say: "だから今は、相手の顔もほかのキャラも攻撃できない。先に<b>見習い兵</b>を倒そう。" },
          { show: () => myTurn(5), drag: () => [s.unit("me", "pegasus"), s.unit("op", "st-recruit")], allow: { attack: "pegasus", to: "st-recruit" }, done: () => !T.opUnit("st-recruit"),
            say: "<b>天馬の騎士</b>で、守護の<b>見習い兵</b>を攻撃！" },
          { show: () => myTurn(5), drag: () => [s.unit("me", "st-golem"), s.face(OP)], allow: { attack: "st-golem", to: "player" }, done: () => T.op().hp < 20,
            say: "守護がいなくなった！<b>ゴーレム</b>で相手の顔を攻撃しよう。" },
          { show: () => myTurn(5), drag: () => [s.hand("st-recruit"), s.field(ME)], allow: { play: "st-recruit" }, done: () => !!T.myUnit("st-recruit"),
            say: "今度は守護を<b>あなたが</b>使う番。手札の<b>見習い兵</b>を出そう。" },
          { show: () => myTurn(5), hl: () => s.end(), tap: true, allow: { end: true }, done: () => S.turn !== ME, say: "ターンを終わって、相手の動きを見てみよう。" },
          { show: () => myTurn(7), hl: () => `${s.face(ME)}, ${s.grave(ME)}`, next: true, final: true,
            say: "相手の狼は、守護の見習い兵しか攻撃できなかった。あなたの体力は<b>守られた</b>！" }
        ];
      } },

    { id: "haste", group: "応用", title: "速攻と突進", desc: "出したターンにすぐ攻撃できる能力", icon: "thunder",
      setup: { turnNo: 11, me: { e: 6, hand: ["thunder", "m2-locomotive"] }, op: { field: [{ id: "st-golem" }] } },
      steps: (T, s) => [
        { card: { id: "thunder", part: "mark" }, next: true, say: "「速」の印は<b>速攻</b>。ふつうは出したターンに攻撃できないけど、速攻なら<b>すぐ攻撃できる</b>。" },
        { drag: () => [s.hand("thunder"), s.field(ME)], allow: { play: "thunder" }, done: () => !!T.myUnit("thunder"), say: "<b>雷霆の戦士</b>を出そう。" },
        { drag: () => [s.unit("me", "thunder"), s.face(OP)], allow: { attack: "thunder", to: "player" }, done: () => T.op().hp < 20, say: "出したばかりだけど、そのまま<b>相手の顔</b>を攻撃！" },
        { card: { id: "m2-locomotive", part: "mark" }, next: true, say: "「突」の印は<b>突進</b>。出したターンから攻撃できるけど、<b>相手のキャラだけ</b>。相手の顔は次のターンから。" },
        { drag: () => [s.hand("m2-locomotive"), s.field(ME)], allow: { play: "m2-locomotive" }, done: () => !!T.myUnit("m2-locomotive"), say: "<b>突撃機関車</b>を出そう。" },
        { drag: () => [s.unit("me", "m2-locomotive"), s.unit("op", "st-golem")], allow: { attack: "m2-locomotive", to: "st-golem" }, done: () => !T.opUnit("st-golem"),
          say: "突進で、相手の<b>ゴーレム</b>を攻撃！" },
        { next: true, final: true, say: "速攻は顔もキャラも、突進はキャラだけ。出したターンに動けるのが強み！" }
      ] },

    { id: "combat", group: "応用", title: "装甲・聖盾・貫通", desc: "戦いのダメージが変わる3つの能力", icon: "m-valkyrie",
      setup: { turnNo: 7, me: { e: 4, field: [{ id: "squire" }, { id: "pegasus" }, { id: "m-valkyrie" }] }, op: { field: [{ id: "st-guard" }, { id: "n-templeguard" }, { id: "squire" }] } },
      steps: (T, s) => [
        { next: true, say: "ここでは、戦いのダメージが<b>変わる</b>3つの能力を見ていこう。" },
        { card: { id: "st-guard", part: "mark" }, next: true, say: "1つめは<b>装甲</b>。「甲1」なら、受けるダメージを<b>1減らす</b>。" },
        { drag: () => [s.unit("me", "squire"), s.unit("op", "st-guard")], allow: { attack: "squire", to: "st-guard" }, done: () => !T.myUnit("squire"),
          say: "<b>見習い剣士</b>（攻撃2）で、装甲1の<b>村の衛兵</b>を攻撃しよう。" },
        { hl: () => s.unit("op", "st-guard"), next: true, say: "2ダメージのはずが、装甲で<b>1</b>に減った。衛兵は倒れずに残っている。" },
        { card: { id: "n-templeguard", part: "mark" }, next: true, say: "2つめは<b>聖盾</b>。<b>最初に受けるダメージを1回だけ0</b>にする。" },
        { drag: () => [s.unit("me", "pegasus"), s.unit("op", "n-templeguard")], allow: { attack: "pegasus", to: "n-templeguard" }, done: () => { const u = T.opUnit("n-templeguard"); return !u || !!u.shieldUsed; },
          say: "<b>天馬の騎士</b>で、<b>神殿の衛士</b>を攻撃しよう。" },
        { hl: () => s.unit("op", "n-templeguard"), next: true, say: "ダメージは<b>0</b>。でも盾は<b>はがれた</b>から、次の攻撃は通る。" },
        { card: { id: "m-valkyrie", part: "mark" }, next: true, say: "3つめは<b>貫通</b>。キャラを倒したとき、<b>余ったダメージが相手に飛ぶ</b>。" },
        { drag: () => [s.unit("me", "m-valkyrie"), s.unit("op", "squire")], allow: { attack: "m-valkyrie", to: "squire" }, done: () => !T.opUnit("squire"),
          say: "<b>戦乙女</b>（攻撃3）で、体力1の<b>見習い剣士</b>を攻撃！" },
        { hl: () => s.face(OP), next: true, final: true, say: "1で倒して、余った<b>2</b>が相手の体力に入った！装甲・聖盾・貫通、これでばっちり。" }
      ] },

    { id: "trigger", group: "応用", title: "ターンの終わりと倒されたとき", desc: "決まったときに自動で起きる効果", icon: "n-bomber",
      setup: { turnNo: 7, me: { e: 2, hand: ["n-autoturret"], field: [{ id: "n-bomber" }] }, op: { e: 3, hand: ["st-golem"], field: [{ id: "eye" }] } },
      cpu: [[{ play: "st-golem" }]],
      steps: (T, s) => {
        const myTurn = n => S.phase === "play" && S.turn === ME && !busy && S.turnNo === n;
        return [
          { show: () => myTurn(7), card: { id: "n-autoturret", part: "text" }, next: true,
            say: "「<b>自分のターンの終わりに</b>」は、ターン終了のたびに<b>自動で</b>起きる効果。自走砲台は攻撃できないけど、毎ターン相手キャラに2ダメージ。" },
          { show: () => myTurn(7), drag: () => [s.hand("n-autoturret"), s.field(ME)], allow: { play: "n-autoturret" }, done: () => !!T.myUnit("n-autoturret"), say: "<b>自走砲台</b>を場に出そう。" },
          { show: () => myTurn(7), hl: () => s.end(), tap: true, allow: { end: true }, done: () => S.turn !== ME, say: "<b>ターン終了</b>を押して、砲台が動くのを見てみよう。" },
          { show: () => myTurn(9), hl: () => s.grave(OP), next: true, say: "ターンの終わりに、砲台が<b>偵察機アイ</b>を倒した！相手は代わりに<b>ゴーレム</b>を出してきた。" },
          { show: () => myTurn(9), card: { id: "n-bomber", part: "text" }, next: true, say: "「<b>倒されたとき</b>」は、そのキャラが倒れた<b>瞬間</b>に起きる効果。自爆ロボは、倒れると相手キャラに3ダメージ。" },
          { show: () => myTurn(9), drag: () => [s.unit("me", "n-bomber"), s.unit("op", "st-golem")], allow: { attack: "n-bomber", to: "st-golem" }, done: () => !T.opUnit("st-golem"),
            say: "<b>自爆ロボ</b>（攻撃2・体力2）で、<b>ゴーレム</b>（攻撃2・体力3）を攻撃！" },
          { show: () => myTurn(9), hl: () => s.grave(OP), next: true, final: true,
            say: "自爆ロボは倒れたけど、その瞬間の3ダメージで<b>ゴーレムも倒した</b>！倒れても得をするキャラもいるんだ。" }
        ];
      } },

    { id: "pay", group: "応用", title: "代償", desc: "体力やキャラを払って使う、強いカード", icon: "m-demonlord",
      setup: { turnNo: 13, me: { hp: 20, e: 8, hand: ["m-pact", "m-demonlord"], draws: ["squire", "st-wolf", "pegasus"] }, op: { field: [{ id: "st-giant" }] } },
      steps: (T, s) => [
        { next: true, say: "「<b>代償</b>」があるカードは、エナジーのほかに<b>何かを払って</b>使う。そのぶん強い！" },
        { card: { id: "m-pact", part: "text" }, next: true, say: "<b>冥府の契約</b>は、体力を<b>3</b>払って、カードを<b>3枚</b>引く。" },
        { drag: () => [s.hand("m-pact"), s.field(ME)], allow: { play: "m-pact" }, done: () => !T.me().hand.includes("m-pact"), say: "場まで引っぱって使おう。" },
        { hl: () => `${s.face(ME)}, ${s.handAll()}`, next: true, say: "体力が<b>17</b>に減って、手札が<b>3枚</b>増えた。" },
        { card: { id: "m-demonlord", part: "text" }, next: true, say: "<b>混沌の魔王</b>は、体力を<b>5</b>払うかわりに、攻撃7・体力6の大物！" },
        { drag: () => [s.hand("m-demonlord"), s.field(ME)], allow: { play: "m-demonlord" }, done: () => !!T.myUnit("m-demonlord"), say: "魔王を場に出そう。" },
        { hl: () => s.face(ME), next: true, say: "体力は<b>12</b>。強いけど、払いすぎると自分が危ない。<b>払う体力より多い</b>ときしか使えないよ。" },
        { card: { id: "f-abyss", part: "text" }, next: true, final: true, say: "体力のほかに、<b>自分のキャラを1体破壊</b>する代償もある。いらないキャラを強いキャラに変えられる！" }
      ] },

    { id: "rules", group: "応用", title: "知っておきたいルール", desc: "場は4体まで・手札は10枚まで・エナジーは10まで・山札切れ", icon: "st-knight",
      setup: { turnNo: 19, me: { e: 10, hand: ["squire", "st-water"], field: [{ id: "pegasus" }, { id: "st-golem" }, { id: "st-wolf" }, { id: "st-knight" }] }, op: { field: [{ id: "st-golem" }] } },
      steps: (T, s) => [
        { hl: () => s.field(ME), next: true, say: "場に出せるキャラは<b>4体まで</b>。今は、もういっぱい。" },
        { show: () => !document.querySelector(".pushp"), drag: () => [s.hand("squire"), s.field(ME)], allow: { play: "squire" }, done: () => !!document.querySelector(".pushp") || !!T.myUnit("squire"),
          say: "いっぱいのときにキャラを出すとどうなる？<b>見習い剣士</b>を場まで引っぱってみよう。" },
        { show: () => !!document.querySelector(".pushp"), nodim: true, allow: { play: "squire" }, done: () => !!T.myUnit("squire"),
          say: "自分のキャラを<b>1体選んで墓地へ押し出す</b>と、そのあとに出せる。弱いキャラを選んで「押し出して出す」を押そう。" },
        { hl: () => s.grave(ME), next: true, say: "押し出したキャラは墓地へ。<b>倒された扱いにはならない</b>から、「倒されたとき」の効果は起きないよ。" },
        { hl: () => s.handAll(), next: true, say: "手札は<b>10枚まで</b>。いっぱいのときに引いたカードは、そのまま<b>墓地</b>へ行ってしまう。" },
        { hl: () => s.energy(), next: true, say: "エナジーは毎ターン1ずつ増えて、<b>10</b>で止まる。" },
        { hl: () => "#app .pile", next: true, say: `山札がなくなったら、引くたびに<b>${CONFIG.FATIGUE || 0}ダメージ</b>。長い戦いでは、残りの枚数にも気をつけよう。` },
        { next: true, final: true, say: "知っていれば困らないルールばかり。これで細かいところもばっちり！" }
      ] },

    { id: "deck", group: "応用", title: "デッキを組んでみよう", desc: "30枚・軽いカードを多めに・コストのグラフ", icon: "sage", ui: "deck", admin: true },

    { id: "read", group: "応用", title: "能力の印を読もう", desc: "知らない印は長押しで確かめて、戦いかたを考える", icon: "m-shield",
      setup: { turnNo: 7, me: { e: 4, field: [{ id: "pegasus" }, { id: "st-wolf" }] }, op: { field: [{ id: "m-shield" }] } },
      steps: (T, s) => [
        { next: true, say: "能力はたくさんあって、印だけだと分かりにくい。そんなときは<b>長押し</b>！" },
        { hl: () => s.unit("op", "m-shield"), hold: true, done: () => { const p = document.getElementById("preview"); return !!(p && !p.hidden && p.textContent.includes(DEF["m-shield"].name)); },
          say: "相手の<b>聖盾の守り手</b>を<b>長押し</b>してみよう（パソコンはマウスを乗せる）。" },
        { preview: () => s.unit("op", "m-shield"), next: true, say: "<b>守護</b>と<b>聖盾</b>を持っている。聖盾は、<b>最初に受けるダメージを1回だけ0</b>にする。" },
        { drag: () => [s.unit("me", "pegasus"), s.unit("op", "m-shield")], allow: { attack: "pegasus", to: "m-shield" }, done: () => { const u = T.opUnit("m-shield"); return !u || !!u.shieldUsed; },
          say: "だから、まず<b>天馬の騎士</b>で攻撃して、盾をはがそう。" },
        { hl: () => s.unit("op", "m-shield"), next: true, say: "ダメージは0。でも<b>盾がはがれた</b>！これで次の攻撃は通る。" },
        { drag: () => [s.unit("me", "st-wolf"), s.unit("op", "m-shield")], allow: { attack: "st-wolf", to: "m-shield" }, done: () => !T.opUnit("m-shield"),
          say: "<b>森の狼</b>（攻撃4）で、とどめ！" },
        { next: true, final: true, say: "知らない印は、長押しで確かめてから戦いかたを考えよう。対戦中でもいつでも見られるよ！" }
      ] }
  ],
  lesson(id) { return this.LESSONS.find(x => x.id === id) || null; },
  /* 見せてよいチュートリアル（admin：true は運営だけ。12-07 オーナー：デッキを組む回は出来を見てから） */
  visible() { return this.LESSONS.filter(x => !x.admin || (typeof adminOn === "function" && adminOn())); },
  basics() { return this.LESSONS.filter(x => x.group === "基本"); },
  get FIRST() { return this.basics().map(x => x.id); },   // はじめての人の流れで続けて遊ぶもの（12-07 オーナー：基本の6つ全部）
  nextOf(id) { const A = this.visible(), k = A.findIndex(x => x.id === id); return A.slice(k + 1).find(x => !this.cleared(x.id)) || A.find(x => !this.cleared(x.id) && x.id !== id) || null; },

  /* ---------- 始める ---------- */
  start(id) {   // id を省くと、まだの基本から
    const L = this.lesson(id) || this.basics().find(x => !this.cleared(x.id)) || this.LESSONS[0];
    if (!L) return;
    if (L.ui === "deck") return DeckLesson.start(L);
    const ids = L.start ? L.deck : [...(L.setup.me.hand || []), ...(L.setup.me.draws || []), ...((L.setup.me.field || []).map(f => f.id))];
    const oids = L.start ? (L.opDeck || []) : [...((L.setup.op.field || []).map(f => f.id)), ...(L.setup.op.hand || []), ...(L.setup.op.draws || [])];
    if (!ids.concat(oids).every(x => DEF[x])) { toast("チュートリアルの準備ができていません（カードデータを確認してください）"); return; }
    this.L = L; this.i = 0; this.cpuN = 0; this.shown = false; this.active = true; this._steps = null;
    const mine = { ...this.deckOf(ids, "チュートリアル用デッキ"), sample: true, icon: Account.data && Account.data.icon ? Account.data.icon : "squire" };
    const opp = { ...this.deckOf(oids.length ? oids : ["st-golem"], "訓練の相手"), key: "st-golem", icon: "st-golem" };
    startBattle({ kind: "tutorial", level: "easy", mine, opp, oppName: "訓練の相手", reward: 0, streak: false, extra: { lesson: L.id },
      setup: s => {
        s.mySample = false;
        if (L.start) { s.players[0].deck = this.pile(L.deck, this.FILL); s.players[1].deck = this.pile(L.opDeck || [], this.FILL); return; }
        this.setupPlay(s, L.setup);
      } });
    this.loop();
  },
  /* 途中の場面を作る：じゃんけん・マリガンを飛ばして、あなたのターンから */
  setupPlay(s, st) {
    s.phase = "play"; s.first = 0; s.rpsWinner = 0; s.mull = [false, false];
    [[0, st.me || {}], [1, st.op || {}]].forEach(([pi, c]) => {
      const p = s.players[pi];
      p.hp = c.hp || CONFIG.PLAYER_HP; p.maxHp = CONFIG.PLAYER_HP;
      p.hand = [...(c.hand || [])]; handReset(p);
      p.deck = this.pile(c.draws || [], this.FILL);
      p.maxE = pi === 0 ? Math.max(0, (c.e || 1) - 1) : (c.e || 1);
    });
    s.turnNo = Math.max(0, (st.turnNo || 1) - 1);
    [[0, st.me || {}], [1, st.op || {}]].forEach(([pi, c]) => (c.field || []).forEach(f => { const u = addUnit(pi, f.id); u.ready = f.ready !== false; u.born = -1; }));
    s.log.push({ sep: true, msg: "チュートリアル" });
    // 途中の場面から始めるので、試合開始の VS と先攻・後攻の演出は出さない（前は出ていて表示がおかしかった）
    if (typeof Cinema !== "undefined") { Cinema.reset(); Cinema.gid = s.gid; Cinema.seen.add("intro"); Cinema.seen.add("order"); }
    startTurn(0, true);
  },
  loop() {
    clearInterval(this.timer);
    this.timer = setInterval(() => { if (!this.on()) { this.hide(); clearInterval(this.timer); return; } this.update(); }, 250);
    this.update();
  },
  steps() { if (!this._steps && this.L) this._steps = this.L.steps(this, this.sel); return this._steps || []; },
  cur() { return this.steps()[this.i] || null; },

  /* ---------- 操作の制限（game.js の doPlay・doAttack・doEnd などから呼ぶ）。true：やってよい ---------- */
  allow(kind, a = {}) {
    if (!this.on() || (this.L && this.L.free)) return true;
    const st = this.cur();
    if (!st || !st.allow || !this.shown) { this.nudge(st && st.next ? "画面をタップして、次の説明へ進もう" : "今は吹き出しの案内を読んでね"); return false; }
    const w = st.allow;
    let ok = false;
    if (kind === "rps") ok = !!w.rps;
    else if (kind === "choose") ok = (!!w.first && a.first) || (!!w.second && !a.first);
    else if (kind === "mull") ok = !!w.keep && !a.redraw;
    else if (kind === "end") ok = !!w.end;
    else if (kind === "begin") ok = w.play === a.id;
    else if (kind === "play") ok = w.play === a.id && (!w.to || Object.values(a.targets || {}).some(uid => this.idOfUid(uid) === w.to));
    else if (kind === "attack") ok = w.attack === a.id && (w.to === "player" ? a.target === "player" : this.idOfUid(a.target) === w.to);
    if (!ok) this.nudge();
    return ok;
  },
  nudge(msg) {
    toast(msg || "指が示しているとおりに、やってみよう");
    const b = document.getElementById("tutbox"); if (b) { b.classList.remove("shake"); void b.offsetWidth; b.classList.add("shake"); }
  },

  /* ---------- 相手（決まった動き。台本が尽きたら何もしない） ---------- */
  cpuActions() {
    if (this.L && this.L.free) return null;   // 練習試合は、ふつうの CPU（初級）
    const plan = ((this.L && this.L.cpu) || [])[this.cpuN++] || [];
    const op = S.players[1], me = S.players[0];
    return plan.map(x => () => {
      if (x.play) { const idx = op.hand.indexOf(x.play); return idx >= 0 ? { t: "play", idx, id: x.play, targets: {} } : null; }
      const u = op.field.find(v => v.id === x.attack && v.ready); if (!u) return null;
      if (x.to === "player") return { t: "attack", uid: u.uid, target: "player" };
      const tgt = me.field.find(v => v.id === x.to) || me.field[0];
      return tgt ? { t: "attack", uid: u.uid, target: tgt.uid } : { t: "attack", uid: u.uid, target: "player" };
    });
  },

  /* ---------- 画面（吹き出し・暗幕・指・カードの拡大） ---------- */
  update() {
    if (!this.on()) return this.hide();
    const st = this.steps();
    for (let k = 0; k < 4; k++) {   // 終わった案内は先へ
      const s = st[this.i];
      if (s && this.shown && s.done && s.done()) { this.i++; this.shown = false; continue; }
      break;
    }
    const s = st[this.i];
    if (S.over || !s) return this.hide();
    const can = s.show ? s.show() : (S.phase === "play" ? S.turn === ME && !busy : true);
    if (!can || (typeof Cinema !== "undefined" && Cinema.busy && Cinema.busy()) || (typeof Mull !== "undefined" && Mull.busy)) { this.hide(); return; }
    this.shown = true;
    this.draw(s);
  },
  q(sel) { if (!sel) return []; const out = []; sel.split(",").map(x => x.trim()).filter(Boolean).forEach(x => { try { document.querySelectorAll(x).forEach(e => out.push(e)); } catch (e) {} }); return out; },
  draw(s) {
    const say = typeof s.say === "function" ? s.say() : s.say;
    if (!say) { this.hide(); return; }
    const key = `${this.L.id}-${this.i}-${typeof s.say === "function" ? say.length + say.slice(0, 12) : ""}`;
    // 吹き出し
    let b = document.getElementById("tutbox");
    if (!b) { b = document.createElement("div"); b.id = "tutbox"; b.setAttribute("role", "status"); document.body.appendChild(b); }
    if (b.dataset.k !== key) {
      b.dataset.k = key;
      const n = this.steps().length;
      b.innerHTML = `<div class="tut-in"><span class="tut-face" aria-hidden="true" ${DEF.squire && DEF.squire.art ? `style="background-image:url('${esc(DEF.squire.art)}')"` : ""}></span>
        <div class="tut-txt"><small>${esc(this.L.title)}　${this.i + 1} / ${n}</small><p>${say}</p>${s.next ? `<span class="tut-tapnext">${s.final ? "タップで終わる" : "タップで次へ"} ▶</span>` : ""}</div>
        <button type="button" class="tut-x" data-act="tutQuit" aria-label="チュートリアルをやめる">やめる</button></div>`;
      b.classList.remove("in"); void b.offsetWidth; b.classList.add("in");
    }
    b.hidden = false; b.classList.toggle("hint", !!s.hint);
    b.classList.toggle("faded", typeof drag !== "undefined" && !!(drag && drag.started));   // カードを引っぱっている間は薄く（相手の顔や体力が見えるように）
    // カードを大きく
    this.drawCard(s);
    // 光らせる場所（重なる枠は1つにまとめる。手札のカードは少し持ち上げて、隣と見分けやすく）
    const dr = s.drag ? s.drag() : null;
    let els = s.card ? [] : this.q(dr ? dr.filter(Boolean).join(", ") : (s.hl ? s.hl() : (s.preview ? s.preview() : "")));
    if (s.one != null && els.length) els = [els[Math.min(s.one, els.length - 1)]];   // じゃんけんは1枚だけ指す（3枚とも光らせるとごちゃごちゃ）
    const sheetBtn = s.tap && s.allow && s.allow.play ? document.querySelector('#sheet:not([hidden]) [data-act="play"]:not([disabled])') : null;
    if (sheetBtn) els = [sheetBtn];   // カードをタップして説明が開いたら、次は「出す」を光らせる
    document.querySelectorAll(".tut-lift").forEach(e => { if (!els.includes(e)) e.classList.remove("tut-lift"); });
    els.forEach(e => { if (e.closest(".hand") && e.matches(".card")) e.classList.add("tut-lift"); });
    this.drawSpot(s.card ? [] : this.merge(els.map(e => e.getBoundingClientRect()).filter(r => r.width && r.height)), !s.hint && !s.nodim && (!!s.card || els.length > 0));
    // 長押しの説明（本物の表示）を出したままにする
    document.documentElement.classList.toggle("tut-pv", !!s.preview);   // 長押しの説明を暗幕より手前に
    if (s.preview) { const el = this.q(s.preview())[0]; if (el && (!this._pv || this._pv !== key || $("#preview").hidden)) { this._pv = key; showPreview(el); } }
    else if (this._pv) { this._pv = null; hidePreview(); }
    // 指
    this.drawFinger(sheetBtn || s.one != null ? { tap: true, hl: () => "__el__", _el: els[0] } : s, dr);
    // 説明だけの場面：どこをタップしても進む
    let c = document.getElementById("tutcatch");
    if (s.next && !s.hint) { if (!c) { c = document.createElement("button"); c.type = "button"; c.id = "tutcatch"; c.dataset.act = "tutNext"; c.setAttribute("aria-label", "次へ"); document.body.appendChild(c); } c.hidden = false; }
    else if (c) c.hidden = true;
    this.place(b, s, els);
  },
  merge(rs) {
    const L = rs.map(r => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }));
    for (let again = true; again;) { again = false;
      for (let i = 0; i < L.length && !again; i++) for (let j = i + 1; j < L.length && !again; j++) {
        const a = L[i], b = L[j];
        const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left), iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        const small = Math.min((a.right - a.left) * (a.bottom - a.top), (b.right - b.left) * (b.bottom - b.top));
        if (ix > 0 && iy > 0 && ix * iy > small * 0.15) {   // 大きく重なる枠だけ1つに（じゃんけんの3枚など）
          L[i] = { left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) }; L.splice(j, 1); again = true; } } }
    return L.map(r => ({ ...r, width: r.right - r.left, height: r.bottom - r.top }));
  },
  /* 暗幕：光らせる場所だけ穴をあける（穴は押せる。暗幕は押した指を通す） */
  drawSpot(rects, dim) {
    let sp = document.getElementById("tutspot");
    if (!sp) { sp = document.createElementNS("http://www.w3.org/2000/svg", "svg"); sp.id = "tutspot"; document.body.appendChild(sp); }
    if (!dim) { sp.style.display = "none"; return; }
    sp.style.display = "";
    const W = innerWidth, H = innerHeight, pad = 6;
    sp.setAttribute("viewBox", `0 0 ${W} ${H}`); sp.setAttribute("width", W); sp.setAttribute("height", H);
    const holes = rects.map(r => `<rect x="${r.left - pad}" y="${r.top - pad}" width="${r.width + pad * 2}" height="${r.height + pad * 2}" rx="12" fill="#000"/>`).join("");
    const rings = rects.map(r => `<rect class="tut-ring" x="${r.left - pad}" y="${r.top - pad}" width="${r.width + pad * 2}" height="${r.height + pad * 2}" rx="12"/>`).join("");
    const k = holes + "|" + W + H;
    if (sp.dataset.k === k) return; sp.dataset.k = k;
    sp.innerHTML = `<defs><mask id="tutmask"><rect width="${W}" height="${H}" fill="#fff"/>${holes}</mask></defs>
      <rect width="${W}" height="${H}" fill="rgba(4,5,12,.62)" mask="url(#tutmask)"/>${rings}`;
  },
  FINGER: `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M26 6c3 0 5 2 5 5v17l2-1c2-1 5 0 6 2l1 1c2-1 5 0 6 2 2-1 5 0 6 3v13c0 8-6 14-14 14h-4c-5 0-9-2-12-6L11 42c-2-2-1-5 1-6 2-2 5-1 7 1l2 2V11c0-3 2-5 5-5z" fill="#fff" stroke="#2a2238" stroke-width="3" stroke-linejoin="round"/></svg>`,
  drawFinger(s, dr) {
    let f = document.getElementById("tutfinger");
    const want = dr ? "drag" : s.hold ? "hold" : s.tap ? "tap" : "";
    const tgt = dr ? null : s._el ? s._el : (s.tap || s.hold) && s.hl ? this.q(s.hl())[0] : null;
    if (!want || (dr && !(dr[0] && dr[1])) || ((s.tap || s.hold) && !tgt)) { if (f) f.hidden = true; return; }
    if (!f) { f = document.createElement("div"); f.id = "tutfinger"; f.innerHTML = `<span class="tf-card" aria-hidden="true"></span><span class="tf-ring" aria-hidden="true"></span>${this.FINGER}`; document.body.appendChild(f); }
    f.hidden = false;
    const center = el => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    let a, z;
    if (dr) { const A = this.q(dr[0])[0], B = this.q(dr[1])[0]; if (!A || !B) { f.hidden = true; return; } a = center(A); z = center(B); }
    else { a = z = center(tgt); }
    const k = `${want}|${a.map(Math.round)}|${z.map(Math.round)}`;
    if (f.dataset.k === k) return;
    f.dataset.k = k; f.className = "tf-" + want;
    f.style.setProperty("--ax", `${Math.round(a[0])}px`); f.style.setProperty("--ay", `${Math.round(a[1])}px`);
    f.style.setProperty("--bx", `${Math.round(z[0])}px`); f.style.setProperty("--by", `${Math.round(z[1])}px`);
  },
  /* カードを大きく出して、見てほしい所（コスト・攻撃力・体力・能力の印・効果）を丸で囲む */
  PARTS: { cost: [13, 9, "コスト"], atk: [13, 90, "攻撃力"], hp: [87, 90, "体力"], mark: [87, 9, "能力の印"] },
  drawCard(s) {
    let c = document.getElementById("tutcard");
    if (!s.card || !DEF[s.card.id]) { if (c) c.hidden = true; return; }
    if (!c) { c = document.createElement("div"); c.id = "tutcard"; document.body.appendChild(c); }
    c.hidden = false;
    const k = `${s.card.id}|${s.card.part || ""}`;
    if (c.dataset.k === k) return; c.dataset.k = k;
    const d = DEF[s.card.id], P = this.PARTS[s.card.part];
    c.innerHTML = `<div class="tc-wrap"><div class="tc-card">${cardHTML(d, { static: true })}
        ${P ? `<span class="tc-ring" style="left:${P[0]}%;top:${P[1]}%"></span><span class="tc-lab ${P[0] > 50 ? "r" : "l"} ${P[1] > 50 ? "b" : "t"}" style="left:${P[0]}%;top:${P[1]}%">${P[2]}</span>` : ""}</div>
      ${s.card.part === "text" ? `<div class="tc-text"><b>${esc(d.name)}</b><p>${esc(cardText(d))}</p></div>` : `<div class="tc-name">${esc(d.name)}</div>`}</div>`;
  },
  /* 吹き出しの置き場所：光らせた場所に重ならない所（カードを大きく出しているときは下） */
  place(b, s, els) {
    const H = innerHeight, h = b.offsetHeight || 120, top0 = 8 + (parseInt(getComputedStyle(document.documentElement).paddingTop) || 0);
    if (s.card) { b.style.top = Math.round(H - h - 12) + "px"; return; }
    if (s.hint) { const hd = document.querySelector("#app .hand"), r = hd && hd.getBoundingClientRect(); b.style.top = Math.round(r ? r.top - h - 8 : H * 0.6) + "px"; return; }   // 止めない案内は手札のすぐ上（ターン終了・墓地・相手の顔をふさがない。5秒で消える）
    const rects = els.map(e => e.getBoundingClientRect()).filter(r => r.width && r.height);
    const cands = [top0, H * 0.36 - h / 2, H - h - 12];
    const over = t => rects.reduce((a, r) => a + Math.max(0, Math.min(t + h, r.bottom + 30) - Math.max(t, r.top - 30)), 0);
    let best = cands[0], bv = Infinity;
    cands.forEach(t => { t = Math.max(top0, Math.min(H - h - 8, t)); const v = over(t); if (v < bv - 1) { bv = v; best = t; } });
    b.style.top = Math.round(best) + "px";
  },
  hide() {
    ["tutbox", "tutcatch", "tutfinger", "tutcard"].forEach(id => { const e = document.getElementById(id); if (e) e.hidden = true; });
    document.querySelectorAll(".tut-lift").forEach(e => e.classList.remove("tut-lift"));
    const tb = document.getElementById("tutbox"); if (tb) tb.classList.remove("faded", "hint");
    if (this._pv) { this._pv = null; try { hidePreview(); } catch (e) {} }
    document.documentElement.classList.remove("tut-pv");
    const sp = document.getElementById("tutspot"); if (sp) sp.style.display = "none";
  },
  next() {
    const s = this.cur(); if (!s || !s.next) return;
    if (s.final) { this.finish(); return; }
    this.i++; this.shown = false; this.update();
  },
  /* 対戦で決着しないチュートリアルの終わり：勝ちにして結果の画面へ */
  finish() {
    this.hide();
    if (!S || S.over) return;
    S.specialWin = ME; checkWin();
  },
  quit() {
    this.hide(); clearInterval(this.timer); this.active = false;
    S = null; MODE = null; app.classList.remove("battle", "pre"); app.innerHTML = "";
    if (Account.data && Account.data.fr) showStart(); else this.showList();   // はじめての流れの途中なら、証の画面へ
  },

  /* ---------- 報酬・結果 ---------- */
  reward(res) {
    const L = this.L; if (!L || res !== "win") return { lesson: L && L.id, lost: true };
    const out = { lesson: L.id, title: L.title };
    if (!Account.data || !["ready", "offline"].includes(Account.status)) return out;
    const d = Account.data; d.tutL = d.tutL || [];
    if (!d.tutL.includes(L.id)) { d.tutL.push(L.id); out.first = true; }
    if (this.FIRST.every(x => d.tutL.includes(x)) && !d.tut) d.tut = "done";   // 基本を終えたら「チュートリアルを済ませた」（誘いを出さない）
    if (!d.tutAll && this.basics().every(x => d.tutL.includes(x.id))) { d.tut = "done"; d.tutAll = 1; out.all = TUT_ALL_GOLD; Account.addGold(TUT_ALL_GOLD); }
    else Account.saveNow();
    return out;
  },
  resultHTML(r) {
    if (!r || r.lost) return `<p class="callout">もう一度やってみよう！</p>`;
    const got = (Account.data && Account.data.tutL) || [], B = this.basics(), n = B.filter(x => got.includes(x.id)).length;
    return `<div class="callout tut-reward"><b>「${esc(r.title || "")}」クリア！</b>基本 ${n} / ${B.length}
      ${r.all ? `<br><span class="tut-allgold">基本を全部クリア！ ${curIcon("gold")} ${TUT_ALL_GOLD.toLocaleString()}G を受け取りました</span>` : !(Account.data && Account.data.tutAll) ? `<br><small>基本を全部クリアで ${TUT_ALL_GOLD.toLocaleString()}G（30連分）</small>` : ""}</div>`;
  },
  /* 結果の画面のボタン（game.js の showResult から）：次にやることを大きく、指で示す */
  resultButtons(r) {
    const fr = Account.data && Account.data.fr;
    if (r && r.lost) return `<button type="button" class="btn primary res-main tut-point" data-act="cpuAgain">もう一度</button>`;
    const id = r && r.lesson, L = this.lesson(id), basic = L && L.group === "基本";
    const nx = (basic && this.basics().find(x => !this.cleared(x.id))) || this.nextOf(id);
    if (fr && this.FIRST.every(x => this.cleared(x))) return `<button type="button" class="btn primary res-main tut-point" data-act="toTitle">ホームへ進む</button>`;
    if (nx) return `<button type="button" class="btn primary res-main tut-point" data-act="tutGo" data-id="${nx.id}">次へ：${esc(nx.title)}</button>`;
    return `<button type="button" class="btn primary res-main tut-point" data-act="tutorial">チュートリアル一覧へ</button>`;
  },

  /* ---------- 一覧 ---------- */
  showList() {
    const d = Account.data || {}, got = d.tutL || [], B = this.basics(), n = B.filter(x => got.includes(x.id)).length, all = B.length;
    const groups = [...new Set(this.visible().map(x => x.group))];
    const art = id => DEF[id] && DEF[id].art ? `style="background-image:url('${esc(DEF[id].art)}')"` : "";
    let k = 0;
    openOverlay(`<div class="panel tut-list">
      <div class="topbar"><button type="button" class="btn sm" data-act="solo">← 戻る</button><b>チュートリアル</b></div>
      <div class="tl-head"><div class="tl-prog">基本 <b>${n}</b> / ${all} クリア</div><div class="gbar"><i style="width:${Math.round(n / all * 100)}%"></i></div>
        <p class="tl-gift">${d.tutAll ? "基本クリアの報酬は受け取り済み" : `基本を全部クリアで ${curIcon("gold")} <b>${TUT_ALL_GOLD.toLocaleString()}G</b>（30連分）`}</p></div>
      ${groups.map(g => `<h3 class="tl-g">${esc(g)}${g === "基本" ? `<small>全部クリアで ${TUT_ALL_GOLD.toLocaleString()}G</small>` : "<small>もっとくわしく</small>"}</h3>
        <div class="tl-items">${this.visible().filter(x => x.group === g).map(x => { k++; const c = got.includes(x.id);
          return `<button type="button" class="tl-item ${c ? "done" : ""}" data-act="tutGo" data-id="${x.id}">
            <span class="tl-art" ${art(x.icon)}></span><span class="tl-no">${c ? "✓" : k}</span>
            <span class="tl-body"><b>${esc(x.title)}${x.admin ? ` <i class="adm-tag">運営のみ</i>` : ""}</b><small>${esc(x.desc)}</small></span><span class="tl-go" aria-hidden="true">›</span></button>`; }).join("")}</div>`).join("")}
    </div>`, "start", true);
  },

  /* ---------- 前からの人を誘う（ホームに入ったとき一度だけ） ---------- */
  invite() {
    if (!Account.data || Account.data.tut || Account.data.fr || this.invited || !["ready", "offline"].includes(Account.status)) return false;
    this.invited = true;
    const box = document.createElement("div");
    box.className = "dmodal tut-invite";
    box.innerHTML = `<div class="dmodal-in confirmbox" role="alertdialog" aria-label="チュートリアル">
      <b class="dm-name">チュートリアルで遊び方を覚えよう</b>
      <p class="dm-text">カードの見かた・出しかた・攻撃のしかたを、見習い剣士が案内します。<br>基本を全部クリアで<b>${TUT_ALL_GOLD.toLocaleString()}G</b>（30連分）。</p>
      <div class="pre-btns"><button type="button" class="btn primary" data-act="tutGo" data-id="card">始める</button><button type="button" class="btn" data-act="tutSkip">あとで</button></div>
      <p class="hint">「一人で遊ぶ」の「チュートリアル」から、いつでも選べます。</p></div>`;
    document.body.appendChild(box);
    return true;
  },
  closeInvite() { document.querySelectorAll(".tut-invite").forEach(e => e.remove()); },

  handleAct(act, el) {
    if (DeckLesson.handleAct(act)) return true;
    switch (act) {
      case "tutorial": this.closeInvite(); this.showList(); return true;
      case "tutGo": this.closeInvite(); this.start(el && el.dataset.id); return true;
      case "tutSkip": this.closeInvite(); if (Account.data && !Account.data.tut) { Account.data.tut = "skip"; Account.saveNow(); } toast("「一人で遊ぶ」からいつでも遊べます"); return true;
      case "tutNext": this.next(); return true;
      case "tutQuit": this.quit(); return true;
    }
    return false;
  }
};

/* ============================================================
   デッキを組んでみよう（12-07。運営だけ：出来を見てから出すか決める）
   本物のデッキ編成の画面の上で、吹き出しと指で案内する。対戦ではないので、Tut とは別に動かす
   ============================================================ */
const DeckLesson = {
  on: false, i: 0, timer: 0, L: null,
  ed() { return Decks.editing; },
  light() { const e = this.ed(); return e ? Object.entries(e.cards).reduce((a, [id, n]) => a + (DEF[id] && DEF[id].cost <= 2 ? n : 0), 0) : 0; },
  STEPS: [
    { sel: ".dcount", next: true, say: "デッキは<b>30枚</b>ちょうど。同じカードは<b>3枚まで</b>入れられるぞ。" },
    { sel: ".dfbtn", next: true, say: "「<b>絞り込み</b>」で世界をしぼると、同じ世界のカードどうしが<b>かみ合いやすい</b>。慣れたら試すのじゃ。" },
    { sel: "#deck-pool", done: () => DeckLesson.light() >= 8,
      say: () => `まずは<b>コスト1〜2の軽いカード</b>を入れよう。タップで1枚入る。<b>8枚以上</b>あると、序盤から動ける（今 <b>${DeckLesson.light()}</b>枚）。` },
    { sel: "#deck-in", next: true, say: "いいぞ。コスト5以上の<b>重くて強いカード</b>は、<b>3〜5枚</b>くらいがめやすじゃ。多すぎると、手札で動けなくなる。" },
    { sel: ".dcount", done: () => !!Decks.showCurve, say: "枚数の数字を押すと、<b>コストのグラフ</b>が見られる。押してみよう。" },
    { sel: ".dcb, .dcount", next: true, say: "左（軽い）が高く、右（重い）が低い<b>山の形</b>になっていれば、使いやすいデッキじゃ。" },
    { sel: "#deck-pool", enter: () => { if (Decks.showCurve) { Decks.showCurve = false; Decks.refreshEdit(); } }, done: () => DeckLesson.ed() && deckCount(DeckLesson.ed()) === CONFIG.DECK_SIZE,
      say: () => `残りも入れて<b>30枚</b>にしよう（今 <b>${DeckLesson.ed() ? deckCount(DeckLesson.ed()) : 0}</b>枚）。多すぎたら「−」で抜けるぞ。` },
    { sel: '[data-act="deckSave"]', done: () => !Decks.editing, say: "できたら「<b>保存する</b>」を押そう。" },
    { sel: "#dbgrid .dbt.using .dbt-open, #dbgrid .dbt-open", next: true, final: true,
      say: () => document.querySelector("#dbgrid .dbt.using .dbt-name, #dbgrid .dbt.using")?.textContent.includes("はじめてのデッキ") ? "デッキの完成じゃ！「<b>使用中</b>」になっているから、次の対戦からこのデッキで戦えるぞ。" : "デッキの完成じゃ！押して「<b>使う</b>」にすれば、次の対戦からこのデッキで戦えるぞ。" }
  ],
  start(L) {
    this.L = L; this.i = 0; this.on = true;
    if (typeof Tour !== "undefined") Tour.end(false);
    Decks.filter.owned = true;   // 持っているカードだけを出す（持っていないカードを入れると対戦に使えないため）
    Decks.showCurve = false;
    Decks.startEdit({ id: Decks.newId("d"), name: "はじめてのデッキ", cards: {} }, true);
    clearInterval(this.timer); this.timer = setInterval(() => this.draw(), 250);
    this.draw();
  },
  draw() {
    if (!this.on) return;
    const st = this.STEPS[this.i];
    if (!st) return this.finish();
    if (st.done && st.done()) { this.i++; return this.draw(); }
    if (st.enter && this._in !== this.i) { this._in = this.i; st.enter(); }   // その段に入ったとき1回だけ（グラフを閉じて、カードの一覧を広く）
    const say = typeof st.say === "function" ? st.say() : st.say, k = `dk-${this.i}-${say.length}`;
    const face = DEF.sage && DEF.sage.art ? DEF.sage.art : "";
    let b = document.getElementById("tutbox");
    if (!b) { b = document.createElement("div"); b.id = "tutbox"; b.setAttribute("role", "status"); document.body.appendChild(b); }
    if (b.dataset.k !== k) {
      b.dataset.k = k;
      b.innerHTML = `<div class="tut-in"><span class="tut-face" aria-hidden="true" style="background-image:url('${esc(face)}')"></span>
        <div class="tut-txt"><small>知識の神官　${this.i + 1} / ${this.STEPS.length}</small><p>${say}</p>${st.next ? `<span class="tut-tapnext">${st.final ? "タップで終わる" : "タップで次へ"} ▶</span>` : ""}</div>
        <button type="button" class="tut-x" data-act="dkQuit" aria-label="やめる">やめる</button></div>`;
    }
    b.hidden = false; b.classList.remove("hint", "faded");
    const el = st.sel ? st.sel.split(",").map(x => document.querySelector(x.trim())).find(Boolean) : null;
    Tut.drawSpot(el ? [el.getBoundingClientRect()] : [], !!el && !Decks.showFilters && !document.querySelector(".dmodal"));
    Tut.drawFinger(el && !st.next ? { tap: true, hl: () => "x", _el: el } : {}, null);
    let c = document.getElementById("tutcatch");
    if (st.next) { if (!c) { c = document.createElement("button"); c.type = "button"; c.id = "tutcatch"; document.body.appendChild(c); } c.dataset.act = "dkNext"; c.hidden = false; }
    else if (c) c.hidden = true;
    const r = el && el.getBoundingClientRect(), h = b.offsetHeight || 120;
    b.style.top = Math.round(r && r.top < innerHeight / 2 ? Math.min(innerHeight - h - 12, r.bottom + 12) : 12) + "px";   // 指す場所に重ならないよう、上か下に
  },
  next() { const st = this.STEPS[this.i]; if (!st || !st.next) return; if (st.final) return this.finish(); this.i++; this.draw(); },
  stop() {
    this.on = false; clearInterval(this.timer); Tut.hide();
    const c = document.getElementById("tutcatch"); if (c) c.dataset.act = "tutNext";
    Decks.filter.owned = false;
  },
  finish() {
    this.stop();
    const d = Account.data;
    if (d) { d.tutL = [...new Set([...(d.tutL || []), "deck"])]; Account.save(); }
    toast("「デッキを組んでみよう」クリア！");
  },
  handleAct(act) {
    if (act === "dkNext") { this.next(); return true; }
    if (act === "dkQuit") { this.stop(); return true; }
    return false;
  }
};
