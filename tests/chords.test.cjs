const { test } = require('node:test');
const assert = require('node:assert/strict');
const { recognizeChord, createChordTracker, chordName } = require('../src/music/chords.ts');
const fixtures = [
 ['major',[0,4,7]], ['minor',[0,3,7]], ['diminished',[0,3,6]], ['augmented',[0,4,8]],
 ['sus2',[0,2,7]], ['sus4',[0,5,7]], ['major6',[0,4,7,9]], ['minor6',[0,3,7,9]],
 ['dominant7',[0,4,7,10]], ['major7',[0,4,7,11]], ['minor7',[0,3,7,10]],
 ['minorMajor7',[0,3,7,11]], ['halfDiminished7',[0,3,6,10]], ['diminished7',[0,3,6,9]],
 ['add9',[0,2,4,7]], ['minorAdd9',[0,2,3,7]],
 ['dominant9',[0,4,7,10,2]], ['major9',[0,4,7,11,2]], ['minor9',[0,3,7,10,2]],
 ['dominant11',[0,4,7,10,2,5]], ['major11',[0,4,7,11,2,5]], ['minor11',[0,3,7,10,2,5]],
 ['dominant13',[0,4,7,10,2,5,9]], ['major13',[0,4,7,11,2,5,9]], ['minor13',[0,3,7,10,2,5,9]],
];
const recognize = (midis) => recognizeChord(midis.map(midi => ({midi, confidence: 0.95})));
const candidates = r => [r.primary, ...r.alternatives].filter(Boolean);
for (const [quality, intervals] of fixtures) for(let root=0;root<12;root++) {
 test(`${quality} root ${root}: all inversions and doublings`, () => {
  for(let inversion=0;inversion<intervals.length;inversion++) {
   const bass = 48+root+intervals[inversion];
   const base = intervals.map(i => bass+((i-intervals[inversion]+12)%12));
   const notes = [...base, ...base.map(n=>n+12)];
   const r = recognize(notes);
   const c = candidates(r).find(c=>c.root===root && c.quality===quality);
   assert.ok(c, JSON.stringify(r)); assert.equal(c.exact,true);
   assert.equal(c.inversion,inversion); assert.equal(r.bass,Math.min(...notes));
   assert.deepEqual(r.notes.map(n=>n.midi),notes.sort((a,b)=>a-b));
  }
 });
}
test('ambiguity retains C6 and Am7; inversions do not dictate roots', () => {
 const r=recognize([48,52,55,57]);
 assert.ok(candidates(r).some(c=>c.root===0 && c.quality==='major6'));
 assert.ok(candidates(r).some(c=>c.root===9 && c.quality==='minor7'));
 const inverted=recognize([52,55,60]);
 assert.equal(chordName(inverted.primary,inverted.bass),'C/E');
 assert.equal(chordName(recognize([49,53,56]).primary,49,'flat'),'D♭');
});
test('silence, octave-only single, interval and arbitrary cluster', () => {
 assert.equal(recognize([]).kind,'silence'); assert.equal(recognize([48,60]).kind,'single');
 assert.equal(recognize([60,67]).kind,'interval');
 for(const cluster of [[60,61,62],[60,61,62,63,64],[60,64,67,70,73]]) assert.equal(recognize(cluster).kind,'unrecognized');
});
test('missing fifth supported conservatively; strong extras rejected; weak extra penalized',()=>{
 const r=recognize([60,64,70]);
 assert.equal(r.primary.quality,'dominant7'); assert.deepEqual(r.primary.missing,[7]);
 assert.equal(r.primary.exact,false);
 assert.equal(recognize([60,64,67,66]).kind,'unrecognized');
 const weak=recognizeChord([{midi:60},{midi:64},{midi:67},{midi:66,confidence:0.15}]);
 assert.equal(weak.primary.quality,'major'); assert.deepEqual(weak.primary.unexpected,[6]);
 assert.ok(weak.primary.score < recognize([60,64,67]).primary.score);
 assert.equal(recognizeChord([{midi:60,confidence:.1},{midi:64,confidence:.1},{midi:67,confidence:.1}]).kind,'unrecognized');
});
test('rapid transitions, phantom frame, silence and reset',()=>{
 const tracker=createChordTracker(), c=recognize([60,64,67]), f=recognize([65,69,72]), phantom=recognize([60,64,66,67]);
 assert.equal(tracker.update(c,0).kind,'silence'); tracker.update(c,43);
 assert.equal(tracker.update(c,86).primary.root,0);
 assert.equal(tracker.update(phantom,129).primary.root,0);
 assert.equal(tracker.update(c,172).primary.root,0);
 tracker.update(f,215); tracker.update(f,258);
 assert.equal(tracker.update(f,301).primary.root,5);
 assert.equal(tracker.update(recognize([]),344).kind,'silence');
 assert.equal(tracker.update(f,387).kind,'silence');
 assert.equal(tracker.reset().kind,'silence');
});
test('invalid input ignored and octave doublings do not inflate score',()=>{
 assert.equal(recognizeChord([{midi:NaN},{midi:128},{midi:60,confidence:NaN}]).kind,'silence');
 assert.equal(recognize([48,52,55]).primary.score,recognize([48,52,55,60,64,67]).primary.score);
});

test('extended voicings allow declared omissions but require third, seventh and top extension',()=>{
 for(const [quality,intervals] of fixtures.filter(([id])=>/11|13/.test(id))) for(let root=0;root<12;root++) {
  const top=quality.endsWith('13')?9:5;
  const third=quality.startsWith('minor')?3:4;
  const seventh=quality.startsWith('major')?11:10;
  const lean=[0,third,seventh,top].map(i=>48+root+i);
  const r=recognize(lean);
  assert.ok(candidates(r).some(c=>c.root===root && c.quality===quality),quality+' lean '+root);
  for(const omitted of [third,seventh,top]) {
   const wrong=recognize(intervals.filter(i=>i!==omitted).map(i=>48+root+i));
   assert.ok(!candidates(wrong).some(c=>c.root===root && c.quality===quality),quality+' missing '+omitted);
  }
 }
});
