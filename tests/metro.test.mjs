import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assembleMetro,discoverMetro} from '../metro.mjs';
import {cleanMetro} from '../dist/metro-data.js';
import {cleanAnalysis,mergeAnalysisEdits} from '../dist/analysis-data.js';
import {initialState,validateProject} from '../dist/core.js';
import {renderAnalysis} from '../dist/analysis-svg.js';
import {renderScene,renderSatelliteOverlay} from '../dist/scene.js';
import {harness} from './helpers/workbench-harness.mjs';
const bounds={sw:[120.1,30.1],ne:[120.3,30.3]},boundary=[[120.19,30.19],[120.21,30.19],[120.2,30.21]];
const stop=(id,name,x,y)=>({id,name,location:`${x},${y}`});
const rows=[{id:'1',name:'地铁1号线(甲--乙)',type:'地铁',status:'1',citycode:'0571',uicolor:'EE3F42',start_stop:'甲',end_stop:'乙',polyline:'120.05,30.2;120.2,30.2;120.35,30.2',busstops:[stop('a','甲站',120.15,30.2),stop('b','换乘站',120.2,30.2)]},{id:'2',name:'地铁2号线(丙--丁)',type:'地铁',status:'1',citycode:'0571',uicolor:'3377aa',start_stop:'丙',end_stop:'丁',polyline:'120.2,30.05;120.2,30.2;120.2,30.35',busstops:[stop('c','换乘站',120.2001,30.2001),stop('d','丁站',120.2,30.25)]}];
const analysis=()=>cleanAnalysis({version:1,coordinateSystem:'GCJ02',site:{name:'我的设计场地',point:[120.2,30.2]},bounds,boundary,districts:[],features:[],metro:assembleMetro(rows,bounds),options:{rings:false,links:false},warnings:[]});
test('地铁采用真实折线：运营过滤、双向去重、分支保留、范围外线过滤、换乘归并',()=>{
 const reverse={...rows[0],id:'reverse',name:'地铁1号线(乙--甲)',start_stop:'乙',end_stop:'甲'};
 const branch={...rows[0],id:'branch',start_stop:'支线起点'};
 const data=assembleMetro([...rows,reverse,branch,{...rows[0],id:'planned',status:'3'},{...rows[0],id:'bus',type:'普通公交'},{...rows[0],id:'far',polyline:'121,31;121.1,31.1'},{...rows[0],id:'bad',polyline:'120.1,30.1;bad;120.2,30.2'}],bounds);
 assert.equal(data.lines.length,3);assert.equal(data.stations.length,3);assert.equal(data.stations.find(s=>s.name==='换乘站').lineIds.length,3);assert.equal(data.lines[0].color,'#EE3F42');assert.equal(data.lines[0].paths[0].length,3);
 const cross=assembleMetro([{...rows[0],polyline:'120.05,30.2;120.35,30.2'}],bounds);assert.equal(cross.lines.length,1);
});
test('命名线路从附近站点发现，查询失败与无地铁分开，取消立即中止',async()=>{
 const calls=[],warnings=[];const m=await discoverMetro(bounds,'金华市',async(path,p)=>{calls.push([path,p]);if(path.includes('polygon'))return{pois:[{address:'金义东线'}]};return{count:'1',buslines:p.keywords==='金义东线'?[{...rows[0],name:'金义东线(甲--乙)'}]:[]};},warnings);
 assert.equal(m.lines[0].name,'金义东线');assert.ok(calls.some(([,p])=>p.city==='金华市'&&p.keywords==='金义东线'));
 const failed=await discoverMetro(bounds,'金华市',async()=>{throw Error('权限异常');},[]);assert.equal(failed.status,'unavailable');
 const empty=await discoverMetro(bounds,'无地铁城市',async()=>({buslines:[],pois:[],count:'0'}),[]);assert.equal(empty.status,'empty');
 let n=0;await assert.rejects(discoverMetro(bounds,'城市',async()=>{n++;throw new DOMException('cancel','AbortError');},[]),{name:'AbortError'});assert.equal(n,1);
});
test('导入验证限制坐标、规模与颜色，不接受 SVG 注入；旧项目默认显示场地名',()=>{
 const m=assembleMetro(rows,bounds);assert.throws(()=>cleanMetro({...m,lines:[{...m.lines[0],color:'red" onload="bad'}]}),/线路/);
 assert.throws(()=>cleanMetro({...m,lines:[{...m.lines[0],paths:[[[NaN,30],[120,30]]]}]}),/坐标/);
 assert.throws(()=>cleanMetro({...m,stations:[{...m.stations[0],point:[999,30]}]}),/站点/);
 const s=initialState();delete s.showSiteName;const restored=validateProject({app:'site-atlas',version:2,state:s});assert.equal(restored.showSiteName,true);
 const a=analysis();delete a.metro;assert.equal(cleanAnalysis(a).metro.status,'not-loaded');
});
test('全部风格独立控制地铁线、站、站名及场地名称，场地点和边界仍保留',()=>{
 for(const mode of ['light','moss','dark','satellite']){
  const a=analysis();let svg=renderAnalysis(a,{mode,showTitle:false,showSiteName:false});
  assert.ok(!svg.includes('>我的设计场地<'));assert.ok(!svg.includes('>SITE<'));assert.ok(svg.includes('>项目场地<'));assert.match(svg,/data-analysis="metro-line"/);assert.match(svg,/data-analysis="metro-interchange"/);assert.match(svg,/>甲站</);
  a.options.metroLabels=false;svg=renderAnalysis(a,{mode,showTitle:false});assert.ok(!svg.includes('>甲站<'));assert.match(svg,/metro-station/);
  a.options.metroStations=false;svg=renderAnalysis(a,{mode});assert.ok(!svg.includes('data-analysis="metro-station"'));assert.match(svg,/data-analysis="metro-line"/);
  a.options.metroLines=false;svg=renderAnalysis(a,{mode});assert.ok(!svg.includes('data-analysis="metro-line"'));
 }
});
test('地铁站名随范围稀疏，手动位置和隐藏状态在重新分析后保留',()=>{
 const a=analysis(),line=a.metro.lines[0];a.metro.stations=Array.from({length:40},(_,i)=>({id:'metro-stop-'+i,name:'站点'+i,sourceName:'站点'+i,point:[120.11+i%8*.023,30.12+Math.floor(i/8)*.035],lineIds:[line.id],visible:true}));
 const count=b=>(renderAnalysis({...a,bounds:b},{showTitle:false}).match(/>站点\d+</g)||[]).length;
 assert.ok(count(bounds)>count({sw:[119.8,29.8],ne:[120.6,30.6]}));
 const old=analysis(),next=analysis();old.metro.stations[0].name='手改站名';old.metro.stations[0].visible=false;old.metro.stations[0].labelPoint=[120.16,30.21];old.options.metroLines=false;
 const merged=mergeAnalysisEdits(old,next);assert.equal(merged.metro.stations[0].name,'手改站名');assert.equal(merged.metro.stations[0].visible,false);assert.deepEqual(merged.metro.stations[0].labelPoint,[120.16,30.21]);assert.equal(merged.options.metroLines,false);
});
test('图层开关撤销、保存、导入与导出一致，项目名称不丢失',async()=>{
 const h=harness();await h.boot();h.run('state.analysis='+JSON.stringify(analysis())+';state.boundary='+JSON.stringify(boundary)+';state.name="我的设计场地";sync();');
 const siteToggle=h.get('showSiteName');siteToggle.checked=false;siteToggle.onchange({target:siteToggle});assert.equal(h.state().showSiteName,false);assert.equal(h.state().name,'我的设计场地');
 h.get('undoBtn').click();assert.equal(h.state().showSiteName,true);h.get('redoBtn').click();assert.equal(h.state().showSiteName,false);
 const checkbox=h.get('analysisOptions').children.find(r=>r.children[1]?.textContent==='地铁线路').children[0];checkbox.checked=false;checkbox.onchange();assert.equal(h.state().analysis.options.metroLines,false);
 h.get('saveProject').click();const saved=JSON.parse(await h.downloads.at(-1).blob.text()),s=validateProject(saved);assert.equal(s.showSiteName,false);assert.equal(s.analysis.options.metroLines,false);assert.equal(s.analysis.metro.lines.length,2);
 const overlay=renderSatelliteOverlay({...s,mode:'satellite'},bounds);assert.ok(!overlay.includes('>我的设计场地<'));assert.ok(!overlay.includes('>SITE<'));assert.ok(!overlay.includes('data-analysis="metro-line"'));
 const image='data:image/png;base64,AA==';const svg=renderScene({...s,mode:'satellite',basemapStyle:{water:false}},bounds,null,{images:{satellite:image}});assert.ok(!svg.includes('>SITE<'));assert.match(svg,/metro-interchange/);
});
