#!/usr/bin/env python3
"""スタンプに文字を入れる（12-05）。

Gemini には「文字なし・緑背景」でスタンプの絵だけ描いてもらい、
せりふはこのスクリプトでフォントを使って重ねる（Gemini は日本語の文字が苦手なため）。

決まり（オーナー 12-05）：
- 文字はキャラの体に少しかぶってよい。**顔にはかけない**。
- 絵を切らない（下半身を切って空きを作るのはダメ）。
- 文字は Gemini が出していたような、太い丸ゴシック・濃い色＋白いふち。雰囲気で変えてよい。

使い方：
  python3 tools/art/stamp_text.py 絵.png --text "ひれ伏し|なさい！" --face 300,330,260,260 \
      --color 7a0e20 --out ui/stamp/s-scarlet.webp
  --text   : | で区切ると、そこで列（縦書き）・行（横書き）を分ける
  --face   : 顔の範囲 x,y,幅,高さ（元の絵の画素で）。Claude が絵を見て決める。目・口・あごを含める
  --avoid  : ほかに隠したくない所（しぐさの手・持ち物など）。何回でも。顔と同じく文字を置かない
  --color  : 文字の色（キャラの服や髪の濃い色）。省略すると絵から選ぶ
  --font   : mplus（標準・太い丸ゴシック）/ mochiy（ぽってり・かわいい）/ フォントファイルのパス
  --layout : col（標準。今までのスタンプと同じ、右の端に縦1列。顔にかかるなら左の端）/ auto（いろいろ試す）/ right / left / top / bottom / lr / tl
  --max    : 文字の大きさの上限（絵の幅に対する割合。標準 0.2＝今までのスタンプと同じくらい）
  --vertical / --horizontal : 縦書き・横書きを固定（auto は両方試す）
出力：256×256 透明 WebP。同じ名前の .preview.png（緑の上に置いた確認用・大きめ）も出す。
"""
import argparse, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
FONTS = {"mplus": "MPLUSRounded1c-Black.ttf", "mochiy": "MochiyPopOne-Regular.ttf"}
W = 1024  # 作業の大きさ


def key_green(im):
    im = im.convert("RGBA")
    a = np.asarray(im).astype(np.int16)
    r, g, b, al = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
    if (al < 250).mean() > 0.05:  # もう透明
        return im
    green = (g > 140) & (g - np.maximum(r, b) > 60)
    edge = (g > 110) & (g - np.maximum(r, b) > 30) & ~green
    out = a.copy()
    out[..., 3] = np.where(green, 0, np.where(edge, 110, 255))
    # 縁の緑かぶりを消す
    m = edge | ((g - np.maximum(r, b)) > 10)
    out[..., 1] = np.where(m, np.minimum(g, np.maximum(r, b) + 10), g)
    return Image.fromarray(out.clip(0, 255).astype(np.uint8), "RGBA")


