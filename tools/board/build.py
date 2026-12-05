#!/usr/bin/env python3
"""日課ボード（artifact 417dcaf8-450e-4eb4-af45-0c61a5e370dd）の中身を、今のリポジトリから作り直す。

  python3 tools/board/build.py [出力フォルダ]          # 既定 /tmp/board-build
  python3 tools/board/build.py --mark [出力フォルダ]   # publish し終えたあとに実行（tools/board/published.json を更新）
  python3 tools/board/build.py --seed list_files.json  # published.json を、artifact の list_files の答え（JSON）から作り直す

作るもの（出力フォルダ）：
  index.html     … ボードのページ（tools/board/index.html をそのまま）
  assets.json    … 絵の一覧 [{id, g 分類, n 名前, src 元の絵のパス, sh 何枚目のシート, c 列, r 行}]
  s0.webp〜      … 小さい絵を 10×10 に並べたシート（1マス 100×140）
  o0.webp〜      … カードの元の絵（400×560）を 4×4 に並べたまとめ絵。1つのボードに置けるファイルは 512 個までなので、
                   カードの絵はまとめて置く（assets.json の a = [何枚目, 列, 行]）。ページが切り出して「保存する・画像をコピー」で出す
  ui/            … 画面の部品・スキン・スタンプの元の絵（そのまま）
  publish-all.json … publish_files に渡す files（全部。mode "replace" で1回で出す。256 個を超えたら publish-N.json を使う）
  publish-1.json〜 … 前回の publish から変わった・増えたファイルだけ（1つ 250 個まで）と remove.json（消えたファイル）
くわしい手順は tools/board/README.md。
"""
import hashlib, json, os, shutil, sys
from PIL import Image

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HERE = os.path.join(REPO, "tools", "board")
args = [a for a in sys.argv[1:] if not a.startswith("--")]
OUT = os.path.abspath(args[0] if args else "/tmp/board-build")
MARK = "--mark" in sys.argv
PUB = os.path.join(HERE, "published.json")

LAB = {
    "arena-door-frame": "アリーナの扉の枠", "arena-door": "アリーナの扉", "arena-torch": "アリーナのたいまつ", "avatar-default": "最初のアイコン",
    "bg-battle": "対戦の背景（最初）", "bg-deck": "デッキの背景", "bg-home": "ホームの背景（最初）", "bg-open": "開封の背景", "bg-pack": "パックの背景",
    "bg-shop": "ショップの背景", "bg-splash": "起動画面", "btn-bell": "お知らせのボタン", "btn-gear": "設定のボタン", "btn-mail": "メールのボタン",
    "card-back": "カードの裏（最初）", "cur-gold": "Gの硬貨", "cur-stone": "魔石", "holo": "ホロの光", "logo-frame": "ロゴの飾り",
    "mode-online": "オンラインで遊ぶの札", "mode-solo": "一人で遊ぶの札", "pack-art": "第1弾のパック", "pack2-1": "第2弾-1のパック", "pack2-2": "第2弾-2のパック",
    "pack2-3": "第2弾-3のパック", "pack3": "第3弾のパック", "pill-frame": "細長い札の枠", "qboard": "クエストの掲示板", "rps-c": "じゃんけん（チョキ）",
    "rps-g": "じゃんけん（グー）", "rps-p": "じゃんけん（パー）", "sen-bg": "選定戦の背景", "sen-head": "選定戦の見出し", "sen-tray": "選定戦の台",
    "shop-dis": "ショップ：分解の札", "shop-info": "ショップ：案内の札", "shop-limited": "ショップ：限定の札", "shop-room": "ショップの部屋", "shop-skin": "ショップ：スキンの札",
    "shop-slot": "ショップ：枠", "shop-ticket": "ショップ：パック券の札", "shop-trade": "ショップ：交換の札", "tab-off": "ボタンの枠（暗）", "tab-on": "ボタンの枠（金）",
    "bt/bg-online": "対戦の帯（オンライン）", "bt/bg-solo": "対戦の帯（一人）", "bt/end-rune": "ターン終了の魔法陣", "bt/first": "先攻のしるし", "bt/medal": "メダル",
    "bt/second": "後攻のしるし", "bt/tile-frame": "札の枠", "bt/title-plate": "見出しの板", "bt/victory": "勝利の文字", "bt/vs": "VS",
    "bt/btn-big": "結果画面のボタンの板（大）", "bt/btn-small": "結果画面のボタンの板（小）", "bt/ic-hand": "対戦：手札のアイコン", "bt/ic-deck": "対戦：山札のアイコン",
    "bt/ic-grave": "対戦：墓地のアイコン", "bt/stamp-ic": "対戦：スタンプのボタン",
    "ic/cards": "下のメニュー：カード", "ic/decks": "下のメニュー：デッキ", "ic/home": "下のメニュー：ホーム", "ic/online": "アイコン：オンライン",
    "ic/packs": "下のメニュー：パック", "ic/shop": "下のメニュー：ショップ", "ic/solo": "アイコン：一人",
}
SKIN_G = {"frame": "スキン：枠", "sleeve": "スキン：スリーブ", "bg": "スキン：対戦の背景", "home": "スキン：ホーム", "alt": "スキン：別イラスト"}


