import {project,unproject,distance} from './core.js';
import {captureSatellite} from './satellite-export.js';
import {categories,useOf,editableBuildings} from './building-model.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
export function drawSheet(sheet,{selected=new Set(),hints=false,review=null,showOutlines=true,showGaps=true,traceCandidates=[],ignoredRoofs=new Set()}={}){
  const {area,colors,edits,job}=sheet;
  const buildings=editableBuildings(sheet);
  const sw=project(area.bounds.sw),ne=project(area.bounds.ne);
  const W=1200,H=Math.max(100,Math.min(3200,W*(sw[1]-ne[1])/(ne[0]-sw[0])));
  const xy=p=>{const q=project(p);return [(q[0]-sw[0])/(ne[0]-sw[0])*W,(ne[1]-q[1])/(ne[1]-sw[1])*H].map(x=>+x.toFixed(2));};
  const path=(rings,closed)=>rings.map(r=>r.map((p,i)=>(i?'L':'M')+xy(p).join(',')).join(' ')+(closed?'Z':'')).join(' ');
  function roofPath(building){
    if(!building.roofCurves?.length)return path(building.rings,true);
    const arcs=new Map(building.roofCurves.map(c=>[c.start,c])),outer=building.rings[0];
    let d='M'+xy(outer[0]);
    for(let i=0;i<outer.length-1;){
      const c=arcs.get(i);
      if(c){d+=' C'+xy(c.controls[0])+' '+xy(c.controls[1])+' '+xy(outer[c.end]);i=c.end;}
      else d+=' L'+xy(outer[++i]);
    }
    return d+' Z '+path(building.rings.slice(1),true);
  }
  const byClass=new Map();const bounds=new Map();
  const stationPaths=[];
  for(const b of buildings){
    if(b.undergroundStation===true){
      if(sheet.showUndergroundStations===true)stationPaths.push('<path data-station="'+esc(b.id)+'" stroke-width="'+(selected.has(b.id)?4:2)+'" d="'+roofPath(b)+'"><title>'+esc(b.name||'地下站体')+'</title></path>');
      continue;
    }
    const k=useOf(b,edits);if(!byClass.has(k))byClass.set(k,[]);
    const box=[Infinity,Infinity,-Infinity,-Infinity];for(const r of b.rings)for(const p of r){const [x,y]=xy(p);box[0]=Math.min(x,box[0]);box[1]=Math.min(y,box[1]);box[2]=Math.max(x,box[2]);box[3]=Math.max(y,box[3]);}bounds.set(b.id,box);
    const active=selected.has(b.id),candidate=hints&&b.candidate&&k==='unknown';
    byClass.get(k).push('<path data-object="'+esc(b.id)+'" d="'+roofPath(b)+'" fill="'+colors[k]+'" fill-rule="evenodd" stroke="'+(active?'#182f2b':candidate?colors[b.candidate]:'#6e726a')+'" stroke-width="'+(active?3:candidate?2:0.65)+'" '+(candidate?'stroke-dasharray="4 2"':'')+'><title>'+esc(b.name||categories[k][0])+'</title></path>');
  }
  const roadInk = '#454440';
  const railInk='#969a97', pendingInk='#a6a9a6';
  const contextStyles = [
    {kind: 'water', fill: '#c5dce1', stroke: '#c5dce1', width: 1},
    {kind: 'waterway', fill: 'none', stroke: '#b7d4db', width: 2},
    {kind: 'rail', fill:'none', stroke:railInk,width:1.2},
    {kind: 'siding',fill:'none',stroke:'#aaadaa',width:.85},
    {kind: 'constructionRoad',fill:'none',stroke:pendingInk,width:1.65},
    {kind: 'road', fill: 'none', stroke: '#d3d2ca', width: 1.25},
    {kind: 'major', fill: 'none', stroke: roadInk, width: 11}
  ];
  const layers = contextStyles.map(({kind, fill, stroke, width}) => {
    if(kind==='water'){
      const faces=area.context.filter(c=>c.kind===kind).map(c=>'<path d="'+path(c.paths,true)+'"/>').join('');
      return '<g id="context-water" fill="'+fill+'" fill-rule="evenodd" stroke="'+stroke+'" stroke-width="'+width+'">'+faces+'</g>';
    }
    const d = area.context.filter(c => !c.bridgeLevel && (c.kind==='rail' && c.siding?'siding':c.kind)===kind)
      .map(c => path(c.paths,false)).join(' ');
    const dash=kind==='constructionRoad'?' stroke-dasharray="5 4"':'';
    return '<path id="context-' + kind + '" d="' + d + '" fill="' + fill +
      '" fill-rule="evenodd" stroke="' + stroke + '" stroke-width="' + width +
      '"'+dash+' stroke-linejoin="round" stroke-linecap="round"/>';
  }).join('');
  const bridges=area.context.filter(c=>c.bridgeLevel);
  // At a shared level draw all casings before the decks to keep joins continuous.
  const decks=[...new Set(bridges.map(c=>c.bridgeLevel))].sort((a,b)=>a-b).map(level=>{
    const segments=bridges.filter(c=>c.bridgeLevel===level);
    const bands=contextStyles.flatMap(style=>{
      const d=segments.filter(c=>c.kind===style.kind).map(c=>path(c.paths,false)).join(' ');
      return d ? [{...style,d}] : [];
    });
    const edges=bands.map(b=>'<path d="'+b.d+'" stroke="#fffefa" stroke-width="'+(b.width+2.8)+'"/>');
    const fills=bands.map(b=>'<path d="'+b.d+'" stroke="'+b.stroke+'" stroke-width="'+b.width+'"'+(b.kind==='constructionRoad'?' stroke-dasharray="5 4"':'')+'/>');
    return '<g fill="none" stroke-linejoin="round" stroke-linecap="butt" pointer-events="none">'+edges.join('')+fills.join('')+'</g>';
  }).join('');
  const keys=Object.keys(categories).filter(k=>byClass.has(k));
  const objs=keys.map(k=>'<g id="use-'+k+'" aria-label="'+categories[k][0]+'">'+byClass.get(k).join('')+'</g>').join('');
  const stations=stationPaths.length?'<g aria-label="地下站体轮廓" fill="none" stroke="#667787" stroke-width="2" stroke-dasharray="6 4" pointer-events="stroke">'+stationPaths.join('')+'</g>':'';
  let site='';
  if(job.boundary?.length){
    const bb=job.boundary.map(xy);const x=bb.reduce((s,p)=>s+p[0],0)/bb.length,y=bb.reduce((s,p)=>s+p[1],0)/bb.length;
    site='<g pointer-events="none"><path d="'+path([job.boundary],true)+'" fill="none" stroke="#d84c39" stroke-width="3" stroke-dasharray="8 5"/><text x="'+x+'" y="'+y+'" text-anchor="middle" fill="#c74131" stroke="white" stroke-width="3" paint-order="stroke" font-size="15" font-weight="bold">SITE</text></g>';
  }
  const hasWater=area.context.some(c=>c.kind==='water'||c.kind==='waterway');
  const waterIndex=keys.length+(stations?1:0);
  const waterX=22+waterIndex%7*162,waterY=H+24+Math.floor(waterIndex/7)*26;
  const waterLegend=hasWater?'<rect x="'+waterX+'" y="'+(waterY-13)+'" width="15" height="15" fill="#c5dce1"/><text x="'+(waterX+23)+'" y="'+waterY+'" font-size="15">水体</text>':'';
  const lineKeys=[];
  if(area.context.some(c=>c.kind==='rail'))lineKeys.push(['铁路','<path d="M0 -6h16 M0 -3h16" stroke="'+railInk+'"/>']);
  if(bridges.length)lineKeys.push(['跨线桥','<path d="M0 -5h16" stroke="'+roadInk+'" stroke-width="5"/>']);
  if(area.context.some(c=>c.kind==='constructionRoad'))lineKeys.push(['道路（待核实）','<path d="M0 -5h16" stroke="'+pendingInk+'" stroke-width="2" stroke-dasharray="4 2"/>']);
  const firstLine=waterIndex+Number(hasWater);
  const lineLegend=lineKeys.map(([label,symbol],j)=>{
    const i=firstLine+j;
    return '<g transform="translate('+(22+i%7*162)+' '+(H+24+Math.floor(i/7)*26)+')">'+symbol+'<text x="23" font-size="15">'+label+'</text></g>';
  }).join('');
  const footer=67+26*Math.max(0,Math.ceil((firstLine+lineKeys.length)/7)-1);
  const legend=keys.map((k,i)=>{const x=22+i%7*162,y=H+24+Math.floor(i/7)*26;return '<rect x="'+x+'" y="'+(y-13)+'" width="15" height="15" fill="'+colors[k]+'"/><text x="'+(x+23)+'" y="'+y+'" font-size="15">'+categories[k][0]+'</text>';}).join('');
  const stationX=22+keys.length%7*162,stationY=H+24+Math.floor(keys.length/7)*26;
  const stationLegend=stations?'<path d="M'+stationX+' '+(stationY-6)+'h18" stroke="#667787" stroke-width="2" stroke-dasharray="6 4"/><text x="'+(stationX+23)+'" y="'+stationY+'" font-size="15">地下站体</text>':'';
  const h=H+footer;
  const sourceNote=buildings.some(b=>b.source==='satellite-roof')?' · 卫星试补：高德影像 / HOT fAIr DINOv3-S':'';
  if(review){
    const overlays=showGaps?review.blocks.map(b=>'<path d="'+b+'" fill="#ffab00" fill-opacity=".30"/>').join(''):'';
    const outlines=showOutlines?buildings.filter(b=>!b.undergroundStation).map(b=>'<path data-object="'+esc(b.id)+'" pointer-events="all" stroke="'+(selected.has(b.id)?'#ffe000':'#28ffcd')+'" d="'+roofPath(b)+'"/>').join(''):'';
    const candidates=traceCandidates.map(b=>'<path data-trace="'+esc(b.id)+'" d="'+roofPath(b)+'" fill="'+(ignoredRoofs.has(b.id)?'#999':'#ffe000')+'" fill-opacity=".27" stroke="'+(ignoredRoofs.has(b.id)?'#888':'#ffe000')+'" stroke-width="2" fill-rule="evenodd"/>').join('');
    const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+W+' '+(H+67)+'" width="'+W+'" height="'+(H+67)+'" font-family="Microsoft YaHei,sans-serif"><defs><clipPath id="review-frame"><rect width="'+W+'" height="'+H+'"/></clipPath></defs><rect width="100%" height="100%" fill="#fffefa"/><g clip-path="url(#review-frame)"><image width="'+W+'" height="'+H+'" preserveAspectRatio="none" href="'+review.image+'"/><g transform="scale('+W/review.cols+' '+H/review.rows+')">'+overlays+'</g><g fill="none" stroke="#28ffcd" stroke-width="1.7">'+outlines+'</g>'+candidates+site+'</g><text x="22" y="'+(H+25)+'" font-size="15">'+(showOutlines?'青线 · 已有地上建筑轮廓　':'')+(showGaps?'琥珀色 · 疑似缺少轮廓，需核对':'')+'</text><text x="22" y="'+(H+54)+'" font-size="12">影像 © 高德地图　轮廓 © OpenStreetMap contributors · ODbL</text><text x="1177" y="'+(H+54)+'" text-anchor="end" font-size="12">'+esc(job.name)+'</text></svg>';
    return {svg,bounds,width:W,height:H+67,mapHeight:H};
  }
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+W+' '+h+'" width="'+W+'" height="'+h+'" font-family="Microsoft YaHei, sans-serif"><defs><clipPath id="frame"><rect width="'+W+'" height="'+H+'"/></clipPath></defs><rect width="100%" height="100%" fill="#fffefa"/><g clip-path="url(#frame)">'+layers+objs+decks+stations+site+'</g><path d="M0 '+H+'H1200" stroke="#dfdfd7"/>' +legend+stationLegend+waterLegend+lineLegend+'<text x="22" y="'+(h-11)+'" font-size="12" fill="#616961">© OpenStreetMap contributors · ODbL · openstreetmap.org/copyright'+sourceNote+'</text><text x="1177" y="'+(h-11)+'" text-anchor="end" font-size="12" fill="#616961">'+esc(job.name)+'</text></svg>';
  return {svg,bounds,width:W,height:h,mapHeight:H};
}

