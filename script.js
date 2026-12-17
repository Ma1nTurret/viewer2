'use strict';
const $=id=>document.getElementById(id);
const viewer=$('viewer'), dock=$('dock'), gallery=$('pages'), grid=$('tiles'), scroller=$('tiles-scroll');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const menu=$('page-menu'), picker=$('page-select'), pageList=$('page-list'), reader=$('reader');

function load(key,fallback){
  try{return JSON.parse(localStorage.getItem('viewer2:'+key))??fallback}catch{return fallback}
}
function save(key,value){
  try{localStorage.setItem('viewer2:'+key,JSON.stringify(value));return true}catch{return false}
}
const opts={finish:'glass',gap:'0',bar:'fixed',listAlign:'right',paged:false,labels:true,remember:true,cache:false,...load('prefs',{})};
let book=null, opening=false, toastTimer, autoTimer, redraw=0, saving=0, remeasure=0;
function tell(msg,ms=2350){
  clearTimeout(toastTimer);$('toast').textContent=msg;$('toast').hidden=false;
  toastTimer=setTimeout(()=>$('toast').hidden=true,ms);
}
function alertText(message){
  $('notice-text').textContent=message;
  if(!$('notice').open)$('notice').showModal();
}
function showDock(on){
  clearTimeout(autoTimer);
  dock.classList.toggle('off',!on);
  dock.inert=!on;
  if(on && opts.bar==='auto' && book && !document.querySelector('dialog[open]'))
    autoTimer=setTimeout(()=>showDock(false),3000);
}
function dialog(el){
  clearTimeout(autoTimer);$('toast').hidden=true;
  el.showModal();
}
document.querySelectorAll('dialog').forEach(el=>{
  el.querySelector('[data-dismiss]')?.addEventListener('click',()=>el.close());
  el.addEventListener('click',ev=>{
    if(ev.target!==el)return;
    const b=el.getBoundingClientRect();
    if(ev.clientX<b.left||ev.clientX>b.right||ev.clientY<b.top||ev.clientY>b.bottom)el.close();
  });
  el.addEventListener('close',()=>{
    if(el===gallery)closeGrid();
    if(book){if(opts.bar==='fixed'||!dock.classList.contains('off'))showDock(true);schedule()}
  });
});
// Optional local-only cache. No source image is written here.
let storage;
function db(){
  if(!storage)storage=new Promise((ok,fail)=>{
    const req=indexedDB.open('viewer2-preview',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('data');
    req.onsuccess=()=>{req.result.onversionchange=()=>{req.result.close();storage=null};ok(req.result)};
    req.onerror=()=>fail(req.error);
    req.onblocked=()=>fail(Error('blocked'));
  });
  return storage;
}
async function access(type,key,value){
  const database=await db();
  return new Promise((resolve,reject)=>{
    const tx=database.transaction('data',type==='get'?'readonly':'readwrite'), os=tx.objectStore('data');
    let req;
    if(type==='get')req=os.get(key);
    if(type==='put')req=os.put(value,key);
    if(type==='clear')req=os.clear();
    if(type==='delete')req=os.delete(key);
    tx.oncomplete=()=>resolve(req?.result);
    tx.onabort=tx.onerror=()=>reject(tx.error);
  });
}
let cacheEpoch=0;
function cacheFail(){
  if(!opts.cache)return;
  opts.cache=false;save('prefs',opts);reflect();
  const msg='미리보기를 저장할 수 없어 이번에는 메모리만 사용해요.';
  if($('prefs').open)$('cache-result').textContent=msg;else tell(msg);
}
function rememberBook(b){
  if(!opts.cache || b.sample)return;
  const ids=[b.key,...load('books',[]).filter(id=>id!==b.key)];
  for(const id of ids.slice(5))
    access('delete',IDBKeyRange.bound(id+':',id+':\uffff')).catch(cacheFail);
  save('books',ids.slice(0,5));
}
function writeSizes(b){
  if(!opts.cache||b.sample)return;
  const data=b.pages.map(p=>p.w?[p.w,p.h]:null);
  access('put',b.key+':sizes',data).catch(cacheFail);
}
function keepThumb(b,i,blob,write=true){
  if(book!==b || !blob)return;
  b.thumbs.delete(i);b.thumbs.set(i,blob);
  if(b.thumbs.size>72)b.thumbs.delete(b.thumbs.keys().next().value);
  if(write && opts.cache && !b.sample && blob.size<120000)
    access('put',b.key+':'+i,blob).catch(cacheFail);
}
async function getThumb(b,i){
  if(b.thumbs.has(i))return b.thumbs.get(i);
  if(!opts.cache||b.sample)return null;
  const epoch=cacheEpoch;
  const blob=await access('get',b.key+':'+i).catch(cacheFail);
  if(blob instanceof Blob && epoch===cacheEpoch && opts.cache){
    keepThumb(b,i,blob,false);return blob;
  }
  return null;
}
function rememberPosition(b){
  if(!opts.remember||!b||book!==b||b.sample)return;
  const position=currentPoint(b);
  const record=load('progress',[]);
  const success=save('progress',[{key:b.key,...position},...record.filter(x=>x.key!==b.key)].slice(0,150));
  if(!success && !b.storageError){tell('브라우저에서 읽던 위치를 저장하지 못했어요.');b.storageError=true}
}
function reflect(){
  menu.dataset.align=opts.listAlign;
  document.body.dataset.finish=opts.finish;
  viewer.classList.toggle('labels',opts.labels);
  $('labels').checked=opts.labels;
  const mode=$('mode');
  mode.setAttribute('aria-pressed',String(opts.paged));
  mode.title=opts.paged?'세로로 이어 보기':'한 장씩 보기';
  mode.setAttribute('aria-label',mode.title);
  mode.querySelector('use').setAttribute('href',opts.paged?'#down':'#across');
  document.querySelectorAll('[data-set]').forEach(el=>el.setAttribute('aria-pressed',opts[el.dataset.set]===el.dataset.value));
  $('remember').checked=opts.remember;$('cache').checked=opts.cache;
  $('bar-hint').textContent={
    fixed:'화면 아래에 메뉴를 계속 표시해요.',
    tap:'본문을 한 번 탭하면 메뉴가 나타나거나 사라져요.',
    auto:'스크롤하거나 3초가 지나면 숨겨요. 탭하면 다시 보여요.'
  }[opts.bar];
}
for(const id of ['home-settings','settings'])$(id).onclick=()=>{
  $('cache-result').textContent='';reflect();dialog($('prefs'));
};
document.querySelectorAll('[data-set]').forEach(el=>el.onclick=()=>{
  opts[el.dataset.set]=el.dataset.value;save('prefs',opts);reflect();
  if(book && el.dataset.set==='gap')relayout(book);
});
$('labels').onchange=e=>{
  opts.labels=e.target.checked;save('prefs',opts);reflect();
};
$('remember').onchange=e=>{
  opts.remember=e.target.checked;save('prefs',opts);
  if(!opts.remember)save('progress',[]);
  else rememberPosition(book);
};
$('cache').onchange=async e=>{
  opts.cache=e.target.checked;save('prefs',opts);cacheEpoch++;
  $('cache-result').textContent=opts.cache?'최근 다섯 작품의 미리보기를 보관해요.':'기존 저장본은 ‘저장한 미리보기 지우기’로 지울 수 있어요.';
  if(opts.cache){
    try{await db()}catch{return cacheFail()}
    if(book && !book.sample){
      rememberBook(book);writeSizes(book);
      for(const [i,blob] of book.thumbs) access('put',book.key+':'+i,blob).catch(cacheFail);
    }
  }
};
$('clear').onclick=async()=>{
  opts.cache=false;save('prefs',opts);reflect();cacheEpoch++;
  try{await access('clear');save('books',[]);$('cache-result').textContent='미리보기를 삭제하고 저장을 껐어요.'}
  catch{$('cache-result').textContent='브라우저 저장소에 접근할 수 없어요.'}
};
reflect();
function create(tag,cls){
  const e=document.createElement(tag);e.className=cls;return e;
}
function sized(p,d){
  if(!d||d[0]<=0||d[1]<=0||!Number.isFinite(d[1]/d[0]))return false;
  if(d[0]===p.w&&d[1]===p.h)return false;
  p.w=d[0];p.h=d[1];return true;
}
function changed(b){
  if(b!==book||remeasure)return;
  if(b.fast){b.pendingSize=true;return}
  remeasure=requestAnimationFrame(()=>{
    remeasure=0;
    // Adjusting scrollTop during a fling can interrupt native momentum.
    if(b.fast)b.pendingSize=true;
    else if(book===b)relayout(b);
  });
}
// The stored point is always a page and a fraction, regardless of display mode.
// A short single page cannot scroll down to the old offset. Keep that offset
// until the reader deliberately moves or chooses another page.
function currentPoint(b){
  const y=Math.max(0,reader.scrollTop);
  if(b.single===null)return b.layout.point(y);
  if(Math.abs(b.snapY-y)<1)return {i:b.single,f:b.snapFraction};
  return {i:b.single,f:Math.min(.99999,y/b.layout.height(b.single))};
}
function setScroll(b,y){
  b.lastY=Math.max(0,Math.round(y));
  if(Math.abs(reader.scrollTop-y)>.5)reader.scrollTop=y;
}
function geometry(b,f=0){
  const l=b.layout, height=reader.clientHeight;
  viewer.classList.toggle('single',b.single!==null);
  if(b.single===null){
    viewer.style.height=l.end+'px';
    $('tail').style.height=Math.max(0,height-l.height(b.pages.length-1))+'px';
  }else{
    const bar=dock.offsetHeight;
    const box=l.singleFrame(b.single,Math.max(1,height-bar),f);
    b.singleTop=box.offset;
    viewer.style.height=box.extent+'px';
    $('tail').style.height=bar+'px';
    b.snapY=box.scroll;b.snapFraction=f;
  }
  for(const [i,slot] of b.slots)place(b,i,slot.el);
}
function place(b,i,element){
  element.hidden=b.single!==null && i!==b.single;
  element.style.top=(b.single===null?b.layout.y[i]:b.singleTop)+'px';
  element.style.height=b.layout.height(i)+'px';
}
function relayout(b){
  if(b!==book)return;
  b.pendingSize=false;
  const l=b.layout,anchor=currentPoint(b);
  l.reflow(viewer.clientWidth||l.width,Number(opts.gap));
  geometry(b,anchor.f);
  setScroll(b,b.single===null ? l.top(anchor):b.snapY);
  schedule();
}
function goTo(i,f=0){
  const b=book;
  if(!b||!Number.isInteger(i))return;
  if(b.fast)finishFling(b,true);
  i=Math.min(b.pages.length-1,Math.max(0,i));
  b.dir=i>=b.current?1:-1;
  const wasSingle=b.single!==null;
  b.single=opts.paged?i:null;
  if(wasSingle||opts.paged)geometry(b,f);
  setScroll(b,opts.paged?b.snapY:b.layout.top({i,f}));
  paint();showDock(true);
}
function toggleMode(){
  if(!book)return;
  const {i,f}=currentPoint(book);
  opts.paged=!opts.paged;
  save('prefs',opts);reflect();
  goTo(i,f);
  tell(opts.paged?'한 장씩 보기':'세로로 이어 보기',950);
}
function step(n){
  if(!book)return;
  const i=book.current+n;
  if(i>=0 && i<book.pages.length)goTo(i);
}
function schedule(){
  if(redraw)return;
  redraw=requestAnimationFrame(()=>{redraw=0;paint()});
}
function release(s){
  s.dead=true;
  if(s.cancel)s.cancel();
  if(s.canvas){s.canvas.width=s.canvas.height=1;s.canvas=null}
  if(s.url)URL.revokeObjectURL(s.url);
  if(s.preview)URL.revokeObjectURL(s.preview);
  s.el.remove();
  s.el.querySelectorAll('img').forEach(img=>img.removeAttribute('src'));
  s.el.replaceChildren();
}
function paint(){
  const b=book;if(!b)return;
  const y=Math.max(0,reader.scrollTop),h=reader.clientHeight;
  if(b.single===null && y!==b.lastY)b.dir=y>b.lastY?1:-1;
  b.lastY=y;
  const l=b.layout, current=b.single??l.index(y);
  const order=b.single===null?l.visible(y,h,b.dir):l.singleWindow(current,b.dir);
  if(b.current!==current){
    b.current=current;
    $('number').textContent=current+1;
    $('number').classList.toggle('long',current>=999);
    $('jump').setAttribute('aria-label','페이지 이동, 현재 '+(current+1)+'쪽');
    $('jump').title=(current+1)+' / '+b.pages.length;
    $('previous').disabled=current===0;$('next-page').disabled=current===b.pages.length-1;
  }
  const keep=new Set(order);
  // Keep already decoded neighbours, but skip speculative reads while moving fast.
  const last=b.fast ? l.index(y+h-1) : null;
  b.order=b.fast ? order.filter(i=>i>=current&&i<=last) : order;
  for(const [i,s] of b.slots){
    if(!keep.has(i)){release(s);b.slots.delete(i)}
  }
  for(const i of b.order){
    if(b.slots.has(i))continue;
    const el=create('section','sheet'),label=create('span','state');
    el.dataset.page=i+1;
    el.setAttribute('aria-label',(i+1)+'쪽');label.textContent='…';el.append(label);
    const s={el,i,state:'waiting'};b.slots.set(i,s);
    place(b,i,el);viewer.append(el);
    preview(b,s);
  }
  drain(b);
  clearTimeout(saving);saving=setTimeout(()=>rememberPosition(b),400);
}
async function preview(b,s){
  const blob=await getThumb(b,s.i);
  if(!blob||s.dead||s.state==='ready'||s.state==='error')return;
  const img=create('img','low');img.alt='';
  s.preview=URL.createObjectURL(blob);img.src=s.preview;s.el.prepend(img);
}
function drain(b){
  if(!b || book!==b || document.hidden)return;
  for(const i of b.order){
    const s=b.slots.get(i);
    if(!s || s.state!=='waiting')continue;
    if(b.active>=2 || (b.active && (b.layout.pixels(i)>10000000 || b.heavy)))return;
    if(b.fast){
      const now=performance.now();
      if(b.active || now<b.nextRead)return;
      b.nextRead=now+50;
    }
    s.state='running';b.active++;
    const heavy=b.layout.pixels(i)>10000000;
    if(heavy)b.heavy=true;
    loadPage(b,s).finally(()=>{b.active--;if(heavy)b.heavy=false;if(b===book)drain(b)});
  }
}
// A slow file provider must not keep both image slots busy indefinitely.
async function getPageBlob(page){
  let timer;
  try{
    return await Promise.race([page.read(), new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('read timeout')),30000);
    })]);
  }finally{clearTimeout(timer)}
}
async function inspectBlob(b,p,blob){
  if(!p.w){
    const d=ReaderFiles.dimensions(await blob.slice(0,65536).arrayBuffer());
    if(!p.loaded && sized(p,d))changed(b);
  }
}
// Extremely large pages can exhaust a phone even if only one is visible.
// Limit their display bitmap where supported, keeping the original untouched.
async function mobileBitmap(b,p,blob,s){
  if(!p.w || !p.h || p.w*p.h<=14000000 || typeof createImageBitmap!=='function')return null;
  const scale=Math.min(1,Math.sqrt(10000000/(p.w*p.h)),16380/Math.max(p.w,p.h));
  const w=Math.max(1,Math.round(p.w*scale)),h=Math.max(1,Math.round(p.h*scale));
  let bitmap;
  try{
    bitmap=await createImageBitmap(blob,{resizeWidth:w,resizeHeight:h,resizeQuality:'high'});
    if(s.dead||book!==b)return null;
    const canvas=document.createElement('canvas');
    canvas.width=w;canvas.height=h;canvas.setAttribute('role','img');
    const swap=bitmap.width===w && bitmap.height===h && canvas.getContext('bitmaprenderer');
    if(swap)swap.transferFromImageBitmap(bitmap);
    else canvas.getContext('2d').drawImage(bitmap,0,0,w,h);
    return canvas;
  }catch{return null}finally{bitmap?.close()}
}
function imageLoad(blob,target){
  return new Promise((resolve,reject)=>{
    if(target.dead)return reject(Error('closed'));
    const img=new Image();img.decoding='async';img.alt='';
    const url=URL.createObjectURL(blob);
    const timeout=setTimeout(()=>end(false),20000);
    function end(ok){
      target.cancel=null;img.onload=img.onerror=null;clearTimeout(timeout);
      if(ok)resolve({img,url});
      else{img.removeAttribute('src');URL.revokeObjectURL(url);reject(Error('load'))}
    }
    target.cancel=()=>end(false);
    img.onload=()=>end(img.naturalWidth>0);
    img.onerror=()=>end(false);
    img.src=url;
  });
}
// Keep only small, compressed previews, never a full-size canvas for every page.
function shrink(image,w,h){
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,216/w,640/h);
  canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)return Promise.resolve(null);
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  return new Promise(resolve=>canvas.toBlob(blob=>{
    canvas.width=canvas.height=1;resolve(blob);
  },'image/jpeg',.73));
}
async function loadPage(b,s){
  const i=s.i,p=b.pages[i];
  for(let attempt=0;attempt<3;attempt++){
    if(s.dead||book!==b)return;
    try{
      const blob=await getPageBlob(p);
      if(s.dead)return;
      await inspectBlob(b,p,blob);
      if(s.dead)return;
      const canvas=await mobileBitmap(b,p,blob,s);
      if(s.dead)return;
      if(canvas){
        p.loaded=true;s.state='ready';s.canvas=canvas;
        canvas.setAttribute('aria-label',(i+1)+'쪽');s.el.replaceChildren(canvas);
        if(s.preview){URL.revokeObjectURL(s.preview);s.preview=null}
        if(!b.fast && !b.thumbs.has(i))shrink(canvas,canvas.width,canvas.height).then(t=>keepThumb(b,i,t)).catch(()=>{});
        return;
      }
      const {img,url}=await imageLoad(blob,s);
      if(s.dead){URL.revokeObjectURL(url);return}
      const w=img.naturalWidth,h=img.naturalHeight;
      p.loaded=true;
      if(sized(p,[w,h]))changed(b);
      img.alt=(i+1)+'쪽';
      s.state='ready';s.url=url;
      s.el.replaceChildren(img);
      if(s.preview){URL.revokeObjectURL(s.preview);s.preview=null}
      if(!b.thumbs.has(i) && w*h<16000000){
        setTimeout(()=>{
          if(!s.dead && !b.fast && !document.hidden && book===b)
            shrink(img,w,h).then(t=>keepThumb(b,i,t)).catch(()=>{});
        },140);
      }
      return;
    }catch{
      if(s.dead)return;
      if(attempt<2)await pause(240*(attempt+1));
    }
  }
  if(s.dead)return;
  s.state='error';
  const btn=create('button','state');
  btn.textContent=(i+1)+'쪽 다시 불러오기';
  btn.onclick=e=>{e.stopPropagation();retry(b,s)};
  s.el.replaceChildren(btn);
}
function retry(b,s){
  if(s.dead)return;
  release(s);b.slots.delete(s.i);schedule();
}
// Yield to visible reads. Recalculate cumulative heights in batches with a stable anchor.
async function scan(b){
  let n=0,dirty=false;
  await pause(180);
  while(b===book && n<b.pages.length){
    if(document.hidden||gallery.open||b.active>0||performance.now()-b.lastMove<120){await pause(150);continue}
    const p=b.pages[n++];
    if(!p.w){
      try{
        const d=await ReaderFiles.measure(p);
        if(!p.loaded && sized(p,d))dirty=true;
      }catch{}
    }
    if(n%16===0){
      if(dirty){changed(b);dirty=false}
      await pause(32);
    }
  }
  if(book===b){
    if(dirty)changed(b);
    writeSizes(b);
  }
}
function leave(){
  const b=book;if(!b)return;
  rememberPosition(b);writeSizes(b);book=null;
  clearTimeout(b.flingTimer);clearTimeout(saving);clearTimeout(autoTimer);cancelAnimationFrame(remeasure);remeasure=0;
  for(const s of b.slots.values())release(s);
  b.slots.clear();b.thumbs.clear();$('file-input').value='';$('folder-input').value='';
  viewer.replaceChildren();pageList.replaceChildren();reader.hidden=dock.hidden=true;
  $('home').hidden=false;$('toast').hidden=true;document.documentElement.classList.remove('reading');
  scrollTo(0,0);
}
async function openBook(files,sample=false){
  if(opening||!files.length)return;
  opening=true;
  const delay=setTimeout(()=>$('loading').hidden=false,250);
  try{
    const {pages,warnings}=await ReaderFiles.collect(files);
    if(!pages.length)throw Error(warnings.join('\n')||'열 수 있는 이미지가 없어요. 이미지나 ZIP 파일을 선택해 주세요.');
    const key=await ReaderFiles.key(pages);
    const pos=opts.remember && !sample && load('progress',[]).find(x=>x.key===key);
    const b={key,pages,sample,slots:new Map(),thumbs:new Map(),order:[],current:-1,single:null,dir:1,active:0,lastMove:0,lastY:0,fast:false,nextRead:0};
    if(opts.cache&&!sample){
      rememberBook(b);
      const dims=await Promise.race([access('get',key+':sizes').catch(cacheFail),pause(100)]);
      if(dims?.length===pages.length)dims.forEach((d,i)=>sized(pages[i],d));
    }
    if(book)leave();
    book=b;
    $('home').hidden=true;reader.hidden=dock.hidden=false;document.documentElement.classList.add('reading');
    reader.scrollTop=0;
    b.layout=new BookLayout(pages,viewer.clientWidth,Number(opts.gap));
    geometry(b);
    goTo(pos?.i||0,pos?.f||0);
    reader.focus({preventScroll:true});
    if(warnings.length)alertText(warnings.join('\n'));
    else if(pos && (pos.i>0||pos.f>.05))tell((pos.i+1)+'쪽부터 이어서 읽어요.');
    else if(opts.bar!=='fixed')tell('본문을 탭하면 메뉴가 보여요.');
    scan(b);
  }catch(e){alertText(e.message||'파일을 열지 못했어요.')}
  finally{clearTimeout(delay);$('loading').hidden=true;opening=false}
}

