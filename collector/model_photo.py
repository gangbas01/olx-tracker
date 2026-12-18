"""Фото речі «на моделі» через Gemini (генеративна модель картинок, «Nano Banana»).

Що робить: бере ваші еталони стилю (до 3 фото, команда /stil у боті) і фото речі,
і просить Gemini зробити ОДНЕ нове фото: людина в цій самій речі, у тому ж стилі
(світло, фон, ракурс, поза), що й еталон. Якщо на еталоні людина вже в схожій речі
(наприклад, у термобіллі), її річ замінюється на вашу.

Важливо: це ШІ-фото. Vinted вимагає реальні фото саме цієї речі, тож у боті
воно додається ПЕРШИМ (обкладинка), а ваші реальні фото лишаються далі.
На всіх згенерованих фото Google ставить невидимий водяний знак SynthID.

Змінні (у ~/.olx-env):
  GEMINI_API_KEY        той самий ключ, що й для текстів
  GEMINI_IMAGE_MODELS   моделі картинок через кому, пробуються по черзі
                        (за замовчуванням gemini-3.1-flash-image,gemini-2.5-flash-image)
  MODEL_ASPECT          пропорції кадру, за замовчуванням 3:4 (вертикальне, як на Vinted)
  STYLE_DIR             де лежать еталони стилю, за замовчуванням ~/olx-style
"""
import base64, io, json, os, pathlib, time, urllib.error, urllib.request

from PIL import Image

DEFAULT_STYLE = pathlib.Path(__file__).resolve().parent.parent / "backgrounds" / "style_default.jpg"  # Mammut на бетоні
STYLE_DIR = pathlib.Path(os.path.expanduser(os.environ.get("STYLE_DIR", "~/olx-style")))
MAX_STYLE = 3
MAX_ITEM = 4  # скільки фото речі бачить модель
ASPECT = os.environ.get("MODEL_ASPECT", "3:4")
IMAGE_MODELS = [m.strip() for m in os.environ.get(
    "GEMINI_IMAGE_MODELS", "gemini-3.1-flash-image,gemini-2.5-flash-image").split(",") if m.strip()]

PROMPT = """You are a professional fashion e-commerce photographer and retoucher.

The images labelled STYLE show the target look: lighting, background, camera angle, framing,
pose, kind of model and colour grading. The images labelled GARMENT show the exact second-hand
clothing item that is for sale (it may be a flat lay, on a hanger or a seller's phone photo
with clutter around it).

Create ONE new photorealistic photo of a person wearing exactly this GARMENT, made in the style
of the STYLE images. If a person in a STYLE image already wears a similar item, replace that
item with the GARMENT and keep everything else (pose, light, background) as close as possible.

The GARMENT must stay exactly the same:
- same colour and shade, same fabric and texture, same fit and length;
- same seams, cuffs, collar, hood, zips, buttons, pockets;
- same logos, prints and labels, same size and same position. Do not invent, add, remove,
  translate or move any logo or text. If a logo is unreadable, keep it small and blurred, never invent letters.
If the GARMENT is a set (for example thermal top and leggings), dress the person in the whole set.
Everything else the person wears must be plain, neutral and not distracting, unless the STYLE shows otherwise.
{person}
The whole garment must be visible and in focus. No text, captions, watermarks, frames or collages.
Output a single image, aspect ratio {aspect}.

Details about the GARMENT from the seller (trust these over your guesses):
{details}"""

# product (за замовчуванням) — річ БЕЗ людини, точно як на еталоні (фон, світло, ракурс, розкладка);
# model — людина в речі. Змінна MODEL_MODE у ~/.olx-env.
MODE = os.environ.get("MODEL_MODE", "product").strip().lower()

PROMPT_PRODUCT = """You are a professional product photographer and retoucher for a clothing shop.

The images labelled STYLE are the reference product photo. The images labelled GARMENT show the exact
second-hand item for sale (often a seller's phone photo with clutter around it).

Create ONE new photorealistic product photo of the GARMENT that looks like it was shot in the same
photo session as the STYLE image: think of it as taking the STYLE photo and swapping the item in it
for the GARMENT. Copy from STYLE exactly: background and surface, lighting and shadows, camera angle and
distance, how the item is laid out / folded / hung, position and size of the item in the frame,
empty space around it, colour grading and overall mood.
No person, no hands, no mannequin and no other objects unless the STYLE image has them.
Take ONLY the photographic style from STYLE: never copy its item, brand, logo, colour or details.

The target look (follow it even if a STYLE image differs slightly):
- flat lay shot straight from above, camera exactly perpendicular, no perspective distortion;
- the garment is neatly laid out and symmetrical: zipped/buttoned up, collar or hood arranged at the top,
  sleeves laid straight down along the sides with a small gap from the body, no wrinkles from handling;
- centred, filling about 80-85% of the frame height, even empty margins on all sides;
- background: smooth light grey concrete floor with a subtle natural texture, no seams, no other objects;
- soft diffused daylight from above, very soft natural shadow around the edges, true neutral colours,
  slightly matte editorial look, sharp fabric detail.

The GARMENT must stay exactly the same:
- same colour and shade, same fabric and texture, same cut and length;
- same seams, cuffs, collar, hood, zips, buttons, pockets;
- same logos, prints and labels, same size and same position. Do not invent, add, remove,
  translate or move any logo or text. If a logo is unreadable, keep it small and blurred, never invent letters.
If the GARMENT is a set (for example thermal top and leggings), show the whole set the way STYLE would.
No text, captions, watermarks, frames or collages. Output a single image, aspect ratio {aspect}.

Details about the GARMENT from the seller (trust these over your guesses):
{details}"""

