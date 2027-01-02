/* photos.js — вкладка «Фото»: речі, які ви надіслали фото-боту (collector/photobot.py).
   Бот кладе оригінали й оброблені фото в гілку photo-drafts (drafts.json + папки), вкладка їх показує.
   На кожному фото можна обрати «оброблене» чи «оригінал» (тап по фото). Кнопки:
   «В чернетку Vinted» — річ стає в чергу; задача на комп'ютері робить ЧЕРНЕТКУ за collector/PHOTO_DRAFTS.md
   і натискає «Чернетку створено». Нічого не публікується автоматично.
   Статуси — у Telegram CloudStorage: "ph_<id>" (q / cancel / draft), вибір фото — "pc_<id>" (рядок з p/o). */
(function(){
  const RAW="https://raw.githubusercontent.com/gangbas01/olx-tracker/photo-drafts/";
  const API="https://api.github.com/repos/gangbas01/olx-tracker/contents/drafts.json?ref=photo-drafts";
  const BOT="my88_olx77_tracker_bot";
  const $=id=>document.getElementById(id);
  const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
  const PST={none:["Нова","var(--st-new)"],q:["У черзі на чернетку","var(--st-wait)"],draft:["Чернетка готова · перевірте й опублікуйте","var(--st-yes)"],cancel:["Відмінено","var(--st-no)"]};
  const ENG={light:"світло",bg:"фон",free:"світло",ai:"ШІ",orig:"оригінал",model:"ШІ · на моделі"};
  let pitems=[],pf="none",loaded=false,updated="";

  const css=document.createElement("style");
  css.textContent=`.pcard{grid-column:1/-1}.pcard .gal img{cursor:pointer}
.pcard .pt{position:relative;flex:none}.pcard .pt span{position:absolute;left:4px;bottom:4px;font-size:10px;font-weight:700;padding:2px 6px;border-radius:999px;background:rgba(0,0,0,.65);color:#fff}
.pcard .pz{position:absolute;right:4px;top:4px;width:34px;height:34px;padding:0;border:0;border-radius:50%;background:rgba(0,0,0,.6);color:#fff;font-size:17px;cursor:pointer}
.pcard .pt.o span{background:var(--st-wait);color:#000}.pcard .act{flex-wrap:wrap}.pcard .act .btn{flex:1 1 40%}
.pcard[data-s="cancel"]{opacity:.6}
body.photos-on>.wrap:not(#photos),body.photos-on>.queue:not(#pqueue){display:none!important}.phint{font-size:12px;color:var(--muted);margin:-4px 0 10px}`;
  document.head.append(css);

  /* кнопка «Фото» у перемикачі (його створює vinted.js; якщо ні — створюємо) */
  const wrap=document.querySelector(".wrap");
  let modes=document.querySelector(".modes");
  if(!modes){modes=el("div","modes");const b=el("button","mode on","OLX");b.type="button";modes.append(b);wrap.parentNode.insertBefore(modes,wrap)}
  const others=[...modes.querySelectorAll(".mode")];
  const bP=el("button","mode","Фото");bP.type="button";modes.append(bP);
  const pwrap=el("div","wrap");pwrap.id="photos";pwrap.hidden=true;
  pwrap.innerHTML='<div class="chips" id="pchips"></div><div class="phint" id="pinfo"></div><div class="grid" id="pgrid"></div>';
  document.body.insertBefore(pwrap,document.querySelector(".queue")||null);
  const pq=el("div","queue");pq.id="pqueue";pq.hidden=true;pq.append(el("span",null,""));document.body.append(pq);

  /* поки відкрита «Фото», інші вкладки й їхні нижні панелі сховані класом на body —
     їхні власні hidden-стани не чіпаємо, тож OLX і Vinted повертаються такими, як були */
  function show(on){
    document.body.classList.toggle("photos-on",on);
    if(on)others.forEach(b=>b.classList.remove("on"));
    bP.classList.toggle("on",on);pwrap.hidden=!on;
    if(!on){pq.hidden=true;return}
    if(!loaded)load();else prender()}
  bP.onclick=()=>{if(pwrap.hidden)show(true)};
  /* інші вкладки керують собою самі; ми лише ховаємося (capture — до їхнього обробника) */
  others.forEach(b=>b.addEventListener("click",()=>{if(!pwrap.hidden)show(false)},true));
  /* відкрити одразу «Фото»: ?tab=photos (кнопка в чаті бота) або t.me/<бот>?startapp=photos */
  const sp=(typeof tg!=="undefined"&&tg&&tg.initDataUnsafe&&tg.initDataUnsafe.start_param)||"";
  if(new URLSearchParams(location.search).get("tab")==="photos"||sp==="photos")setTimeout(()=>show(true),0);

  const st=(k,v)=>{if(typeof store!=="undefined")store.set(k,v)};
  function setP(it,s){it.ps=s;st("ph_"+it.id,s==="none"?"":s);
    if(typeof tg!=="undefined"&&tg&&tg.HapticFeedback)tg.HapticFeedback.selectionChanged();prender()}
  /* «Замінити фон»: просимо бота поставити поточний фон (/fon) на перше фото.
     Трекер з кнопки «📋 Трекер» передає запит через sendData (вікно закриється, фото прийде в чат);
     інакше — посилання t.me/<бот>?start=bg_<id>. */
  function rebg(it){
    const T=typeof tg!=="undefined"&&tg;
    toBot(T,{rebg:it.id},"bg_"+it.id)}
  /* sendData працює лише з кнопки під полем вводу (тоді немає query_id) і сам закриває трекер.
     Якщо за 1,5 с трекер досі відкритий — запит не пішов, відкриваємо посилання на бота. */
  function toBot(T,data,start){
    const u="https://t.me/"+BOT+"?start="+start;
    const link=()=>{if(T&&T.openTelegramLink)T.openTelegramLink(u);else window.open(u,"_blank")};
    if(T&&T.sendData&&T.platform!=="unknown"&&!(T.initDataUnsafe||{}).query_id){
      try{T.sendData(JSON.stringify(data));setTimeout(link,1500);return}catch(e){}}
    link()}
  /* «👗 На моделі»: бот робить ШІ-фото людини в цій речі в стилі ваших еталонів (/stil) і ставить його першим */
  function onModel(it){
    const T=typeof tg!=="undefined"&&tg;
    toBot(T,{model:it.id},"model_"+it.id)}
  const choice=(it,i)=>{const p=it.photos[i];return p.proc?(it.pc[i]||"p"):"o"};
  function toggle(it,i){if(!it.photos[i].proc)return;
    const s=it.photos.map((_,k)=>choice(it,k));s[i]=s[i]==="p"?"o":"p";it.pc=s.join("");st("pc_"+it.id,it.pc);prender()}
  const urlOf=(it,i)=>RAW+(choice(it,i)==="p"?it.photos[i].proc:it.photos[i].orig);

  /* ціна для Vinted з трекера (якщо річ є в items.json і функції index.html доступні) */
  function vprice(it){try{
    const o=it.olx&&typeof items!=="undefined"&&items.find(x=>x.id===it.olx.id);
    if(o&&typeof saleOf==="function")return Math.round(saleOf(o).eur)}catch(e){}return null}

  function card(it){
    const s=it.ps||"none",c=el("div","card pcard");c.dataset.s=s;c.style.setProperty("--c",PST[s][1]);
    /* для задачі чернеток: обрані фото й дані — в атрибуті картки */
    const vp=vprice(it);
    c.dataset.draft=JSON.stringify({id:it.id,photos:it.photos.map((_,i)=>urlOf(it,i)),caption:it.caption||"",olx:it.olx||null,vinted_price_eur:vp,text:it.text||null});
    const gal=el("div","gal");
    it.photos.forEach((p,i)=>{const ch=choice(it,i),t=el("div","pt"+(ch==="o"?" o":""));
      const im=new Image();im.loading="lazy";im.alt="";im.src=urlOf(it,i);im.onclick=()=>toggle(it,i);
      const z=el("button","pz","⤢");z.type="button";z.setAttribute("aria-label","На весь екран");z.onclick=()=>viewer(it.photos.map((_,k)=>urlOf(it,k)),i);
      t.append(im,z,el("span",null,p.keep?"оригінал · "+p.keep:ch==="o"?"оригінал":ENG[p.engine]||"оброблене"));gal.append(t)});
    const b=el("div","b");
    const title=(it.olx&&it.olx.title)||it.caption||"Без підпису";
    b.append(el("div","t",title));
    const meta=[it.created,it.photos.length+" фото",it.size?"розмір "+it.size:"",it.price?"€"+it.price:"",it.olx&&it.olx.price?it.olx.price+" ₴ на "+(it.olx.src==="shafa"?"Shafa":"OLX"):"",vp?"≈ €"+vp+" для Vinted":"",PST[s][0]].filter(Boolean);
    b.append(el("div","tags",meta.join(" · ")));
    if(it.caption&&it.olx&&it.olx.title)b.append(el("div","tags","Підпис: "+it.caption));
    const notes=it.photos.map((p,i)=>p.note?"фото "+(i+1)+": "+p.note:"").filter(Boolean);
    if(notes.length)b.append(el("div","tags",notes.join("; ")));
    const tx=it.text;
    if(tx){const pk=el("div","pack"),T=el("div","t",tx.title),D=el("div","tags",tx.description),H=el("div","tags",tx.hashtags||"");
      D.style.whiteSpace="pre-wrap";const extra=[tx.brand,tx.size&&"taglia "+tx.size,tx.condition,tx.color].filter(Boolean).join(" · ");
      pk.append(T,D,H);if(extra)pk.append(el("div","tags",extra));
      if(tx.unknown&&tx.unknown.length)pk.append(el("div","tags","Невідомо: "+tx.unknown.join(", ")));
      const cp=(l,f)=>{if(typeof copyBtn==="function")return copyBtn(l,f);const x=el("button","btn g",l);x.type="button";x.onclick=()=>navigator.clipboard&&navigator.clipboard.writeText(f());return x};
      const r=el("div","row");r.append(cp("Копіювати назву",()=>tx.title),cp("Копіювати опис",()=>(tx.description+"\n\n"+(tx.hashtags||"")).trim()));
      pk.append(r);b.append(pk)}
    else b.append(el("div","tags","Тексти ще не написані (немає ключа Gemini у бота) — напише задача чернеток."));
    if(it.olx&&it.olx.url){const a=el("a","lnk","Оголошення "+(it.olx.src==="shafa"?"Shafa":"OLX")+" ↗");a.href=it.olx.url;a.target="_blank";a.rel="noopener";
      a.onclick=e=>{if(typeof tg!=="undefined"&&tg){e.preventDefault();tg.openLink(it.olx.url)}};b.append(a)}
    const act=el("div","act");
    const btn=(t,cls,fn)=>{const x=el("button","btn "+cls,t);x.type="button";x.onclick=fn;act.append(x)};
    if(s==="none"){btn("В чернетку Vinted","y",()=>setP(it,"q"));btn("Відмінити","n",()=>setP(it,"cancel"))}
    if(s==="q"){btn("Чернетку створено","y",()=>setP(it,"draft"));btn("Скасувати","g",()=>setP(it,"none"))}
    if(s==="draft"||s==="cancel")btn("↺ Повернути","g",()=>setP(it,"none"));
    if(s!=="cancel")btn("🖼 Замінити фон","g",()=>rebg(it));
    if(s!=="cancel")btn(it.photos.some(p=>p.engine==="model")?"🔄 Інша модель":"👗 На моделі","g",()=>onModel(it));
    b.append(act);c.append(gal,b);return c;
  }

  function prender(){
    if(pwrap.hidden)return;
    const F=[["none","Нові"],["q","У черзі"],["draft","Чернетки"],["cancel","Відмінені"]];
    const cnt=k=>pitems.filter(i=>(i.ps||"none")===k).length;
    const ch=$("pchips");ch.replaceChildren();
    for(const [k,n] of F){const x=el("button","chip");x.type="button";x.setAttribute("aria-pressed",String(pf===k));x.append(n+" ",el("b",null,String(cnt(k))));x.onclick=()=>{pf=k;prender()};ch.append(x)}
    $("pinfo").textContent="Чергу для Vinted ставить кнопка «В чернетку» в чаті бота. Тап по фото — оброблене ↔ оригінал, ⤢ — на весь екран. «🖼 Замінити фон» — бот поставить ваш фон (/fon) на перше фото й надішле його в чат; тут воно оновиться за хвилину. Оновлено: "+(updated||"—")+". Фото видаляються з GitHub через 21 день або кнопкою «Видалити» в чаті бота.";
    const list=pitems.filter(i=>(i.ps||"none")===pf);
    $("pgrid").replaceChildren(...(list.length?list.map(card):[el("div","empty",pf==="none"?"Надішліть фото речі боту — вона з'явиться тут":"Нічого немає")]));
    const n=cnt("q");pq.hidden=!n;pq.firstChild.textContent="Фото в черзі на чернетку: "+n;
  }

  async function getDrafts(){
    try{const r=await fetch(API,{headers:{Accept:"application/vnd.github.raw+json"}});if(r.ok)return await r.json()}catch(e){}
    return await (await fetch(RAW+"drafts.json?"+Date.now())).json();
  }
  async function load(){
    loaded=true;$("pgrid").replaceChildren(el("div","empty","Завантаження…"));
    try{
      const d=await getDrafts();pitems=d.items||[];updated=d.updated||"";
      const sv=typeof store!=="undefined"?await store.getAll(pitems.flatMap(i=>["ph_"+i.id,"pc_"+i.id])):{};
      pitems.forEach(i=>{i.ps=i.status==="draft"?"draft":sv["ph_"+i.id]||(i.status&&i.status!=="new"?i.status:"none");i.pc=sv["pc_"+i.id]||""});
    }catch(e){$("pgrid").replaceChildren(el("div","empty","Ще немає фото від бота (або не вдалося завантажити drafts.json)"));return}
    prender();
  }
})();
