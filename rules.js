/* rules.js — спільні правила брендів для міні-застосунку (index.html) і збирача (collector/collect.js).
   Щоб додати бренд чи змінити, що з нього беремо, — правте лише цей файл. */
/* Правила брендів: що реально продається.
   v    — як бренд пишуть у назві (латиниця + кирилиця).
   want — варіанти товару; оголошення підходить, якщо збігся хоч один варіант.
          Варіант = список груп слів; у назві має бути хоч одне слово з КОЖНОЇ групи варіанту.
          Порожній want = беремо все від бренду.
   Слово з * в кінці — початок слова (пухов* = пуховик, пуховий…), без * — ціле слово. */
const KW={
 microdown:["пухов*","мікропух*","микропух*","мікро пух*","микро пух*","down","puff*","пух"],
 jacket:["куртк*","jacket*","парк*","анорак*","вітрівк*","вітровк*","ветровк*","мембран*","gore*","softshell*","софтшел*"],
 pants:["штан*","брюк*","pants","trousers","напівкомбінезон*","полукомбинезон*","bib*"],
 ski:["гірськолиж*","горнолыж*","лижн*","лыжн*","ski*"],
 outdoor:["куртк*","jacket*","пухов*","down","puff*","парк*","анорак*","вітрівк*","вітровк*","ветровк*","мембран*","gore*","softshell*","софтшел*",
          "фліс*","флис*","fleece","штан*","брюк*","pants","трекінг*","трекинг*","outdoor","аутдор*","жилет*","vest","термо*","base layer"],
 sweater:["светр*","свитер*","sweater*","джемпер*","jumper*","knit*","в'язан*","вязан*"],
 kofta:["кофт*","светр*","свитер*","sweater*","джемпер*","кардиган*","cardigan*","худі","hoodie*","світшот*","свитшот*","sweatshirt*"],
 wool:["шерст*","вовн*","wool*","кашемір*","кашемир*","cashmere","мерино*","merino*","lambswool"],
 harrington:["harrington*","харрінгтон*","харрингтон*","харінгтон*","харингтон*","харик*","харік*"],
 tee:["футболк*","t-shirt*","tshirt*","tee","tees","майк*"],
 track:["олімпійк*","олимпийк*","track jacket","track top","tracktop","track*","зіп*","зип*","zip*"],
 tape:["лампас*","taped","tape*","смуг*","полос*"],
 bag:["сумк*","bag*","клатч*","бананк*","поясн*","шопер*","рюкзак*"],
 nylon:["нейлон*","nylon","re-nylon"],
 cup:["america's cup","americas cup","america cup","cup","cups","капс","кап","капси"],
 men:["чолов*","мужск*","мужчин*","men","mens","men's","man"],
 thermo:["термо*","термух*","base layer","baselayer","термобілизн*","термобелье","білизн*","белье"],
 clothing:["куртк*","jacket*","кофт*","светр*","свитер*","sweater*","джемпер*","фліс*","флис*","fleece","термо*","футболк*","t-shirt*","tee",
           "лонгслів*","лонгслив*","longsleeve*","штан*","брюк*","pants","жилет*","vest","худі","hoodie*","base layer","шапк*","beanie","рукавиц*",
           "шкарпет*","носк*","socks","шорт*","shorts","кепк*","бейсболк*","cap","сорочк*","shirt*","спідниц*","сукн*","dress","легінс*","лосин*","leggings","білизн*","белье","анорак*","вітрівк*","вітровк*","ветровк*","пухов*","парк*"],
 /* взуття й спорядження — не беремо для брендів одягу */
 shoes:["кросівк*","кроссовк*","черевик*","ботинк*","кеди","взутт*","обув*","shoes","sneaker*","boots","чоботи"],
 gear:["лопат*","shovel*","airbag*","лавин*","avalanche","бiпер*","біпер*","бипер*","щуп*","probe*","трекінгов* палиц*","палиц*","намет*","палатк*"]
};
/* Варіант товару: {n: назва, kw: групи слів (у назві має бути хоч одне слово з КОЖНОЇ групи), max: стеля ціни ₴}.
   Перевіряється перший варіант, під який підходять слова; ціна має бути не вище його max.
   Порожній kw = будь-що від бренду. not — слова, з якими оголошення не беремо. */
