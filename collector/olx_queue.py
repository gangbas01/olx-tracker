"""Черга «Запит у черзі» між трекером, ботом і розширенням Chrome (без копіювання посилань і без Claude).

1. Трекер, відкритий кнопкою «📋 Трекер» під полем вводу в чаті бота, після «Так, надіслати» віддає боту
   список ID (Telegram.WebApp.sendData → повідомлення web_app_data). Бот зберігає чергу в ~/.olx-queue.json.
2. Розширення Chrome (vinted-ext) на www.olx.ua питає бота на цьому ж комп'ютері (http://127.0.0.1:8737/queue),
   показує список і пише продавцям лише після «Почати».
3. Після кожного надісланого розширення каже боту /progress (ID зникає з черги), наприкінці — /done:
   бот записує їх у replies.json як «sent» (collect_run.save_sent) → у трекері вони йдуть у «Чекаємо».

Сервер слухає лише 127.0.0.1. Запити без заголовка X-Olx-Ext відхиляються: сторінки сайтів не можуть
надіслати такий заголовок на інший адрес без дозволу (CORS), тож змінити чергу може лише розширення.
"""
import json, pathlib, threading, time, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = 8737
HOME = pathlib.Path.home()
QUEUE_FILE = HOME / ".olx-queue.json"      # {"at": ms, "items": [{id, p, t}]}
PENDING_FILE = HOME / ".olx-sent-pending.json"  # надіслані, ще не записані в replies.json
LOCK = threading.RLock()
RAW_ITEMS = "https://raw.githubusercontent.com/gangbas01/olx-tracker/main/items.json"
TRACKER_ORIGIN = "https://gangbas01.github.io"
ON_COLLECT = None  # photobot: відкрити www.olx.ua у Chrome, повертає True/False


