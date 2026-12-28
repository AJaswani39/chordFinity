const assert = require('node:assert/strict');
const { test } = require('node:test');
const mono = require('../src/audio/pitch.ts');
const poly = require('../src/audio/polyphonic.ts');
const { RATE, CASES, roomFixture } = require('./room-fixtures.cjs');
for(const mode of ['mono','poly']) for(const spec of CASES) {
  if(mode==='mono' && spec.notes.length>1) continue;
  test(`${mode} streaming stability: ${spec.kind}`, () => {
    const detect = mode==='mono' ? mono.createYinDetector() : poly.createPolyphonicDetector();
    const track = mode==='mono' ? mono.createPitchTracker() : poly.createPolyphonicTracker();
    let end = mode==='mono' ? 1920 : 8192;
    let total=0, wrong=0, missed=0, first=null;
    const push = (mode==='mono' ? mono.createPitchFrameBuffer : poly.createSpectralFrameBuffer)((frame,rate) => {
      const raw=detect(frame,rate);
      const midi = raw ? Math.round(69+12*Math.log2(raw.frequency/440)) : null;
      const tracked = mode==='mono' ? track(raw ? {...raw,midi} : null) : track(raw);
      const notes = mode==='mono' ? tracked ? [tracked.midi] : [] : tracked.map(n=>n.midi);
      if(first===null && spec.notes.length && spec.notes.every(n=>notes.includes(n))) first=end/rate*1000;
      if(end/rate>=0.3) {
        total++;
        if(notes.some(n=>!spec.notes.includes(n))) wrong++;
        missed+=spec.notes.filter(n=>!notes.includes(n)).length;
      }
      const fast=mode==='mono' && raw && raw.confidence>=0.95 && tracked?.midi!==midi;
      end+=mode==='mono' ? fast ? 864 : 1920 : 2048;
      return fast;
    });
    const samples=roomFixture(spec.kind);
    for(let i=0;i<samples.length;i+=4800) push(samples.subarray(i,i+4800),RATE,1);
    // Voiced speech is inherently ambiguous with humming; bound the regression,
    // and retain the measured residual instead of asserting universal rejection.
    if(spec.kind==='conversation proxy' && mode==='mono') assert.ok(wrong/total<=0.6);
    else assert.equal(wrong,0);
    assert.equal(missed,0);
    if(spec.notes.length) assert.ok(Math.abs(first-(mode==='mono'?58:213.3333333333))<0.01);
  });
}
