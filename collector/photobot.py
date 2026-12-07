#!/usr/bin/env python3
"""Фото-бот: фото речі в Telegram → обробка → вкладка «Фото» в трекері → чернетка Vinted.

Працює на телефоні (Termux) поруч зі збирачем, через long polling: сервер і білий IP не потрібні.

    python3 collector/photobot.py          — запустити бота (див. collector/termux/photobot.sh)
    python3 collector/photobot.py --test вхід.jpg вихід.jpg — обробити одне фото й вийти

Як користуватися:
  * Надішліть боту альбом фото однієї речі. Підпис до альбому — ID або посилання OLX
    (тоді в трекері підтягнеться назва й ціна) або просто опис («куртка TNF M»).
  * Фото бирки, складу, дефектів — з підписом «бирка» / «склад» / «дефект» / «оригінал»:
    такі фото НЕ обробляються (ні ШІ, ні світло), ідуть як є.
  * Фото, що прийшли з паузою до GROUP_SEC секунд, — одна річ.

Обробка:
  * Є GEMINI_API_KEY → Gemini (модель GEMINI_IMAGE_MODEL) за промптом PROMPT нижче: світло + сірий фон.
    Якщо ШІ не відповів, повернув не те або змінив кадрування — безкоштовна обробка.
  * Немає ключа → безкоштовно: баланс білого, експозиція, контраст, різкість (Pillow);
    якщо встановлено rembg — ще й заміна фону через vinted_bg.py (backgrounds/beton.png).

Куди йде результат: окрема гілка `photo-drafts` цього ж репозиторію (папка PHOTO_DIR на телефоні).
Гілка зберігає ЛИШЕ останній стан (один коміт, force push), тож видалені фото не лишаються в історії
і main не роздувається. Трекер читає звідти drafts.json і фото. Репозиторій публічний: фото видно
за прямим посиланням, доки річ не видалено (кнопка «Видалити» в чаті, /del або через PHOTO_KEEP_DAYS днів).

Змінні (у ~/.olx-env):
  TG_TOKEN            токен бота (обов'язково)
  TG_CHAT             ваш chat id; фото від інших бот ігнорує (за замовчуванням як у notify.py)
  GEMINI_API_KEY      ключ Gemini API (необов'язково; без нього — безкоштовна обробка)
  GEMINI_IMAGE_MODEL  за замовчуванням gemini-3.1-flash-image; дешевше — gemini-3.1-flash-lite-image
  PHOTO_DIR           робоча копія гілки photo-drafts, за замовчуванням ~/olx-photos
  PHOTO_KEEP_DAYS     скільки днів тримати фото, за замовчуванням 21
  PHOTO_BG            0 — не міняти фон у безкоштовному режимі навіть якщо є rembg
"""
import base64, datetime, io, json, os, pathlib, random, re, shutil, string, subprocess, sys, time
import urllib.error, urllib.parse, urllib.request
import uuid

from PIL import Image, ImageFilter, ImageOps, ImageStat

ROOT = pathlib.Path(__file__).resolve().parent.parent
TOKEN = os.environ.get("TG_TOKEN", "")
CHAT = os.environ.get("TG_CHAT", "1028948011")
GEMINI_KEY = os.environ.get("GEMINI_API_KEY", "")
GEMINI_MODEL = os.environ.get("GEMINI_IMAGE_MODEL", "gemini-3.1-flash-image")
PHOTO_DIR = pathlib.Path(os.path.expanduser(os.environ.get("PHOTO_DIR", "~/olx-photos")))
KEEP_DAYS = int(os.environ.get("PHOTO_KEEP_DAYS", "21"))
USE_BG = os.environ.get("PHOTO_BG", "1") != "0"
BRANCH = "photo-drafts"
REPO_URL = os.environ.get("PHOTO_REPO_URL", "git@github.com:gangbas01/olx-tracker.git")
APP_URL = "https://gangbas01.github.io/olx-tracker/?tab=photos"
GROUP_SEC = 12      # фото з паузою менше — одна річ
MAX_SIDE = 1600     # довша сторона оригіналу, px
MAX_PHOTOS = 20     # на одну річ

