/* gallery.js — фото речі: гортання пальцем прямо на картці й перегляд на весь екран.
   gallery(ph, urls, key) — вставляє фото в блок .ph картки; key пам'ятає, на якому фото ви зупинились (картки часто перемальовуються).
   viewer(urls, start, onMove) — перегляд на весь екран: свайп, стрілки, лічильник, закриття ✕ / Esc / «Назад» у Telegram.
   Вантажимо лише видиме фото й сусідні: карток сотні, а в кожній до 8 фото. */
(function(){
  const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
  const POS={};
  const css=el("style");
  css.textContent=`.gs{position:absolute;inset:0;display:flex;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;overscroll-behavior-x:contain;scrollbar-width:none;cursor:zoom-in}
.gs::-webkit-scrollbar{display:none}
.gs>div{position:relative;flex:0 0 100%;height:100%;scroll-snap-align:start;scroll-snap-stop:always}
.gn{position:absolute;right:6px;bottom:6px;padding:2px 8px;border-radius:999px;background:rgba(0,0,0,.65);color:#fff;font-size:11px;font-weight:700;line-height:1.5;pointer-events:none}
.ga{position:absolute;top:50%;transform:translateY(-50%);width:32px;height:32px;padding:0;border:0;border-radius:50%;background:rgba(0,0,0,.55);color:#fff;font:700 20px/1 system-ui;cursor:pointer;display:none}
.ga.l{left:6px}.ga.r{right:6px}.ga[hidden]{display:none!important}
@media(hover:hover){.ga{display:block}}
.gv{position:fixed;inset:0;z-index:90;background:#000}
.gv .gs{cursor:default}.gv .gs img{width:100%;height:100%;object-fit:contain;display:block}
.gv .ga{width:44px;height:44px;font-size:26px}
.gv .gn{right:auto;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom));font-size:14px;padding:4px 12px}
.gv .gx{position:absolute;right:10px;top:calc(10px + env(safe-area-inset-top));width:44px;height:44px;border:0;border-radius:50%;background:rgba(60,60,60,.8);color:#fff;font:700 18px/1 system-ui;cursor:pointer}
body.gv-on{overflow:hidden}`;
  document.head.append(css);

  /* стрічка фото зі снапом; повертає {go, at} */
  function strip(box,urls,start,onMove){
    const s=el("div","gs"),many=urls.length>1;let i=Math.min(Math.max(start||0,0),urls.length-1);
    const slides=urls.map(()=>el("div"));s.append(...slides);box.append(s);
    const load=k=>{const d=slides[k];if(!d||d.dataset.on)return;d.dataset.on="1";
      const im=new Image();im.loading="lazy";im.referrerPolicy="no-referrer";im.alt="Фото "+(k+1);im.draggable=false;im.src=urls[k];im.onerror=()=>im.remove();d.append(im)};
    load(i);
    if(!many)return{s,at:()=>i,go(){}};
    const n=el("span","gn"),L=el("button","ga l","‹"),R=el("button","ga r","›");
    L.type=R.type="button";L.setAttribute("aria-label","Попереднє фото");R.setAttribute("aria-label","Наступне фото");
    const mark=()=>{n.textContent=(i+1)+" / "+urls.length;L.hidden=i===0;R.hidden=i===urls.length-1};
    const near=()=>{load(i);load(i-1);load(i+1)};
    const go=(k,smooth)=>{k=Math.min(Math.max(k,0),urls.length-1);load(k);s.scrollTo({left:k*s.clientWidth,behavior:smooth?"smooth":"instant"})};
    s.addEventListener("scroll",()=>{if(!s.clientWidth)return;const k=Math.round(s.scrollLeft/s.clientWidth);
      if(k!==i&&slides[k]){i=k;mark();near();if(onMove)onMove(i)}},{passive:true});
    /* сусідні фото — щойно торкнулись картки, щоб під час свайпу вони вже були */
    ["pointerenter","touchstart"].forEach(e=>s.addEventListener(e,near,{passive:true}));
    L.onclick=e=>{e.stopPropagation();go(i-1,true)};R.onclick=e=>{e.stopPropagation();go(i+1,true)};
    /* ставимо на потрібне фото, коли блок отримав розмір (поява на сторінці, повернення на вкладку, поворот екрана) */
    let w=0;new ResizeObserver(()=>{if(s.clientWidth&&s.clientWidth!==w){w=s.clientWidth;go(i)}}).observe(s);
    mark();box.append(n,L,R);
    return{s,near,go,at:()=>i}}

  function viewer(urls,start,onMove){
    urls=(urls||[]).filter(Boolean);if(!urls.length||document.querySelector(".gv"))return;
    const T=typeof tg!=="undefined"&&tg,can=v=>T&&T.isVersionAtLeast&&T.isVersionAtLeast(v);
    const v=el("div","gv");v.setAttribute("role","dialog");v.setAttribute("aria-label","Фото");
    const g=strip(v,urls,start,onMove),x=el("button","gx","✕");x.type="button";x.setAttribute("aria-label","Закрити");
    const key=e=>{if(e.key==="Escape")close();else if(e.key==="ArrowLeft")g.go(g.at()-1,true);else if(e.key==="ArrowRight")g.go(g.at()+1,true);else return;e.preventDefault()};
    function close(){document.removeEventListener("keydown",key);document.body.classList.remove("gv-on");v.remove();
      if(can("6.1")&&T.BackButton){T.BackButton.offClick(close);T.BackButton.hide()}
      if(can("7.7")&&T.enableVerticalSwipes)T.enableVerticalSwipes()}
    x.onclick=close;v.append(x);document.body.append(v);document.body.classList.add("gv-on");document.addEventListener("keydown",key);x.focus({preventScroll:true});
    if(g.near)g.near();
    if(can("6.1")&&T.BackButton){T.BackButton.onClick(close);T.BackButton.show()}
    if(can("7.7")&&T.disableVerticalSwipes)T.disableVerticalSwipes()} /* інакше рух пальцем униз згортає трекер */

  function gallery(ph,urls,key){
    urls=(urls||[]).filter(Boolean);if(!urls.length)return;
    const g=strip(ph,urls,POS[key],k=>{POS[key]=k});
    g.s.onclick=()=>viewer(urls,g.at(),k=>{POS[key]=k;g.go(k)})}

  window.gallery=gallery;window.viewer=viewer;
})();