// Partition the image along mapped streets and waterways. Texture in the
// uncovered portion is a review cue only; it cannot establish a building use.
export function findReviewBlocks(barriers, footprints, photo, cols, rows, pixelArea){
  const seen=new Uint8Array(cols*rows),blocks=[];
  for(let seed=0;seed<seen.length;seed++){
    if(seen[seed]||barriers[seed*4+3]>90)continue;
    const patch=[seed];seen[seed]=1;
    let mapped=0,textured=0;
    for(let i=0;i<patch.length;i++){
      const p=patch[i],x=p%cols,y=Math.floor(p/cols);
      if(footprints[p*4+3]>90)mapped++;
      else if(x>1&&y>1&&x<cols-2&&y<rows-2){
        const dx=Math.abs(photo[(p-1)*4]-photo[(p+1)*4]);
        const dy=Math.abs(photo[(p-cols)*4]-photo[(p+cols)*4]);
        if(dx+dy>34)textured++;
      }
      for(const n of [x>0?p-1:-1,x+1<cols?p+1:-1,y>0?p-cols:-1,y+1<rows?p+cols:-1]){
        if(n>=0&&!seen[n]&&barriers[n*4+3]<=90){seen[n]=1;patch.push(n);}
      }
    }
    if(patch.length<20||patch.length*pixelArea<3500||mapped/patch.length>.08||textured/patch.length<.22)continue;
    // Store horizontal runs to keep each candidate a compact, editable SVG path.
    patch.sort((a,b)=>a-b);const runs=[];
    for(let i=0;i<patch.length;){
      const start=patch[i++],row=Math.floor(start/cols);let end=start;
      while(i<patch.length&&patch[i]===end+1&&Math.floor(patch[i]/cols)===row)end=patch[i++];
      const length=end-start+1;runs.push('M'+start%cols+' '+row+'h'+length+'v1h-'+length+'Z');
    }
    blocks.push(runs.join(''));
  }
  return blocks;
}

