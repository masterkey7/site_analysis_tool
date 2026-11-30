import transform from './vendor/coordtransform.cjs';
import {validateInput} from './analysis.mjs';
import {distance} from './dist/core.js';
import {insideRing, intersects, isTransportBuildingTag} from './dist/building-model.js';

const lonlat = (x,y) => transform.wgs84togcj02(x,y).map(v => +v.toFixed(7));
const includes = (obj,key) => Object.hasOwn(obj,key);
const useTypes = {
  apartments:'residential', residential:'residential', house:'residential', detached:'residential', dormitory:'residential', terrace:'residential',
  office:'office', offices:'office', retail:'commercial', supermarket:'commercial',
  hospital:'hospital', clinic:'hospital', civic:'municipal', townhall:'municipal', public_service:'municipal',
  community_centre:'community', social_facility:'community', school:'education', university:'education', kindergarten:'education',
  college:'education', hotel:'hotel', stadium:'sport', sports_hall:'sport', sports_centre:'sport', mixed_use:'mixed', multipurpose:'mixed'
};
function isUndergroundStation(tags) {
  const station = tags.building === 'train_station' || tags.railway === 'station' ||
    (tags.public_transport === 'station' && (tags.subway === 'yes' || tags.train === 'yes' || tags.station === 'subway'));
  const underground = tags.location === 'underground' || tags.underground === 'yes' ||
    Number(tags.layer) < 0 || (tags.level && tags.level.split(';').every(level => Number(level) < 0));
  return Boolean(station && underground);
}
function classification(tags) {
  if(tags['building:use']){
    const val=tags['building:use'];
    const use = val.includes(';') ? 'mixed' : isTransportBuildingTag('building:use',val) ? 'transport' : useTypes[val];
    return {use:use || 'unknown',reason:'building:use='+val};
  }
  const types = [];
  for(const key of ['railway','public_transport','aeroway','amenity','building']){
    if(isTransportBuildingTag(key,tags[key]))types.push({use:'transport',reason:key+'='+tags[key]});
  }
  for(const key of ['amenity','leisure','tourism','office','building']){
    const val=tags[key];
    if(!val || val==='no') continue;
    const use = key==='office'?'office':useTypes[val];
    if(use) types.push({use,reason:key+'='+val});
  }
  if(new Set(types.map(t=>t.use)).size>1) return {use:'unknown',reason:'建筑属性有冲突：'+types.map(t=>t.reason).join('，')};
  return types[0] || {use:'unknown',reason:tags.building==='yes'?'仅有建筑轮廓':'building='+tags.building};
}
// Join OSM multipolygon members by node identity, retaining disjoint shells and courtyards.
export function joinWays(parts) {
  const remaining=parts.map(p=>p.slice()),rings=[];
  while(remaining.length){
    const ring=remaining.pop();
    if(ring.length<2)return null;
    while(ring[0]!==ring.at(-1)){
      const end=ring.at(-1);
      const idx=remaining.findIndex(p=>p[0]===end || p.at(-1)===end);
      if(idx<0)return null;
      const next=remaining.splice(idx,1)[0];
      if(next[0]!==end) next.reverse();
      for(const id of next.slice(1)) ring.push(id);
    }
    if(ring.length<4)return null;
    rings.push(ring);
  }
  return rings;
}
function bbox(paths) {
  const b=[Infinity,Infinity,-Infinity,-Infinity];
  for(const path of paths)for(const [x,y] of path){b[0]=Math.min(b[0],x);b[1]=Math.min(b[1],y);b[2]=Math.max(b[2],x);b[3]=Math.max(b[3],y);}
  return b;
}
const majorRoads = new Set(['primary','secondary','trunk','motorway','tertiary']);
function transportFeature(tags) {
  if (tags.railway === 'rail') {
    if ((tags.tunnel && tags.tunnel !== 'no') || tags.location === 'underground' || Number(tags.layer) < 0) return null;
    return {kind: 'rail', ...(tags.service ? {siding:true} : {})};
  }
  if (!tags.highway || ['steps','proposed'].includes(tags.highway)) return null;
  const construction = tags.highway === 'construction';
  const roadClass = construction ? tags.construction : tags.highway;
  if (construction && ['steps','proposed'].includes(roadClass)) return null;
  const major = majorRoads.has(roadClass);
  const feature = {kind:major ? 'major' : construction ? 'constructionRoad' : 'road'};
  if ((tags.bridge && tags.bridge !== 'no') || Number(tags.layer)>0) {
    feature.bridgeLevel = Math.max(1,Math.min(10,parseInt(tags.layer,10)||1));
  }
  return feature;
}
export function decodeArea(doc,bounds,retrievedAt=new Date().toISOString()){
  const nodes=new Map(),ways=new Map(),rels=[];
  for(const e of doc.elements){
    if(e.type==='node')nodes.set(e.id,lonlat(e.lon,e.lat));
    if(e.type==='way')ways.set(e.id,e);
    if(e.type==='relation'&&e.tags?.type==='multipolygon')rels.push(e);
  }
  const buildings=[],context=[],land=[],claimed=new Set();
  const extent=[...bounds.sw,...bounds.ne];let incomplete=0;
  function put(e,ids){
    const t=e.tags||{},building=t.building && t.building!=='no',facility=t.landuse;
    const transport=transportFeature(t);
    const water=t.natural==='water'||t.waterway==='riverbank'||t.landuse==='reservoir';
    const waterLine=!water&&['river','canal','stream'].includes(t.waterway);
    const station=isUndergroundStation(t);
    if(!building&&!station&&!facility&&!transport&&!water&&!waterLine)return;
    const paths=ids.map(r=>r.map(i=>nodes.get(i)));
    if(paths.some(p=>p.length<2||p.some(q=>!q))){if(building)incomplete++;return;}
    const box=bbox(paths);
    if(!intersects(box,extent))return;
    const closed=ids.every(p=>p.length>=4 && p[0]===p.at(-1));
    if(building||station){
      if(!closed){incomplete++;return;}
      buildings.push({id:e.type+'/'+e.id,name:t.name||'',rings:paths,...classification(t),...(station?{undergroundStation:true}:{})});return;
    }
    if(water||waterLine)context.push({kind:water?'water':'waterway',paths});
    else if(transport)context.push({...transport,paths});
    if(closed&&['residential','commercial','retail'].includes(facility))land.push({use:facility==='residential'?'residential':'commercial',rings:paths,box});
  }
  for(const r of rels){
    const t=r.tags;
    if(!isUndergroundStation(t)&&!t.building&&!t.landuse&&t.natural!=='water'&&t.waterway!=='riverbank')continue;
    const members=r.members.filter(m=>m.type==='way'&&['','outer','inner'].includes(m.role));
    const parts=members.map(m=>ways.get(m.ref)?.nodes);
    if(!parts.length||parts.some(p=>!p)){if(t.building)incomplete++;continue;}
    const outer=joinWays(parts.filter((_,i)=>members[i].role!=='inner'));
    const inner=joinWays(parts.filter((_,i)=>members[i].role==='inner'));
    if(!outer?.length||!inner){if(t.building)incomplete++;continue;}
    put(r,[...outer,...inner]);
    if(t.building||isUndergroundStation(t))for(const m of members) if(m.role!=='inner')claimed.add(m.ref);
  }
  for(const w of ways.values())if(w.tags&&!claimed.has(w.id)&&w.nodes)put(w,[w.nodes]);
  for(const b of buildings){
    if(b.undergroundStation||b.use!=='unknown')continue;
    const bx=bbox(b.rings);
    const matches=land.filter(l=>l.box[0]<=bx[0]&&l.box[1]<=bx[1]&&l.box[2]>=bx[2]&&l.box[3]>=bx[3]&&b.rings.every(r=>r.every(p=>insideRing(p,l.rings))));
    const choices=new Set(matches.map(m=>m.use));
    if(choices.size===1)b.candidate=matches[0].use;
  }
  return {schema:1,transportVersion:1,bounds,crs:'GCJ02',source:'OpenStreetMap contributors · ODbL',retrievedAt,buildings,context,incomplete};
}
// A bbox response includes parent relations but may omit most of their shoreline.
export async function completeWaterAreas(doc, area, fetchFull) {
  const ways = new Map(doc.elements.filter(e => e.type === 'way').map(w => [w.id, w]));
  const nodes = new Set(doc.elements.filter(e => e.type === 'node').map(n => n.id));
  const missing = doc.elements.filter(r => r.type === 'relation' && r.tags?.type === 'multipolygon' &&
    (r.tags.natural === 'water' || r.tags.waterway === 'riverbank' || r.tags.landuse === 'reservoir') &&
    r.members.some(m => m.type === 'way' && ['', 'outer', 'inner'].includes(m.role) &&
      !ways.get(m.ref)?.nodes?.every(id => nodes.has(id))));
  let incomplete = 0;
  for (const relation of missing) {
    const full = await fetchFull(relation.id);
    const parent = full?.elements?.find(e => e.type === 'relation' && e.id === relation.id);
    if (!parent) { incomplete++; continue; }
    // Only add this water polygon. Member ways can also carry unrelated map tags.
    const elements = full.elements.filter(e => e.type === 'node' || e.type === 'way')
      .map(e => e.type === 'way' ? {type:'way', id:e.id, nodes:e.nodes} : e);
    const decoded = decodeArea({elements:[...elements, parent]}, area.bounds, area.retrievedAt);
    const water = decoded.context.filter(c => c.kind === 'water');
    if (water.length) area.context.push(...water);
    else incomplete++;
  }
  if (incomplete) area.incompleteWater = incomplete;
  return area;
}

