#!/usr/bin/env python3
"""Ставить річ з фото на фон: вирізає річ (rembg, модель isnet-general-use) і кладе на фон.

    pip install --break-system-packages "rembg[cpu]"
    python3 collector/vinted_bg.py вхід.jpg фон.jpg вихід.jpg

Пікселі самої речі не змінюються (без генеративних моделей). Щоб монтаж не впадав у око:
  * край маски трохи звужується й пом'якшується — без «ореолу» старого фону;
  * тінь — м'яка, навколо речі, як від стельового світла при зйомці згори (без зсуву вбік);
  * НОВИЙ ФОН підганяється під світло оригіналу (яскравість і тепло/холод), а не річ під фон;
  * на фон додається легкий шум камери, як на фото речі.
Результат — 1200×1600 (3:4): кадр обрізається навколо речі, щоб вона займала ~80% висоти,
з фону береться центральна частина (масштаб дощок/текстури ближчий до речі, без країв кімнати).
Друкує частку кадру, яку займає річ. Крупні плани (бирки, блискавки) часто псує — для них лишайте оригінал.
Найкраще виглядає фон, знятий строго згори, з тієї ж висоти й при тому ж світлі, без сторонніх предметів.
"""
import sys
import numpy as np
from PIL import Image, ImageFilter, ImageOps
from rembg import remove, new_session

_sess = None


def _mask(im):
    global _sess
    _sess = _sess or new_session("isnet-general-use")
    a = remove(im, session=_sess, post_process_mask=True, only_mask=True).convert("L")
    W = im.width
    a = a.filter(ImageFilter.MinFilter(3))                     # прибрати 1 px старого фону з краю
    return a.filter(ImageFilter.GaussianBlur(max(0.8, W / 1200)))  # м'який, але не розмитий край


def _match_light(bg, orig, alpha):
    """Підігнати новий фон під світло оригінального кадру (річ не чіпаємо)."""
    o = np.asarray(orig, dtype=np.float32)
    m = np.asarray(alpha, dtype=np.float32) < 20              # пікселі старого фону
    b = np.asarray(bg, dtype=np.float32)
    if m.sum() < 1000:
        return bg
    om, bm = o[m].mean(0), b.reshape(-1, 3).mean(0)
    # яскравість — наполовину до оригіналу; відтінок — на 60% до тепла/холоду оригіналу
    ol, bl = om.mean(), bm.mean()
    gain_l = 1 + 0.5 * (ol / max(bl, 1) - 1)
    tint_o, tint_b = om / max(ol, 1), bm / max(bl, 1)
    gain_c = 1 + 0.6 * (tint_o / tint_b - 1)
    g = np.clip(gain_l * gain_c, 0.75, 1.25)
    return Image.fromarray(np.clip(b * g, 0, 255).astype(np.uint8))


def _grain(im, orig, alpha):
    """Шум камери на фоні — такий самий, як на фото речі."""
    o = np.asarray(orig.convert("L"), dtype=np.float32)
    sm = np.asarray(orig.convert("L").filter(ImageFilter.GaussianBlur(1.5)), dtype=np.float32)
    inside = np.asarray(alpha) > 235
    sigma = float(np.std((o - sm)[inside])) if inside.sum() > 1000 else 2.0
    sigma = min(max(sigma * 0.6, 0.8), 4.0)
    n = np.random.default_rng(1).normal(0, sigma, o.shape).astype(np.float32)[..., None]
    b = np.asarray(im, dtype=np.float32)
    return Image.fromarray(np.clip(b + n, 0, 255).astype(np.uint8))


OUT = (1200, 1600)   # результат: вертикальний 3:4, як на Vinted, достатньо великий навіть із фото OLX 525×700
FILL_H = 0.80        # річ займає ~80% висоти кадру (або ~85% ширини, що раніше)
BG_ZOOM = 0.55       # з фото фону беремо центральну частину: дошки/текстура в масштабі речі, без країв кімнати


def _frame(im, a):
    """Кадр 3:4 навколо речі: річ велика й по центру. Повертає (фото, маска) у розмірі OUT.
    Те, що виходить за межі оригіналу, заповнюється кольором старого фону — маска там 0, тож видно новий фон."""
    W, H = im.size
    box = a.point(lambda v: 255 if v > 128 else 0).getbbox()
    if not box:
        return im.resize(OUT, Image.LANCZOS), a.resize(OUT, Image.LANCZOS)
    x0, y0, x1, y1 = box
    bw, bh = x1 - x0, y1 - y0
    ch = max(bh / FILL_H, (bw / 0.85) * OUT[1] / OUT[0])
    cw = ch * OUT[0] / OUT[1]
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    l, t = int(round(cx - cw / 2)), int(round(cy - ch / 2))
    r, b = l + int(round(cw)), t + int(round(ch))
    o = np.asarray(im, dtype=np.float32)
    m = np.asarray(a) < 20
    fill = tuple(int(v) for v in (o[m].mean(0) if m.sum() > 100 else o.reshape(-1, 3).mean(0)))
    canvas = Image.new("RGB", (r - l, b - t), fill)
    canvas.paste(im, (-l, -t))
    mask = Image.new("L", (r - l, b - t), 0)
    mask.paste(a, (-l, -t))
    return canvas.resize(OUT, Image.LANCZOS), mask.resize(OUT, Image.LANCZOS)


def place(src, bgpath, out):
    im0 = Image.open(src).convert("RGB")
    a0 = _mask(im0)
    im, a = _frame(im0, a0)
    W, H = im.size
    bgi = ImageOps.exif_transpose(Image.open(bgpath)).convert("RGB")
    bw, bh = bgi.size
    zw, zh = int(bw * BG_ZOOM), int(bh * BG_ZOOM)
    bgi = bgi.crop(((bw - zw) // 2, (bh - zh) // 2, (bw + zw) // 2, (bh + zh) // 2))
    bg = ImageOps.fit(bgi, (W, H), Image.LANCZOS)
    bg = _match_light(bg, im, a)
    bg = _grain(bg, im, a)
    # тінь: широка ледь помітна + вузька контактна під краєм, без зсуву
    k = min(W, H)
    wide = a.filter(ImageFilter.GaussianBlur(k / 35)).point(lambda v: int(v * 0.22))
    near = a.filter(ImageFilter.GaussianBlur(k / 160)).point(lambda v: int(v * 0.30))
    sh = np.maximum(np.asarray(wide, np.float32), np.asarray(near, np.float32)) / 255.0
    b = np.asarray(bg, np.float32) * (1 - sh[..., None])
    bg = Image.fromarray(b.astype(np.uint8))
    bg.paste(im, (0, 0), a)
    bg.save(out, "JPEG", quality=92)
    hist = a0.histogram()  # частка речі в ОРИГІНАЛЬНОМУ кадрі — для перевірки якості вирізки
    return round(sum(hist[128:]) / (im0.width * im0.height), 3)


if __name__ == "__main__":
    print(place(sys.argv[1], sys.argv[2], sys.argv[3]))
