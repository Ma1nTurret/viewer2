const Layout=require(require('fs').existsSync('dist/layout.js')?'../dist/layout.js':'../layout.js'), assert=require('node:assert/strict');
const pages=Array.from({length:1500},()=>({}));
const l=new Layout(pages,393,0);
const anchor={i:782,f:0.417};
for(let i=0;i<pages.length;i++){
  const pt=l.point(l.top(anchor));
  pages[i]={w:1000,h:i%7===0?8200:500+411*(i%4)};
  l.reflow(i%2===0?393:790,i%3?6:0);
  assert.equal(l.index(l.top(pt)),782);
  assert(Math.abs(l.point(l.top(pt)).f-.417)<1e-8);
}
for(const width of [320,393,810]){
  l.reflow(width,0);
  for(let i=0;i<pages.length;i++){
    const y=l.top({i});
    assert.equal(l.index(y),i);
    const needed=l.visible(y,852,i%2?1:-1);
    assert(needed.includes(i));
    assert(needed.includes(l.index(y+851)));
    assert(needed.length<=11);
  }
}
console.log('4,500 navigation targets + 1,500 anchor/rotation changes OK');
