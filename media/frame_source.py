"""One-frame capture mailbox: encoding never queues old desktop frames."""
import asyncio


class LatestFrameSource:
    def __init__(self, capture, preset):
        self.capture, self.preset = capture, preset
        self.latest = None
        self.available = asyncio.Event()
        self.task = None
        self.closed = False
        self.error = None
        self.captured = self.replaced = 0

    async def produce(self):
        loop = asyncio.get_running_loop()
        try:
            while not self.closed:
                width, height, fps = self.preset()
                stamp = loop.time()
                frame = await self.capture(width, height)
                if self.closed:
                    return
                self.captured += 1
                if self.latest is not None:
                    self.replaced += 1
                self.latest = frame, stamp
                self.available.set()
                await asyncio.sleep(max(0, stamp + 1 / fps - loop.time()))
        except asyncio.CancelledError:
            raise
        except Exception as error:
            self.error = error
        finally:
            self.available.set()

    async def get(self):
        if self.closed:
            raise RuntimeError("Desktop capture stopped")
        if self.task is None:
            self.task = asyncio.create_task(self.produce())
        await self.available.wait()
        self.available.clear()
        if self.closed:
            raise RuntimeError("Desktop capture stopped")
        if self.error is not None:
            raise self.error
        result, self.latest = self.latest, None
        if result is None:
            raise RuntimeError("Desktop capture ended")
        return result

    def close(self):
        self.closed = True
        self.latest = None
        if self.task is not None:
            self.task.cancel()
        self.available.set()
