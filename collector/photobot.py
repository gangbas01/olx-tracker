#!/usr/bin/env python3
"""Фото-бот: фото речі в Telegram → обробка → вкладка «Фото» в трекері → чернетка Vinted.

Працює на комп'ютері (Windows: collector/windows/setup.ps1) через long polling: сервер і білий IP не потрібні.

    python collector/photobot.py           — запустити бота
    python3 collector/photobot.py --test вхід.jpg вихід.jpg — обробити одне фото й вийти

Як користуватися:
  * Надішліть боту альбом фото однієї речі. Підпис до альбому — ID або посилання OLX
    (тоді в трекері підтягнеться назва й ціна) або просто опис («куртка TNF M»).
  * Посилання Shafa (окремим повідомленням або в підписі до альбому) — бот бере з оголошення назву,
    ціну, бренд, розмір і опис як підказку для тексту. Фото з Shafa НЕ береться (умови Shafa §6.2, §3.18):
    фото речі — ваші власні.
  * Фото бирки, складу, дефектів — з підписом «бирка» / «склад» / «дефект» / «оригінал»:
    такі фото НЕ обробляються (ні ШІ, ні світло), ідуть як є.
  * Фото, що прийшли з паузою до GROUP_SEC секунд, — одна річ.
  * Вага для вкладки «Гроші»: ОДНЕ фото речі (краще на вагах) з підписом /vaga (або «вага», «вес»),
    або спершу /vaga, потім фото. Бот читає вагу з табло (без ваг — оцінює), рахує доставку
    Вінниця → Європа = (вага + 150 г) × 11,5 €/кг і кладе запис у money.json гілки photo-drafts;
    у трекері він з'являється у вкладці «Гроші» в блоці «З бота». Підпис може містити ціну («1500 грн»),
    вагу вручну («850 г» — тоді Gemini не потрібен), ID/посилання OLX або назву.

Обробка фото — БЕЗ генеративного ШІ (Vinted масово знімає оголошення з ШІ-фото):
  баланс білого, експозиція, контраст, різкість (Pillow); якщо встановлено rembg —
  ще й заміна фону через vinted_bg.py (backgrounds/beton.png). Пікселі речі не перемальовуються.

Тексти — Gemini (лише текст, фото тільки «дивиться»): назва, опис і 10–14 хештегів італійською
за правилами VINTED_RELIST.md, крок 4, плюс бренд/розмір/категорія/стан/колір для форми Vinted.
Без GEMINI_API_KEY тексти не пишуться — їх напише задача чернеток.

Куди йде результат: окрема гілка `photo-drafts` цього ж репозиторію (робоча копія — PHOTO_DIR).
Гілка зберігає ЛИШЕ останній стан (один коміт, force push), тож видалені фото не лишаються в історії
і main не роздувається. Трекер читає звідти drafts.json і фото. Репозиторій публічний: фото видно
за прямим посиланням, доки річ не видалено (кнопка «Видалити» в чаті, /del або через PHOTO_KEEP_DAYS днів).

Змінні (у ~/.olx-env):
  TG_TOKEN            токен бота (обов'язково)
  TG_CHAT             ваш chat id; фото від інших бот ігнорує (за замовчуванням як у notify.py)
  GEMINI_API_KEY      ключ Gemini API для текстів (безкоштовний рівень у aistudio.google.com)
  GEMINI_TEXT_MODELS  моделі через кому, пробуються по черзі (як у трекері)
  PHOTO_DIR           робоча копія гілки photo-drafts, за замовчуванням ~/olx-photos
  PHOTO_KEEP_DAYS     скільки днів тримати фото, за замовчуванням 21
  PHOTO_BG            0 — не міняти фон у безкоштовному режимі навіть якщо є rembg
  PHOTO_BG_AUTO       1 — автоматично міняти фон на першому фото нових речей (за замовчуванням вимкнено)
  EUR_PER_KG          тариф доставки Вінниця → Європа, €/кг (за замовчуванням 11.5) — лише для відповіді в чаті
  PACK_G              запас на пакування, г (за замовчуванням 150)
  MODEL_VIA           browser (за замовчуванням) — фото на моделі через вашу підписку Gemini у Chrome
                      (розширення vinted-ext, файл gemini.js), запасний шлях — API; api — одразу через API
  PHOTO_MODEL_AUTO    0 — НЕ робити фото «на моделі» автоматично (за замовчуванням кожна нова річ його отримує)

Фото «на моделі» (ШІ, Gemini) — ВИНЯТОК із правила вище, лише на вашу вимогу і лише як ОКРЕМЕ перше фото:
  * /stil — еталон стилю: надішліть 1–3 фото з підписом /stil (світло, фон, поза, модель). «/stil очистити» — скинути.
  * Кнопка «👗 На моделі» під карткою (або у трекері) — нове перше фото: людина в цій речі в стилі еталону.
    Реальні фото не змінюються і йдуть далі. «🔄» — ще варіант, «↩ Без моделі» — прибрати ШІ-фото.
  * Автоматично: у підписі до альбому або поруч із посиланням OLX напишіть #модель і, за бажанням, деталі
    («#модель чорне термобілля, логотип Arc'teryx зліва на грудях, манжети в рубчик»).
  * «/model деталі» окремим повідомленням — деталі для останньої речі й нове фото на моделі.
"""
import base64, datetime, io, json, os, pathlib, random, re, shutil, string, subprocess, sys, time, traceback
import queue, threading, urllib.error, urllib.parse, urllib.request
import uuid

from PIL import Image, ImageFilter, ImageOps, ImageStat

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import model_photo  # noqa: E402  фото «на моделі» (Gemini)
import gemini_jobs  # noqa: E402  те саме через вашу підписку Gemini у Chrome
from gitrun import run_git  # noqa: E402  git з обмеженням часу

ROOT = pathlib.Path(__file__).resolve().parent.parent


def _load_env(path=pathlib.Path.home() / ".olx-env"):
    """Змінні з ~/.olx-env (рядки KEY=value), якщо їх ще немає в оточенні. Працює і на Windows."""
    try:
        for line in path.read_text(encoding="utf-8-sig").splitlines():
            k, sep, v = line.strip().partition("=")
            if sep and k and not k.startswith("#"):
                os.environ.setdefault(k.strip(), v.strip().strip("'\""))
    except FileNotFoundError:
        pass


_load_env()
TOKEN = os.environ.get("TG_TOKEN", "")
CHAT = os.environ.get("TG_CHAT", "1028948011")
GEMINI_KEY = os.environ.get("GEMINI_API_KEY", "")
GEM_MODELS = [m.strip() for m in os.environ.get(
    "GEMINI_TEXT_MODELS", "gemini-flash-latest,gemini-2.5-flash,gemini-flash-lite-latest").split(",") if m.strip()]
PHOTO_DIR = pathlib.Path(os.path.expanduser(os.environ.get("PHOTO_DIR", "~/olx-photos")))
KEEP_DAYS = int(os.environ.get("PHOTO_KEEP_DAYS", "21"))
USE_BG = os.environ.get("PHOTO_BG", "1") != "0"
# Автозаміна фону на першому фото нових речей — вимкнена: монтаж видно. Фон — лише кнопкою «🖼 Замінити фон».
AUTO_BG = os.environ.get("PHOTO_BG_AUTO", "0") == "1"
AUTO_MODEL = os.environ.get("PHOTO_MODEL_AUTO", "1") != "0"  # за замовчуванням увімкнено
# browser — спершу ваша підписка Gemini у Chrome (розширення vinted-ext), потім API; api — лише API
MODEL_VIA = os.environ.get("MODEL_VIA", "browser").strip().lower()
# «#модель …» у підписі / поруч із посиланням OLX: зробити фото на моделі, текст після — деталі речі
MODEL_TAG = re.compile(r"(?:^|(?<=\s))(?:[#/](?:модель|model)(?:@\w+)?|#?(?:стиль|style))(?![\w-])[ \t:,-]*(.*)", re.I | re.S)
# «картки» — додаткові ШІ-картки (спина, деталі) у тому ж стилі
CARDS_TAG = re.compile(r"(?:^|(?<=\s))[#/]?(?:картки|карточки|картка|карточка|деталі|детали|cards)(?:@\w+)?(?![\w-])", re.I)
CARDS_FOCUS = re.compile(CARDS_TAG.pattern + r"[ \t:,-]*(.*)", re.I | re.S)  # що показати крупно: «картки лого, замок»


def split_cards(text):
    """«… стиль чорна картки лого, замок» → («… стиль чорна», True, «лого, замок»)."""
    m = CARDS_FOCUS.search(text or "")
    if not m:
        return text or "", False, ""
    return (text[:m.start()]).strip(), True, m.group(1).strip()
STYLE_CMD = re.compile(r"\s*/(stil|style|стиль)(?:@\w+)?\b", re.I)
BRANCH = "photo-drafts"
REPO_URL = os.environ.get("PHOTO_REPO_URL", "https://github.com/gangbas01/olx-tracker.git")
APP_URL = "https://gangbas01.github.io/olx-tracker/?tab=photos"
MAX_AI_PHOTOS = 8  # скільки фото бачить Gemini
GROUP_SEC = 12      # фото з паузою менше — одна річ
MAX_SIDE = 1600     # довша сторона оригіналу, px
MAX_PHOTOS = 20     # на одну річ
EUR_PER_KG = float(os.environ.get("EUR_PER_KG", "11.5"))
PACK_G = int(os.environ.get("PACK_G", "150"))
MONEY_URL = "https://gangbas01.github.io/olx-tracker/?tab=money"
# /vaga (латиницею — так вимагає Telegram для команд), а в підписі можна й «вага» / «вес»
WEIGHT_CMD = re.compile(r"^\s*(?:/vaga|/ves|/weight|вага|вес)(?:@\w+)?\b", re.I)
WEIGHT_WAIT_SEC = 10 * 60

# Тексти для Vinted: правила з VINTED_RELIST.md (крок 4) і з опису в трекері.
TEXT_PROMPT = """Sei l'assistente di un venditore di abbigliamento di seconda mano su Vinted Italia.
Guarda le foto (numerate da 1 nell'ordine in cui arrivano) e i dati qui sotto e prepara l'annuncio in italiano.
Alcune foto possono essere etichette (marca, taglia, composizione), primi piani o difetti:
la TAGLIA va letta dall'etichetta, se si vede.

Dati dal venditore: {caption}
Annuncio originale OLX/Shafa (in ucraino/russo): {olx}

Regole:
- Titolo (massimo 60 caratteri): capo + marca + colore + "Taglia X" (se la taglia è nota) + 1-2 parole di stile.
  Usa "Vintage" o "Archivio" solo per capi davvero vintage (etichetta vecchia, modello di 15+ anni fa);
  altrimenti scegli tra Y2K, Old Money, Outdoor, Gorpcore, Streetwear, secondo il capo.
- Descrizione: 2-3 frasi sul capo, la taglia e le condizioni; poi le misure se sono nei dati.
  Solo fatti visibili nelle foto o presenti nei dati: non inventare materiali, taglia, misure, anno.
  Se si vedono difetti (macchie, buchi, pilling, scolorimento), scrivili onestamente.
  Niente prezzi, niente emoji.
- Hashtag: 10-14, separati da spazio, tra marca, tipo di capo, stile (es. #Vintage #Y2K #Gorpcore #Streetwear #OldMoney #Outdoor #GoreTex).

Rispondi SOLO con JSON valido, senza testo intorno:
{{"title": "...", "description": "...", "hashtags": "#... #...",
 "brand": "marca o null", "size": "taglia dall'etichetta o dai dati, o null",
 "category": "tipo di capo in italiano (es. giacca, felpa, jeans) o null",
 "condition": "una di: nuovo con cartellino, nuovo senza cartellino, ottime, buone, discrete",
 "color": "colore principale in italiano",
 "gender": "uomo, donna o unisex se si capisce, altrimenti null",
 "label_photos": [numeri delle foto che mostrano etichette, composizione, difetti o primi piani],
 "unknown": ["cosa non si capisce e va chiesto al venditore, es. taglia, misure, composizione"]}}"""

# Підпис фото, який означає «не обробляти»: бирки, склад, дефекти.
KEEP_RE = re.compile(r"бирк|бірк|етикет|этикет|склад|состав|дефект|пляма|пятн|дірк|дырк|затяж|оригінал|оригинал|#o\b|#orig|label|tag\b", re.I)
OLX_RE = re.compile(r"\b(ID[0-9A-Za-z]{4,})\b")
OLX_LINK = re.compile(r"https?://(?:www\.|m\.)?olx\.ua/\S+", re.I)
# Shafa: посилання з сайту й з кнопки «Поділитися» в додатку (shafa.ua/uk/item/227058290-…, інколи без /uk/ або з ?utm…)
SHAFA_LINK = re.compile(r"https?://(?:[\w-]+\.)*shafa\.ua/\S+", re.I)
SHAFA_WAIT_SEC = 30 * 60  # скільки чекати на ваші фото після посилання Shafa


LOG_FILE = pathlib.Path.home() / "olx-photobot.log"

# drafts.json і гілку photo-drafts змінюють і обробник черги (окремий потік), і кнопки в чаті
DB_LOCK = threading.RLock()


