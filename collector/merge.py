#!/usr/bin/env python3
"""Додає нові оголошення від збирача в items.json.

    python3 collector/merge.py found.json [found2.json ...]

Оголошення, які вже є в items.json (за id), не чіпає — так статуси в трекері
(і «Видалити») зберігаються. Нові дописує на початок списку, свіжіші першими.
"""
import json, sys, datetime, pathlib

root = pathlib.Path(__file__).resolve().parent.parent
items_path = root / "items.json"
items = json.loads(items_path.read_text(encoding="utf-8"))
have = {i["id"] for i in items}

found = []
for p in sys.argv[1:]:
    found += json.loads(pathlib.Path(p).read_text(encoding="utf-8"))

today = datetime.date.today().isoformat()
new, seen = [], set()
for it in sorted(found, key=lambda i: i.get("created", ""), reverse=True):
    if not it.get("id") or it["id"] in have or it["id"] in seen:
        continue
    if not it.get("title") or not it.get("url", "").startswith("https://www.olx.ua/"):
        continue
    it["added"] = today
    seen.add(it["id"])
    new.append(it)

items = new + items
items_path.write_text(json.dumps(items, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

by_brand = {}
for it in new:
    by_brand[it.get("brand", "?")] = by_brand.get(it.get("brand", "?"), 0) + 1
print(f"нових: {len(new)}, всього в items.json: {len(items)}")
for b, n in sorted(by_brand.items(), key=lambda x: -x[1]):
    print(f"  {b}: {n}")