// A separate, virtualized grid. Visiting a thumbnail never changes the reader until tapped.
let tiles=new Map(),tileBusy=0,gridOrder=[],gridFrame=0;
function closeGrid(){
  cancelAnimationFrame(gridFrame);gridFrame=0;
  for(const t of tiles.values())release(t);
  tiles.clear();gridOrder=[];grid.replaceChildren();
}
function gridMetrics(){
  const width=grid.clientWidth,cols=width>535?4:3,gap=10;
  const w=(width-gap*(cols-1))/cols;
  return {cols,gap,w,h:Math.round(w*1.46)};
}
function renderGrid(focus=false){
  if(!book||!gallery.open)return;
  const b=book;
  // A non-overlay scrollbar can change the column width on the first open.
  // Set an initial height first, then measure the real, scrollable grid once.
  if(focus){
    const m=gridMetrics();
    grid.style.height=Math.ceil(b.pages.length/m.cols)*(m.h+m.gap)+'px';
  }
  const {cols,gap,w,h}=gridMetrics(),dy=h+gap;
  const height=scroller.clientHeight;
  grid.style.height=Math.ceil(b.pages.length/cols)*dy+'px';
  if(focus)scroller.scrollTop=Math.max(0,Math.floor(b.current/cols)*dy-height*.36);
  const row=Math.floor(scroller.scrollTop/dy);
  const first=Math.max(0,(row-2)*cols);
  const end=Math.min(b.pages.length,(row+Math.ceil(height/dy)+3)*cols);
  for(const [i,s] of tiles){
    if(i<first||i>=end){release(s);tiles.delete(i)}
  }
  gridOrder=[];
  for(let i=first;i<end;i++){
    let s=tiles.get(i);
    if(!s){
      const el=create('button','tile'),num=create('b','');
      el.setAttribute('aria-label',(i+1)+'쪽으로 이동');
      el.setAttribute('aria-current',i===b.current);
      num.textContent=i+1;el.append(num);grid.append(el);
      el.onclick=()=>{gallery.close();goTo(i)};
      s={el,i,state:'waiting'};tiles.set(i,s);
    }
    Object.assign(s.el.style,{top:Math.floor(i/cols)*dy+'px',left:i%cols*(w+gap)+'px',width:w+'px',height:h+'px'});
    gridOrder.push(i);
  }
  const center=(scroller.scrollTop+height/2)/dy;
  gridOrder.sort((i,j)=>(i===b.current?-1:Math.abs(Math.floor(i/cols)+.5-center))-(j===b.current?-1:Math.abs(Math.floor(j/cols)+.5-center)));
  feedGrid();
}
function drawTile(s,blob){
  if(s.dead)return;
  const image=new Image();image.alt='';
  s.url=URL.createObjectURL(blob);image.src=s.url;s.el.prepend(image);s.state='ready';
}
async function makeTile(b,s){
  const p=b.pages[s.i], existing=await getThumb(b,s.i);
  if(s.dead)return;
  if(existing)return drawTile(s,existing);
  const blob=await getPageBlob(p);if(s.dead)return;
  await inspectBlob(b,p,blob);if(s.dead)return;
  let previewBlob;
  if(typeof createImageBitmap==='function'&&p.w&&p.h){
    let bitmap;
    try{
      const f=Math.min(1,216/p.w,640/p.h);
      bitmap=await createImageBitmap(blob,{resizeWidth:Math.max(1,Math.round(f*p.w)),resizeHeight:Math.max(1,Math.round(f*p.h)),resizeQuality:'low'});
      if(!s.dead)previewBlob=await shrink(bitmap,bitmap.width,bitmap.height);
    }catch{}finally{bitmap?.close()}
  }
  if(s.dead)return;
  if(!previewBlob){
    const {img,url}=await imageLoad(blob,s);
    try{
      if(s.dead)return;
      if(sized(p,[img.naturalWidth,img.naturalHeight]))changed(b);
      previewBlob=await shrink(img,img.naturalWidth,img.naturalHeight);
    }finally{URL.revokeObjectURL(url);img.removeAttribute('src')}
  }
  if(!previewBlob)throw Error('thumb');
  if(!s.dead){keepThumb(b,s.i,previewBlob);drawTile(s,previewBlob)}
}
function feedGrid(){
  if(!book||!gallery.open||document.hidden)return;
  for(const i of gridOrder){
    if(tileBusy>=2)return;
    const s=tiles.get(i);
    if(!s||s.state!=='waiting')continue;
    if(book.thumbs.has(i)){drawTile(s,book.thumbs.get(i));continue}
    if(tileBusy && book.layout.pixels(i)>10000000)return;
    tileBusy++;s.state='running';
    makeTile(book,s).catch(()=>{
      if(!s.dead){s.el.classList.add('failed');s.el.append('원본 열기')}
    }).finally(()=>{tileBusy--;feedGrid()});
  }
}
scroller.addEventListener('scroll',()=>{
  if(!gridFrame)gridFrame=requestAnimationFrame(()=>{gridFrame=0;renderGrid()});
},{passive:true});
$('show-gallery').onclick=()=>{
  if(!book)return;
  $('gallery-count').textContent=book.pages.length+'쪽';
  dialog(gallery);renderGrid(true);
};
// The menu owns its row alignment. Keep only visible numbers and a small buffer.
const rowHeight=42;
let cursor=0, prefix='', typedAt=0;
function drawNumbers(){
  if(!menu.open||!book)return;
  const count=book.pages.length;
  const start=Math.max(0,Math.floor(picker.scrollTop/rowHeight)-4);
  const stop=Math.min(count,Math.ceil((picker.scrollTop+picker.clientHeight)/rowHeight)+4);
  const existing=new Set();
  for(const row of Array.from(pageList.children)){
    const i=Number(row.dataset.index);
    if(i<start||i>=stop)row.remove();
    else existing.add(i);
  }
  for(let i=start;i<stop;i++){
    if(existing.has(i))continue;
    const row=create('div','page-choice'), num=create('span','');
    row.dataset.index=i;row.id='choice-'+i;
    row.style.top=i*rowHeight+'px';row.style.height=rowHeight+'px';
    row.setAttribute('role','option');
    row.setAttribute('aria-posinset',i+1);row.setAttribute('aria-setsize',count);
    row.setAttribute('aria-selected',i===book.current);
    num.textContent=i+1;row.append(num);
    pageList.insertBefore(row,pageList.children[i-start]||null);
  }
  if(cursor>=start&&cursor<stop)picker.setAttribute('aria-activedescendant','choice-'+cursor);
  else picker.removeAttribute('aria-activedescendant');
}
function showPicker(){
  if(!book||menu.open)return;
  if(book.fast)finishFling(book);
  showDock(true);
  cursor=book.current;prefix='';
  pageList.replaceChildren();
  pageList.style.height=book.pages.length*rowHeight+'px';
  dialog(menu);
  picker.scrollTop=(cursor+.5)*rowHeight-picker.clientHeight/2;
  drawNumbers();
}
function choosePage(i){
  menu.close();goTo(i);
}
$('jump').onclick=showPicker;
picker.addEventListener('scroll',drawNumbers,{passive:true});
picker.onclick=e=>{
  const row=e.target.closest('.page-choice');
  if(row)choosePage(Number(row.dataset.index));
};
picker.onkeydown=e=>{
  if(!book||e.ctrlKey||e.metaKey||e.altKey)return;
  const last=book.pages.length-1,rows=Math.max(1,Math.floor(picker.clientHeight/rowHeight));
  const moves={ArrowUp:cursor-1,ArrowDown:cursor+1,Home:0,End:last,PageUp:cursor-rows,PageDown:cursor+rows};
  if(e.key==='Enter'||e.key===' '){e.preventDefault();choosePage(cursor);return}
  let next=moves[e.key];
  if(/^[0-9]$/.test(e.key)){
    const now=performance.now();
    prefix=(now-typedAt<800?prefix:'')+e.key;typedAt=now;
    next=Number(prefix)-1;
  }else if(typeof next!=='number')return;
  else prefix='';
  e.preventDefault();
  cursor=Math.min(last,Math.max(0,next));
  const top=cursor*rowHeight;
  if(top<picker.scrollTop)picker.scrollTop=top;
  else if(top+rowHeight>picker.scrollTop+picker.clientHeight)picker.scrollTop=top+rowHeight-picker.clientHeight;
  drawNumbers();
  pageList.querySelector('.cursor')?.classList.remove('cursor');
  $('choice-'+cursor)?.classList.add('cursor');
};
$('previous').onclick=()=>step(-1);
$('next-page').onclick=()=>step(1);
$('mode').onclick=toggleMode;
$('quit').onclick=leave;
reader.addEventListener('click',e=>{
  if(!book||e.target.closest('button'))return;
  if(opts.paged && (window.visualViewport?.scale??1)<=1){
    const rect=viewer.getBoundingClientRect();
    const x=(e.clientX-rect.left)/rect.width;
    if(x<.27||x>.73){
      const hidden=dock.classList.contains('off');
      step(x<.27?-1:1);
      if(hidden)showDock(false);
      return;
    }
  }
  if(opts.bar!=='fixed')showDock(dock.classList.contains('off'));
});
window.addEventListener('keydown',e=>{
  if(!book || document.querySelector('dialog[open]') || e.metaKey||e.altKey||e.ctrlKey)return;
  if(e.key==='ArrowLeft')step(-1);
  if(e.key==='ArrowRight')step(1);
  if(e.key==='m')toggleMode();
  if(e.key==='g')$('show-gallery').click();
  if(e.key==='j')showPicker();
  if(e.key==='Escape')showDock(true);
});
function finishFling(b,jumping=false){
  clearTimeout(b.flingTimer);
  if(b!==book||!b.fast)return;
  b.fast=false;
  if(b.pendingSize)relayout(b);
  // A jump paints its destination synchronously. Otherwise use the latest
  // scroll offset now, even if a scheduled frame has been delayed.
  if(!jumping){
    cancelAnimationFrame(redraw);redraw=0;
    paint();
  }
}
reader.addEventListener('scroll',()=>{
  const b=book;if(!b)return;
  b.lastMove=performance.now();
  const travel=Math.abs(b.lastY-reader.scrollTop);
  if(b.single===null && travel>Math.max(48,reader.clientHeight*.08)){
    b.fast=true;
    clearTimeout(b.flingTimer);
    b.flingTimer=setTimeout(()=>finishFling(b),110);
  }
  if(opts.bar==='auto'&&travel>8&&!document.querySelector('dialog[open]'))showDock(false);
  schedule();
},{passive:true});
let resizeFrame=0;
function resizeReader(){
  if(!book||resizeFrame)return;
  resizeFrame=requestAnimationFrame(()=>{
    resizeFrame=0;
    if(!book)return;
    if(book.layout.width!==viewer.clientWidth || book.single!==null)relayout(book);else{geometry(book);schedule()}
    if(gallery.open)renderGrid(true);
    if(menu.open)drawNumbers();
  });
}
window.addEventListener('resize',resizeReader);
if(typeof ResizeObserver==='function'){
  const observer=new ResizeObserver(resizeReader);
  observer.observe(reader);observer.observe(dock);
}
function wake(){
  if(!book||document.hidden)return;
  const b=book;
  for(const s of [...b.slots.values()]){
    const img=s.el.querySelector('img:not(.low)');
    if(s.state==='error'||(s.state==='ready'&&!s.canvas&&(!img||!img.naturalWidth)))retry(b,s);
  }
  schedule();feedGrid();
}
window.addEventListener('pageshow',wake);
window.addEventListener('pagehide',()=>rememberPosition(book));
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){rememberPosition(book);if(book)writeSizes(book)}
  else wake();
});
for(const [btn,id] of [['open','file-input'],['open-folder','folder-input']]){
  $(btn).onclick=()=>{if(!opening){$(id).value='';$(id).click()}};
  $(id).onchange=()=>{
    const files=Array.from($(id).files);
    openBook(files);
  };
}
if(!('webkitdirectory' in $('folder-input')))$('open-folder').hidden=true;
$('sample').onclick=async()=>{
  if(opening)return;
  const button=$('sample');button.disabled=true;
  const label=button.querySelector('small');label.textContent='준비 중…';
  try{
    const files=await Promise.all(Array.from({length:9},async(_,i)=>{
      const result=await fetch('assets/page-'+(i+1)+'.webp');
      if(!result.ok)throw Error();
      return new File([await result.blob()],(i+1)+'.webp',{type:'image/webp',lastModified:1});
    }));
    if(!book)await openBook(files,true);
  }catch{alertText('샘플을 열 수 없어요. 연결 상태를 확인한 뒤 다시 시도해 주세요.')}
  finally{button.disabled=false;label.textContent='샘플 만화 · 9쪽'}
};
const drop=document.querySelector('.drop');
window.addEventListener('dragover',e=>{e.preventDefault();if(!book)drop.hidden=false});
window.addEventListener('dragleave',e=>{if(!e.relatedTarget)drop.hidden=true});
window.addEventListener('drop',e=>{
  e.preventDefault();drop.hidden=true;
  if(!book && !document.querySelector('dialog[open]'))openBook(Array.from(e.dataTransfer.files));
});
if('scrollRestoration' in history)history.scrollRestoration='manual';
