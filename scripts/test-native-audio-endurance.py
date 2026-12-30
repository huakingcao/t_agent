"""Joint native video/animation gate and independent phone output sampling.

Requires the owned private-Pulse fixture, benchmark APKs and generated emulator
controller bindings used by test-native-audio.py. Never samples the user's audio.
A generated 619/997 Hz source must be playing in private host_output. Reports
aggregate signal levels only; retains strict video failures independently.
"""
import pathlib,subprocess,os,json,time,threading,sys,uuid,numpy as np,grpc
if os.environ.get('TARS_TEST_ISOLATED_DESKTOP')!='true':raise RuntimeError('Explicit owned fixture required')
root=pathlib.Path.cwd();state=root/'.state/audio-1.2';sys.path.insert(0,str(state))
duration=int(os.environ.get('TARS_TEST_SUSTAINED_MS','600000'))
assert duration in range(120000,600001),'Owned video gate supports 120–600 seconds'
attempt=state/('joint-endurance-'+str(uuid.uuid4()));attempt.mkdir(mode=0o700)
print('Joint endurance evidence:',attempt,flush=True)
import emulator_controller_pb2 as pb,emulator_controller_pb2_grpc as rpc
owned=json.loads((state/'fixture-owned.json').read_text())
assert pathlib.Path(owned['socket']).resolve()==(state/'pulse/pulse.sock').resolve(),'Private audio socket required'
assert pathlib.Path('/proc/'+str(owned['emulator'])+'/comm').read_text().startswith('qemu-system'),'Owned emulator required'
discovery=dict(l.split('=',1) for l in pathlib.Path('/tmp/avd/running/pid_'+str(owned['emulator'])+'.ini').read_text().splitlines() if '=' in l)
sampler=os.environ.get('TARS_TEST_AUDIO_SAMPLER','emulator-grpc')
assert sampler in ('emulator-grpc','private-pulse'),'Unknown owned output sampler'
channel=call=recorder=None
if sampler=='private-pulse':
 emulator_env=pathlib.Path('/proc/'+str(owned['emulator'])+'/environ').read_bytes().split(b'\0')
 assert ('PULSE_SERVER=unix:'+owned['socket']).encode() in emulator_env and b'PULSE_SINK=phone_output' in emulator_env,'Refusing user audio or source output'
 recorder=subprocess.Popen(['pacat','--record','--raw','--rate=48000','--channels=2','--format=s16le','--device=phone_output.monitor'],env={**os.environ,'PULSE_SERVER':'unix:'+owned['socket']},stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
 def packets():
  while True:
   pcm=recorder.stdout.read(19200)
   if not pcm:return
   yield pcm
else:
 channel=grpc.insecure_channel('127.0.0.1:8554');stub=rpc.EmulatorControllerStub(channel)
 call=stub.streamAudio(pb.AudioFormat(samplingRate=48000,channels=pb.AudioFormat.Stereo,format=pb.AudioFormat.AUD_FMT_S16),metadata=[('authorization','Bearer '+discovery['grpc.token'])],timeout=1000)
 def packets():
  for packet in call:yield packet.audio
rows=[];errors=[]
def capture():
 count=0;energy=0.;since=time.monotonic()
 try:
  with open(attempt/'output.jsonl','w') as log:
   for pcm in packets():
    if pcm:
     data=np.frombuffer(pcm,dtype='<i2').astype(float);energy+=float(np.dot(data,data));count+=len(data)
    now=time.monotonic()
    # One second of 48 kHz stereo PCM; wall-clock polling alone can drift
    # to 1.1 s windows when a 100 ms packet crosses the deadline by a fraction.
    if count>=96000 or now-since>=1.5:
     row={'wall':time.time(),'interval':now-since,'samples':count,'rms':float(np.sqrt(energy/max(1,count)))}
     rows.append(row);log.write(json.dumps(row)+'\n');log.flush();count=0;energy=0.;since=now
 except grpc.RpcError as e:
  if e.code()!=grpc.StatusCode.CANCELLED:errors.append(e.code().name)
thread=threading.Thread(target=capture,daemon=True);thread.start()
env={**os.environ,'PULSE_SERVER':'unix:'+owned['socket'],'PLAYWRIGHT_BROWSERS_PATH':str(root/'.state/desktop-browser/linux-x64'),'TARS_TEST_ISOLATED_DESKTOP':'true','TARS_TEST_OPTIMIZED_NATIVE':'true','TARS_TEST_EMULATOR_PID':str(owned['emulator']),'TARS_TEST_SUSTAINED_MS':str(duration),'TARS_TEST_AUDIO_FIXTURE':'private-pulse'}
started=time.time()
try:
 with open(attempt/'video.log','w') as log:result=subprocess.run(['node','scripts/test-product-native-video.mjs'],env=env,stdout=log,stderr=log,timeout=920)
 result_path=root/'.state/product-native-video-result.json'
 if not result_path.exists() or result_path.stat().st_mtime<started:
  # Retain this attempt's independent output even if video initialization failed.
  # Never use a previous run's receipt to manufacture an audio pass.
  partial={'videoExitCode':result.returncode,'incomplete':True,'reason':'No fresh video receipt','seconds':len(rows),'audibleSeconds':sum(x['rms']>100 for x in rows),'captureErrors':errors}
  (attempt/'audio-result.json').write_text(json.dumps(partial,indent=2))
  raise RuntimeError('No fresh video result; inspect this attempt video.log')
 meta=json.loads(result_path.read_text());run=meta['runId']
 (attempt/'video-result.json').write_text(json.dumps(meta,indent=2))
 for name in ['product-native-frame-metrics.json','product-native-sustained.json']:
  artifact=root/'.state'/name
  if artifact.exists():
   value=json.loads(artifact.read_text())
   if value.get('runId')==run:(attempt/name).write_text(json.dumps(value,indent=2))
 version=state/'emulator-version.json'
 if version.exists():(attempt/'emulator-version.json').write_text(version.read_text())
 telemetry=[json.loads(x) for x in (root/('.state/product-native-environment-'+run+'.jsonl')).read_text().splitlines()]
 assert telemetry[0]['utcMs']/1000>started,'Stale telemetry'
 start=telemetry[0]['utcMs']/1000+15;end=telemetry[-1]['utcMs']/1000-5
 selected=[x for x in rows if start<x['wall']<end]
 report={'runId':run,'sampler':sampler,'durationMs':duration,'finalTenMinuteScope':duration==600000,'videoExitCode':result.returncode,'seconds':len(selected),'audibleSeconds':sum(x['rms']>100 for x in selected),'minimumRms':min((x['rms'] for x in selected),default=None),'maximumRms':max((x['rms'] for x in selected),default=None),'captureErrors':errors}
 (attempt/'audio-result.json').write_text(json.dumps(report,indent=2));print(json.dumps(report),flush=True)
 assert len(selected)>duration/1000-50 and not errors,'Incomplete independent audio sampling'
 assert report['audibleSeconds']/len(selected)>.99,'Sustained phone output missing'
 assert result.returncode==0,'Video/performance gate failed; audio result retained separately'
finally:
 if call is not None:call.cancel()
 if channel is not None:channel.close()
 if recorder is not None:
  recorder.terminate();recorder.wait(timeout=5)
 thread.join(timeout=5)
