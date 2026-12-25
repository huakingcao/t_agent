/** A human-approved exception never converts unrelated failures to a pass. */
export function acceptsVideoP95Exception({policy,sourceSha256,runId,metrics,stdout}) {
  if(policy?.decision!=='user-accepted-P95-only'||sourceSha256!==policy.rendererSourceSha256)return false;
  if(metrics?.runId!==runId||!Array.isArray(metrics.durationsNs)||metrics.durationsNs.length<100)return false;
  if(!Number.isFinite(metrics.p95Ms)||metrics.p95Ms>policy.acceptedP95Ms||metrics.p95Ms<=16.7)return false;
  if(!Number.isFinite(metrics.p99Ms)||metrics.p99Ms>33.3||!Number.isFinite(metrics.above33_3msPercent)||metrics.above33_3msPercent>1||metrics.droppedMetrics!==0)return false;
  return stdout.includes('There was 1 failure:')&&stdout.includes('Exact interaction P95 must be <=16.7ms:')&&
    stdout.includes('Tests run: 1,  Failures: 1')&&!stdout.includes('Process crashed');
}
