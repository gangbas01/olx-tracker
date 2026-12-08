/* collector/vinted_sold_export.js — вивантаження ПРОДАНИХ речей Vinted для вкладки «Гроші».
   Виконати на будь-якій сторінці www.vinted.it (або vinted.com), де ви увійшли в акаунт.
   Повертає JSON-масив проданих (is_closed) речей: id, назва, ціна, бренд, розмір, фото, посилання,
   а також сирі поля, що можуть містити суму виплати (keys_seen), щоб її можна було перевірити.
   УВАГА: назви полів виплати не перевірені на живому акаунті. Перед використанням виконайте один раз
   і порівняйте суму з розділом «Мої замовлення → Продано» (виплата продавцю). */
(async()=>{
  const me=(await (await fetch('/api/v2/users/current',{headers:{accept:'application/json'}})).json()).user;
  let all=[];
  for(let p=1;p<=10;p++){
    const r=await fetch('/api/v2/wardrobe/'+me.id+'/items?page='+p+'&per_page=30&order=newest_first',{headers:{accept:'application/json'}});
    if(!r.ok)break;const j=await r.json();all=all.concat(j.items||[]);if(!j.items||j.items.length<30)break;
  }
  const thumb=i=>{const p=(i.photos||[])[0];if(!p)return '';const t=(p.thumbnails||[]).find(t=>/310x430/.test(t.type))||(p.thumbnails||[])[0];return (t&&t.url)||p.url||''};
  const name=x=>typeof x==='string'?x:(x&&x.title)||'';
  const money=x=>+(x&&(x.amount||x))||0;
  const out=all.filter(i=>i.is_closed&&!i.is_draft).map(i=>({
    id:i.id,title:i.title,price:money(i.price),brand:name(i.brand),size:name(i.size),
    photo:thumb(i),url:'https://www.vinted.it/items/'+i.id,
    keys_seen:Object.keys(i).filter(k=>/payout|fee|total|service|sold|transaction/i.test(k))}));
  /* пробіли в кінці — щоб великий результат інструмент зберіг у файл, а не в розмову */
  return JSON.stringify(out)+' '.repeat(Math.max(0,100000-JSON.stringify(out).length));
})()
