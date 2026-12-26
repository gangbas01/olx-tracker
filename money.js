/* money.js — вкладка «Гроші»: облік покупок (OLX + доставка), продажів на Vinted, чистого прибутку,
   підсумків за місяць і «вкладено / в обороті». Окремий модуль, як vinted.js; в index.html лише <script src="money.js">.
   Дані: Telegram CloudStorage через спільний store (localStorage поза Telegram).
   Ключі: "m_idx" — JSON-масив id записів; "m_<id>" — JSON запису; "mp_<id>" — мініатюра фото (data:URL до ~3,5 КБ,
   бо CloudStorage приймає до 4096 символів); "m_cfg" — налаштування; "m_skip" — прибрані записи бота.
   Поля запису: t назва; b купівля ₴; d Нова пошта Овруч → Вінниця ₴; o інше ₴; w вага речі, г; ws звідки вага
   (scale — з ваг на фото, ai — оцінка Gemini, hand — вручну); pk запас на пакування, г; k тариф Вінниця → Європа, €/кг;
   s доставка до Європи вручну, € (якщо ваги немає); p продаж €; f комісії €; r курс € за 1 ₴ на день внесення;
   rd дата курсу; img посилання на фото (з трекера); oid ID OLX; bid ID запису бота; st bought/sold; bd/sd дати.
   Курс ₴→€ — офіційний курс НБУ на сьогодні (кеш на день), фіксується в записі при першому збереженні. */
