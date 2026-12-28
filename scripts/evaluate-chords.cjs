const { performance } = require('node:perf_hooks');
const fs = require('node:fs');
const { CHORD_DEFINITIONS, recognizeChord, createChordTracker } = require('../src/music/chords.ts');
let total=0, primaryCorrect=0, includedCorrect=0;
const cases=[];
for(const d of CHORD_DEFINITIONS) for(let root=0;root<12;root++) for(let inversion=0;inversion<d.intervals.length;inversion++) {
 const bass=48+root+d.intervals[inversion];
 const base=d.intervals.map(i=>bass+((i-d.intervals[inversion]+12)%12));
 for(const doubled of [false,true]) {
  const notes=(doubled?[...base,...base.map(n=>n+12)]:base).map(midi=>({midi,confidence:.95}));
  const r=recognizeChord(notes); total++;
  const correct=c=>c && c.root===root && c.quality===d.id;
  if(correct(r.primary)) primaryCorrect++;
  if([r.primary,...r.alternatives].some(correct)) includedCorrect++;
  cases.push(notes);
 }
}
const tracker=createChordTracker();
for(let i=0;i<2000;i++) tracker.update(recognizeChord(cases[i%cases.length]),i*43);
const times=[];
for(let i=0;i<10000;i++) {
 const start=performance.now(); tracker.update(recognizeChord(cases[i%cases.length]),i*43+100000);
 times.push(performance.now()-start);
}
const averageMs=times.reduce((a,b)=>a+b,0)/times.length; times.sort((a,b)=>a-b);
const result={fixtureType:'symbolic MIDI; not audio or real-device accuracy',total,primaryCorrect,includedCorrect,
 primaryPercent:100*primaryCorrect/total,includedPercent:100*includedCorrect/total,
 benchmark:{iterations:times.length,averageMs,p95Ms:times[Math.floor(times.length*.95)],maxMs:times.at(-1),scope:'recognizeChord + tracker; excludes React/native/DSP'}};
fs.mkdirSync('reports',{recursive:true}); fs.writeFileSync('reports/chord-results.json',JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result,null,2));
