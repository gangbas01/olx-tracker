/* OLX трекер → чернетка Vinted.
   На сторінці «Продати» (…/items/new) показує панель «Із черги»: бере наступну річ зі статусом «У черзі»
   з drafts.json фото-бота (гілка photo-drafts) і підставляє фото, назву, опис з хештегами й ціну.
   Категорію, розмір, стан і колір обираєте ви (панель підказує, що обрати), потім «Save draft».
   Розширення НІЧОГО не публікує і саме не натискає «Save draft» / «Upload». */
(() => {
  const RAW = "https://raw.githubusercontent.com/gangbas01/olx-tracker/photo-drafts/";
  const API = "https://api.github.com/repos/gangbas01/olx-tracker/contents/drafts.json?ref=photo-drafts";
  const GEN = { m: "Uomo", w: "Donna", u: "Unisex" };
  let panel = null, current = null;

  const getDone = () => new Promise(r => chrome.storage.local.get({ done: [] }, v => r(new Set(v.done))));
  const addDone = id => getDone().then(s => { s.add(id); chrome.storage.local.set({ done: [...s] }); });

  async function queue() {
    let d = null;
    try { const r = await fetch(API, { headers: { Accept: "application/vnd.github.raw+json" }, cache: "no-store" }); if (r.ok) d = await r.json(); } catch (e) {}
    if (!d) d = await (await fetch(RAW + "drafts.json?t=" + Date.now(), { cache: "no-store" })).json();
    const done = await getDone();
    return (d.items || []).filter(i => i.status === "q" && !done.has(i.id));
  }

  /* Як справжнє введення з клавіатури: Vinted інакше показує значення, але не зберігає його (так було з ціною) */
  function typeVal(el, v) {
    el.focus(); el.select && el.select();
    if (!document.execCommand("insertText", false, v)) setVal(el, v);
    el.blur();
  }

  function setVal(el, v) {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  }

  async function fill(it) {
    const t = it.text || {};
    const inp = document.querySelector('input[type=file][name=photos]') || document.querySelector('input[type=file][multiple]');
    if (!inp) throw new Error("не знайшов поле фото — відкрийте сторінку «Продати»");
    const dt = new DataTransfer();
    for (const [k, p] of it.photos.entries()) {
      const path = p.proc && !p.keep ? p.proc : p.orig;
      const r = await fetch(RAW + path, { cache: "no-store" });
      const b = r.ok ? await r.blob() : null; /* інакше в чернетку пішов би текст «404» замість фото */
      if (!b || !b.size) throw new Error(`фото ${k + 1} ще немає на GitHub — спробуйте за хвилину`);
      dt.items.add(new File([b], `${it.id}_${k + 1}.jpg`, { type: "image/jpeg" }));
    }
    inp.files = dt.files;
    inp.dispatchEvent(new Event("change", { bubbles: true }));
    const title = document.querySelector('input[name=title]'), desc = document.querySelector('textarea[name=description]');
    if (title && t.title) setVal(title, t.title);
    if (desc && t.description) setVal(desc, (t.description + "\n\n" + (t.hashtags || "")).trim());
    const price = document.querySelector('input[name=price]');
    if (price && it.price) typeVal(price, String(it.price));
  }

  function hints(it) {
    const t = it.text || {};
    return [
      ["Категорія", [GEN[it.gender], t.category].filter(Boolean).join(" → ") || "—"],
      ["Бренд", t.brand || "—"], ["Розмір", it.size || "—"], ["Стан", t.condition || "—"],
      ["Колір", t.color || "—"], ["Ціна", it.price ? "€" + it.price : "—"]];
  }

  function el(tag, css, text) { const e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; return e; }
  const BTN = "border:0;border-radius:8px;padding:8px 10px;font:600 13px system-ui;cursor:pointer;";

  async function render(msg) {
    if (!panel) {
      panel = el("div", "position:fixed;right:16px;bottom:16px;z-index:2147483647;width:280px;background:#1a1a23;color:#ececf3;border-radius:14px;padding:12px;box-shadow:0 6px 24px rgba(0,0,0,.35);font:13px/1.4 system-ui;display:grid;gap:8px");
      document.body.append(panel);
    }
    panel.replaceChildren(el("b", "font-size:14px", "OLX трекер → чернетка"));
    if (msg) panel.append(el("div", "color:#e0a526", msg));
    if (current) {
      const t = current.text || {};
      panel.append(el("div", "font-weight:700", t.title || current.caption || current.id));
      const tb = el("div", "display:grid;grid-template-columns:auto 1fr;gap:2px 8px");
      for (const [k, v] of hints(current)) tb.append(el("span", "color:#9a98ad", k), el("span", null, v));
      panel.append(tb, el("div", "color:#9a98ad", "Оберіть категорію, розмір, стан і колір у формі, перевірте все й натисніть «Save draft» на сторінці."));
      const ok = el("button", BTN + "background:#22b07d;color:#fff", "✓ Чернетку збережено");
      ok.onclick = async () => { await addDone(current.id); current = null; render("Готово. Відкрийте «Продати» ще раз для наступної речі."); };
      const skip = el("button", BTN + "background:#23232f;color:#ececf3", "Пропустити цю річ");
      skip.onclick = async () => { await addDone(current.id); current = null; render(); };
      panel.append(ok, skip);
      return;
    }
    let q = [];
    try { q = await queue(); } catch (e) { panel.append(el("div", "color:#ef5b5b", "Не вдалося завантажити чергу")); return; }
    panel.append(el("div", null, "У черзі: " + q.length));
    if (!q.length) { panel.append(el("div", "color:#9a98ad", "Натисніть «В чернетку» під річчю в чаті бота.")); return; }
    const go = el("button", BTN + "background:#8b5cf6;color:#fff", "Із черги: заповнити");
    go.onclick = async () => {
      go.disabled = true; go.textContent = "Заповнюю…";
      try { current = q[0]; await fill(current); render(); }
      catch (e) { current = null; render("Помилка: " + e.message); }
    };
    panel.append(go);
  }

  /* Повідомити бота (через bg.js), що ці речі вже на Vinted — він прибере їх із черги «В чернетку». */
  const tellBot = ids => { if (ids.length) try { chrome.runtime.sendMessage({ drafted: ids }, () => void chrome.runtime.lastError); } catch (e) {} };

  /* Натиснули на сторінці «Save draft» (будь-якою мовою) — річ із черги вважаємо зробленою */
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("button");
    if (current && b && !panel.contains(b) && /save draft|salva.*bozza|bozza|brouillon|entwurf|borrador|szkic/i.test(b.textContent || "")) {
      addDone(current.id);
      tellBot([current.id]);
    }
  }, true);

  /* Звірка: речі з черги, чия назва вже є серед ваших речей на Vinted (чернетки й оголошення),
     прибираються з черги. Так черга чиста, навіть якщо чернетку зберегли без панелі. Раз на 10 хв. */
  async function sync() {
    const KEY = "lastSync", now = Date.now();
    const last = await new Promise(r => chrome.storage.local.get({ [KEY]: 0 }, v => r(v[KEY])));
    if (now - last < 10 * 60 * 1000) return;
    chrome.storage.local.set({ [KEY]: now });
    try {
      const me = ((await (await fetch("/api/v2/users/current", { headers: { accept: "application/json" } })).json()) || {}).user;
      if (!me || !me.id) return;
      const norm = t => (t || "").toLowerCase().replace(/\s+/g, " ").trim();
      const mine = new Set();
      for (let p = 1; p <= 5; p++) {
        const r = await fetch(`/api/v2/wardrobe/${me.id}/items?page=${p}&per_page=96&order=newest_first`, { headers: { accept: "application/json" } });
        if (!r.ok) break;
        const items = (await r.json()).items || [];
        items.forEach(i => mine.add(norm(i.title)));
        if (items.length < 96) break;
      }
      let d = null;
      try { const r = await fetch(API, { headers: { Accept: "application/vnd.github.raw+json" }, cache: "no-store" }); if (r.ok) d = await r.json(); } catch (e) {}
      if (!d) d = await (await fetch(RAW + "drafts.json?t=" + now, { cache: "no-store" })).json();
      const ids = (d.items || []).filter(i => ["q", "new"].includes(i.status || "new") && i.text && mine.has(norm(i.text.title))).map(i => i.id);
      tellBot(ids);
    } catch (e) {}
  }
  setTimeout(sync, 3000);

  /* Vinted скидає ціну, коли обирають категорію (поле показує €, а в чернетку йде 0).
     Тому після кожної зміни категорії вводимо ціну ще раз. */
  let lastCat = null;
  setInterval(() => {
    if (!current || !current.price) { lastCat = null; return; }
    const cat = document.querySelector('#category, input[name=category]');
    const v = cat ? cat.value : "";
    if (lastCat === null) { lastCat = v; return; }
    if (v !== lastCat) {
      lastCat = v;
      setTimeout(() => {
        const price = document.querySelector('input[name=price]');
        if (price && document.activeElement !== price) typeVal(price, String(current.price));
      }, 800);
    }
  }, 500);

  /* Vinted — односторінковий застосунок: стежимо за адресою */
  let last = "";
  setInterval(() => {
    const on = /\/items\/new/.test(location.pathname);
    if (location.pathname !== last) {
      last = location.pathname;
      if (on) { current = null; setTimeout(() => render(), 1500); }
      else if (panel) { panel.remove(); panel = null; }
    }
  }, 700);
})();