(function(){
  const $=id=>document.getElementById(id);
  const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
  const btn=(x,cls,fn)=>{const b=el("button","btn "+(cls||""),x);b.type="button";if(fn)b.onclick=fn;return b};
  const fmt=(n,d)=>(Math.round(n*(d?10:1))/(d?10:1)).toLocaleString("uk-UA",d?{minimumFractionDigits:1,maximumFractionDigits:1}:{});
  const eur=n=>(n<0?"−":"")+fmt(Math.abs(n),1)+" €";
  const eur0=n=>(n<0?"−":"")+fmt(Math.abs(n))+" €";
  const sgn=n=>(n>=0?"+":"")+eur(n);
  const pct=n=>isFinite(n)?(n<0?"−":"")+fmt(Math.abs(n*100))+"%":"—";
  const MONTHS=["січень","лютий","березень","квітень","травень","червень","липень","серпень","вересень","жовтень","листопад","грудень"];
  const haptic=()=>{try{tg.HapticFeedback.selectionChanged()}catch(e){}};
  const RAW="https://raw.githubusercontent.com/gangbas01/olx-tracker/photo-drafts/";
  /* дата за місцевим часом: toISOString — це UTC, і продаж уночі 1 числа потрапляв у попередній місяць */
  function ymd(t){const d=t?new Date(t):new Date(),z=n=>String(n).padStart(2,"0");return d.getFullYear()+"-"+z(d.getMonth()+1)+"-"+z(d.getDate())}
  let recs=[],idx=[],loaded=false,filt="open",month=ymd().slice(0,7),olx=null,showStats=false;
  const THUMB={};

  /* налаштування: тариф Віталія €/кг, запас на пакування, цільовий ROI (для підказки ціни) */
  const PC=typeof PRICE_CFG!=="undefined"?PRICE_CFG:{};
  const CFG={k:PC.eurPerKg||11.5,pk:PC.safetyG||150,goal:30};
  const saveCfg=()=>store.set("m_cfg",JSON.stringify(CFG));

  /* курс НБУ: € за 1 ₴. Кеш на день у localStorage; запасний варіант — курс з rules.js */
  const fbRate=()=>{const v=PC.uahPerEur?1/PC.uahPerEur:(PC.eurPerUsd&&PC.uahPerUsd?PC.eurPerUsd/PC.uahPerUsd:0);return v>0?v:0.0203};
  let RATE={v:fbRate(),d:"",src:"rules"};
  try{const c=JSON.parse(localStorage.getItem("m_rate")||"null");if(c&&c.v>0)RATE=c}catch(e){}
  const today=()=>ymd();
  async function loadRate(){
    if(RATE.src==="nbu"&&RATE.d===today())return;
    try{
      const j=await (await fetch("https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?valcode=EUR&json")).json();
      const uah=j&&j[0]&&+j[0].rate;
      if(uah>0){RATE={v:1/uah,d:today(),src:"nbu",date:j[0].exchangedate||""};try{localStorage.setItem("m_rate",JSON.stringify(RATE))}catch(e){}}
    }catch(e){}
    render();
  }
  const rate=()=>RATE.v;
  const uahPerEur=v=>fmt(1/v,1);
  /* гривневий еквівалент балансу за сьогоднішнім курсом НБУ */
  const uah=(n,signed)=>(n<0?"−":signed?"+":"")+fmt(Math.abs(n)/rate())+" ₴";
  const uahEl=(n,signed)=>el("div","muah",uah(n,signed));

  /* розрахунки (усе в €) */
  const kOf=r=>r.k!=null&&r.k!==""?+r.k:CFG.k;
  const pkOf=r=>r.pk!=null&&r.pk!==""?+r.pk:CFG.pk;
  const shipEur=r=>+r.w>0?((+r.w+pkOf(r))/1000)*kOf(r):(+r.s||0);   /* (вага + пакування) × тариф */
  const uahSum=r=>(+r.b||0)+(+r.d||0)+(+r.o||0);
  const rOf=r=>r.r||rate();
  const costEur=r=>uahSum(r)*rOf(r)+shipEur(r);                       /* собівартість */
  const net=r=>(+r.p||0)-(+r.f||0)-costEur(r);                         /* чистий прибуток */
  const margin=r=>+r.p>0?net(r)/(+r.p):NaN;                            /* маржа: прибуток / ціна продажу */
  const roi=r=>costEur(r)>0?net(r)/costEur(r):NaN;                     /* ROI: прибуток / вкладено */
  const breakEven=r=>costEur(r)+(+r.f||0);                             /* ціна «в нуль» */
  const goalPrice=r=>costEur(r)*(1+CFG.goal/100)+(+r.f||0);            /* ціна для цільового ROI */
  /* статуси: wait чекаю покупку → bought куплено → sold продано, чекаю гроші → paid гроші прийшли;
     fail не відбулось і pause пауза — не входять у жодні підсумки (як і wait: грошей ще не витрачено) */
  const ST={wait:["⏳","Чекаю покупку"],bought:["📦","Куплено"],sold:["🏷","Продано, чекаю гроші"],paid:["💰","Гроші прийшли"],fail:["✖️","Не відбулось"],pause:["⏸","Пауза"]};
  const stOf=r=>ST[r.st]?r.st:"bought";
  const sold=r=>stOf(r)==="sold"||stOf(r)==="paid";
  const off=r=>["wait","fail","pause"].includes(stOf(r));   /* не рахуються в балансі */
  const NEXT={wait:["bought","Куплено"],bought:["sold","Продано"],sold:["paid","Гроші прийшли"]};
  const mOf=r=>ymd(r.sd).slice(0,7);

  /* зберігання */
  const save=r=>{store.set("m_"+r.id,JSON.stringify(r))};
  /* Список записів спільний для телефона й комп'ютера: перед записом беремо свіжий, щоб не стерти додане на іншому пристрої */
  async function saveIdx(add,del){
    let cur;try{cur=JSON.parse((await store.getAll(["m_idx"])).m_idx||"[]")}catch(e){cur=idx}
    idx=[...new Set([...cur,...idx,...(add?[add]:[])])].filter(i=>i!==del&&!gone.has(i));
    return store.set("m_idx",JSON.stringify(idx))}
  const gone=new Set(); /* видалені в цьому сеансі */
  function parse(s){try{const o=JSON.parse(s);return o&&o.id?o:null}catch(e){return null}}

  /* записи з фото-бота (/vaga): money.json у гілці photo-drafts */
  let inbox=[],skip=[];
  async function loadInbox(){
    const API="https://api.github.com/repos/gangbas01/olx-tracker/contents/money.json?ref=photo-drafts";
    let d=null;
    try{const r=await fetch(API,{headers:{Accept:"application/vnd.github.raw+json"}});if(r.ok)d=await r.json()}catch(e){}
    if(!d)try{const r=await fetch(RAW+"money.json?"+Date.now());if(r.ok)d=await r.json()}catch(e){}
    inbox=(d&&d.items)||[];render();
  }
  const pending=()=>inbox.filter(i=>!skip.includes(i.id)&&!recs.some(r=>r.bid===i.id));
  async function load(){
    loaded=true;
    let a,m;
    try{a=await store.getAll(["m_idx","m_cfg","m_skip"]);idx=JSON.parse(a.m_idx||"[]");
      m=await store.getAll(idx.flatMap(i=>["m_"+i,"mp_"+i]))}
    catch(e){ /* не показуємо «записів немає»: новий запис поверх стер би список */
      const bx=el("div","empty","Не вдалося прочитати записи з Telegram. Вони не втрачені, перевірте зв'язок.");
      bx.append(el("br"),btn("Спробувати ще раз","",load));mwrap.replaceChildren(bx);loaded=false;return}
    try{Object.assign(CFG,JSON.parse(a.m_cfg||"{}"))}catch(e){}
    try{skip=JSON.parse(a.m_skip||"[]")}catch(e){skip=[]}
    recs=idx.map(i=>parse(m["m_"+i])).filter(Boolean);
    idx.forEach(i=>{if(m["mp_"+i])THUMB[i]=m["mp_"+i]});
    render();loadRate();loadInbox();
  }

  /* фото: мініатюра для списку (квадрат, ≤3,5 КБ) і стиснена копія для Gemini */
  function imgOf(src){return new Promise((res,rej)=>{
    const img=new Image(),u=typeof src==="string"?src:URL.createObjectURL(src);
    if(typeof src==="string")img.crossOrigin="anonymous";
    img.onload=()=>{if(typeof src!=="string")URL.revokeObjectURL(u);res(img)};
    img.onerror=()=>{if(typeof src!=="string")URL.revokeObjectURL(u);rej(new Error("не вдалося відкрити фото"))};img.src=u})}
  function thumbOf(img){
    const c=document.createElement("canvas"),x=c.getContext("2d"),s=Math.min(img.width,img.height);
    for(const [side,q] of [[112,.6],[96,.5],[80,.45],[64,.4]]){
      c.width=c.height=side;x.drawImage(img,(img.width-s)/2,(img.height-s)/2,s,s,0,0,side,side);
      const u=c.toDataURL("image/jpeg",q);if(u.length<3600)return u}
    return "";
  }
  function b64Of(img){const s=Math.min(1,1280/Math.max(img.width,img.height)),c=document.createElement("canvas");
    c.width=Math.round(img.width*s);c.height=Math.round(img.height*s);c.getContext("2d").drawImage(img,0,0,c.width,c.height);
    return c.toDataURL("image/jpeg",0.85).split(",")[1]}
  /* фото → вага через Gemini (той самий ключ, що й для описів). На вагах — читає табло, без ваг — оцінює. */
  async function weightFromImg(img){
    const key=typeof gemKey==="function"?gemKey():"";
    if(!key)throw new Error("немає ключа Gemini (вкладка OLX → фільтри)");
    const prompt="Sulla foto c'è un capo di abbigliamento o un accessorio, forse appoggiato su una bilancia. "
      +"Se si vede il display di una bilancia, leggi il numero mostrato e convertilo in grammi (se è in kg moltiplica per 1000). "
      +"Se la bilancia non c'è, stima il peso del capo in grammi in base a tipo, taglia e materiale. "
      +"Rispondi solo con JSON, senza altro testo: {\"grams\":numero intero,\"source\":\"scale\" oppure \"estimate\",\"item\":\"nome breve del capo in ucraino, con la marca se visibile\"}";
    const txt=await gemCall(key,[{text:prompt},{inline_data:{mime_type:"image/jpeg",data:b64Of(img)}}]);
    let o=null;try{o=JSON.parse((/\{[\s\S]*\}/.exec(txt)||[""])[0])}catch(e){}
    if(!o){const m=/(\d{2,5})/.exec(txt);if(m)o={grams:+m[1],source:"estimate"}}
    if(!o||!(+o.grams>0))throw new Error("не вдалося визначити вагу");
    return {g:Math.round(+o.grams),src:o.source==="scale"?"scale":"ai",item:String(o.item||"").slice(0,80)};
  }
  const picker=(fn)=>{const fi=el("input");fi.type="file";fi.accept="image/*";fi.onchange=()=>{const f=fi.files&&fi.files[0];if(f)fn(f)};fi.click()};
  const photoSrc=r=>THUMB[r.id]||r.img||"";
  function thumbEl(r,cls,src){
    const t=el("div","mth"+(cls?" "+cls:""));src=src||photoSrc(r);
    if(src){const i=el("img");i.src=src;i.alt="";i.loading="lazy";i.onerror=()=>{i.remove();t.textContent="👕"};t.append(i)}
    else t.textContent="👕";
    return t;
  }

  /* перемикач: кнопка в рядку режимів (створює vinted.js; якщо його немає — свій рядок) */
  let modes=document.querySelector(".modes");
  const wrap=document.querySelector(".wrap");
  if(!modes){modes=el("div","modes");wrap.parentNode.insertBefore(modes,wrap)}
  const bM=el("button","mode","Облік");bM.type="button";modes.append(bM);
  const mwrap=el("div","wrap");mwrap.id="money";mwrap.hidden=true;wrap.parentNode.insertBefore(mwrap,wrap.nextSibling);
  const sheet=el("div","msheet");sheet.hidden=true;document.body.append(sheet);
  const others=[...modes.querySelectorAll("button.mode")].filter(b=>b!==bM);
  let wasQueue=null;
  function enter(){
    if(!mwrap.hidden)return;
    const oq=$("queue"),vq=$("vqueue");
    wasQueue=oq?oq.hidden:true;
    wrap.hidden=true;const vw=$("vinted");if(vw)vw.hidden=true;
    if(oq)oq.hidden=true;if(vq)vq.hidden=true;
    others.forEach(b=>b.classList.remove("on"));bM.classList.add("on");
    mwrap.hidden=false;if(!loaded||window.gmDirty){window.gmDirty=false;load()}else render();
  }
  bM.onclick=enter;
  /* відкрити одразу «Гроші»: ?tab=money (кнопка в чаті бота) або t.me/<бот>?startapp=money */
  const sp=(typeof tg!=="undefined"&&tg&&tg.initDataUnsafe&&tg.initDataUnsafe.start_param)||"";
  if(new URLSearchParams(location.search).get("tab")==="money"||sp==="money")setTimeout(enter,0);
  others.forEach((b,i)=>b.addEventListener("click",()=>{
    if(mwrap.hidden)return;
    mwrap.hidden=true;bM.classList.remove("on");closeSheet();
    const oq=$("queue");
    /* vinted.js (mode) сам показує/ховає свої блоки; нам лишається повернути чергу OLX */
    if(oq){if(i===0)oq.hidden=wasQueue;else oq.dataset.was=String(wasQueue)}
  }));

  /* ---------- екрани поверх списку (редактор, налаштування, пошук у трекері) ---------- */
  const backBtn=()=>{try{return tg&&tg.BackButton&&tg.isVersionAtLeast&&tg.isVersionAtLeast("6.1")?tg.BackButton:null}catch(e){return null}};
  let backFn=null;
  function closeSheet(){sheet.hidden=true;sheet.replaceChildren();document.body.classList.remove("msheet-on");
    const bb=backBtn();if(bb){bb.hide();if(backFn)bb.offClick(backFn)}backFn=null}
  function openScreen(title,onBack){
    closeSheet();sheet.hidden=false;document.body.classList.add("msheet-on");sheet.scrollTop=0;
    const bb=backBtn();if(bb){backFn=onBack;bb.onClick(onBack);bb.show()}
    const head=el("div","mhead");head.append(btn("✕","g mx",onBack),el("div","mtitle",title));sheet.append(head);
  }
  const blank=o=>Object.assign({id:"x"+Date.now().toString(36),t:"",b:"",d:PC.npUah||"",o:"",w:"",ws:"",s:"",p:"",f:0,st:"bought",bd:Date.now(),sd:0},o||{});

  /* редактор речі */
  function openSheet(r,opts){
    opts=opts||{};
    const isNew=!recs.includes(r),orig=JSON.stringify(r);
    let newThumb=null;
    function cancel(){if(!isNew){for(const k of Object.keys(r))delete r[k];Object.assign(r,JSON.parse(orig))}closeSheet();render()}
    openScreen(isNew?"Нова річ":"Річ",cancel);

    /* фото + назва + вага */
    const top=el("div","mtopbox");
    let ph=thumbEl(r,"big");
    const info=el("div","minfo");
    const name=el("input");name.placeholder="Назва (бренд, річ)";name.value=r.t||"";name.oninput=()=>{r.t=name.value};
    const wrow=el("div","mwrow");
    const w=el("input");w.type="number";w.inputMode="numeric";w.placeholder="вага";w.value=+r.w>0?r.w:"";
    const wnote=el("div","tags");
    const wtext=()=>!(+r.w>0)?"Вага не вказана":(r.ws==="scale"?"✓ з ваг на фото":r.ws==="ai"?"≈ оцінка за фото, перевірте":"вписано вручну")+" · +"+fmt(pkOf(r))+" г пакування";
    w.oninput=()=>{r.w=w.value===""?"":+w.value;r.ws="hand";wnote.textContent=wtext();upd()};
    wrow.append(w,el("span","munit","г"));
    wnote.textContent=wtext();
    info.append(name,wrow,wnote);
    top.append(ph,info);sheet.append(top);
    const setPh=src=>{const t2=thumbEl(r,"big",src);t2.onclick=()=>picker(usePhoto);ph.replaceWith(t2);ph=t2};
    const pb=btn("📷 "+(photoSrc(r)?"Інше фото / вага з фото":"Фото і вага з фото"),"g mwide");
    async function usePhoto(f){
      pb.disabled=true;pb.textContent="Читаю фото…";
      try{const img=await imgOf(f);newThumb=thumbOf(img);if(newThumb)setPh(newThumb);
        const o=await weightFromImg(img);r.w=o.g;r.ws=o.src;w.value=o.g;
        if(!String(r.t||"").trim()&&o.item){r.t=o.item;name.value=o.item}
        wnote.textContent=wtext();upd()}
      catch(e){wnote.textContent="Не вийшло: "+e.message+". Впишіть вагу вручну."}
      finally{pb.disabled=false;pb.textContent="📷 Інше фото / вага з фото"}}
    pb.onclick=()=>picker(usePhoto);ph.onclick=()=>picker(usePhoto);
    sheet.append(pb);
    /* статус */
    const stBox=el("div","mstat");
    const drawSt=()=>{stBox.replaceChildren(...Object.entries(ST).map(([k,[ic,n]])=>{
      const c=btn(ic+" "+n,"chip"+(stOf(r)===k?" on":""),()=>{r.st=k;
        if(k==="sold"||k==="paid"){r.sd=r.sd||Date.now();if(!(+r.p>0))setTimeout(()=>{soldSec.scrollIntoView({block:"center"});soldSec.querySelector("input").focus()},30)}
        if(k==="paid")r.pd=r.pd||Date.now();
        haptic();drawSt();upd()});return c}))};
    sheet.append(stBox);

    /* поля: секції */
    const num=(lab,key,unit,phd)=>{const l=el("label","mf"),i=el("input");i.type="number";i.inputMode="decimal";i.step="any";i.placeholder=phd||"0";
      i.value=r[key]!=null&&r[key]!==""?r[key]:"";i.oninput=()=>{r[key]=i.value===""?"":+i.value;upd()};
      const box=el("div","min");box.append(i,el("span","munit",unit));l.append(el("span",null,lab),box);return l};
    const sec=(title,...kids)=>{const s=el("div","msec");s.append(el("div","msect",title),...kids);sheet.append(s);return s};
    sec("Витрати в гривнях",num("Купівля на OLX","b","₴"),num("Нова пошта Овруч → Вінниця","d","₴"),num("Інше (пакети, бирки…)","o","₴"));
    const ship=el("div","mship");
    const shipSec=sec("Вінниця → Європа",ship);
    const manual=num("Доставка вручну (якщо без ваги)","s","€");
    const more=el("details","mmore");more.append(el("summary",null,"Змінити тариф"),num("Тариф","k","€/кг",String(CFG.k)));
    shipSec.append(manual,more);
    const soldSec=sec("Продаж на Vinted",num("Ціна продажу","p","€"),num("Комісії / оплата","f","€"));
    /* підсумок */
    const res=el("div","mres2");sheet.append(res);
    function upd(){
      const rr=rOf(r),c=costEur(r),sh=shipEur(r);
      ship.textContent=+r.w>0?"("+fmt(+r.w)+" + "+fmt(pkOf(r))+" г) × "+fmt(kOf(r),1)+" €/кг = "+eur(sh):"Вкажіть вагу вгорі або впишіть суму вручну";
      manual.hidden=+r.w>0;
      const L=[["Гривні → €",fmt(uahSum(r))+" ₴ = "+eur(uahSum(r)*rr)],["До Європи",eur(sh)],["Собівартість",eur(c)],
        ["Продати не дешевше",eur(breakEven(r))],["Ціна для +"+CFG.goal+"%",eur(goalPrice(r))]];
      const rows=L.map(([a,b])=>{const x=el("div");x.append(el("span",null,a),el("b",null,b));return x});
      const big=el("div","mbig");
      if(off(r))big.append(el("span",null,ST[stOf(r)][0]+" "+ST[stOf(r)][1]+" — не входить у баланс"));
      if(+r.p>0){big.classList.add(net(r)>=0?"ok":"bad");big.append(el("span",null,"Чистий прибуток"),el("b",null,sgn(net(r))),el("small",null,"маржа "+pct(margin(r))+" · ROI "+pct(roi(r))+" · "+fmt(net(r)/rr)+" ₴"))}
      else big.append(el("span",null,"Собівартість"),el("b",null,eur(c)),el("small",null,"≈ "+fmt(c/rr)+" ₴ · 1 € = "+uahPerEur(rr)+" ₴"+(r.r?" (курс зафіксовано)":" (НБУ сьогодні)")));
      res.replaceChildren(big,...rows);
    }
    drawSt();upd();
    /* нижня панель */
    const bar=el("div","mbar2");
    bar.append(btn("Зберегти","",()=>{
      if(!String(r.t||"").trim())r.t="Річ без назви";
      if(!r.r){r.r=rate();r.rd=RATE.date||RATE.d||today()}   /* курс фіксуємо один раз — на день внесення */
      if(+r.w>0){if(r.k==null||r.k==="")r.k=CFG.k;if(r.pk==null||r.pk==="")r.pk=CFG.pk}
      if(+r.p>0&&(stOf(r)==="wait"||stOf(r)==="bought")){r.st="sold";r.sd=r.sd||Date.now()}
      if(!(+r.p>0)&&sold(r)){alert("Вкажіть ціну продажу");soldSec.querySelector("input").focus();return}
      if(isNew){idx.push(r.id);saveIdx(r.id);recs.push(r)}
      if(newThumb){THUMB[r.id]=newThumb;store.set("mp_"+r.id,newThumb)}
      save(r);haptic();closeSheet();render()}));
    if(!isNew)bar.append(btn("🗑","d mdel",()=>{if(!confirm("Видалити «"+(r.t||"річ")+"»?"))return;
      gone.add(r.id);idx=idx.filter(i=>i!==r.id);recs=recs.filter(x=>x!==r);saveIdx(null,r.id);store.set("m_"+r.id,"");store.set("mp_"+r.id,"");delete THUMB[r.id];closeSheet();render()}));
    sheet.append(bar);
    if(opts.focusSale)setTimeout(()=>{soldSec.scrollIntoView({block:"center"});soldSec.querySelector("input").focus()},50);
    if(opts.photo)usePhoto(opts.photo);
    if(opts.photoUrl)imgOf(opts.photoUrl).then(img=>{newThumb=thumbOf(img);if(newThumb)setPh(newThumb)}).catch(()=>{});
  }

  /* налаштування */
  function cfgSheet(){
    openScreen("Налаштування",closeSheet);
    const f=(lab,key,unit)=>{const l=el("label","mf"),i=el("input");i.type="number";i.inputMode="decimal";i.step="any";i.value=CFG[key];
      i.oninput=()=>{if(i.value!==""&&+i.value>=0)CFG[key]=+i.value};const box=el("div","min");box.append(i,el("span","munit",unit));l.append(el("span",null,lab),box);return l};
    const s=el("div","msec");s.append(f("Тариф Віталія Вінниця → Європа","k","€/кг"),f("Запас на пакування","pk","г"),f("Цільовий ROI для підказки ціни","goal","%"),
      el("div","tags","Тариф і пакування записуються в кожну річ при збереженні, тож зміна не чіпає старі записи."),
      el("div","tags","Курс: "+(RATE.src==="nbu"?"НБУ"+(RATE.date?" на "+RATE.date:""):"з налаштувань трекера (НБУ недоступний)")+", 1 € = "+uahPerEur(rate())+" ₴"));
    sheet.append(s);
    const bar=el("div","mbar2");bar.append(btn("Зберегти","",()=>{saveCfg();closeSheet();render()}));sheet.append(bar);
  }

  /* додати з трекера: пошук по items.json (без запиту — речі зі статусом «Є» / фото) */
  async function trackerSheet(){
    openScreen("З трекера OLX",closeSheet);
    const inp=el("input");inp.placeholder="Пошук за назвою…";inp.type="search";
    const res=el("div","mlist mpad");sheet.append(inp,res);
    if(!olx){res.append(el("div","empty","Завантаження…"));try{olx=await (await fetch("items.json")).json()}catch(e){olx=[]}res.replaceChildren()}
    const statusOf=it=>{try{return localStorage.getItem("s_"+it.id)||""}catch(e){return""}};
    const show=()=>{const q=inp.value.trim().toLowerCase();res.replaceChildren();
      let l=olx.filter(i=>!recs.some(r=>r.oid===i.id));
      l=q.length>=2?l.filter(i=>(i.title||"").toLowerCase().includes(q)):l.filter(i=>["yes","photo","bought"].includes(statusOf(i)));
      if(!l.length){res.append(el("div","empty",q.length>=2?"Нічого не знайшов":"Почніть вводити назву"));return}
      l.slice(0,30).forEach(i=>{const rw=btn("","mrow");rw.className="mrow";
        const mid=el("div","mrb");mid.append(el("div","mrt",i.title||""),el("div","tags",(i.price||0)+" ₴"));
        rw.append(thumbEl({},"",i.photo||""),mid);
        rw.onclick=()=>{let w="";try{w=+localStorage.getItem("w_"+i.id)||""}catch(e){}
          openSheet(blank({oid:i.id,t:i.title||"",b:i.price||"",w,ws:w?"ai":"",img:i.photo||""}))};
        res.append(rw)})};
    inp.oninput=show;show();
  }

  /* ---------- список ---------- */
  function row(r){
    const b=el("button","mrow");b.type="button";b.onclick=()=>openSheet(r);
    const mid=el("div","mrb");
    mid.append(el("div","mrt",r.t||"—"));
    const k=stOf(r);
    mid.append(el("div","mst st-"+k,ST[k][0]+" "+ST[k][1]));
    mid.append(el("div","tags",sold(r)?"продано за "+eur0(+r.p)+" · ROI "+pct(roi(r)):(+r.w>0?fmt(+r.w)+" г · ":"")+"собів. "+eur(costEur(r))));
    const right=el("div","mrr");
    if(sold(r))right.append(el("b",net(r)>=0?"ok":"bad",sgn(net(r))),el("small",null,uah(net(r),true)));
    else right.append(el("b",null,eur0(goalPrice(r))),el("small",null,"ціна для +"+CFG.goal+"%"));
    const nx=NEXT[k];
    if(nx)right.append(btn(nx[1],(nx[0]==="paid"?"":"y ")+"msold",e=>{e.stopPropagation();
      if(nx[0]==="bought"){r.st="bought";save(r);haptic();render()}
      else if(nx[0]==="paid"){r.st="paid";r.pd=Date.now();save(r);haptic();render()}
      else openSheet(r,{focusSale:true})}));
    b.append(thumbEl(r),mid,right);if(off(r))b.classList.add("moff");return b;
  }

  function render(){
    if(mwrap.hidden)return;
    mwrap.replaceChildren();
    /* місяць ‹ › і налаштування */
    const [yy,mm]=month.split("-").map(Number);
    const shift=d=>{const x=new Date(yy,mm-1+d,1);month=x.getFullYear()+"-"+String(x.getMonth()+1).padStart(2,"0");render()};
    const nav=el("div","mnav");
    nav.append(btn("‹","g",()=>shift(-1)),el("div","mmon",MONTHS[mm-1]+" "+yy),btn("›","g",()=>shift(1)),btn("⚙️","g",cfgSheet));
    mwrap.append(nav);
    /* підсумок місяця */
    const inM=recs.filter(r=>sold(r)&&mOf(r)===month);
    const owed=recs.filter(r=>stOf(r)==="sold"),owedSum=owed.reduce((a,r)=>a+(+r.p||0)-(+r.f||0),0);
    const profit=inM.reduce((a,r)=>a+net(r),0),rev=inM.reduce((a,r)=>a+(+r.p||0),0),costM=inM.reduce((a,r)=>a+costEur(r),0);
    const open=recs.filter(r=>stOf(r)==="bought"),inv=open.reduce((a,r)=>a+costEur(r),0);
    const all=recs.filter(sold).reduce((a,r)=>a+net(r),0);
    const hero=el("div","mhero");
    hero.append(el("div","tags","Чистий прибуток за місяць"),el("div","mhv "+(profit>=0?"ok":"bad"),sgn(profit)),uahEl(profit,true),
      el("div","tags","Продано "+inM.length+" шт на "+eur0(rev)+" · ROI "+pct(costM?profit/costM:NaN)));
    if(owed.length)hero.append(el("div","tags mowed","🏷 Ще не прийшло: "+eur0(owedSum)+" ("+uah(owedSum)+") за "+owed.length+" шт"));
    const h2=el("div","mhero2");
    const kv=(a,b,u)=>{const x=el("div");x.append(el("div","tags",a),el("b",null,b),el("div","muah",u));return x};
    h2.append(kv("В обороті · "+open.length+" шт",eur0(inv),uah(inv)),kv("За весь час",sgn(all),uah(all,true)));
    hero.append(h2);mwrap.append(hero);
    /* додавання */
    const add=el("div","madd");
    add.append(btn("📷 Додати з фото","mprim",()=>picker(f=>openSheet(blank(),{photo:f}))));
    const sm=el("div","madd2");sm.append(btn("✍️ Вручну","g",()=>openSheet(blank())),btn("📋 З трекера","g",trackerSheet));
    add.append(sm);mwrap.append(add);
    /* з бота */
    const pd=pending();
    if(pd.length){const bx=el("div","mbox");bx.append(el("div","msect","Від бота (/vaga) · "+pd.length));
      pd.forEach(i=>{const rw=el("div","mrow");const src=i.ph?RAW+i.ph:"";
        const mid=el("div","mrb");mid.append(el("div","mrt",i.t||"Річ"),el("div","tags",i.g+" г"+(i.src==="ai"?" (оцінка)":"")+(i.b?" · "+i.b+" ₴":"")));
        const right=el("div","mrr");
        right.append(btn("Додати","",()=>openSheet(blank({bid:i.id,oid:i.oid||undefined,t:i.t||"",b:i.b||"",w:i.g,ws:i.src||"hand",bd:i.ts||Date.now()}),{photoUrl:src||null})),
          btn("✕","g",()=>{skip=[i.id,...skip].slice(0,200);store.set("m_skip",JSON.stringify(skip));render()}));
        rw.append(thumbEl({},"",src),mid,right);bx.append(rw)});
      mwrap.append(bx)}
    /* фільтр + список */
    const seg=el("div","mseg");
    const GRP={open:r=>["wait","bought","sold"].includes(stOf(r)),done:r=>stOf(r)==="paid",off:r=>["fail","pause"].includes(stOf(r)),all:()=>true};
    for(const [k,n] of [["open","Активні"],["done","Гроші прийшли"],["off","Пауза / ✖"],["all","Усі"]])
      seg.append(btn(n+" "+recs.filter(GRP[k]).length,filt===k?"on":"",()=>{filt=k;render()}));
    mwrap.append(seg);
    /* очікуваний баланс вкладки: продані — фактично; непродані — за ціною продажу, а якщо її ще немає — за ціною для +goal%.
       «Не відбулось» — 0. Пауза рахується тут, але не в загальному активі зверху. */
    {const inTab=recs.filter(GRP[filt]||GRP.open).filter(r=>stOf(r)!=="fail");
      const expRev=r=>sold(r)||+r.p>0?(+r.p||0)-(+r.f||0):goalPrice(r)-(+r.f||0);
      const rev=inTab.reduce((a,r)=>a+expRev(r),0),prof=inTab.reduce((a,r)=>a+expRev(r)-costEur(r),0);
      const guess=inTab.filter(r=>!sold(r)&&!(+r.p>0)).length,paused=inTab.filter(r=>off(r)).length;
      const bx=el("div","mexp");
      bx.append(el("div","tags","Очікуваний баланс"),el("div","mev "+(prof>=0?"ok":"bad"),sgn(prof)),uahEl(prof,true),
        el("div","tags","Отримаєте "+eur0(rev)+" ("+uah(rev)+") за "+inTab.length+" шт"+(guess?" · "+guess+" шт за ціною для +"+CFG.goal+"%":"")));
      if(paused)bx.append(el("div","tags mowed","Враховано "+paused+" шт на паузі / в очікуванні — у загальний актив не входять"));
      if(inTab.length)mwrap.append(bx)}
    const list=recs.filter(GRP[filt]||GRP.open).sort((a,b)=>(b.sd||b.bd||0)-(a.sd||a.bd||0));
    const l=el("div","mlist");
    l.append(...(list.length?list.map(row):[el("div","empty",recs.length?"Тут порожньо":"Записів ще немає. Натисніть «📷 Додати з фото».")]));
    mwrap.append(l);
    /* статистика — згорнута */
    const months=[];for(let i=5;i>=0;i--){const d=new Date(yy,mm-1-i,1);months.push(d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0"))}
    const pm=months.map(m=>recs.filter(r=>sold(r)&&mOf(r)===m).reduce((a,r)=>a+net(r),0));
    const st=el("details","mmore mstats");st.open=showStats;st.ontoggle=()=>{showStats=st.open};
    st.append(el("summary",null,"Статистика"));
    const mx=Math.max(...pm.map(Math.abs),1),ch=el("div","mchart");
    months.forEach((m,i)=>{const col=el("div","mcol");const bar=el("div","mbr"+(pm[i]<0?" neg":""));bar.style.height=Math.max(2,Math.abs(pm[i])/mx*60)+"px";
      col.append(el("div","tags",fmt(pm[i])),bar,el("div","tags",MONTHS[+m.slice(5)-1].slice(0,3)));ch.append(col)});
    st.append(ch);
    if(typeof brandByTitle==="function"){
      const by={};recs.filter(sold).forEach(r=>{const b=brandByTitle(r.t||"")||"";if(!b)return;(by[b]=by[b]||{n:0,p:0,c:0});by[b].n++;by[b].p+=net(r);by[b].c+=costEur(r)});
      const top=Object.entries(by).sort((a,b)=>b[1].p-a[1].p).slice(0,5);
      if(top.length){st.append(el("div","msect","Найприбутковіші бренди"));
        top.forEach(([id,v])=>{const nm=((typeof BRANDS!=="undefined"&&BRANDS.find(x=>x.id===id))||{}).name||id;
          const x=el("div","mkv");x.append(el("span",null,nm+" · "+v.n+" шт"),el("b",null,sgn(v.p)+" · ROI "+pct(v.c?v.p/v.c:NaN)));st.append(x)})}}
    mwrap.append(st);
  }

  const css=document.createElement("style");
  css.textContent=`
#money{padding-bottom:30px}
#money .btn,.msheet .btn{min-height:42px}
.mnav{display:flex;gap:6px;align-items:center;margin:2px 0 10px}.mnav .btn{flex:none;width:42px;padding:0;font-size:18px}
.mmon{flex:1;text-align:center;font-weight:800;font-size:16px;text-transform:capitalize}
.mhero{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:12px 14px;margin-bottom:10px}
.mhv{font-size:30px;font-weight:800;margin:2px 0}#money .ok,.msheet .ok{color:var(--st-yes)}#money .bad,.msheet .bad{color:var(--st-no)}
.mhero2{display:grid;grid-template-columns:1fr 1fr;gap:8px;border-top:1px solid var(--line);margin-top:10px;padding-top:10px}
.madd{display:grid;gap:8px;margin-bottom:12px}.madd .mprim{font-size:16px;min-height:50px}.madd2{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.mbox{background:var(--surface);border:1px solid var(--st-wait);border-radius:14px;padding:8px 10px;margin-bottom:12px}
.msect{font-size:12px;font-weight:800;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;margin:2px 0 4px}
.mseg{display:grid;grid-template-columns:repeat(4,1fr);background:var(--surface);border-radius:12px;padding:3px;gap:3px;margin-bottom:8px}
.mseg .btn{min-height:36px!important;background:transparent;border:0;color:var(--muted);font-size:12px;padding:4px;white-space:normal;line-height:1.15}.mseg .btn.on{background:var(--accent);color:var(--accent-fg)}
.mlist{display:grid;gap:8px}.mpad{margin-top:10px}
.mrow{display:flex;gap:10px;align-items:center;width:100%;text-align:left;background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:8px;color:var(--fg);font:inherit;cursor:pointer}
.mbox .mrow{background:transparent;border:0;padding:6px 0;cursor:default}
.mth{flex:none;width:56px;height:56px;border-radius:10px;background:var(--surface2);display:grid;place-items:center;font-size:24px;overflow:hidden}
.mth img{width:100%;height:100%;object-fit:cover}.mth.big{width:96px;height:96px;font-size:36px;cursor:pointer}
.mrb{flex:1;min-width:0}.mrt{font-weight:700;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mrr{flex:none;display:flex;flex-direction:column;align-items:flex-end;gap:4px;text-align:right}.mrr b{font-size:15px}.mrr small{font-size:10px;color:var(--muted)}
.mrr .btn{min-height:32px!important;padding:4px 10px;font-size:12px}
.mbox .mrr{flex-direction:row}
.mmore{background:var(--surface);border-radius:12px;margin:12px 0 0;padding:0 12px}.mmore summary{padding:12px 0;font-weight:700;cursor:pointer}
.mmore[open]{padding-bottom:12px}.msec .mmore{background:transparent;padding:0;margin:0}.msec .mmore summary{padding:4px 0;font-size:13px;color:var(--muted);font-weight:600}
.mchart{display:flex;gap:6px;align-items:flex-end;margin:0 0 12px}
.mcol{flex:1;display:flex;flex-direction:column;align-items:center;gap:3px}.mbr{width:70%;background:var(--st-yes);border-radius:4px 4px 0 0}.mbr.neg{background:var(--st-no)}
.mstat{display:flex;flex-wrap:wrap;gap:6px;margin:-4px 0 12px}.mstat .chip{min-height:36px!important}.mstat .chip.on{background:var(--accent);border-color:var(--accent);color:var(--accent-fg)}
.mst{font-size:11px;font-weight:700;margin:1px 0}.st-wait{color:var(--muted)}.st-bought{color:var(--st-reply)}.st-sold{color:var(--st-wait)}.st-paid{color:var(--st-yes)}.st-fail{color:var(--st-no)}.st-pause{color:var(--muted)}
.mrow.moff{opacity:.55}.mowed{color:var(--st-wait)!important;margin-top:2px}
.mexp{background:var(--surface);border:1px dashed var(--line);border-radius:12px;padding:8px 12px;margin-bottom:8px}.mev{font-size:20px;font-weight:800}
.muah{font-size:13px;font-weight:600;color:var(--muted);margin-top:-2px}.mhero .muah{margin-bottom:4px}
.mkv{display:flex;justify-content:space-between;gap:8px;font-size:13px;padding:3px 0}
body.msheet-on{overflow:hidden}
.msheet{position:fixed;inset:0;z-index:50;background:var(--bg);overflow-y:auto;padding:10px 14px 90px;-webkit-overflow-scrolling:touch}
.msheet[hidden]{display:none}
.mhead{display:flex;align-items:center;gap:10px;margin-bottom:12px}.mhead .mx{width:42px;flex:none;padding:0}.mtitle{font-weight:800;font-size:17px}
.mtopbox{display:flex;gap:12px;align-items:flex-start;margin-bottom:8px}.minfo{flex:1;min-width:0;display:grid;gap:6px}
.mwrow,.min{display:flex;align-items:center;gap:6px}.munit{flex:none;color:var(--muted);font-weight:700;min-width:30px}
.msheet input{font-size:16px;padding:10px}
.mwide{width:100%;margin-bottom:12px}
.msec{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:10px 12px;margin-bottom:10px;display:grid;gap:8px}
.mf{display:grid;grid-template-columns:1fr 140px;align-items:center;gap:8px;font-size:13px;font-weight:600;color:var(--fg)}
.mf[hidden]{display:none}
.mship{font-weight:700;font-size:14px}
.mres2{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:12px;display:grid;gap:4px;margin-bottom:10px}
.mres2>div{display:flex;justify-content:space-between;gap:8px;font-size:13px}
.mres2 .mbig{display:grid;gap:0;margin-bottom:6px}.mbig span{font-size:12px;color:var(--muted)}.mbig b{font-size:26px}.mbig small{color:var(--muted)}
.mbig.ok b{color:var(--st-yes)}.mbig.bad b{color:var(--st-no)}
.mbar2{position:fixed;left:0;right:0;bottom:0;display:flex;gap:8px;padding:10px 14px calc(10px + env(safe-area-inset-bottom));background:var(--bg);border-top:1px solid var(--line)}
.mbar2 .btn{flex:1;min-height:48px;font-size:16px}.mbar2 .mdel{flex:none;width:56px}
`;
  document.head.append(css);
})();
