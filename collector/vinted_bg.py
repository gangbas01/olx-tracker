#!/usr/bin/env python3
"""Ставить річ з фото на фон: вирізає річ (rembg, модель isnet-general-use) і кладе на фон.

    pip install --break-system-packages "rembg[cpu]"
    python3 collector/vinted_bg.py вхід.jpg фон.jpg вихід.jpg

Пікселі самої речі не змінюються (без генеративних моделей). Щоб монтаж не впадав у око:
  * край маски трохи звужується й пом'якшується — без «ореолу» старого фону;
  * тінь — м'яка, навколо речі, як від стельового світла при зйомці згори (без зсуву вбік);
  * НОВИЙ ФОН підганяється під світло оригіналу (яскравість і тепло/холод), а не річ під фон;
  * на фон додається легкий шум камери, як на фото речі.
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


def place(src, bgpath, out):
    im = Image.open(src).convert("RGB")
    W, H = im.size
    a = _mask(im)
    bg = ImageOps.fit(ImageOps.exif_transpose(Image.open(bgpath)).convert("RGB"), (W, H), Image.LANCZOS)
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
    hist = a.histogram()
    return round(sum(hist[128:]) / (W * H), 3)


if __name__ == "__main__":
    print(place(sys.argv[1], sys.argv[2], sys.argv[3]))
