/* collector/collect.js — збирач оголошень з OLX.
   Як запускати: на будь-якій сторінці www.olx.ua виконати вміст rules.js, а одразу за ним — цей файл
   (одним шматком коду). Збирач працює у фоні; стан — у window.__olx:
     window.__olx.done     — чи закінчив
     window.__olx.progress — що зараз робить
     window.__olx.items    — знайдені оголошення, що підходять під правила брендів
     window.__olx.gone     — id оголошень з трекера, які вже зняті з OLX (сторінка не відкривається)
     window.__olx.fresh    — лише ті знайдені, яких ще немає в трекері (невеликий список)
   Забрати результат: JSON.stringify({items:window.__olx.fresh,gone:window.__olx.gone}).
   Далі: python3 collector/merge.py <файл з цим JSON> — додасть нові оголошення в items.json і позначить зняті. */
(function(){
  const DAYS=30;          /* беремо оголошення, створені за останні 30 днів */
  const PAGES=2,LIMIT=50; /* до 100 оголошень на кожен пошуковий запит */
  const st=window.__olx={done:false,progress:"старт",items:[],fresh:[],gone:[],errors:[],queries:0};
  const TRACKER="https://gangbas01.github.io/olx-tracker/items.json";
  const since=Date.now()-DAYS*864e5,seen=new Set();
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const cyr=/[а-яіїєґ]/i;
  const idOf=u=>((u||"").match(/-(ID[0-9A-Za-z]+)\.html/)||[])[1];
  const param=(o,k)=>{const p=(o.params||[]).find(p=>p.key===k);return p&&p.value?(p.value.value??p.value.label??""):""};
  const brandFromParam=(o)=>{const lab=nq((o.params||[]).find(p=>p.key==="brand")?.value?.label||"");
    if(!lab)return "";const b=BRANDS.find(b=>b.re.some(r=>r.test(lab)));return b?b.id:""};
  (async()=>{
    for(const b of BRANDS){
      const qs=[...new Set([b.v[0],b.v.find(v=>cyr.test(v)),...(b.q||[])].filter(Boolean))];
      for(const q of qs){
        for(let page=0;page<PAGES;page++){
          st.progress=b.name+" · «"+q+"» · сторінка "+(page+1);
          let d=[];
          try{
            const r=await fetch("/api/v1/offers/?offset="+page*LIMIT+"&limit="+LIMIT+"&query="+encodeURIComponent(q)+"&sort_by=created_at:desc");
            st.queries++;
            if(!r.ok){st.errors.push(q+": HTTP "+r.status);break}
            d=(await r.json()).data||[];
          }catch(e){st.errors.push(q+": "+e);break}
          for(const o of d){
            const id=idOf(o.url);if(!id||seen.has(id))continue;
            if(o.created_time&&Date.parse(o.created_time)<since)continue;
            const title=String(o.title||"").trim();
            const brand=brandByTitle(title)||brandFromParam(o);
            if(brand!==b.id)continue; /* лише бренд, який шукали */
            const it={id,title,price:olxPriceUah(o),url:String(o.url).replace("/d/obyavlenie/","/d/uk/obyavlenie/"),brand};
            const sz=String(param(o,"size")||"");if(sz)it.size=sz;
            const sizes=sizesOf(sz+" "+title);if(sizes.length)it.sizes=sizes;
            if(!fits(it))continue; /* бренд, товар, стеля ціни, розмір */
            const fx=l=>String(l).replace(":443","").replace("{width}x{height}","600x800");const phs=(o.photos||[]).map(p=>p&&p.link).filter(Boolean).slice(0,8).map(fx);if(phs.length){it.photos=phs;it.photo=phs[0]}
            if(o.location&&o.location.city)it.city=o.location.city.name;
            if(o.created_time)it.created=o.created_time.slice(0,10);
            seen.add(id);st.items.push(it);
          }
          if(d.length<LIMIT)break;
          await sleep(500);
        }
        await sleep(500);
      }
    }
    /* Перевірка, чи оголошення з трекера ще висять на OLX (лише заголовки сторінок, без завантаження). */
    try{
      const old=await (await fetch(TRACKER+"?"+Date.now())).json();
      const have=new Set(old.map(i=>i.id));st.fresh=st.items.filter(i=>!have.has(i.id));
      const todo=old.filter(i=>!i.gone&&i.url);let k=0;
      const worker=async()=>{while(k<todo.length){const it=todo[k++];st.progress="перевірка "+k+"/"+todo.length;
        try{const r=await fetch(it.url,{method:"HEAD",redirect:"follow"});
          if(r.status===404||r.status===410||(r.ok&&!r.url.includes(it.id)))st.gone.push(it.id)}catch(e){}
        await sleep(150)}};
      await Promise.all([worker(),worker(),worker(),worker()]);
      if(!goneOk(st.gone.length,todo.length)){st.errors.push("перевірка знятих: "+st.gone.length+" з "+todo.length+" — схоже на збій OLX, не враховую");st.gone=[]}
    }catch(e){st.errors.push("перевірка: "+e)}
    st.progress="готово";st.done=true;
    /* Повідомлення в Telegram після збору. Токен бота вводиться один раз у браузері і зберігається локально (не в коді). */
    /* із закладки «Збір OLX» підсумок пише фото-бот, тож тут токен не питаємо */
    if(!window.__olxNoTg)try{
      const CHAT_ID="1028948011";
      let tok="";try{tok=localStorage.getItem("tg_bot_token")||""}catch(e){}
      if(!tok){tok=prompt("Токен бота Telegram (запам'ятається у цьому браузері):")||"";try{if(tok)localStorage.setItem("tg_bot_token",tok)}catch(e){}}
      if(tok){
        const msg="OLX збір завершено: нових оголошень "+st.items.length+(st.errors.length?", помилок "+st.errors.length:"");
        await fetch("https://api.telegram.org/bot"+tok+"/sendMessage?chat_id="+CHAT_ID+"&text="+encodeURIComponent(msg));
      }
    }catch(e){st.errors.push("telegram: "+e)}
  })();
  return "збирач запущено";
})();
