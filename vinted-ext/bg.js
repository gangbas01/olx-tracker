const VER = chrome.runtime.getManifest().version;  /* бот пише її в лог і порівнює з файлами на диску */
/* Запити до фото-бота на цьому комп'ютері (collector/olx_queue.py, лише 127.0.0.1). Із вкладки OLX напряму
   не можна (браузер блокує локальні адреси для сайтів), тому через фон розширення. */
const BOT = "http://127.0.0.1:8737/";
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m || !["queue", "progress", "done"].includes(m.olxq)) return;
  if (!sender.url || !sender.url.startsWith("https://www.olx.ua/")) return;
  const post = m.olxq !== "queue";
  fetch(BOT + m.olxq, { method: post ? "POST" : "GET", cache: "no-store",
    headers: { "X-Olx-Ext": "1", "X-Olx-Ext-Ver": VER, "Content-Type": "application/json" }, body: post ? JSON.stringify(m.body || {}) : undefined })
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
  if (!m || !["next", "ping", "result", "fail", "img", "claim"].includes(m.gem)) return;
  if (!sender.url || !sender.url.startsWith("https://gemini.google.com/")) return;
  if (m.gem === "img") {
    if (!/^https:\/\/[\w.-]*(googleusercontent|google)\.com\//.test(m.url || "")) { reply({ ok: false }); return }
    fetch(m.url, { credentials: "include", cache: "no-store" })
      .then(r => r.ok ? r.blob() : Promise.reject(r.status))
      .then(b => b.type.startsWith("image/") ? toDataUrl(b) : Promise.reject("not image"))
      .then(d => reply({ ok: true, d }), e => reply({ ok: false, e: String(e) }));
    return true;
  }
  if (m.gem === "claim") {
    /* одна робоча вкладка: інші вкладки Gemini, відкриті ботом (#olx-model / ?olx=), закриваємо; ваші чати не чіпаємо */
    chrome.tabs.query({ url: "https://gemini.google.com/*" }).then(tabs => {
      const mine = t => /[#?&]olx(-model|=)/.test(t.url || "");
      tabs.filter(t => t.id !== sender.tab.id && mine(t)).forEach(t => chrome.tabs.remove(t.id));
      reply({ ok: true });
    }, e => reply({ ok: false, e: String(e) }));
    return true;
  }
  const post = !["next", "ping"].includes(m.gem);
  fetch(BOT + "gemini/" + m.gem, { method: post ? "POST" : "GET", cache: "no-store",
    headers: { "X-Olx-Ext": "1", "X-Olx-Ext-Ver": VER, "Content-Type": "application/json" }, body: post ? JSON.stringify(m.body || {}) : undefined })
    .then(r => r.ok ? r.json() : Promise.reject(r.status))
    .then(d => reply({ ok: true, d }), e => reply({ ok: false, e: String(e) }));
  return true;
});

/* Самооновлення: бот на цьому комп'ютері віддає відбиток файлів розширення (після git pull він змінюється).
   Змінився — розширення перезавантажує себе саме (chrome://extensions → ↻ більше не потрібен),
   а відкриті вкладки Gemini оновлюються, щоб у них запрацював новий код. */
const checkUpdate = async () => {
  try {
    const r = await fetch(BOT + "ext/version", { headers: { "X-Olx-Ext": "1", "X-Olx-Ext-Ver": VER }, cache: "no-store" });
    if (!r.ok) return;
    const { hash } = await r.json();
    if (!hash) return;
    const { loadedHash } = await chrome.storage.local.get("loadedHash");
    if (!loadedHash) { await chrome.storage.local.set({ loadedHash: hash }); return }
    if (hash !== loadedHash) { await chrome.storage.local.set({ loadedHash: hash, reloadTabs: true }); chrome.runtime.reload() }
  } catch (e) { /* бот вимкнений — нічого */ }
};
chrome.runtime.onInstalled.addListener(async () => {
  const { reloadTabs } = await chrome.storage.local.get("reloadTabs");
  if (reloadTabs) {
    await chrome.storage.local.set({ reloadTabs: false });
    try { for (const t of await chrome.tabs.query({ url: "https://gemini.google.com/*" })) chrome.tabs.reload(t.id) } catch (e) {}
  }
  await chrome.storage.local.remove("loadedHash");  /* відбиток запишеться з поточних файлів */
  checkUpdate();
});
chrome.alarms.create("olx-upd", { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(a => { if (a.name === "olx-upd") checkUpdate() });
