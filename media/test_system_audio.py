"""Real output loopback in a private, hardware-free PulseAudio server.

Only generated two-channel test tones are played. Never touches session audio.
"""
import asyncio
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

import numpy as np
from aiortc.mediastreams import MediaStreamError
from system_audio import DesktopAudio, RATE, ensure_linux_output


@unittest.skipUnless(shutil.which('pulseaudio') and shutil.which('pacat'), 'Private Pulse fixture required')
class OutputLoopbackTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.directory = tempfile.TemporaryDirectory(prefix='hkaagent-audio-')
        self.socket = str(pathlib.Path(self.directory.name) / 'pulse.sock')
        self.environment = patch.dict(os.environ, {'PULSE_SERVER': 'unix:' + self.socket})
        self.environment.start()
        self.log = open(pathlib.Path(self.directory.name) / 'pulse.log', 'wb')
        self.daemon = subprocess.Popen(['pulseaudio', '-n', '--daemonize=no',
            '--use-pid-file=no', '--exit-idle-time=-1', '--disable-shm=yes',
            '--load=module-native-protocol-unix socket=' + self.socket + ' auth-anonymous=1'],
            stdout=self.log, stderr=self.log)
        for _ in range(100):
            if pathlib.Path(self.socket).exists():
                break
            await asyncio.sleep(.05)
        else:
            self.fail('Private audio daemon did not start')
        from pulsectl import Pulse
        self.pulse = Pulse('HkAagent-test')
        self.assertEqual(self.pulse.sink_list(), [])
        self.tracks, self.players = [], []

    async def asyncTearDown(self):
        for track in self.tracks:
            await track.aclose()
        for player in self.players:
            if player.returncode is None:
                player.kill()
            await player.wait()
        self.pulse.close()
        self.daemon.terminate()
        await asyncio.to_thread(self.daemon.wait, 5)
        self.log.close()
        self.environment.stop()
        self.directory.cleanup()

    def track(self):
        track = DesktopAudio(time.monotonic())
        self.tracks.append(track)
        return track

    def output_state(self):
        """User-owned routing and gain must survive remote capture changes."""
        return {
            'default': self.pulse.server_info().default_sink_name,
            'sinks': sorted((sink.name, sink.mute, tuple(sink.volume.values))
                            for sink in self.pulse.sink_list()),
        }

    async def tone(self, sink='hkaagent_output', seconds=8):
        player = await asyncio.create_subprocess_exec('pacat', '--playback', '--raw',
            '--rate=48000', '--channels=2', '--format=s16le', '--device=' + sink,
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL)
        self.players.append(player)
        t = np.arange(RATE * seconds) / RATE
        pcm = (np.column_stack([np.sin(2*np.pi*619*t), np.sin(2*np.pi*997*t)]) * 10000).astype('<i2').tobytes()
        asyncio.create_task(self.feed(player, pcm))
        return player

    async def feed(self, player, pcm):
        try:
            player.stdin.write(pcm)
            await player.stdin.drain()
            player.stdin.close()
        except (BrokenPipeError, ConnectionResetError):
            pass

    async def audible(self, track, timeout=10):
        async def collect():
            frames = []
            while len(frames) < 12:
                frame = await track.recv()
                data = frame.to_ndarray().reshape(-1, 2)
                if np.sqrt(np.mean(data.astype(float)**2)) > 500:
                    frames.append(data)
            return np.concatenate(frames)
        data = await asyncio.wait_for(collect(), timeout)
        for channel, hz in enumerate([619, 997]):
            spectrum = abs(np.fft.rfft(data[:, channel].astype(float)))
            frequency = np.fft.rfftfreq(len(data), 1/RATE)[np.argmax(spectrum)]
            self.assertLess(abs(frequency-hz), 8)
        return data

    async def test_no_hardware_creates_output_and_captures_stereo_not_microphone(self):
        # Provisioning belongs to workstation startup, never phone capture.
        ensure_linux_output()
        track = self.track()
        await track.recv()
        for _ in range(100):
            if self.pulse.sink_list():
                break
            await asyncio.sleep(.05)
        self.assertEqual([s.name for s in self.pulse.sink_list()], ['hkaagent_output'])
        self.assertTrue(all(s.name.endswith('.monitor') for s in self.pulse.source_list()))
        await self.tone()
        await self.audible(track)
        self.assertEqual(track.status, 'streaming')
        self.assertLessEqual(track.queue.qsize(), 2)
        process = track.process
        await track.aclose()
        self.assertIsNotNone(process.returncode)
        # Remote disconnect owns capture only, not the desktop player or sink.
        self.assertIsNone(self.players[0].returncode)
        self.assertEqual([s.name for s in self.pulse.sink_list()], ['hkaagent_output'])
        replacement = self.track()
        await self.audible(replacement)
        self.assertIsNone(self.players[0].returncode)
        with self.assertRaises(MediaStreamError):
            await track.recv()

    async def test_remote_capture_never_provisions_or_removes_output(self):
        track = self.track()
        for _ in range(60):
            await track.recv()
        self.assertEqual(self.pulse.sink_list(), [])
        self.assertEqual(track.status, 'output-unavailable')
        keeper = await asyncio.create_subprocess_exec(sys.executable,
            str(pathlib.Path(__file__).with_name('system_audio.py')), '--prepare-output',
            stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL)
        self.players.append(keeper)
        for _ in range(100):
            if self.pulse.sink_list():
                break
            await asyncio.sleep(.05)
        self.assertEqual([s.name for s in self.pulse.sink_list()], ['hkaagent_output'])
        await self.tone()
        await self.audible(track)
        await track.aclose()
        keeper.terminate()
        await keeper.wait()
        self.assertEqual([s.name for s in self.pulse.sink_list()], ['hkaagent_output'])
        self.assertIsNone(self.players[-1].returncode)

    async def test_workstation_output_recovers_after_audio_server_restart(self):
        keeper = await asyncio.create_subprocess_exec(sys.executable,
            str(pathlib.Path(__file__).with_name('system_audio.py')), '--prepare-output',
            stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL)
        self.players.append(keeper)
        for _ in range(100):
            if self.pulse.sink_list():
                break
            await asyncio.sleep(.05)
        self.assertEqual([s.name for s in self.pulse.sink_list()], ['hkaagent_output'])
        self.pulse.close()
        self.daemon.terminate()
        await asyncio.to_thread(self.daemon.wait, 5)
        self.daemon = subprocess.Popen(['pulseaudio', '-n', '--daemonize=no',
            '--use-pid-file=no', '--exit-idle-time=-1', '--disable-shm=yes',
            '--load=module-native-protocol-unix socket=' + self.socket + ' auth-anonymous=1'],
            stdout=self.log, stderr=self.log)
        for _ in range(100):
            if pathlib.Path(self.socket).exists():
                break
            await asyncio.sleep(.05)
        from pulsectl import Pulse
        self.pulse = Pulse('HkAagent-recovery-test')
        for _ in range(140):
            if self.pulse.sink_list():
                break
            await asyncio.sleep(.05)
        self.assertEqual([s.name for s in self.pulse.sink_list()], ['hkaagent_output'])
        self.assertIsNone(keeper.returncode)
        await self.tone()
        await self.audible(self.track())

    async def test_existing_output_unchanged_switch_and_capture_crash_recover(self):
        self.pulse.module_load('module-null-sink', 'sink_name=existing rate=48000 channels=2')
        ensure_linux_output()
        self.assertEqual([s.name for s in self.pulse.sink_list()], ['existing'])
        track = self.track()
        await self.tone('existing', 15)
        await self.audible(track)
        pid = track.process.pid
        track.process.kill()
        await self.audible(track)
        # Wait beyond any old queued samples: a new capture process must exist.
        for _ in range(200):
            await track.recv()
            if track.process and track.process.pid != pid and track.status == 'streaming':
                break
        self.assertNotEqual(track.process.pid, pid)
        self.pulse.module_load('module-null-sink', 'sink_name=changed rate=48000 channels=2')
        self.pulse.default_set(self.pulse.get_sink_by_name('changed'))
        await self.tone('changed', 15)
        pid = track.process.pid
        for _ in range(250):
            await track.recv()
            if track.process and track.process.pid != pid and track.status == 'streaming':
                break
        self.assertNotEqual(track.process.pid, pid)
        await self.audible(track)
        self.assertGreaterEqual(track.restarts, 2)

    async def test_absent_audio_server_is_silence_and_cancellable(self):
        with patch.dict(os.environ, {'PULSE_SERVER': 'unix:/nonexistent/hkaagent.sock'}):
            track = self.track()
            for _ in range(15):
                frame = await track.recv()
                self.assertEqual(np.count_nonzero(frame.to_ndarray()), 0)
            await track.aclose()
            self.assertTrue(track.task.done())
            self.assertIsNone(track.process)

    async def test_capture_toggle_is_independent_and_reordered_controls_are_ignored(self):
        ensure_linux_output()
        output = self.pulse.get_sink_by_name('hkaagent_output')
        self.pulse.volume_set_all_chans(output, .63)
        baseline = self.output_state()
        track = self.track()
        await self.tone(seconds=20)
        await self.audible(track)
        self.assertEqual(self.output_state(), baseline)
        process = track.process
        await track.set_enabled(False, 2)
        self.assertIsNotNone(process.returncode)
        self.assertEqual(track.status, 'disabled')
        self.assertIsNone(self.players[0].returncode)
        self.assertEqual(self.output_state(), baseline)
        await track.set_enabled(True, 1)
        self.assertFalse(track.enabled)
        for _ in range(10):
            self.assertEqual(np.count_nonzero((await track.recv()).to_ndarray()), 0)
        self.assertIsNone(track.process)
        await track.set_enabled(True, 3)
        await self.audible(track)
        self.assertIsNone(self.players[0].returncode)
        self.assertEqual(self.output_state(), baseline)
        await track.aclose()
        self.assertEqual(self.output_state(), baseline)
        self.assertIsNone(self.players[0].returncode)
        # A new phone connection captures the existing stream without moving,
        # corking or changing the source application's output.
        replacement = self.track()
        await self.audible(replacement)
        self.assertEqual(self.output_state(), baseline)
        inputs = self.pulse.sink_input_list()
        self.assertEqual(len(inputs), 1)
        self.assertFalse(inputs[0].corked)


if __name__ == '__main__':
    unittest.main()
