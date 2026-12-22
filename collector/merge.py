#!/usr/bin/env python3
"""Додає нові оголошення від збирача в items.json.

    python3 collector/merge.py found.json [found2.json ...]

found.json — або масив оголошень, або {"items": [...], "gone": [id, ...]}.
Оголошення, які вже є в items.json (за id), не чіпає — так статуси в трекері
(і «Видалити») зберігаються. Нові дописує на початок списку, свіжіші першими.
Зняті з OLX позначає полем "gone"; оголошення, додані понад 90 днів тому, прибирає.
"""
import json, sys, datetime, pathlib

root = pathlib.Path(__file__).resolve().parent.parent
items_path = root / "items.json"
items = json.loads(items_path.read_text(encoding="utf-8"))
have = {i["id"] for i in items}

found, gone = [], set()
for p in sys.argv[1:]:
    d = json.loads(pathlib.Path(p).read_text(encoding="utf-8"))
    if isinstance(d, dict):
        found += d.get("items", [])
        gone |= set(d.get("gone", []))
    else:
        found += d

# Старим оголошенням дописуємо всі фото (раніше було лише перше)
found_by_id = {i["id"]: i for i in found if i.get("id")}
for it in items:
    f = found_by_id.get(it["id"])
    if f and f.get("photos") and not it.get("photos"):
        it["photos"] = f["photos"]
        it.setdefault("photo", f["photos"][0])

today = datetime.date.today().isoformat()
cutoff = (datetime.date.today() - datetime.timedelta(days=90)).isoformat()
marked = 0
for it in items:
    it.setdefault("added", today)
    if it["id"] in gone and not it.get("gone"):
        it["gone"] = today
        marked += 1
    elif it.get("gone") and it["id"] in found_by_id and it["id"] not in gone:
        del it["gone"]  # знову в пошуку OLX: продавець повернув оголошення (або минула перевірка помилилась)
before = len(items)
items = [i for i in items if i["added"] >= cutoff]
pruned = before - len(items)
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
print(f"нових: {len(new)}, знятих з OLX: {marked}, прибрано старих: {pruned}, всього в items.json: {len(items)}")
for b, n in sorted(by_brand.items(), key=lambda x: -x[1]):
    print(f"  {b}: {n}")
