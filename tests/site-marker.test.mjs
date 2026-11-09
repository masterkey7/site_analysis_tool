import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialState,validateProject} from '../dist/core.js';
import {renderAnalysis} from '../dist/analysis-svg.js';
import {renderScene,renderSatelliteOverlay} from '../dist/scene.js';
import {harness} from './helpers/workbench-harness.mjs';
const bounds={sw:[120.1,30.1],ne:[120.3,30.3]};
const boundary=[[120.19,30.19],[120.21,30.19],[120.2,30.21]];
const analysis={bounds,boundary,site:{name:'设计场地',point:[120.2,30.2],labelPoint:[120.29,30.12]},features:[],districts:[],options:{rings:false,links:false}};
test('圆圈与红线框互斥，四种底图共用，名称隐藏不改变场地几何且无场地引线',()=>{
 for(const mode of ['light','moss','dark','satellite'])for(const style of ['circle','boundary'])for(const showSiteName of [true,false]){
  const svg=renderAnalysis(analysis,{mode,siteMarkerStyle:style,showSiteName,showTitle:false,showNorth:false,showLegend:false});
  assert.equal(svg.includes('data-analysis="site-boundary"'),style==='boundary');
  assert.equal(svg.includes('data-analysis="site-marker"'),style==='circle');
  assert.equal(svg.includes('>设计场地<'),showSiteName);
  assert.ok(!/<path\b[^>]*\sopacity="0.65"/.test(svg));
  if(style==='boundary')assert.match(svg,/data-analysis="site-boundary"[^>]*fill="none"[^>]*stroke="#ed3434"/);
 }
});
test('场地样式保存导入、撤销重做和编辑边界可用；旧项目默认圆圈',async()=>{
 const s=initialState();delete s.siteMarkerStyle;
 assert.equal(validateProject({app:'site-atlas',version:2,state:s}).siteMarkerStyle,'circle');
 const h=harness();await h.boot();const original=h.state().boundary;
 const control=h.get('siteMarkerStyle');control.value='boundary';control.onchange({target:control});
 assert.equal(h.state().siteMarkerStyle,'boundary');assert.deepEqual(h.state().boundary,original);
 assert.equal(h.run('sitePolygon.options.strokeOpacity'),1);assert.equal(h.run('siteMarker.map'),null);
 h.get('undoBtn').click();assert.equal(h.state().siteMarkerStyle,'circle');assert.equal(h.run('sitePolygon.options.strokeOpacity'),0);
 h.get('redoBtn').click();assert.equal(h.state().siteMarkerStyle,'boundary');
 h.get('saveProject').click();const saved=JSON.parse(await h.downloads.at(-1).blob.text());
 assert.equal(validateProject(saved).siteMarkerStyle,'boundary');
 control.value='circle';control.onchange({target:control});h.get('boundaryEdit').click();
 assert.equal(h.run('sitePolygon.options.strokeOpacity'),1);
});
test('卫星预览与导出一致，确认前仍能看到边界',()=>{
 const s={...initialState(),boundary,siteConfirmed:true,analysis,mode:'satellite',siteMarkerStyle:'boundary',showSiteName:false,basemapStyle:{water:false}};
 const overlay=renderSatelliteOverlay(s,bounds),output=renderScene(s,bounds,null,{images:{satellite:'data:image/png;base64,AA=='}});
 for(const svg of [overlay,output]){assert.match(svg,/data-analysis="site-boundary"/);assert.ok(!svg.includes('data-analysis="site-marker"'));assert.ok(!svg.includes('>SITE<'));}
 const pending=renderSatelliteOverlay({...s,siteMarkerStyle:'circle',siteConfirmed:false},bounds);assert.match(pending,/data-analysis="site-boundary"/);
});

test('越界 SITE 回到图框，正常微调位置保留，SITE 名称不重复两行',()=>{
 const draw=point=>renderAnalysis({...analysis,site:{...analysis.site,labelPoint:point}},{showTitle:false,showLegend:false,interactive:true});
 const svg=draw([110,20]),label=svg.match(/data-feature="site" data-label-x="([^"]+)" data-label-y="([^"]+)"/);
 assert.ok(label);assert.ok(Number(label[1])>=0&&Number(label[1])<1000);assert.ok(Number(label[2])>=0&&Number(label[2])<750);assert.match(svg,/>SITE</);
 const manual=renderAnalysis(analysis,{projectPoint:p=>p,showTitle:false,showLegend:false,interactive:true});
 assert.match(manual,/data-feature="site" data-label-x="120.29" data-label-y="30.12"/);
 const onlySite=renderAnalysis({...analysis,site:{...analysis.site,name:'SITE'}},{showTitle:false,showLegend:false});assert.equal((onlySite.match(/>SITE</g)||[]).length,1);
});
