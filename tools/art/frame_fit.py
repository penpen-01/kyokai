#!/usr/bin/env python3
"""アイコンの枠の大きさをそろえる（12-05 オーナー：枠ごとに大きさがバラバラ。アルビオンの枠くらいがちょうどいい）。

決まり（512×512 の枠の画像で）：
  - 真ん中の穴（顔が見える丸）の半径 … 幅の 0.24（今までの枠は全部これにそろえてある）
  - 飾りも含めた外側の半径         … 幅の 0.42 くらいまで（アルビオン 0.416・ちょうどいい）。0.45 を超えると大きすぎ（白翼 0.48 は失敗）

使い方：
  python3 tools/art/frame_fit.py 生成した絵.png --out ui/frame/fr-xxx.webp
    → 緑（#00FF00）を抜き、穴の半径が 0.24 になるように拡大・縮小して真ん中に置く。
      外側が 0.44 を超えたら自動で 0.43 まで縮める（穴が 0.21 より小さくなるなら止めて、作り直しを知らせる）
  python3 tools/art/frame_fit.py 生成した絵.png --outer 0.42 --out …
    → 外側を 0.42 に合わせる（穴もいっしょに小さくなる。顔が少し隠れる）。大きすぎた枠を直すときに
  --preview 比較.png … アルビオンの枠と並べた確認用の画像（アイコンに重ねた見た目）も出す
"""
import argparse, os, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

S = 512
HOLE = 0.24
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def key(im):
    im = im.convert("RGBA"); a = np.asarray(im).astype(np.int16)
    if (a[..., 3] < 250).mean() > 0.05:
        return im
    r, g, b = a[..., 0], a[..., 1], a[..., 2]; mx = np.maximum(r, b)
    out = a.copy()
    out[..., 3] = np.where((g > 140) & (g - mx > 60), 0, np.where((g > 110) & (g - mx > 30), 110, 255))
    out[..., 1] = np.where(g - mx > 10, np.minimum(g, mx + 10), g)
    return Image.fromarray(out.clip(0, 255).astype(np.uint8))


def measure(im):
    a = np.asarray(im)[..., 3]; H, W = a.shape
    lab, _ = ndimage.label(a < 40); c = lab[H // 2, W // 2]
    if not c:
        sys.exit("真ん中に穴が見つかりません（緑が抜けていないか、真ん中が塗られています）")
    ys, xs = np.nonzero(lab == c)
    cx, cy = xs.mean(), ys.mean(); hr = ((xs.max() - xs.min()) + (ys.max() - ys.min())) / 4
    oy, ox = np.nonzero(a > 40)
    outer = np.percentile(np.hypot(ox - cx, oy - cy), 99.5)
    return cx, cy, hr, outer


def fit(src, outer_target=None):
    im = key(Image.open(src))
    cx, cy, hr, outer = measure(im)
    k = (HOLE * S) / hr if not outer_target else (outer_target * S) / outer
    big = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    out.paste(big, (round(S / 2 - cx * k), round(S / 2 - cy * k)), big)
    _, _, hr2, outer2 = measure(out)
    return out, hr2 / S, outer2 / S


def preview(items, path):
    """アイコン（丸い顔）に重ねた見た目。ゲームと同じく、枠は顔の 1.74 倍の大きさ"""
    face = 150; fw = int(face * 1.74); pad = 20; cell = fw + pad
    sheet = Image.new("RGBA", (cell * len(items) + pad, cell + 40), (20, 23, 40, 255))
    d = ImageDraw.Draw(sheet)
    for i, (name, im) in enumerate(items):
        x0 = pad + i * cell; cx = x0 + fw // 2; cy = pad + fw // 2
        d.ellipse((cx - face // 2, cy - face // 2, cx + face // 2, cy + face // 2), fill=(90, 110, 170, 255))
        sheet.alpha_composite(im.resize((fw, fw), Image.LANCZOS), (x0, pad))
        d.text((x0, cell + 10), name, fill=(240, 230, 210, 255))
    sheet.convert("RGB").save(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("img"); ap.add_argument("--out", required=True)
    ap.add_argument("--outer", type=float); ap.add_argument("--preview")
    ap.add_argument("--lux", action="store_true", help="豪華（レジェンド級）の枠：はみ出す飾りを許して、外側 0.47 まではそのまま（狐の鳥居 0.442）")
    A = ap.parse_args()
    out, h, o = fit(A.img, A.outer)
    lim, to = (0.47, 0.46) if A.lux else (0.44, 0.43)
    if not A.outer and o > lim:   # 12-05 オーナー：大きいものは白翼のときのように自動で縮める
        out, h, o = fit(A.img, to)
        if h < 0.21:
            sys.exit(f"外側が大きすぎて、縮めると顔の穴が小さくなりすぎます（穴 {h:.3f}）。作り直してください")
        print("外側が大きかったので 0.43 に縮めました")
    out.save(A.out, quality=92)
    msg = "ちょうどいい" if o <= lim else "大きすぎ"
    print(f"穴の半径 {h:.3f}・外側の半径 {o:.3f}（アルビオン 0.416）→ {msg}  {A.out}")
    if A.preview:
        alb = Image.open(os.path.join(REPO, "ui/frame/fr-albion.webp")).convert("RGBA")
        preview([("albion (mihon)", alb), ("kore", out)], A.preview)


if __name__ == "__main__":
    main()
