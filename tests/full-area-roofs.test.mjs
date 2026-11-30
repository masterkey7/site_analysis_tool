import test from 'node:test';
import assert from 'node:assert/strict';
import {scanWindows} from '../dist/roof-tracing.js';
import {distance} from '../dist/core.js';

test('全范围自动描图覆盖边缘，内部图块相互重叠且适合单次识别',()=>{
  for(const [dx,dy] of [[.015,.013],[.025,.001],[.001,.025],[.0009,.001]]){
    const sw=[119.65,29.17],ne=[sw[0]+dx,sw[1]+dy];
    const tiles=scanWindows({sw,ne});
    const w=distance(sw,[ne[0],sw[1]]),h=distance(sw,[sw[0],ne[1]]);
    for(const [l,t,r,b] of tiles){
      assert.ok(0<=l&&l<r&&r<=1&&0<=t&&t<b&&b<=1);
      assert.ok(Math.max((r-l)*w,(b-t)*h)<850);
    }
    for(let j=0;j<=40;j++)for(let i=0;i<=40;i++){
      assert.ok(tiles.some(([l,t,r,b])=>l<=i/40&&i/40<=r&&t<=j/40&&j/40<=b));
    }
    if(tiles.length>1){
      const [l,t,r,b]=tiles[0];
      assert.ok(tiles.slice(1).some(([x,y,u,v])=>Math.min(r,u)>Math.max(l,x)&&Math.min(b,v)>Math.max(t,y)));
    }
  }
});
