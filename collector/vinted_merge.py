#!/usr/bin/env python3
"""Записує vinted.json для вкладки Vinted у трекері.

    python3 collector/vinted_merge.py export.txt

export.txt — результат collector/vinted_export.js: або сам JSON-масив, або файл,
який інструмент зберіг автоматично ([{"type":"text","text":"\"[...]   \""}]).
"""
import json, sys, pathlib, datetime

raw = pathlib.Path(sys.argv[1]).read_text(encoding="utf-8")
data = None
try:
    d = json.loads(raw)
    if isinstance(d, list) and d and isinstance(d[0], dict) and "text" in d[0]:
        t = d[0]["text"]
        t = t[: t.rindex('"') + 1] if t.startswith('"') else t
        d = json.loads(t) if t.startswith('"') else t
    data = json.loads(d.strip()) if isinstance(d, str) else d
except json.JSONDecodeError:
    data = json.loads(raw.strip().strip('"'))
assert isinstance(data, list), "очікується масив оголошень"

root = pathlib.Path(__file__).resolve().parent.parent
out = {"updated": datetime.date.today().isoformat(), "items": data}
(root / "vinted.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print(f"vinted.json: {len(data)} оголошень")
