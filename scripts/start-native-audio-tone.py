"""Continuous generated stereo PCM on the owned private desktop output only."""
from pathlib import Path
import os,json,subprocess,signal,numpy as np
root=Path.cwd();state=root/'.state/audio-1.2'
if os.environ.get('TARS_TEST_ISOLATED_DESKTOP')!='true':raise RuntimeError('Explicit owned desktop required')
owned=json.loads((state/'fixture-owned.json').read_text())
assert Path(owned['socket']).resolve()==state/'pulse/pulse.sock','Private output required'
assert Path('/proc/'+str(owned['launcher'])+'/cwd').resolve()==root,'Owned fixture required'
env={**os.environ,'PULSE_SERVER':'unix:'+owned['socket']}
player=subprocess.Popen(['pacat','--playback','--raw','--rate=48000','--channels=2','--format=s16le','--device=host_output'],env=env,stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
def stop(*args):raise KeyboardInterrupt
signal.signal(signal.SIGTERM,stop);signal.signal(signal.SIGINT,stop)
offset=0
try:
 while True:
  t=(np.arange(4800)+offset)/48000
  pcm=(np.column_stack([np.sin(2*np.pi*619*t),np.sin(2*np.pi*997*t)])*10000).astype('<i2').tobytes()
  player.stdin.write(pcm);player.stdin.flush();offset+=4800
except KeyboardInterrupt:pass
finally:
 if player.poll() is None:player.terminate()
 player.wait(timeout=5)
