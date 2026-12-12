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
const WANT={box:'box',roundbox:'roundbox',ellipse:'ellipse',circle:'ellipse',diamond:'diamond',slanted:'slanted',triangle:'triangle',note:'note',document:'document',line:'line',arrow:'line',curve:'curve',scratch:'scratch'};
// Share of 300 sloppy hand-drawn strokes (wobble, tilt, rounded or overshot corners, gaps) that must be read right.
const NEED={box:.97,slanted:.94,ellipse:.97,circle:.97,diamond:.97,roundbox:.9,triangle:.95,note:.85,document:.85,line:.99,arrow:.99,curve:.97,scratch:.97};

test('hand-drawn strokes are recognised: boxes, pills, circles, diamonds, slanted boxes, triangles, annotations, documents, lines, scribble-outs',()=>{
  for(const [drawn,want] of Object.entries(WANT)){
    let right=0;for(let s=1;s<=300;s++)if(classify(shape(drawn,rng(s*977+drawn.length*13))).type===want)right++;
    assert.ok(right>=NEED[drawn]*300,`${drawn}: ${right}/300 recognised as ${want}`);
  }
});
test('a tilted rectangle stays a rectangle; only leaning sides make it slanted (Input / Output)',()=>{
  const rect=(deg,lean)=>{const w=220,h=90,s=Math.tan(lean*Math.PI/180)*h,pts=[];const V=[{x:s,y:0},{x:w+s,y:0},{x:w,y:h},{x:0,y:h}];
    for(let i=0;i<4;i++){const a=V[i],b=V[(i+1)%4];for(let k=0;k<30;k++)pts.push({x:a.x+(b.x-a.x)*k/30,y:a.y+(b.y-a.y)*k/30});}pts.push(pts[0]);
    const r=deg*Math.PI/180;return pts.map(p=>({x:200+p.x*Math.cos(r)-p.y*Math.sin(r),y:200+p.x*Math.sin(r)+p.y*Math.cos(r)}));};
  for(const deg of [-6,-3,0,3,6])assert.equal(classify(rect(deg,0)).type,'box',`tilted ${deg}°`);
  for(const lean of [15,22,35])for(const deg of [-4,0,4])assert.equal(classify(rect(deg,lean)).type,'slanted',`leaning ${lean}°, tilted ${deg}°`);
});
test('an arrow drawn in one stroke is a line ending at its tip; a dot is a tap; size does not matter',()=>{
  const a=classify(shape('arrow',rng(5),{w:300,h:10}));assert.equal(a.type,'line');assert.ok(a.arrow);assert.ok(Math.abs(a.to.x-400)<20,'ends at the tip, not the hook');
  assert.equal(classify([{x:10,y:10},{x:11,y:11}],{scale:1}).type,'tap');
  assert.equal(classify([{x:10,y:10},{x:11,y:11}],{scale:40}).type,'line','zoomed far in, a short stroke is real');
  for(const k of [0.25,4])assert.equal(classify(shape('diamond',rng(9),{w:160*k,h:80*k})).type,'diamond');
});