export async function reviewFootprints(sheet,AM,signal,onProgress){
  const {area,job}=sheet,sw=project(area.bounds.sw),ne=project(area.bounds.ne);
  const dx=ne[0]-sw[0],dy=sw[1]-ne[1],cx=(sw[0]+ne[0])/2,cy=(sw[1]+ne[1])/2;
  const size=1536,span=Math.max(dx,dy,size/(256*2**20));
  // A square capture also handles narrow study areas. Crop in Mercator space.
  const bounds={sw:unproject([cx-span/2,cy+span/2]),ne:unproject([cx+span/2,cy-span/2])};
  const src=await captureSatellite({AM,bounds,width:size,height:size,signal,onProgress});
  const bitmap=new Image();bitmap.src=src;await bitmap.decode();signal.throwIfAborted();
  const w=size*dx/span,h=size*dy/span;
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(w));canvas.height=Math.max(1,Math.round(h));
  canvas.getContext('2d').drawImage(bitmap,(size-w)/2,(size-h)/2,w,h,0,0,canvas.width,canvas.height);
  const image=canvas.toDataURL('image/png'),factor=420/Math.max(canvas.width,canvas.height);
  const cols=Math.max(1,Math.round(canvas.width*factor)),rows=Math.max(1,Math.round(canvas.height*factor));
  const raster=document.createElement('canvas');raster.width=cols;raster.height=rows;
  const ctx=raster.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(canvas,0,0,cols,rows);
  const pixels=()=>ctx.getImageData(0,0,cols,rows).data;
  const photo=pixels();ctx.clearRect(0,0,cols,rows);
  function mask(rings,areaFeature){
    ctx.beginPath();
    for(const ring of rings){
      ring.forEach((p,i)=>{const q=project(p);ctx[i?'lineTo':'moveTo']((q[0]-sw[0])/dx*cols,(q[1]-ne[1])/dy*rows);});
      if(areaFeature)ctx.closePath();
    }
    if(areaFeature)ctx.fill('evenodd');else ctx.stroke();
  }
  ctx.lineWidth=2;ctx.lineCap='round';
  for(const feature of area.context)mask(feature.paths,feature.kind==='water');
  if(job.boundary.length)mask([job.boundary],true);
  const barriers=pixels();ctx.clearRect(0,0,cols,rows);
  for(const b of editableBuildings(sheet))if(!b.undergroundStation)mask(b.rings,true);
  const corner=[area.bounds.ne[0],area.bounds.sw[1]];
  const pixelArea=distance(area.bounds.sw,corner)*distance(corner,area.bounds.ne)/(rows*cols);
  return {image,cols,rows,blocks:findReviewBlocks(barriers,pixels(),photo,cols,rows,pixelArea)};
}
