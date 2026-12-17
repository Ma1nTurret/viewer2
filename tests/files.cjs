// From the project root: node tests/files.cjs
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {readFileSync}=require('node:fs');
const {collect,measure,key,directory}=require(require('fs').existsSync('dist/files.js')?'../dist/files.js':'../files.js');
const archive=(name,how)=>new File([execFileSync('python3',['tests/book.py',how],{maxBuffer:30*1024*1024})],name);
(async()=>{
 const t=Date.now();
 const a=archive('10.zip',0),b=archive('2.cbz',8);
 const {pages,warnings}=await collect([a,b]);
 assert.deepEqual(warnings,[]);assert.equal(pages.length,1000);
 assert.equal(pages[0].name,'2.cbz/권1/p1.png');assert.equal(pages[499].name,'2.cbz/권5/p500.png');
 assert.equal(pages[999].name,'10.zip/권5/p500.png');
 for(const i of [0,2,45,498,499,989,820,559]){
  assert.deepEqual(await measure(pages[i]),[1600,2400]);
  assert.equal((await pages[i].read()).size,20024);
 }
 assert.equal(await key(pages),await key((await collect([b,a])).pages));
 await assert.rejects(()=>directory(new File(['bad'],'test.zip')));
 const imgs=Array.from({length:9},(_,i)=>new File([readFileSync((require('fs').existsSync('dist/files.js')?'dist/':'')+'assets/page-'+(i+1)+'.webp')],(i+1)+'.webp'));
 const group=await collect([imgs[8],imgs[0],...imgs.slice(1,8)]);
 for(const [i,entry] of group.pages.entries()){
   const d=await measure(entry); assert.equal(entry.name,i+1+'.webp');assert(d[0]>330 && d[1]>500);
 }
 console.log('1,000 entries (DEFLATE + stored), nested order, CRC, metadata, bad archive, reselect key, 9 WebPs OK in',Date.now()-t,'ms');
})().catch(e=>{console.error(e);process.exitCode=1});
