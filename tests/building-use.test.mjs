import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodeArea, joinWays } from '../building-data.mjs';
import { insideRing, makeSheet, validateSheet, studyBounds, usableStudyBounds } from '../dist/building-model.js';
import { drawSheet } from '../dist/building-render.js';

test('station footprints receive transport use on analysis and legacy restore while user overrides survive', () => {
  const bounds={sw:[120.16,30.22],ne:[120.21,30.27]};
  const nodes=[[120.17,30.24],[120.171,30.24],[120.171,30.241]].map(([lon,lat],i)=>({type:'node',id:i+1,lon,lat}));
  const tags=[{building:'train_station',name:'杭州站'}, {building:'yes',amenity:'bus_station'},
    {building:'yes',aeroway:'terminal'}, {building:'yes',railway:'station'},
    {building:'yes',name:'铁路局'}, {building:'train_station','building:use':'office'}, {railway:'platform'}];
  const ways=tags.map((tags,i)=>({type:'way',id:10+i,tags,nodes:[1,2,3,1]}));
  const area=decodeArea({elements:[...nodes,...ways]},bounds);
  assert.deepEqual(area.buildings.map(b=>b.use),['transport','transport','transport','transport','unknown','office']);
  const sheet=makeSheet(area,{sample:'station',name:'城站',boundary:[]});
  const station=area.buildings[0];
  station.use='unknown';station.candidate='residential';
  sheet.edits[station.id]='hotel';
  delete sheet.colors.transport;
  validateSheet(sheet);
  assert.equal(station.use,'transport');
  assert.equal(station.candidate,undefined);
  assert.equal(sheet.edits[station.id],'hotel');
  const svg=drawSheet(sheet).svg;
  assert.match(svg,/id="use-transport"/);
  assert.match(svg,/>交通<\/text>/);
});

test('multipart footprints join by node identity and reject open chains', () => {
  const [ring] = joinWays([[1, 2, 3], [1, 4, 3]]);
  assert.equal(ring[0], ring.at(-1));
  assert.deepEqual([...new Set(ring)].sort(), [1, 2, 3, 4]);
  assert.equal(joinWays([[1, 2, 3], [4, 5]]), null);
});

for (const sample of ['hangzhou', 'luodian']) {
  test(sample + ' exports one vector object per building and keeps suggestions unassigned', async () => {
    const area = JSON.parse(await readFile(new URL('../dist/building-' + sample + '.json', import.meta.url)));
    const sheet = makeSheet(area, { sample, name: sample, boundary: [] });
    validateSheet(sheet);
    const candidate = area.buildings.find(b => b.candidate && b.use === 'unknown');
    assert.ok(candidate);
    const { svg } = drawSheet(sheet);
    assert.equal((svg.match(/data-object=/g) || []).length, area.buildings.filter(b=>!b.undergroundStation).length);
    if(sample==='hangzhou'){
      const water=area.context.filter(c=>c.kind==='water');
      // Opposite sides of the embankment by the stadium, in the sample's GCJ-02 frame.
      assert.ok(water.some(c=>insideRing([120.2235,30.2328],c.paths)));
      assert.ok(!water.some(c=>insideRing([120.2289,30.2295],c.paths)));
      assert.ok(svg.includes('>水体</text>'));
      const stations=area.buildings.filter(b=>b.undergroundStation);
      assert.deepEqual(stations.map(s=>s.name).sort(),['博览中心','奥体中心'].sort());
      assert.ok(!svg.includes('data-station='));
      sheet.showUndergroundStations=true;
      const enabled=drawSheet(sheet);
      for(const station of stations){
        assert.ok(enabled.svg.includes('data-station="'+station.id+'"'));
        assert.ok(!enabled.bounds.has(station.id));
      }
      sheet.showUndergroundStations=false;
    }
    assert.equal(sheet.edits[candidate.id], undefined);
    sheet.edits[candidate.id] = candidate.candidate;
    assert.notEqual(drawSheet(sheet).svg, svg);
  });
}

test('custom building studies fit a neighborhood around the confirmed parcel when the city frame is unsuitable', () => {
  const job = {
    boundary: [[121.48,31.27],[121.481,31.27],[121.481,31.271]],
    bounds: {sw:[121.3,31.1], ne:[121.7,31.4]}
  };
  assert.equal(usableStudyBounds(studyBounds(job,'frame'),job.boundary), false);
  for (const margin of ['300','600']) {
    const local = studyBounds(job,margin);
    assert.ok(usableStudyBounds(local,job.boundary));
    assert.ok(local.sw[0] < 121.48 && local.ne[1] > 31.271);
  }
  assert.equal(usableStudyBounds({sw:[120.22,30.22],ne:[120.23,30.23]},job.boundary),false);
  assert.equal(usableStudyBounds(null,job.boundary),false);
});