# Додаткові картки («картки»): ракурси, яких може не бути на фото продавця. Приклад композиції — STYLE.
SHOTS = {
    "back": ("style_back.jpg", """EXTRA CARD - BACK VIEW. Show the BACK of the GARMENT, laid flat exactly like the STYLE image
(the STYLE image here shows the wanted composition of a back view). Same background, light and framing as the
front photo. If the back is not visible in the GARMENT photos, reconstruct it plausibly from the front:
same colour, fabric, quilting/seam pattern, collar, cuffs and hem; keep the back plain and do NOT invent logos,
prints or labels that are not visible in the GARMENT photos (a sleeve patch seen on the front may show on the
sleeve)."""),
    "detail": ("style_detail.jpg", """EXTRA CARD - DETAIL CLOSE-UP of: {focus}.
Shot from above at a slight angle, cropped close like the STYLE image (here the STYLE image shows the wanted
composition and closeness), the detail big and sharp, with part of the garment around it for context, fabric
texture clearly visible. Same concrete background and light. The detail must look exactly as on the GARMENT
photos: same shape, colour, material and position; logos, patches and text never invented or changed."""),
}
SHOT_DIR = pathlib.Path(__file__).resolve().parent.parent / "backgrounds"


def shot_base(shot):
    """detail2 → detail."""
    return "detail" if str(shot).startswith("detail") else shot


def shot_refs(shot):
    """Еталон композиції для додаткової картки (вбудований приклад), або [] для головного фото."""
    b = shot_base(shot)
    if b in SHOTS and (SHOT_DIR / SHOTS[b][0]).exists():
        return [SHOT_DIR / SHOTS[b][0]]
    return []


PERSON = {"m": "The model is a man.", "w": "The model is a woman.", "u": ""}


def style_paths():
    """Ваші еталони (/stil), а якщо їх немає — вбудований еталон (Mammut на сірому бетоні)."""
    own = sorted(STYLE_DIR.glob("*.jpg"))[:MAX_STYLE] if STYLE_DIR.exists() else []
    return own or ([DEFAULT_STYLE] if DEFAULT_STYLE.exists() else [])


def add_style(im):
    """Додати еталон стилю. Якщо їх уже MAX_STYLE — найстаріший видаляється. Повертає, скільки їх тепер."""
    STYLE_DIR.mkdir(parents=True, exist_ok=True)
    old = sorted(STYLE_DIR.glob("*.jpg"))
    for p in old[:max(0, len(old) - MAX_STYLE + 1)]:
        p.unlink(missing_ok=True)
    im = im.convert("RGB")
    im.thumbnail((2000, 2000))
    im.save(STYLE_DIR / f"{int(time.time() * 1000)}.jpg", "JPEG", quality=92)
    return len(style_paths())


def clear_style():
    for p in STYLE_DIR.glob("*.jpg") if STYLE_DIR.exists() else []:
        p.unlink(missing_ok=True)


def _part(im, side=1536):
    small = im.convert("RGB").copy()
    small.thumbnail((side, side))
    b = io.BytesIO()
    small.save(b, "JPEG", quality=88)
    return {"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(b.getvalue()).decode()}}


# Документація Gemini показує пропорції кадру двома способами; беремо перший, що прийме API,
# і якщо жоден — просимо пропорції лише в тексті.
_CONFIGS = [
    lambda a: {"responseModalities": ["IMAGE"], "imageConfig": {"aspectRatio": a}},
    lambda a: {"responseModalities": ["IMAGE"], "responseFormat": {"image": {"aspectRatio": a}}},
    lambda a: {"responseModalities": ["TEXT", "IMAGE"]},
]


def _post(model, key, body):
    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        json.dumps(body).encode(), {"Content-Type": "application/json", "x-goog-api-key": key})
    with urllib.request.urlopen(req, timeout=180) as r:
        return json.loads(r.read())


