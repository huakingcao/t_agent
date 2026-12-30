"""Independent speaker sampling during exact signed-client UI acceptance.

Prepare the owned API30 release emulator, trusted isolated HTTPS pairing and
generated desktop audio first. Never reads user audio or accepts decoded packets
as evidence of speaker output.
"""
from pathlib import Path
import json, os, subprocess, time, threading, uuid
import numpy as np

root = Path.cwd()
state = root / '.state/audio-1.2'
assert os.environ.get('TARS_TEST_ISOLATED_DESKTOP') == 'true'
assert os.environ.get('TARS_TEST_FRESH_NATIVE_EMULATOR') == 'emulator-5558'
owned = json.loads((state / 'fixture-owned.json').read_text())
assert owned['avd'] == 'HkAagentSignedAudioApi30' and owned['port'] == '5558'
assert Path(owned['socket']).resolve() == state / 'pulse/pulse.sock'
process = Path('/proc') / str(owned['emulator'])
assert process.joinpath('cwd').resolve() == root
environment = process.joinpath('environ').read_bytes().split(b'\0')
assert b'PULSE_SINK=phone_output' in environment
assert ('PULSE_SERVER=unix:' + owned['socket']).encode() in environment
directory = state / ('signed-audio-' + uuid.uuid4().hex)
directory.mkdir(mode=0o700)
print('Exact signed speaker evidence:', directory, flush=True)
env = {**os.environ, 'PULSE_SERVER': 'unix:' + owned['socket'],
       'TARS_TEST_SIGNED_AUDIO_FIXTURE': 'private-pulse',
       'TARS_TEST_SIGNED_AUDIO_STAGE': str(directory / 'stage.json')}
recorder = subprocess.Popen(['pacat', '--record', '--raw', '--rate=48000',
    '--channels=2', '--format=s16le', '--device=phone_output.monitor'], env=env,
    stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL)
packets = []
def capture():
    while True:
        pcm = recorder.stdout.read(19200)
        if not pcm: return
        packets.append((time.time(), pcm))
thread = threading.Thread(target=capture, daemon=True)
thread.start()
task = None
stages = {}
source_file = state / 'desktop-player.json'
baseline = json.loads(source_file.read_text())
paused_source = os.environ.get('TARS_TEST_SIGNED_PAUSED_SOURCE') == 'true'
assert baseline['paused'] == paused_source and not baseline['ended'] and time.time() - source_file.stat().st_mtime < 2
source_stages = {}
try:
    with (directory / 'ui.log').open('wb') as log:
        task = subprocess.Popen(['node', 'scripts/test-native-release-desktop.mjs'],
                                env=env, stdout=log, stderr=log)
        deadline = time.monotonic() + 400
        while task.poll() is None and time.monotonic() < deadline:
            try:
                stage = json.loads((directory / 'stage.json').read_text())
                stages.setdefault(stage['stage'], stage['time'] / 1000)
                if stage['stage'] not in source_stages:
                    source_stages[stage['stage']] = json.loads(source_file.read_text())
                    assert time.time() - source_file.stat().st_mtime < 2, 'Generated desktop source stopped reporting'
            except (FileNotFoundError, ValueError): pass
            time.sleep(.2)
        if task.poll() is None: raise RuntimeError('Signed UI acceptance deadline')
    results = {}
    for name, started in stages.items():
        if name == 'complete': continue
        pcm = b''.join(data for stamp, data in packets if started + 1.5 < stamp < started + 4.5)
        data = np.frombuffer(pcm, dtype='<i2').astype(float)
        results[name] = {'samples': len(data), 'rms': float(np.sqrt(np.mean(data * data))) if len(data) else 0}
    report = {'uiExitCode': task.returncode, 'sampler': 'private-pulse', 'stages': results, 'desktopPlayer': source_stages}
    (directory / 'result.json').write_text(json.dumps(report, indent=2))
    print(json.dumps({'uiExitCode': task.returncode, 'pausedSource': paused_source, 'stages': results}), flush=True)
    assert task.returncode == 0, 'Exact signed UI gate failed'
    assert list(results) == ['signed-playing', 'signed-muted', 'signed-resumed',
                             'signed-background', 'signed-foreground', 'signed-closed']
    for source in source_stages.values():
        assert source['paused'] == paused_source and not source['ended'], 'Phone operation changed desktop playback'
        if paused_source:
            assert source['frames'] == baseline['frames'], 'Phone operation advanced paused desktop video'
            assert source['currentTime'] == baseline['currentTime'], 'Phone operation changed paused desktop time'
        else:
            assert source['frames'] > baseline['frames'], 'Desktop video frames stopped advancing'
        assert all(source[key] == baseline[key] for key in ['volume', 'muted', 'playbackRate']), 'Phone operation changed desktop audio settings'
        assert not any(event['type'] in ['play', 'pause', 'ended', 'error', 'emptied', 'volumechange', 'ratechange'] for event in source['events'][len(baseline['events']):]), 'Phone lifecycle changed the desktop player'
    for name, value in results.items():
        assert value['samples'] > 96000, 'Incomplete independent speaker sample'
        if not paused_source and name in ('signed-playing', 'signed-resumed', 'signed-foreground'):
            assert value['rms'] > 100, (name, 'Actual signed speaker output absent')
        else: assert value['rms'] < 10, (name, 'Closed or muted speaker output leaked')
finally:
    if task is not None and task.poll() is None: task.terminate(); task.wait(timeout=10)
    recorder.terminate(); recorder.wait(timeout=5); thread.join(timeout=5)
