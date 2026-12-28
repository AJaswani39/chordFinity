const { test } = require('node:test');
const assert = require('node:assert/strict');
const { recognizeChord, CHORD_DEFINITIONS } = require('../src/music/chords.ts');
const { createLiveChordPipeline } = require('../src/audio/liveChord.ts');
const { roomFixture } = require('./room-fixtures.cjs');
const { mountChordApp } = require('./helpers/chord-ui-harness.cjs');

test('live C-E-G int16 PCM reaches confirmed notes, React state and mounted C major label',async()=>{
 const app=mountChordApp();
 try {
  app.press('Polyphonic'); app.press('Show diagnostics'); await app.start();
  const samples=roomFixture('sustained chord proxy',1.5);
  for(let start=0;start<samples.length;start+=4800) {
   const buffer=new ArrayBuffer(Math.min(4800,samples.length-start)*2), view=new DataView(buffer);
   for(let i=0;i<buffer.byteLength/2;i++) view.setInt16(i*2,Math.round(samples[start+i]*32767),true);
   await app.pcm(buffer);
  }
  const label=app.all().find(n=>n.type==='Text' && n.props.accessibilityLabel==='C major');
  const detectedPanel=app.all().find(n=>n.type==='View' && app.text(n).startsWith('Chord Name: CDetected notes'));
  assert.ok(detectedPanel,'polyphonic detected-notes panel must show Chord Name: C');
  assert.ok(label,'mounted visible Text must display C major'); assert.equal(app.text(label),'C');
  assert.ok(app.all().indexOf(label)<app.all().findIndex(n=>n.type==='GrandStaff'),'chord is above the staff');
  const staff=app.all().find(n=>n.type==='GrandStaff');
  assert.deepEqual(staff.props.notes.map(n=>n.midi),[60,64,67]);
  assert.match(app.text(),/Confirmed MIDI notes · 60, 64, 67/);
  assert.match(app.text(),/Unique pitch classes · 0, 4, 7/);
  assert.match(app.text(),/Raw recognition · C \(major, exact\)/);
  // Diagnostic sampling can precede confirmation; it must settle on the next due refresh.
  await new Promise(r=>setTimeout(r,210));
  const buffer=new ArrayBuffer(9600), view=new DataView(buffer);
  for(let i=0;i<4800;i++) view.setInt16(i*2,Math.round(samples[i]*32767),true);
  await app.pcm(buffer);
  assert.match(app.text(),/Stabilized result · C \(major, exact\)/);
  for(let i=0;i<5;i++) await app.pcm(new ArrayBuffer(9600));
  assert.ok(!app.all().some(n=>n.props.accessibilityLabel==='C major'),'silence removes old chord label');
 } finally {app.cleanup();}
});

test('diagnostic evaluation preserves recognition, explains rejections and observes repeated note references',()=>{
 const notes=[{midi:60,confidence:.65},{midi:64,confidence:.65},{midi:67,confidence:.65}];
 let result; const pipeline=createLiveChordPipeline(r=>{result=r;});
 pipeline.update(notes,43,true);pipeline.update(notes,43,true);
 const snapshot=pipeline.update(notes,43,true);
 assert.equal(result.primary.quality,'major'); assert.equal(snapshot.raw.primary.score,.65);
 assert.ok(snapshot.candidates.some(c=>c.quality==='major' && c.root===0 && c.rejection===null));
 assert.deepEqual(snapshot.raw,recognizeChord(notes));
 const rejected=pipeline.update([...notes,{midi:66,confidence:.9}],43,true);
 assert.equal(rejected.raw.kind,'unrecognized');assert.match(rejected.reason,/No eligible chord/);
 assert.ok(rejected.candidates.some(c=>c.rejection));
 pipeline.reset(); assert.equal(result.kind,'silence');
});

test('optional diagnostics do not change acceptance, scores or primary ordering in any key',()=>{
 for(const definition of CHORD_DEFINITIONS) for(let root=0;root<12;root++) {
  for(const extra of [[],[{midi:60+root+1,confidence:.9}]]) {
   const notes=[...definition.intervals.map(i=>({midi:48+root+i,confidence:.9})),...extra];
   const audit={candidates:[]};
   const result=recognizeChord(notes,undefined,audit);
   assert.deepEqual(result,recognizeChord(notes));
   assert.ok(audit.candidates.length<=6);
   if(result.primary) {
    assert.equal(audit.candidates[0].root,result.primary.root);
    assert.equal(audit.candidates[0].quality,result.primary.quality);
   }
  }
 }
});

for(const [label,notes] of [['C11',[48,52,55,58,62,65]],['C13',[48,52,55,58,62,65,69]]]) {
 test(`live ${label} PCM displays Chord Name in the detected-notes panel`,async()=>{
  const app=mountChordApp();
  try {
   app.press('Polyphonic'); await app.start();
   for(let start=0;start<48000;start+=4800) {
    const pcm=new ArrayBuffer(9600),view=new DataView(pcm);
    for(let i=0;i<4800;i++) {
     const sample=notes.reduce((sum,n)=>sum+.045*Math.sin(2*Math.PI*440*2**((n-69)/12)*(start+i)/48000),0);
     view.setInt16(i*2,Math.round(sample*32767),true);
    }
    await app.pcm(pcm);
   }
   assert.ok(app.all().some(n=>n.type==='View' && app.text(n).startsWith(`Chord Name: ${label}Detected notes`)));
   assert.deepEqual(app.all().find(n=>n.type==='GrandStaff').props.notes.map(n=>n.midi),notes);
  } finally { app.cleanup(); }
 });
}
