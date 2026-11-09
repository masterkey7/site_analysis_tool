// Modified 2026-11-01: bounded, credential-free metro project data.
const point=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=85;
const text=(v,n=160)=>typeof v==='string'?v.slice(0,n):'';
export function segmentInBounds(a,b,bounds){
 let lo=0,hi=1;const dx=b[0]-a[0],dy=b[1]-a[1];
 for(const [p,q]of [[-dx,a[0]-bounds.sw[0]],[dx,bounds.ne[0]-a[0]],[-dy,a[1]-bounds.sw[1]],[dy,bounds.ne[1]-a[1]]]){
  if(p===0){if(q<0)return false;continue;}const t=q/p;if(p<0)lo=Math.max(lo,t);else hi=Math.min(hi,t);if(lo>hi)return false;
 }return true;
}
export function cleanMetro(raw){
 if(!raw)return {status:'not-loaded',lines:[],stations:[],source:''};
 if(!Array.isArray(raw.lines)||raw.lines.length>80||!Array.isArray(raw.stations)||raw.stations.length>2500)throw Error('地铁数据规模无效');
 let total=0;const ids=new Set();
 const lines=raw.lines.map(l=>{
  const id=text(l.id,100);if(!id||ids.has(id)||!Array.isArray(l.paths)||l.paths.length>1000||!/^#[a-f\d]{6}$/i.test(l.color))throw Error('地铁线路无效');ids.add(id);
  const paths=l.paths.map(p=>{if(!Array.isArray(p)||p.length<2||p.length>20000||!p.every(point)||(total+=p.length)>160000)throw Error('地铁线路坐标无效');return p.map(q=>[...q]);});
  return {id,name:text(l.name),routeKey:text(l.routeKey)||text(l.name),color:l.color,paths,source:text(l.source),visible:l.visible!==false};
 });
 const stationIds=new Set();const stations=raw.stations.map(s=>{
  const id=text(s.id,100);if(!id||stationIds.has(id)||!point(s.point)||!Array.isArray(s.lineIds)||s.lineIds.length>80)throw Error('地铁站点无效');stationIds.add(id);
  return {id,name:text(s.name),sourceName:text(s.sourceName)||text(s.name),point:[...s.point],lineIds:[...new Set(s.lineIds.filter(id=>ids.has(id)))],visible:s.visible!==false,...(point(s.labelPoint)?{labelPoint:[...s.labelPoint]}:{})};
 });
 return {status:['ready','empty','partial','unavailable','not-loaded'].includes(raw.status)?raw.status:'ready',lines,stations,source:text(raw.source)};
}
