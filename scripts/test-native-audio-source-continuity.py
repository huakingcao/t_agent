"""Generated playing/paused desktop source and independent Android audio output.
Uses only the owned :98 desktop and private Pulse fixture.
"""
from pathlib import Path
import os,subprocess,json,time,signal,uuid
if os.environ.get('TARS_TEST_ISOLATED_DESKTOP')!='true':raise RuntimeError('Explicit owned desktop required')
root=Path.cwd();state=root/'.state/audio-1.2';owned=json.loads((state/'fixture-owned.json').read_text())
assert Path(owned['socket']).resolve()==(state/'pulse/pulse.sock').resolve(),'Private audio server required'
assert Path('/proc/'+str(owned['emulator'])+'/cwd').resolve()==root,'Owned emulator required'
source_mode=os.environ.get('TARS_AUDIO_SOURCE_MODE','video')
assert source_mode in ('video','tone'),'Unknown generated source mode'
assert source_mode=='video' or os.environ.get('TARS_AUDIO_PAUSED_SOURCE')!='true','Paused test requires video'
env={**os.environ,'DISPLAY':':98','PULSE_SERVER':'unix:'+owned['socket'],'TARS_TEST_ISOLATED_DESKTOP':'true','TARS_TEST_OPTIMIZED_NATIVE':'true','TARS_AUDIO_VIDEO_SOURCE':str(source_mode=='video').lower(),'PLAYWRIGHT_BROWSERS_PATH':str(root/'.state/desktop-browser/linux-x64')}
attempt=state/('source-continuity-'+uuid.uuid4().hex);attempt.mkdir(mode=0o700);print('Source continuity evidence:',attempt,flush=True)
adb='/home/tars/Android/Sdk/platform-tools/adb';children=[];logs=[]
try:
 programs=([('source',['node','scripts/start-audio-video-fixture.mjs'])] if source_mode=='video' else [])+[('gateway',['node','scripts/start-product-media-fixture.mjs'])]
 for name,args in programs:
  log=open(attempt/(name+'.log'),'wb');logs.append(log);children.append(subprocess.Popen(args,env=env,stdout=log,stderr=log))
 deadline=time.monotonic()+30
 while time.monotonic()<deadline:
  if any(p.poll() is not None for p in children):raise RuntimeError('Owned source or gateway exited')
  if 'ready' in (attempt/'gateway.log').read_text() and (source_mode=='tone' or 'is playing' in (attempt/'source.log').read_text()):break
  time.sleep(.2)
 else:raise RuntimeError('Owned continuity environment did not become ready')
 for port in ['3106','3101']:subprocess.run([adb,'-s','emulator-5556','reverse','tcp:'+port,'tcp:'+port],check=True)
 script="import {loadConfig} from './src/config.mjs';import fs from 'node:fs/promises';const c=await loadConfig();await fs.writeFile('.state/audio-1.2/credentials-private.json',JSON.stringify({endpoint:'http://127.0.0.1:3106/',token:c.token}),{mode:0o600});"
 subprocess.run(['node','--input-type=module','-e',script],check=True)
 destination='/data/user/0/com.tars.agentremote/files/product-media-credentials.json' if owned.get('avd')=='HkAagentAudioApi30' else '/sdcard/Android/data/com.tars.agentremote/files/product-media-credentials.json'
 subprocess.run([adb,'-s','emulator-5556','shell','mkdir','-p',str(Path(destination).parent)],check=True)
 subprocess.run([adb,'-s','emulator-5556','push',str(state/'credentials-private.json'),destination],stdout=subprocess.DEVNULL,check=True)
 if owned.get('avd')=='HkAagentAudioApi30':
  # The owned API30 userdebug image restricts shell-created external files.
  # Stage test credentials privately with the target UID and SELinux label.
  uid=subprocess.check_output([adb,'-s','emulator-5556','shell','cmd','package','list','packages','-U','com.tars.agentremote'],text=True).splitlines()[0].split('uid:')[1].strip()
  assert uid.isdigit()
  for args in [['chown',uid+':'+uid,destination],['chmod','600',destination],['restorecon',destination]]:
   subprocess.run([adb,'-s','emulator-5556','shell',*args],check=True)
 with open(attempt/'test.log','wb') as log:r=subprocess.run([str(root/'.state/media-python/bin/python'),'scripts/test-native-audio.py'],env=env,stdout=log,stderr=log,timeout=190)
 print('Current source continuity actual audio exit',r.returncode,flush=True)
 if r.returncode:raise RuntimeError('Inspect this source-continuity attempt test.log; preserve failure')
finally:
 for p in reversed(children):
  if p.poll() is None:p.terminate()
 for p in reversed(children):
  try:p.wait(timeout=15)
  except subprocess.TimeoutExpired:p.kill();p.wait()
 for log in logs:log.close()
 if 'destination' in locals():subprocess.run([adb,'-s','emulator-5556','shell','rm','-f',destination],check=False,stdout=subprocess.DEVNULL)
 (state/'credentials-private.json').unlink(missing_ok=True)
