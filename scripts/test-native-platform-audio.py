"""Sixty-second independent Android AudioTrack control on owned private output."""
from pathlib import Path
import os, subprocess, json, time, threading, uuid, hashlib
import numpy as np
if os.environ.get('TARS_TEST_ISOLATED_DESKTOP') != 'true':
    raise RuntimeError('Explicit owned emulator required')
root = Path.cwd(); state = root / '.state/audio-1.2'
owned = json.loads((state / 'fixture-owned.json').read_text())
assert Path(owned['socket']).resolve() == state / 'pulse/pulse.sock'
emulator = Path('/proc') / str(owned['emulator'])
assert emulator.joinpath('cwd').resolve() == root
environment = emulator.joinpath('environ').read_bytes().split(b'\0')
assert b'PULSE_SINK=phone_output' in environment
assert ('PULSE_SERVER=unix:' + owned['socket']).encode() in environment
directory = state / ('platform-continuous-' + uuid.uuid4().hex)
directory.mkdir(mode=0o700); print('Platform audio evidence:', directory, flush=True)
adb = '/home/tars/Android/Sdk/platform-tools/adb'
for package, artifact in [('com.tars.agentremote', 'benchmark/client-benchmark.apk'),
                         ('com.tars.agentremote.test', 'androidTest/benchmark/client-benchmark-androidTest.apk')]:
    location = subprocess.check_output([adb, '-s', 'emulator-5556', 'shell', 'pm', 'path', package], text=True).strip()
    assert location.startswith('package:/data/app/') and '\n' not in location
    digest = subprocess.check_output([adb, '-s', 'emulator-5556', 'shell', 'sha256sum', location[8:]], text=True).split()[0]
    assert digest == hashlib.sha256((root / 'android/client/build/outputs/apk' / artifact).read_bytes()).hexdigest()
recorder = subprocess.Popen(['pacat', '--record', '--raw', '--rate=48000', '--channels=2',
    '--format=s16le', '--device=phone_output.monitor'], env={**os.environ, 'PULSE_SERVER':'unix:' + owned['socket']},
    stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
rows = []
def capture():
    while True:
        pcm = recorder.stdout.read(19200)
        if not pcm: return
        data = np.frombuffer(pcm, dtype='<i2').astype(float)
        rows.append({'time':time.monotonic(), 'rms':float(np.sqrt(np.mean(data * data)))})
thread = threading.Thread(target=capture, daemon=True); thread.start()
stage_file = '/sdcard/Android/data/com.tars.agentremote/files/audio-stage.json'
task = None; started = ended = None
try:
    subprocess.run([adb, '-s', 'emulator-5556', 'shell', 'rm', '-f', stage_file], check=True)
    with (directory / 'instrumentation.log').open('wb') as log:
        task = subprocess.Popen([adb, '-s', 'emulator-5556', 'shell', 'am', 'instrument', '-w', '-r',
            '-e', 'ownedAudioFixture', 'private-pulse', '-e', 'ownedContinuousAudio', 'true',
            '-e', 'class', 'com.tars.agent.mobile.NativeAudioTest#ownedPlatformOutputReopensWithoutWebRtc',
            'com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner'], stdout=log, stderr=log)
        deadline = time.monotonic() + 100
        while task.poll() is None and time.monotonic() < deadline:
            receipt = subprocess.run([adb, '-s', 'emulator-5556', 'shell', 'cat', stage_file], capture_output=True, timeout=10)
            try: stage = json.loads(receipt.stdout)['stage']
            except (ValueError, KeyError, UnicodeError): stage = None
            if stage == 'platform-0' and started is None: started = time.monotonic()
            if stage == 'platform-silent-0' and ended is None: ended = time.monotonic()
            time.sleep(.2)
    assert task.poll() is not None, 'Platform audio deadline'
    selected = [x for x in rows if started is not None and ended is not None and started + 2 < x['time'] < ended - 1]
    report = {'seconds':None if ended is None or started is None else ended-started,
        'windows':len(selected), 'audibleWindows':sum(x['rms'] > 100 for x in selected),
        'minimumRms':min((x['rms'] for x in selected), default=0),
        'instrumentationPassed':'OK (1 test)' in (directory / 'instrumentation.log').read_text()}
    (directory / 'result.json').write_text(json.dumps(report, indent=2))
    (directory / 'output.jsonl').write_text(''.join(json.dumps(row)+'\n' for row in rows))
    print(json.dumps(report), flush=True)
    assert report['instrumentationPassed'] and len(selected) > 500
    assert report['audibleWindows'] / len(selected) > .99, 'Sustained platform output missing'
finally:
    if task is not None and task.poll() is None: task.terminate(); task.wait(timeout=5)
    recorder.terminate(); recorder.wait(timeout=5); thread.join(timeout=5)