const NO_GEAR=KW.shoes.concat(KW.gear);
const BRANDS=[
 {id:"haglofs",name:"Haglöfs",v:["Haglöfs","Haglofs","Hagloefs","Haglof","Хаглофс","Хагльофс","Хаглёфс","Хаглефс"],not:KW.shoes,
  want:[{n:"мікропуховики",kw:[KW.microdown],max:1500}]},
 {id:"ortovox",name:"Ortovox",v:["Ortovox","Orto vox","Ортовокс","Ортовох"],not:NO_GEAR,
  want:[{n:"одяг",kw:[KW.clothing],max:2000}]},
 {id:"margiela",name:"Maison Margiela",v:["Maison Margiela","Margiela","MM6","Мейсон Маржела","Мейсон Марджела","Мезон Маржела","Маржела","Марджела"],
  want:[{n:"Replica, Gats",kw:[["replica","реплік*","реплик*","gats","gat","гатс","гац","ґатс"]],max:2200}]},
 {id:"fredperry",name:"Fred Perry",v:["Fred Perry","Fredperry","Фред Перрі","Фред Перри","Фред Пері","Фред Пери"],
  want:[{n:"олімпійки з лампасами",kw:[KW.track,KW.tape],max:1200},{n:"базові футболки",kw:[KW.tee],max:500}]},
 {id:"prada",name:"Prada",v:["Prada","Прада"],
  want:[{n:"чоловічі нейлонові сумки",kw:[KW.bag,KW.nylon,KW.men],max:5000},{n:"кросівки America's Cup",kw:[KW.cup],max:2000}]},
 {id:"rab",name:"Rab",v:["Rab","Рэб","Реб","Раб"],not:NO_GEAR,
  want:[{n:"куртки, штани, outdoor",kw:[KW.outdoor],max:1500}]},
 {id:"patagonia",name:"Patagonia",v:["Patagonia","Патагонія","Патагония"],
  want:[{n:"мікропуховики",kw:[KW.microdown.concat(["nano*"])],max:1500}]},
 {id:"peak",name:"Peak Performance",v:["Peak Performance","Peakperformance","Пік Перформанс","Пик Перформанс","Пік Перфоманс","Пик Перфоманс"],not:NO_GEAR,
  want:[{n:"мікропуховики",kw:[KW.microdown],max:2000},{n:"гірськолижні куртки",kw:[KW.jacket.concat(KW.ski)],max:2000}]},
 {id:"icebreaker",name:"Icebreaker",v:["Icebreaker","Ice breaker","Айсбрейкер","Айсбрекер"],
  want:[{n:"чоловічі футболки",kw:[KW.men,KW.tee],max:400},{n:"чоловіча термобілизна",kw:[KW.men,KW.thermo],max:700},
        {n:"чоловічі кофти",kw:[KW.men,KW.kofta],max:1000},{n:"чоловічі куртки, штани",kw:[KW.men,KW.jacket.concat(KW.pants)],max:1500}]},
 {id:"stone",name:"Stone Island",v:["Stone Island","Stoneisland","Стон Айленд","Стоун Айленд","Стон Айланд","Стоун Айланд"],
  want:[{n:"светри",kw:[KW.sweater],max:2000}]},
 {id:"dale",name:"Dale of Norway",v:["Dale of Norway","Dale","Дейл оф Норвей","Дейл"],
  want:[{n:"светри, кофти",kw:[KW.kofta],max:1500}]},
 {id:"barbour",name:"Barbour",v:["Barbour","Барбур","Барбор"],
  want:[{n:"вовняні речі",kw:[KW.wool],max:1000}]},
 {id:"arcteryx",name:"Arc'teryx",v:["Arc'teryx","Arcteryx","Arc teryx","Arc’teryx","Артерикс","Артерікс","Арктерикс","Арктерікс"],not:NO_GEAR,
  want:[{n:"куртки, штани",kw:[KW.jacket.concat(KW.pants,KW.ski)],max:3000}]},
 {id:"balenciaga",name:"Balenciaga",v:["Balenciaga","Баленсіага","Баленсиага"],
  want:[{n:"кросівки Arena",kw:[["arena","арена"]],max:2500}]},
 {id:"tnf",name:"The North Face",v:["The North Face","North Face","TNF","Норт Фейс","Норт Фэйс"],not:NO_GEAR,
  want:[{n:"куртки, outdoor",kw:[KW.outdoor],max:1500}]},
 {id:"mammut",name:"Mammut",v:["Mammut","Маммут","Мамут"],not:NO_GEAR,
  want:[{n:"куртки, outdoor",kw:[KW.outdoor],max:1500}]},
 {id:"norrona",name:"Norrøna",v:["Norrøna","Norrona","Норрона","Норона"],not:NO_GEAR,
  want:[{n:"куртки, outdoor",kw:[KW.outdoor],max:1500}]},
 {id:"ralph",name:"Ralph Lauren",v:["Polo Ralph Lauren","Ralph Lauren","Ральф Лорен","Ральф Лаурен","Поло Ральф Лорен"],
  want:[{n:"харрінгтони",kw:[KW.harrington],max:3000},{n:"вовняні светри",kw:[KW.sweater,KW.wool],max:1000}]},
 {id:"ysl",name:"Saint Laurent",v:["Saint Laurent","Yves Saint Laurent","YSL","Сен Лоран","Сен-Лоран","Сан Лоран","Ів Сен Лоран"],
  want:[{n:"харрінгтони",kw:[KW.harrington],max:4000},{n:"кофти",kw:[KW.kofta],max:1500}]},
 {id:"levis",name:"Levi's",v:["Levi's","Levis","Levi’s","Levi","Левіс","Левис","Левайс","Лівайс","Ливайс"],
  want:[{n:"модель 512",kw:[["512"]],max:800}]}];
