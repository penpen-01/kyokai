# 対戦シミュレーター（開発用）

カード工房の「検証」タブと同じ計算を、パソコンからまとめて回すためのスクリプト。

1. リポジトリのフォルダで `python3 -m http.server 8765`
2. `node tools/sim/run.js '{"rule":"current"}' 40 normal` → 型別デッキで総当たり（組み合わせごと40試合）
   - 4つ目の引数に `presets` を付けると CPU 用デッキで総当たり
   - `"config":{...}` で設定を、`"cards":{"crystal":{"cost":3}}` でカードの数値を一時的に変えて試せる
3. 結果の JSON を `python3 tools/sim/rep.py 結果.json` で要約

`harness.js` の `"rule":"open"` は旧ルールから新ルールを試すためのもの。今のゲームはすでに新ルールなので `"current"` でよい。
- `gate_eval.js`：開放戦デッキの勝率（`node tools/sim/gate_eval.js 100 out.json`）
- `rr.js`：上級・開放戦・超級デッキの総当たり（`node tools/sim/rr.js 100 out.json`。13デッキ×100試合で約10分）
- 第3弾：`set3test.js`（新しい仕組みの確認。全部 OK になるはず）・`set3sim.js`（第3弾デッキ同士の勝率）・`gate3_eval.js`（開放戦「深淵の海獣団」）・`set3ui.js`（選ぶ画面などのスクリーンショット）。どれも先に http.server 8765

## 極級の候補デッキの勝率（kyoku_eval.js、11-30）
`node tools/sim/kyoku_eval.js 組あたり試合数 コード一覧.txt [何番目だけ 例 1,3] [出力.json]`
デッキコード（KYK2:…）を1行に1つ書いたファイルを渡す。上級・開放戦・超級の CPU デッキ14個と、上級の考え方どうしで戦わせる（先後ランダム・押し出しあり）。サーバーは要らない。30戦×14デッキ＝420戦で約2〜3分、誤差はおよそ±5%

## CPU デッキの強さの並び（ladder.js、11-30）
`node tools/sim/ladder.js 組あたり試合数 [前のカード.json または -] [出力.json]`
初級〜極級の CPU デッキを、上級・開放戦・超級の14デッキと上級の考え方どうしで戦わせる。前のカード.json（カードの配列）を渡すと、そのカードに差し替えて押し出しなしで測る（調整前の世界との比較用）

## 隠しボスの強さ（boss_eval.js、12-01）
`node tools/sim/boss_eval.js 組あたり試合数 [ボス hard,ex,kyoku] [挑戦するデッキの強さ kyoku,ex]`
実際のボス戦と同じ準備（体力・最初から場にいるキャラ・体力2本と設計図）で、上級の考え方どうしで戦わせる。ボスの勝率・本気まで行った割合・平均ターン数（両方の手番を数える）。EVAL='CONFIG.BOSS_KY_HP=12' のように数値を試せる
