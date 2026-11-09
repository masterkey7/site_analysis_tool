// Modified 2026-11-01: shared metro artwork for preview, SVG and PNG export.
import {distance} from './core.js';
const n=v=>Number(v).toFixed(2);
export function metroArtwork(a,project,width,height,{paper,ink,showLegend}){
 const opt=a.options||{},metro=a.metro||{lines:[],stations:[]},lines=metro.lines.filter(l=>l.visible!==false),byId=new Map(lines.map(l=>[l.id,l]));
 const onPage=p=>p[0]>=0&&p[0]<=width&&p[1]>=0&&p[1]<=height;
 const stations=metro.stations.filter(s=>s.visible!==false&&s.lineIds.some(id=>byId.has(id))&&onPage(project(s.point)));
 let tracks='',marks='';const items=[];
 if(opt.metroLines!==false)for(const l of lines){
  const d=l.paths.map(ps=>ps.map((p,i)=>{const q=project(p);return `${i?'L':'M'}${n(q[0])},${n(q[1])}`;}).join(' ')).join(' ');
  tracks+=`<g data-analysis="metro-line"><path d="${d}" fill="none" stroke="${paper}" stroke-width="4.6" stroke-opacity=".8" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${l.color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></g>`;
 }
 const span=distance(a.bounds.sw,[a.bounds.ne[0],a.bounds.sw[1]])/1000;
 const transfer=s=>new Set(s.lineIds.map(id=>byId.get(id)?.routeKey).filter(Boolean)).size>1;
 if(opt.metroStations!==false)for(const s of stations){
  const p=project(s.point),t=transfer(s),r=t?4.2:span>30?1.9:2.8;
  const color=t?ink:byId.get(s.lineIds.find(id=>byId.has(id)))?.color||ink;
  marks+=`<g data-analysis="${t?'metro-interchange':'metro-station'}"><circle cx="${n(p[0])}" cy="${n(p[1])}" r="${r}" fill="${paper}" stroke="${color}" stroke-width="${t?1.7:1.3}"/>${t?`<circle cx="${n(p[0])}" cy="${n(p[1])}" r="1.4" fill="${ink}"/>`:''}</g>`;
 }
 // Names scale with geographic extent; do not crowd every station on city-wide maps.
 if(opt.metroStations!==false&&opt.metroLabels!==false){
  const limit=span<=6?36:span<=15?24:span<=35?14:8;
  const sorted=[...stations].sort((x,y)=>Number(!!y.labelPoint)-Number(!!x.labelPoint)||Number(transfer(y))-Number(transfer(x))||distance(x.point,a.site.point)-distance(y.point,a.site.point));
  for(const s of sorted.slice(0,limit)){const size=transfer(s)?10:9;items.push({id:s.id,xy:project(s.point),title:s.name,sub:'',size,color:ink,w:Math.max(35,s.name.length*size+4),h:17,optional:!s.labelPoint,position:s.labelPoint?project(s.labelPoint):null});}
 }
 if(opt.metroLines!==false){const labelled=new Set();
  for(const l of lines){if(labelled.has(l.routeKey))continue;
   const candidates=l.paths.flatMap(p=>p.map(project)).filter(p=>p[0]>55&&p[0]<width-55&&p[1]>90&&p[1]<height-(showLegend?100:40));if(!candidates.length)continue;
   const p=candidates[Math.floor(candidates.length*.65)];labelled.add(l.routeKey);
   items.push({id:l.id,xy:p,title:l.name,sub:'',size:10,color:ink,w:Math.max(45,l.name.length*10+8),h:20,optional:true,lineColor:l.color});
  }
 }
 return {tracks,marks,items,hasLines:lines.length>0&&opt.metroLines!==false,hasStations:stations.length>0&&opt.metroStations!==false};
}
