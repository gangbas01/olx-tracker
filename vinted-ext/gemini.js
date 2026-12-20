/* Фото «на моделі» через ВАШУ підписку Gemini (gemini.google.com) — без ключа API.
   Фото-бот на цьому комп'ютері (collector/gemini_jobs.py) кладе задачу: фото-еталони стилю, фото речі, текст запиту,
   і сам відкриває https://gemini.google.com/app#olx-model. Ця вкладка:
     1) бере задачу через bg.js (http://127.0.0.1:8737/gemini/next);
     2) прикріплює фото, вставляє запит, натискає «Надіслати»;
     3) чекає на згенеровану картинку і віддає її боту — він ставить її першим фото речі.
   Працює ЛИШЕ у вкладці, відкритій ботом (#olx-model) або після кнопки «Увімкнути» на панелі, тож ваші звичайні
   чати з Gemini не чіпає. Між задачами — пауза. Якщо щось пішло не так, бот за кілька хвилин сам робить фото через API. */
(() => {
  const ON_KEY = "olxModelOn";
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const ask = (gem, body, extra) => new Promise(r => {
    try { chrome.runtime.sendMessage({ gem, body, ...(extra || {}) }, res => r(res || { ok: false })) } catch (e) { r({ ok: false, e: String(e) }) }
  });
  if (location.hash.includes("olx-model")) sessionStorage.setItem(ON_KEY, "1");
  let on = sessionStorage.getItem(ON_KEY) === "1", busy = false;

  /* панель стану */
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;right:12px;bottom:12px;z-index:2147483647;background:#111;color:#fff;font:13px/1.35 system-ui,sans-serif;padding:10px 12px;border-radius:10px;max-width:300px;box-shadow:0 4px 18px rgba(0,0,0,.35)";
  const msg = document.createElement("div"), btn = document.createElement("button");
  btn.style.cssText = "margin-top:6px;padding:4px 10px;border-radius:8px;border:0;cursor:pointer";
  box.append(msg, btn);
  const show = t => { msg.textContent = "OLX v" + chrome.runtime.getManifest().version + " · фото на моделі: " + t; btn.textContent = on ? "Вимкнути" : "Увімкнути" };
  btn.onclick = () => { on = !on; sessionStorage.setItem(ON_KEY, on ? "1" : ""); show(on ? "чекаю задачу від бота" : "вимкнено"); };
  const mount = () => document.body && !box.isConnected && document.body.append(box);
  mount(); setInterval(mount, 3000);
  show(on ? "чекаю задачу від бота" : "вимкнено (ця вкладка не відкрита ботом)");

  const q = (sels, root = document) => { for (const s of sels) { const e = root.querySelector(s); if (e) return e } return null };
  const qa = (sels, root = document) => sels.flatMap(s => [...root.querySelectorAll(s)]);
  const EDITOR = ['rich-textarea .ql-editor[contenteditable="true"]', 'div.ql-editor[contenteditable="true"]',
    '[contenteditable="true"][role="textbox"]', 'div[contenteditable="true"]'];
  const SEND = ['button.send-button', 'button[aria-label*="Send" i]', 'button[aria-label*="Надіслати" i]',
    'button[aria-label*="Отправить" i]', 'button[data-test-id="send-button"]'];
  const PREVIEW = ['uploader-file-preview', '[data-test-id*="file-preview" i]', '.file-preview-container img',
    'input-area-v2 img', '.attachment-preview img', '.uploader-file-preview'];
  const RESP = ['model-response', 'message-content.model-response-text', '[data-test-id="model-response"]'];

  async function waitFor(fn, ms, step = 500) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await sleep(step) }
    return null;
  }
  const b64File = (b64, i) => {
    const bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
    return new File([u8], `olx_${i + 1}.jpg`, { type: "image/jpeg" });
  };

  /* Скільки фото вже прикріплено: будь-які прев'ю (blob:/data: картинки поза відповідями) або назви наших файлів */
  const attached = () => {
    const imgs = [...document.querySelectorAll("img")].filter(i => /^(blob|data):/.test(i.src) &&
      !i.closest("model-response, user-query, message-content") && i.offsetParent !== null);
    const names = (document.body.innerText.match(/olx_\d+\.jpg/g) || []).length;
    return Math.max(imgs.length, qa(PREVIEW).length, names);
  };
  const UPLOAD_BTN = ['button[aria-label*="Загрузка и инструменты" i]', 'button[aria-label*="upload" i]', 'button[aria-label*="завантаж" i]', 'button[aria-label*="загруз" i]',
    'button[aria-label*="add files" i]', 'button[aria-label*="додати" i]', 'button[aria-label*="добав" i]',
    'button[aria-label*="прикріп" i]', 'button[aria-label*="прикреп" i]', 'button[aria-label*="attach" i]',
    'uploader button', '.upload-card-button'];
  const ITEM_RE = /upload files|завантажити файли|загрузить файлы|файли|файлы|files|фото|photos/i;
  const diag = () => {
    const ins = [...document.querySelectorAll('input[type="file"]')];
    const labels = [...document.querySelectorAll("button[aria-label]")].filter(b => b.closest("input-area-v2, input-container, rich-textarea, .input-area, footer, form"))
      .map(b => b.getAttribute("aria-label")).filter(Boolean);
    return "v" + chrome.runtime.getManifest().version + "; input[file]: " + ins.length + " (image: " + ins.filter(i => /image/.test(i.accept || "")).length +
      "); прев'ю: " + qa(PREVIEW).length + "; кнопки біля поля: " + [...new Set(labels)].slice(0, 12).join(" | ");
  };

  async function attach(editor, files, b64s) {
    const before = attached(), need = before + 1;
    const viaInput = inp => { const dt = new DataTransfer(); files.forEach(f => dt.items.add(f)); inp.files = dt.files;
      inp.dispatchEvent(new Event("input", { bubbles: true })); inp.dispatchEvent(new Event("change", { bubbles: true })) };
    /* 1) приховане поле вибору ФОТО (accept="image/*"): так працює «+» → «Завантажити файли» (перевірено на сторінці).
       Перше поле на сторінці — для документів, фото воно не приймає, тому шукаємо саме image/* */
    const imgInput = () => [...document.querySelectorAll('input[type="file"]')].find(i => /image/.test(i.accept || ""));
    let inp = imgInput();
    if (inp) { viaInput(inp); if (await waitFor(() => attached() >= need, 15000)) return true }
    /* 2) вставка, як Ctrl+V */
    const dt = new DataTransfer(); files.forEach(f => dt.items.add(f));
    editor.focus();
    editor.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    if (await waitFor(() => attached() >= need, 8000)) return true;
    /* 3) «+» → «Завантажити файли»: вікно вибору не відкриється, gemini_main.js підставить наші фото */
    document.dispatchEvent(new CustomEvent("olx-arm-files", { detail: JSON.stringify(b64s) }));
    const btn = q(UPLOAD_BTN);
    if (btn) {
      btn.click();
      await sleep(1200);
      inp = imgInput();
      const item = [...document.querySelectorAll('[role="menuitem"], .mat-mdc-menu-item, button')]
        .find(b => b.offsetParent !== null && ITEM_RE.test(b.innerText || b.getAttribute("aria-label") || "") && b !== btn);
      if (item) item.click(); else if (inp) inp.click();
      if (await waitFor(() => attached() >= need, 15000)) return true;
      inp = imgInput();
      if (inp) { viaInput(inp); if (await waitFor(() => attached() >= need, 10000)) return true }
    }
    /* 4) «перетягування» у поле вводу */
    const dt2 = new DataTransfer(); files.forEach(f => dt2.items.add(f));
    for (const type of ["dragenter", "dragover", "drop"])
      editor.dispatchEvent(new DragEvent(type, { dataTransfer: dt2, bubbles: true, cancelable: true }));
    if (await waitFor(() => attached() >= need, 10000)) return true;
    throw new Error("Gemini не прийняв фото (" + diag() + ")");
  }

  function typeText(editor, text) {
    editor.focus();
    const sel = getSelection(); sel.selectAllChildren(editor); sel.collapseToEnd();
    if (!document.execCommand("insertText", false, text)) {
      editor.textContent = text; editor.dispatchEvent(new InputEvent("input", { bubbles: true }));
    }
  }

  const respImgs = () => qa(RESP).flatMap(r => [...r.querySelectorAll("img")])
    .filter(i => i.complete && i.naturalWidth >= 384 && !i.closest("user-query"));

  async function grab(img) {
    const src = img.currentSrc || img.src;
    if (/^(blob|data):/.test(src)) {
      const b = await (await fetch(src)).blob();
      return await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result)); fr.readAsDataURL(b) });
    }
    /* повнорозмірна версія googleusercontent: суфікс =s0 */
    for (const u of [src.replace(/=[swh]\d+[^/]*$/, "=s0"), src]) {
      const r = await ask("img", null, { url: u });
      if (r.ok && r.d) return r.d;
    }
    /* останній шанс — з полотна (спрацює, якщо картинка не закрита CORS) */
    const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext("2d").drawImage(img, 0, 0);
    return c.toDataURL("image/jpeg", 0.92);
  }

  async function run(job) {
    const editor = await waitFor(() => q(EDITOR), 30000);
    if (!editor) throw new Error("не знайшов поле вводу Gemini (можливо, треба увійти в акаунт)");
    show("прикріплюю фото…");
    const files = job.images.map(b64File);
    await attach(editor, files, job.images);
    await sleep(1500);
    typeText(editor, job.prompt);
    await sleep(800);
    show("чекаю, поки фото завантажаться…");
    const send = await waitFor(() => { const b = q(SEND); return b && !b.disabled && b.getAttribute("aria-disabled") !== "true" ? b : null }, 60000);
    if (!send) throw new Error("кнопка «Надіслати» не стала активною");
    const seen = new Set(respImgs().map(i => i.currentSrc || i.src));
    send.click();
    show("Gemini малює (до 4 хв)…");
    const img = await waitFor(() => respImgs().find(i => !seen.has(i.currentSrc || i.src)), 240000, 1500);
    if (!img) {
      const last = qa(RESP).pop();
      throw new Error("Gemini не дав картинку" + (last ? ": " + last.innerText.trim().slice(0, 200) : ""));
    }
    await sleep(2500); /* дати догрузитися повній якості */
    show("забираю картинку…");
    return await grab(img);
  }

  /* «я тут» для бота кожні 10 с, навіть поки малюється картинка: тоді бот не відкриває ще одну вкладку */
  setInterval(() => { if (on) ask("ping") }, 10000);
  if (on) { ask("ping"); ask("claim") }

  async function loop() {
    while (true) {
      await sleep(5000);
      if (!on || busy) continue;
      const r = await ask("next");
      if (!r.ok) { show("бот на цьому комп'ютері не відповідає"); continue }
      const job = r.d && r.d.job;
      if (!job) { show("чекаю задачу від бота"); continue }
      busy = true;
      try {
        const data = await run(job);
        const res = await ask("result", { id: job.id, data });
        show(res.ok ? "готово ✅ фото у боті" : "не вдалося передати фото боту");
      } catch (e) {
        await ask("fail", { id: job.id, error: String(e && e.message || e) });
        show("помилка: " + (e && e.message || e) + " — бот спробує через API");
      }
      /* наступна задача — у новому чаті */
      await sleep(8000 + Math.random() * 7000);
      location.replace("https://gemini.google.com/app?olx=" + Date.now() + "#olx-model");
      return;
    }
  }
  loop();
})();