# Виправлена версія вашого промпту: не дорисовує деталі й не прибирає зношеність (головна причина спорів).
PROMPT = """You are a professional product photo retoucher. Edit this photo of a second-hand clothing item for a resale listing.

Do: correct exposure, contrast and white balance so the item shows its true colour as in neutral daylight. Add soft, even studio lighting with natural shadows. Reduce noise and sharpen gently.

Background: replace the background with a plain, solid light-grey studio background (#E8E8E8), the same for every photo.

Keep exactly as in the original: shape, proportions, fit and drape; colours and shades; fabric texture; logos, labels, text, prints and stitching; and every sign of wear: stains, pilling, fading, creases, holes, loose threads. Do not repair, smooth, iron, clean or retouch the item itself.

Do not add or remove anything: no hangers, mannequins, props, tags or extra items. Do not crop, rotate or change the framing or aspect ratio. Do not invent details that are not visible in the original; if an area is blurry, leave it blurry.

The result must look like a real photograph of this exact item, not an AI-generated image."""

# Підпис фото, який означає «не обробляти»: бирки, склад, дефекти.
KEEP_RE = re.compile(r"бирк|бірк|етикет|этикет|склад|состав|дефект|пляма|пятн|дірк|дырк|затяж|оригінал|оригинал|#o\b|#orig|label|tag\b", re.I)
OLX_RE = re.compile(r"\b(ID[0-9A-Za-z]{4,})\b")


def log(*a):
    print(time.strftime("%m-%d %H:%M:%S"), *a, flush=True)


# ---------- Telegram ----------