def _read(path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def _write(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def _items(root):
    """items.json: локальна копія бота, а якщо там немає потрібних ID — свіжа з GitHub."""
    return {i["id"]: i for i in _read(root / "items.json", [])}


def set_queue(ids, root):
    """Черга з трекера: лише ID оголошень, адреси й назви беремо з items.json. Повертає кількість."""
    ids = [str(i) for i in ids if isinstance(i, str) and 3 < len(i) < 20 and i.isalnum()]
    known = _items(root)
    if any(i not in known for i in ids):
        try:
            with urllib.request.urlopen(RAW_ITEMS + "?" + str(int(time.time())), timeout=30) as r:
                known.update({i["id"]: i for i in json.loads(r.read().decode("utf-8"))})
        except Exception:
            pass
    out = []
    for i in ids:
        it = known.get(i)
        if not it or not it.get("url"):
            continue
        p = urllib.parse.urlparse(it["url"]).path
        out.append({"id": i, "p": p, "t": (it.get("title") or "")[:50]})
    with LOCK:
        _write(QUEUE_FILE, {"at": int(time.time() * 1000), "items": out})
    return len(out)


def get_queue():
    with LOCK:
        return _read(QUEUE_FILE, {"at": 0, "items": []})


def _drop(ids):
    with LOCK:
        q = get_queue()
        q["items"] = [x for x in q.get("items", []) if x.get("id") not in ids]
        _write(QUEUE_FILE, q)


def progress(item_id, at=None):
    """Одне оголошення надіслано: прибрати з черги, запам'ятати для replies.json."""
    with LOCK:
        _drop({item_id})
        pend = _read(PENDING_FILE, [])
        if not any(p["id"] == item_id for p in pend):
            pend.append({"id": item_id, "at": int(at or time.time() * 1000)})
        _write(PENDING_FILE, pend)


def pending_sent():
    """Надіслані, ще не записані в replies.json. Файл лишається, доки запис не вдасться (drop_pending)."""
    with LOCK:
        return _read(PENDING_FILE, [])


def drop_pending(done):
    """Прибрати записані; ті, що надіслано тим часом, лишаються."""
    ids = {p["id"] for p in done}
    with LOCK:
        left = [p for p in _read(PENDING_FILE, []) if p["id"] not in ids]
        if left:
            _write(PENDING_FILE, left)
        else:
            PENDING_FILE.unlink(missing_ok=True)


def touch_pending():
    """Запис не вдався: відлік 10 хв до наступної спроби — з початку."""
    try:
        PENDING_FILE.touch()
    except OSError:
        pass


def pending_age():
    """Скільки секунд тому востаннє змінювався список надісланих (None — порожній)."""
    try:
        return time.time() - PENDING_FILE.stat().st_mtime if _read(PENDING_FILE, []) else None
    except OSError:
        return None


def ext_hash():
    """Відбиток файлів розширення vinted-ext: змінився після git pull — розширення перезавантажує себе саме."""
    import hashlib
    h = hashlib.sha1()
    d = pathlib.Path(__file__).resolve().parent.parent / "vinted-ext"
    for f in sorted(d.glob("*")):
        if f.is_file():
            h.update(f.name.encode() + f.read_bytes())
    return h.hexdigest()[:16]


def serve(on_done, on_drafted=None):
    """HTTP-сервер для розширення. on_done(result) викликається у фоні після /done.
    on_drafted(ids) — після /drafted: ці речі фото-бота вже є на Vinted (чернетка або оголошення)."""

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _send(self, code, data):
            b = json.dumps(data, ensure_ascii=False).encode("utf-8")
            try:
                self.send_response(code)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(b)))
                self.end_headers()
                self.wfile.write(b)
            except ConnectionError:  # вкладку закрили, не дочекавшись відповіді
                pass

        def _ok(self):
            ok = self.headers.get("X-Olx-Ext") == "1"
            ver = self.headers.get("X-Olx-Ext-Ver")
            if ok and ver:
                import gemini_jobs
                gemini_jobs.seen_ext(ver)
            return ok

        def _collect(self):
            """Кнопка «Збір OLX» у трекері: лише зі сторінки трекера (Origin браузер ставить сам, підробити не можна)."""
            if self.headers.get("Origin") != TRACKER_ORIGIN or not ON_COLLECT:
                return self._send(403, {"error": "forbidden"})
            b = json.dumps({"ok": self.command == "OPTIONS" or bool(ON_COLLECT())}).encode()
            self.send_response(200)
            self.send_header("Access-Control-Allow-Origin", TRACKER_ORIGIN)
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            self.wfile.write(b)

        def do_OPTIONS(self):
            if self.path == "/collect":
                return self._collect()
            self._send(403, {"error": "forbidden"})

        def do_GET(self):
            if self.path == "/collect":
                return self._collect()
            if not self._ok():
                return self._send(403, {"error": "forbidden"})
            if self.path.startswith("/queue"):
                return self._send(200, get_queue())
            if self.path.startswith("/ext/version"):  # розширення саме перезавантажується, коли файли змінились
                return self._send(200, {"hash": ext_hash()})
            if self.path.startswith("/gemini/ping"):  # вкладка Gemini жива (навіть коли зайнята задачею)
                import gemini_jobs
                gemini_jobs.ping()
                return self._send(200, {"ok": True})
            if self.path.startswith("/gemini/next"):  # фото на моделі через браузер (gemini_jobs.py)
                import gemini_jobs
                return self._send(200, {"job": gemini_jobs.next_job()})
            self._send(404, {"error": "not found"})

        def do_POST(self):
            if not self._ok():
                return self._send(403, {"error": "forbidden"})
            try:
                cap = 30_000_000 if self.path.startswith("/gemini/") else 200000
                n = min(int(self.headers.get("Content-Length") or 0), cap)
                body = json.loads(self.rfile.read(n).decode("utf-8") or "{}")
            except Exception:
                return self._send(400, {"error": "bad json"})
            if self.path.startswith("/gemini/"):
                import gemini_jobs
                jid = str(body.get("id") or "")
                if self.path.startswith("/gemini/result") and isinstance(body.get("data"), str):
                    return self._send(200, {"ok": gemini_jobs.result(jid, body["data"])})
                if self.path.startswith("/gemini/fail"):
                    return self._send(200, {"ok": gemini_jobs.fail(jid, body.get("error") or "")})
                return self._send(400, {"error": "bad request"})
            if self.path.startswith("/progress"):
                if isinstance(body.get("id"), str):
                    progress(body["id"], body.get("at"))
                return self._send(200, {"ok": True})
            if self.path.startswith("/done"):
                gone = {s.get("id") for s in body.get("skipped", []) if isinstance(s, dict)}
                for s in body.get("sent", []):
                    if isinstance(s, dict) and isinstance(s.get("id"), str):
                        progress(s["id"], s.get("at"))
                if gone:
                    _drop(gone)
                threading.Thread(target=on_done, args=(body,), daemon=True).start()
                return self._send(200, {"ok": True})
            if self.path.startswith("/drafted"):
                ids = [i for i in body.get("ids", []) if isinstance(i, str)][:200]
                if ids and on_drafted:
                    threading.Thread(target=on_drafted, args=(ids,), daemon=True).start()
                return self._send(200, {"ok": True, "n": len(ids)})
            self._send(404, {"error": "not found"})

    srv = ThreadingHTTPServer(("127.0.0.1", PORT), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv
