import test from 'node:test';
import assert from 'node:assert/strict';
import {makeSheet, reconcileFootprints, editableBuildings, validateSheet} from '../dist/building-model.js';
import {drawSheet} from '../dist/building-render.js';
const point=(x,y)=>[120+x/96300,30+y/111195];
function feature(i,x,y,satellite=false){
  const r=[[0,0],[35,0],[35,18],[0,18],[0,0]].map(([a,b])=>point(a+x,b+y));
  return {id:(satellite?'roof/':'way/')+i,rings:[r],use:satellite?'unknown':'residential',...(satellite&&{source:'satellite-roof'})};
}
function projectOf(buildings){
  return makeSheet({buildings,crs:'GCJ02',context:[],bounds:{sw:point(-40,-40),ne:point(250,250)}},{sample:'test',name:'编辑',boundary:[]});
}
test('paired displaced roofs collapse onto mapped homes, independent neighbours survive',()=>{
  const buildings=[feature(1,0,0),feature(2,70,0),feature(3,140,0),feature(4,0,-15,true),feature(5,70,-15,true),feature(6,140,-15,true),feature(7,140,25,true)];
  const sheet=projectOf(buildings);reconcileFootprints(sheet);reconcileFootprints(sheet);
  assert.deepEqual(editableBuildings(sheet).map(b=>b.id),['way/1','way/2','way/3','roof/7']);
});
test('isolated adjoining footprints survive without corroborating displacement',()=>{
  const sheet=projectOf([feature(1,0,0),feature(2,0,20,true)]);reconcileFootprints(sheet);
  assert.equal(editableBuildings(sheet).length,2);
});
test('movement preserves curved geometry and holes, deletion survives export and reimport',()=>{
  const building=feature(1,5,5,true);
  building.rings.push(feature(2,5,5).rings[0].map(([x,y])=>[(x+120.0001)/2,(y+30.0001)/2]));
  building.roofCurves=[{start:0,end:1,controls:building.rings[0].slice(0,2)}];
  const sheet=projectOf([building]);sheet.placement={'roof/1':{offset:[.000001,.000002]}};
  const [moved]=editableBuildings(sheet);assert.notDeepEqual(moved.rings[1],building.rings[1]);assert.deepEqual(moved.roofCurves[0].controls,moved.rings[0].slice(0,2));
  sheet.placement['roof/1'].deleted=true;
  assert.doesNotMatch(drawSheet(validateSheet(JSON.parse(JSON.stringify(sheet)))).svg,/data-object=/);
});
