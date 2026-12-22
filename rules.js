/* rules.js — спільні правила брендів для міні-застосунку (index.html) і збирача (collector/collect.js).
   Щоб додати бренд чи змінити, що з нього беремо, — правте лише цей файл. */
/* Слова для правил. Слово з * в кінці — початок слова (пухов* = пуховик, пуховий…), без * — ціле слово. */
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
 jacketOnly:["куртк*","jacket*","анорак*","вітрівк*","вітровк*","ветровк*","парк*","пуховик*","softshell*","софтшел*"],
 /* відсікаємо в усіх брендів */
 hats:["шапк*","beanie*","балаклав*"],
 kids:["дитяч*","детск*","дітей","детей","дитин*","ребен*","kids","kid","junior","юніор*","юниор*","хлопчик*","дівчинк*","мальчик*","девочк*"],
 /* ознаки копій Arc'teryx */
 fake:["нова","новий","нові","новая","новый","новые","new","з бірк*","з бирк*","с бирк*","бірк*","бирк*","без передплат*","без предоплат*","акці*","акци*","копі*","копи*","люкс","lux","1:1","premium","преміум","премиум","replica","репліка","реплика",
       "mini logo","міні лого","мини лого","нейлон*","nylon","1оо%","водовідштовх*","водоотталк*","спортивн*","карго","cargo","джогер*","jogger*","бомбер*","в продажі","в наличии","в наявності"],
 gear:["лопат*","shovel*","airbag*","лавин*","avalanche","бiпер*","біпер*","бипер*","щуп*","probe*","трекінгов* палиц*","палиц*","намет*","палатк*"]
};
/* Варіант товару: {n: назва, kw: групи слів (у назві має бути хоч одне слово з КОЖНОЇ групи), max: стеля ціни ₴}.
   Перевіряється перший варіант, під який підходять слова; ціна має бути не вище його max.
   v — як бренд пишуть у назві (латиниця + кирилиця, а також типові помилки й транслітерація: Margela, Стонік, Peak Perfomance).
   q — додаткові пошукові запити на OLX (помилки й транслітерація): там менше конкурентів і нижчі ціни.
   not — слова, з якими оголошення не беремо. */
