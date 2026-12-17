/* Local file index. A ZIP entry is a slice, never an eagerly expanded archive. */
'use strict';
const ReaderFiles = (() => {
  const compare = new Intl.Collator('ko', {numeric:true, sensitivity:'base'});
  const byName = (a,b) => compare.compare(a.name,b.name) || a.name.localeCompare(b.name);
  const order = (a,b) => {
    const x=a.name.split('/'), y=b.name.split('/');
    for(let i=0;i<Math.min(x.length,y.length);i++){
      const d=compare.compare(x[i],y[i]);
      if(d) return d;
    }
    return x.length-y.length || byName(a,b);
  };
  const mime = {jpg:'jpeg',jpeg:'jpeg',jfif:'jpeg',png:'png',gif:'gif',webp:'webp',
    avif:'avif',heic:'heic',heif:'heif',bmp:'bmp',apng:'apng'};
  const typeOf = path => mime[path.split('.').pop().toLowerCase()] || '';
  const zipName = name => /\.(zip|cbz)$/i.test(name);
  const skip = name => /(^|\/)(?:__MACOSX(?:\/|$)|\.)/.test(name) || !name;
  const view = b => new DataView(b);
  const piece = async (f,start,n) => view(await f.slice(start,start+n).arrayBuffer());
  const utf = new TextDecoder('utf-8',{fatal:true});
  function nameOf(bytes,flags){
    try{return utf.decode(bytes)}catch{
      if(!(flags & 2048)) try{return new TextDecoder('euc-kr').decode(bytes)}catch{}
      return new TextDecoder().decode(bytes);
    }
  }
  const crcTable=Uint32Array.from({length:256},(_,n)=>{
    for(let i=0;i<8;i++) n=(n&1)?(n>>>1)^0xedb88320:n>>>1;
    return n;
  });
  function crc32(a){
    let crc=-1;
    for(let i=0;i<a.length;i++) crc=(crc>>>8)^crcTable[(crc^a[i])&255];
    return (crc^-1)>>>0;
  }
  const fail = error => { throw new Error(error) };
  const invalid = 'ZIP 파일의 구조를 확인해 주세요.';
  function safe64(v,p){
    const n=Number(v.getBigUint64(p,true));
    if(!Number.isSafeInteger(n)) fail(invalid);
    return n;
  }
  async function directory(file){
    const tailSize=Math.min(65557,file.size), tail=await piece(file,file.size-tailSize,tailSize);
    let e=tailSize-22;
    while(e>=0 && (tail.getUint32(e,true)!==0x06054b50 || e+22+tail.getUint16(e+20,true)!==tailSize)) e--;
    if(e<0) fail(invalid);
    if(tail.getUint32(e+4,true)!==0) fail('분할 ZIP은 지원하지 않아요.');
    let count=tail.getUint16(e+10,true), size=tail.getUint32(e+12,true), pos=tail.getUint32(e+16,true);
    if(count===65535 || size===0xffffffff || pos===0xffffffff){
      const loc=await piece(file,file.size-tailSize+e-20,20);
      if(loc.getUint32(0,true)!==0x07064b50) fail(invalid);
      const z=await piece(file,safe64(loc,8),56);
      if(z.getUint32(0,true)!==0x06064b50 || z.getUint32(16,true)!==0) fail(invalid);
      count=safe64(z,32); size=safe64(z,40); pos=safe64(z,48);
    }
    if(pos+size>file.size || count>100000 || size>33554432) fail('ZIP 파일 목록이 너무 크거나 손상됐어요.');
    const v=await piece(file,pos,size);
    const list=[];
    let excluded=0,p=0;
    for(let i=0;i<count;i++){
      if(p+46>size || v.getUint32(p,true)!==0x02014b50) fail(invalid);
      const flags=v.getUint16(p+8,true), method=v.getUint16(p+10,true);
      const nl=v.getUint16(p+28,true), ex=v.getUint16(p+30,true), cm=v.getUint16(p+32,true);
      const start=p+46+nl, end=start+ex, next=end+cm;
      if(next>size) fail(invalid);
      const path=nameOf(new Uint8Array(v.buffer,p+46,nl),flags).replaceAll('\\','/');
      const name=file.name+'/'+path, crc=v.getUint32(p+16,true);
      let packed=v.getUint32(p+20,true), raw=v.getUint32(p+24,true), local=v.getUint32(p+42,true);
      for(let x=start;x+4<=end;){
        const tag=v.getUint16(x,true), len=v.getUint16(x+2,true);
        if(x+4+len>end) fail(invalid);
        if(tag===1){
          let off=x+4;
          const take=()=>{if(off+8>x+4+len)fail(invalid);off+=8;return safe64(v,off-8)};
          if(raw===0xffffffff) raw=take();
          if(packed===0xffffffff) packed=take();
          if(local===0xffffffff) local=take();
        }
        x+=4+len;
      }
      p=next;
      if(skip(path)||!typeOf(path)||path.endsWith('/')) continue;
      if((flags&1) || ![0,8].includes(method) || raw>134217728 || !raw || local+30+packed>pos || (method===0 && packed!==raw)){
        excluded++;continue;
      }
      if(method===8 && typeof DecompressionStream==='undefined'){excluded++;continue}
      let offset;
      async function read(limit=Infinity){
        if(offset===undefined){
          const h=await piece(file,local,30);
          if(h.getUint32(0,true)!==0x04034b50 || h.getUint16(8,true)!==method) fail(invalid);
          const data=local+30+h.getUint16(26,true)+h.getUint16(28,true);
          if(data+packed>pos) fail(invalid);
          offset=data;
        }
        const type='image/'+typeOf(path);
        if(method===0) return file.slice(offset,offset+Math.min(raw,limit),type);
        const stream=file.slice(offset,offset+packed).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        const reader=stream.getReader(), chunks=[];
        let n=0;
        try{
          for(;;){
            const {done,value}=await reader.read();
            if(done) break;
            if(n+value.length>raw) fail(invalid);
            chunks.push(value.subarray(0,Math.min(value.length,limit-n)));
            n+=value.length;
            if(n>=limit && limit<raw) break;
          }
        }finally{await reader.cancel().catch(()=>{})}
        if(n<Math.min(limit,raw)) fail(invalid);
        const blob=new Blob(chunks,{type});
        if(limit===Infinity && crc32(new Uint8Array(await blob.arrayBuffer()))!==crc) fail('압축된 이미지가 손상됐어요.');
        return blob;
      }
      list.push({name,size:raw,stamp:crc,read});
    }
    return {list,excluded};
  }
  async function collect(files){
    const pages=[], warnings=[];
    const sorted=Array.from(files,file=>({name:file.webkitRelativePath||file.name,file})).sort(order);
    for(const {name,file} of sorted){
      if(skip(name)) continue;
      if(zipName(name)){
        try{
          const {list,excluded}=await directory(file);
          if(excluded) warnings.push(file.name+' · 암호, 형식 또는 용량 제한으로 '+excluded+'장 제외');
          if(!list.length&&!excluded) warnings.push(file.name+' · 이미지가 없어요.');
          list.sort(order);
          for(const entry of list) pages.push(entry);
        }catch(e){warnings.push(file.name+' · '+(e.message||invalid))}
      }else if(typeOf(name)){
        pages.push({name,size:file.size,stamp:file.lastModified,read:async (limit=file.size)=>file.slice(0,limit,'image/'+typeOf(name))});
      }
    }
    return {pages,warnings};
  }
  // Dimensions require very few bytes for most images. Respect EXIF rotations in JPEG.
  function dimensions(buf){
    try{
      const v=view(buf), be=(p)=>v.getUint16(p), le=p=>v.getUint16(p,true);
      const ascii=(p,n)=>String.fromCharCode(...new Uint8Array(buf,p,n));
      if(v.getUint32(0)===0x89504e47) return [v.getUint32(16),v.getUint32(20)];
      if(ascii(0,3)==='GIF') return [le(6),le(8)];
      if(ascii(0,2)==='BM') return [v.getUint32(18,true),Math.abs(v.getInt32(22,true))];
      if(ascii(8,4)==='WEBP'){
        const hdr=ascii(12,4);
        if(hdr==='VP8X')return [(v.getUint32(24,true)&0xffffff)+1,(v.getUint32(27,true)&0xffffff)+1];
        if(hdr==='VP8 ')return [le(26)&16383,le(28)&16383];
        if(hdr==='VP8L'){const x=v.getUint32(21,true);return [(x&16383)+1,((x>>>14)&16383)+1]}
      }
      if(be(0)!==0xffd8)return null;
      let rotate=false;
      for(let p=2;p+8<=buf.byteLength;){
        if(v.getUint8(p++)!==255)break;
        while(v.getUint8(p)===255)p++;
        const mark=v.getUint8(p++),len=be(p);
        if(len<2 || mark===218)break;
        if(mark===225 && ascii(p+2,4)==='Exif'){
          const t=p+8,little=ascii(t,2)==='II', first=t+v.getUint32(t+4,little);
          for(let j=0;j<v.getUint16(first,little);j++){
            const pos=first+2+12*j;
            if(pos+12>p+len)break;
            if(v.getUint16(pos,little)===274) rotate=v.getUint16(pos+8,little)>=5;
          }
        }
        if(mark>=192 && mark<=207 && ![196,200,204].includes(mark)){
          const h=be(p+3), w=be(p+5);
          return rotate?[h,w]:[w,h];
        }
        p+=len;
      }
    }catch{}
    return null;
  }
  async function measure(item){
    const b=await item.read(8192);
    let d=dimensions(await b.arrayBuffer());
    if(!d && item.size>8192 && /\.jpe?g$/i.test(item.name))
      d=dimensions(await (await item.read(65536)).arrayBuffer());
    return d;
  }
  async function key(pages){
    const input=new TextEncoder().encode(JSON.stringify(pages.map(p=>[p.name,p.size,p.stamp])));
    if(globalThis.crypto?.subtle){
      const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',input));
      return Array.from(bytes.slice(0,16),c=>c.toString(16).padStart(2,'0')).join('');
    }
    return pages.length+'-'+crc32(input);
  }
  return {collect,dimensions,measure,key,directory,crc32};
})();
if(typeof module!=='undefined') module.exports=ReaderFiles;
