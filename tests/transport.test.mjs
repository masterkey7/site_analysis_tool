import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeArea} from '../building-data.mjs';
import {drawSheet} from '../dist/building-render.js';
import {makeSheet,validateSheet} from '../dist/building-model.js';

test('bridge decks and existing arterial roads share ink, surface tracks and ungraded works are distinct',()=>{
  const tags=[{highway:'primary'},{highway:'construction',construction:'primary',bridge:'yes',layer:'1'},
    {railway:'rail',service:'siding'},{railway:'rail'},{railway:'subway'},{railway:'rail',tunnel:'yes'},
    {highway:'construction'},{highway:'proposed'},{highway:'residential'},{highway:'construction',construction:'tertiary'}];
  const elements=[{type:'node',id:1,lon:120.17,lat:30.24},{type:'node',id:2,lon:120.18,lat:30.245},
    ...tags.map((tags,i)=>({type:'way',id:i+10,tags,nodes:[1,2]}))];
  const area=decodeArea({elements},{sw:[120.16,30.22],ne:[120.21,30.27]});
  assert.deepEqual(area.context.map(c=>c.kind),['major','major','rail','rail','constructionRoad','road','major']);
  assert.equal(area.context[1].bridgeLevel,1);assert.equal(area.context[2].siding,true);
  const sheet=validateSheet(makeSheet(area,{sample:'test',name:'交通图层',boundary:[]}));
  const {svg}=drawSheet(sheet);
  const color=svg.match(/id="context-major"[^>]+ stroke="([^"]+)"/)[1];
  assert.ok(svg.includes('stroke="'+color+'" stroke-width="11"'));
  const bridgeStart=svg.indexOf('stroke-linecap="butt"');
  assert.ok(bridgeStart>svg.indexOf('id="context-rail"'));
  assert.match(svg.slice(bridgeStart),/stroke="#fffefa"[^>]*\/><path [^>]*stroke="#454440" stroke-width="11"/);
  assert.match(svg,/id="context-constructionRoad"[^>]+stroke-dasharray=/);
  assert.ok(svg.includes('>铁路</text>')&&svg.includes('>跨线桥</text>'));
  delete area.transportVersion;
  area.context=[area.context[0]];
  assert.doesNotThrow(()=>validateSheet(sheet));
  assert.ok(!drawSheet(sheet).svg.includes('>铁路</text>'));
});