const NO_GEAR=KW.shoes.concat(KW.gear);
const ALWAYS_NOT=KW.hats.concat(KW.kids); /* шапки і дитяче — ні в якому бренді */
const BRANDS=[
 {id:"haglofs",name:"Haglöfs",v:["Hagloffs","Haglöff","Haglöfs","Haglofs","Hagloefs","Haglof","Хаглофс","Хагльофс","Хаглёфс","Хаглефс"],q:["Haglofs"],not:NO_GEAR,
  want:[{n:"мікропуховики",kw:[KW.microdown],max:1500}]},
 {id:"ortovox",name:"Ortovox",v:["Ortovoks","Orovox","Ortovoks","Ortovox","Orto vox","Ортовокс","Ортовох"],not:NO_GEAR,
  want:[{n:"одяг",kw:[KW.clothing],max:2000}]},
 {id:"margiela",name:"Maison Margiela",v:["Mejson Margiela","Maison Margilla","Maison Margela","Maison Margiela","Margiela","MM6","Мейсон Маржела","Мейсон Марджела","Мезон Маржела","Маржела","Марджела","Margela","Margelia","Margiella","Маргела","Марджелла"],q:["Margiela","Маржела","Margela","Margelia"],not:["розпив*","распив*","парфум*","парфюм*","духи","туалетн*","perfume*","fragrance*","parfum*","eau","edt","edp","пробник*","відливант*","отливант*","мл","ml"], /* Replica — це ще й парфуми */
  
  want:[{n:"Replica, Gats",kw:[["replica","реплік*","реплик*","gats","gat","гатс","гац","ґатс"]],max:2200}]},
 {id:"fredperry",name:"Fred Perry",v:["Fred Peri","Fredperri","Fred Perry","Fredperry","Фред Перрі","Фред Перри","Фред Пері","Фред Пери","Fred Pery","Fred Perri"],q:["Fred Pery"],not:NO_GEAR,
  want:[{n:"олімпійки з лампасами",kw:[KW.track,KW.tape],max:1200},{n:"базові футболки",kw:[KW.tee],max:500}]},
 {id:"prada",name:"Prada",v:["Pradda","Prda","Prada","Прада"],
  want:[{n:"чоловічі нейлонові сумки",kw:[KW.bag,KW.nylon,KW.men],max:5000},{n:"кросівки America's Cup",kw:[KW.cup],max:2000}]},
 {id:"rab",name:"Rab",v:["Rab","Рэб","Реб","Раб"],not:NO_GEAR,
  want:[{n:"куртки, штани, outdoor",kw:[KW.outdoor],max:1500}]},
 {id:"patagonia",name:"Patagonia",v:["Patagonya","Patagonija","Patagonja","Patagonia","Патагонія","Патагония","Patagoniya","Патагонья"],q:["Патагония"],not:NO_GEAR,
  want:[{n:"мікропуховики",kw:[KW.microdown.concat(["nano*"])],max:1500}]},
 {id:"peak",name:"Peak Performance",v:["Peak Performence","Peak Performanse","Peak Performance","Peakperformance","Пік Перформанс","Пик Перформанс","Пік Перфоманс","Пик Перфоманс","Peak Perfomance","Пик Перфоменс","Пік Перфоменс"],q:["Peak Perfomance"],not:NO_GEAR,
  want:[{n:"мікропуховики",kw:[KW.microdown],max:2000},{n:"гірськолижні куртки",kw:[KW.jacket.concat(KW.ski)],max:2000}]},
 {id:"icebreaker",name:"Icebreaker",v:["Icebreacker","Ice Breaker","Icebreaker","Ice breaker","Айсбрейкер","Айсбрекер","Icebraker","Ice-breaker"],q:["Icebraker"],not:NO_GEAR,
  want:[{n:"чоловічі футболки",kw:[KW.men,KW.tee],max:400},{n:"чоловіча термобілизна",kw:[KW.men,KW.thermo],max:700},
        {n:"чоловічі кофти",kw:[KW.men,KW.kofta],max:1000},{n:"чоловічі куртки, штани",kw:[KW.men,KW.jacket.concat(KW.pants)],max:1500}]},
 {id:"stone",name:"Stone Island",v:["Stone Islend","Stone Iland","Stone Islandd","Stone Island","Stoneisland","Стон Айленд","Стоун Айленд","Стон Айланд","Стоун Айланд","Стонік","Стоник","Stone Islnd"],q:["Стонік","Stoneisland"],not:NO_GEAR,
  want:[{n:"светри",kw:[KW.sweater],max:2000}]},
 {id:"dale",name:"Dale of Norway",v:["Dale of Norway","Dale","Дейл оф Норвей","Дейл"],not:NO_GEAR,
  want:[{n:"светри, кофти",kw:[KW.kofta],max:1500}]},
 {id:"barbour",name:"Barbour",v:["Barbor","Barbourr","Barbour","Барбур","Барбор","Barbur"],q:["Barbur"],not:NO_GEAR,
  want:[{n:"вовняні речі",kw:[KW.wool],max:1000}]},
 {id:"arcteryx",name:"Arc'teryx",v:["Arc'teryx","Arcteryx","Arc teryx","Arc’teryx","Артерикс","Артерікс","Арктерикс","Арктерікс","Arcterix","Arcterux","Arcteryk","Arcterx"],q:["Arcteryx","Arcterix","Арктерикс"],not:NO_GEAR.concat(KW.fake),manySizesFake:true,
  want:[{n:"куртки, штани",kw:[KW.jacket.concat(KW.pants,KW.ski)],max:3000}]},
 {id:"balenciaga",name:"Balenciaga",v:["Balencega","Balenciagaa","Balenciaga","Баленсіага","Баленсиага","Balensiaga","Balenciga","Balanciaga","Баленсияга","Баленсіяга"],q:["Balensiaga","Balenciga"],
  want:[{n:"кросівки Arena",kw:[["arena","арена"]],max:2500}]},
 {id:"tnf",name:"The North Face",v:["Nort Face","Northface","Nort Fase","The North Face","North Face","TNF","Норт Фейс","Норт Фэйс","Нортфейс","Норс Фейс","North Fase","Зе Норт Фейс"],q:["Нортфейс","Норс Фейс"],not:NO_GEAR,
  want:[{n:"куртки, outdoor",kw:[KW.outdoor],max:1500}]},
 {id:"mammut",name:"Mammut",v:["Mammutt","Mamut","Mammut","Маммут","Мамут"],q:["Мамут"],not:NO_GEAR,
  want:[{n:"куртки, outdoor",kw:[KW.outdoor],max:1500}]},
 {id:"norrona",name:"Norrøna",v:["Norona","Norrena","Norrøna","Norrona","Норрона","Норона"],q:["Norrona"],not:NO_GEAR,
  want:[{n:"куртки, outdoor",kw:[KW.outdoor],max:1500}]},
 {id:"ralph",name:"Ralph Lauren",v:["Ralf Loren","Ralph Laurent","Polo Ralph Lauren","Ralph Lauren","Ральф Лорен","Ральф Лаурен","Поло Ральф Лорен","Ralf Lauren","Ralph Loren","Ральф Лоран"],q:["Ralf Lauren","Ralph Loren"],not:NO_GEAR,
  want:[{n:"харрінгтони",kw:[KW.harrington],max:3000},{n:"вовняні светри",kw:[KW.sweater,KW.wool],max:1000}]},
 {id:"ysl",name:"Saint Laurent",v:["Yves Saint Lauren","Saint Lauren","Yves Sen Laurent","Saint Laurent","Yves Saint Laurent","YSL","Сен Лоран","Сен-Лоран","Сан Лоран","Ів Сен Лоран","Saint Laurant","Sen Laurent"],q:["Saint Laurant"],not:NO_GEAR,
  want:[{n:"харрінгтони",kw:[KW.harrington],max:4000},{n:"кофти",kw:[KW.kofta],max:1500}]},
 {id:"montbell",name:"Montbell",v:["Montbel","Mont bel","Montebel","Montbell","Mont-bell","Mont bell","Монбел","Монбелл","Монтбел","Монт Бел"],q:["Mont bell"],not:NO_GEAR,
  want:[{n:"пуховики, мікропуховики, лижні штани, outdoor",kw:[KW.outdoor.concat(KW.ski)],max:2000}]},
 {id:"dynafit",name:"Dynafit",v:["Dynafitt","Dyna-fit","Dynafit","Dyna fit","Динафіт","Динафит","Дінафіт","Dinafit"],q:["Dinafit","Динафит"],not:NO_GEAR,
  want:[{n:"куртки",kw:[KW.jacketOnly],max:1000},{n:"термобілизна, штани, outdoor",kw:[KW.outdoor.concat(KW.thermo,KW.ski)],max:500}]},
 {id:"salewa",name:"Salewa",v:["Salawa","Salewaa","Salewa","Салева","Салєва","Салэва","Saleva"],q:["Saleva"],not:NO_GEAR,
  want:[{n:"куртки",kw:[KW.jacketOnly],max:1000},{n:"термобілизна, штани, outdoor",kw:[KW.outdoor.concat(KW.thermo,KW.ski)],max:500}]},
 {id:"karitraa",name:"Kari Traa",v:["Kari Traa","Karitraa","Kari Tra","Kari Trаa","Kari Traa","Kari-Traa","Kari Traaa","Кари Траа","Карі Траа","Кари Тра","Карі Тра","Карітраа","Каритраа","Каритра"],q:["Karitraa","Кари Траа","Карі Траа"],not:NO_GEAR,
  want:[{n:"одяг (жіночий теж): термо, кофти, куртки, штани",kw:[KW.clothing],max:1500}]},
 {id:"levis",name:"Levi's",v:["Levi s","Levis Strauss","Levi Strauss","Levi's","Levis","Levi’s","Levi","Левіс","Левис","Левайс","Лівайс","Ливайс"],not:NO_GEAR,
  want:[{n:"модель 512",kw:[["512"]],max:800}]}];
