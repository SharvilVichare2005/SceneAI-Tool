"""Bound outstanding detection requests before decoding their images."""
import asyncio
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from threading import BoundedSemaphore
from time import monotonic

from fastapi import HTTPException


class DetectionQueue:
    def __init__(self, capacity=6, timeout=90):
        self.pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="detect")
        self.slots = BoundedSemaphore(capacity)
        self.timeout = timeout
        self.cache = OrderedDict()

    async def execute(self, owner, req, predict):
        # No cross-session reuse in standalone mode without a verified identity.
        key = None
        if owner and req.model:
            key = (owner, sha256(req.image_url.encode()).digest(), req.model,
                   req.object, req.conf, req.mode_tier)
            hit = self.cache.pop(key, None)
            if hit and hit[0] > monotonic():
                self.cache[key] = hit
                return hit[1]
        if not self.slots.acquire(blocking=False):
            raise HTTPException(429, "Detection queue full. Retry shortly.")
        try:
            job = self.pool.submit(predict, req)
        except Exception:
            self.slots.release()
            raise
        # A timed-out native call still consumes memory until it actually exits.
        job.add_done_callback(lambda _: self.slots.release())
        try:
            result = await asyncio.wait_for(asyncio.wrap_future(job), self.timeout)
        except asyncio.TimeoutError as exc:
            raise HTTPException(504, "Detection timed out. Try a smaller image.") from exc
        if (key and len(result["objects"]) <= 250 and len(req.object) <= 120
                and not any("polygon" in box for box in result["objects"])):
            self.cache[key] = (monotonic() + 120, result)
            while len(self.cache) > 32:
                self.cache.popitem(last=False)
        return result
