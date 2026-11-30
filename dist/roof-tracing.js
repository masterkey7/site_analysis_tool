import {project,unproject,distance} from './core.js';
import {captureSatellite} from './satellite-export.js';

// Overlap neighbouring captures so roofs straddling an interior seam can
// be seen in full. Previously accepted roofs mask duplicates on later tiles.
export function scanWindows(bounds){
  const {sw,ne}=bounds;
  const w=distance(sw,[ne[0],sw[1]]),h=distance(sw,[sw[0],ne[1]]);
  if(!(w>0&&h>0)||Math.max(w,h)>3600||w*h>6800000)throw Error('请在地图工作台选取街区尺度的分析范围。');
  const cols=Math.ceil(w/610),rows=Math.ceil(h/610),tiles=[];
  for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
    tiles.push([Math.max(0,col/cols-90/w),Math.max(0,row/rows-90/h),
      Math.min(1,(col+1)/cols+90/w),Math.min(1,(row+1)/rows+90/h)]);
  }
  return tiles;
}

// Screen fractions refer to the map rectangle, excluding its legend.
export async function traceWindow(sheet,box,AM,signal,progress){
  const a=project(sheet.area.bounds.sw),b=project(sheet.area.bounds.ne);
  const mapPoint=([x,y])=>[a[0]+x*(b[0]-a[0]),b[1]+y*(a[1]-b[1])];
  const [left,top]=mapPoint(box.slice(0,2)),[right,bottom]=mapPoint(box.slice(2));
  const span=Math.max(right-left,bottom-top,1024/(256*2**20));
  const x=(left+right-span)/2,y=(top+bottom-span)/2;
  const geo=([u,v])=>unproject([x+span*u,y+span*v]);
  if(distance(geo([0,.5]),geo([1,.5]))>850)throw Error('当前影像分块超过识别范围。');
  const metres=distance(geo([0,.5]),geo([1,.5]));
  const src=await captureSatellite({AM,bounds:{sw:geo([0,1]),ne:geo([1,0])},width:1024,height:1024,originalColor:true,signal,onProgress:progress});
  const blob=await (await fetch(src,{signal})).blob();
  progress('正在本机识别单栋屋面…');
  const token=await (await fetch('/api/bootstrap',{signal})).json();
  const deadline=Date.now()+150000;
  let response;
  while(true){
    response=await fetch('/api/trace-roofs',{method:'POST',signal,headers:{'Content-Type':'image/png','X-Atlas-Token':token.csrf},body:blob});
    if(response.status!==429||Date.now()>=deadline)break;
    progress('等待本机识别上一块影像…');
    await new Promise((resolve,reject)=>{
      const cancel=()=>{clearTimeout(timer);reject(signal.reason);};
      const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve();},2000);
      signal.addEventListener('abort',cancel,{once:true});
      if(signal.aborted)cancel();
    });
  }
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'描图失败');
  // Rasterize only local buildings, retaining courtyards as holes. Reject
  // overlap on area, including concave footprints with an external centroid.
  const canvas=document.createElement('canvas');canvas.width=canvas.height=512;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const draw=rings=>{
    ctx.beginPath();
    for(const ring of rings){ring.forEach(([u,v],i)=>ctx[i?'lineTo':'moveTo'](512*u,512*v));ctx.closePath();}
    ctx.fill('evenodd');
  };
  const local=r=>r.map(p=>{const [u,v]=project(p);return [(u-x)/span,(v-y)/span];});
  for(const building of sheet.area.buildings){
    if(!building.undergroundStation)draw(building.rings.map(local));
  }
  const existing=ctx.getImageData(0,0,512,512).data,added=[];
  ctx.clearRect(0,0,512,512);
  for(const c of sheet.area.context){
    if(c.kind==='water')draw(c.paths.map(local));
    if(c.kind==='major'||c.kind==='waterway'){
      ctx.lineWidth=(c.kind==='major'?10:3)*512/metres;
      ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();
      for(const r of c.paths) local(r).forEach(([u,v],i)=>ctx[i?'lineTo':'moveTo'](512*u,512*v));
      ctx.stroke();
    }
  }
  const transportAndWater=ctx.getImageData(0,0,512,512).data;
  for(const {ring,curves} of data.roofs){
    if(!ring.every(([u,v])=>x+u*span>=left&&x+u*span<=right&&y+v*span>=top&&y+v*span<=bottom))continue;
    const min=axis=>Math.max(0,Math.floor(512*Math.min(...ring.map(p=>p[axis]))));
    const max=axis=>Math.min(512,Math.ceil(512*Math.max(...ring.map(p=>p[axis]))));
    const l=min(0),t=min(1),w=max(0)-l,h=max(1)-t;
    if(!w||!h)continue;
    ctx.clearRect(l,t,w,h);draw([ring]);
    const mask=ctx.getImageData(l,t,w,h).data;
    let occupied=0,onRoadOrWater=0,total=0;
    for(let i=0;i<w*h;i++)if(mask[i*4+3]>127){
      const pixel=((t+Math.floor(i/w))*512+l+i%w)*4+3;
      total++;
      if(existing[pixel]>100)occupied++;
      if(transportAndWater[pixel]>100)onRoadOrWater++;
    }
    if(!total||total*(metres/512)**2<28||occupied/total>.12||onRoadOrWater/total>.18)continue;
    for(let i=0;i<w*h;i++)if(mask[i*4+3]>127)existing[((t+Math.floor(i/w))*512+l+i%w)*4+3]=255;
    const points=ring.map(geo);
    added.push({id:'roof/'+crypto.randomUUID(),source:'satellite-roof',use:'unknown',name:'',reason:'卫星屋面自动描图，建筑用途待核实',rings:[[...points,points[0]]],
      ...(curves?.length?{roofCurves:curves.map(c=>({...c,controls:c.controls.map(geo)}))}:{})});
  }
  return added;
}
