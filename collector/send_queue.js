/* Закладка «Черга OLX» (collector/bookmarklet_send.txt) завантажує цей файл. Сам скрипт — vinted-ext/send_queue.js
   (той самий працює в розширенні Chrome «OLX трекер», тоді закладка не потрібна). */
(async () => {
  window.__olxqBM = true;
  if (window.__olxSend) { if (window.__olxSend.boot) window.__olxSend.boot(); return; }
  const r = await fetch("https://raw.githubusercontent.com/gangbas01/olx-tracker/main/vinted-ext/send_queue.js?" + Date.now());
  (0, eval)(await r.text());
})();
