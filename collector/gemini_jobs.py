"""Фото «на моделі» через ВАШУ підписку Gemini Pro у браузері (основний шлях), API — запасний.

1. Бот кладе задачу сюди (фото-еталони, фото речі, текст запиту) і відкриває https://gemini.google.com/app.
2. Розширення Chrome (vinted-ext/gemini.js) на сторінці Gemini бере задачу з http://127.0.0.1:8737/gemini/next,
   саме прикріплює фото, вставляє запит, надсилає і чекає на картинку.
3. Картинку воно віддає на /gemini/result — бот ставить її першим фото речі. Помилка (/gemini/fail) або
   тиша довше за BROWSER_WAIT — бот пробує Gemini API, а якщо і там ні — надсилає пакет для ручного запуску.

Задачі живуть у пам'яті бота: після перезапуску бота незроблені задачі зникають (натисніть «👗 На моделі» ще раз).
"""
import base64, io, os, pathlib, shutil, subprocess, threading, time, uuid, webbrowser

BROWSER_WAIT = int(os.environ.get("MODEL_BROWSER_WAIT", "420"))  # с: скільки чекати на браузер
GEMINI_URL = "https://gemini.google.com/app"
LOCK = threading.RLock()
LAST_POLL = {"ts": 0}  # коли вкладка Gemini востаннє озивалась (задача або «я тут»): жива — нову не відкриваємо
LAST_OPEN = {"ts": 0}  # коли бот востаннє відкривав Gemini: кілька задач підряд (картки) — одна вкладка


def ping():
    LAST_POLL["ts"] = time.time()
JOBS = {}  # job_id -> {"did", "prompt", "images": [b64], "ts", "taken", "on_ok", "on_fail"}


def _b64(im, side=1536):
    small = im.convert("RGB").copy()
    small.thumbnail((side, side))
    b = io.BytesIO()
    small.save(b, "JPEG", quality=88)
    return base64.b64encode(b.getvalue()).decode()


def chrome_path():
    """Chrome, а не браузер за замовчуванням: розширення «OLX трекер» стоїть лише в Chrome.
    CHROME_PATH у ~/.olx-env — якщо Chrome стоїть деінде."""
    cands = [os.environ.get("CHROME_PATH", "")]
    for base in (os.environ.get("PROGRAMFILES"), os.environ.get("PROGRAMFILES(X86)"), os.environ.get("LOCALAPPDATA")):
        if base:
            cands.append(str(pathlib.Path(base) / "Google" / "Chrome" / "Application" / "chrome.exe"))
    cands += [shutil.which("chrome") or "", shutil.which("google-chrome") or ""]
    return next((c for c in cands if c and pathlib.Path(c).exists()), None)


def open_gemini():
    url = GEMINI_URL + "#olx-model"
    exe = chrome_path()
    try:
        if exe:
            subprocess.Popen([exe, url])
            return True
    except Exception:
        pass
    try:
        return webbrowser.open(url)
    except Exception:
        return False


def submit(did, prompt, style_images, item_images, on_ok, on_fail, open_browser=True):
    """Нова задача для браузера. on_ok(PIL) / on_fail(причина) викликаються з окремого потоку."""
    jid = uuid.uuid4().hex[:10]
    with LOCK:
        JOBS[jid] = {"did": did, "prompt": prompt, "n_style": len(style_images),
                     "images": [_b64(i) for i in style_images] + [_b64(i) for i in item_images],
                     "ts": time.time(), "taken": 0, "on_ok": on_ok, "on_fail": on_fail}
    now = time.time()
    if open_browser and now - LAST_POLL["ts"] > 45 and now - LAST_OPEN["ts"] > 180:
        LAST_OPEN["ts"] = now
        open_gemini()
    return jid


def next_job():
    """Для розширення: найстаріша незайнята задача (або зайнята, але покинута >3 хв тому)."""
    with LOCK:
        now = time.time()
        LAST_POLL["ts"] = now
        for jid, j in sorted(JOBS.items(), key=lambda x: x[1]["ts"]):
            if not j["taken"] or now - j["taken"] > 180:
                j["taken"] = now
                return {"id": jid, "prompt": j["prompt"], "images": j["images"], "n_style": j["n_style"]}
    return None


def _pop(jid):
    with LOCK:
        return JOBS.pop(jid, None)


def result(jid, data_b64):
    from PIL import Image
    j = _pop(jid)
    if not j:
        return False
    try:
        im = Image.open(io.BytesIO(base64.b64decode(data_b64.split(",")[-1]))).convert("RGB")
    except Exception as e:
        threading.Thread(target=j["on_fail"], args=(f"картинка з Gemini не відкривається ({e})",), daemon=True).start()
        return True
    threading.Thread(target=j["on_ok"], args=(im,), daemon=True).start()
    return True


def fail(jid, why):
    j = _pop(jid)
    if j:
        threading.Thread(target=j["on_fail"], args=(str(why)[:300] or "помилка в браузері",), daemon=True).start()
    return bool(j)


def watchdog():
    """Задачі, які браузер не зробив за BROWSER_WAIT секунд, — у запасний шлях."""
    while True:
        time.sleep(15)
        now = time.time()
        with LOCK:
            late = [jid for jid, j in JOBS.items() if now - j["ts"] > BROWSER_WAIT]
        for jid in late:
            fail(jid, f"браузер не зробив фото за {BROWSER_WAIT // 60} хв (Chrome закритий, розширення не встановлене "
                      "або Gemini просить увійти)")


threading.Thread(target=watchdog, daemon=True).start()
