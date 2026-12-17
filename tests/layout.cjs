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

for(const i of [0,1,782,1499]){
  const nearby=l.singleWindow(i,1);
  assert.equal(nearby[0],i);
  assert(nearby.length<=3);
  assert(nearby.every(n=>n>=0 && n<pages.length && Math.abs(i-n)<=1));
}
const mixed=new Layout([{w:400,h:560},{w:400,h:3400},{w:400,h:600}],400,0);
assert.deepEqual(mixed.singleFrame(0,800,.35),{offset:120,extent:800,scroll:0});
assert.deepEqual(mixed.singleFrame(1,800,.5),{offset:0,extent:3400,scroll:1700});
assert.equal(mixed.singleFrame(1,800,.98).scroll,2600);
assert.deepEqual(mixed.singleWindow(0,-1),[0,1]);
assert.deepEqual(mixed.singleWindow(2,1),[2,1]);
console.log('Single-page centring, tall-page bounds and neighbor limits OK');
