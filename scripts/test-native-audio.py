"""End-to-end Android system audio, with independent emulator output capture.

Requires the owned private-pulse/Xvfb/emulator fixture. Never records user audio.
Use generated test tones only. grpcio-tools and numpy are test dependencies.
"""
import pathlib,sys,subprocess,os,json,time,threading,hashlib,uuid
import numpy as np
import grpc
sys.path.insert(0,str(pathlib.Path('.state/audio-1.2').resolve()))
import emulator_controller_pb2 as pb,emulator_controller_pb2_grpc as rpc
root=pathlib.Path.cwd();state=root/'.state/audio-1.2';attempt=state/('android-audio-'+str(uuid.uuid4()));attempt.mkdir(mode=0o700);adb='/home/tars/Android/Sdk/platform-tools/adb'
variant='benchmark' if os.environ.get('TARS_TEST_OPTIMIZED_NATIVE')=='true' else 'debug'
product_apk=root/('android/client/build/outputs/apk/'+variant+'/client-'+variant+'.apk')
for package,apk in [('com.tars.agentremote',product_apk),('com.tars.agentremote.test',root/('android/client/build/outputs/apk/androidTest/'+variant+'/client-'+variant+'-androidTest.apk'))]:
 location=subprocess.check_output([adb,'-s','emulator-5556','shell','pm','path',package],text=True).strip()
 assert location.startswith('package:/data/app/') and '\n' not in location,'Owned installed package required'
 installed=subprocess.check_output([adb,'-s','emulator-5556','shell','sha256sum',location[8:]],text=True).split()[0]
 assert installed==hashlib.sha256(apk.read_bytes()).hexdigest(),'Installed audio acceptance artifact mismatch'
