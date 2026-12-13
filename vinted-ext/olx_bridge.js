/* Міст між сторінкою www.olx.ua (send_queue.js, світ сторінки) і ботом на цьому комп'ютері (через bg.js).
   Бере чергу «Запит у черзі», яку трекер передав боту, і віддає її панелі; повідомляє бота, кого надіслано.
   Сам нічого не надсилає продавцям. */
(() => {
  document.documentElement.dataset.olxqBridge = "1";
  const ask = (path, body) => new Promise(r => {
    try { chrome.runtime.sendMessage({ olxq: path, body }, res => r(res || { ok: false })) } catch (e) { r({ ok: false }) }
  });
  const emit = (name, data) => document.dispatchEvent(new CustomEvent(name, { detail: JSON.stringify(data || {}) }));
  let q = null;
  const give = () => { if (q && q.items && q.items.length) emit("olxq-list", q) };
  ask("queue").then(res => { if (res.ok) { q = res.d; give() } });
  document.addEventListener("olxq-hello", give);
  const parse = e => { try { return JSON.parse(e.detail) } catch (x) { return {} } };
  document.addEventListener("olxq-progress", e => { const d = parse(e); if (d.id) ask("progress", { id: d.id, at: d.at }) });
  document.addEventListener("olxq-done", e => ask("done", parse(e)).then(res => emit("olxq-saved", { ok: !!res.ok })));
})();