def sha(p):
    return hashlib.sha256(open(p, "rb").read()).hexdigest()


def collect():
    d = json.load(open(os.path.join(REPO, "game-data.json")))
    setname = {p.get("set"): p["name"].split(" ")[0] for p in d.get("packs", [])}
    skins = {s.get("art"): s for s in d.get("skins", []) if s.get("art")}
    stamps = {s.get("art"): s for s in d.get("stamps", []) if s.get("art")}
    items = []
    for c in d["cards"]:
        a = c.get("art")
        if not a or not os.path.exists(os.path.join(REPO, a)):
            continue
        if c["id"].startswith("b-"):
            g = "カード・ボス"          # ボスの顔（token のものも入れる）
        elif c.get("token"):
            g = "カード・トークン"
        else:
            g = "カード・" + (setname.get(c.get("set")) or "第1弾")
        items.append({"id": "c-" + c["id"], "g": g, "n": c["name"], "src": a, "ra": c.get("rarity", "")})   # ra：レア度（legend・ur なら枠を豪華に）
    rank = lambda it: 2 if it["g"] == "カード・トークン" else 1 if it["g"] == "カード・ボス" else 0
    items.sort(key=rank)   # パックのカード → ボス → トークン の順（安定ソートなのでパックの中の順はそのまま）
    for root, _, files in os.walk(os.path.join(REPO, "ui")):
        for f in sorted(files):
            if not f.endswith((".webp", ".png")):
                continue
            rel = os.path.relpath(os.path.join(root, f), REPO).replace(os.sep, "/")
            sub = os.path.relpath(root, os.path.join(REPO, "ui")).replace(os.sep, "/")
            base = f.rsplit(".", 1)[0]
            k2 = base if sub == "." else f"{sub}/{base}"
            if sub == "keeper":
                if not base.endswith("-idle"):
                    continue
                g, n = "店番", base.replace("-idle", "")
            elif sub in SKIN_G:
                s = skins.get(rel)
                g, n = SKIN_G[sub], (s["name"] + ("（運営のみ）" if s.get("admin") and sub != "alt" else "")) if s else base
            elif sub == "stamp":
                s = stamps.get(rel)
                g, n = "スタンプ", (s["text"] + ("（運営のみ）" if s.get("admin") else "")) if s else base
            else:
                g, n = "画面の部品", LAB.get(k2, k2)
            items.append({"id": "u-" + k2.replace("/", "-"), "g": g, "n": n, "src": rel})
    return items