def build_prompt(details, gender=None, styles=True, web_styles=None, web_items=None, shot="front", focus=""):
    """Текст запиту. Його ж бот надсилає вам для ручного запуску в додатку Gemini.
    web_styles/web_items — для браузера: усі фото прикріплюються разом, тож порядок пояснюємо словами."""
    det = (details or "—").strip()[:1500]
    t = (PROMPT_PRODUCT.format(aspect=ASPECT, details=det) if MODE == "product"
         else PROMPT.format(person=PERSON.get(gender or "u", ""), aspect=ASPECT, details=det))
    if shot_base(shot) in SHOTS:
        t = SHOTS[shot_base(shot)][1].replace("{focus}", focus or "collar, zip puller, chest logo and sleeve patch") + "\nThe first GARMENT image may be an already made styled front photo of this exact item: " \
            "keep colours and details consistent with it.\n\n" + t
    if web_items:
        order = (f"The first {web_styles} attached image(s) are STYLE, the next {web_items} are GARMENT."
                 if web_styles else f"All {web_items} attached image(s) are GARMENT.")
        t = "Generate an image (do not just describe it). " + order + "\n\n" + t
    if not styles:
        t += ("\nNo STYLE images: make a clean studio photo, soft daylight, light grey seamless background"
              + (", full body." if MODE != "product" else ", item laid flat and centred."))
    return t


def generate(key, item_images, details, gender=None, log=print, shot="front", focus=""):
    """item_images — PIL-фото речі (перше — річ цілком). Повертає (PIL, назва моделі).
    Без еталонів стилю — студійне фото на світлому фоні."""
    if not key:
        raise RuntimeError("немає GEMINI_API_KEY у ~/.olx-env")
    styles = [Image.open(p) for p in (shot_refs(shot) or style_paths())]
    parts = [{"text": build_prompt(details, gender, bool(styles), shot=shot, focus=focus)}]
    for k, im in enumerate(styles, 1):
        parts += [{"text": f"STYLE {k}:"}, _part(im)]
    for k, im in enumerate(item_images[:MAX_ITEM], 1):
        parts += [{"text": f"GARMENT {k}:"}, _part(im)]
    last = "немає моделей"
    for m in IMAGE_MODELS:
        for cfg in _CONFIGS:
            body = {"contents": [{"parts": parts}], "generationConfig": cfg(ASPECT)}
            d = None
            for attempt in range(3):
                try:
                    d = _post(m, key, body)
                    break
                except urllib.error.HTTPError as e:
                    last = f"{m}: HTTP {e.code} {e.read()[:300].decode('utf-8', 'replace')}"
                    if e.code in (500, 503) and attempt < 2:
                        time.sleep(6)
                        continue
                    break
                except Exception as e:
                    last = f"{m}: {e}"
                    break
            if d is None:
                if last.startswith(f"{m}: HTTP 400"):
                    continue  # не той формат налаштувань — пробуємо наступний
                break  # 404/429/403 тощо — наступна модель
            for c in d.get("candidates") or []:
                for p in (c.get("content") or {}).get("parts") or []:
                    blob = p.get("inline_data") or p.get("inlineData")
                    if blob and blob.get("data") and not p.get("thought"):
                        return Image.open(io.BytesIO(base64.b64decode(blob["data"]))).convert("RGB"), m
            fb = (d.get("promptFeedback") or {}).get("blockReason") or \
                 ",".join(str(c.get("finishReason")) for c in d.get("candidates") or [])
            last = f"{m}: картинки немає у відповіді ({fb or 'без пояснення'})"
            log("model_photo:", last)
            break
    raise RuntimeError("Gemini: " + last[:400])


def details_of(item):
    """Опис речі для запиту: ваш підпис/текст після /model + те, що Gemini вже написав для Vinted."""
    t = item.get("text") or {}
    olx = item.get("olx") or {}
    bits = [item.get("model_note") or "",
            "Seller caption: " + item["caption"] if item.get("caption") else "",
            "Listing title: " + str(olx["title"]) if olx.get("title") else "",
            ", ".join(f"{k}: {t[k]}" for k in ("brand", "category", "color", "size") if t.get(k)),
            "Description: " + t["description"] if t.get("description") else ""]
    return "\n".join(b for b in bits if b)


if __name__ == "__main__":  # перевірка без бота: python collector/model_photo.py річ.jpg вихід.jpg "опис"
    import sys
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
    from photobot import GEMINI_KEY  # noqa: читає ~/.olx-env
    out, used = generate(GEMINI_KEY, [Image.open(sys.argv[1])], sys.argv[3] if len(sys.argv) > 3 else "")
    out.save(sys.argv[2], "JPEG", quality=92)
    print("OK:", used)
