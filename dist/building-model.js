import {centerOf,distance,project,unproject} from './core.js';

export function studyBounds(job, range){
 if(range==='frame')return job.bounds;
 const margin=Number(range),lat=centerOf(job.boundary)[1];
 const dy=margin/111195,dx=dy/Math.cos(lat*Math.PI/180);
 const xs=job.boundary.map(p=>p[0]),ys=job.boundary.map(p=>p[1]);
 return {sw:[Math.min(...xs)-dx,Math.min(...ys)-dy],ne:[Math.max(...xs)+dx,Math.max(...ys)+dy]};
}
export function usableStudyBounds(bounds,boundary){
 if(!bounds)return false;
 const {sw,ne}=bounds,center=centerOf(boundary);
 const width=distance(sw,[ne[0],sw[1]]),height=distance(sw,[sw[0],ne[1]]);
 return width>0&&height>0&&Math.max(width,height)<=3500&&width*height<=6500000&&
   center.every((n,i)=>n>=sw[i]&&n<=ne[i]);
}
export const categories={
  residential:['住宅','#e49742'],office:['办公','#477fa7'],commercial:['商业','#d5739b'],
  municipal:['市政','#beb3d2'],community:['社区设施','#815898'],hospital:['医疗','#df7168'],
  education:['教育','#a2ae72'],sport:['体育','#70a49c'],hotel:['酒店','#b48b62'],transport:['交通','#287680'],
  mixed:['混合用途','#ad94aa'],unknown:['未分类','#d6d7d1']
};
const transportBuildingTypes = new Set(['train_station','transportation','bus_station','ferry_terminal']);
export function isTransportBuildingTag(key,value) {
  if (key==='building' || key==='building:use') return transportBuildingTypes.has(value) || (key==='building:use' && value==='transport');
  if (key==='railway' || key==='public_transport') return value==='station';
  if (key==='amenity') return value==='bus_station' || value==='ferry_terminal';
  return key==='aeroway' && value==='terminal';
}
export function insideRing([x,y],rings){let inside=false;for(const ring of rings)for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const a=ring[i],b=ring[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;
}return inside;}
export const intersects=(a,b)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
export const useOf=(b,edits)=>edits[b.id]??b.use;
export const palette=()=>Object.fromEntries(Object.entries(categories).map(([key,val])=>[key,val[1]]));
export function makeSheet(area,job){
  return {app:'site-analysis-building-use',version:1,job,area,edits:{},colors:palette()};
}
const point=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=85;
// Old exports omitted vertical-position tags. Only migrate previously verified OSM objects.
const legacyStations = new Set(['way/895366837', 'way/966357553']);
export function validateSheet(s){
  if(s?.app!=='site-analysis-building-use'||s.version!==1||s.area?.crs!=='GCJ02')throw Error('请选择建筑功能项目 JSON');
  const {area:a,job:j}=s,b=a.bounds;
  if(!j||typeof j.name!=='string'||!Array.isArray(j.boundary)||!j.boundary.every(point)||(!j.sample&&(!j.siteConfirmed||j.boundary.length<3))||!point(b?.sw)||!point(b?.ne)||b.sw[0]>=b.ne[0]||b.sw[1]>=b.ne[1]||!Array.isArray(a.buildings)||a.buildings.length>30000||!Array.isArray(a.context)||a.context.length>80000)throw Error('场地或范围数据无效');
  const valid=(k)=>Object.hasOwn(categories,k);
  let n=0;const paths=(p,min)=>Array.isArray(p)&&p.length>0&&p.every(r=>Array.isArray(r)&&r.length>=min&&(n+=r.length)<2000000&&r.every(point));
  const ids=new Set();
  const archived=s.archiveRoofs??[];
  if(!Array.isArray(archived)||archived.length+a.buildings.length>30000||archived.some(f=>f?.source!=='satellite-roof'))throw Error('保存的屋面数据无效');
  for(const f of [...a.buildings,...archived]){
    const satellite=f.source==='satellite-roof';
    const idPattern=satellite?/^roof\/[a-z0-9-]{1,64}$/:/^(way|relation)\/\d+$/;
    if(!idPattern.test(f.id)||ids.has(f.id)||!valid(f.use)||(f.candidate&&!valid(f.candidate))||!paths(f.rings,4))throw Error('建筑轮廓数据无效');
    if(satellite&&(!f.rings.every(r=>r[0][0]===r.at(-1)[0]&&r[0][1]===r.at(-1)[1])))throw Error('试补项目或屋顶轮廓无效');
    if(f.roofCurves!==undefined){
      let next=0;
      if(!satellite||!Array.isArray(f.roofCurves)||f.roofCurves.length>f.rings[0].length)throw Error('屋顶曲线数据无效');
      for(const c of f.roofCurves){
        if(!c||!Number.isInteger(c.start)||!Number.isInteger(c.end)||c.start<next||c.end<=c.start||c.end>=f.rings[0].length||!Array.isArray(c.controls)||c.controls.length!==2||!c.controls.every(point))throw Error('屋顶曲线数据无效');
        next=c.end;
      }
    }
    if(f.undergroundStation===undefined && f.reason==='building=train_station' && legacyStations.has(f.id))f.undergroundStation=true;
    if(!satellite && f.use==='unknown' && typeof f.reason==='string' && isTransportBuildingTag(...f.reason.split('='))) {
      f.use='transport';
      delete f.candidate;
    }
    ids.add(f.id);
  }
  for(const c of a.context)if(!['major','road','water','waterway','rail','constructionRoad'].includes(c.kind)||!paths(c.paths,2) ||
    (c.bridgeLevel!==undefined && (!Number.isInteger(c.bridgeLevel)||c.bridgeLevel<1||c.bridgeLevel>10)))throw Error('底图数据无效');
  for(const [id,k] of Object.entries(s.edits||{}))if(!ids.has(id)||!valid(k))throw Error('建筑分类无效');
  if(s.colors && typeof s.colors==='object' && !Object.hasOwn(s.colors,'transport'))s.colors.transport=categories.transport[1];
  for(const key of Object.keys(categories))if(!/^#[0-9a-f]{6}$/i.test(s.colors?.[key]))throw Error('类别颜色无效');
  if(s.placement!==undefined){
    if(!s.placement || typeof s.placement!=='object' || Array.isArray(s.placement))throw Error('建筑位置校正无效');
    for(const [id,edit] of Object.entries(s.placement)){
      if(!/^(?:roof\/[a-z0-9-]{1,64}|(?:way|relation)\/\d+)$/.test(id) || !edit || typeof edit!=='object' ||
        (edit.deleted!==undefined && typeof edit.deleted!=='boolean') ||
        (edit.offset!==undefined && !(Array.isArray(edit.offset) && edit.offset.length===2 && edit.offset.every(v=>Number.isFinite(v)&&Math.abs(v)<1))))throw Error('建筑位置校正无效');
    }
  }
  return s;
}


// Projected offsets keep a drag rigid for every ring, hole and curve handle.
export function editableBuildings(sheet) {
  return sheet.area.buildings.flatMap(building => {
    const edit = sheet.placement?.[building.id];
    if (edit?.deleted || building.duplicateOf) return [];
    if (!edit?.offset) return [building];
    const move = point => {
      const [x,y] = project(point);
      return unproject([x + edit.offset[0], y + edit.offset[1]]);
    };
    return [{...building, rings: building.rings.map(r => r.map(move)),
      ...(building.roofCurves && {roofCurves: building.roofCurves.map(c => ({...c, controls:c.controls.map(move)}))})}];
  });
}

function footprint(building, origin, sx) {
  const rings = building.rings.map(r => r.map(([x,y]) => [(x-origin[0])*sx,(y-origin[1])*111195]));
  const bounds = [Infinity,Infinity,-Infinity,-Infinity];
  for (const ring of rings) for (const [x,y] of ring) {
    bounds[0]=Math.min(bounds[0],x); bounds[1]=Math.min(bounds[1],y);
    bounds[2]=Math.max(bounds[2],x); bounds[3]=Math.max(bounds[3],y);
  }
  const [left,bottom,right,top]=bounds;
  const w=right-left,h=top-bottom;
  // Interior samples measure coverage of concave outlines and exclude courtyards.
  const samples=[];
  for (let i=0;i<13;i++) for (let j=0;j<13;j++) {
    const p=[left+w*(i+.5)/13,bottom+h*(j+.5)/13];
    if (insideRing(p,rings)) samples.push(p);
  }
  return {building,rings,samples,x:(left+right)/2,y:(bottom+top)/2,w,h,area:w*h*samples.length/169};
}
function coverage(a,b,dx,dy) {
  if (!a.samples.length || Math.abs(a.x+dx-b.x)>(a.w+b.w)/2 || Math.abs(a.y+dy-b.y)>(a.h+b.h)/2) return 0;
  let hits=0;
  for (const [x,y] of a.samples) if (insideRing([x+dx,y+dy],b.rings)) hits++;
  return hits/a.samples.length;
}
// Index by centre. A shifted roof is matched only near its own street block.
function nearbyIndex() {
  const cells=new Map(),key=(x,y)=>x+','+y,cell=v=>Math.floor(v/64);
  return {
    add(f){const k=key(cell(f.x),cell(f.y)); if(!cells.has(k)) cells.set(k,[]); cells.get(k).push(f);},
    find(f,radius){
      const result=[];
      for(let x=cell(f.x-radius);x<=cell(f.x+radius);x++) for(let y=cell(f.y-radius);y<=cell(f.y+radius);y++)
        for(const other of cells.get(key(x,y))||[]) if(Math.hypot(other.x-f.x,other.y-f.y)<=radius) result.push(other);
      return result;
    }
  };
}
export function reconcileFootprints(sheet) {
  const origin=sheet.area.bounds.sw,sx=111195*Math.cos(origin[1]*Math.PI/180);
  const mapped=nearbyIndex(),satellites=[],votes=nearbyIndex(),accepted=nearbyIndex();
  const protectedEdit=b=>Boolean(sheet.placement?.[b.id] || Object.hasOwn(sheet.edits||{},b.id));
  for(const b of sheet.area.buildings) {
    delete b.duplicateOf;
    if(b.undergroundStation) continue;
    const f=footprint(b,origin,sx);
    if(b.source==='satellite-roof') satellites.push(f);
    else {
      const twin=mapped.find(f,4).find(g=>coverage(f,g,0,0)>.91 && coverage(g,f,0,0)>.91);
      if(twin && !protectedEdit(b)) b.duplicateOf=twin.building.id;
      else mapped.add(f);
    }
  }
  // Estimate roof-to-ground displacement from multiple different mapped buildings.
  // Independent neighbouring buildings should not be merged on proximity alone.
  for(const r of satellites) {
    r.neighbors=mapped.find(r,42);
    const matches=[];
    for(const m of r.neighbors) {
      const dx=m.x-r.x,dy=m.y-r.y;
      if(Math.hypot(dx,dy)>23 || Math.min(r.area,m.area)<.44*Math.max(r.area,m.area)) continue;
      const a=coverage(r,m,dx,dy),b=coverage(m,r,-dx,-dy);
      if(Math.min(a,b)>.43 && Math.max(a,b)>.70) matches.push({x:r.x,y:r.y,dx,dy,m,touch:Math.max(coverage(r,m,0,0),coverage(m,r,0,0))>.025});
    }
    if(matches.length===1) votes.add(matches[0]);
  }
  satellites.sort((a,b)=>Number(protectedEdit(b.building))-Number(protectedEdit(a.building)) || b.area-a.area);
  for(const r of satellites) {
    let match;
    if(!protectedEdit(r.building)) {
      match=r.neighbors.find(m=>coverage(r,m,0,0)>.75 && coverage(m,r,0,0)>.30);
      if(!match) {
        const nearbyVotes=votes.find(r,550);
        const distant=nearbyVotes.length<2;
        const local=(distant?votes.find(r,1700):nearbyVotes)
          .sort((a,b)=>Math.hypot(a.x-r.x,a.y-r.y)-Math.hypot(b.x-r.x,b.y-r.y)).slice(0,24);
        for(const v of local) {
          const agreeing=local.filter(q=>Math.hypot(q.dx-v.dx,q.dy-v.dy)<=8);
          const anchors=new Set(agreeing.map(q=>q.m)).size;
          if(!agreeing.some(q=>q.touch) || anchors<(distant?3:2)) continue;
          const dx=agreeing.reduce((n,q)=>n+q.dx,0)/agreeing.length;
          const dy=agreeing.reduce((n,q)=>n+q.dy,0)/agreeing.length;
          match=r.neighbors.find(m=>{
            const a=coverage(r,m,dx,dy),b=coverage(m,r,-dx,-dy);
            if(distant && (Math.hypot(m.x-r.x-dx,m.y-r.y-dy)>8 || coverage(r,m,0,0)<.02)) return false;
            const partialRoof=!distant && anchors>=3 && a>=.37 && b>=.37;
            return partialRoof || (Math.min(a,b)>.18 && Math.max(a,b)>.71) || (a>.63 && b>.63);
          });
          if(match) break;
        }
      }
      match??=accepted.find(r,30).find(m=>coverage(r,m,0,0)>.75 && coverage(m,r,0,0)>.34);
    }
    if(match) r.building.duplicateOf=match.building.id;
    else accepted.add(r);
  }
}
