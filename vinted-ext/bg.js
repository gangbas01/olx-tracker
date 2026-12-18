/* Запити до фото-бота на цьому комп'ютері (collector/olx_queue.py, лише 127.0.0.1). Із вкладки OLX напряму
   не можна (браузер блокує локальні адреси для сайтів), тому через фон розширення. */
const BOT = "http://127.0.0.1:8737/";
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m || !["queue", "progress", "done"].includes(m.olxq)) return;
  if (!sender.url || !sender.url.startsWith("https://www.olx.ua/")) return;
  const post = m.olxq !== "queue";
  fetch(BOT + m.olxq, { method: post ? "POST" : "GET", cache: "no-store",
    headers: { "X-Olx-Ext": "1", "Content-Type": "application/json" }, body: post ? JSON.stringify(m.body || {}) : undefined })
    .then(r => r.ok ? r.json() : Promise.reject(r.status))
    .then(d => reply({ ok: true, d }), e => reply({ ok: false, e: String(e) }));
  return true;
});

/* Сторінки Vinted (content.js) повідомляють, які речі фото-бота вже є на Vinted — бот прибирає їх із черги. */
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m || !Array.isArray(m.drafted)) return;
  if (!sender.url || !/^https:\/\/www\.vinted\.[a-z.]+\//.test(sender.url)) return;
  fetch(BOT + "drafted", { method: "POST", cache: "no-store",
    headers: { "X-Olx-Ext": "1", "Content-Type": "application/json" }, body: JSON.stringify({ ids: m.drafted.slice(0, 200) }) })
    .then(r => r.ok ? r.json() : Promise.reject(r.status))
    .then(d => reply({ ok: true, d }), e => reply({ ok: false, e: String(e) }));
  return true;
});

/* Фото на моделі через вашу підписку Gemini (gemini.js): задачі від бота, результат боту, завантаження картинки. */
const toDataUrl = b => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result)); fr.readAsDataURL(b) });
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m || !["next", "result", "fail", "img"].includes(m.gem)) return;
  if (!sender.url || !sender.url.startsWith("https://gemini.google.com/")) return;
  if (m.gem === "img") {
    if (!/^https:\/\/[\w.-]*(googleusercontent|google)\.com\//.test(m.url || "")) { reply({ ok: false }); return }
    fetch(m.url, { credentials: "include", cache: "no-store" })
      .then(r => r.ok ? r.blob() : Promise.reject(r.status))
      .then(b => b.type.startsWith("image/") ? toDataUrl(b) : Promise.reject("not image"))
      .then(d => reply({ ok: true, d }), e => reply({ ok: false, e: String(e) }));
    return true;
  }
  const post = m.gem !== "next";
  fetch(BOT + "gemini/" + m.gem, { method: post ? "POST" : "GET", cache: "no-store",
    headers: { "X-Olx-Ext": "1", "Content-Type": "application/json" }, body: post ? JSON.stringify(m.body || {}) : undefined })
    .then(r => r.ok ? r.json() : Promise.reject(r.status))
    .then(d => reply({ ok: true, d }), e => reply({ ok: false, e: String(e) }));
  return true;
});