BRANDS.forEach(b=>b.note=b.want.map(w=>w.n+" до "+w.max+" ₴").join("; "));
const norm=s=>String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ё/g,"е");
const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
const nq=s=>norm(s).replace(/[’`ʼ]/g,"'");
const wre=v=>{const st=v.endsWith("*"),w=nq(st?v.slice(0,-1):v);
  return new RegExp("(^|[^a-zа-яіїєґ0-9'])"+esc(w)+(st?"":"(?=$|[^a-zа-яіїєґ0-9])"))};
BRANDS.forEach(b=>{b.re=b.v.map(wre);b.want.forEach(w=>w.re=w.kw.map(gr=>gr.map(wre)));b.notRe=(b.not||[]).concat(ALWAYS_NOT).map(wre)});
/* Варіант товару, під який підходить назва (перший, що збігся), або null. */
function variantOf(it){const b=BRANDS.find(x=>x.id===brandOf(it));if(!b)return null;const t=nq(it.title);
  if(b.notRe.some(r=>r.test(t)))return null;
  /* магазини копій перелічують у назві одразу 3+ розміри */
  if(b.manySizesFake&&(sizesOf(it.title).filter(x=>/^X*[SML]$|^XXX+L$/.test(x)).length>=3||SIZE_RANGE.test(it.title.toUpperCase().replace(/Х/g,"X").replace(/М/g,"M").replace(/С/g,"S").replace(/Л/g,"L"))))return null;
  return b.want.find(w=>w.re.every(gr=>gr.some(r=>r.test(t))))||null}
/* Діапазон розмірів у назві: «XS-XXL», «M-XXL», «XS/XXL» — ознака магазину копій. */
const SIZE_RANGE=/(?<![A-Z0-9])(XXS|XS|S|M|L|XL|XXL|[2-5]XL)\s*[-–—\/]\s*(XS|S|M|L|XL|XXL|XXXL|[2-5]XL)(?![A-Z0-9])/;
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
function sizesOf(s){const t=" "+String(s||"").toUpperCase().replace(/(?<![А-ЯІЇЄҐA-Z0-9])[СМЛ](?=\s*[-–—\/]\s*[2-5]?[ХX]{0,5}[LЛSСMМ](?![А-ЯІЇЄҐA-Z]))/g,x=>({С:"S",М:"M",Л:"L"})[x]).replace(/(?<![А-ЯІЇЄҐA-Z])[2-5]?[ХX]{1,5}[LЛSС](?![А-ЯІЇЄҐA-Z])/g,x=>x.replace(/Х/g,"X").replace(/Л/g,"L").replace(/С/g,"S")).replace(/2XL/g,"XXL").replace(/3XL/g,"XXXL").replace(/4XL/g,"XXXXL").replace(/5XL/g,"XXXXXL").replace(/2XS/g,"XXS")+" ",out=new Set();
  (t.match(/(?<![A-Z0-9])(XXXXXL|XXXXL|XXXL|XXL|XL|XXS|XS|S|M|L)(?![A-Z0-9])/g)||[]).forEach(x=>out.add(x));
  (t.match(/W ?(2[6-9]|3[0-8])(?!\d)/g)||[]).forEach(x=>out.add("W"+x.replace(/\D/g,"")));
  (t.match(/(?<!\d)(3[6-9]|4[0-6])(?:[.,]5)?(?!\d)/g)||[]).forEach(x=>out.add(x.replace(/[.,]5/,"")));
  return [...out]}
/* Ціна в гривнях. Частина оголошень — у доларах чи євро: число звідти не можна порівнювати зі стелею в ₴.
   OLX сам дає перерахунок (converted_value); якщо його немає — ціна невідома (0). */
function olxPriceUah(o){const v=((o.params||[]).find(p=>p.key==="price")||{}).value||{};
  if(!v.currency||v.currency==="UAH")return +v.value||0;
  return v.converted_currency==="UAH"||!v.converted_currency?Math.round(+v.converted_value)||0:0}
/* Перевірка «знято з OLX»: якщо зникло майже все одразу, це OLX віддає не ті сторінки (капча, збій), а не продані речі. */
const goneOk=(gone,checked)=>!(checked>=30&&gone>checked*0.7);
/* Ціни: курс, доставка, наценка. Спільні для міні-застосунку (ціна для Vinted, калькулятор торгу) і збирача (сповіщення про вигідні знахідки).
   Усе рахується в євро. Курс НБУ на 2.12.2026: €1 = 49,25 грн. npUah — середня доставка Новою поштою до себе на одну річ. */
const PRICE_CFG={uahPerEur:49.25,npUah:220,bargainPct:{jacket:20},bargainDefaultPct:15,eurPerKg:11.5,safetyG:150,defaultG:400,defaultMarkup:10,
  markupEur:{jacket:15,tshirt:7,sweater:10,jeans:8,shoes:15}};
/* Скільки можна заплатити на OLX (₴), щоб при продажу на Vinted за saleEur лишилась ваша наценка.
   Обернений розрахунок до ціни для Vinted: (собівартість + доставка + наценка) × (1 + запас на торг). */
function maxBuyUah(saleEur,cat,weightG){const c=PRICE_CFG;
  const bargain=(c.bargainPct[cat]??c.bargainDefaultPct)/100;
  const shipEur=(((weightG||c.defaultG)+c.safetyG)/1000)*c.eurPerKg,markup=c.markupEur[cat]??c.defaultMarkup;
  return Math.floor((saleEur/(1+bargain)-shipEur-markup)*c.uahPerEur-c.npUah)}
/* Очікуваний заробіток (€): продаж за saleEur мінус покупка, доставка до себе і в Італію. Без запасу на торг. */
function profitEur(priceUah,saleEur,weightG){const c=PRICE_CFG;
  const costEur=(priceUah+c.npUah)/c.uahPerEur,shipEur=(((weightG||c.defaultG)+c.safetyG)/1000)*c.eurPerKg;
  return saleEur-costEur-shipEur}
/* Медіана ваших цін на Vinted по бренду (vinted.json) — орієнтир, за скільки річ реально виставляється. null, якщо даних менше 2. */
function vintedMedian(vitems,brandId){const p=(vitems||[]).filter(v=>brandByTitle(v.brand||"")===brandId&&v.price>0).map(v=>v.price).sort((a,b)=>a-b);
  if(p.length<2)return null;const m=p.length>>1;return p.length%2?p[m]:(p[m-1]+p[m])/2}
/* Ринкові ціни на Vinted (€) за відкритими джерелами, без скрейпінгу Vinted. Зібрано 2026-12-07.
   kind: "ask" — ціни в оголошеннях (медіана), "sold" — ціни продажів. Відкритих даних саме про продажі немає, тому майже скрізь "ask":
   реальні продажі зазвичай нижчі за ціну в оголошенні (торг). Це орієнтир, а не точна ціна.
   eur — типова (медіана), lo–hi — середня половина оголошень або діапазон; what — до якого товару відноситься; n — розмір вибірки.
   Бренди без запису (karitraa, haglofs, ortovox, prada, rab, peak, icebreaker, dale, barbour, mammut, norrona, ysl, montbell, dynafit, salewa)
   у відкритих агрегаторах не знайдені — для них використовується ваша медіана з vinted.json (vintedMedian) або ручна ціна. */
const MARKET_SRC={
 snypd:{name:"snypd.store/vinted-prices",url:"https://www.snypd.store/vinted-prices",date:"2026-09-28",note:"14 днів до 28.09.2026, сторінку оновлено 07.12.2026"},
 resaleiq:{name:"resaleiq.dev/data",url:"https://resaleiq.dev/data",date:"2026-12-07",note:"середня ціна оголошень за тиждень до 07.12.2026"},
 vintanalytics:{name:"vintanalytics.com",url:"https://vintanalytics.com/vinted-resale-report-2026/",date:"2026-12-07",note:"типова = медіана ціни оголошень за 30 днів"}};
const MARKET_PRICES={
 patagonia:[{what:"флісова кофта",eur:50,lo:39,hi:70,kind:"ask",n:1977,src:"snypd"},{what:"усі товари (середня)",eur:52,kind:"ask",n:192,src:"resaleiq"}],
 stone:[{what:"светр (jumper)",eur:75,lo:50,hi:100,kind:"ask",n:1200,src:"snypd"},{what:"усі товари (середня)",eur:77,kind:"ask",n:393,src:"resaleiq"}],
 arcteryx:[{what:"куртка Beta",eur:299,lo:212,hi:350,kind:"ask",n:83,src:"snypd",weak:true}],
 tnf:[{what:"куртка Nuptse",eur:90,lo:65,hi:136,kind:"ask",n:1153,src:"snypd"},{what:"усі товари (типова)",lo:20,hi:70,kind:"ask",src:"vintanalytics"}],
 ralph:[{what:"quarter zip",eur:48,lo:40,hi:59,kind:"ask",n:106,src:"snypd"},{what:"усі товари (типова)",lo:20,hi:55,kind:"ask",src:"vintanalytics"}],
 levis:[{what:"усі товари (типова)",lo:14,hi:30,kind:"ask",src:"vintanalytics"}],
 margiela:[{what:"усі товари (кросівки, худі, куртки; середня)",eur:180,kind:"ask",n:314,src:"resaleiq"}],
 balenciaga:[{what:"усі товари (сумки, кросівки; середня)",eur:358,kind:"ask",n:151,src:"resaleiq"}],
 fredperry:[{what:"усі товари (середня)",eur:31,kind:"ask",n:11,src:"resaleiq",weak:true}]};
/* Ринкова ціна для бренду: перший запис з eur (або null). */
function marketPrice(brandId){const a=(MARKET_PRICES[brandId]||[]).find(x=>x.eur>0);return a?Object.assign({},a,{src:MARKET_SRC[a.src]}):null}
if(typeof module!=="undefined")module.exports={MARKET_PRICES,MARKET_SRC,marketPrice,PRICE_CFG,maxBuyUah,profitEur,vintedMedian,KW,BRANDS,norm,nq,wre,fits,variantOf,badSize,brandOf,brandByTitle,sizesOf};

/* Слова для описания и хэштеги Vinted (итальянский). Бренд, тип вещи и размер берутся из самого объявления. */
const TITLE_TRIGGERS=["vintage","archivio","Y2K","anni 2000","old money","U2K","archive",
  "outdoor","Gore-Tex","gorpcore","trekking","montagna","alpinismo","techwear"];
const HASHTAGS_COMMON=["#Vintage","#VintedStyle","#Streetwear","#RetroStyle","#CasualStyle"];
const HASHTAGS_STYLE=["#Y2K","#Y2KFashion","#Archivio","#OldMoney","#ArchiveFashion","#DesignerVintage"];
const HASHTAGS_OUTDOOR=["#Outdoor","#GoreTex","#Gorpcore","#Trekking"];