BRANDS.forEach(b=>b.note=b.want.map(w=>w.n+" до "+w.max+" ₴").join("; "));
const norm=s=>String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ё/g,"е");
const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
const nq=s=>norm(s).replace(/[’`ʼ]/g,"'");
const wre=v=>{const st=v.endsWith("*"),w=nq(st?v.slice(0,-1):v);
  return new RegExp("(^|[^a-zа-яіїєґ0-9'])"+esc(w)+(st?"":"(?=$|[^a-zа-яіїєґ0-9])"))};
BRANDS.forEach(b=>{b.re=b.v.map(wre);b.want.forEach(w=>w.re=w.kw.map(gr=>gr.map(wre)));b.notRe=(b.not||[]).map(wre)});
/* Чи підходить оголошення під правила свого бренду (що реально продається). */
/* Варіант товару, під який підходить назва (перший, що збігся), або null. */
function variantOf(it){const b=BRANDS.find(x=>x.id===brandOf(it));if(!b)return null;const t=nq(it.title);
  if(b.notRe.some(r=>r.test(t)))return null;return b.want.find(w=>w.re.every(gr=>gr.some(r=>r.test(t))))||null}
/* Розміри, які не беремо, якщо в оголошенні лише один буквений розмір. Якщо на вибір кілька — залишаємо. */
const BAD_SIZES=["XXS","XS","XXL","XXXL","XXXXL","XXXXXL"];
function badSize(it){const l=(it.sizes||sizesOf((it.size||"")+" "+it.title)).filter(x=>/^X*[SML]$|^XXX+L$/.test(x));
  return l.length===1&&BAD_SIZES.includes(l[0])}
/* Чи підходить оголошення під правила: бренд, що продається, ціна не вище стелі, розмір. */
function fits(it){const w=variantOf(it);if(!w)return false;if(it.price&&w.max&&it.price>w.max)return false;return !badSize(it)}
/* Бренд = той, що згадано в назві найпершим (у назвах часто перелічують кілька брендів для пошуку). */
function brandByTitle(title){const t=nq(title);let best="",pos=1e9;
  for(const b of BRANDS)for(const r of b.re){const m=r.exec(t);if(m&&m.index<pos){pos=m.index;best=b.id}}return best}
const brandOf=it=>it.brand||brandByTitle(it.title);
/* Розмір з назви або з параметра OLX ("38 / M / 46", "W32", "XL"). */
function sizesOf(s){const t=" "+String(s||"").toUpperCase().replace(/[ХX]{1}(?=[SLМM]\b)/g,"X").replace(/2XL/g,"XXL").replace(/3XL/g,"XXXL").replace(/4XL/g,"XXXXL").replace(/5XL/g,"XXXXXL").replace(/2XS/g,"XXS")+" ",out=new Set();
  (t.match(/(?<![A-Z0-9])(XXXXXL|XXXXL|XXXL|XXL|XL|XXS|XS|S|M|L)(?![A-Z0-9])/g)||[]).forEach(x=>out.add(x));
  (t.match(/W ?(2[6-9]|3[0-8])(?!\d)/g)||[]).forEach(x=>out.add("W"+x.replace(/\D/g,"")));
  (t.match(/(?<!\d)(3[6-9]|4[0-6])(?:[.,]5)?(?!\d)/g)||[]).forEach(x=>out.add(x.replace(/[.,]5/,"")));
  return [...out]}
if(typeof module!=="undefined")module.exports={KW,BRANDS,norm,nq,wre,fits,variantOf,badSize,brandOf,brandByTitle,sizesOf};
