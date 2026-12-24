import asyncio
import unittest
from frame_source import LatestFrameSource


class FrameSourceTest(unittest.IsolatedAsyncioTestCase):
    async def test_slow_consumer_receives_latest_not_a_backlog(self):
        incoming = asyncio.Queue()
        async def capture(width, height):
            return await incoming.get()
        source = LatestFrameSource(capture, lambda: (100, 100, 10000))
        try:
            await incoming.put(1)
            self.assertEqual((await source.get())[0], 1)
            for number in [2, 3, 4]:
                await incoming.put(number)
            for _ in range(100):
                if source.captured == 4:
                    break
                await asyncio.sleep(.001)
            self.assertEqual(source.captured, 4)
            self.assertEqual(source.replaced, 2)
            self.assertEqual((await source.get())[0], 4)
            self.assertIsNone(source.latest)
        finally:
            source.close()
            await asyncio.gather(source.task, return_exceptions=True)

    async def test_stop_releases_waiter_and_cannot_deliver_a_late_frame(self):
        blocked = asyncio.Event()
        async def capture(width, height):
            await blocked.wait()
            return 'late'
        source = LatestFrameSource(capture, lambda: (100, 100, 30))
        waiting = asyncio.create_task(source.get())
        await asyncio.sleep(0)
        source.close()
        blocked.set()
        with self.assertRaisesRegex(RuntimeError, 'stopped'):
            await asyncio.wait_for(waiting, 1)
        await asyncio.gather(source.task, return_exceptions=True)
        self.assertIsNone(source.latest)

    async def test_capture_failure_reaches_consumer_without_hanging(self):
        async def capture(width, height):
            raise OSError('Owned capture permission denied')
        source = LatestFrameSource(capture, lambda: (100, 100, 30))
        try:
            with self.assertRaisesRegex(OSError, 'permission denied'):
                await asyncio.wait_for(source.get(), 1)
        finally:
            source.close()
            await asyncio.gather(source.task, return_exceptions=True)

if __name__ == '__main__':
    unittest.main()
