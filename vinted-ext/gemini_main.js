/* Світ сторінки gemini.google.com (MAIN). Коли gemini.js «озброює» файли подією olx-arm-files, перше відкриття
   вікна вибору файлів (input[type=file].click() / showPicker) не показує вікно, а одразу підставляє наші фото —
   так само, ніби ви обрали їх через «+» → «Завантажити файли». Без «озброєння» нічого не змінюється. */
(() => {
  let armed = null, until = 0;
  const toFiles = list => list.map((b64, i) => {
    const bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
    return new File([u8], `olx_${i + 1}.jpg`, { type: "image/jpeg" });
  });
  document.addEventListener("olx-arm-files", e => {
    try { armed = toFiles(JSON.parse(e.detail)); until = Date.now() + 30000 } catch (x) { armed = null }
  });
  const feed = input => {
    if (!armed || Date.now() > until || input.type !== "file") return false;
    const dt = new DataTransfer(); armed.forEach(f => dt.items.add(f)); armed = null;
    input.files = dt.files;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    document.dispatchEvent(new CustomEvent("olx-files-fed"));
    return true;
  };
  const click = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () { if (!feed(this)) return click.apply(this, arguments) };
  if (HTMLInputElement.prototype.showPicker) {
    const sp = HTMLInputElement.prototype.showPicker;
    HTMLInputElement.prototype.showPicker = function () { if (!feed(this)) return sp.apply(this, arguments) };
  }
})();