export function queryBox(input){
  const {bounds}=validateInput(input);
  const w=distance(bounds.sw,[bounds.ne[0],bounds.sw[1]]),h=distance(bounds.sw,[bounds.sw[0],bounds.ne[1]]);
  if(Math.max(w,h)>3500||w*h>6500000)throw Error('请放大到街区尺度：单边不超过 3.5 km，面积不超过 6.5 km²');
  const a=transform.gcj02towgs84(...bounds.sw),b=transform.gcj02towgs84(...bounds.ne);
  return [a[0]-.00025,a[1]-.00025,b[0]+.00025,b[1]+.00025].map(v=>v.toFixed(6)).join(',');
}
export async function loadArea(input,signal){
  const box=queryBox(input);
  const res=await fetch('https://api.openstreetmap.org/api/0.6/map.json?bbox='+box,{headers:{Accept:'application/json','User-Agent':'SiteAnalysisTool/0.2 local architectural analysis'},signal:AbortSignal.any([signal,AbortSignal.timeout(28000)])});
  if(!res.ok)throw Error('OSM 查询失败（'+res.status+'），请缩小图框或稍后重试');
  const doc=await res.json();if(!Array.isArray(doc.elements))throw Error('地图数据格式异常');
  const area = decodeArea(doc,input.bounds);
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(18000)]);
  return completeWaterAreas(doc, area, async id => {
    if (deadline.aborted) { signal.throwIfAborted(); return null; }
    try {
      const response = await fetch('https://api.openstreetmap.org/api/0.6/relation/'+id+'/full.json',
        {headers:{Accept:'application/json','User-Agent':'SiteAnalysisTool/0.2 local architectural analysis'}, signal:deadline});
      return response.ok ? await response.json() : null;
    } catch { signal.throwIfAborted(); return null; }
  });
}
