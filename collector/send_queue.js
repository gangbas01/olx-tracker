/* «Черга OLX»: пише продавцям з черги «Запит у черзі». Виконується на www.olx.ua закладкою «Черга OLX»
   (collector/bookmarklet_send.txt), у вашому звичайному браузері під вашим входом.

   Звідки список: кнопка «📨 Надіслати чергу» у трекері показує список, після вашого «Так» відкриває
   www.olx.ua/uk/#olxq=… (список у адресі після #, на сервер не йде). Ця закладка ще раз показує список
   і починає лише після натиску «Почати».

   Як пише: кожне оголошення відкривається у віконці на цій сторінці (той самий сайт), у чаті оголошення —
   два коротких повідомлення, формулювання щоразу інше. Між повідомленнями 4–9 с, між продавцями 45–110 с.
   Якщо в чаті вже є ваше повідомлення — пропускає (повторно не пише).

   Наприкінці зберігає olx-sent.json у «Завантаження»: фото-бот на комп'ютері (collector/photobot.py)
   записує ці оголошення в replies.json як «sent», і трекер сам переводить їх у «Чекаємо» (= «Надіслано»). */
(() => {
  if (window.__olxSend && window.__olxSend.running) return;
  const KEY = "olxq_pending";
  const S = (window.__olxSend = { running: false, stop: false, sent: [], skipped: [], failed: [] });

  /* ---- список з адреси (#olxq=base64url(JSON)) або з минулого незавершеного запуску ---- */
  function decode(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    const bin = atob(s), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(u8));
  }
  /* Лише оголошення OLX з ID; адреси — тільки шляхи www.olx.ua/d/…/obyavlenie/…, нічого стороннього не відкриваємо. */
  const clean = l => (Array.isArray(l) ? l : []).filter(x => x && /^[A-Za-z0-9]{4,16}$/.test(x.id || "") &&
    /^\/d\/(uk\/)?obyavlenie\/[A-Za-z0-9\-]+\.html$/.test(x.p || ""));
  let list = [];
  const m = location.hash.match(/olxq=([A-Za-z0-9_\-]+)/);
  try {
    if (m) {
      list = clean(decode(m[1]));
      localStorage.setItem(KEY, JSON.stringify(list));
      history.replaceState(null, "", location.pathname + location.search);
    } else list = clean(JSON.parse(localStorage.getItem(KEY) || "[]"));
  } catch (e) { list = []; }

  /* ---- формулювання: привітання + питання, щоразу інша пара ---- */
  const hr = new Date().getHours();
  const HELLO = ["Добрий день!", "Вітаю", "Добрий день", "Вітаю!", "Доброго дня!", "Добрий день)"]
    .concat(hr < 11 ? ["Доброго ранку!", "Доброго ранку"] : hr >= 17 ? ["Доброго вечора", "Добрий вечір!"] : []);
  const ASK = ["Ще в наявності?", "Перепрошую, чи є ще товар в наявності?", "Підкажіть, ще актуально?",
    "Ще актуально?", "Скажіть, будь ласка, ще продаєте?", "Чи актуальне ще оголошення?",
    "Підкажіть, будь ласка, ще в наявності?", "Ще продається?"];
  let lastPair = localStorage.getItem("olxq_last") || "";
  function pair() {
    let a, b, k, n = 0;
    do { a = HELLO[Math.floor(Math.random() * HELLO.length)]; b = ASK[Math.floor(Math.random() * ASK.length)];
      k = a.replace(/[!)]/g, "") + "|" + b; n++ } while ((k === lastPair || k.split("|")[1] === lastPair.split("|")[1]) && n < 20);
    lastPair = k; localStorage.setItem("olxq_last", k);
    return [a, b];
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /* ---- панель ---- */
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;z-index:99999;right:12px;bottom:12px;width:380px;max-height:92vh;overflow:auto;padding:12px 14px;" +
    "border-radius:10px;background:#fff;color:#222;font:14px/1.4 sans-serif;box-shadow:0 4px 20px rgba(0,0,0,.35);border:2px solid #1f6f43";
  const title = document.createElement("div"); title.style.cssText = "font-weight:700;margin-bottom:6px";
  const status = document.createElement("div"); status.style.cssText = "margin:6px 0;color:#1f6f43;font-weight:600";
  const ul = document.createElement("ol"); ul.style.cssText = "margin:4px 0 8px 18px;padding:0;max-height:220px;overflow:auto";
  const btns = document.createElement("div"); btns.style.cssText = "display:flex;gap:8px";
  const mk = (t, bg) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t;
    b.style.cssText = "flex:1;padding:9px;border:0;border-radius:8px;font-weight:700;cursor:pointer;color:#fff;background:" + bg; return b };
  const go = mk("Почати", "#1f6f43"), stop = mk("Закрити", "#888");
  const frame = document.createElement("iframe");
  frame.style.cssText = "width:100%;height:380px;border:1px solid #ccc;border-radius:6px;margin-top:8px;display:none";
  btns.append(go, stop); box.append(title, ul, status, btns, frame); document.body.append(box);

  const li = {};
  list.forEach(x => { const e = document.createElement("li"); e.textContent = (x.t || x.id); li[x.id] = e; ul.append(e) });
  const mark = (id, sym, note) => { const e = li[id]; if (e) e.textContent = sym + " " + (list.find(x => x.id === id).t || id) + (note ? " — " + note : "") };

  if (!list.length) {
    title.textContent = "Черга OLX порожня";
    status.textContent = "Відкрийте трекер і натисніть «📨 Надіслати чергу» — він відкриє OLX зі списком.";
    go.remove(); stop.onclick = () => box.remove(); return;
  }
  title.textContent = "Написати продавцям: " + list.length;
  status.textContent = "Кожному — два короткі повідомлення, між продавцями пауза 1–2 хв. Не закривайте вкладку.";
  stop.onclick = () => { if (S.running) { S.stop = true; stop.textContent = "Зупиняю…" } else box.remove() };

  /* ---- один чат ---- */
  async function waitFor(fn, ms) { const t = Date.now(); while (Date.now() - t < ms) { let v; try { v = fn() } catch (e) {} if (v) return v; await sleep(400) } return null }
  function load(path) { return new Promise(r => { frame.onload = () => r(); frame.src = path + "?chat=1&isPreviewActive=0" }) }
  async function say(d, w, text) {
    const ta = d.querySelector('[data-testid="chat-form-container"] textarea');
    if (!ta) return false;
    const n0 = d.querySelectorAll('[data-testid="sent-message"]').length;
    ta.focus();
    const set = Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype, "value").set;
    let cur = ""; /* набираємо порціями, як людина */
    for (const ch of text) { cur += ch; set.call(ta, cur); ta.dispatchEvent(new w.Event("input", { bubbles: true })); await sleep(rnd(40, 140)) }
    await sleep(rnd(400, 1200));
    const b = await waitFor(() => { const x = d.querySelector('[data-testid="chat-form-container"] button[type=submit]'); return x && !x.disabled && x }, 4000);
    if (!b) return false;
    b.click();
    return !!(await waitFor(() => d.querySelectorAll('[data-testid="sent-message"]').length > n0 || ta.value === "", 12000));
  }
  async function one(x) {
    await load(x.p);
    const d = () => frame.contentDocument, w = frame.contentWindow;
    const ta = await waitFor(() => d().querySelector('[data-testid="chat-form-container"] textarea'), 20000);
    if (!ta) {
      const gone = !d().querySelector('[data-testid="ad-price-container"]');
      return gone ? ["skip", "оголошення знято або недоступне"] : ["fail", "не відкрився чат (чи ви увійшли в OLX?)"];
    }
    await sleep(rnd(2500, 5000)); /* історія чату підвантажується */
    if (d().querySelectorAll('[data-testid="sent-message"]').length) return ["already", "вже писали раніше"];
    const [a, b] = pair();
    if (!(await say(d(), w, a))) return ["fail", "не вдалося надіслати"];
    await sleep(rnd(4000, 9000));
    if (!(await say(d(), w, b))) return ["sent", "надіслано лише «" + a + "»"];
    return ["sent", a + " / " + b];
  }

  function save() {
    const f = new Blob([JSON.stringify({ at: new Date().toISOString(), sent: S.sent, skipped: S.skipped, failed: S.failed })], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = "olx-sent.json";
    document.body.appendChild(a); a.click(); a.remove();
  }

  go.onclick = async () => {
    go.remove(); S.running = true; stop.textContent = "Зупинити"; frame.style.display = "block";
    let fails = 0;
    for (let i = 0; i < list.length; i++) {
      if (S.stop) break;
      const x = list[i];
      status.textContent = `Пишу ${i + 1} з ${list.length}…`; mark(x.id, "✍");
      let r;
      try { r = await one(x) } catch (e) { r = ["fail", String(e).slice(0, 80)] }
      const [k, note] = r;
      if (k === "sent" || k === "already") { S.sent.push({ id: x.id, at: Date.now(), already: k === "already" }); mark(x.id, k === "sent" ? "✅" : "☑", note); fails = 0 }
      else if (k === "skip") { S.skipped.push({ id: x.id, why: note }); mark(x.id, "⏭", note) }
      else { S.failed.push({ id: x.id, why: note }); mark(x.id, "❌", note); fails++ }
      /* решту пам'ятаємо — якщо вкладка закриється, закладка продовжить з наступного */
      localStorage.setItem(KEY, JSON.stringify(S.failed.map(f => list.find(y => y.id === f.id)).concat(list.slice(i + 1))));
      if (fails >= 2) { status.textContent = "Двічі поспіль не вийшло — зупинився. Перевірте, що ви увійшли в OLX."; break }
      if (i < list.length - 1 && !S.stop && k !== "skip" && k !== "already") {
        const until = Date.now() + rnd(45000, 110000);
        while (Date.now() < until && !S.stop) { status.textContent = `Пауза перед наступним продавцем: ${Math.ceil((until - Date.now()) / 1000)} с`; await sleep(1000) }
      } else if (i < list.length - 1) await sleep(rnd(3000, 6000));
    }
    S.running = false; frame.src = "about:blank"; frame.style.display = "none";
    if (!S.failed.length && !S.stop) localStorage.removeItem(KEY); /* інакше наступний запуск закладки продовжить решту */
    save();
    status.textContent = `Готово: надіслано ${S.sent.length}` + (S.skipped.length ? `, пропущено ${S.skipped.length}` : "") +
      (S.failed.length ? `, не вийшло ${S.failed.length}` : "") + (S.stop ? " (зупинено)" : "") +
      ". Файл olx-sent.json збережено — бот позначить «Надіслано» в трекері.";
    stop.textContent = "Закрити"; stop.onclick = () => box.remove();
  };
})();
