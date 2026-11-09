// Modified 2026-11-01: discover operating metro geometry independently of POI quotas.
import {point,distance} from './dist/core.js';
import {cleanMetro,segmentInBounds} from './dist/metro-data.js';

const inside=(p,b)=>p[0]>=b.sw[0]&&p[0]<=b.ne[0]&&p[1]>=b.sw[1]&&p[1]<=b.ne[1];
const readPoint=s=>{const p=typeof s==='string'?s.split(',').map(Number):s;return point(p)?p:null;};
const nameOf=s=>String(s||'').replace(/[（(].*$/,'').trim();
const keyOf=s=>nameOf(s).replace(/^(地铁|轨道交通)/,'').replace(/\s/g,'');
const colors=['#3379a7','#b65057','#49866d','#a36c29','#8663a4','#298d95','#ad617f'];
const colorOf=(value,name)=>{if(typeof value==='string'&&/^#?[a-f\d]{6}$/i.test(value))return '#'+value.replace('#','');let h=0;for(const c of name)h=(h*31+c.charCodeAt(0))>>>0;return colors[h%colors.length];};
export function assembleMetro(raw,bounds){
 const lines=[],stations=[];const seen=new Set();
 for(const row of raw){
  if(!['地铁','轻轨','磁悬浮列车'].includes(row.type)||String(row.status)!=='1'||/规划|在建|建设中|未开通|停运/.test(String(row.name)))continue;
  const name=nameOf(row.name);if(!name)continue;
  const points=String(row.polyline||'').split(';').map(readPoint);
  // Invalid coordinates must not create a straight bridge across missing data.
  if(points.length<2||points.length>20000||points.some(p=>!p))continue;
  if(!points.some((p,i)=>i&&segmentInBounds(points[i-1],p,bounds)))continue;
  const stops=(Array.isArray(row.busstops)?row.busstops:[]).map(s=>({...s,point:readPoint(s.location)})).filter(s=>s.point&&typeof s.name==='string');
  const ends=[nameOf(row.start_stop)||stops[0]?.name,nameOf(row.end_stop)||stops.at(-1)?.name].sort().join('|');
  const key=String(row.citycode||'')+'|'+name+'|'+ends;if(seen.has(key))continue;seen.add(key);
  if(lines.length>=80)break;
  const id='metro-line-'+String(row.id||lines.length),color=colorOf(row.uicolor,name),routeKey=String(row.citycode||'')+'|'+keyOf(name);
  // Keep crossing segments even when both endpoints are outside the frame.
  const paths=[];let current=null;
  for(let i=1;i<points.length;i++){if(segmentInBounds(points[i-1],points[i],bounds)){if(!current){current=[points[i-1]];paths.push(current);}current.push(points[i]);}else current=null;}
  lines.push({id,name,routeKey,color,paths,source:'高德公交线路查询',visible:true});
  for(const s of stops){if(!inside(s.point,bounds))continue;
   let station=stations.find(t=>t.sourceName===s.name&&distance(t.point,s.point)<350);
   if(!station){station={id:'metro-stop-'+String(s.id||stations.length),name:s.name,sourceName:s.name,point:s.point,lineIds:[],visible:true};if(stations.some(t=>t.id===station.id))station.id+='-'+stations.length;stations.push(station);}
   if(!station.lineIds.includes(id))station.lineIds.push(id);
  }
 }
 return cleanMetro({status:lines.length?'ready':'empty',lines,stations,source:'高德公交线路查询（运营线路）'});
}

export async function discoverMetro(bounds,city,query,warnings){
 const rows=[],seeds=new Set(),seenIds=new Set();let ok=0,partial=false;
 const attempt=async(fn)=>{try{const data=await fn();ok++;return data;}catch(e){if(e.name==='AbortError'||e.name==='TimeoutError')throw e;partial=true;warnings.push('地铁查询受限：'+e.message+'；地铁数据可能不完整');return null;}};
 // Numbered lines cover most networks; paging is capped and duplicate responses terminate.
 for(let page=1;page<=4;page++){
  const d=await attempt(()=>query('/v3/bus/linename',{city,keywords:'号线',extensions:'all',offset:'50',page:String(page)}));if(!d)break;
  const batch=Array.isArray(d.buslines)?d.buslines:[];let added=0;
  for(const l of batch){const key=l.id||l.name;if(!seenIds.has(key)){seenIds.add(key);rows.push(l);added++;}}
  if(!batch.length||!added||batch.length<50||Number(d.count)<=page*50)break;
  if(page===4){partial=true;warnings.push('地铁线路结果较多，已达分页上限，可能有遗漏');}
 }
 // Nearby station addresses reveal named lines, e.g. 金义东线 / 机场线.
 const polygon=`${bounds.sw[0].toFixed(6)},${bounds.ne[1].toFixed(6)}|${bounds.ne[0].toFixed(6)},${bounds.sw[1].toFixed(6)}`;
 const d=await attempt(()=>query('/v3/place/polygon',{polygon,types:'150500',keywords:'地铁站',extensions:'all',offset:'25',page:'1'}));
 for(const p of d?.pois||[])for(const part of (typeof p.address==='string'?p.address:'').split(/[;；|、]/)){
  const name=part.trim();if(name.length<=50&&/线/.test(name)&&!/规划|在建|未开通/.test(name))seeds.add(name);
 }
 const known=new Set(rows.filter(l=>['地铁','轻轨','磁悬浮列车'].includes(l.type)&&String(l.status)==='1').map(l=>keyOf(l.name)));
 const extra=[...seeds].filter(s=>!known.has(keyOf(s)));if(extra.length>12){partial=true;warnings.push('附近线路较多，仅补查前 12 条命名线路');}
 for(const keywords of extra.slice(0,12)){const data=await attempt(()=>query('/v3/bus/linename',{city,keywords,extensions:'all',offset:'50',page:'1'}));rows.push(...(data?.buslines||[]));}
 const metro=assembleMetro(rows,bounds);metro.status=partial?(metro.lines.length?'partial':'unavailable'):metro.status;
 if(!metro.lines.length)warnings.push(ok&&!partial?'当前出图范围未查到运营地铁线路；不代表当地没有轨道交通':'未取得可用地铁数据，其他分析已保留');
 return metro;
}
