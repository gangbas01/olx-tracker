#!/usr/bin/env python3
"""Зберігає фото оголошень з items.json у папку (за замовчуванням «Фотки»).
Запуск:  python save_photos.py "C:\\шлях\\до\\Фотки" [--ids yes_ids.json] [--src items.json]
  --ids  — лише оголошення з цього списку ID (файл кнопки «Скачати «Так, є»» у трекері).
           Без --ids зберігаються фото всіх оголошень.
Файли не використовуються ніде, доки ви самі не вирішите. Вже збережені пропускаються."""
import argparse, json, os, re, urllib.request

p = argparse.ArgumentParser()
p.add_argument("out", nargs="?", default="Фотки")
p.add_argument("--ids", help="JSON-список ID, що відповіли «Так, є»")
p.add_argument("--src", default=os.path.join(os.path.dirname(__file__), "..", "items.json"))
a = p.parse_args()

os.makedirs(a.out, exist_ok=True)
with open(a.src, encoding="utf-8") as f:
    items = json.load(f)
if a.ids:
    with open(a.ids, encoding="utf-8") as f:
        wanted = set(str(x) for x in json.load(f))
    items = [it for it in items if str(it["id"]) in wanted]

saved = skipped = failed = 0
for it in items:
    url = it.get("photo")
    if not url:
        continue
    safe = re.sub(r"[^\w-]", "_", str(it["id"]))
    ext = os.path.splitext(url.split("?")[0])[1] or ".jpg"
    path = os.path.join(a.out, f"{safe}{ext}")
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
