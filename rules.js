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
 clothing:["куртк*","jacket*","кофт*","светр*","свитер*","sweater*","джемпер*","фліс*","флис*","fleece","термо*","футболк*","t-shirt*","tee",
           "лонгслів*","лонгслив*","longsleeve*","штан*","брюк*","pants","жилет*","vest","худі","hoodie*","base layer","шапк*","beanie","рукавиц*",
           "шкарпет*","носк*","socks","шорт*","shorts","кепк*","бейсболк*","cap","сорочк*","shirt*","спідниц*","сукн*","dress","легінс*","лосин*","leggings","білизн*","белье","анорак*","вітрівк*","вітровк*","ветровк*","пухов*","парк*"],
 /* взуття й спорядження — не беремо для брендів одягу */
 shoes:["кросівк*","кроссовк*","черевик*","ботинк*","кеди","взутт*","обув*","shoes","sneaker*","boots","чоботи"],
 gear:["лопат*","shovel*","airbag*","лавин*","avalanche","бiпер*","біпер*","бипер*","щуп*","probe*","трекінгов* палиц*","палиц*","намет*","палатк*"]
};
const BRANDS=[
 {id:"haglofs",name:"Haglöfs",note:"мікропуховики",v:["Haglöfs","Haglofs","Hagloefs","Haglof","Хаглофс","Хагльофс","Хаглёфс","Хаглефс"],want:[[KW.microdown]],not:KW.shoes},
 {id:"ortovox",name:"Ortovox",note:"весь одяг",v:["Ortovox","Orto vox","Ортовокс","Ортовох"],want:[[KW.clothing]],not:KW.shoes.concat(KW.gear)},
 {id:"margiela",name:"Maison Margiela",note:"Replica, Gats",v:["Maison Margiela","Margiela","MM6","Мейсон Маржела","Мейсон Марджела","Мезон Маржела","Маржела","Марджела"],
  want:[[["replica","реплік*","реплик*","gats","gat","гатс","гац","ґатс"]]]},
 {id:"fredperry",name:"Fred Perry",note:"олімпійки з лампасами, базові футболки",v:["Fred Perry","Fredperry","Фред Перрі","Фред Перри","Фред Пері","Фред Пери"],
  want:[[KW.track,KW.tape],[KW.tee]]},
 {id:"prada",name:"Prada",note:"нейлонові сумки, кросівки America's Cup",v:["Prada","Прада"],want:[[KW.bag,KW.nylon],[KW.cup]]},
 {id:"rab",name:"Rab",note:"гірськолижні куртки, штани, outdoor",v:["Rab","Рэб","Реб","Раб"],want:[[KW.outdoor]],not:KW.shoes.concat(KW.gear)},
 {id:"patagonia",name:"Patagonia",note:"мікропуховики",v:["Patagonia","Патагонія","Патагония"],want:[[KW.microdown.concat(["nano*"])]]},
 {id:"peak",name:"Peak Performance",note:"мікропуховики, гірськолижні куртки",v:["Peak Performance","Peakperformance","Пік Перформанс","Пик Перформанс","Пік Перфоманс","Пик Перфоманс"],
  want:[[KW.microdown],[KW.jacket],[KW.ski]],not:KW.shoes.concat(KW.gear)},
 {id:"icebreaker",name:"Icebreaker",note:"тільки чоловіче",v:["Icebreaker","Ice breaker","Айсбрейкер","Айсбрекер"],want:[[KW.men]]},
 {id:"stone",name:"Stone Island",note:"светри",v:["Stone Island","Stoneisland","Стон Айленд","Стоун Айленд","Стон Айланд","Стоун Айланд"],want:[[KW.sweater]]},
 {id:"dale",name:"Dale of Norway",note:"светри, кофти",v:["Dale of Norway","Dale","Дейл оф Норвей","Дейл"],want:[[KW.kofta]]},
 {id:"barbour",name:"Barbour",note:"вовняні речі",v:["Barbour","Барбур","Барбор"],want:[[KW.wool]]},
 {id:"arcteryx",name:"Arc'teryx",note:"гірськолижні куртки, штани",v:["Arc'teryx","Arcteryx","Arc teryx","Arc’teryx","Артерикс","Артерікс","Арктерикс","Арктерікс"],want:[[KW.jacket],[KW.pants],[KW.ski]],not:KW.shoes.concat(KW.gear)},
 {id:"balenciaga",name:"Balenciaga",note:"кросівки Arena",v:["Balenciaga","Баленсіага","Баленсиага"],want:[[["arena","арена"]]]},
 {id:"tnf",name:"The North Face",note:"куртки, outdoor",v:["The North Face","North Face","TNF","Норт Фейс","Норт Фэйс"],want:[[KW.outdoor]],not:KW.shoes.concat(KW.gear)},
 {id:"mammut",name:"Mammut",note:"куртки, outdoor",v:["Mammut","Маммут","Мамут"],want:[[KW.outdoor]],not:KW.shoes.concat(KW.gear)},
 {id:"norrona",name:"Norrøna",note:"куртки, outdoor",v:["Norrøna","Norrona","Норрона","Норона"],want:[[KW.outdoor]],not:KW.shoes.concat(KW.gear)},
 {id:"ralph",name:"Ralph Lauren",note:"вовняні светри; харрінгтони (Polo)",v:["Polo Ralph Lauren","Ralph Lauren","Ральф Лорен","Ральф Лаурен","Поло Ральф Лорен"],
  want:[[KW.sweater,KW.wool],[KW.harrington]]},
 {id:"ysl",name:"Saint Laurent",note:"харрінгтони, кофти",v:["Saint Laurent","Yves Saint Laurent","YSL","Сен Лоран","Сен-Лоран","Сан Лоран","Ів Сен Лоран"],
  want:[[KW.harrington],[KW.kofta]]},
 {id:"levis",name:"Levi's",note:"модель 512",v:["Levi's","Levis","Levi’s","Levi","Левіс","Левис","Левайс","Лівайс","Ливайс"],want:[[["512"]]]}];