owned=json.loads((state/'fixture-owned.json').read_text());discovery=pathlib.Path('/tmp/avd/running/pid_'+str(owned['emulator'])+'.ini').read_text();metadata=dict(l.split('=',1) for l in discovery.splitlines() if '=' in l)
sampler=os.environ.get('TARS_TEST_AUDIO_SAMPLER','emulator-grpc')
assert sampler in ('emulator-grpc','private-pulse'),'Unknown owned audio sampler'
channel=call=recorder=None
if sampler=='private-pulse':
 emulator_env=pathlib.Path('/proc/'+str(owned['emulator'])+'/environ').read_bytes().split(b'\0')
 assert pathlib.Path(owned['socket']).resolve()==(state/'pulse/pulse.sock').resolve(),'Private output server required'
 assert ('PULSE_SERVER=unix:'+owned['socket']).encode() in emulator_env and b'PULSE_SINK=phone_output' in emulator_env,'Refusing user audio or desktop source output'
 recorder=subprocess.Popen(['pacat','--record','--raw','--rate=48000','--channels=2','--format=s16le','--device=phone_output.monitor'],env={**os.environ,'PULSE_SERVER':'unix:'+owned['socket']},stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
 def pcm_packets():
  while True:
   pcm=recorder.stdout.read(19200)
   if not pcm:return
   yield pcm
else:
 channel=grpc.insecure_channel('127.0.0.1:8554');stub=rpc.EmulatorControllerStub(channel)
 call=stub.streamAudio(pb.AudioFormat(samplingRate=48000,channels=pb.AudioFormat.Stereo,format=pb.AudioFormat.AUD_FMT_S16),metadata=[('authorization','Bearer '+metadata['grpc.token'])],timeout=180)
 def pcm_packets():
  for packet in call:yield packet.audio
packets=[];lock=threading.Lock();errors=[]
def listen():
 try:
  for pcm in pcm_packets():
   if pcm:
    with lock:packets.append((time.monotonic(),pcm))
 except grpc.RpcError as e:
  if e.code()!=grpc.StatusCode.CANCELLED:errors.append(e.code().name)
thread=threading.Thread(target=listen,daemon=True);thread.start()
env={**os.environ,'PULSE_SERVER':'unix:'+owned['socket']}
player=subprocess.Popen(['pacat','--playback','--raw','--rate=48000','--channels=2','--format=s16le','--device=host_output'],env=env,stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
stop=threading.Event();written=[0]
video_source=os.environ.get('TARS_AUDIO_VIDEO_SOURCE')=='true'
paused_source=os.environ.get('TARS_AUDIO_PAUSED_SOURCE')=='true'
assert not paused_source or video_source,'Paused-source test requires generated desktop video'
baseline=json.loads((state/'desktop-player.json').read_text()) if video_source else None
def tone():
 offset=0
 try:
  while not stop.is_set():
   t=(np.arange(4800)+offset)/48000
   data=(np.column_stack([np.sin(2*np.pi*619*t),np.sin(2*np.pi*997*t)])*10000).astype('<i2').tobytes()
   player.stdin.write(data);player.stdin.flush();written[0]+=len(data);offset+=4800
 except (BrokenPipeError,OSError):pass
feeder=threading.Thread(target=tone,daemon=True)
if video_source:
 player.terminate();player.wait()
else:feeder.start()
log=open(attempt/'instrumentation.log','wb')
subprocess.run([adb,'-s','emulator-5556','shell','rm','-f','/sdcard/Android/data/com.tars.agentremote/files/audio-stage.json'],check=True)
platform_video=os.environ.get('TARS_TEST_AUDIO_PLATFORM_VIDEO')=='true'
method='ownedPlatformOutputDuringVideoQuality' if platform_video else 'remoteCaptureNeverResumesPausedDesktopPlayer' if paused_source else 'systemOutputPlaybackVolumeMuteAndLifetime'
test=subprocess.Popen([adb,'-s','emulator-5556','shell','am','instrument','-w','-r','-e','ownedAudioFixture','private-pulse',*(['-e','ownedFullscreenAudio','true'] if os.environ.get('TARS_TEST_AUDIO_FULLSCREEN')=='true' else []),*(['-e','ownedRepeatedMedia','true'] if os.environ.get('TARS_TEST_AUDIO_REPEATED_MEDIA')=='true' else []),*(['-e','ownedRapidMedia','true'] if os.environ.get('TARS_TEST_AUDIO_RAPID_MEDIA')=='true' else []),'-e','class','com.tars.agent.mobile.NativeAudioTest#'+method,'com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner'],stdout=log,stderr=log)
stages={};last='';deadline=time.monotonic()+170
try:
 while test.poll() is None and time.monotonic()<deadline:
  result=subprocess.run([adb,'-s','emulator-5556','shell','cat','/sdcard/Android/data/com.tars.agentremote/files/audio-stage.json'],capture_output=True)
  try:name=json.loads(result.stdout).get('stage')
  except (ValueError,UnicodeError):name=None
  if name and name!=last:
   now=time.monotonic()
   source=json.loads((state/'desktop-player.json').read_text()) if video_source else None
   stages[name]={'time':now,'sourceBytes':source['frames'] if source else written[0],
    'sourceAlive':source['paused']==paused_source and not source['ended'] and time.time()-(state/'desktop-player.json').stat().st_mtime<2 if source else player.poll() is None,
    'sourceState':source}
   last=name
   print('Android playout stage:',name,flush=True)
  time.sleep(.25)
 if test.poll() is None:test.terminate();raise RuntimeError('Audio test deadline')
 log.close()
 results={}
 for name,stage in stages.items():
  if name=='complete':continue
  start=stage['time']+1.5;end=stage['time']+4.5
  with lock:chunks=[data for stamp,data in packets if start<=stamp<=end]
  samples=np.frombuffer(b''.join(chunks),dtype='<i2')
  rms=float(np.sqrt(np.mean(samples.astype(float)**2))) if len(samples) else 0
  peaks=[]
  if len(samples):
   mono=samples.reshape(-1,2).mean(axis=1);fft=abs(np.fft.rfft(mono));frequencies=np.fft.rfftfreq(len(mono),1/48000)
   for hz in [619,997]:
    mask=abs(frequencies-hz)<8;peaks.append(float(fft[mask].max(initial=0)/max(1,fft.max())))
  results[name]={'rms':rms,'samples':len(samples),'tonePeaks':peaks,'sourceAlive':stage['sourceAlive'],'sourceBytes':stage['sourceBytes'],'desktopPlayer':stage['sourceState']}
 report={'apkSha256':hashlib.sha256(product_apk.read_bytes()).hexdigest(),'variant':variant,'sampler':sampler,'pausedSource':paused_source,'stages':results,'packets':len(packets),'grpcErrors':errors,'testPassed':'OK (1 test)' in (attempt/'instrumentation.log').read_text()}
 (attempt/'result.json').write_text(json.dumps(report,indent=2))
 print(json.dumps(report,indent=2),flush=True)
 assert report['testPassed'],'Android functional test failed'
 assert not errors,'Emulator playout capture failed'
 if platform_video:
  expected=['platform-before','platform-quality-1','platform-quality-2','platform-quality-3','platform-compatibility','platform-reopened','platform-closed']
  assert list(results)==expected,'Incomplete platform/video stages'
  for name in expected[:-1]:assert results[name]['rms']>100 and min(results[name]['tonePeaks'])>.15,(name,'platform output missing')
  assert results['platform-closed']['rms']<10,'Closed platform output leaked'
 elif paused_source:
  expected=['paused-connected','paused-muted','paused-enabled','paused-suspended','paused-reconnected','paused-closed']
  assert list(results)==expected,'Incomplete paused desktop lifecycle stages'
  assert all(results[name]['rms']<10 for name in expected),'Paused source unexpectedly became audible'
 else:
  required=['playing','quiet','resumed','foreground']
  if os.environ.get('TARS_TEST_AUDIO_REPEATED_MEDIA')=='true' and os.environ.get('TARS_TEST_AUDIO_RAPID_MEDIA')!='true':required+=['before-recreation','quality-1','quality-2','quality-3','reopened']
  for name in required:
   assert results[name]['rms']>100 and min(results[name]['tonePeaks'])>.15,(name,'missing actual tone')
  for name in ['muted','suspended','closed']:
   assert results[name]['rms']<10,(name,'audio leaked')
  if os.environ.get('TARS_TEST_AUDIO_REPEATED_MEDIA')=='true' and os.environ.get('TARS_TEST_AUDIO_RAPID_MEDIA')!='true':assert results['compatibility']['rms']<10,'Compatibility mode leaked audio'
  ratio=results['quiet']['rms']/results['playing']['rms'];assert .12<ratio<.28,('volume ratio',ratio)
 if video_source:
  end=json.loads((state/'desktop-player.json').read_text())
  assert not any(e['type'] in ['play','pause','ended','error','emptied','volumechange','ratechange'] and e['time']>=baseline['time'] for e in end['events']), 'Desktop video received playback interruption or control change'
  for stage in stages.values():
   source=stage['sourceState']
   assert all(source[key]==baseline[key] for key in ['volume','muted','playbackRate']), 'Phone operation changed desktop player controls'
 assert all(s['sourceAlive'] for s in results.values()),'Desktop playback stopped'
 ordered=list(results.values())
 if paused_source:
  assert all(s['sourceBytes']==baseline['frames'] and s['desktopPlayer']['currentTime']==baseline['currentTime'] for s in ordered),'Phone operation resumed paused desktop playback'
 else:assert all(b['sourceBytes']>a['sourceBytes'] for a,b in zip(ordered,ordered[1:])),'Desktop playback stalled'
 print('PASS: real Android media output, gain, mute, lifetime and uninterrupted source playback',flush=True)
finally:
 if test.poll() is None:test.terminate();test.wait(timeout=5)
 if call is not None:call.cancel()
 if channel is not None:channel.close()
 if recorder is not None:recorder.terminate();recorder.wait(timeout=5)
 thread.join(timeout=5);stop.set();player.terminate() if player.poll() is None else None;player.wait(timeout=5)
 if feeder.ident is not None:feeder.join(timeout=3)
 if not log.closed:log.close()
 (state/'credentials-private.json').unlink(missing_ok=True)
 subprocess.run([adb,'-s','emulator-5556','shell','rm','-f','/sdcard/Android/data/com.tars.agentremote/files/product-media-credentials.json'],stdout=subprocess.DEVNULL)
