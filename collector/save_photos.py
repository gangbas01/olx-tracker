#!/usr/bin/env python3
"""Зберігає фото оголошень з items.json у папку (за замовчуванням «Фотки»).
Запуск:  python save_photos.py "C:\\шлях\\до\\Фотки" [шлях_до_items.json]
Файли не використовуються ніде, доки ви самі не вирішите. Вже збережені пропускаються."""
import json, os, re, sys, urllib.request

out = sys.argv[1] if len(sys.argv) > 1 else "Фотки"
src = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), "..", "items.json")
os.makedirs(out, exist_ok=True)

with open(src, encoding="utf-8") as f:
    items = json.load(f)

saved = skipped = failed = 0
for it in items:
    url = it.get("photo")
    if not url:
        continue
    safe = re.sub(r"[^\w-]", "_", str(it["id"]))
    ext = os.path.splitext(url.split("?")[0])[1] or ".jpg"
    path = os.path.join(out, f"{safe}{ext}")
    if os.path.exists(path):
        skipped += 1
        continue
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Referer": "https://www.olx.ua/"})
        with urllib.request.urlopen(req, timeout=20) as r, open(path, "wb") as w:
            w.write(r.read())
        saved += 1
    except Exception as e:
        failed += 1
        print("помилка", it["id"], e)

print(f"збережено: {saved}, вже були: {skipped}, помилок: {failed}")
