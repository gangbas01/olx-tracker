/* money.js — вкладка «Гроші»: облік покупок (OLX + доставка), продажів на Vinted, чистого прибутку,
   підсумків за місяць і «вкладено / в обороті». Окремий модуль, як vinted.js; в index.html лише <script src="money.js">.
   Дані: Telegram CloudStorage через спільний store (localStorage поза Telegram).
   Ключі: "m_idx" — JSON-масив id записів; "m_<id>" — JSON запису. Усі суми в записі зберігаються як ввели:
   купівля й доставка по Україні — в ₴, продаж, комісії й доставка в Італію — в €. Курс ₴→€ береться з PRICE_CFG
   і фіксується в записі (поле r) при збереженні, щоб старі записи не «пливли». */
(function(){
  const $=id=>document.getElementById(id);
  const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
  const rate=()=>{try{return PRICE_CFG.eurPerUsd/PRICE_CFG.uahPerUsd}catch(e){return 0.0203}}; /* € за 1 ₴ */
  const fmt=(n,d)=>(Math.round(n*(d?10:1))/(d?10:1)).toLocaleString("uk-UA",d?{minimumFractionDigits:1,maximumFractionDigits:1}:{});
  const eur=n=>(n<0?"−":"")+fmt(Math.abs(n),1)+" €";
  let recs=[],idx=[],loaded=false,filt="all",month=new Date().toISOString().slice(0,7),olx=null;

  /* розрахунки */
  const costEur=r=>((+r.b||0)+(+r.d||0))*(r.r||rate())+(+r.s||0);   /* вкладено в річ: купівля + доставка в Україні + доставка в Італію */
  const net=r=>(+r.p||0)-(+r.f||0)-costEur(r);                       /* чистий прибуток: продаж − комісії − усі витрати */
  const sold=r=>r.st==="sold";
  const mOf=r=>(r.sd?new Date(r.sd):new Date()).toISOString().slice(0,7);

  /* зберігання */
  const save=r=>{store.set("m_"+r.id,JSON.stringify(r))};
  const saveIdx=()=>store.set("m_idx",JSON.stringify(idx));
  function parse(s){try{const o=JSON.parse(s);return o&&o.id?o:null}catch(e){return null}}
  async function load(){
    loaded=true;
    const a=await store.getAll(["m_idx"]);
    try{idx=JSON.parse(a.m_idx||"[]")}catch(e){idx=[]}
    const m=await store.getAll(idx.map(i=>"m_"+i));
    recs=idx.map(i=>parse(m["m_"+i])).filter(Boolean);
    render();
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
  others.forEach((b,i)=>b.addEventListener("click",()=>{
    if(mwrap.hidden)return;
    mwrap.hidden=true;bM.classList.remove("on");
    const oq=$("queue");
    /* vinted.js (mode) сам показує/ховає свої блоки; нам лишається повернути чергу OLX */
    if(oq){if(i===0)oq.hidden=wasQueue;else oq.dataset.was=String(wasQueue)}
  }));

  /* форма */
  const field=(lab,key,r,ph,type)=>{const l=el("label",null,lab),i=el("input");i.type=type||"number";if(!type)i.inputMode="decimal";i.step="any";
    i.placeholder=ph||"";i.value=r[key]!=null&&r[key]!==""?r[key]:"";i.oninput=()=>{r[key]=type==="text"?i.value:(i.value===""?"":+i.value)};l.append(i);return l};
  function form(r,isNew){
    const d=el("div","mform");
    const t=field("Назва","t",r,"куртка …","text");t.classList.add("wide");
    d.append(t,
      field("Купівля на OLX, ₴","b",r,"₴"),field("Доставка по Україні (НП), ₴","d",r,"₴"),
      field("Доставка в Італію, €","s",r,"€"),field("Ціна продажу на Vinted, €","p",r,"€"),
      field("Комісії Vinted / оплата, €","f",r,"€ (0 — якщо немає)"));
    const row=el("div","act wide");
    const btn=(x,cls,fn)=>{const b=el("button","btn "+cls,x);b.type="button";b.onclick=fn;row.append(b)};
    btn("Зберегти","",()=>{
      if(!String(r.t||"").trim()){r.t="Річ без назви"}
      r.r=rate();
      if(+r.p>0&&!sold(r)){r.st="sold";r.sd=r.sd||Date.now()}  /* вписали ціну продажу — річ продана */
      if(isNew){idx.push(r.id);saveIdx();recs.push(r)}
      save(r);editing=null;render()});
    btn("Скасувати","g",()=>{editing=null;load()});
    if(!isNew)btn("Видалити","d",()=>{if(!confirm("Видалити запис?"))return;
      idx=idx.filter(i=>i!==r.id);recs=recs.filter(x=>x!==r);saveIdx();store.set("m_"+r.id,"");editing=null;render()});
    d.append(row);return d;
  }
  let editing=null;

  /* додати з трекера: пошук по items.json */
  async function pickFromTracker(box){
    if(!olx){try{olx=await (await fetch("items.json")).json()}catch(e){olx=[]}}
    const inp=el("input");inp.placeholder="Пошук у трекері за назвою…";
    const res=el("div","mres");
    inp.oninput=()=>{const q=inp.value.trim().toLowerCase();res.replaceChildren();if(q.length<2)return;
      olx.filter(i=>(i.title||"").toLowerCase().includes(q)&&!recs.some(r=>r.oid===i.id)).slice(0,8).forEach(i=>{
        const b=el("button","btn g",(i.title||"").slice(0,48)+" · "+(i.price||0)+" ₴");b.type="button";
        b.onclick=()=>{editing={id:"x"+Date.now().toString(36),oid:i.id,t:i.title||"",b:i.price||"",d:PRICE_CFG.npUah||"",s:"",p:"",f:0,st:"bought",bd:Date.now(),sd:0};render()};
        res.append(b)})};
    box.replaceChildren(inp,res);inp.focus();
  }

  function card(r){
    const c=el("div","card mcard");c.style.setProperty("--c",sold(r)?(net(r)>=0?"var(--st-yes)":"var(--st-no)"):"var(--st-wait)");
    const b=el("div","b");
    b.append(el("div","t",r.t||"—"));
    b.append(el("div","tags","Витрати: "+eur(costEur(r))+" ("+fmt((+r.b||0)+(+r.d||0))+" ₴"+(r.s?" + "+r.s+" €":"")+")"));
    if(sold(r)){b.append(el("div","tags","Продано: "+eur(+r.p)+(r.f?" · комісії "+eur(+r.f):"")));
      b.append(el("div","price",(net(r)>=0?"+":"")+eur(net(r))))}
    else b.append(el("div","price","В обороті"));
    const act=el("div","act"),e=el("button","btn g","Змінити");e.type="button";e.onclick=()=>{editing=r;render()};act.append(e);
    if(!sold(r)){const s=el("button","btn y","Продано");s.type="button";s.onclick=()=>{editing=Object.assign(r,{st:"sold",sd:Date.now()});render()};act.append(s)}
    b.append(act);c.append(b);return c;
  }

  function render(){
    if(mwrap.hidden)return;
    mwrap.replaceChildren();
    /* підсумки */
    const inM=recs.filter(r=>sold(r)&&mOf(r)===month);
    const profit=inM.reduce((a,r)=>a+net(r),0),rev=inM.reduce((a,r)=>a+(+r.p||0),0);
    const open=recs.filter(r=>!sold(r)),inv=open.reduce((a,r)=>a+costEur(r),0);
    const all=recs.filter(sold).reduce((a,r)=>a+net(r),0);
    const bar=el("div","msum");
    const tile=(l,v,cls)=>{const t=el("div","mtile");t.append(el("div","tags",l),el("div","price"+(cls?" "+cls:""),v));return t};
    const mi=el("input");mi.type="month";mi.value=month;mi.onchange=()=>{if(mi.value){month=mi.value;render()}};
    const mlab=el("label",null,"Місяць");mlab.append(mi);
    bar.append(mlab,
      tile("Чистий прибуток за місяць",(profit>=0?"+":"")+eur(profit),profit>=0?"ok":"bad"),
      tile("Виручка за місяць",eur(rev)+" · "+inM.length+" шт"),
      tile("В обороті (вкладено)",eur(inv)+" · "+open.length+" шт"),
      tile("Прибуток за весь час",(all>=0?"+":"")+eur(all)));
    mwrap.append(bar);
    /* додавання */
    const add=el("div","act");
    const nb=el("button","btn","+ Нова річ");nb.type="button";
    nb.onclick=()=>{editing={id:"x"+Date.now().toString(36),t:"",b:"",d:PRICE_CFG.npUah||"",s:"",p:"",f:0,st:"bought",bd:Date.now(),sd:0};render()};
    const tb=el("button","btn g","З трекера");tb.type="button";
    const pick=el("div");tb.onclick=()=>pickFromTracker(pick);
    add.append(nb,tb);mwrap.append(add,pick);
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
   +".mtile .ok{color:var(--st-yes)}.mtile .bad{color:var(--st-no)}";
  document.head.append(css);
})();
