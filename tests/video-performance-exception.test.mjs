import test from 'node:test';
import assert from 'node:assert/strict';
import {acceptsVideoP95Exception} from '../scripts/video-performance-exception.mjs';
const input={policy:{decision:'user-accepted-P95-only',rendererSourceSha256:'same',acceptedP95Ms:18.753658},sourceSha256:'same',runId:'current',
  metrics:{runId:'current',durationsNs:Array(100).fill(1),p95Ms:18.753658,p99Ms:23.8242,above33_3msPercent:0,droppedMetrics:0},
  stdout:'There was 1 failure: Exact interaction P95 must be <=16.7ms: 18.753658 Tests run: 1,  Failures: 1'};
test('accepted P95 evidence is scoped and never hides worse timing, lost callbacks or another build',()=>{
  assert.equal(acceptsVideoP95Exception(input),true);
  for(const patch of [{p95Ms:19},{p99Ms:34},{above33_3msPercent:1.1},{droppedMetrics:1},{runId:'stale'},{durationsNs:[]},{p95Ms:NaN}])
    assert.equal(acceptsVideoP95Exception({...input,metrics:{...input.metrics,...patch}}),false);
  for(const patch of [{sourceSha256:'different'},{stdout:'Process crashed'},{stdout:'There were 2 failures:'}])
    assert.equal(acceptsVideoP95Exception({...input,...patch}),false);
});
