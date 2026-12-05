# 日課ボードの作り直し（tools/board）

日課ボード：https://claude.ai/artifact/964BugeM9QPZsgD36zFtnY（slug `417dcaf8-450e-4eb4-af45-0c61a5e370dd`）

ボードの絵の一覧（依頼するときに押して選ぶ絵・Gemini に添付する元の絵）は、作ったときのリポジトリの絵の写しです。
新しいカード・スキン・スタンプ・画面の部品が増えたり、絵を差し替えたりしたら、この手順で作り直します。

## 決まり
- **同じボード（同じ slug）に上書きする。新しいボードは作らない。**
- ボードのデータ（db の board/today・ideas）はファイルとは別に保存されているので、ファイルを publish しても消えない。db には触らない。
- ページ（index.html）の元は **tools/board/index.html**。ボードの機能を直すときはここを直してコミットし、同じ手順で publish する。
- **1つのボードに置けるファイルは 512 個まで**。だからカードの元の絵（400×560）は 16 枚ずつ o0.webp〜 にまとめて置き、ページが切り出して使う（今は全部で 160 個ほど）。
- 差し替え前の古い絵はボードから消える（元の絵は今のリポジトリの絵だけ）。ideas の f.src が古いパスでも、絵の選択は f.aid（c-カードの id）で出るので困らない。

## 手順
1. main を最新にする（`git pull`）。
2. `python3 tools/board/build.py /tmp/board-build`
   - 出力：index.html・assets.json・s0.webp〜（小さい絵のシート）・o0.webp〜（カードの元の絵のまとめ）・ui/（画面の部品などの元の絵）・publish-all.json
   - 最後に「全部で ○ ファイル」と出る。256 個以下なら publish-all.json を1回で出せる。
3. mcp__claude-artifacts__get_artifact で今の version を見る。
4. publish-all.json の中身を、そのまま mcp__claude-artifacts__publish_files の files に渡し、**mode は "replace"**（slug は上、base_version は 3. の version）。要らなくなった古いファイルもこれで消える。
   - 256 個を超えたとき：publish-1.json〜（前回から変わった・増えた分）を mode patch で順に出し、最後の回に remove.json の中身を remove に渡す。
   - **capabilities は publish では変わらない**（今は db・sample{images}・assets・downloads）。変えるときだけ read_declaration → declare_capabilities。
5. `python3 tools/board/build.py --mark /tmp/board-build` で published.json を更新し、tools/board をコミットして push。
6. ボードを開いて、「依頼する」→ 絵を選ぶ に新しい絵が出るか確かめる（オーナーに見てもらってもよい）。

## published.json がずれたとき
ボードの実際のファイルと published.json が合わないとき（手で publish した・前回 --mark を忘れた等）は、
mcp__claude-artifacts__list_files の答えをファイルに保存して `python3 tools/board/build.py --seed その.json` で作り直してから 2. へ。

## 絵の分類（assets.json の g）
- カード・第1弾〜第3弾（パックの名前から）／カード・ボス（id が b- のもの。ボスの顔の token も含む）／カード・トークン
- スキン：枠・スリーブ・対戦の背景・ホーム・別イラスト（game-data.json の skins の名前。運営のみは名前に（運営のみ））
- スタンプ（stamps の文字）／店番（ui/keeper の -idle）／画面の部品（ui/ のそのほか。名前は build.py の LAB。無ければファイル名）
- 新しい画面の部品を足したら、build.py の LAB に日本語の名前を足すと選びやすい。

## ページの中身（index.html）のメモ
- タブ：今日の依頼（①元の絵の保存・コピー ②依頼文のコピー・作り直し ③できた絵を載せる）／依頼する（種類→絵を押して選ぶ→ニュアンス・細かい指定→今すぐ／ストックへ）／ストック（賛成・却下）
- 「今すぐ」「作り直し」は sample（ページから Claude を呼ぶ）。依頼文の決まりはページの中の RULES。スタンプは文字なし（せりふは tools/art/stamp_text.py で入れる）
- 絵は assets.json の sh・c・r で s{sh}.webp の中の位置を出す（1マス 100×140、10×10）。元の絵は src のパス
