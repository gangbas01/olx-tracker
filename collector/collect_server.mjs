// Серверний збирач для GitHub Actions: та сама логіка, що collect.js у браузері,
// але без браузера. Результат — found.json для merge.py.
import fs from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

// fileURLToPath, а не .pathname: на Windows .pathname дає "/C:/..." і файли не читаються
const root = fileURLToPath(new URL("../", import.meta.url));
const rulesSrc = fs.readFileSync(root + "rules.js", "utf8");
const R = vm.runInNewContext(rulesSrc + "\n;({BRANDS,brandByTitle,sizesOf,fits,nq,olxPriceUah,goneOk})", {});
const { BRANDS, brandByTitle, sizesOf, fits, nq, olxPriceUah, goneOk } = R;

const DAYS = 30, PAGES = 2, LIMIT = 50;
const OLX = "https://www.olx.ua";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";
const TRACKER = "https://gangbas01.github.io/olx-tracker/items.json";
const since = Date.now() - DAYS * 864e5, seen = new Set(), errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const cyr = /[а-яіїєґ]/i;
const idOf = u => ((u || "").match(/-(ID[0-9A-Za-z]+)\.html/) || [])[1];
const param = (o, k) => { const p = (o.params || []).find(p => p.key === k); return p && p.value ? (p.value.value ?? p.value.label ?? "") : ""; };
const brandFromParam = o => {
  const lab = nq((o.params || []).find(p => p.key === "brand")?.value?.label || "");
  if (!lab) return "";
  const b = BRANDS.find(b => b.re.some(r => r.test(lab)));
  return b ? b.id : "";
};

const items = [];
for (const b of BRANDS) {
  const qs = [...new Set([b.v[0], b.v.find(v => cyr.test(v)), ...(b.q || [])].filter(Boolean))]; // q — помилки й транслітерація
  for (const q of qs) {
    for (let page = 0; page < PAGES; page++) {
      let d = [];
      try {
        const r = await fetch(`${OLX}/api/v1/offers/?offset=${page * LIMIT}&limit=${LIMIT}&query=${encodeURIComponent(q)}&sort_by=created_at:desc`,
          { headers: { "User-Agent": UA, Accept: "application/json" } });
        if (!r.ok) { errors.push(q + ": HTTP " + r.status); break; }
        d = (await r.json()).data || [];
      } catch (e) { errors.push(q + ": " + e); break; }
      for (const o of d) {
        const id = idOf(o.url); if (!id || seen.has(id)) continue;
        if (o.created_time && Date.parse(o.created_time) < since) continue;
        const title = String(o.title || "").trim();
        const brand = brandByTitle(title) || brandFromParam(o);
        if (brand !== b.id) continue;
        const it = { id, title, price: olxPriceUah(o), url: String(o.url).replace("/d/obyavlenie/", "/d/uk/obyavlenie/"), brand };
        const sz = String(param(o, "size") || ""); if (sz) it.size = sz;
        const sizes = sizesOf(sz + " " + title); if (sizes.length) it.sizes = sizes;
        if (!fits(it)) continue;
        const fx = l => String(l).replace(":443", "").replace("{width}x{height}", "600x800");
        const phs = (o.photos || []).map(p => p && p.link).filter(Boolean).slice(0, 8).map(fx);
        if (phs.length) { it.photos = phs; it.photo = phs[0]; }
        if (o.location && o.location.city) it.city = o.location.city.name;
        if (o.created_time) it.created = o.created_time.slice(0, 10);
        seen.add(id); items.push(it);
      }
      if (d.length < LIMIT) break;
      await sleep(500);
    }
    await sleep(500);
  }
}

// Знятті з OLX: сторінка не відкривається або веде не на те оголошення.
// Перевіряємо раз на день (CHECK_GONE=0 — пропустити, щоб частий збір не смикав сотні сторінок).
const gone = [];
const old = process.env.CHECK_GONE === "0" ? [] : await (await fetch(TRACKER + "?" + Date.now())).json();
let k = 0;
const todo = old.filter(i => !i.gone && i.url);
const worker = async () => {
  while (k < todo.length) {
    const it = todo[k++];
    try {
      const r = await fetch(it.url, { method: "HEAD", redirect: "follow", headers: { "User-Agent": UA } });
      if (r.status === 404 || r.status === 410 || (r.ok && !r.url.includes(it.id))) gone.push(it.id);
    } catch (e) {}
    await sleep(150);
  }
};
await Promise.all([worker(), worker(), worker(), worker()]);
if (!goneOk(gone.length, todo.length)) {
  errors.push(`перевірка знятих: ${gone.length} з ${todo.length} — схоже на збій OLX, не враховую`);
  gone.length = 0;
}

fs.writeFileSync(root + "found.json", JSON.stringify({ items, gone }, null, 1));
console.log(`знайдено: ${items.length}, знятих: ${gone.length}, помилок: ${errors.length}`);
if (errors.length) console.log(errors.slice(0, 10).join("\n"));
