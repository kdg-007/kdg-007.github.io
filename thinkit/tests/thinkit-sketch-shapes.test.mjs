import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {rng,shape} from './sketch-strokes.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..');
const m={exports:{}};vm.runInNewContext(fs.readFileSync(path.join(root,'thinkit/ae77075fb58b3483a94b/assets/sketch-shapes.js'),'utf8'),{module:m,globalThis:{}});
const {classify}=m.exports;
const WANT={box:'box',roundbox:'roundbox',ellipse:'ellipse',circle:'ellipse',diamond:'diamond',slanted:'slanted',triangle:'triangle',line:'line',arrow:'line',curve:'curve',scratch:'scratch'};

test('hand-drawn strokes are recognised: boxes, rounded boxes, circles, diamonds, slanted boxes, triangles, lines, scribble-outs',()=>{
  for(const [drawn,want] of Object.entries(WANT)){
    let right=0;for(let s=1;s<=200;s++)if(classify(shape(drawn,rng(s*977+drawn.length*13))).type===want)right++;
    assert.ok(right>=(drawn==='roundbox'?180:198),`${drawn}: ${right}/200 recognised as ${want}`);
  }
});
test('an arrow drawn in one stroke is a line ending at its tip; a dot is a tap; size does not matter',()=>{
  const a=classify(shape('arrow',rng(5),{w:300,h:10}));assert.equal(a.type,'line');assert.ok(a.arrow);assert.ok(Math.abs(a.to.x-400)<20,'ends at the tip, not the hook');
  assert.equal(classify([{x:10,y:10},{x:11,y:11}],{scale:1}).type,'tap');
  assert.equal(classify([{x:10,y:10},{x:11,y:11}],{scale:40}).type,'line','zoomed far in, a short stroke is real');
  for(const k of [0.25,4])assert.equal(classify(shape('diamond',rng(9),{w:160*k,h:80*k})).type,'diamond');
});
