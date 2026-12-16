/* money.js — вкладка «Гроші»: облік покупок (OLX + доставка), продажів на Vinted, чистого прибутку,
   підсумків за місяць і «вкладено / в обороті». Окремий модуль, як vinted.js; в index.html лише <script src="money.js">.
   Дані: Telegram CloudStorage через спільний store (localStorage поза Telegram).
   Ключі: "m_idx" — JSON-масив id записів; "m_<id>" — JSON запису; "m_cfg" — налаштування (тариф €/кг, пакування, цільова маржа).
   Поля запису: t назва; b купівля ₴; d доставка НП ₴; o інше ₴ (пакети, бирки…); w вага речі, г; ws звідки вага
   (scale — з ваг на фото, ai — оцінка Gemini, hand — вручну); pk запас на пакування, г; k тариф доставки в Італію, €/кг;
   s доставка в Італію, € (лише для старих записів без ваги); p продаж €; f комісії €; r курс € за 1 ₴ на день покупки;
   rd дата курсу; st bought/sold; bd/sd дати купівлі/продажу.
   Курс ₴→€ — офіційний курс НБУ на сьогодні (кешується на день), фіксується в записі при першому збереженні,
   щоб старі записи не «пливли». Фото не зберігається: з нього лише читається вага. */
(function(){
  const $=id=>document.getElementById(id);
  const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
  const fmt=(n,d)=>(Math.round(n*(d?10:1))/(d?10:1)).toLocaleString("uk-UA",d?{minimumFractionDigits:1,maximumFractionDigits:1}:{});
  const eur=n=>(n<0?"−":"")+fmt(Math.abs(n),1)+" €";
  const pct=n=>isFinite(n)?(n<0?"−":"")+fmt(Math.abs(n*100))+"%":"—";
  let recs=[],idx=[],loaded=false,filt="all",month=new Date().toISOString().slice(0,7),olx=null;

  /* налаштування: тариф Віталія €/кг, запас на пакування, цільова маржа (для підказки ціни) */
  const CFG={k:(typeof PRICE_CFG!=="undefined"&&PRICE_CFG.eurPerKg)||11.5,pk:(typeof PRICE_CFG!=="undefined"&&PRICE_CFG.safetyG)||150,goal:30};
  const saveCfg=()=>store.set("m_cfg",JSON.stringify(CFG));

  /* курс НБУ: € за 1 ₴. Кеш на день у localStorage; запасний варіант — курс з rules.js */
  const fbRate=()=>{try{const c=PRICE_CFG;const v=c.uahPerEur?1/c.uahPerEur:c.eurPerUsd/c.uahPerUsd;return v>0?v:0.0203}catch(e){return 0.0203}};
  let RATE={v:fbRate(),d:"",src:"rules"};
  try{const c=JSON.parse(localStorage.getItem("m_rate")||"null");if(c&&c.v>0)RATE=c}catch(e){}
  const today=()=>new Date().toISOString().slice(0,10);
  async function loadRate(){
    if(RATE.src==="nbu"&&RATE.d===today())return;
    try{
      const r=await fetch("https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?valcode=EUR&json");
      const j=await r.json();const uah=j&&j[0]&&+j[0].rate;
      if(uah>0){RATE={v:1/uah,d:today(),src:"nbu",date:j[0].exchangedate||""};try{localStorage.setItem("m_rate",JSON.stringify(RATE))}catch(e){}}
    }catch(e){}
    render();
  }
  const rate=()=>RATE.v;
  const uahPerEur=v=>fmt(1/v,1);

  /* розрахунки (усе в €) */
  const kOf=r=>r.k!=null&&r.k!==""?+r.k:CFG.k;
  const pkOf=r=>r.pk!=null&&r.pk!==""?+r.pk:CFG.pk;
  const shipEur=r=>+r.w>0?((+r.w+pkOf(r))/1000)*kOf(r):(+r.s||0);   /* (вага + пакування) × тариф */
  const uahSum=r=>(+r.b||0)+(+r.d||0)+(+r.o||0);
  const rOf=r=>r.r||rate();
  const costEur=r=>uahSum(r)*rOf(r)+shipEur(r);                       /* собівартість: купівля + НП + інше + доставка в Італію */
  const net=r=>(+r.p||0)-(+r.f||0)-costEur(r);                         /* чистий прибуток */
  const margin=r=>+r.p>0?net(r)/(+r.p):NaN;                            /* маржа: прибуток / ціна продажу */
  const roi=r=>costEur(r)>0?net(r)/costEur(r):NaN;                     /* ROI: прибуток / вкладено */
  const breakEven=r=>costEur(r)+(+r.f||0);                             /* ціна «в нуль» */
  const goalPrice=r=>costEur(r)*(1+CFG.goal/100)+(+r.f||0);            /* ціна для цільового ROI */
  const sold=r=>r.st==="sold";
  const mOf=r=>(r.sd?new Date(r.sd):new Date()).toISOString().slice(0,7);

  /* зберігання */
  const save=r=>{store.set("m_"+r.id,JSON.stringify(r))};
  const saveIdx=()=>store.set("m_idx",JSON.stringify(idx));
  function parse(s){try{const o=JSON.parse(s);return o&&o.id?o:null}catch(e){return null}}
  /* записи з фото-бота (/vaga): money.json у гілці photo-drafts. Відхилені — у CloudStorage "m_skip" */
  let inbox=[],skip=[];
  async function loadInbox(){
    const API="https://api.github.com/repos/gangbas01/olx-tracker/contents/money.json?ref=photo-drafts";
    let d=null;
    try{const r=await fetch(API,{headers:{Accept:"application/vnd.github.raw+json"}});if(r.ok)d=await r.json()}catch(e){}
    if(!d)try{const r=await fetch("https://raw.githubusercontent.com/gangbas01/olx-tracker/photo-drafts/money.json?"+Date.now());if(r.ok)d=await r.json()}catch(e){}
    inbox=(d&&d.items)||[];render();
  }
  const pending=()=>inbox.filter(i=>!skip.includes(i.id)&&!recs.some(r=>r.bid===i.id));
  async function load(){
    loaded=true;
    const a=await store.getAll(["m_idx","m_cfg","m_skip"]);
    try{skip=JSON.parse(a.m_skip||"[]")}catch(e){skip=[]}
    try{idx=JSON.parse(a.m_idx||"[]")}catch(e){idx=[]}
    try{Object.assign(CFG,JSON.parse(a.m_cfg||"{}"))}catch(e){}
    const m=await store.getAll(idx.map(i=>"m_"+i));
    recs=idx.map(i=>parse(m["m_"+i])).filter(Boolean);
    render();loadRate();loadInbox();
  }

  /* фото → вага через Gemini (той самий ключ, що й для описів). Якщо на фото ваги — читає число з табло,
     якщо ні — оцінює вагу речі за типом і матеріалом. */
  function shrink(file){return new Promise((res,rej)=>{
    const img=new Image(),u=URL.createObjectURL(file);
    img.onload=()=>{const s=Math.min(1,1280/Math.max(img.width,img.height));const c=document.createElement("canvas");
      c.width=Math.round(img.width*s);c.height=Math.round(img.height*s);c.getContext("2d").drawImage(img,0,0,c.width,c.height);
      URL.revokeObjectURL(u);res(c.toDataURL("image/jpeg",0.85).split(",")[1])};
    img.onerror=()=>{URL.revokeObjectURL(u);rej(new Error("не вдалося відкрити фото"))};img.src=u})}
  async function weightFromPhoto(file){
    const key=typeof gemKey==="function"?gemKey():"";
    if(!key)throw new Error("немає ключа Gemini (вкладка фільтрів)");
    const b64=await shrink(file);
    const prompt="Sulla foto c'è un capo di abbigliamento o un accessorio, forse appoggiato su una bilancia. "
      +"Se si vede il display di una bilancia, leggi il numero mostrato e convertilo in grammi (se è in kg moltiplica per 1000). "
      +"Se la bilancia non c'è, stima il peso del capo in grammi in base a tipo, taglia e materiale. "
      +"Rispondi solo con JSON, senza altro testo: {\"grams\":numero intero,\"source\":\"scale\" oppure \"estimate\",\"item\":\"nome breve del capo in ucraino, con la marca se visibile\"}";
    const txt=await gemCall(key,[{text:prompt},{inline_data:{mime_type:"image/jpeg",data:b64}}]);
    let o=null;try{o=JSON.parse((/\{[\s\S]*\}/.exec(txt)||[""])[0])}catch(e){}
    if(!o){const m=/(\d{2,5})/.exec(txt);if(m)o={grams:+m[1],source:"estimate"}}
    if(!o||!(+o.grams>0))throw new Error("не вдалося визначити вагу");
    return {g:Math.round(+o.grams),src:o.source==="scale"?"scale":"ai",item:String(o.item||"").slice(0,80)};
  }

  /* перемикач: третя кнопка в рядку режимів (створює vinted.js; якщо його немає — свій рядок) */
  let modes=document.querySelector(".modes");
  const wrap=document.querySelector(".wrap");
  if(!modes){modes=el("div","modes");wrap.parentNode.insertBefore(modes,wrap)}
  const bM=el("button","mode","Гроші");bM.type="button";modes.append(bM);
  const mwrap=el("div","wrap");mwrap.id="money";mwrap.hidden=true;wrap.parentNode.insertBefore(mwrap,wrap.nextSibling);
  const others=[...modes.querySelectorAll("button.mode")].filter(b=>b!==bM);
  let wasQueue=null;
  function enter(){
    if(!mwrap.hidden)return;
    const oq=$("queue"),vq=$("vqueue");
    wasQueue=oq?oq.hidden:true;
    wrap.hidden=true;const vw=$("vinted");if(vw)vw.hidden=true;
    if(oq)oq.hidden=true;if(vq)vq.hidden=true;
    others.forEach(b=>b.classList.remove("on"));bM.classList.add("on");
    mwrap.hidden=false;if(!loaded)load();else render();
  }
  bM.onclick=enter;
  /* відкрити одразу «Гроші»: ?tab=money (кнопка в чаті бота) або t.me/<бот>?startapp=money */
  const sp=(typeof tg!=="undefined"&&tg&&tg.initDataUnsafe&&tg.initDataUnsafe.start_param)||"";
  if(new URLSearchParams(location.search).get("tab")==="money"||sp==="money")setTimeout(enter,0);
  others.forEach((b,i)=>b.addEventListener("click",()=>{
    if(mwrap.hidden)return;
    mwrap.hidden=true;bM.classList.remove("on");
    const oq=$("queue");
    /* vinted.js (mode) сам показує/ховає свої блоки; нам лишається повернути чергу OLX */
    if(oq){if(i===0)oq.hidden=wasQueue;else oq.dataset.was=String(wasQueue)}
  }));

  /* форма */
  const field=(lab,key,r,ph,type,upd)=>{const l=el("label",null,lab),i=el("input");i.type=type||"number";if(!type)i.inputMode="decimal";i.step="any";
    i.placeholder=ph||"";i.value=r[key]!=null&&r[key]!==""?r[key]:"";
    i.oninput=()=>{r[key]=type==="text"?i.value:(i.value===""?"":+i.value);if(upd)upd()};l.append(i);l._i=i;return l};
  function form(r,isNew){
    const d=el("div","mform");
    const calc=el("div","mcalc wide");
    const upd=()=>{
      const rr=rOf(r),c=costEur(r),sh=shipEur(r);
      const lines=[
        ["Курс",(r.r?"зафіксовано ":"НБУ сьогодні ")+"1 € = "+uahPerEur(rr)+" ₴"],
        ["Гривні (OLX + НП + інше) → €",fmt(uahSum(r))+" ₴ = "+eur(uahSum(r)*rr)],
        ["Вінниця → Європа",+r.w>0?"("+fmt(+r.w)+" + "+fmt(pkOf(r))+" г) × "+fmt(kOf(r),1)+" €/кг = "+eur(sh):eur(sh)],
        ["Собівартість",eur(c)+" · "+fmt(c/rr)+" ₴"],
        ["Ціна в нуль",eur(breakEven(r))],
        ["Ціна для +"+CFG.goal+"%",eur(goalPrice(r))]];
      if(+r.p>0)lines.push(["Чистий прибуток",(net(r)>=0?"+":"")+eur(net(r))+" · "+fmt(net(r)/rr)+" ₴"],["Маржа / ROI",pct(margin(r))+" / "+pct(roi(r))]);
      calc.replaceChildren(...lines.map(([a,b])=>{const x=el("div");x.append(el("span",null,a),el("b",null,b));return x}));
    };
    const t=field("Назва","t",r,"куртка …","text");t.classList.add("wide");
    /* вага: фото → Gemini, або вручну */
    const wbox=el("div","mweight wide");
    const wf=field("Вага речі, г","w",r,"г",null,()=>{r.ws="hand";wnote.textContent=wtext();upd()});
    const wnote=el("div","tags");
    const wtext=()=>!(+r.w>0)?"Без ваги — доставку можна вписати вручну нижче":
      (r.ws==="scale"?"Вага з ваг на фото":r.ws==="ai"?"Оцінка за фото, перевірте":"Вага вручну")+" · + "+fmt(pkOf(r))+" г на пакування";
    wnote.textContent=wtext();
    const fi=el("input");fi.type="file";fi.accept="image/*";fi.hidden=true;
    const pb=el("button","btn g","📷 Вага з фото");pb.type="button";pb.onclick=()=>fi.click();
    fi.onchange=async()=>{const f=fi.files&&fi.files[0];if(!f)return;fi.value="";
      pb.disabled=true;pb.textContent="Читаю фото…";
      try{const o=await weightFromPhoto(f);r.w=o.g;r.ws=o.src;wf._i.value=o.g;
        if(!String(r.t||"").trim()&&o.item){r.t=o.item;t._i.value=o.item}
        wnote.textContent=wtext();upd()}
      catch(e){wnote.textContent="Не вийшло: "+e.message+". Впишіть вагу вручну."}
      finally{pb.disabled=false;pb.textContent="📷 Вага з фото"}};
    wbox.append(wf,el("div","act"),wnote,fi);wbox.children[1].append(pb);
    d.append(t,wbox,
      field("Купівля на OLX, ₴","b",r,"₴",null,upd),field("Нова пошта Овруч → Вінниця, ₴","d",r,"₴",null,upd),
      field("Інше (пакети, бирки…), ₴","o",r,"₴",null,upd),field("Тариф Вінниця → Європа, €/кг","k",r,String(CFG.k),null,upd));
    if(!(+r.w>0))d.append(field("Вінниця → Європа вручну, € (якщо без ваги)","s",r,"€",null,upd));
    d.append(field("Ціна продажу на Vinted, €","p",r,"€",null,upd),field("Комісії / оплата, €","f",r,"€ (0 — якщо немає)",null,upd),calc);
    upd();
    const row=el("div","act wide");
    const btn=(x,cls,fn)=>{const b=el("button","btn "+cls,x);b.type="button";b.onclick=fn;row.append(b)};
    btn("Зберегти","",()=>{
      if(!String(r.t||"").trim()){r.t="Річ без назви"}
      if(!r.r){r.r=rate();r.rd=RATE.date||RATE.d||today()}   /* курс фіксуємо один раз — на день внесення */
      if(+r.w>0){if(r.k==null||r.k==="")r.k=CFG.k;if(r.pk==null)r.pk=CFG.pk}
      if(+r.p>0&&!sold(r)){r.st="sold";r.sd=r.sd||Date.now()}  /* вписали ціну продажу — річ продана */
      if(isNew){idx.push(r.id);saveIdx();recs.push(r)}
      save(r);editing=null;render()});
    btn("Скасувати","g",()=>{editing=null;load()});
    if(!isNew)btn("Видалити","d",()=>{if(!confirm("Видалити запис?"))return;
      idx=idx.filter(i=>i!==r.id);recs=recs.filter(x=>x!==r);saveIdx();store.set("m_"+r.id,"");editing=null;render()});
    d.append(row);return d;
  }
  let editing=null,showCfg=false;
  const blank=o=>Object.assign({id:"x"+Date.now().toString(36),t:"",b:"",d:(typeof PRICE_CFG!=="undefined"&&PRICE_CFG.npUah)||"",o:"",w:"",ws:"",s:"",p:"",f:0,st:"bought",bd:Date.now(),sd:0},o||{});

  /* налаштування */
  function cfgForm(){
    const d=el("div","mform");
    const f=(lab,key)=>{const l=el("label",null,lab),i=el("input");i.type="number";i.inputMode="decimal";i.step="any";i.value=CFG[key];
      i.oninput=()=>{if(i.value!==""&&+i.value>=0)CFG[key]=+i.value};l.append(i);return l};
    d.append(f("Тариф Віталія Вінниця → Європа, €/кг","k"),f("Запас на пакування, г","pk"),f("Цільовий ROI, %","goal"));
    const n=el("div","tags wide","Тариф і пакування записуються в кожну річ при збереженні, тож зміна не чіпає старі записи.");
    const row=el("div","act wide"),s=el("button","btn","Зберегти");s.type="button";s.onclick=()=>{saveCfg();showCfg=false;render()};row.append(s);
    d.append(n,row);return d;
  }

  /* додати з трекера: пошук по items.json */
  async function pickFromTracker(box){
    if(!olx){try{olx=await (await fetch("items.json")).json()}catch(e){olx=[]}}
    const inp=el("input");inp.placeholder="Пошук у трекері за назвою…";
    const res=el("div","mres");
    inp.oninput=()=>{const q=inp.value.trim().toLowerCase();res.replaceChildren();if(q.length<2)return;
      olx.filter(i=>(i.title||"").toLowerCase().includes(q)&&!recs.some(r=>r.oid===i.id)).slice(0,8).forEach(i=>{
        const b=el("button","btn g",(i.title||"").slice(0,48)+" · "+(i.price||0)+" ₴");b.type="button";
        b.onclick=()=>{let w="";try{w=+localStorage.getItem("w_"+i.id)||""}catch(e){}
          editing=blank({oid:i.id,t:i.title||"",b:i.price||"",w,ws:w?"ai":""});render()};
        res.append(b)})};
    box.replaceChildren(inp,res);inp.focus();
  }

  function card(r){
    const c=el("div","card mcard");c.style.setProperty("--c",sold(r)?(net(r)>=0?"var(--st-yes)":"var(--st-no)"):"var(--st-wait)");
    const b=el("div","b");
    b.append(el("div","t",r.t||"—"));
    b.append(el("div","tags","Собівартість: "+eur(costEur(r))+" ("+fmt(uahSum(r))+" ₴ + до Європи "+eur(shipEur(r))+(+r.w>0?", "+fmt(+r.w)+" г":"")+")"));
    if(sold(r)){b.append(el("div","tags","Продано: "+eur(+r.p)+(r.f?" · комісії "+eur(+r.f):"")+" · маржа "+pct(margin(r))+" · ROI "+pct(roi(r))));
      b.append(el("div","price",(net(r)>=0?"+":"")+eur(net(r))))}
    else{b.append(el("div","tags","В нуль: "+eur(breakEven(r))+" · для +"+CFG.goal+"%: "+eur(goalPrice(r))));b.append(el("div","price","В обороті"))}
    const act=el("div","act"),e=el("button","btn g","Змінити");e.type="button";e.onclick=()=>{editing=r;render()};act.append(e);
    if(!sold(r)){const s=el("button","btn y","Продано");s.type="button";s.onclick=()=>{editing=Object.assign(r,{st:"sold",sd:Date.now()});render()};act.append(s)}
    b.append(act);c.append(b);return c;
  }

  function render(){
    if(mwrap.hidden)return;
    mwrap.replaceChildren();
    /* підсумки */
    const inM=recs.filter(r=>sold(r)&&mOf(r)===month);
    const profit=inM.reduce((a,r)=>a+net(r),0),rev=inM.reduce((a,r)=>a+(+r.p||0),0),costM=inM.reduce((a,r)=>a+costEur(r),0);
    const open=recs.filter(r=>!sold(r)),inv=open.reduce((a,r)=>a+costEur(r),0);
    const all=recs.filter(sold).reduce((a,r)=>a+net(r),0);
    const bar=el("div","msum");
    const tile=(l,v,cls)=>{const t=el("div","mtile");t.append(el("div","tags",l),el("div","price"+(cls?" "+cls:""),v));return t};
    const mi=el("input");mi.type="month";mi.value=month;mi.onchange=()=>{if(mi.value){month=mi.value;render()}};
    const mlab=el("label",null,"Місяць");mlab.append(mi);
    bar.append(mlab,
      tile("Чистий прибуток за місяць",(profit>=0?"+":"")+eur(profit),profit>=0?"ok":"bad"),
      tile("Виручка за місяць",eur(rev)+" · "+inM.length+" шт"),
      tile("Маржа / ROI за місяць",pct(rev?profit/rev:NaN)+" / "+pct(costM?profit/costM:NaN)),
      tile("В обороті (вкладено)",eur(inv)+" · "+open.length+" шт"),
      tile("Прибуток за весь час",(all>=0?"+":"")+eur(all)));
    mwrap.append(bar);
    /* прибуток по місяцях (останні 6) і найкращі бренди */
    const months=[];for(let i=5;i>=0;i--){const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-i);months.push(d.toISOString().slice(0,7))}
    const pm=months.map(m=>recs.filter(r=>sold(r)&&mOf(r)===m).reduce((a,r)=>a+net(r),0));
    if(pm.some(v=>v)){
      const mx=Math.max(...pm.map(Math.abs),1),ch=el("div","mchart");
      months.forEach((m,i)=>{const col=el("div","mcol");const bar=el("div","mbar"+(pm[i]<0?" neg":""));bar.style.height=Math.max(2,Math.abs(pm[i])/mx*60)+"px";
        bar.title=eur(pm[i]);col.append(el("div","tags",fmt(pm[i])),bar,el("div","tags",m.slice(5)+"."+m.slice(2,4)));ch.append(col)});
      mwrap.append(ch)}
    if(typeof brandByTitle==="function"){
      const by={};recs.filter(sold).forEach(r=>{const b=brandByTitle(r.t||"")||"";if(!b)return;(by[b]=by[b]||{n:0,p:0,c:0});by[b].n++;by[b].p+=net(r);by[b].c+=costEur(r)});
      const top=Object.entries(by).sort((a,b)=>b[1].p-a[1].p).slice(0,5);
      if(top.length){const bx=el("div","mtile mtop");bx.append(el("div","tags","Найприбутковіші бренди"));
        top.forEach(([id,v])=>{const nm=((typeof BRANDS!=="undefined"&&BRANDS.find(x=>x.id===id))||{}).name||id;
          const x=el("div");x.append(el("span",null,nm+" · "+v.n+" шт"),el("b",null,(v.p>=0?"+":"")+eur(v.p)+" · ROI "+pct(v.c?v.p/v.c:NaN)));bx.append(x)});
        mwrap.append(bx)}}
    /* курс і налаштування */
    const info=el("div","tags mrate","Курс "+(RATE.src==="nbu"?"НБУ"+(RATE.date?" на "+RATE.date:""):"з налаштувань (НБУ недоступний)")
      +": 1 € = "+uahPerEur(rate())+" ₴ · Вінниця → Європа "+fmt(CFG.k,1)+" €/кг + "+fmt(CFG.pk)+" г");
    mwrap.append(info);
    /* додавання */
    const add=el("div","act");
    const nb=el("button","btn","+ Нова річ");nb.type="button";
    nb.onclick=()=>{editing=blank();render()};
    const tb=el("button","btn g","З трекера");tb.type="button";
    const pick=el("div");tb.onclick=()=>pickFromTracker(pick);
    const sb=el("button","btn g","⚙️");sb.type="button";sb.title="Налаштування";sb.onclick=()=>{showCfg=!showCfg;render()};
    add.append(nb,tb,sb);mwrap.append(add,pick);
    if(showCfg)mwrap.append(cfgForm());
    const pd=pending();
    if(pd.length){const bx=el("div","mtile mtop");bx.append(el("div","tags","З бота (/vaga): "+pd.length));
      pd.forEach(i=>{const x=el("div"),act=el("span","mact");
        x.append(el("span",null,(i.t||"Річ")+" · "+i.g+" г"+(i.src==="ai"?" (оцінка)":"")+(i.b?" · "+i.b+" ₴":"")));
        const ad=el("button","btn","Додати");ad.type="button";
        ad.onclick=()=>{editing=blank({bid:i.id,oid:i.oid||undefined,t:i.t||"",b:i.b||"",w:i.g,ws:i.src||"hand",bd:i.ts||Date.now()});render()};
        const no=el("button","btn g","✕");no.type="button";no.title="Прибрати";
        no.onclick=()=>{skip=[i.id,...skip].slice(0,200);store.set("m_skip",JSON.stringify(skip));render()};
        act.append(ad,no);x.append(act);bx.append(x)});
      mwrap.append(bx)}
    if(editing){const isNew=!recs.includes(editing);mwrap.append(form(editing,isNew))}
    /* фільтри + список */
    const ch=el("div","chips");
    for(const [k,n] of [["all","Усі"],["open","В обороті"],["sold","Продані"]]){
      const x=el("button","chip");x.type="button";x.setAttribute("aria-pressed",String(filt===k));
      x.append(n+" ",el("b",null,String(k==="all"?recs.length:k==="open"?open.length:recs.length-open.length)));
      x.onclick=()=>{filt=k;render()};ch.append(x)}
    mwrap.append(ch);
    const list=recs.filter(r=>filt==="all"||(filt==="sold")===sold(r)).sort((a,b)=>(b.sd||b.bd||0)-(a.sd||a.bd||0));
    const g=el("div","grid");g.append(...(list.length?list.map(card):[el("div","empty","Записів ще немає. Додайте першу річ.")]));
    mwrap.append(g);
  }

  const css=document.createElement("style");
  css.textContent=".mform{display:grid;grid-template-columns:1fr 1fr;gap:8px;background:var(--surface);border-radius:12px;padding:12px;margin:10px 0}.mform .wide{grid-column:1/-1}"
   +".msum{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:4px 0 10px}.mtile{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:9px 11px}"
   +".msum label{grid-column:1/-1}.mres{display:grid;gap:6px;margin:6px 0}.mres .btn{text-align:left}.mwrap .act{margin:8px 0}"
   +".mtile .ok{color:var(--st-yes)}.mtile .bad{color:var(--st-no)}"
   +".mweight{display:grid;grid-template-columns:1fr auto;gap:6px 8px;align-items:end}.mweight .act{margin:0}.mweight .tags{grid-column:1/-1}"
   +".mcalc{display:grid;gap:3px;border-top:1px solid var(--line);padding-top:8px}.mcalc div,.mtop div{display:flex;justify-content:space-between;gap:8px}"
   +".mchart{display:flex;gap:6px;align-items:flex-end;margin:0 0 10px;padding:8px 10px;background:var(--surface);border:1px solid var(--line);border-radius:12px}"
   +".mcol{flex:1;display:flex;flex-direction:column;align-items:center;gap:3px}.mbar{width:70%;background:var(--st-yes);border-radius:4px 4px 0 0}.mbar.neg{background:var(--st-no)}"
   +".mtop{margin:0 0 10px;display:grid;gap:4px}.mtop div{align-items:center}.mact{display:flex;gap:6px;flex:none}.mact .btn{padding:6px 10px}.mrate{margin:0 0 4px}";
  document.head.append(css);
})();
