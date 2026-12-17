'use strict';
// Store document coordinates separately from the small number of attached images.
class BookLayout {
  constructor(pages,width,gap){
    this.pages=pages;
    this.y=new Float64Array(pages.length+1);
    this.reflow(width,gap);
  }
  reflow(width=this.width,gap=this.gap){
    this.width=width;this.gap=gap;
    let offset=0;
    for(let i=0;i<this.pages.length;i++){
      const page=this.pages[i];
      const ratio=page.w && page.h ? page.h/page.w : 1.45;
      this.y[i]=offset;
      offset+=Math.max(1,Math.round(width*ratio))+gap;
    }
    this.y[this.pages.length]=this.end=offset-gap;
  }
  height(i){return this.y[i+1]-this.y[i]-(i===this.pages.length-1?0:this.gap)}
  index(y){
    let a=0,b=this.pages.length;
    while(b-a>1){
      const mid=(a+b)>>1;
      if(this.y[mid]<=y)a=mid;else b=mid;
    }
    return a;
  }
  point(y){
    const i=this.index(y);
    return {i,f:Math.min(.99999,Math.max(0,(y-this.y[i])/this.height(i)))};
  }
  top({i,f=0}){return this.y[i]+f*this.height(i)}
  visible(y,h,dir){
    const first=this.index(y), last=this.index(y+h-1);
    const result=[];
    for(let i=first;i<=last;i++)result.push(i);
    // Prefetch only a few neighbors, limited by estimated decoded pixel count.
    let pixels=result.reduce((sum,i)=>sum+(this.pixels(i)),0);
    for(const d of [dir,-dir,dir*2,dir*3,-dir*2]){
      const i=d>0?last+d:first+d;
      if(i<0 || i>=this.pages.length || pixels+this.pixels(i)>24000000)continue;
      if(this.y[i]>y+h*3.2 || this.y[i+1]<y-h*2.2)continue;
      result.push(i);pixels+=this.pixels(i);
    }
    return result;
  }
  singleWindow(i,dir){
    const result=[i];
    let pixels=this.pixels(i);
    for(const n of [i+dir,i-dir]){
      if(n<0||n>=this.pages.length||pixels+this.pixels(n)>24000000)continue;
      pixels+=this.pixels(n);result.push(n);
    }
    return result;
  }
  // Leave short pages centred over the toolbar. Long strips retain native scrolling.
  singleFrame(i,available,f=0){
    const height=this.height(i);
    return {
      offset:Math.max(0,Math.floor((available-height)/2)),
      extent:Math.max(available,height),
      scroll:Math.max(0,Math.min(height*f,height-available))
    };
  }
  pixels(i){const p=this.pages[i];return p.w?p.w*p.h:2500000}
}
if(typeof module!=='undefined')module.exports=BookLayout;