def locked(fn):
    def wrap(*a, **kw):
        with DB_LOCK:
            return fn(*a, **kw)
    wrap.__name__ = fn.__name__
    return wrap


def log(*a):
    line = " ".join([time.strftime("%m-%d %H:%M:%S"), *map(str, a)])
    if sys.stdout:
        try:
            print(line, flush=True)
        except Exception:  # консоль Windows без UTF-8
            pass
    try:
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        pass


# ---------- Telegram ----------

gemini_jobs.LOG = log  # версія розширення в Chrome — у той самий лог


# Скільки разів пробувати, якщо немає зв'язку. Інші методи (getUpdates, getFile…) повторює той, хто їх викликає.
TG_TRIES = {"sendMessage": 3, "sendPhoto": 3, "sendMediaGroup": 3, "editMessageText": 2, "answerCallbackQuery": 1}
KEEP_METHODS = ("sendMessage", "sendPhoto", "sendMediaGroup")  # не дійшло — в OUTBOX, надішлемо пізніше
OUTBOX = pathlib.Path.home() / ".olx-photobot-outbox"
OUTBOX_DAYS = 2
OUTBOX_LOCK = threading.Lock()
NET_FAIL = {"ts": 0}  # коли востаннє не вдалося надіслати: поки зв'язку немає, не чекаємо по три спроби на кожне


