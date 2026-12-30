"""Output-loopback only. No microphone, desktop mix changes or arbitrary devices."""
import asyncio
import os
import struct
import sys
import time
from fractions import Fraction

RATE, SAMPLES, CHANNELS = 48000, 960, 2
BYTES = SAMPLES * CHANNELS * 2
PACKET = BYTES + 8


def ensure_linux_output(pulse_factory=None):
    """Use the session audio server; never change an existing output selection."""
    if pulse_factory is None:
        from pulsectl import Pulse
        pulse_factory = Pulse
    with pulse_factory('HkAagent-output') as pulse:
        if not pulse.sink_list():
            pulse.module_load('module-null-sink',
                'sink_name=hkaagent_output sink_properties=device.description=HkAagent_Output rate=48000 channels=2')
        if not pulse.sink_list():
            raise RuntimeError('No system output available')


def capture_worker():
    import soundcard as sc
    import numpy as np
    speaker = sc.default_speaker()
    if speaker is None:
        raise RuntimeError('No output endpoint; virtual output required')
    monitor_id = speaker.id + ".monitor" if sys.platform.startswith("linux") else speaker.id
    monitor = sc.get_microphone(id=monitor_id, include_loopback=True)
    if not monitor.isloopback:
        raise RuntimeError('Refusing microphone capture')
    # SoundCard uses Pulse monitor on Linux and WASAPI_LOOPBACK on Windows.
    with monitor.recorder(samplerate=RATE, channels=CHANNELS, blocksize=SAMPLES) as recorder:
        checked = time.monotonic()
        while True:
            if time.monotonic()-checked >= 1:
                checked = time.monotonic()
                current = sc.default_speaker()
                if current is None or current.id != speaker.id:
                    raise RuntimeError("Default output changed; reopen loopback")
            data = recorder.record(numframes=SAMPLES)
            if data.shape != (SAMPLES, CHANNELS):
                raise RuntimeError('Invalid output loopback frame')
            pcm = (np.clip(np.nan_to_num(data), -1, 1) * 32767).astype('<i2').tobytes()
            sys.stdout.buffer.write(struct.pack('<d', time.monotonic()) + pcm)
            sys.stdout.buffer.flush()


# Optional import path keeps worker startup independent of WebRTC initialization.
if __name__ == '__main__':
    if sys.argv[1:] == ['--prepare-output']:
        # Workstation lifetime, independent of remote sessions. Retain the
        # endpoint after disconnect and recover it after the audio server restarts.
        while sys.platform.startswith('linux'):
            try:
                ensure_linux_output()
            except Exception:
                pass
            time.sleep(5)
    elif not sys.argv[1:]:
        capture_worker()
    else:
        raise SystemExit('Unknown system audio mode')
else:
    from aiortc import AudioStreamTrack
    from aiortc.mediastreams import MediaStreamError
    from av import AudioFrame

    class DesktopAudio(AudioStreamTrack):
        """Bounded latest PCM queue. Capture failures never kill desktop video."""
        def __init__(self, epoch, process_factory=asyncio.create_subprocess_exec, enabled=True):
            super().__init__()
            self.epoch, self.factory = epoch, process_factory
            self.queue = asyncio.Queue(maxsize=2)
            self.process = None
            self.task = None
            self.closed = False
            self.enabled = enabled
            self.sequence = 0
            self.control_lock = asyncio.Lock()
            self.status = 'starting' if enabled else 'disabled'
            self.frames = self.dropped = self.restarts = 0
            self.last_pts = -SAMPLES
            self.last_delivery = None

        async def pump(self):
            while not self.closed:
                try:
                    self.process = await self.factory(sys.executable, '-u', os.path.abspath(__file__),
                        stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE,
                        stderr=asyncio.subprocess.DEVNULL, limit=PACKET*3)
                    if self.closed:
                        await self.kill_capture()
                        return
                    while not self.closed:
                        packet = await asyncio.wait_for(self.process.stdout.readexactly(PACKET), 3)
                        stamp = struct.unpack('<d', packet[:8])[0]
                        now = time.monotonic()
                        if not now-2 < stamp <= now+0.1:
                            raise ValueError('Stale loopback samples')
                        if self.queue.full():
                            self.queue.get_nowait()
                            self.dropped += 1
                        self.queue.put_nowait((stamp, packet[8:]))
                        self.status = 'streaming'
                except asyncio.CancelledError:
                    raise
                except Exception:
                    self.status = 'output-unavailable'
                    while not self.queue.empty():
                        self.queue.get_nowait()
                    self.restarts += 1
                finally:
                    await self.kill_capture()
                if not self.closed:
                    await asyncio.sleep(2)

        async def kill_capture(self):
            process, self.process = self.process, None
            if process is not None:
                if process.returncode is None:
                    try:
                        process.kill()
                    except ProcessLookupError:
                        pass
                await process.wait()

        async def recv(self):
            if self.closed:
                raise MediaStreamError
            if self.enabled and (self.task is None or self.task.done()):
                self.task = asyncio.create_task(self.pump())
            # Real-time cadence also applies to silence when the output disappears.
            now = time.monotonic()
            if self.last_delivery is not None:
                await asyncio.sleep(max(0, self.last_delivery + .020 - now))
            if self.closed:
                raise MediaStreamError
            self.last_delivery = time.monotonic()
            stamp, pcm = self.last_delivery, bytes(BYTES)
            while not self.queue.empty():
                stamp, pcm = self.queue.get_nowait()
            if time.monotonic()-stamp > .15:
                stamp, pcm = time.monotonic(), bytes(BYTES)
                self.status = 'output-unavailable'
            frame = AudioFrame(format='s16', layout='stereo', samples=SAMPLES)
            frame.planes[0].update(pcm)
            frame.sample_rate = RATE
            frame.time_base = Fraction(1, RATE)
            frame.pts = max(self.last_pts+SAMPLES, int((stamp-self.epoch)*RATE))
            self.last_pts = frame.pts
            self.frames += 1
            return frame

        async def set_enabled(self, enabled, sequence):
            async with self.control_lock:
                if self.closed or sequence <= self.sequence:
                    return
                self.sequence = sequence
                self.enabled = enabled
                if not enabled:
                    if self.task:
                        self.task.cancel()
                        await asyncio.gather(self.task, return_exceptions=True)
                        self.task = None
                    await self.kill_capture()
                    while not self.queue.empty():
                        self.queue.get_nowait()
                self.status = 'starting' if enabled else 'disabled'

        async def aclose(self):
            self.stop()
            if self.task:
                await asyncio.gather(self.task, return_exceptions=True)
            await self.kill_capture()

        def stop(self):
            if self.closed:
                return
            self.closed = True
            if self.task:
                self.task.cancel()
            super().stop()
