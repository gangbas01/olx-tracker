// Миттєві сповіщення про вигідні знахідки: після кожного збору шле в Telegram
// окреме повідомлення з фото на кожну нову вигідну річ.
//
//   node collector/deals.mjs .old_ids.json        — надіслати (потрібен TG_TOKEN)
//   node collector/deals.mjs .old_ids.json --dry  — лише показати, що було б надіслано
//
// Вигідна річ:
//   • є ваші ціни на Vinted по цьому бренду (vinted.json, щонайменше 2 оголошення) і очікуваний
//     заробіток = медіана ваших цін − покупка − доставка до себе і в Італію ≥ DEAL_MIN_EUR (типово €30);
//   • або даних по бренду немає, а ціна не вища за DEAL_CEIL_PCT (типово 60%) від стелі з rules.js.
// Повідомлення лише вам у бота. Продавцям бот нічого не пише.
import fs from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

// fileURLToPath, а не .pathname: на Windows .pathname дає "/C:/..." і файли не читаються
const root = fileURLToPath(new URL("../", import.meta.url));
const R = vm.runInNewContext(fs.readFileSync(root + "rules.js", "utf8") +
  "\n;({BRANDS,variantOf,fits,brandOf,vintedMedian,profitEur})", {});

const TOKEN = process.env.TG_TOKEN || "";
const CHAT = process.env.TG_CHAT || "1028948011";
const MIN_EUR = +(process.env.DEAL_MIN_EUR || 30);
const CEIL_PCT = +(process.env.DEAL_CEIL_PCT || 60);
const MAX_MSGS = 5; // не більше 5 окремих повідомлень за збір, решта — одним списком
const dry = process.argv.includes("--dry");
const oldPath = process.argv[2];

const read = f => JSON.parse(fs.readFileSync(f, "utf8"));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const old = new Set(oldPath && fs.existsSync(oldPath) ? read(oldPath) : []);
const items = read(root + "items.json");
let vitems = [];
try { vitems = read(root + "vinted.json").items || []; } catch (e) {}

function judge(it) {
  const w = R.variantOf(it);
  if (!w || !it.price || !R.fits(it)) return null; // лише те, що проходить правила й стелю ціни
  const brand = R.BRANDS.find(b => b.id === R.brandOf(it));
  const med = R.vintedMedian(vitems, brand && brand.id);
  if (med != null) {
    const p = R.profitEur(it.price, med);
    return p >= MIN_EUR ? { score: p, why: `≈ €${Math.round(p)} заробітку (ваша медіана ${brand.name} на Vinted €${Math.round(med)})` } : null;
  }
  const pct = Math.round(it.price / w.max * 100);
  return pct <= CEIL_PCT ? { score: 100 - pct, why: `${pct}% від стелі ${w.max} ₴ («${w.n}»)` } : null;
}

async function tg(method, body) {
  if (dry || !TOKEN) { console.log(`[${method}]`, body.caption || body.text); return true; }
  for (let n = 1; ; n++) { // зв'язок рветься: ще дві спроби, і збій на одній речі не зупиняє решту
    try {
      const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (r.ok || (r.status < 500 && r.status !== 429) || n >= 3) return r.ok;
    } catch (e) {
      if (n >= 3) { console.log("telegram:", method, e.message); return false; }
    }
    await new Promise(r => setTimeout(r, 4000 * n));
  }
}

const deals = items.filter(i => !old.has(i.id) && !i.gone)
  .map(i => ({ it: i, d: judge(i) })).filter(x => x.d)
  .sort((a, b) => b.d.score - a.d.score);

for (const { it, d } of deals.slice(0, MAX_MSGS)) {
  const caption = `🔥 <b>${esc(it.title.slice(0, 90))}</b>\n${it.price.toLocaleString("uk-UA")} ₴` +
    (it.size ? ` · ${esc(it.size)}` : "") + (it.city ? ` · ${esc(it.city)}` : "") + `\n${esc(d.why)}`;
  const reply_markup = { inline_keyboard: [[{ text: "Відкрити на OLX", url: it.url }]] };
  const ok = it.photo && await tg("sendPhoto", { chat_id: CHAT, photo: it.photo, caption, parse_mode: "HTML", reply_markup });
  if (!ok) await tg("sendMessage", { chat_id: CHAT, text: caption, parse_mode: "HTML", reply_markup, disable_web_page_preview: true });
}
if (deals.length > MAX_MSGS) {
  const rest = deals.slice(MAX_MSGS).map(({ it, d }) => `• <a href="${esc(it.url)}">${esc(it.title.slice(0, 50))}</a> — ${esc(d.why)}`);
  await tg("sendMessage", { chat_id: CHAT, text: "Ще вигідні:\n" + rest.join("\n"), parse_mode: "HTML", disable_web_page_preview: true });
}
console.log(`вигідних: ${deals.length}`);