const norm=s=>String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ё/g,"е");
const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
const nq=s=>norm(s).replace(/[’`ʼ]/g,"'");
const wre=v=>{const st=v.endsWith("*"),w=nq(st?v.slice(0,-1):v);
  return new RegExp("(^|[^a-zа-яіїєґ0-9'])"+esc(w)+(st?"":"(?=$|[^a-zа-яіїєґ0-9])"))};
BRANDS.forEach(b=>{b.re=b.v.map(wre);b.wantRe=b.want.map(alt=>alt.map(gr=>gr.map(wre)));b.notRe=(b.not||[]).map(wre)});
/* Чи підходить оголошення під правила свого бренду (що реально продається). */
function fits(it){const b=BRANDS.find(x=>x.id===brandOf(it));if(!b)return false;const t=nq(it.title);
  if(b.notRe.some(r=>r.test(t)))return false;if(!b.wantRe.length)return true;
  return b.wantRe.some(alt=>alt.every(gr=>gr.some(r=>r.test(t))))}
/* Бренд = той, що згадано в назві найпершим (у назвах часто перелічують кілька брендів для пошуку). */
function brandByTitle(title){const t=nq(title);let best="",pos=1e9;
  for(const b of BRANDS)for(const r of b.re){const m=r.exec(t);if(m&&m.index<pos){pos=m.index;best=b.id}}return best}
const brandOf=it=>it.brand||brandByTitle(it.title);
/* Розмір з назви або з параметра OLX ("38 / M / 46", "W32", "XL"). */
function sizesOf(s){const t=" "+String(s||"").toUpperCase().replace(/2XL/g,"XXL").replace(/3XL/g,"XXXL")+" ",out=new Set();
  (t.match(/(?<![A-Z0-9])(XXXL|XXL|XL|XS|S|M|L)(?![A-Z0-9])/g)||[]).forEach(x=>out.add(x));
  (t.match(/W ?(2[6-9]|3[0-8])(?!\d)/g)||[]).forEach(x=>out.add("W"+x.replace(/\D/g,"")));
  (t.match(/(?<!\d)(3[6-9]|4[0-6])(?:[.,]5)?(?!\d)/g)||[]).forEach(x=>out.add(x.replace(/[.,]5/,"")));
  return [...out]}
if(typeof module!=="undefined")module.exports={KW,BRANDS,norm,nq,wre,fits,brandOf,brandByTitle,sizesOf};