def _tg_once(method, data, files, timeout):
    """Один запит. Повертає (стан, результат, пауза): ok — вдалося; no — Telegram відмовив, повтор не допоможе;
    net — немає зв'язку або Telegram перевантажений, варто повторити."""
    url = f"https://api.telegram.org/bot{TOKEN}/{method}"
    if files:
        body, ctype = _multipart(data or {}, files)
        req = urllib.request.Request(url, body, {"Content-Type": ctype})
    else:
        req = urllib.request.Request(url, json.dumps(data or {}).encode(), {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return "ok", json.loads(r.read()).get("result"), 0
    except urllib.error.HTTPError as e:
        try:
            text = e.read()
        except Exception:
            text = b""
        log("telegram", method, e.code, text[:300])
        if e.code == 409:
            log("Інший процес уже читає оновлення цього бота (або встановлено webhook). Зупиніть його.")
            time.sleep(30)
        if e.code == 429:
            try:
                wait = int(json.loads(text)["parameters"]["retry_after"])
            except Exception:
                wait = 5
            return "net", None, min(wait + 1, 60)
        return ("net" if e.code >= 500 else "no"), None, 0
    except Exception as e:  # немає мережі тощо
        log("telegram", method, e)
        return "net", None, 0


def tg(method, data=None, files=None, timeout=40, keep=True):
    """Запит до Telegram. Повідомлення при збої зв'язку повторюються, а якщо й це не допомогло — лягають
    на диск і йдуть, щойно зв'язок з'явиться (keep=False — не зберігати, для «Обробляю…»).
    Якщо зв'язок обірвався вже після отримання, повідомлення може прийти двічі: це краще, ніж не прийти."""
    tries = TG_TRIES.get(method, 1)
    if time.time() - NET_FAIL["ts"] < 60:
        tries = 1
    for n in range(tries):
        state, res, wait = _tg_once(method, data, files, timeout)
        if state == "ok":
            if method in KEEP_METHODS:
                NET_FAIL["ts"] = 0
            return res
        if state == "no":
            return None
        if n < tries - 1:
            time.sleep(wait or 3 * (n + 1))
    if method in KEEP_METHODS:
        NET_FAIL["ts"] = time.time()
        if keep:
            outbox_put(method, data, files)
    return None


def outbox_put(method, data, files):
    """Зберегти невідправлене повідомлення разом із фото."""
    try:
        name = f"{time.time_ns()}-{uuid.uuid4().hex[:4]}"
        tmp = OUTBOX / ("tmp-" + name)
        tmp.mkdir(parents=True)
        fl = []
        for k, (field, (fname, blob)) in enumerate((files or {}).items()):
            (tmp / f"{k}.bin").write_bytes(blob)
            fl.append([field, fname])
        (tmp / "msg.json").write_text(json.dumps({"method": method, "data": data or {}, "files": fl},
                                                 ensure_ascii=False), encoding="utf-8")
        tmp.rename(OUTBOX / name)  # лише повністю записане
        log("telegram", method, "— не дійшло, надішлю, коли з'явиться зв'язок")
    except Exception as e:
        log("outbox:", e)


def outbox_waiting():
    return sorted(d for d in OUTBOX.glob("[0-9]*") if d.is_dir()) if OUTBOX.exists() else []


def outbox_flush():
    """Надіслати те, що не дійшло, від найстарішого. Зв'язок знову зник — решта чекає."""
    if not OUTBOX_LOCK.acquire(blocking=False):
        return
    try:
        sent = 0
        for d in outbox_waiting():
            if time.time() - int(d.name.split("-")[0]) / 1e9 > OUTBOX_DAYS * 86400:
                shutil.rmtree(d, ignore_errors=True)
                continue
            try:
                m = json.loads((d / "msg.json").read_text(encoding="utf-8"))
                files = {f: (n, (d / f"{k}.bin").read_bytes()) for k, (f, n) in enumerate(m["files"])}
            except Exception as e:
                log("outbox:", d.name, e)
                shutil.rmtree(d, ignore_errors=True)
                continue
            state, _, _ = _tg_once(m["method"], m["data"], files or None, 120)
            if state == "net":
                break
            shutil.rmtree(d, ignore_errors=True)
            sent += state == "ok"
        if sent:
            log("telegram: надіслано з черги невідправлених:", sent)
    finally:
        OUTBOX_LOCK.release()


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


def say_now(text):
    """Повідомлення про хід роботи: якщо зв'язку немає, пізніше воно вже не потрібне."""
    return tg("sendMessage", {"chat_id": CHAT, "text": text}, keep=False)


def download(file_id):
    """Завантажити фото з Telegram; при збої мережі — ще 3 спроби з паузою."""
    for attempt in range(4):
        f = tg("getFile", {"file_id": file_id})
        if f:
            try:
                with urllib.request.urlopen(f"https://api.telegram.org/file/bot{TOKEN}/{f['file_path']}",
                                            timeout=60) as r:
                    return r.read()
            except Exception as e:
                log("download:", e)
        time.sleep(5 * (attempt + 1))
    return None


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
    # баланс білого лише за майже нейтральними світлими пікселями (білий/сірий фон, підлога, стіна).
    # Кольорова річ або теплий фон у розрахунок не йдуть, тож кофта не «перефарбовується».
    raw = small.tobytes()
    allpx = [raw[i:i + 3] for i in range(0, len(raw), 3)]
    neutral = [p for p in allpx if 90 < sum(p) / 3 < 245 and max(p) - min(p) < 0.12 * max(p)]
    gains = [1.0, 1.0, 1.0]
    if len(neutral) > len(allpx) * 0.05:
        mean = [sum(p[i] for p in neutral) / len(neutral) for i in range(3)]
        gray = sum(mean) / 3
        gains = [max(0.92, min(1.08, gray / m)) if m else 1 for m in mean]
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
    lo, hi = min(lo, 15), max(hi, 225)  # м'яко: не пересвічувати і не змінювати насиченість кольору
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


# Свій фон користувача (/fon). Лежить поза папкою фото, тож на GitHub не потрапляє.
CUSTOM_BG = pathlib.Path.home() / "olx-bg.jpg"


def bg_path():
    return CUSTOM_BG if CUSTOM_BG.exists() else ROOT / "backgrounds" / "beton.png"


_bg = None
def free_bg(im, force=False):
    """Заміна фону через vinted_bg.py, якщо встановлено rembg. Інакше None.
    Річ вирізається маскою, її пікселі не перемальовуються; генеративних моделей тут немає."""
    global _bg
    if not USE_BG and not force:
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
        covered = _bg.place(str(src), str(bg_path()), str(out))
    except Exception as e:
        log("vinted_bg:", e)
        return None
    # річ займає надто мало або майже весь кадр — вирізка, найімовірніше, крива
    if not 0.08 < covered < 0.92:
        return None
    return Image.open(out).convert("RGB")


def process(im, with_bg=True):
    """Безкоштовна обробка без ШІ. Повертає (фото, рушій).
    Фон міняється лише коли with_bg (перше фото альбому — річ цілком): крупні плани rembg псує."""
    fixed = free_fix(im)
    bg = free_bg(fixed) if with_bg else None
    return (bg or fixed), ("bg" if bg else "light")


def gem_call(parts):
    """Текстовий запит до Gemini з перебором моделей (як gemCall у трекері). Повертає текст."""
    body = json.dumps({"contents": [{"parts": parts}],
                       "generationConfig": {"responseMimeType": "application/json", "temperature": 0.4}}).encode()
    last = "немає моделей"
    for m in GEM_MODELS:
        for attempt in range(3):
            req = urllib.request.Request(
                f"https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent", body,
                {"Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY})
            try:
                with urllib.request.urlopen(req, timeout=120) as r:
                    d = json.loads(r.read())
            except urllib.error.HTTPError as e:
                last = f"{m}: HTTP {e.code} {e.read()[:200].decode('utf-8', 'replace')}"
                if e.code == 503 and attempt < 2:
                    time.sleep(5)
                    continue
                break  # 404/429/400 — наступна модель
            except Exception as e:  # обрив зв'язку
                last = f"{m}: {e}"
                if attempt < 2:
                    time.sleep(5)
                    continue
                break
            txt = "".join(p.get("text", "") for c in d.get("candidates") or []
                          for p in (c.get("content") or {}).get("parts") or [] if not p.get("thought")).strip()
            if txt:
                return txt
            last = f"{m}: порожня відповідь"
            break
    raise RuntimeError("Gemini: " + last)


def write_text(images, caption, olx):
    """Назва/опис/хештеги італійською. images — список PIL (до 5). Повертає (dict, None) або (None, причина)."""
    if not GEMINI_KEY:
        return None, None
    olx_txt = "—"
    if olx and olx.get("title"):
        olx_txt = f"{olx['title']}" + (f" ({olx['price']} грн)" if olx.get("price") else "")
        if olx.get("size"):
            olx_txt += f"; розмір на {'Shafa' if olx.get('src') == 'shafa' else 'OLX'}: {olx['size']}"
        if olx.get("desc"):
            olx_txt += "\nОпис продавця (українською, лише як підказка; бирка на фото важливіша): " + olx["desc"][:900]
    parts = [{"text": TEXT_PROMPT.format(caption=caption or "—", olx=olx_txt)}]
    for k, im in enumerate(images[:MAX_AI_PHOTOS], 1):
        parts.append({"text": f"Foto {k}:"})
        small = im.copy()
        small.thumbnail((1024, 1024))
        parts.append({"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(jpeg(small, 85)).decode()}})
    try:
        raw = gem_call(parts)
        m = re.search(r"\{.*\}", raw, re.S)
        t = json.loads(m.group(0) if m else raw)
    except Exception as e:
        return None, str(e)[:200]
    if not isinstance(t, dict):
        return None, "Gemini відповів не в тому форматі"
    for k in ("description", "brand", "size", "category", "condition", "color", "gender"):
        v = t.get(k)  # інколи замість рядка приходить список, число або текст "null"
        v = ", ".join(map(str, v)) if isinstance(v, list) else str(v).strip() if v is not None else None
        t[k] = None if not v or v.lower() in ("null", "none") else v
    if not t.get("title") or not t.get("description"):
        return None, "Gemini не дав назву чи опис"
    t["title"] = str(t["title"]).strip()
    if len(t["title"]) > 60:
        t["title"] = t["title"][:61].rsplit(" ", 1)[0]
    tags = re.findall(r"#\w+", str(t.get("hashtags") or ""))
    t["hashtags"] = " ".join(dict.fromkeys(tags))[:400]
    return t, None


# ---------- Сховище: гілка photo-drafts ----------

def git(*args, check=True):
    r = run_git(args, PHOTO_DIR)
    if check and r.returncode:
        raise RuntimeError(f"git {' '.join(args)}: {r.stderr.strip()[:300]}")
    return r


def repo_init():
    if (PHOTO_DIR / ".git").exists():
        # комп'ютер вимкнули посеред git — замок лишається, і кожен наступний запис на GitHub падав би
        (PHOTO_DIR / ".git" / "index.lock").unlink(missing_ok=True)
        return
    PHOTO_DIR.parent.mkdir(parents=True, exist_ok=True)
    r = run_git(["clone", "-q", "--depth", "1", "--branch", BRANCH, REPO_URL, str(PHOTO_DIR)], timeout=900)
    if r.returncode:
        # порожню гілку створюємо, лише якщо GitHub точно відповів, що її немає: через обрив зв'язку
        # порожня копія затерла б усі фото й чернетки (push у цю гілку завжди з force)
        if run_git(["ls-remote", "--exit-code", "--heads", REPO_URL, BRANCH]).returncode != 2:
            raise RuntimeError("git clone: " + r.stderr.strip()[:300])
        PHOTO_DIR.mkdir(parents=True, exist_ok=True)
        git("init", "-q")
        git("remote", "add", "origin", REPO_URL)
        git("checkout", "-q", "--orphan", BRANCH)
    git("config", "user.name", "olx-phone")
    git("config", "user.email", "olx-phone@users.noreply.github.com")
    (PHOTO_DIR / ".gitignore").write_text(".tmp/\n*.part\n")
    if not (PHOTO_DIR / "drafts.json").exists():
        save_db({"items": []})
    readme = PHOTO_DIR / "README.md"
    if not readme.exists():
        readme.write_text("Службова гілка фото-бота (collector/photobot.py). Перезаписується щоразу, історії немає.\n",
                          encoding="utf-8")


def write_json(path, data, indent=None):
    """Запис через тимчасовий файл: якщо комп'ютер вимкнеться посеред запису, лишиться попередня версія."""
    tmp = path.with_name(path.name + ".part")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=indent)
        f.flush()
        os.fsync(f.fileno())
    for attempt in range(5):
        try:
            return os.replace(tmp, path)
        except PermissionError:  # Windows: файл саме хтось читає (антивірус, git)
            if attempt == 4:
                raise
            time.sleep(0.2)


def read_store(name):
    """drafts.json / money.json. Пошкоджений файл відновлюємо з останнього коміту, а не вважаємо порожнім:
    інакше наступний запис стер би всі речі, а expire() — і всі фото."""
    path = PHOTO_DIR / name
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError) as e:
        r = git("show", f"HEAD:{name}", check=False)
        if r.returncode == 0:
            db = json.loads(r.stdout)
            log(name, "пошкоджено, відновлено з останнього збереження:", e)
            write_json(path, db, 1)
            return db
        if isinstance(e, FileNotFoundError):
            return {"items": []}
        raise RuntimeError(f"{name} пошкоджено, відновити немає з чого: {e}")


def load_db():
    with DB_LOCK:
        return read_store("drafts.json")


def save_db(db):
    db["updated"] = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
    write_json(PHOTO_DIR / "drafts.json", db, 1)


# Відправка на GitHub іде в окремому потоці: push на поганому зв'язку триває хвилинами,
# і раніше весь цей час бот не відповідав на кнопки й не приймав фото.
PUB = {"prune": False, "fails": 0}
PUB_EVENT = threading.Event()


def publish(msg="photo-drafts", prune=False):
    """Попросити зберегти зміни на GitHub. Повертається одразу; без зв'язку спроби тривають, доки не вийде."""
    if prune:
        PUB["prune"] = True
    PUB_EVENT.set()


def publish_now(msg="photo-drafts", prune=False):
    """Один коміт без історії: amend + force push. Старі фото зникають з GitHub разом із ним."""
    with DB_LOCK:
        git("add", "-A")
        has_head = git("rev-parse", "-q", "--verify", "HEAD", check=False).returncode == 0
        git("commit", "-q", "--amend", "-m", msg) if has_head else git("commit", "-q", "-m", msg)
    r = git("push", "-q", "-f", "origin", f"HEAD:{BRANCH}", check=False)
    if r.returncode:
        raise RuntimeError("git push: " + r.stderr.strip()[:200])
    if prune:
        git("reflog", "expire", "--expire=now", "--all", check=False)
        git("gc", "-q", "--prune=now", check=False)


def publisher():
    while True:
        PUB_EVENT.wait()
        PUB_EVENT.clear()
        prune, PUB["prune"] = PUB["prune"], False
        try:
            publish_now(prune=prune)
        except Exception as e:
            PUB["fails"] += 1
            PUB["prune"] = PUB["prune"] or prune
            log("publish:", e)
            if PUB["fails"] == 4:
                say(f"Не можу зберегти фото на GitHub: {e}\nНа комп'ютері все є, пробую далі сам.")
            time.sleep(min(15 * PUB["fails"], 300))
            PUB_EVENT.set()
            continue
        if PUB["fails"] >= 4:
            say("GitHub знову працює, усі фото збережено ✅")
        PUB["fails"] = 0


def unpublished():
    """Чи лишилося з минулого запуску щось не відправлене на GitHub."""
    if git("status", "--porcelain", check=False).stdout.strip():
        return True
    head = git("rev-parse", "HEAD", check=False).stdout.strip()
    return bool(head) and head != git("rev-parse", f"refs/remotes/origin/{BRANCH}", check=False).stdout.strip()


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
    # немає в локальному items.json — оновити репозиторій і спробувати ще раз
    if not getattr(olx_item, "pulled", False):
        olx_item.pulled = True
        run_git(["pull", "-q", "--ff-only"], ROOT, timeout=120)
        try:
            return olx_item(text)
        finally:
            olx_item.pulled = False
    return {"id": oid}


UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36",
      "Accept-Language": "uk,ru;q=0.8,en;q=0.6"}


def http_get(url, timeout=40):
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                return r.read()
        except Exception as e:
            log("http:", url[:80], e)
            time.sleep(3 * (attempt + 1))
    return None


def olx_fetch(url):
    """Фото й дані оголошення OLX: спершу items.json трекера, далі сама сторінка (JSON-LD / og:image)."""
    info = olx_item(url) or {}
    info = dict(info, url=info.get("url") or url)
    photos, desc = [], ""
    try:
        items = json.loads((ROOT / "items.json").read_text(encoding="utf-8"))
        full = next((i for i in items if i.get("id") == info.get("id")), None) or {}
        photos = list(full.get("photos") or [])
        info.setdefault("size", full.get("size"))
    except Exception:
        pass
    html = http_get(url)
    if html:
        h = html.decode("utf-8", "replace")
        for blk in re.findall(r'<script[^>]+application/ld\+json[^>]*>(.*?)</script>', h, re.S):
            try:
                j = json.loads(blk)
            except Exception:
                continue
            for o in (j if isinstance(j, list) else [j]):
                if not isinstance(o, dict) or o.get("@type") not in ("Product", "Offer", "IndividualProduct"):
                    continue
                img = o.get("image") or []
                img = [img] if isinstance(img, str) else [x if isinstance(x, str) else x.get("url", "") for x in img]
                if img and len(img) >= len(photos):
                    photos = [x for x in img if x]
                desc = desc or str(o.get("description") or "")
                info.setdefault("title", o.get("name"))
                off = o.get("offers") or {}
                if isinstance(off, dict) and off.get("price") and not info.get("price"):
                    info["price"] = off.get("price")
        if not photos:
            photos = re.findall(r'<meta property="og:image" content="([^"]+)"', h)
        if not info.get("title"):
            m = re.search(r'<meta property="og:title" content="([^"]+)"', h)
            info["title"] = m and m.group(1)
    # більший розмір фото
    big = []
    for u in photos:
        u = u.replace("{width}x{height}", "1000x1333")
        u = re.sub(r";s=\d+x\d+", ";s=1000x1333", u)
        if u not in big:
            big.append(u)
    info["desc"] = re.sub(r"\s+", " ", desc).strip()
    return info, big[:MAX_PHOTOS]


def shafa_fetch(url):
    """Дані оголошення Shafa для текстів: назва, ціна, бренд, розмір, опис продавця. БЕЗ ФОТО.
    Умови Shafa (§6.2, §3.18) забороняють копіювати їхній вміст і брати фото з інтернету, а Vinted хоче
    ваші власні фото, тож фото речі ви знімаєте самі — бот лише підставляє факти з оголошення як підказку.
    Повертає dict або None, якщо сторінка не відкрилась."""
    html = http_get(url)
    if not html:
        return None
    h = html.decode("utf-8", "replace")
    meta = lambda prop: (lambda m: m and _unhtml(m.group(1)))(
        re.search(r'<meta[^>]+(?:property|name)="%s"[^>]+content="([^"]*)"' % re.escape(prop), h))
    canon = meta("og:url") or url
    m = re.search(r"/item/(\d+)", canon) or re.search(r"/item/(\d+)", url)
    info = {"src": "shafa", "id": "shafa-" + m.group(1) if m else None, "url": canon.split("#")[0]}
    desc = ""
    for blk in re.findall(r'<script[^>]+application/ld\+json[^>]*>(.*?)</script>', h, re.S):
        try:
            j = json.loads(blk)
        except Exception:
            continue
        for o in (j if isinstance(j, list) else [j]):
            if isinstance(o, dict) and o.get("@type") == "Product":
                info["title"] = o.get("name")
                desc = str(o.get("description") or "")
                b = o.get("brand")
                info["brand"] = b.get("name") if isinstance(b, dict) else b
                off = o.get("offers") or {}
                if isinstance(off, list):
                    off = off[0] if off else {}
                if isinstance(off, dict) and off.get("price"):
                    info["price"] = off.get("price")
    info["title"] = info.get("title") or re.sub(r"\s*\|\s*Шафа\s*$", "", meta("og:title") or "") or None
    info["brand"] = info.get("brand") or meta("og:brand")
    blurb = (meta("description") or "") + " " + (meta("og:description") or "")
    if not info.get("price"):
        m = re.search(r"Ціна:\s*([\d\s]+)\s*грн|за\s+([\d\s]+)\s*грн", blurb)
        if m:
            info["price"] = re.sub(r"\s", "", m.group(1) or m.group(2))
    m = re.search(r"Розмір(?:и)?:\s*([^✓,.]+?)(?:\s*✓|,|\.\s|$)", blurb)
    if m:
        info["size"] = m.group(1).strip()
    info["desc"] = re.sub(r"\s+", " ", desc).strip()
    if not info.get("title"):
        return None
    return {k: v for k, v in info.items() if v not in (None, "")}


def _unhtml(t):
    import html as _h
    return _h.unescape(t or "").strip()


SHAFA_PENDING = {}  # останнє посилання Shafa: дані чекають на ваш альбом фото


def shafa_job(url):
    """Посилання Shafa у чат (окремим повідомленням) → назва/ціна/розмір/опис → чекаємо ВАШІ фото цієї речі."""
    say_now("Дивлюся оголошення Shafa…")
    info = shafa_fetch(url)
    if not info:
        say("Не вдалося відкрити це оголошення Shafa. Перевірте посилання або спробуйте пізніше.")
        return
    SHAFA_PENDING.clear()
    SHAFA_PENDING.update(info=info, ts=time.time())
    line = info["title"] + (f" — {info['price']} грн" if info.get("price") else "") + \
        (f", розмір {info['size']}" if info.get("size") else "")
    say(f"Shafa: {line}\n\nТепер надішліть СВОЇ фото цієї речі (альбом: першим — річ цілком, останнім — бирка). "
        "Назву, ціну й опис продавця я підставлю як підказку для тексту Vinted.\n"
        "Фото з Shafa не беру: їхні правила забороняють копіювати фото, а Vinted знімає оголошення з чужими фото.")


def shafa_for(caption):
    """Дані Shafa для нового альбому: посилання в підписі або надіслане перед цим (до SHAFA_WAIT_SEC)."""
    m = SHAFA_LINK.search(caption or "")
    if m:
        return shafa_fetch(m.group(0))
    if SHAFA_PENDING and time.time() - SHAFA_PENDING["ts"] < SHAFA_WAIT_SEC:
        info = SHAFA_PENDING["info"]
        SHAFA_PENDING.clear()
        return info
    return None


def olx_job(url, model=None, cards=False):
    """Посилання OLX у чат → фото з оголошення, тексти, картка (як для своїх фото).
    Фон не міняється (на фото продавців часто килимки й інші предмети — rembg приймає їх за річ);
    за бажанням — кнопка «🖼 Замінити фон», скасувати — «↩ Оригінальне фото»."""
    say_now("Беру фото й опис з OLX…")
    info, photos = olx_fetch(url)
    if not photos:
        say("Не вдалося взяти фото з цього оголошення (OLX не віддав сторінку). Спробуйте ще раз пізніше.")
        return
    handle_group({"photos": [{"url": u, "keep": None} for u in photos], "captions": [url],
                  "olx_info": info, "bg": AUTO_BG, "model": model, "cards": cards})


def new_id():
    return datetime.datetime.now().strftime("p%y%m%d-%H%M%S-") + "".join(random.choices(string.ascii_lowercase, k=3))


@locked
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


ACTIVE = set()  # речі, які саме обробляються: папка вже є, а запису в drafts.json ще немає


@locked
def expire():
    db = load_db()
    cut = (datetime.datetime.now() - datetime.timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%d")
    old = [i["id"] for i in db["items"] if i.get("created", "")[:10] < cut]
    known = {i["id"] for i in db["items"]}
    # папки без запису в drafts.json — залишки обробки, що впала
    orphans = [d.name for d in PHOTO_DIR.glob("p*") if d.is_dir() and d.name not in known and d.name not in ACTIVE]
    if not old and not orphans:
        return
    for did in old + orphans:
        shutil.rmtree(PHOTO_DIR / did, ignore_errors=True)
    db["items"] = [i for i in db["items"] if i["id"] not in old]
    save_db(db)
    publish("photo-drafts", prune=True)
    log("видалено старі:", old, "залишки:", orphans)


# ---------- Вага для вкладки «Гроші» ----------

WEIGHT_PROMPT = ("Sulla foto c'è un capo di abbigliamento o un accessorio, forse appoggiato su una bilancia. "
    "Se si vede il display di una bilancia, leggi il numero mostrato e convertilo in grammi (se è in kg moltiplica per 1000). "
    "Se la bilancia non c'è, stima il peso del capo in grammi in base a tipo, taglia e materiale. "
    'Rispondi solo con JSON: {"grams": numero intero, "source": "scale" oppure "estimate", '
    '"item": "nome breve del capo in ucraino, con la marca se visibile"}')


def parse_weight_caption(cap):
    """Підпис до фото ваги → (грами вручну або None, ціна ₴ або None, OLX-дані або None, назва)."""
    t = WEIGHT_CMD.sub("", cap or "").strip()
    grams = price = None
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*(кг|kg)\b", t, re.I)
    if m:
        grams = round(float(m.group(1).replace(",", ".")) * 1000)
        t = t.replace(m.group(0), " ")
    else:
        m = re.search(r"(\d{2,5})\s*(г|гр|g)\b", t, re.I)
        if m:
            grams = int(m.group(1))
            t = t.replace(m.group(0), " ")
    m = re.search(r"(\d[\d\s]{0,6})\s*(грн|₴|uah)", t, re.I)
    if m:
        price = int(re.sub(r"\s", "", m.group(1)))
        t = t.replace(m.group(0), " ")
    olx = None
    m = OLX_LINK.search(t) or OLX_RE.search(t)
    if m:
        olx = olx_item(m.group(0)) or None
        t = t.replace(m.group(0), " ")
    return grams, price, olx, re.sub(r"\s+", " ", t).strip(" ,;—-")


@locked
def money_add(rec):
    db = read_store("money.json")
    items = [rec] + db.get("items", [])
    for old in items[100:]:  # старі записи — разом із фото
        if old.get("ph"):
            (PHOTO_DIR / old["ph"]).unlink(missing_ok=True)
    db["items"] = items[:100]
    db["updated"] = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
    write_json(PHOTO_DIR / "money.json", db, 1)
    publish("photo-drafts", prune=len(items) > 100)


def weight_job(fid, cap):
    """Фото речі (на вагах) → вага → запис у money.json для вкладки «Гроші»."""
    grams, price, olx, title = parse_weight_caption(cap)
    src, item, im = "hand", "", None
    if fid:
        data = download(fid)
        if not data:
            say("Не вдалося завантажити фото, надішліть ще раз.")
            return
        im = load(data)
        im.thumbnail((1280, 1280))
    if not grams:
        if not GEMINI_KEY:
            say("Щоб читати вагу з фото, потрібен GEMINI_API_KEY у ~/.olx-env. "
                "Або напишіть вагу в підписі: /vaga 850 г")
            return
        raw = gem_call([{"text": WEIGHT_PROMPT},
                        {"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(jpeg(im, 85)).decode()}}])
        try:
            m = re.search(r"\{.*\}", raw, re.S)
            o = json.loads(m.group(0) if m else raw)
            grams = int(round(float(o.get("grams") or 0)))
            src = "scale" if o.get("source") == "scale" else "ai"
            item = str(o.get("item") or "")[:80]
        except Exception:
            m = re.search(r"\d{2,5}", raw)
            grams, src = (int(m.group(0)), "ai") if m else (0, "ai")
        if not grams:
            say("Не зміг визначити вагу з фото. Напишіть її в підписі: /vaga 850 г")
            return
    olx = olx or {}
    name = title or olx.get("title") or item or "Річ без назви"
    price = price or (int(float(olx["price"])) if str(olx.get("price") or "").replace(".", "").isdigit() else None)
    rec = {"id": "w" + datetime.datetime.now().strftime("%y%m%d%H%M%S"), "ts": int(time.time() * 1000),
           "t": name[:80], "g": grams, "src": src, "b": price, "oid": olx.get("id")}
    if im is not None:  # фото для картки у вкладці «Гроші» (мініатюру трекер робить сам)
        with DB_LOCK:
            (PHOTO_DIR / "money").mkdir(exist_ok=True)
            small = im.copy()
            small.thumbnail((480, 480))
            (PHOTO_DIR / "money" / f"{rec['id']}.jpg").write_bytes(jpeg(small, 80))
        rec["ph"] = f"money/{rec['id']}.jpg"
    money_add({k: v for k, v in rec.items() if v not in (None, "")})
    ship = (grams + PACK_G) / 1000 * EUR_PER_KG
    how = {"scale": "з ваг на фото", "ai": "оцінка за фото, перевірте", "hand": "з підпису"}[src]
    say(f"⚖️ {name}\nВага: {grams} г ({how})\n"
        f"Вінниця → Європа: ({grams} + {PACK_G} г) × {EUR_PER_KG:g} €/кг = {ship:.2f} €"
        + (f"\nКупівля: {price} ₴" if price else "")
        + "\n\nЗапис чекає у вкладці «Гроші» → «З бота». Там допишіть Нову пошту й ціну.",
        reply_markup={"inline_keyboard": [[{"text": "Відкрити «Гроші»", "web_app": {"url": MONEY_URL}}]]})


# ---------- Річ: група фото ----------

NET_RETRIES = 5        # скільки разів відкладати річ, якщо Telegram не віддає фото
NET_RETRY_SEC = 120


class RetryLater(Exception):
    """Немає зв'язку: задачу варто повторити трохи згодом."""


def handle_group(group):
    caption = " ".join(c for c in group["captions"] if c).strip()
    caption, cap_cards, cap_focus = split_cards(caption)
    want_cards = bool(group.get("cards") or cap_cards)
    card_focus = cap_focus or (group["cards"] if isinstance(group.get("cards"), str) else "")
    want_model, model_note = AUTO_MODEL or want_cards or group.get("model") is not None, group.get("model") or ""
    mt = MODEL_TAG.search(caption)
    if mt:
        want_model, model_note = True, (model_note or mt.group(1)).strip()
        caption = caption[:mt.start()].strip()
    olx = group.get("olx_info") or group.get("_olx") or olx_item(caption) or shafa_for(caption)
    did = new_id()
    folder = PHOTO_DIR / did
    ACTIVE.add(did)
    folder.mkdir(parents=True)
    left = WORK.qsize()
    say_now(f"Обробляю річ ({len(group['photos'])} фото)" + (f", ще {left} у черзі" if left else "") + "…")
    notes, got = [], []  # got: (n, im, keep)
    for n, ph in enumerate(group["photos"][:MAX_PHOTOS], 1):
        try:
            data = http_get(ph["url"]) if ph.get("url") else download(ph["file_id"])
        except Exception as e:
            log("download:", e)
            data = None
        if not data and ph.get("file_id") and group.get("_net", 0) < NET_RETRIES:
            # немає зв'язку з Telegram: краще обробити всю річ за кілька хвилин, ніж загубити фото
            shutil.rmtree(folder, ignore_errors=True)
            group["_olx"] = olx  # дані Shafa беруться один раз
            raise RetryLater(f"фото {n} з {len(group['photos'])} не завантажилось")
        if not data:
            notes.append(f"фото {n}: не завантажилось")
            continue
        try:
            im = load(data)
        except Exception as e:
            notes.append(f"фото {n}: не відкривається ({e})")
            continue
        (folder / f"{n}o.jpg").write_bytes(jpeg(im))
        got.append((n, im, ph["keep"]))
    if not got:
        shutil.rmtree(folder, ignore_errors=True)
        say("Жодне фото не вдалося обробити.")
        return
    # Спершу тексти: Gemini бачить усі фото, сам знаходить бирки й читає з них розмір
    text, terr = write_text([im for _, im, _ in got], caption, olx)
    if terr:
        notes.append("тексти: " + terr)
    labels = set()
    if text:
        for x in text.get("label_photos") or []:
            try:
                if 1 <= int(x) <= len(got):
                    labels.add(got[int(x) - 1][0])
            except (TypeError, ValueError):
                pass
        text.pop("label_photos", None)
    photos, previews = [], []
    bg_done = False  # фон — лише на першому обробленому фото (річ цілком)
    for n, im, keep in got:
        rec = {"orig": f"{did}/{n}o.jpg", "proc": None, "engine": "orig", "w": im.width, "h": im.height}
        if n == got[0][0]:
            keep = None  # перше фото — завжди річ цілком
        if keep or n in labels:
            rec["keep"] = keep or "бирка/деталь"  # без обробки
            previews.append(folder / f"{n}o.jpg")
        else:
            try:
                out, engine = process(im, with_bg=(AUTO_BG or group.get("bg")) and not bg_done)
            except Exception as e:
                log("process:", e)
                out, engine = im, "orig"
            bg_done = True
            (folder / f"{n}p.jpg").write_bytes(jpeg(out))
            rec.update(proc=f"{did}/{n}p.jpg", engine=engine)
            previews.append(folder / f"{n}p.jpg")
        photos.append(rec)
    if olx:
        olx = {k: v for k, v in olx.items() if k != "desc"}
    item = {"id": did, "created": datetime.datetime.now().strftime("%Y-%m-%d %H:%M"),
            "caption": caption, "olx": olx, "photos": photos, "text": text, "status": "new",
            "size": (size_from(caption) if not group.get("olx_info") else None) or norm_size((text or {}).get("size"))
                    or (norm_size(olx.get("size")) if olx and olx.get("src") == "shafa" else None),
            "gender": gender_from((text or {}).get("gender")), "price": None}
    if model_note:
        item["model_note"] = model_note[:1500]
    with DB_LOCK:
        db = load_db()
        db["items"].insert(0, item)
        save_db(db)
        publish("photo-drafts")
    # результат у чат: альбом фото (по 10), потім картка з кнопками
    for i in range(0, len(previews), 10):
        part = previews[i:i + 10]
        if len(part) == 1:
            tg("sendPhoto", {"chat_id": CHAT}, {"photo": ("1.jpg", part[0].read_bytes())}, timeout=120)
            continue
        media = [{"type": "photo", "media": f"attach://f{k}"} for k in range(len(part))]
        tg("sendMediaGroup", {"chat_id": CHAT, "media": json.dumps(media)},
           {f"f{k}": (f"{k}.jpg", p.read_bytes()) for k, p in enumerate(part)}, timeout=120)
    r = say(card_text(item, notes), reply_markup=card_kb(item))
    if r:
        with DB_LOCK:
            db = load_db()
            for i in db["items"]:
                if i["id"] == did:
                    i["msg"] = r.get("message_id")
            save_db(db)
    if want_model:
        model_job(did, auto=not mt and group.get("model") is None)
    if want_cards:
        cards_job(did, card_focus)


# ---------- Картка речі в чаті: розмір, стать, ціна → «В чернетку» ----------

SIZES = ["XS", "S", "M", "L", "XL", "XXL"]
PRICES = [15, 20, 25, 30, 40, 50, 60, 80]
GENDERS = {"m": "Чоловіче", "w": "Жіноче", "u": "Унісекс"}
STATUS = {"new": "", "q": "✅ У черзі на чернетку", "cancel": "❌ Відмінено", "draft": "📝 Чернетка створена"}
AWAIT = {}  # чекаємо текст від користувача: {"id": ..., "field": "size"|"price"}


def norm_size(v):
    v = (str(v or "")).strip().upper().replace("TAGLIA", "").strip()
    if not v or v in ("NULL", "NONE", "N/A"):
        return None
    return v[:12]


def size_from(caption):
    m = re.search(r"(?:^|\s)(XXS|XS|S|M|L|XL|XXL|XXXL|[2-6]XL|\d{2}(?:[.,]5)?)(?=\s|$|[,.;])", caption or "", re.I)
    return m.group(1).upper() if m else None


def gender_from(v):
    v = (v or "").lower()
    return "m" if v.startswith("uomo") else "w" if v.startswith("donna") else "u" if v.startswith("unisex") else None


def brand_median(brand):
    """Медіана ваших цін на Vinted по бренду (vinted.json) — підказка для ціни."""
    if not brand:
        return None
    try:
        vit = json.loads((ROOT / "vinted.json").read_text(encoding="utf-8")).get("items") or []
    except Exception:
        return None
    b = brand.lower()
    p = sorted(i["price"] for i in vit if b in (i.get("brand") or "").lower() and i.get("price"))
    if len(p) < 2:
        return None
    m = len(p) // 2
    return p[m] if len(p) % 2 else (p[m - 1] + p[m]) / 2


def missing(item):
    return [n for f, n in (("size", "розмір"), ("gender", "стать"), ("price", "ціну")) if not item.get(f)]


def card_text(item, notes=()):
    t = item.get("text") or {}
    title = (item.get("olx") or {}).get("title") or item.get("caption") or t.get("title") or "Річ"
    kept = sum(1 for p in item["photos"] if p.get("keep"))
    ai = sum(1 for p in item["photos"] if p.get("engine") == "model")
    out = [f"«{title}» — {len(item['photos'])} фото" + (f", {kept} без обробки (бирки/деталі)" if kept else "")
           + (", перше — ШІ на моделі" if ai else "")]
    if t:
        out += ["", t.get("title", ""), "", t.get("description", ""), "", t.get("hashtags", "")]
    out += ["", f"Розмір: {item.get('size') or '—'} · Стать: {GENDERS.get(item.get('gender'), '—')} · "
                f"Ціна: {'€' + str(item['price']) if item.get('price') else '—'}"]
    med = brand_median(t.get("brand"))
    if med and not item.get("price"):
        out.append(f"Ваша медіана {t.get('brand')} на Vinted: €{med:g}")
    st = item.get("status", "new")
    if STATUS.get(st):
        out += ["", STATUS[st]]
    elif missing(item):
        out += ["", "Оберіть " + ", ".join(missing(item)) + ", потім «В чернетку»."]
    if notes:
        out += [""] + list(notes)
    return "\n".join(out)[:4000]


def card_kb(item):
    did, st = item["id"], item.get("status", "new")
    if st in ("q", "cancel", "draft"):
        return {"inline_keyboard": [[{"text": "↺ Змінити", "callback_data": f"s:{did}:new"}],
                                    [{"text": "🗑 Видалити фото", "callback_data": f"del:{did}"}]]}
    mark = lambda v, cur: ("✓ " if str(v) == str(cur) else "") + str(v)
    sz = item.get("size")
    rows = [[{"text": mark(v, sz), "callback_data": f"f:{did}:size:{v}"} for v in SIZES],
            [{"text": ("✓ " + sz) if sz and sz not in SIZES else "Інший розмір", "callback_data": f"a:{did}:size"}],
            [{"text": mark(n, GENDERS.get(item.get("gender"))), "callback_data": f"f:{did}:gender:{k}"}
             for k, n in GENDERS.items()],
            [{"text": mark(f"€{v}", f"€{item.get('price')}"), "callback_data": f"f:{did}:price:{v}"} for v in PRICES[:4]],
            [{"text": mark(f"€{v}", f"€{item.get('price')}"), "callback_data": f"f:{did}:price:{v}"} for v in PRICES[4:]]
            + [{"text": "Своя ціна", "callback_data": f"a:{did}:price"}],
            [{"text": "✅ В чернетку", "callback_data": f"s:{did}:q"},
             {"text": "❌ Відмінити", "callback_data": f"s:{did}:cancel"}],
            [{"text": "🖼 Замінити фон", "callback_data": f"bg:{did}"},
             {"text": "↩ Оригінальне фото", "callback_data": f"ub:{did}"}],
            [{"text": "👗 Стиль", "callback_data": f"md:{did}"}, {"text": "➕ Картки", "callback_data": f"cd:{did}"}]
            + ([{"text": "↩ Без моделі", "callback_data": f"um:{did}"}]
               if any(p.get("engine") == "model" for p in item["photos"]) else []),
            [{"text": "🗑 Видалити фото", "callback_data": f"del:{did}"}]]
    return {"inline_keyboard": rows}


def apply_size(item):
    """Додати розмір у назву й опис, якщо Gemini його не знав."""
    t, sz = item.get("text"), item.get("size")
    if not t or not sz:
        return
    if "taglia" not in t.get("title", "").lower():
        cand = f"{t['title']} Taglia {sz}"
        if len(cand) <= 60:
            t["title"] = cand
    d = t.get("description", "")
    d = re.sub(r"[ \t]*[^.\n]*[Tt]aglia non[^.]*\.", "", d).strip()
    if f"taglia {sz}".lower() not in d.lower():
        d = (d + f" Taglia {sz}.").strip()
    t["description"] = d


def refresh_card(item, chat_msg_id=None):
    mid = chat_msg_id or item.get("msg")
    if mid:
        tg("editMessageText", {"chat_id": CHAT, "message_id": mid, "text": card_text(item),
                               "reply_markup": card_kb(item)})


@locked
def on_card(cb):
    """Натискання кнопок картки. Повертає текст підказки для answerCallbackQuery."""
    parts = (cb.get("data") or "").split(":")
    db = load_db()
    item = next((i for i in db["items"] if i["id"] == (parts[1] if len(parts) > 1 else "")), None)
    if not item:
        return "Цієї речі вже немає"
    mid = (cb.get("message") or {}).get("message_id")
    item["msg"] = mid or item.get("msg")
    kind = parts[0]
    if kind == "f" and len(parts) == 4:
        field, val = parts[2], parts[3]
        item[field] = int(val) if field == "price" else val
        if field == "size":
            apply_size(item)
        hint = "Збережено"
    elif kind == "a" and len(parts) == 3:
        AWAIT.clear()
        AWAIT.update(id=item["id"], field=parts[2])
        say("Напишіть " + ("розмір (наприклад 46, W32 або XL)" if parts[2] == "size" else "ціну в євро, лише число"))
        return "Чекаю відповідь"
    elif kind == "s" and len(parts) == 3:
        if parts[2] == "q" and missing(item):
            return "Спершу оберіть " + ", ".join(missing(item))
        item["status"] = parts[2]
        hint = {"q": "У черзі на чернетку", "cancel": "Відмінено", "new": "Можна змінити"}.get(parts[2], "OK")
    else:
        return ""
    save_db(db)
    refresh_card(item, mid)
    if kind == "s":
        try:
            publish("photo-drafts")  # черга видна розширенню Vinted і трекеру
        except Exception as e:
            log("publish:", e)
            return "Не вдалося зберегти на GitHub, спробуйте ще раз"
    return hint


@locked
def _mark_drafted(ids):
    """Позначити речі «Чернетка створена» (вони вже є на Vinted). Повертає змінені речі."""
    db = load_db()
    changed = [i for i in db["items"] if i["id"] in set(ids) and i.get("status", "new") in ("new", "q")]
    for i in changed:
        i["status"] = "draft"
    if changed:
        save_db(db)
    return changed


def on_drafted(ids):
    """Розширення Vinted повідомило, що ці речі вже на Vinted: прибрати їх із черги «В чернетку»."""
    changed = _mark_drafted(ids)
    if not changed:
        return
    for i in changed:
        try:
            refresh_card(i)
        except Exception as e:
            log("drafted: картка", i["id"], e)
    try:
        with DB_LOCK:
            publish("photo-drafts")
    except Exception as e:
        log("drafted: publish", e)
    log("drafted: з черги прибрано", len(changed))


@locked
def on_await_text(text):
    """Відповідь на «Інший розмір» / «Своя ціна». True — текст використано."""
    if not AWAIT:
        return False
    if re.search(r"https?://", text) or MODEL_TAG.match(text) or CARDS_TAG.match(text):
        AWAIT.clear()  # це нова річ або команда, а не розмір чи ціна
        return False
    db = load_db()
    item = next((i for i in db["items"] if i["id"] == AWAIT.get("id")), None)
    field = AWAIT.get("field")
    AWAIT.clear()
    if not item:
        return False
    if field == "price":
        m = re.search(r"\d+(?:[.,]\d+)?", text)
        if not m:
            say("Не бачу числа. Натисніть «Своя ціна» ще раз.")
            return True
        item["price"] = round(float(m.group(0).replace(",", ".")))
    else:
        item["size"] = norm_size(text)
        apply_size(item)
    save_db(db)
    refresh_card(item)
    say(f"Записав: {'€' + str(item['price']) if field == 'price' else item['size']}")
    return True


HELP = ("Надішліть альбом фото однієї речі: першим — річ цілком, останнім — бирка з розміром.\n"
        "Підпис не обов'язковий (можна ID/посилання OLX або розмір). Бирки й деталі я знаходжу сам і не обробляю.\n"
        "Під результатом — кнопки: розмір, стать, ціна, «В чернетку». Черновик на Vinted заповнює кнопка "
        "«Із черги» на сторінці vinted.it «Продати» (розширення Chrome).\n\n"
        "Посилання Shafa (з сайту або «Поділитися» в додатку Shafa): надішліть його, потім свої фото речі — "
        "назву, ціну й опис з Shafa я підставлю в текст.\n\n"
        "/vaga — вага речі для вкладки «Гроші»: ОДНЕ фото речі на вагах з підписом /vaga "
        "(можна додати ціну «1500 грн» або вагу «850 г»)\n"
        "/collect — як запустити збір OLX\n"
        "/queue — кнопка «📋 Трекер» під полем вводу (з неї «Надіслати чергу» передає чергу мені)\n"
        "/list — останні речі\n/del <id> — видалити фото речі з GitHub\n"
        "/fon — свій фон: надішліть фото фону з підписом /fon. Кнопка «🖼 Замінити фон» під карткою міняє фон на першому фото\n\n"
        "Фото на моделі (ШІ): /stil — надішліть 1–3 фото-еталони стилю з підписом /stil. Далі «👗 На моделі» під карткою, "
        "або #модель у підписі альбому чи поруч із посиланням OLX (після #модель — деталі речі), "
        "або «/model деталі» для останньої речі. Реальні фото лишаються, ШІ-фото стає першим.\n"
        "Найпростіше: посилання OLX + слово «стиль» (у тому ж повідомленні або наступним). "
        "«картки» — ШІ-картки в тому ж стилі: спина і 2–3 деталі крупно (лого, нашивка, замок, комір — бот вибирає сам, "
        "або вкажіть: «картки лого на грудях, бігунок замка»). Можна разом: «стиль картки». "
        "Фото з підписом /stil — це еталон стилю, а не річ.")


# ---------- Збір OLX ----------
# Пошук іде у вашому браузері (закладка «Збір OLX» на www.olx.ua, collector/bookmarklet.txt):
# напряму OLX відповідає 403. Закладка кладе olx-found.json у «Завантаження», бот його помічає,
# зливає в items.json і пушить (collector/collect_run.py), потім пише підсумок.

COLLECT_LOCK = threading.Lock()
TRACKER_URL = "https://gangbas01.github.io/olx-tracker/"
COLLECT_HOWTO = ("Збір OLX: на комп'ютері відкрийте www.olx.ua у Chrome і натисніть закладку «Збір OLX» "
                 "на панелі закладок. Через 3–10 хвилин браузер збереже файл, а я сам додам нові оголошення "
                 "в трекер і напишу підсумок. Комп'ютер і цей бот мають бути увімкнені.")


FILE_TRIES, FILE_NEXT = {}, {}  # файл збору чекає на зв'язок із GitHub: скільки спроб було, коли наступна
FILE_MAX_TRIES = 10


def _wait_net(path, e):
    """Немає зв'язку з GitHub: файл лишаємо в «Завантаженнях» і пробуємо ще. True — буде нова спроба."""
    import collect_run
    n = FILE_TRIES[path] = FILE_TRIES.get(path, 0) + 1
    if not isinstance(e, collect_run.NetError) or n >= FILE_MAX_TRIES:
        FILE_TRIES.pop(path, None)
        FILE_NEXT.pop(path, None)
        return False
    FILE_NEXT[path] = time.time() + min(60 * n, 600)
    if n == 1:
        say("Немає зв'язку з GitHub. Файл не загублено, спробую ще раз сам.")
    return True


def _ready(files):
    return [p for p in files if FILE_NEXT.get(p, 0) <= time.time()]


def _save_job(path):
    import collect_run  # collector/collect_run.py
    try:
        r = collect_run.save(path)
        path.unlink(missing_ok=True)
        msg = f"Збір OLX збережено.\n{r['line']}"
        if r["new"]:
            msg += "\n\nТрекер оновиться за хвилину-дві (якщо відкритий — закрийте й відкрийте знову)."
        say(msg, reply_markup={"inline_keyboard": [[{"text": "Відкрити трекер", "web_app": {"url": TRACKER_URL}}]]})
        log("збір:", r["line"])
    except Exception as e:
        log("збір: помилка", e)
        if _wait_net(path, e):
            return
        try:  # перейменувати, щоб не обробляти той самий файл по колу
            path.rename(path.with_name(time.strftime("olx-zbir-pomylka-%m%d-%H%M%S.json")))
        except Exception:
            pass
        say(f"Збір OLX не вдалося зберегти: {e}"[:4000])
    finally:
        COLLECT_LOCK.release()


def _sent_job(path):
    import collect_run
    try:
        r = collect_run.save_sent(path)
        path.unlink(missing_ok=True)
        msg = f"Черга OLX: надіслано {r['sent']}"
        if r["skipped"]:
            msg += f", пропущено {r['skipped']} (знято з OLX)"
        if r["failed"]:
            msg += f", не вийшло {r['failed']} — вони лишились у черзі"
        msg += ".\nУ трекері вони тепер у «Чекаємо» (оновиться за хвилину-дві)."
        say(msg, reply_markup={"inline_keyboard": [[{"text": "Відкрити трекер", "web_app": {"url": TRACKER_URL}}]]})
        log("черга:", msg)
    except Exception as e:
        log("черга: помилка", e)
        if _wait_net(path, e):
            return
        try:
            path.rename(path.with_name(time.strftime("olx-sent-pomylka-%m%d-%H%M%S.json")))
        except Exception:
            pass
        say(f"Черга OLX: не вдалося позначити «Надіслано»: {e}"[:4000])
    finally:
        COLLECT_LOCK.release()


def check_downloads():
    """Новий файл збору (або відправки черги) в «Завантаженнях» → зберегти у фоні (бот тим часом приймає фото)."""
    sys.path.insert(0, str(ROOT / "collector"))
    import collect_run
    sent = _ready(collect_run.pending(collect_run.SENT_PATTERN))
    if sent:
        path = sent[0]
        try:
            if time.time() - path.stat().st_mtime < 3:
                return
        except OSError:
            return
        if COLLECT_LOCK.acquire(blocking=False):
            threading.Thread(target=_sent_job, args=(path,), daemon=True).start()
        return
    files = _ready(collect_run.pending())
    if not files:
        return
    path = files[0]
    try:  # браузер ще пише файл?
        if time.time() - path.stat().st_mtime < 3:
            return
    except OSError:
        return
    if not COLLECT_LOCK.acquire(blocking=False):
        return
    if path not in FILE_TRIES:
        say_now("Бачу новий збір OLX, додаю в трекер…")
    threading.Thread(target=_save_job, args=(path,), daemon=True).start()


# ---------- Черга «Запит у черзі» → продавцям OLX ----------
# Трекер, відкритий кнопкою «📋 Трекер» (клавіатура бота), після «Так, надіслати» віддає список ID (web_app_data).
# Розширення Chrome на www.olx.ua бере чергу з http://127.0.0.1:8737 (collector/olx_queue.py), пише продавцям
# після «Почати» і повідомляє, кого надіслано; бот записує їх у replies.json → трекер переводить у «Чекаємо».

KB_FLAG = pathlib.Path.home() / ".olx-kb-sent"
TRACKER_KB = {"keyboard": [[{"text": "📋 Трекер", "web_app": {"url": TRACKER_URL}}]],
              "resize_keyboard": True, "is_persistent": True}


def send_keyboard():
    say("Кнопка «📋 Трекер» — під полем вводу. Відкривайте трекер нею: тоді «📨 Надіслати чергу» передає чергу мені, "
        "а www.olx.ua у Chrome сам покаже список (розширення «OLX трекер»), посилання копіювати не треба.",
        reply_markup=TRACKER_KB)
    try:
        KB_FLAG.write_text("1")
    except OSError:
        pass


_COLLECT_OPEN = {"ts": 0}


def collect_in_chrome():
    """Кнопка «🔄 Збір OLX» у трекері: відкрити www.olx.ua саме в Chrome, а не в браузері за замовчуванням."""
    if time.time() - _COLLECT_OPEN["ts"] < 5:  # подвійний натиск
        return True
    exe = gemini_jobs.chrome_path()
    if not exe:
        log("збір: Chrome не знайдено (можна вказати CHROME_PATH у ~/.olx-env)")
        return False
    try:
        subprocess.Popen([exe, "https://www.olx.ua/uk/"])
    except OSError as e:
        log("збір: Chrome не запустився:", e)
        return False
    _COLLECT_OPEN["ts"] = time.time()
    return True


def on_web_app_data(data):
    import olx_queue
    try:
        d = json.loads(data)
        if d.get("model"):  # кнопка «👗 На моделі» у трекері
            WORK.put({"model": str(d["model"])})
            say("Роблю фото на моделі, це 20–60 секунд…")
            return
        if d.get("rebg"):  # кнопка «🖼 Замінити фон» у трекері
            WORK.put({"rebg": str(d["rebg"])})
            say("Міняю фон на першому фото, це до хвилини…")
            return
        ids = d.get("olxq") or []
        n = olx_queue.set_queue(ids, ROOT)
    except Exception as e:
        log("черга: помилка", e)
        say(f"Черга: не вдалося прийняти список ({e})"[:4000])
        return
    if not n:
        say("Черга: не знайшов цих оголошень у items.json.")
        return
    say(f"Черга прийнята: {n}" + (f" з {len(ids)} (решти немає в items.json)" if n < len(ids) else "") + ". Відкрийте www.olx.ua у Chrome на цьому комп'ютері — праворуч унизу з'явиться "
        "список, натисніть «Почати». Продавцям нічого не піде, доки ви не натиснете «Почати».")


SENT_WARNED = {"on": False}


def flush_sent(result=None):
    """Записати надіслані в replies.json (через collect_run.save_sent) і написати підсумок."""
    import collect_run, olx_queue, tempfile
    with COLLECT_LOCK:
        pend = olx_queue.pending_sent()
        if not pend:
            return
        path = pathlib.Path(tempfile.gettempdir()) / "olx-sent-ext.json"
        path.write_text(json.dumps({"sent": pend}), encoding="utf-8")
        try:
            collect_run.save_sent(path)
        except Exception as e:
            log("черга: помилка", e)
            olx_queue.touch_pending()  # список лишається на диску, наступна спроба за 10 хв
            if not SENT_WARNED["on"]:
                SENT_WARNED["on"] = True
                say(f"Черга OLX: поки не вдалося позначити «Надіслано» ({e}). Список збережено, спробую ще сам."[:4000])
            return
        SENT_WARNED["on"] = False
        olx_queue.drop_pending(pend)
    r = result or {}
    msg = f"Черга OLX: надіслано {len(pend)}"
    if r.get("skipped"):
        msg += f", пропущено {len(r['skipped'])} (знято з OLX)"
    if r.get("failed"):
        msg += f", не вийшло {len(r['failed'])} — вони лишились у черзі"
    msg += ".\nУ трекері вони тепер у «Чекаємо» (оновиться за хвилину-дві)."
    left = len(olx_queue.get_queue().get("items", []))
    if left and r:
        msg += f"\nУ черзі ще {left}."
    say(msg, reply_markup={"inline_keyboard": [[{"text": "Відкрити трекер", "web_app": {"url": TRACKER_URL}}]]})
    log("черга:", msg)


BG_CMD = re.compile(r"\s*/(fon|фон|bg)\b", re.I)


def handle_text(text):
    t = text.strip()
    m = re.match(r"/start\s+model_([\w-]+)$", t)
    if m:  # «👗 На моделі» у трекері, відкритому не з кнопки під полем вводу
        WORK.put({"model": m.group(1)})
        say("Роблю фото на моделі, це 20–60 секунд…")
        return None
    m = re.match(r"/(?:model|модель)(?:@\w+)?\b[ \t:,-]*(.*)$", t, re.I | re.S)
    if m:  # «/model деталі» — для останньої речі
        with DB_LOCK:
            db = load_db()
            last = db["items"][0] if db["items"] else None
            if last and m.group(1).strip():
                last["model_note"] = m.group(1).strip()[:1500]
                save_db(db)
        if not last:
            say("Спершу надішліть фото речі або посилання OLX.")
        else:
            WORK.put({"model": last["id"]})
            say("Роблю фото на моделі для останньої речі" + (" з вашими деталями" if m.group(1).strip() else "")
                + ", це 20–60 секунд…")
        return None
    if STYLE_CMD.match(t):
        if re.search(r"очист|скин|clear|reset|видал|удал", t, re.I):
            model_photo.clear_style()
            say("Ваші еталони стилю видалено. Тепер працює вбудований: Mammut на сірому бетоні, вид згори.")
        else:
            n = len(model_photo.style_paths())
            say(f"Еталонів стилю зараз: {n} з {model_photo.MAX_STYLE}.\n"
                "Додати: надішліть фото з підписом /stil (світло, фон, поза, модель — як має виглядати результат). "
                "Можна фото людини в схожій речі: її річ буде замінено на вашу.\nСкинути: /stil очистити")
        return None
    m = re.match(r"/start\s+bg_([\w-]+)$", t)
    if m:  # «🖼 Замінити фон» у трекері, відкритому не з кнопки під полем вводу
        WORK.put({"rebg": m.group(1)})
        say("Міняю фон на першому фото, це до хвилини…")
        return None
    if BG_CMD.match(t):
        if re.search(r"станд|бетон|default|reset|скин", t, re.I):
            CUSTOM_BG.unlink(missing_ok=True)
            say("Повернув стандартний фон (бетон).")
        else:
            say("Щоб поставити свій фон: надішліть ОДНЕ фото фону (без речі) з підписом /fon\n"
                "Зараз фон: " + ("ваш" if CUSTOM_BG.exists() else "стандартний бетон") + ".\n"
                "Повернути бетон: /fon стандарт")
    elif t.startswith("/collect") or t == "/start collect" or t.lower() in ("збір", "сбор"):
        say(COLLECT_HOWTO)
    elif t.startswith("/queue"):
        send_keyboard()
    elif t.startswith("/start") or t.startswith("/help"):
        say(HELP)
        send_keyboard()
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


def set_bg(fid):
    """/fon з фото: зберегти свій фон."""
    data = download(fid)
    if not data:
        say("Не вдалося завантажити фото фону, надішліть ще раз.")
        return
    im = load(data)
    im.thumbnail((2400, 2400))
    im.save(CUSTOM_BG, "JPEG", quality=92)
    say("Фон збережено ✅ Щоб поставити його на перше фото речі, натисніть «🖼 Замінити фон» під карткою "
        "(або в трекері, вкладка «Фото»). Оригінали фото не змінюються.\n"
        "Найприродніше виходить фон, знятий строго згори, з тієї ж висоти й при тому ж світлі, без сторонніх предметів.\n"
        "Повернути стандартний бетон: /fon стандарт")


def rebg(did):
    """Кнопка «🖼 Замінити фон»: перше фото речі — на поточний фон."""
    with DB_LOCK:
        item = next((i for i in load_db()["items"] if i["id"] == did), None)
    if not item:
        say("Цієї речі вже немає.")
        return
    k, rec = next(((k, r) for k, r in enumerate(item["photos"]) if not r.get("keep") and r.get("engine") != "model"),
                  (None, None))
    if rec is None:
        say("У цієї речі немає фото, де видно річ цілком.")
        return
    src = PHOTO_DIR / rec["orig"]
    if not src.exists():
        say("Оригінал фото вже видалено з комп'ютера, фон не замінити.")
        return
    out = free_bg(free_fix(Image.open(src).convert("RGB")), force=True)
    if out is None:
        say("Не вийшло акуратно вирізати річ (або не встановлено rembg). Фото залишив як було.")
        return
    name = f"{did}/{pathlib.Path(rec['orig']).stem[:-1]}f{int(time.time()) % 100000}.jpg"
    (PHOTO_DIR / name).write_bytes(jpeg(out))
    with DB_LOCK:
        db = load_db()
        it = next((i for i in db["items"] if i["id"] == did), None)
        if not it:
            return
        old = it["photos"][k].get("proc")
        it["photos"][k].update(proc=name, engine="bg")
        save_db(db)
        if old and old != name and "f" in pathlib.Path(old).stem:
            (PHOTO_DIR / old).unlink(missing_ok=True)  # попередня заміна фону
        publish("photo-drafts")
    tg("sendPhoto", {"chat_id": CHAT, "caption": "Новий фон на першому фото ✅"},
       {"photo": ("bg.jpg", (PHOTO_DIR / name).read_bytes())}, timeout=120)


def unbg(did):
    """Кнопка «↩ Оригінальне фото»: перше фото — знову без заміни фону (лише світло)."""
    with DB_LOCK:
        db = load_db()
        item = next((i for i in db["items"] if i["id"] == did), None)
        if not item:
            say("Цієї речі вже немає.")
            return
        k, rec = next(((k, r) for k, r in enumerate(item["photos"]) if not r.get("keep") and r.get("engine") != "model"),
                      (None, None))
        if rec is None or rec.get("engine") != "bg":
            say("На першому фото фон і так оригінальний.")
            return
        src = PHOTO_DIR / rec["orig"]
        if not src.exists():
            say("Оригінал фото вже видалено з комп'ютера.")
            return
        name = f"{did}/{pathlib.Path(rec['orig']).stem[:-1]}p.jpg"
        out, engine = process(Image.open(src).convert("RGB"), with_bg=False)
        (PHOTO_DIR / name).write_bytes(jpeg(out))
        old = rec.get("proc")
        rec.update(proc=name, engine=engine)
        save_db(db)
        if old and old != name:
            (PHOTO_DIR / old).unlink(missing_ok=True)
        publish("photo-drafts")
    tg("sendPhoto", {"chat_id": CHAT, "caption": "Повернув оригінальний фон на першому фото ✅"},
       {"photo": ("1.jpg", (PHOTO_DIR / name).read_bytes())}, timeout=120)


_API_FAIL = {"ts": 0}  # коли API востаннє не дав картинку: авто-режим тоді не засипає чат пакетами


def model_job(did, auto=False, shot="front", focus=""):
    """«👗 На моделі»: нове перше фото — людина в цій речі в стилі еталонів /stil.
    Основний шлях — ваша підписка Gemini Pro у Chrome (gemini_jobs.py + розширення), запасний — Gemini API,
    останній — пакет для ручного запуску. Повторне натискання — новий варіант. Реальні фото не змінюються."""
    with DB_LOCK:
        item = next((i for i in load_db()["items"] if i["id"] == did), None)
    if not item:
        say("Цієї речі вже немає.")
        return
    srcs = [PHOTO_DIR / r["orig"] for r in item["photos"] if r.get("engine") != "model" and not r.get("keep")]
    srcs = [p for p in srcs if p.exists()][:model_photo.MAX_ITEM]
    if not srcs:
        say("Немає фото самої речі на комп'ютері (лише бирки або фото вже видалені).")
        return
    styles = model_photo.style_paths()
    if shot != "front":
        # додаткова картка: приклад композиції + вже зроблене стильне фото спереду (для однакових кольорів)
        styles = model_photo.shot_refs(shot) or styles
        front = [PHOTO_DIR / r["orig"] for r in item["photos"]
                 if r.get("engine") == "model" and r.get("shot", "front") == "front"]
        srcs = ([p for p in front if p.exists()][:1] + srcs)[:model_photo.MAX_ITEM]
    item_ims = [Image.open(p).convert("RGB") for p in srcs]
    details = model_photo.details_of(item)

    def via_api(why_browser=None):
        if why_browser:
            log("model (браузер):", why_browser)
        try:
            if not GEMINI_KEY:
                raise RuntimeError("немає GEMINI_API_KEY")
            out, used = model_photo.generate(GEMINI_KEY, item_ims, details, item.get("gender"), log=log, shot=shot, focus=focus)
        except Exception as e:
            log("model (API):", e)
            why = (f"браузер: {why_browser}; " if why_browser else "") + f"API: {e}"
            if auto and time.time() - _API_FAIL["ts"] < 12 * 3600:
                say("Фото на моделі не вийшло (" + why[:200] + "). Спробувати ще раз — «👗 На моделі» під карткою.")
                return
            _API_FAIL["ts"] = time.time()
            manual_model_pack(item, srcs, why)
            return
        save_model_photo(did, out, used, shot, focus)

    if MODEL_VIA == "browser":
        prompt = model_photo.build_prompt(details, item.get("gender"), bool(styles), web_styles=len(styles),
                                          web_items=len(item_ims), shot=shot, focus=focus)
        gemini_jobs.submit(did, prompt, [Image.open(p) for p in styles], item_ims,
                           on_ok=lambda im: save_model_photo(did, im, "gemini-web", shot, focus), on_fail=via_api)
        if shot != "front":
            pass  # про картки бот пише один раз у cards_job
        elif not auto:
            say(("Роблю фото в стилі еталону" if model_photo.MODE == "product" else "Роблю фото на моделі")
                + " в Gemini (ваша підписка, Chrome на цьому комп'ютері), це 1–3 хвилини…")
    else:
        via_api()


def model_last(note):
    """«стиль [деталі]» після посилання OLX чи альбому: фото на моделі для найновішої речі.
    Якщо авто-режим уже зробив його щойно і деталей немає — не дублюємо."""
    with DB_LOCK:
        db = load_db()
        it = db["items"][0] if db["items"] else None
        if not it:
            say("Спершу надішліть посилання OLX або фото речі.")
            return
        recent = any(r.get("engine") == "model" for r in it["photos"]) or \
            any(j["did"] == it["id"] for j in gemini_jobs.JOBS.values())
        if recent and not note:
            say("Для цієї речі фото на моделі вже є або вже робиться. Інший варіант — «🔄 Ще варіант» "
                "або «стиль що змінити».")
            return
        if note:
            it["model_note"] = note[:1500]
            save_db(db)
    model_job(it["id"])


SHOT_NAME = {"front": "Фото в стилі", "back": "Картка: спина"}
DETAILS_PROMPT = """These are photos of one second-hand clothing item for sale. List the 2-3 most attractive details
that deserve their own close-up photo in a listing, chosen from what is REALLY visible: e.g. chest logo, sleeve patch,
collar and its lining, zip puller, hood toggles, cuffs, pocket, buttons, print, inner label, fabric texture.
Combine neighbouring details into one close-up when they are next to each other (e.g. "collar lining and zip puller").
Answer ONLY with JSON: {"details": ["short English description with position", ...]}"""


def pick_details(srcs):
    """Які деталі варто показати крупно: Gemini (текст, працює й на безкоштовному ключі) дивиться фото речі."""
    if not GEMINI_KEY:
        return []
    parts = [{"text": DETAILS_PROMPT}]
    for p in srcs[:MAX_AI_PHOTOS]:
        im = Image.open(p).convert("RGB")
        im.thumbnail((1024, 1024))
        parts.append({"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(jpeg(im, 85)).decode()}})
    try:
        raw = gem_call(parts)
        m = re.search(r"\{.*\}", raw, re.S)
        got = json.loads(m.group(0) if m else raw).get("details") or []
        return [str(x).strip()[:160] for x in got if str(x).strip()][:3]
    except Exception as e:
        log("details:", e)
        return []


def cards_job(did, focus_text=""):
    """«картки [що показати]»: додаткові ШІ-картки в тому ж стилі — спина і 2–3 крупні плани деталей.
    Деталі — ваші (через кому після «картки») або ті, що Gemini знайде на фото (лого, нашивка, замок, комір…)."""
    with DB_LOCK:
        item = next((i for i in load_db()["items"] if i["id"] == did), None)
    if not item:
        say("Цієї речі вже немає.")
        return
    has_front = any(r.get("engine") == "model" and r.get("shot", "front") == "front" for r in item["photos"])
    if not has_front and not any(j["did"] == did for j in gemini_jobs.JOBS.values()):
        model_job(did, auto=True)  # спершу головне фото «стиль», картки — після нього
    srcs = [PHOTO_DIR / r["orig"] for r in item["photos"] if r.get("engine") != "model"]
    srcs = [p for p in srcs if p.exists()]
    focus = [x.strip() for x in re.split(r"[,;\n]+", focus_text or "") if x.strip()][:4]
    if not focus:
        focus = pick_details(srcs) or ["collar, zip puller, chest logo and sleeve patch"]
    say("Роблю картки: спина + крупно " + "; ".join(focus) + ". По 1–3 хвилини на кожну…")
    model_job(did, auto=True, shot="back")
    for k, f in enumerate(focus, 1):
        model_job(did, auto=True, shot=f"detail{k}", focus=f)
    with DB_LOCK:
        db = load_db()
        it = next((i for i in db["items"] if i["id"] == did), None)
        if it:
            it["card_focus"] = focus
            save_db(db)


def shot_again(did, shot):
    """«🔄 Ще варіант» під карткою: той самий ракурс і та сама деталь."""
    if shot not in ("back",) and not re.fullmatch(r"detail\d", shot):
        return model_job(did)
    with DB_LOCK:
        it = next((i for i in load_db()["items"] if i["id"] == did), None) or {}
    focus = next((r.get("focus", "") for r in it.get("photos", []) if r.get("shot") == shot), "")
    if not focus and shot.startswith("detail"):
        fl = it.get("card_focus") or []
        k = int(shot[6:]) - 1
        focus = fl[k] if 0 <= k < len(fl) else ""
    model_job(did, shot=shot, focus=focus)


def cards_last(focus_text=""):
    with DB_LOCK:
        db = load_db()
        it = db["items"][0] if db["items"] else None
    if not it:
        say("Спершу надішліть посилання OLX або фото речі.")
        return
    cards_job(it["id"], focus_text)


def save_model_photo(did, out, used, shot="front", focus=""):
    """Поставити ШІ-фото на своє місце (головне — першим, картки — за ним) і надіслати в чат.
    Нове фото того ж ракурсу замінює попереднє."""
    out.thumbnail((MAX_SIDE, MAX_SIDE))
    name = f"{did}/m{int(time.time()) % 1000000}.jpg"
    (PHOTO_DIR / name).write_bytes(jpeg(out, 92))
    with DB_LOCK:
        db = load_db()
        it = next((i for i in db["items"] if i["id"] == did), None)
        if not it:
            return
        same = lambda r: r.get("engine") == "model" and r.get("shot", "front") == shot
        old = [r for r in it["photos"] if same(r)]
        rec = {"orig": name, "proc": name, "engine": "model", "shot": shot, "ai": used, "w": out.width, "h": out.height}
        if focus:
            rec["focus"] = focus
        ai = [r for r in it["photos"] if r.get("engine") == "model" and not same(r)] + [rec]
        order = lambda sh: 0 if sh == "front" else 1 if sh == "back" else 2 + int(re.sub(r"\D", "", sh) or 0)
        ai.sort(key=lambda r: order(r.get("shot", "front")))
        it["photos"] = ai + [r for r in it["photos"] if r.get("engine") != "model"]
        save_db(db)
        for r in old:
            (PHOTO_DIR / r["orig"]).unlink(missing_ok=True)
        try:
            publish("photo-drafts")
        except Exception as e:
            log("publish:", e)
    again = f"md:{did}" if shot == "front" else f"ms:{did}:{shot}"
    kb = {"inline_keyboard": [[{"text": "🔄 Ще варіант", "callback_data": again},
                               {"text": "↩ Без ШІ-фото", "callback_data": f"um:{did}"}]]
          + ([[{"text": "➕ Картки: спина і деталі", "callback_data": f"cd:{did}"}]] if shot == "front" else [])}
    head = ("Картка: " + focus if focus else SHOT_NAME.get(shot, "Картка")) if shot != "front" else \
        ("Фото в стилі" if model_photo.MODE == "product" else "Фото на моделі")
    tg("sendPhoto", {"chat_id": CHAT, "reply_markup": json.dumps(kb),
                     "caption": head + " ✅ " + ("Стоїть першим, реальні фото — далі. " if shot == "front" else
                                                "Стоїть після головного фото. ")
                                + "Перевірте логотип і колір: якщо щось не так — «🔄 Ще варіант»."},
       {"photo": ("model.jpg", (PHOTO_DIR / name).read_bytes())}, timeout=120)
    if it.get("msg"):
        try:
            refresh_card(it)
        except Exception as e:
            log("card:", e)


def manual_model_pack(item, srcs, why):
    """API не дав картинку (немає ключа, немає оплати API, ліміт): надсилаємо все для додатку Gemini вручну.
    Підписка Google AI Pro діє в додатку Gemini й AI Studio, а не для ключа API."""
    styles = model_photo.style_paths()
    files = [("style", p) for p in styles] + [("item", p) for p in srcs[:model_photo.MAX_ITEM]]
    media = [{"type": "photo", "media": f"attach://f{k}"} for k in range(len(files))]
    if len(files) > 1:
        tg("sendMediaGroup", {"chat_id": CHAT, "media": json.dumps(media)},
           {f"f{k}": (f"{k}.jpg", p.read_bytes()) for k, (_, p) in enumerate(files)}, timeout=120)
    else:
        tg("sendPhoto", {"chat_id": CHAT}, {"photo": ("1.jpg", files[0][1].read_bytes())}, timeout=120)
    order = (f"Перші {len(styles)} фото — STYLE, далі — GARMENT. " if styles else "Усі фото — GARMENT. ")
    say(f"Gemini API не зробив картинку ({why[:200]}).\n\nЗробіть у додатку Gemini (ваша підписка Pro): збережіть фото вище, "
        f"додайте їх у чат Gemini в тому ж порядку і вставте текст нижче. {order}"
        "Готове фото збережіть і додайте в чернетку Vinted першим.")
    say(model_photo.build_prompt(model_photo.details_of(item), item.get("gender"), bool(styles)))


@locked
def unmodel(did):
    """«↩ Без моделі»: прибрати ШІ-фото речі."""
    db = load_db()
    it = next((i for i in db["items"] if i["id"] == did), None)
    old = [r for r in (it or {}).get("photos", []) if r.get("engine") == "model"]
    if not old:
        return False
    it["photos"] = [r for r in it["photos"] if r.get("engine") != "model"]
    save_db(db)
    for r in old:
        (PHOTO_DIR / r["orig"]).unlink(missing_ok=True)
    publish("photo-drafts")
    if it.get("msg"):
        try:
            refresh_card(it)
        except Exception as e:
            log("card:", e)
    return True


PENDING_JOBS = pathlib.Path.home() / ".olx-photobot-jobs.json"  # незроблені задачі: переживають перезапуск бота


class _Work(queue.Queue):
    """Черга задач, яка зберігається на диск: якщо бот перезапустили посеред обробки
    (оновлення, збій, вимкнення), після старту він доробить посилання/альбоми, а не загубить їх мовчки."""

    def _save(self, jobs):
        try:
            write_json(PENDING_JOBS, jobs)
        except Exception as e:
            log("jobs:", e)

    def _load(self):
        try:
            return json.loads(PENDING_JOBS.read_text(encoding="utf-8"))
        except Exception:
            return []

    def put(self, item, block=True, timeout=None, persist=True):
        if persist:
            item = dict(item, _k=item.get("_k") or uuid.uuid4().hex[:8])
            with DB_LOCK:
                jobs = self._load()
                if not any(j.get("_k") == item["_k"] for j in jobs):
                    self._save(jobs + [item])
        super().put(item, block, timeout)

    def finished(self, item):
        with DB_LOCK:
            self._save([j for j in self._load() if j.get("_k") != item.get("_k")])

    def later(self, item, sec):
        """Повторити задачу за sec секунд. На диску вона лишається, тож перезапуск її не загубить."""
        with DB_LOCK:
            self._save([item if j.get("_k") == item.get("_k") else j for j in self._load()])
        t = threading.Timer(sec, super().put, (item,))
        t.daemon = True
        t.start()

    def resume(self):
        # задача, на якій бот падав уже тричі, — викидаємо, щоб не падати по колу
        jobs = [dict(j, _tries=j.get("_tries", 0) + 1) for j in self._load() if isinstance(j, dict)]
        jobs = [j for j in jobs if j["_tries"] <= 3]
        with DB_LOCK:
            self._save(jobs)
        for j in jobs:
            super().put(j)
        return len(jobs)


WORK = _Work()  # готові альбоми: обробляються по одному у фоні, бот тим часом приймає нові


def worker():
    while True:
        g = WORK.get()
        again = False
        try:
            if "cards_last" in g:
                cards_last(g["cards_last"] if isinstance(g["cards_last"], str) else "")
            elif "cards" in g and "olx" not in g and "photos" not in g:
                cards_job(g["cards"], g.get("focus") or "")
            elif "model_last" in g:
                model_last(g["model_last"])
            elif "model_shot" in g:
                shot_again(g["model_shot"], str(g.get("shot") or "front"))
            elif "model" in g and "photos" not in g and "olx" not in g:
                model_job(g["model"])
            elif "rebg" in g:
                rebg(g["rebg"])
            elif "unbg" in g:
                unbg(g["unbg"])
            elif "olx" in g:
                olx_job(g["olx"], g.get("model"), g.get("cards"))
            elif "shafa" in g:
                shafa_job(g["shafa"])
            elif "weight" in g:
                weight_job(g["weight"], g.get("cap") or "")
            else:
                handle_group(g)
        except RetryLater as e:
            again = True
            g = dict(g, _net=g.get("_net", 0) + 1)
            log("відкладаю:", e, "спроба", g["_net"])
            if g["_net"] == 1:
                say_now("Telegram зараз погано віддає фото. Річ не загублена, спробую ще раз за дві хвилини.")
            WORK.later(g, NET_RETRY_SEC)
        except Exception as e:
            ACTIVE.clear()
            log("помилка:", e, traceback.format_exc(limit=-3).replace("\n", " | "))
            if "model" in g and "photos" not in g and "olx" not in g:
                say(f"Не вдалося зробити фото на моделі: {e}"[:4000])
            elif "rebg" in g or "unbg" in g:
                say(f"Не вдалося змінити фон: {e}")
            elif "weight" in g:
                say(f"Не вдалося визначити вагу: {e}\nНадішліть фото ще раз або напишіть вагу: /vaga 850 г")
            else:
                say(f"Помилка обробки: {e}\nНадішліть цей альбом ще раз.")
                try:
                    expire()  # прибрати недороблену папку, щоб вона не потрапила на GitHub
                except Exception as e2:
                    log("expire:", e2)
        finally:
            ACTIVE.clear()
            if not again:
                WORK.finished(g)
            WORK.task_done()


GROUPS_FILE = pathlib.Path.home() / ".olx-photobot-groups.json"


def groups_save(groups, order):
    """Фото, що ще збираються в альбом: Telegram їх удруге не віддасть, тож перезапуск не має їх губити."""
    try:
        write_json(GROUPS_FILE, [[k, groups[k]] for k in order])
    except Exception as e:
        log("groups:", e)


def groups_load():
    try:
        saved = [(k, dict(g, ts=time.time())) for k, g in json.loads(GROUPS_FILE.read_text(encoding="utf-8")) if g["photos"]]
    except Exception:
        saved = []
    return dict(saved), [k for k, _ in saved]


def group_sec(key):
    """Альбом Telegram приходить за секунди; окремі фото чекаємо GROUP_SEC."""
    return 4 if key != "solo" else GROUP_SEC


def handle_update(u, st):
    """Одне оновлення від Telegram. st — стан розмови: groups, order, weight."""
    groups, order = st["groups"], st["order"]
    cb = u.get("callback_query")
    if cb:
        if str(cb["from"]["id"]) != CHAT:
            return
        d = cb.get("data") or ""
        if d.startswith("del:"):
            hint = "Фото видалено" if delete_item(d[4:]) else "Вже видалено"
        elif d.startswith("bg:"):
            WORK.put({"rebg": d[3:]})
            hint = "Міняю фон, це до хвилини…"
        elif d.startswith("ub:"):
            WORK.put({"unbg": d[3:]})
            hint = "Повертаю оригінал…"
        elif d.startswith("md:"):
            WORK.put({"model": d[3:]})
            hint = "Роблю фото в стилі, 1–3 хв…"
        elif d.startswith("cd:"):
            WORK.put({"cards": d[3:]})
            hint = "Роблю картки: спина і деталі…"
        elif d.startswith("ms:"):
            _, sdid, sshot = (d.split(":") + ["", ""])[:3]
            WORK.put({"model_shot": sdid, "shot": sshot})
            hint = "Роблю інший варіант картки…"
        elif d.startswith("um:"):
            hint = "ШІ-фото прибрано" if unmodel(d[3:]) else "ШІ-фото вже немає"
        else:
            try:
                hint = on_card(cb)
            except Exception as e:
                log("card:", e)
                hint = "Помилка, спробуйте ще раз"
        tg("answerCallbackQuery", {"callback_query_id": cb["id"], "text": hint})
        return
    msg = u.get("message") or {}
    if str((msg.get("chat") or {}).get("id")) != CHAT:
        return  # бот лише для власника
    if msg.get("web_app_data"):
        on_web_app_data(msg["web_app_data"].get("data") or "")
        return
    fid = photo_of(msg)
    cap = msg.get("caption") or ""
    if fid and not msg.get("media_group_id") and (WEIGHT_CMD.match(cap) or
                                                  (time.time() - st["weight"] < WEIGHT_WAIT_SEC and not KEEP_RE.search(cap))):
        st["weight"] = 0
        WORK.put({"weight": fid, "cap": cap})
        return
    if msg.get("text") and WEIGHT_CMD.match(msg["text"]):
        if parse_weight_caption(msg["text"])[0]:  # «/vaga 850 г …» — фото не потрібне
            WORK.put({"weight": None, "cap": msg["text"]})
            return
        st["weight"] = time.time()
        say("Надішліть ОДНЕ фото речі, краще на вагах, щоб було видно табло. "
            "Я прочитаю вагу і додам запис у вкладку «Гроші».")
        return
    if fid and STYLE_CMD.match(cap):
        try:
            n = model_photo.add_style(load(download(fid)))
            say(f"Еталон стилю збережено ✅ ({n} з {model_photo.MAX_STYLE}). Тепер «👗 На моделі» під карткою "
                "або #модель у підписі робить фото в цьому стилі. Скинути: /stil очистити")
        except Exception as e:
            log("set_style:", e)
            say(f"Не вдалося зберегти еталон: {e}")
        return
    if fid and BG_CMD.match(cap):
        try:
            set_bg(fid)
        except Exception as e:
            log("set_bg:", e)
            say(f"Не вдалося зберегти фон: {e}")
        return
    if fid:
        keep = None
        m = KEEP_RE.search(cap)
        if m:
            keep = m.group(0).lower()
        key = msg.get("media_group_id") or "solo"
        if key not in groups:
            groups[key] = {"photos": [], "captions": []}
            order.append(key)
        g = groups[key]
        if any(p.get("m") == msg.get("message_id") for p in g["photos"]):
            return  # те саме фото вдруге (бот перезапустився, не встигнувши підтвердити)
        g["photos"].append({"file_id": fid, "keep": keep, "m": msg.get("message_id")})
        if cap and not keep:
            g["captions"].append(cap)
        g["ts"] = time.time()
        # новий альбом почався — попередні окремі фото вже повна річ
        if key != "solo" and "solo" in groups:
            WORK.put(groups.pop("solo"))
            order.remove("solo")
    elif msg.get("text") and not msg["text"].startswith("/") and on_await_text(msg["text"]):
        pass
    elif msg.get("text") and not order and SHAFA_LINK.search(msg["text"]) and not OLX_LINK.search(msg["text"]):
        WORK.put({"shafa": SHAFA_LINK.search(msg["text"]).group(0)})
    elif msg.get("text") and not order and OLX_LINK.search(msg["text"]):
        txt = msg["text"]
        before, cards, focus = split_cards(txt)
        mt = MODEL_TAG.search(before)
        WORK.put({"olx": OLX_LINK.search(txt).group(0), "cards": (focus or True) if cards else False,
                  "model": (mt.group(1).strip() if mt else None) if (mt or AUTO_MODEL or cards) else None})
        if WORK.qsize() > 1:
            say_now(f"Прийняв посилання, у черзі {WORK.qsize()}.")
    elif msg.get("text"):
        rest = handle_text(msg["text"])
        if rest and order:
            g = groups[order[-1]]  # текст — підпис до останньої речі
            g["captions"].append(rest)
            g["ts"] = time.time()
        elif rest and CARDS_TAG.match(rest):
            # «картки [що крупно]» окремим повідомленням — спина і деталі для останньої речі
            WORK.put({"cards_last": split_cards(rest)[2] or True})
            say("Прийняв «картки»: зроблю спину і деталі крупним планом для останньої речі.")
        elif rest and MODEL_TAG.match(rest):
            # «стиль [деталі] [картки …]» окремим повідомленням — для останньої речі
            # (через чергу: якщо посилання OLX ще обробляється, спершу дочекаємося його)
            before, with_cards, focus = split_cards(rest)
            WORK.put({"model_last": MODEL_TAG.match(before).group(1).strip()})
            if with_cards:
                WORK.put({"cards_last": focus or True})
            say("Прийняв «стиль»" + (" і «картки»" if with_cards else "") + ": роблю для останньої речі.")
        elif rest:
            say("Спершу надішліть фото. /help — як користуватися.")


def main():
    if not TOKEN:
        sys.exit("TG_TOKEN не задано (див. ~/.olx-env)")
    repo_init()
    tg("setMyCommands", {"commands": [
        {"command": "collect", "description": "Як запустити збір OLX"},
        {"command": "queue", "description": "Кнопка «📋 Трекер» для черги продавцям"},
        {"command": "list", "description": "Останні речі з фото"},
        {"command": "vaga", "description": "Вага речі з фото → вкладка «Гроші»"},
        {"command": "fon", "description": "Свій фон для фото речей"},
        {"command": "stil", "description": "Еталон стилю для фото на моделі"},
        {"command": "model", "description": "Фото на моделі для останньої речі (+ деталі)"},
        {"command": "help", "description": "Як користуватися"}]})
    log("бот запущено;", "тексти Gemini: " + ", ".join(GEM_MODELS) if GEMINI_KEY else "без ключа Gemini — лише фото")
    n = WORK.resume()
    if n:
        say(f"Бот перезапустився посеред роботи — доробляю незавершене ({n}).")
    threading.Thread(target=worker, daemon=True).start()
    threading.Thread(target=publisher, daemon=True).start()
    if unpublished():
        publish()
    sys.path.insert(0, str(ROOT / "collector"))
    import olx_queue
    try:
        olx_queue.serve(lambda r: flush_sent(r), on_drafted)
        log("черга: розширення може брати її з http://127.0.0.1:%d" % olx_queue.PORT)
    except OSError as e:
        log("черга: порт зайнятий —", e)
    olx_queue.ON_COLLECT = collect_in_chrome
    if not KB_FLAG.exists():
        send_keyboard()
    # Альбоми, що ще збираються: ключ — media_group_id альбому Telegram (кожен альбом — окрема річ).
    # Фото без альбому, надіслані підряд з паузою < GROUP_SEC, — одна річ.
    groups, order = groups_load()
    st = {"groups": groups, "order": order, "weight": 0}  # weight: після /vaga без фото наступне фото — для ваги
    offset, last_expire, down = None, 0, 0
    while True:
        if time.time() - last_expire > 6 * 3600:
            try:
                expire()
            except Exception as e:
                log("expire:", e)
            last_expire = time.time()
        wait = 25 if not groups else max(1, int(min(group_sec(k) - (time.time() - g["ts"]) for k, g in groups.items())) + 1)
        q = {"timeout": wait, "allowed_updates": ["message", "callback_query"]}
        if offset:
            q["offset"] = offset
        ups = tg("getUpdates", q, timeout=wait + 15)
        online = ups is not None
        if not online:
            down = down or time.time()
            time.sleep(5)
        elif down:
            log(f"telegram: зв'язок відновився, не було {int(time.time() - down)} с")
            down = 0
        for u in ups or []:
            offset = u["update_id"] + 1
            before = [(k, len(groups[k]["photos"]), len(groups[k]["captions"])) for k in order]
            try:
                handle_update(u, st)
            except Exception as e:  # збій на одному повідомленні не має зупиняти бота
                log("оновлення:", e, traceback.format_exc(limit=-3).replace("\n", " | "))
                say(f"Не вдалося обробити повідомлення: {e}\nСпробуйте надіслати його ще раз."[:4000])
            if before != [(k, len(groups[k]["photos"]), len(groups[k]["captions"])) for k in order]:
                groups_save(groups, order)
        if online and outbox_waiting():
            threading.Thread(target=outbox_flush, daemon=True).start()
        try:
            check_downloads()
        except Exception as e:
            log("збір:", e)
        try:  # вкладку OLX закрили посеред черги: надіслане записуємо через 10 хв тиші
            age = olx_queue.pending_age()
            if age is not None and age > 600 and not COLLECT_LOCK.locked():
                threading.Thread(target=flush_sent, daemon=True).start()
        except Exception as e:
            log("черга:", e)
        # зв'язку не було — решта фото альбому могла ще не дійти, тож річ поки не закриваємо
        for key in list(order) if online else []:
            if time.time() - groups[key]["ts"] >= group_sec(key):
                WORK.put(groups.pop(key))
                order.remove(key)
                groups_save(groups, order)
                n = WORK.qsize()
                if n > 1:
                    say_now(f"Прийняв річ, у черзі {n}. Результати надсилатиму по одній.")


def test(src, dst):
    im = load(pathlib.Path(src).read_bytes())
    out, engine = process(im)
    out.save(dst, "JPEG", quality=90)
    print(engine)


if __name__ == "__main__":
    if sys.argv[1:] == ["--init"]:  # перевірка доступу до GitHub під час установки
        repo_init()
        publish_now()
        print("OK: гілку photo-drafts збережено на GitHub")
    elif len(sys.argv) == 4 and sys.argv[1] == "--test":
        PHOTO_DIR.mkdir(parents=True, exist_ok=True)
        test(sys.argv[2], sys.argv[3])
    else:
        main()
