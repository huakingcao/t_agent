"""Owned hardware-free audio environment. Never uses the user's desktop or audio server.
Requires PulseAudio utilities, the pinned SDK emulator and existing owned :99 GPU Xorg.
Run from repository root with the same Python used for media tests; terminate to clean up.
"""
import subprocess,os,pathlib,time,signal,json
root=pathlib.Path.cwd();state=root/'.state/audio-1.2';state.mkdir(mode=0o700,exist_ok=True)
record=state/'fixture-owned.json'
if os.environ.get('TARS_TEST_AUDIO_BACKEND') not in (None,'pa'):
 raise RuntimeError('This SDK acceptance requires the available private Pulse backend')
if record.exists():
 previous=json.loads(record.read_text())
 if pathlib.Path('/proc/'+str(previous['launcher'])).exists():raise RuntimeError('Owned audio fixture is already running')
runtime=state/'pulse';runtime.mkdir(mode=0o700,exist_ok=True)
sock=runtime/'pulse.sock';env={**os.environ,'PULSE_SERVER':'unix:'+str(sock)}
children=[];logs=[]
def start(name,args,environment=env):
 log=open(state/(name+'.log'),'wb');logs.append(log)
 process=subprocess.Popen(args,env=environment,stdout=log,stderr=log);children.append(process);return process
try:
 pulse=start('private-pulse',['pulseaudio','-n','--daemonize=no','--use-pid-file=no','--exit-idle-time=-1','--disable-shm=yes','--load=module-native-protocol-unix socket='+str(sock)+' auth-anonymous=1'])
 for _ in range(100):
  if sock.exists():break
  time.sleep(.05)
 else:raise RuntimeError('Pulse not ready')
 for sink in ['host_output','phone_output']:
  subprocess.run(['pactl','load-module','module-null-sink','sink_name='+sink,'rate=48000','channels=2'],env=env,check=True,stdout=subprocess.DEVNULL)
 subprocess.run(['pactl','set-default-sink','host_output'],env=env,check=True)
 fixture=start('isolated-desktop',['node','scripts/start-isolated-desktop.mjs'])
 emulatorenv={**env,'DISPLAY':':99','XDG_RUNTIME_DIR':'/tmp','ANDROID_HOME':'/home/tars/Android/Sdk','ANDROID_SDK_ROOT':'/home/tars/Android/Sdk','PULSE_SINK':'phone_output','LD_PRELOAD':str(root/'.state/usability-1.0/xinit.so'),'QEMU_AUDIO_DRV':'pa','SDL_AUDIODRIVER':'pulseaudio','QEMU_PA_SERVER':'unix:'+str(sock),'QEMU_PA_SINK':'phone_output','__GL_MaxFramesAllowed':'1','PATH':'/home/tars/Android/Sdk/platform-tools:'+os.environ['PATH']}
 emulatorenv.pop('LD_LIBRARY_PATH',None)
 samples=os.environ.get('TARS_TEST_AUDIO_PA_SAMPLES')
 if samples is not None:
  if samples not in ('4096','16384'):raise RuntimeError('Unknown owned Pulse buffer size')
  emulatorenv['QEMU_PA_SAMPLES']=samples
 # Do not use '-audio none' for actual output acceptance. Route the emulator
 # into a separate private sink so it cannot play through the user's speakers.
 # -no-window selects a headless binary without PulseAudio. Keep the normal
 # audio-capable binary, hiding its Qt window on the owned :99 display.
 sdk_choice=os.environ.get('TARS_TEST_AUDIO_EMULATOR','validation-sdk')
 if sdk_choice not in ('validation-sdk','installed-sdk'):raise RuntimeError('Unknown owned SDK emulator')
 emulator_binary=root/'.state/validation-sdk/emulator/emulator' if sdk_choice=='validation-sdk' else pathlib.Path('/home/tars/Android/Sdk/emulator/emulator')
 version=subprocess.check_output([str(emulator_binary),'-version'],text=True).splitlines()[0]
 (state/'emulator-version.json').write_text(json.dumps({'binary':str(emulator_binary),'version':version,'scope':'owned audio environment comparison only'}))
 avd=os.environ.get('TARS_TEST_AUDIO_AVD','Pixel_3a_API_36_extension_level_17_x86_64')
 if avd not in ('Pixel_3a_API_36_extension_level_17_x86_64','HkAagentAudioApi35','HkAagentAudioApi30','HkAagentSignedAudioApi30'):raise RuntimeError('Unknown owned audio AVD')
 port='5558' if avd=='HkAagentSignedAudioApi30' else '5556'
 legacy_sound=os.environ.get('TARS_TEST_AUDIO_LEGACY_SOUND','false')
 if legacy_sound not in ('true','false'):raise RuntimeError('Unknown owned audio hardware comparison')
 features='-Vulkan,-VirtioSndCard' if avd in ('HkAagentAudioApi30','HkAagentSignedAudioApi30') or legacy_sound=='true' else '-Vulkan'
 emulator=start('audio-emulator',[str(emulator_binary),'-avd',avd,'-port',port,'-qt-hide-window','-no-snapshot','-gpu','host','-feature',features,'-audio','pa','-grpc','8554','-grpc-use-token'],emulatorenv)
 (state/'fixture-owned.json').write_text(json.dumps({'launcher':os.getpid(),'pulse':pulse.pid,'fixture':fixture.pid,'emulator':emulator.pid,'avd':avd,'port':port,'legacySound':legacy_sound,'socket':str(sock)}))
 print('Owned private audio, isolated desktop and Android emulator started',flush=True)
 def stop(*args):raise KeyboardInterrupt
 signal.signal(signal.SIGTERM,stop)
 signal.signal(signal.SIGINT,stop)
 while all(p.poll() is None for p in children):time.sleep(1)
 raise RuntimeError('Owned child exited: '+str([(p.pid,p.poll()) for p in children]))
except KeyboardInterrupt:pass
finally:
 for p in reversed(children):
  if p.poll() is None:p.terminate()
 for p in reversed(children):
  try:p.wait(timeout=15)
  except subprocess.TimeoutExpired:p.kill();p.wait()
 for log in logs:log.close()