def pick_color(im, face):
    a = np.asarray(im.convert("RGBA")).reshape(-1, 4).astype(int)
    a = a[a[:, 3] > 200][:, :3]
    if not len(a):
        return (80, 20, 30)
    mx, mn = a.max(1), a.min(1)
    sat = (mx - mn) / np.maximum(mx, 1)
    c = a[(sat > 0.45) & (mx > 60) & (mx < 200)]
    if len(c) < 50:
        return (60, 30, 40)
    q = (c // 32) * 32 + 16
    vals, cnt = np.unique(q, axis=0, return_counts=True)
    col = vals[cnt.argmax()].astype(float)
    col = col * (110 / max(col.max(), 1))  # 濃く
    return tuple(int(v) for v in col)


def text_box(d, txt, font, vertical, stroke):
    if vertical:
        b = d.textbbox((0, 0), txt, font=font, direction="ttb", features=["vert"], stroke_width=stroke)
    else:
        b = d.textbbox((0, 0), txt, font=font, stroke_width=stroke)
    return b


def plan(parts, vertical, size, fontpath, d):
    """各かたまり（列か行）の大きさを返す"""
    f = ImageFont.truetype(fontpath, size)
    st = max(4, round(size * 0.13))
    boxes = [text_box(d, p, f, vertical, st) for p in parts]
    return f, st, boxes


def candidates(parts, layout, vmode):
    if layout == "col":   # 12-05 オーナー：今までのスタンプのように、右の端に縦1列（大きすぎない）
        yield "colR", True
        yield "colL", True
        if len("".join(parts)) > 5 or len(parts) > 1:   # 長いせりふは縦2列（右から読む）。上か下に寄せる
            for L in ("c2Rt", "c2Rb", "c2Lt", "c2Lb"):
                yield L, True
        return
    lays = ["right", "left", "top", "bottom", "lr", "tl"] if layout == "auto" else [layout]
    for L in lays:
        if L in ("lr", "tl"):
            if len(parts) < 2:
                continue
            yield L, None
        else:
            for v in ([True, False] if vmode is None else [vmode]):
                if L in ("right", "left") and not v and vmode is None:
                    continue
                if L in ("top", "bottom") and v and vmode is None:
                    continue
                yield L, v


def place(L, v, parts, size, fontpath, d, M):
    """かたまりごとの (x, y, 文字, 縦?) を返す。入らなければ None"""
    out = []
    if L in ("colR", "colL"):   # 全部を1列の縦書き（| は無視）。上下のまん中に
        t = "".join(parts)
        f, st, bx = plan([t], True, size, fontpath, d)
        w, h, b = bx[0][2] - bx[0][0], bx[0][3] - bx[0][1], bx[0]
        if h > W - 2 * M:
            return None
        x = W - M - w if L == "colR" else M
        y = (W - h) / 2
        return [(x - b[0], y - b[1], t, True, f, st, (x, y, x + w, y + h))]
    if L.startswith("c2"):
        t = "".join(parts)
        two = parts if len(parts) == 2 else [t[:(len(t) + 1) // 2], t[(len(t) + 1) // 2:]]
        f, st, bx = plan(two, True, size, fontpath, d)
        ws = [b[2] - b[0] for b in bx]; hs = [b[3] - b[1] for b in bx]
        gap = size * 0.06
        tot = sum(ws) + gap
        if max(hs) + size * 0.35 > W - 2 * M:
            return None
        cx = (W - M) if L[2] == "R" else (M + tot)
        for i, p in enumerate(two):   # 右の列から
            cx -= ws[i]
            y = M + i * size * 0.35 if L[3] == "t" else W - M - hs[i] - (1 - i) * size * 0.35
            out.append((cx - bx[i][0], y - bx[i][1], p, True, f, st, (cx, y, cx + ws[i], y + hs[i])))
            cx -= gap
        return out
    if L in ("right", "left", "top", "bottom"):
        f, st, bx = plan(parts, v, size, fontpath, d)
        ws = [b[2] - b[0] for b in bx]; hs = [b[3] - b[1] for b in bx]
        gap = size * 0.08
        if v:  # 縦の列。日本語の縦書きは右の列から読む
            tot = sum(ws) + gap * (len(parts) - 1)
            x = W - M - tot if L == "right" else M
            if max(hs) > W - 2 * M or tot > W - 2 * M:
                return None
            cols = []
            for i, p in enumerate(parts):
                cols.append((p, ws[i], hs[i], bx[i]))
            xs = []; cx = x + tot
            for p, w, h, b in cols:  # 右から
                cx -= w; xs.append((cx, p, h, b)); cx -= gap
            for i, (cx, p, h, b) in enumerate(xs):
                y = M + i * size * 0.35  # 少しずつ下げる（Gemini の見本のような段差）
                if y + h > W - M:
                    y = W - M - h
                out.append((cx - b[0], y - b[1], p, True, f, st, (cx, y, cx + ws[i], y + h)))
        else:
            tot = sum(hs) + gap * (len(parts) - 1)
            if max(ws) > W - 2 * M or tot > W - 2 * M:
                return None
            y = M if L == "top" else W - M - tot
            for i, p in enumerate(parts):
                w, h, b = ws[i], hs[i], bx[i]
                x = W - M - w if i % 2 == 0 else max(M, W - M - w - size * 0.6)
                if len(parts) > 1 and i % 2 == 1:
                    x = W - M - w
                out.append((x - b[0], y - b[1], p, False, f, st, (x, y, x + w, y + h)))
                y += h + gap
        return out
    # lr：前半を右に縦、残りを下に横（Gemini の「ひれ伏し／なさい！」の形）
    first, rest = parts[0], "".join(parts[1:])
    fv, stv, bv = plan([first], True, size, fontpath, d)
    fh, sth, bh = plan([rest], False, size, fontpath, d)
    wv, hv = bv[0][2] - bv[0][0], bv[0][3] - bv[0][1]
    wh, hh = bh[0][2] - bh[0][0], bh[0][3] - bh[0][1]
    if L == "lr":
        xv, yv = W - M - wv, M
        xh, yh = W - M - wh, W - M - hh
        if yv + hv > yh + size * 0.15 or wh > W - 2 * M:
            return None
        return [(xv - bv[0][0], yv - bv[0][1], first, True, fv, stv, (xv, yv, xv + wv, yv + hv)),
                (xh - bh[0][0], yh - bh[0][1], rest, False, fh, sth, (xh, yh, xh + wh, yh + hh))]
    # tl：前半を上に横、残りを左に縦
    fh, sth, bh = plan([first], False, size, fontpath, d)
    fv, stv, bv = plan([rest], True, size, fontpath, d)
    wv, hv = bv[0][2] - bv[0][0], bv[0][3] - bv[0][1]
    wh, hh = bh[0][2] - bh[0][0], bh[0][3] - bh[0][1]
    xh, yh = M, M
    xv, yv = M, yh + hh + size * 0.1
    if yv + hv > W - M or wh > W - 2 * M:
        return None
    return [(xh - bh[0][0], yh - bh[0][1], first, False, fh, sth, (xh, yh, xh + wh, yh + hh)),
            (xv - bv[0][0], yv - bv[0][1], rest, True, fv, stv, (xv, yv, xv + wv, yv + hv))]


def overlap(a, b):
    w = min(a[2], b[2]) - max(a[0], b[0]); h = min(a[3], b[3]) - max(a[1], b[1])
    return max(0, w) * max(0, h)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("img"); ap.add_argument("--text", required=True); ap.add_argument("--face", required=True)
    ap.add_argument("--color"); ap.add_argument("--font", default="mplus"); ap.add_argument("--layout", default="col")
    ap.add_argument("--max", type=float, default=0.2)
    g = ap.add_mutually_exclusive_group(); g.add_argument("--vertical", action="store_true"); g.add_argument("--horizontal", action="store_true")
    ap.add_argument("--avoid", action="append", default=[], help="ほかに隠したくない所（しぐさの手など） x,y,幅,高さ。何回でも");
    ap.add_argument("--out", required=True); ap.add_argument("--size", type=int, default=256)
    A = ap.parse_args()

    src = key_green(Image.open(A.img))
    k = W / max(src.size)
    src = src.resize((round(src.width * k), round(src.height * k)), Image.LANCZOS)
    base = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    ox, oy = (W - src.width) // 2, (W - src.height) // 2
    base.alpha_composite(src, (ox, oy))
    fx, fy, fw, fh = [float(v) for v in A.face.split(",")]
    face = (fx * k + ox, fy * k + oy, (fx + fw) * k + ox, (fy + fh) * k + oy)
    pad = 0.12 * (face[2] - face[0])
    face = (face[0] - pad, face[1] - pad, face[2] + pad, face[3] + pad)
    def box(t, padk):
        x, y, w, h = [float(v) for v in t.split(",")]
        b = (x * k + ox, y * k + oy, (x + w) * k + ox, (y + h) * k + oy); p = padk * (b[2] - b[0])
        return (b[0] - p, b[1] - p, b[2] + p, b[3] + p)
    avoid = [face] + [box(t, 0.05) for t in A.avoid]
    col = tuple(int(A.color[i:i + 2], 16) for i in (0, 2, 4)) if A.color else pick_color(src, face)
    fontpath = FONTS.get(A.font, A.font)
    if not os.path.isabs(fontpath) and not os.path.exists(fontpath):
        fontpath = os.path.join(HERE, "fonts", fontpath)
    parts = [p for p in A.text.split("|") if p]
    vmode = True if A.vertical else False if A.horizontal else None
    alpha = np.asarray(base)[..., 3] > 128
    d = ImageDraw.Draw(base)
    M = 18
    best = None
    for L, v in candidates(parts, A.layout, vmode):
        for size in range(min(260, int(W * A.max)), 40, -4):
            P = place(L, v, parts, size, fontpath, d, M)
            if not P:
                continue
            if any(overlap(p[6], z) > 0 for p in P for z in avoid):
                continue
            cover = sum(alpha[int(max(0, p[6][1])):int(p[6][3]), int(max(0, p[6][0])):int(p[6][2])].sum() for p in P)
            area = sum((p[6][2] - p[6][0]) * (p[6][3] - p[6][1]) for p in P)
            score = size * (1 - 0.35 * cover / max(area, 1))  # 体に少しかぶるのはよい。大きく読めるほうを選ぶ
            if L == "lr":
                score *= 1.04
            if L in ("colL", "c2Lt", "c2Lb"):
                score *= 0.9   # 右を優先
            if not best or score > best[0]:
                best = (score, L, size, P)
            break
    if not best:
        sys.exit("文字が顔を避けて入りません。--face を確かめるか、せりふを短くしてください")
    _, L, size, P = best
    for x, y, t, vert, f, st, _ in P:
        kw = dict(direction="ttb", features=["vert"]) if vert else {}
        d.text((x, y), t, font=f, fill=col + (255,), stroke_width=st, stroke_fill=(255, 255, 255, 255), **kw)
    out = base.resize((A.size, A.size), Image.LANCZOS)
    out.save(A.out, quality=92)
    pv = Image.new("RGBA", (W, W), (0, 255, 0, 255)); pv.alpha_composite(base)
    dr = ImageDraw.Draw(pv); [dr.rectangle(z, outline=(255, 0, 255, 255), width=3) for z in avoid]
    pv.convert("RGB").resize((512, 512), Image.LANCZOS).save(os.path.splitext(A.out)[0] + ".preview.png")
    print(f"layout={L} size={size} color=#{col[0]:02x}{col[1]:02x}{col[2]:02x} -> {A.out}")


if __name__ == "__main__":
    main()
