#!/usr/bin/env python3
"""Повідомлення в Telegram для збирача.

    python3 collector/notify.py "текст"                 — просто текст
    python3 collector/notify.py "текст" --new old_ids.json — текст + список нових оголошень

Токен бота береться зі змінної TG_TOKEN (у коді його немає), чат — TG_CHAT
(за замовчуванням той самий, що в collect.js).
"""
import html, json, os, pathlib, sys, urllib.parse, urllib.request

TOKEN = os.environ.get("TG_TOKEN", "")
CHAT = os.environ.get("TG_CHAT", "1028948011")
MAX_NEW = 20  # не більше 20 нових за раз, решта — у трекері


def send(text):
    if not TOKEN:
        print("TG_TOKEN не задано, повідомлення не надіслано:\n" + text)
        return
    data = urllib.parse.urlencode({"chat_id": CHAT, "text": text, "parse_mode": "HTML",
                                   "disable_web_page_preview": "true"}).encode()
    urllib.request.urlopen(f"https://api.telegram.org/bot{TOKEN}/sendMessage", data, timeout=30).read()


def new_items(old_ids_path):
    root = pathlib.Path(__file__).resolve().parent.parent
    old = set(json.loads(pathlib.Path(old_ids_path).read_text(encoding="utf-8")))
    items = json.loads((root / "items.json").read_text(encoding="utf-8"))
    return [i for i in items if i["id"] not in old]


def main():
    args = sys.argv[1:]
    text = html.escape(args[0] if args else "")
    if "--new" in args:
        new = new_items(args[args.index("--new") + 1])
        lines = [f'• <a href="{html.escape(i["url"])}">{html.escape(i["title"][:60])}</a> — {i.get("price", 0)} грн'
                 for i in new[:MAX_NEW]]
        if len(new) > MAX_NEW:
            lines.append(f"…і ще {len(new) - MAX_NEW} у трекері")
        if lines:
            text += "\n\n" + "\n".join(lines)
    send(text)


if __name__ == "__main__":
    main()