def tg(method, data=None, files=None, timeout=40):
    url = f"https://api.telegram.org/bot{TOKEN}/{method}"
    if files:
        body, ctype = _multipart(data or {}, files)
        req = urllib.request.Request(url, body, {"Content-Type": ctype})
    else:
        req = urllib.request.Request(url, json.dumps(data or {}).encode(), {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read()).get("result")
    except urllib.error.HTTPError as e:
        log("telegram", method, e.code, e.read()[:300])
        if e.code == 409:
            log("Інший процес уже читає оновлення цього бота (або встановлено webhook). Зупиніть його.")
            time.sleep(30)
        return None
    except Exception as e:  # немає мережі тощо
        log("telegram", method, e)
        return None


def _multipart(fields, files):
    b = uuid.uuid4().hex
    out = io.BytesIO()
    for k, v in fields.items():
        out.write(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    for k, (name, data) in files.items():
        out.write(f'--{b}\r\nContent-Disposition: form-data; name="{k}"; filename="{name}"\r\n'
                  f"Content-Type: image/jpeg\r\n\r\n".encode())
        out.write(data)
        out.write(b"\r\n")
    out.write(f"--{b}--\r\n".encode())
    return out.getvalue(), f"multipart/form-data; boundary={b}"


def say(text, **kw):
    return tg("sendMessage", {"chat_id": CHAT, "text": text, **kw})


def download(file_id):
    f = tg("getFile", {"file_id": file_id})
    if not f:
        return None
    with urllib.request.urlopen(f"https://api.telegram.org/file/bot{TOKEN}/{f['file_path']}", timeout=60) as r:
        return r.read()


# ---------- Обробка фото ----------

def load(data):
    im = Image.open(io.BytesIO(data))
    im = ImageOps.exif_transpose(im).convert("RGB")
    im.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
    return im


def jpeg(im, q=88):
    b = io.BytesIO()
    im.save(b, "JPEG", quality=q, optimize=True, progressive=True)
    return b.getvalue()


def free_fix(im):
    """Безкоштовна корекція без ШІ: баланс білого (сірий світ, м'яко), рівні, світліше темні фото, різкість.
    Колір речі не «перефарбовує»: підсилення каналів обмежене ±20%."""
    small = im.copy()
    small.thumbnail((400, 400))
    # баланс білого: середні по каналах серед не надто темних і не пересвічених пікселів
    raw = small.tobytes()
    allpx = [raw[i:i + 3] for i in range(0, len(raw), 3)]
    px = [p for p in allpx if 30 < sum(p) / 3 < 235] or allpx
    mean = [sum(p[i] for p in px) / len(px) for i in range(3)]
    gray = sum(mean) / 3
    gains = [max(0.8, min(1.2, 1 + 0.7 * (gray / m - 1))) if m else 1 for m in mean]
    # рівні по яскравості: 0.5% найтемніших → 0, 0.5% найсвітліших → 255
    hist = small.convert("L").histogram()
    total = sum(hist)
    lo = hi = 0
    acc = 0
    for i, n in enumerate(hist):
        acc += n
        if acc > total * 0.005:
            lo = i
            break
    acc = 0
    for i in range(255, -1, -1):
        acc += hist[i]
        if acc > total * 0.005:
            hi = i
            break
    lo, hi = min(lo, 20), max(hi, 190)  # не розтягувати занадто сильно
    mean_l = ImageStat.Stat(small.convert("L")).mean[0]
    gamma = 1.0
    if mean_l < 110:  # темне фото — підняти середні тони
        gamma = max(0.65, min(1.0, (mean_l / 125) ** 0.8))

    def lut(g):
        out = []
        for v in range(256):
            x = min(255, v * g)
            x = (x - lo) / max(1, hi - lo)
            x = max(0.0, min(1.0, x)) ** gamma
            out.append(int(round(x * 255)))
        return out

    r, g, b = im.split()
    im = Image.merge("RGB", (r.point(lut(gains[0])), g.point(lut(gains[1])), b.point(lut(gains[2]))))
    return im.filter(ImageFilter.UnsharpMask(radius=1.6, percent=55, threshold=3))


_bg = None
def free_bg(im):
    """Заміна фону через vinted_bg.py, якщо встановлено rembg. Інакше None."""
    global _bg
    if not USE_BG:
        return None
    if _bg is None:
        try:
            sys.path.insert(0, str(ROOT / "collector"))
            import vinted_bg  # noqa: потребує rembg
            _bg = vinted_bg
        except Exception as e:
            log("rembg недоступний, фон не міняю:", e)
            _bg = False
    if not _bg:
        return None
    tmp = PHOTO_DIR / ".tmp"
    tmp.mkdir(exist_ok=True)
    src, out = tmp / "in.jpg", tmp / "out.jpg"
    src.write_bytes(jpeg(im, 92))
    try:
        covered = _bg.place(str(src), str(ROOT / "backgrounds" / "beton.png"), str(out))
    except Exception as e:
        log("vinted_bg:", e)
        return None
    # річ займає надто мало або майже весь кадр — вирізка, найімовірніше, крива
    if not 0.08 < covered < 0.92:
        return None
    return Image.open(out).convert("RGB")


def gemini(im):
    """Обробка за промптом через Gemini. Повертає (зображення, None) або (None, причина)."""
    body = {
        "contents": [{"parts": [{"text": PROMPT},
                                {"inline_data": {"mime_type": "image/jpeg",
                                                 "data": base64.b64encode(jpeg(im, 90)).decode()}}]}],
        "generationConfig": {"responseModalities": ["IMAGE"]},
    }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"
    req = urllib.request.Request(url, json.dumps(body).encode(),
                                 {"Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY})
    for attempt in range(2):
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                d = json.loads(r.read())
            break
        except urllib.error.HTTPError as e:
            msg = e.read()[:300].decode("utf-8", "replace")
            if e.code in (429, 500, 503) and attempt == 0:
                time.sleep(20)
                continue
            return None, f"Gemini {e.code}: {msg}"
        except Exception as e:
            if attempt == 0:
                time.sleep(10)
                continue
            return None, f"Gemini: {e}"
    for c in d.get("candidates") or []:
        for p in (c.get("content") or {}).get("parts") or []:
            if p.get("thought"):
                continue
            blob = p.get("inlineData") or p.get("inline_data")
            if blob and blob.get("data"):
                out = Image.open(io.BytesIO(base64.b64decode(blob["data"]))).convert("RGB")
                # кадр не має змінюватися: інша пропорція = модель обрізала чи перекомпонувала
                if abs(out.width / out.height - im.width / im.height) > 0.05:
                    return None, "ШІ змінив кадрування"
                if out.size != im.size:
                    out = out.resize(im.size, Image.LANCZOS)
                return out, None
    reason = (d.get("promptFeedback") or {}).get("blockReason") or \
        ((d.get("candidates") or [{}])[0].get("finishReason")) or "без зображення"
    return None, f"Gemini: {reason}"


def process(im):
    """Повертає (оброблене фото, рушій, примітка)."""
    note = None
    if GEMINI_KEY:
        out, note = gemini(im)
        if out is not None:
            return out, "ai", None
        log(note)
    fixed = free_fix(im)
    bg = free_bg(fixed)
    return (bg or fixed), "free", note


# ---------- Сховище: гілка photo-drafts ----------

def git(*args, check=True):
    r = subprocess.run(["git", "-C", str(PHOTO_DIR), *args], capture_output=True, text=True)
    if check and r.returncode:
        raise RuntimeError(f"git {' '.join(args)}: {r.stderr.strip()[:300]}")
    return r


def repo_init():
    if (PHOTO_DIR / ".git").exists():
        return
    PHOTO_DIR.parent.mkdir(parents=True, exist_ok=True)
    r = subprocess.run(["git", "clone", "-q", "--depth", "1", "--branch", BRANCH, REPO_URL, str(PHOTO_DIR)],
                       capture_output=True, text=True)
    if r.returncode:  # гілки ще немає — створюємо порожню
        PHOTO_DIR.mkdir(parents=True, exist_ok=True)
        git("init", "-q")
        git("remote", "add", "origin", REPO_URL)
        git("checkout", "-q", "--orphan", BRANCH)
    git("config", "user.name", "olx-phone")
    git("config", "user.email", "olx-phone@users.noreply.github.com")
    (PHOTO_DIR / ".gitignore").write_text(".tmp/\n")
    if not (PHOTO_DIR / "drafts.json").exists():
        save_db({"items": []})
    readme = PHOTO_DIR / "README.md"
    if not readme.exists():
        readme.write_text("Службова гілка фото-бота (collector/photobot.py). Перезаписується щоразу, історії немає.\n")


def load_db():
    try:
        return json.loads((PHOTO_DIR / "drafts.json").read_text(encoding="utf-8"))
    except Exception:
        return {"items": []}


def save_db(db):
    db["updated"] = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
    (PHOTO_DIR / "drafts.json").write_text(json.dumps(db, ensure_ascii=False, indent=1), encoding="utf-8")


def publish(msg, prune=False):
    """Один коміт без історії: amend + force push. Старі фото зникають з GitHub разом із ним."""
    git("add", "-A")
    has_head = git("rev-parse", "-q", "--verify", "HEAD", check=False).returncode == 0
    git("commit", "-q", "--amend", "-m", msg) if has_head else git("commit", "-q", "-m", msg)
    last = ""
    for _ in range(3):
        r = git("push", "-q", "-f", "origin", f"HEAD:{BRANCH}", check=False)
        if r.returncode == 0:
            break
        last = r.stderr.strip()[:200]
        time.sleep(10)
    else:
        raise RuntimeError("git push: " + last)
    if prune:
        git("reflog", "expire", "--expire=now", "--all", check=False)
        git("gc", "-q", "--prune=now", check=False)


def olx_item(text):
    m = OLX_RE.search(text or "")
    if not m:
        return None
    oid = m.group(1)
    try:
        items = json.loads((ROOT / "items.json").read_text(encoding="utf-8"))
    except Exception:
        items = []
    for i in items:
        if i.get("id") == oid:
            return {k: i.get(k) for k in ("id", "title", "url", "price", "brand", "photo")}
    return {"id": oid}


def new_id():
    return datetime.datetime.now().strftime("p%y%m%d-%H%M%S-") + "".join(random.choices(string.ascii_lowercase, k=3))


def delete_item(did):
    db = load_db()
    before = len(db["items"])
    db["items"] = [i for i in db["items"] if i["id"] != did]
    if len(db["items"]) == before:
        return False
    shutil.rmtree(PHOTO_DIR / did, ignore_errors=True)
    save_db(db)
    publish("photo-drafts", prune=True)
    return True


def expire():
    db = load_db()
    cut = (datetime.datetime.now() - datetime.timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%d")
    old = [i["id"] for i in db["items"] if i.get("created", "")[:10] < cut]
    if not old:
        return
    for did in old:
        shutil.rmtree(PHOTO_DIR / did, ignore_errors=True)
    db["items"] = [i for i in db["items"] if i["id"] not in old]
    save_db(db)
    publish("photo-drafts", prune=True)
    log("видалено старі:", old)


# ---------- Річ: група фото ----------

def handle_group(group):
    caption = " ".join(c for c in group["captions"] if c).strip()
    olx = olx_item(caption)
    did = new_id()
    folder = PHOTO_DIR / did
    folder.mkdir(parents=True)
    say(f"Отримав {len(group['photos'])} фото, обробляю ({'ШІ' if GEMINI_KEY else 'безкоштовно'})…")
    photos, notes, previews = [], [], []
    for n, ph in enumerate(group["photos"][:MAX_PHOTOS], 1):
        data = download(ph["file_id"])
        if not data:
            notes.append(f"фото {n}: не завантажилось")
            continue
        try:
            im = load(data)
        except Exception as e:
            notes.append(f"фото {n}: не відкривається ({e})")
            continue
        (folder / f"{n}o.jpg").write_bytes(jpeg(im))
        rec = {"orig": f"{did}/{n}o.jpg", "proc": None, "engine": "orig", "w": im.width, "h": im.height}
        if ph["keep"]:
            rec["keep"] = ph["keep"]  # бирка/дефект — без обробки
            previews.append(folder / f"{n}o.jpg")
        else:
            out, engine, note = process(im)
            (folder / f"{n}p.jpg").write_bytes(jpeg(out))
            rec.update(proc=f"{did}/{n}p.jpg", engine=engine)
            if note:
                rec["note"] = note
                notes.append(f"фото {n}: {note} → безкоштовна обробка")
            previews.append(folder / f"{n}p.jpg")
        photos.append(rec)
    if not photos:
        shutil.rmtree(folder, ignore_errors=True)
        say("Жодне фото не вдалося обробити.")
        return
    db = load_db()
    db["items"].insert(0, {"id": did, "created": datetime.datetime.now().strftime("%Y-%m-%d %H:%M"),
                           "caption": caption, "olx": olx, "photos": photos,
                           "model": GEMINI_MODEL if GEMINI_KEY else None})
    save_db(db)
    try:
        publish("photo-drafts")
    except Exception as e:
        say(f"Обробив, але не зміг зберегти на GitHub: {e}\nСпробую разом із наступною річчю.")
        return
    # результат у чат: альбом оброблених фото (по 10)
    for i in range(0, len(previews), 10):
        part = previews[i:i + 10]
        if len(part) == 1:
            tg("sendPhoto", {"chat_id": CHAT}, {"photo": ("1.jpg", part[0].read_bytes())}, timeout=120)
            continue
        media = [{"type": "photo", "media": f"attach://f{k}"} for k in range(len(part))]
        tg("sendMediaGroup", {"chat_id": CHAT, "media": json.dumps(media)},
           {f"f{k}": (f"{k}.jpg", p.read_bytes()) for k, p in enumerate(part)}, timeout=120)
    title = (olx or {}).get("title") or caption or "без підпису"
    kept = sum(1 for p in photos if p.get("keep"))
    text = f"Готово: «{title}» — {len(photos)} фото" + (f", {kept} без обробки (бирки/дефекти)" if kept else "") + \
        ".\nУ трекері на вкладці «Фото» оберіть «В чернетку Vinted» або «Відмінити»." + \
        ("\n\n" + "\n".join(notes) if notes else "")
    say(text, reply_markup={"inline_keyboard": [[
        {"text": "Відкрити «Фото» у трекері", "web_app": {"url": APP_URL}}],
        [{"text": "🗑 Видалити ці фото", "callback_data": f"del:{did}"}]]})


HELP = ("Надішліть альбом фото однієї речі. Підпис — ID або посилання OLX чи короткий опис.\n"
        "Фото бирки, складу чи дефекту підпишіть «бирка» / «склад» / «дефект» — його не оброблятиму.\n"
        "Результат з'явиться у трекері на вкладці «Фото».\n\n"
        "/list — останні речі\n/del <id> — видалити фото речі з GitHub")


def handle_text(text):
    t = text.strip()
    if t.startswith("/start") or t.startswith("/help"):
        say(HELP)
    elif t.startswith("/list"):
        items = load_db()["items"][:15]
        say("\n".join(f"{i['id']} — {((i.get('olx') or {}).get('title') or i.get('caption') or '')[:40]}"
                      f" ({len(i['photos'])} фото)" for i in items) or "Порожньо")
    elif t.startswith("/del"):
        parts = t.split()
        if len(parts) < 2:
            say("Формат: /del <id> (див. /list)")
        else:
            say("Видалено." if delete_item(parts[1]) else "Не знайшов такої речі.")
    else:
        return t  # звичайний текст — підпис до поточної речі
    return None


def photo_of(msg):
    if msg.get("photo"):
        return msg["photo"][-1]["file_id"]
    doc = msg.get("document") or {}
    if (doc.get("mime_type") or "").startswith("image/"):
        return doc["file_id"]
    return None


def main():
    if not TOKEN:
        sys.exit("TG_TOKEN не задано (див. ~/.olx-env)")
    repo_init()
    log("бот запущено;", "Gemini " + GEMINI_MODEL if GEMINI_KEY else "без ключа Gemini — безкоштовна обробка")
    offset, group, last_expire = None, None, 0
    while True:
        if time.time() - last_expire > 6 * 3600:
            try:
                expire()
            except Exception as e:
                log("expire:", e)
            last_expire = time.time()
        wait = 25 if not group else max(1, int(GROUP_SEC - (time.time() - group["ts"])) + 1)
        q = {"timeout": wait, "allowed_updates": ["message", "callback_query"]}
        if offset:
            q["offset"] = offset
        ups = tg("getUpdates", q, timeout=wait + 15)
        if ups is None:
            time.sleep(5)
            ups = []
        for u in ups:
            offset = u["update_id"] + 1
            cb = u.get("callback_query")
            if cb:
                if str(cb["from"]["id"]) != CHAT:
                    continue
                d = cb.get("data") or ""
                ok = d.startswith("del:") and delete_item(d[4:])
                tg("answerCallbackQuery", {"callback_query_id": cb["id"],
                                           "text": "Фото видалено" if ok else "Вже видалено"})
                continue
            msg = u.get("message") or {}
            if str((msg.get("chat") or {}).get("id")) != CHAT:
                continue  # бот лише для власника
            fid = photo_of(msg)
            cap = msg.get("caption") or ""
            if fid:
                keep = None
                m = KEEP_RE.search(cap)
                if m:
                    keep = m.group(0).lower()
                group = group or {"photos": [], "captions": []}
                group["photos"].append({"file_id": fid, "keep": keep})
                if cap and not keep:
                    group["captions"].append(cap)
                group["ts"] = time.time()
            elif msg.get("text"):
                rest = handle_text(msg["text"])
                if rest and group:
                    group["captions"].append(rest)
                    group["ts"] = time.time()
                elif rest:
                    say("Спершу надішліть фото. /help — як користуватися.")
        if group and time.time() - group["ts"] >= GROUP_SEC:
            g, group = group, None
            try:
                handle_group(g)
            except Exception as e:
                log("помилка:", e)
                say(f"Помилка обробки: {e}")


def test(src, dst):
    im = load(pathlib.Path(src).read_bytes())
    out, engine, note = process(im)
    out.save(dst, "JPEG", quality=90)
    print(engine, note or "")


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "--test":
        PHOTO_DIR.mkdir(parents=True, exist_ok=True)
        test(sys.argv[2], sys.argv[3])
    else:
        main()
