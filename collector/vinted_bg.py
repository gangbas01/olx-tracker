#!/usr/bin/env python3
"""Ставить річ з фото на фон: вирізає річ (rembg, модель isnet-general-use) і кладе на фон з м'якою тінню.

    pip install --break-system-packages "rembg[cpu]"
    python3 collector/vinted_bg.py вхід.jpg backgrounds/beton.png вихід.jpg

Друкує частку кадру, яку займає вирізана річ. Добре працює на фото речі цілком
(на вішаку чи розкладеної). Крупні плани (бірки, блискавки, ґудзики) часто псує —
для таких фото залишайте оригінал. Перевіряйте результат очима.
"""
import sys
from PIL import Image, ImageFilter, ImageOps
from rembg import remove, new_session

_sess = None
def place(src, bgpath, out):
    global _sess
    _sess = _sess or new_session("isnet-general-use")
    im = Image.open(src).convert("RGB")
    cut = remove(im, session=_sess, post_process_mask=True)
    a = cut.split()[-1]
    W, H = im.size
    bg = ImageOps.fit(Image.open(bgpath).convert("RGB"), (W, H), Image.LANCZOS)
    sh = Image.new("L", (W, H), 0); sh.paste(a.point(lambda v: int(v * 0.35)), (0, 0))
    sh = sh.filter(ImageFilter.GaussianBlur(max(6, W // 90)))
    off = Image.new("L", (W, H), 0); off.paste(sh, (W // 120, H // 80))
    bg = Image.composite(Image.new("RGB", (W, H), (0, 0, 0)), bg, off)
    bg.paste(cut.convert("RGB"), (0, 0), a)
    bg.save(out, "JPEG", quality=92)
    hist = a.histogram(); covered = sum(hist[128:]) / (W * H)
    return round(covered, 3)

if __name__ == "__main__":
    print(place(sys.argv[1], sys.argv[2], sys.argv[3]))
