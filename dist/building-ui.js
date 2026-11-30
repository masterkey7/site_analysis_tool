import {categories,makeSheet,useOf,validateSheet,studyBounds,usableStudyBounds,reconcileFootprints,editableBuildings} from './building-model.js';
import {drawSheet,reviewFootprints} from './building-render.js';
import {pngFromSvg} from './png-export.js';
import {traceWindow,scanWindows} from './roof-tracing.js';
const $=id=>document.getElementById(id);
import {validateProject,project} from './core.js';
function currentSite(){
 try{
   const raw=localStorage.getItem('site-atlas-amap-v2');
   if(!raw)return null;
   const project=validateProject(JSON.parse(raw));
   if(!project.siteConfirmed)return null;
   let frame;
   try{frame=JSON.parse(sessionStorage.getItem('building-frame'));}catch{}
   const matches=frame?.siteConfirmed&&JSON.stringify(frame.boundary)===JSON.stringify(project.boundary);
   return {name:project.name,boundary:project.boundary,siteConfirmed:true,bounds:matches?frame.bounds:project.output};
 }catch{return null;}
}
const ctx=currentSite();
let sheet,plot,selected=new Set(),history=[],box=false,drag=null,serial=0,controller;
const status=s=>$('status').textContent=s;
const key=j=>'building-use/v1/'+(j.sample||JSON.stringify(j.boundary))+(j.variant==='satellite-trial'?'/satellite-trial'+(Number.isSafeInteger(j.revision)&&j.revision>1?'/v'+j.revision:''):'');
function persist(){
  try{const id=key(sheet.job);localStorage.setItem(id,JSON.stringify(sheet));localStorage.setItem('building-last',id);}
  catch{status('浏览器未能保存，请点击“保存项目”下载 JSON。');}
}
function previous(j){try{const raw=localStorage.getItem(key(j));return raw&&validateSheet(JSON.parse(raw));}catch{return null;}}
let review=null,reviewRequest=null,sdkPromise;
function reviewMessage(message){
  $('reviewStatus').textContent=message;$('reviewStatus').hidden=!message;
}
function closeReview(){
  reviewRequest?.abort();reviewRequest=null;
  $('reviewMode').checked=false;$('reviewControls').hidden=true;reviewMessage('');
}
function resetReview(){closeReview();review=null;}
function loadSatelliteSDK(){
  if(window.AMap?.Map)return Promise.resolve(window.AMap);
  if(!sdkPromise)sdkPromise=(async()=>{
    const config=await (await fetch('/api/bootstrap',{signal:AbortSignal.timeout(12000)})).json();
    if(!config.configured)throw Error('请先在地图工作台配置高德地图。');
    window._AMapSecurityConfig={serviceHost:location.origin+'/_AMapService'};
    return new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      const fail=()=>{clearTimeout(timer);script.remove();reject(Error('卫星地图加载失败，请检查网络后重试。'));};
      const timer=setTimeout(fail,20000);
      script.onload=()=>{clearTimeout(timer);window.AMap?.Map?resolve(window.AMap):fail();};script.onerror=fail;
      script.src='https://webapi.amap.com/maps?v=2.0&key='+encodeURIComponent(config.key);document.head.append(script);
    });
  })().catch(error=>{sdkPromise=null;throw error;});
  return sdkPromise;
}
let scanTask=null;
function stopScan(){
  scanTask?.abort();
  scanTask=null;
}
function scanMessage(text){
  $('scanProgress').textContent=text;
  $('traceStatus').textContent=text;
  $('traceStatus').hidden=!text;
}
async function scanArea(target){
  stopScan();
  const task=new AbortController(),signal=task.signal;
  scanTask=task;
  $('scanRetry').hidden=true;
  try{
    const {bounds,buildings}=target.area,windows=scanWindows(bounds);
    const extent=[...bounds.sw,...bounds.ne].join(',');
    let state=target.roofScan;
    if(state?.version!==1||state.extent!==extent||!Number.isInteger(state.done)||state.done<0||state.done>windows.length){
      state=target.roofScan={version:1,extent,done:0};
    }
    const summary=()=> '全范围描图完成 · 卫星补绘 '+editableBuildings(target).filter(b=>b.source==='satellite-roof').length+' 栋';
    if(state.done===windows.length){scanMessage(summary());return;}
    paint();
    scanMessage('正在加载卫星影像，自动描绘整个取图范围…');
    const AM=await loadSatelliteSDK();
    signal.throwIfAborted();
    while(state.done<windows.length){
      const index=state.done;
      const message=text=>{if(!signal.aborted)scanMessage('自动描图 '+(index+1)+' / '+windows.length+' · '+text);};
      const roofs=await traceWindow(target,windows[index],AM,signal,message);
      signal.throwIfAborted();
      if(buildings.length+roofs.length+(target.archiveRoofs?.length||0)>30000)throw Error('建筑数量超出项目容量，请缩小取图范围。');
      buildings.push(...roofs);
      state.done++;
      if(state.done===windows.length)reconcileFootprints(target);
      persist();paint();
    }
    scanMessage(summary());
  }catch(error){
    if(!signal.aborted){
      scanMessage('全范围描图未完成 · '+error.message);
      $('scanRetry').hidden=false;
    }
  }finally{
    if(scanTask===task){scanTask=null;paint();}
  }
}
$('scanRetry').onclick=()=>{if(sheet&&!scanTask)scanArea(sheet);};
const reviewOptions=()=>({review:$('reviewMode').checked?review:null,showOutlines:$('reviewLines').checked,showGaps:$('reviewGaps').checked});
$('reviewMode').onchange=async()=>{
  if(!$('reviewMode').checked){closeReview();if(review?.stale)review=null;paint();return;}
  const request=new AbortController();reviewRequest=request;const {signal}=request;
  reviewMessage('正在对齐当前范围的卫星影像…');paint();
  try{
    if(!review){
      const AM=await loadSatelliteSDK();signal.throwIfAborted();
      const result=await reviewFootprints(sheet,AM,signal,message=>{if(!signal.aborted)reviewMessage(message);});
      signal.throwIfAborted();review=result;
    }
    $('reviewControls').hidden=false;
    reviewMessage('待核对 '+review.blocks.length+' 片。请对照屋顶确认；植被和硬地也可能入选。');
  }catch(error){if(signal.aborted)return;closeReview();reviewMessage('核对未完成：'+error.message);}
  if(reviewRequest===request)reviewRequest=null;
  if(!signal.aborted||!$('reviewMode').checked)paint();
};
$('reviewLines').onchange=$('reviewGaps').onchange=()=>paint();
async function fetchBuildingArea(job,signal){
  const token=await (await fetch('/api/bootstrap',{signal})).json();
  const r=await fetch('/api/building-use',{method:'POST',signal,headers:{'Content-Type':'application/json','X-Atlas-Token':token.csrf},
    body:JSON.stringify({name:job.name,bounds:job.bounds,boundary:job.boundary,siteConfirmed:job.siteConfirmed})});
  const result=await r.json();if(!r.ok)throw Error(result.error||'地图数据查询失败');
  return result;
}
let transportRequest=null;
$('updateTransport').onclick=async()=>{
  const target=sheet;
  if(!target||target.job.sample||transportRequest)return;
  const request=new AbortController();transportRequest=request;paint();
  status('正在读取当前范围的道路和铁路…');
  try{
    const fresh=await fetchBuildingArea({...target.job,bounds:target.area.bounds},request.signal);
    if(sheet!==target)return;
    if(fresh.transportVersion!==1)throw Error('请重启新版工作台服务后重试');
    const water=c=>c.kind==='water'||c.kind==='waterway';
    const updated={...target.area,context:[...target.area.context.filter(water),...fresh.context.filter(c=>!water(c))],transportVersion:1};
    validateSheet({...target,area:updated});
    target.area=updated;resetReview();persist();status('道路与铁路已更新');
  }catch(e){if(sheet===target&&!request.signal.aborted)status('交通底图更新失败：'+e.message);}
  finally{if(transportRequest===request){transportRequest=null;paint();}}
};
function setSheet(value,msg){
  transportRequest?.abort();transportRequest=null;
  stopScan();resetReview();
  sheet=validateSheet(value);reconcileFootprints(sheet);drag=null;selected.clear();history=[];status(msg);persist();paint();scanArea(sheet);
}
function paint(){
  $('updateTransport').hidden=!sheet||!!sheet.job.sample||sheet.area.transportVersion===1;
  $('updateTransport').disabled=!!transportRequest;
  $('scanProgress').hidden=!scanTask;
  $('mapHost').setAttribute('aria-busy',String(!!scanTask));
  $('reviewMode').disabled=!sheet||!!scanTask;
  const reviewing=$('reviewMode').checked;
  $('palette').closest('section').hidden=reviewing||!!scanTask;
  $('single').closest('section').hidden=!!scanTask || (reviewing&&!review);
  if(!sheet){for(const id of ['save','svg','png','apply','accept','undo'])$(id).disabled=true;return;}
  const {area,edits,colors}=sheet;
  $('empty').hidden=true;$('project').textContent=sheet.job.name;
  plot=drawSheet(sheet,{selected,hints:$('hints').checked,...reviewOptions()});
  $('mapHost').innerHTML=plot.svg;
  const visible=editableBuildings(sheet);
  const surface=visible.filter(b=>b.undergroundStation!==true);
  $('stationLayer').hidden=surface.length===visible.length;
  $('stationOutline').checked=sheet.showUndergroundStations===true;
  const total=surface.length,known=surface.filter(b=>useOf(b,edits)!=='unknown').length;
  $('stats').textContent=total+' 个建筑对象 · 已分类 '+known+' · 未分类 '+(total-known);
  $('palette').replaceChildren();
  for(const [id,[name]] of Object.entries(categories)){
    if(!surface.some(b=>useOf(b,edits)===id))continue;
    const label=document.createElement('label'),input=document.createElement('input');
    input.type='color';input.value=colors[id];input.title='调整全图'+name+'颜色';input.onchange=()=>{checkpoint();colors[id]=input.value;persist();paint();};
    label.append(input,document.createTextNode(name));$('palette').append(label);
  }
  const picked=visible.filter(b=>selected.has(b.id)),f=picked[0];
  $('remove').disabled=!picked.length;
  $('picked').textContent=picked.length===1?(f.name||'建筑')+' · '+f.id:'已选 '+picked.length+' 栋';
  $('reason').textContent=picked.length===1?((f.source==='satellite-roof'?'来源：卫星影像试补 · ':'来源：OSM · ')+f.reason+(Object.hasOwn(edits,f.id)?' · 已人工校正':'')+(f.candidate?' · 所在片区提示：'+categories[f.candidate][0]:'')):'';
  if(picked.length===1)$('use').value=useOf(f,edits);
  $('save').disabled=false;$('svg').disabled=$('png').disabled=!!scanTask||(reviewing&&!review);$('apply').disabled=!picked.length;
  $('accept').disabled=!picked.some(b=>b.candidate&&useOf(b,edits)==='unknown');$('undo').disabled=!history.length;
}
function checkpoint(){
  history.push({edits:{...sheet.edits},colors:{...sheet.colors},placement:{...sheet.placement},selected:[...selected]});
  if(history.length>35)history.shift();
}
function finishEdit(){
  // The photo stays aligned while correcting individual buildings.
  if(review){review.blocks=[];review.stale=true;reviewMessage('轮廓位置已更新');}
  persist();paint();
  if(sheet.roofScan && !scanTask && $('scanRetry').hidden)
    scanMessage('全范围描图完成 · 卫星补绘 '+editableBuildings(sheet).filter(b=>b.source==='satellite-roof').length+' 栋');
}
async function load(sample){
  const job=sample?{sample,name:sample==='hangzhou'?'杭州奥体 · 街区样例':'金华罗店 · 街区样例',boundary:[]}:ctx&&{...ctx,bounds:studyBounds(ctx,$('studyRange').value)};
  if(!job || (!sample&&!job.siteConfirmed)){status('请先在地图工作台确认场地边界和出图范围。');return;}
  const active=sheet && JSON.stringify(job.boundary)===JSON.stringify(sheet.job.boundary) && job.sample===sheet.job.sample ? sheet : null;
  if(active?.job.variant){job.variant=active.job.variant;job.revision=active.job.revision;}
  controller?.abort();controller=new AbortController();const signal=controller.signal,id=++serial;
  stopScan();resetReview();scanMessage('');$('scanRetry').hidden=true;
  if(sheet){
   sheet=null;plot=null;selected.clear();history=[];$('mapHost').replaceChildren();$('empty').hidden=false;
   $('project').textContent='';$('stats').textContent='';$('palette').replaceChildren();$('stationLayer').hidden=true;
   $('picked').textContent='未选择建筑';$('reason').textContent='';paint();
 }
 status('正在读取'+job.name+'的建筑轮廓…');
  try{
    let area,old=active||previous(job);
    if(sample){const r=await fetch('/building-'+sample+'.json',{signal});if(!r.ok)throw Error('样例读取失败');area=await r.json();}
    else{
      area=await fetchBuildingArea(job,signal);
    }
    if(id!==serial)return;
    const next=makeSheet(area,job);
    if(old){next.placement={...old.placement};next.showUndergroundStations=old.showUndergroundStations===true;next.colors=old.colors;for(const b of area.buildings)if(Object.hasOwn(old.edits,b.id))next.edits[b.id]=old.edits[b.id];}
    // Preserve edits even for buildings outside a temporarily smaller viewport.
    if(old?.archiveEdits)next.archiveEdits={...old.archiveEdits};
    if(old){next.archiveEdits={...next.archiveEdits,...old.edits};for(const b of area.buildings){if(Object.hasOwn(next.archiveEdits,b.id))next.edits[b.id]=next.archiveEdits[b.id];}}
    if(old){
      const {sw,ne}=area.bounds;
      const roofs=[...old.area.buildings.filter(b=>b.source==='satellite-roof'),...(old.archiveRoofs||[])];
      next.roofScan=old.roofScan;
      next.archiveRoofs=[];
      for(const roof of roofs){
        const r=roof.rings[0],xs=r.map(p=>p[0]),ys=r.map(p=>p[1]);
        if(Math.max(...xs)>=sw[0]&&Math.min(...xs)<=ne[0]&&Math.max(...ys)>=sw[1]&&Math.min(...ys)<=ne[1]){
          area.buildings.push(roof);if(Object.hasOwn(next.archiveEdits,roof.id))next.edits[roof.id]=next.archiveEdits[roof.id];
        }else next.archiveRoofs.push(roof);
      }
    }
    setSheet(next,(sample?'街区样例 · ':'当前场地 · ')+(area.buildings.length?'已载入 OSM 建筑':'此范围未取得完整建筑轮廓')+(area.incomplete?' · 跳过不完整几何 '+area.incomplete+' 条':'')+(area.incompleteWater?' · 部分水域岸线未取全':''));
  }catch(e){if(id!==serial||signal.aborted)return;const old=previous(job);
    if(old&&!sample&&JSON.stringify(old.area.bounds)===JSON.stringify(job.bounds)){setSheet(old,'查询失败，显示上次保存的数据：'+old.area.retrievedAt);return;}
    status((e.message||'查询失败')+(sheet?'。当前仍显示 '+sheet.job.name:''));
  }
}
for(const [k,[name]] of Object.entries(categories))$('use').add(new Option(name,k));
if(ctx){
 $('studyControls').hidden=false;
 const ranges=Array.from($('studyRange').options);
 for(const option of ranges)option.disabled=!usableStudyBounds(studyBounds(ctx,option.value),ctx.boundary);
 const first=ranges.find(o=>!o.disabled);
 if(first)$('studyRange').value=first.value;
 $('current').disabled=!first;
}
$('current').onclick=()=>load(null);$('hz').onclick=()=>load('hangzhou');$('jh').onclick=()=>load('luodian');
$('clear').onclick=()=>{selected.clear();paint();};$('hints').onchange=paint;
$('stationOutline').onchange=()=>{if(sheet){selected.clear();sheet.showUndergroundStations=$('stationOutline').checked;persist();paint();}};
function mode(v){box=v;$('single').setAttribute('aria-pressed',String(!v));$('box').setAttribute('aria-pressed',String(v));$('mapHost').classList.toggle('boxed',v);}
$('single').onclick=()=>mode(false);$('box').onclick=()=>mode(true);
function svgPoint(ev){const svg=$('mapHost').querySelector('svg'),matrix=svg?.getScreenCTM();if(!matrix)return null;return new DOMPoint(ev.clientX,ev.clientY).matrixTransform(matrix.inverse());}
const host=$('mapHost');
host.onpointerdown=e=>{
  if(!sheet||scanTask||drag||e.button!==0||!e.isPrimary)return;
  const p=svgPoint(e);if(!p)return;
  host.focus({preventScroll:true});
  if(!box){
    const target=e.target.closest('[data-object],[data-station]');
    if(!e.shiftKey)selected.clear();
    const id=target?.dataset.object||target?.dataset.station;
    if(id){
      if(e.shiftKey&&selected.has(id))selected.delete(id);else selected.add(id);
    }
    if(!id||e.shiftKey){paint();return;}
    drag={id,p,pointer:e.pointerId,element:target,clientX:e.clientX,clientY:e.clientY,moved:false};
  }else{
    const svg=host.querySelector('svg'),r=document.createElementNS(svg.namespaceURI,'rect');
    r.setAttribute('fill','#45756133');r.setAttribute('stroke','#416a57');svg.append(r);
    drag={p,r,pointer:e.pointerId};
  }
  host.setPointerCapture(e.pointerId);
};
host.onpointermove=e=>{
  if(!drag||e.pointerId!==drag.pointer)return;
  const q=svgPoint(e);if(!q)return;
  const {p,r,element}=drag;
  if(element){
    if(!drag.moved&&Math.hypot(e.clientX-drag.clientX,e.clientY-drag.clientY)<3)return;
    drag.moved=true;element.setAttribute('transform','translate('+(q.x-p.x)+' '+(q.y-p.y)+')');
  }else{
    for(const [k,v] of Object.entries({x:Math.min(p.x,q.x),y:Math.min(p.y,q.y),width:Math.abs(q.x-p.x),height:Math.abs(q.y-p.y)}))r.setAttribute(k,v);
  }
};
host.onpointerup=e=>{
  if(!drag||e.pointerId!==drag.pointer)return;
  const q=svgPoint(e),{id,p,moved}=drag;drag=null;
  if(!q){paint();return;}
  if(id){
    if(moved){
      checkpoint();
      const sw=project(sheet.area.bounds.sw),ne=project(sheet.area.bounds.ne);
      const previous=sheet.placement?.[id]?.offset||[0,0];
      sheet.placement??={};
      sheet.placement[id]={offset:[previous[0]+(q.x-p.x)*(ne[0]-sw[0])/plot.width,
        previous[1]+(q.y-p.y)*(sw[1]-ne[1])/plot.mapHeight]};
      finishEdit();
    }else paint();
    return;
  }
  const x1=Math.min(p.x,q.x),x2=Math.max(p.x,q.x),y1=Math.min(p.y,q.y),y2=Math.max(p.y,q.y);
  if(!e.shiftKey)selected.clear();
  for(const [id,b] of plot.bounds)if(b[0]>=x1&&b[1]>=y1&&b[2]<=x2&&b[3]<=y2)selected.add(id);
  paint();
};
host.onlostpointercapture=host.onpointercancel=()=>{if(drag){drag=null;paint();}};
function removeSelected(){
  if(!sheet||scanTask||!selected.size||drag)return;
  checkpoint();sheet.placement??={};
  for(const id of selected)sheet.placement[id]={...sheet.placement[id],deleted:true};
  selected.clear();finishEdit();
}
$('remove').onclick=removeSelected;
document.addEventListener('keydown',e=>{
  if(!sheet||scanTask||drag||e.isComposing||e.altKey||e.defaultPrevented)return;
  if(e.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])'))return;
  if(e.ctrlKey || e.metaKey){
    if(!e.shiftKey && e.key.toLowerCase()==='z' && history.length){
      e.preventDefault();
      if(!e.repeat)undoEdit();
    }
    return;
  }
  if((e.key==='Delete'||e.key==='Backspace')&&selected.size){e.preventDefault();if(!e.repeat)removeSelected();}
});
function apply(candidate){if(!sheet||!selected.size)return;checkpoint();for(const b of sheet.area.buildings){
  if(!selected.has(b.id))continue;
  if(!candidate)sheet.edits[b.id]=$('use').value;
  else if(b.candidate&&useOf(b,sheet.edits)==='unknown')sheet.edits[b.id]=b.candidate;
}persist();paint();}
$('apply').onclick=()=>apply(false);$('accept').onclick=()=>apply(true);$('undo').onclick=undoEdit;
function undoEdit(){
  const old=history.pop();if(!old)return;
  sheet.edits=old.edits;sheet.colors=old.colors;sheet.placement=old.placement;
  selected=new Set(old.selected);finishEdit();
}
function download(blob,ext){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=sheet.job.name+($('reviewMode').checked&&ext!=='json'?'-建筑轮廓核对.':'-建筑功能.')+ext;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);}
$('save').onclick=()=>download(new Blob([JSON.stringify(sheet)],{type:'application/json'}),'json');
$('open').onclick=()=>$('file').click();
$('file').onchange=async e=>{const f=e.target.files[0];try{if(!f)return;if(f.size>32000000)throw Error('项目超过 32 MB');const s=validateSheet(JSON.parse(await f.text()));++serial;controller?.abort();setSheet(s,'项目已导入');}catch(err){status(err.message);}finally{e.target.value='';}};
async function output(png){try{const drawing=drawSheet(sheet,reviewOptions()),blob=new Blob([drawing.svg],{type:'image/svg+xml;charset=utf-8'});
 if(!png){download(blob,'svg');return;}const width=4800,height=Math.round(width*drawing.height/drawing.width);download(await pngFromSvg(blob,width,height,new AbortController().signal),'png');
}catch(e){status('导出失败：'+e.message);}}
$('svg').onclick=()=>output(false);$('png').onclick=()=>output(true);
paint();
const sample=new URLSearchParams(location.search).get('sample');
if(['hangzhou','luodian'].includes(sample))load(sample);
else if(ctx?.siteConfirmed){
 let last;
 try{const raw=localStorage.getItem(localStorage.getItem('building-last'));if(raw)last=validateSheet(JSON.parse(raw));}catch{}
 if(last && JSON.stringify(last.job.boundary)===JSON.stringify(ctx.boundary))setSheet(last,'已恢复建筑功能项目');
 else if(!$('current').disabled)load(null);
 else status('当前范围过大。请回到地图，放大到包含场地中心的街区范围。');
}
else{try{const saved=localStorage.getItem(localStorage.getItem('building-last'));if(saved)setSheet(JSON.parse(saved),'已恢复建筑功能项目');}catch{status('请重新导入建筑功能项目。');}}
