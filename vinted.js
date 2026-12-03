/* vinted.js — вкладка «Vinted»: ваші оголошення з vinted.json і черга на перевиставлення.
   «Перевиставити» ставить оголошення в чергу (статус у Telegram CloudStorage, ключ "v_<id>").
   Щогодинна задача бере чергу, готує фото на новому фоні й зберігає ЧЕРНЕТКУ на Vinted,
   потім натискає на картці «Чернетку створено». Старе оголошення видаляєте й нову чернетку публікуєте ви самі. */
(function(){
  const $=id=>document.getElementById(id);
  const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
  const VST={none:["","",""],q:["У черзі на чернетку","var(--st-wait)"],draft:["Чернетка готова · видаліть старе й опублікуйте","var(--st-yes)"]};
  let vitems=[],vf="all",vsort="fav",loaded=false;

  /* перемикач OLX / Vinted над усім */
  const modes=el("div","modes");
  const bO=el("button","mode on","OLX"),bV=el("button","mode","Vinted");bO.type=bV.type="button";
  modes.append(bO,bV);
  const wrap=document.querySelector(".wrap");wrap.parentNode.insertBefore(modes,wrap);
  const vwrap=el("div","wrap");vwrap.id="vinted";vwrap.hidden=true;
  vwrap.innerHTML='<div class="chips" id="vchips"></div><div class="vbar"><span id="vinfo"></span><select id="vsort"><option value="fav">Спершу з найменшою кількістю ❤</option><option value="new">Спершу нові</option><option value="old">Спершу старі</option><option value="price">Спершу дорожчі</option></select></div><div class="grid" id="vgrid"></div>';
  wrap.parentNode.insertBefore(vwrap,wrap.nextSibling);
  const vq=el("div","queue");vq.id="vqueue";vq.hidden=true;vq.append(el("span",null,""));document.body.append(vq);

  function mode(v){bO.classList.toggle("on",!v);bV.classList.toggle("on",v);wrap.hidden=v;vwrap.hidden=!v;
    const oq=$("queue");if(v){oq.dataset.was=oq.hidden;oq.hidden=true}else if(oq.dataset.was!=null){oq.hidden=oq.dataset.was==="true"}
    if(v&&!loaded)load();else vrender()}
  bO.onclick=()=>mode(false);bV.onclick=()=>mode(true);
  $("vsort").onchange=e=>{vsort=e.target.value;vrender()};

  function setV(it,s){it.vs=s;store.set("v_"+it.id,s==="none"?"":s);vrender()}

  function card(it){
    const s=it.vs||"none",c=el("div","card");c.dataset.s=s;c.style.setProperty("--c",s==="none"?"var(--st-new)":VST[s][1]);
    const ph=el("div","ph");
    ph.textContent=(it.brand||it.title||"?").charAt(0).toUpperCase();
    if(it.photo){const im=new Image();im.loading="lazy";im.referrerPolicy="no-referrer";im.alt="";im.src=it.photo;im.onerror=()=>im.remove();ph.append(im)}
    if(s!=="none")ph.append(el("span","pill",VST[s][0]));
    c.append(ph);
    const b=el("div","b");
    b.append(el("div","price",it.price+" €"),el("div","t",it.title));
    b.append(el("div","tags",[it.brand,it.size,"❤ "+it.fav].filter(Boolean).join(" · ")));
    const a=el("a","lnk","Відкрити на Vinted ↗");a.href=it.url;a.onclick=e=>{if(typeof tg!=="undefined"&&tg){e.preventDefault();tg.openLink(it.url)}};a.target="_blank";a.rel="noopener";b.append(a);
    const act=el("div","act");
    const btn=(t,cls,fn)=>{const x=el("button","btn "+cls,t);x.type="button";x.onclick=fn;act.append(x)};
    if(s==="none")btn("Перевиставити","",()=>setV(it,"q"));
    if(s==="q"){btn("Чернетку створено","y",()=>setV(it,"draft"));btn("Скасувати","g",()=>setV(it,"none"))}
    if(s==="draft")btn("↺","g",()=>setV(it,"none"));
    b.append(act);c.append(b);return c;
  }

  function vrender(){
    if(vwrap.hidden)return;
    const F=[["all","Усі"],["q","У черзі"],["draft","Чернетки"]];
    const cnt=k=>k==="all"?vitems.length:vitems.filter(i=>(i.vs||"none")===k).length;
    const ch=$("vchips");ch.replaceChildren();
    for(const [k,n] of F){const x=el("button","chip");x.type="button";x.setAttribute("aria-pressed",String(vf===k));x.append(n+" ",el("b",null,String(cnt(k))));x.onclick=()=>{vf=k;vrender()};ch.append(x)}
    let list=vitems.filter(i=>vf==="all"||(i.vs||"none")===vf);
    const S={fav:(a,b)=>a.fav-b.fav,new:(a,b)=>b.id-a.id,old:(a,b)=>a.id-b.id,price:(a,b)=>b.price-a.price}[vsort];
    list=list.slice().sort(S);
    const g=$("vgrid");g.replaceChildren(...(list.length?list.map(card):[el("div","empty","Нічого немає")]));
    const n=cnt("q");vq.hidden=!n;vq.firstChild.textContent="Vinted у черзі: "+n;
  }

  async function load(){
    loaded=true;$("vgrid").replaceChildren(el("div","empty","Завантаження…"));
    try{
      const d=await (await fetch("vinted.json?"+Date.now())).json();
      vitems=d.items||[];$("vinfo").textContent="Оновлено: "+(d.updated||"—");
      const st=await store.getAll(vitems.map(i=>"v_"+i.id));
      vitems.forEach(i=>{i.vs=st["v_"+i.id]||"none"});
    }catch(e){$("vgrid").replaceChildren(el("div","empty","Не вдалося завантажити vinted.json"));return}
    vrender();
  }
})();