def sheets(items):
    for i, it in enumerate(items):
        it["sh"], it["c"], it["r"] = i // 100, i % 10, (i % 100) // 10
    n = (len(items) + 99) // 100
    for s in range(n):
        sheet = Image.new("RGB", (1000, 1400), (20, 23, 40))
        for it in items[s * 100:(s + 1) * 100]:
            im = Image.open(os.path.join(REPO, it["src"])).convert("RGBA")
            im.thumbnail((100, 140), Image.LANCZOS)
            cell = Image.new("RGBA", (100, 140), (20, 23, 40, 255))
            cell.alpha_composite(im, ((100 - im.width) // 2, (140 - im.height) // 2))
            sheet.paste(cell.convert("RGB"), (it["c"] * 100, it["r"] * 140))
        sheet.save(os.path.join(OUT, f"s{s}.webp"), quality=78, method=6)
    return n


CW, CH, AN = 400, 560, 4   # まとめ絵の1マスと、縦横の数


def atlases(items):
    cards = [it for it in items if it["src"].startswith("art/") and Image.open(os.path.join(REPO, it["src"])).size == (CW, CH)]
    per = AN * AN
    for i, it in enumerate(cards):
        it["a"] = [i // per, i % AN, (i % per) // AN]
    n = (len(cards) + per - 1) // per
    for k in range(n):
        im = Image.new("RGB", (CW * AN, CH * AN), (20, 23, 40))
        for it in cards[k * per:(k + 1) * per]:
            im.paste(Image.open(os.path.join(REPO, it["src"])).convert("RGB"), (it["a"][1] * CW, it["a"][2] * CH))
        im.save(os.path.join(OUT, f"o{k}.webp"), quality=90, method=6)
    return n


def main():
    if "--seed" in sys.argv:
        raw = open(args[0]).read()
        try:
            j = json.loads(raw)
            if isinstance(j, list):
                j = json.loads(j[0]["text"])
        except Exception:
            sys.exit("list_files の答えを読めません")
        man = {f["path"]: f["sha256"] for f in j["files"] if f.get("sha256")}
        json.dump(man, open(PUB, "w"), ensure_ascii=False, indent=0, sort_keys=True)
        print("published.json を作りました（%d ファイル）" % len(man))
        return
    if MARK:
        man = json.load(open(os.path.join(OUT, "manifest.json")))
        json.dump(man, open(PUB, "w"), ensure_ascii=False, indent=0, sort_keys=True)
        print("published.json を更新しました（%d ファイル）。コミットしてください。" % len(man))
        return
    if os.path.exists(OUT):
        shutil.rmtree(OUT)
    os.makedirs(OUT)
    items = collect()
    n = sheets(items)
    na = atlases(items)
    json.dump(items, open(os.path.join(OUT, "assets.json"), "w"), ensure_ascii=False, separators=(",", ":"))
    shutil.copy(os.path.join(HERE, "index.html"), os.path.join(OUT, "index.html"))
    files = ["index.html", "assets.json"] + [f"s{i}.webp" for i in range(n)] + [f"o{i}.webp" for i in range(na)]
    os.makedirs(os.path.join(OUT, "fonts"), exist_ok=True)   # スタンプの文字入れで使う字体（12-05）
    for fn in ("MPLUSRounded1c-Black.ttf", "MochiyPopOne-Regular.ttf"):
        shutil.copy(os.path.join(REPO, "tools", "art", "fonts", fn), os.path.join(OUT, "fonts", fn))
        files.append("fonts/" + fn)
    for it in items:
        if "a" in it:
            continue
        dst = os.path.join(OUT, it["src"])
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy(os.path.join(REPO, it["src"]), dst)
        files.append(it["src"])
    man = {f: sha(os.path.join(OUT, f)) for f in files}
    json.dump(man, open(os.path.join(OUT, "manifest.json"), "w"), ensure_ascii=False)
    old = json.load(open(PUB)) if os.path.exists(PUB) else {}
    todo = [f for f in files if old.get(f) != man[f]]
    gone = sorted(set(old) - set(man))
    for i in range(0, len(todo), 250):
        json.dump([{"as": f, "path": os.path.join(OUT, f)} for f in todo[i:i + 250]],
                  open(os.path.join(OUT, f"publish-{i // 250 + 1}.json"), "w"), ensure_ascii=False)
    json.dump(gone, open(os.path.join(OUT, "remove.json"), "w"), ensure_ascii=False)
    json.dump([{"as": f, "path": os.path.join(OUT, f)} for f in files], open(os.path.join(OUT, "publish-all.json"), "w"), ensure_ascii=False)
    print(f"絵 {len(items)} 枚・シート {n} 枚・まとめ絵 {na} 枚・全部で {len(files)} ファイル → {OUT}")
    if len(files) > 500:
        print("注意：ボードに置けるファイルは 512 個まで。AN を増やすなどして減らすこと")
    print(f"publish するファイル {len(todo)} 個（publish-*.json）・消すファイル {len(gone)} 個（remove.json）")


if __name__ == "__main__":
    main()
