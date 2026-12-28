import asyncio
from threading import Event
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from detection_queue import DetectionQueue


def request():
    return SimpleNamespace(image_url="sample", model="auto", object="", conf=.2, mode_tier="fast")


def test_cache_requires_owner_and_matching_settings():
    queue = DetectionQueue()
    calls = []
    def predict(req):
        calls.append(req.conf)
        return {"objects": []}

    async def check():
        req = request()
        for owner in ["a", "a", "b", None, None]:
            await queue.execute(owner, req, predict)
        req.conf = .4
        await queue.execute("a", req, predict)
        assert calls == [.2, .2, .2, .2, .4]
    with queue.pool:
        asyncio.run(check())


def test_timeout_keeps_slot_until_worker_finishes():
    queue = DetectionQueue(capacity=1, timeout=.05)
    gate = Event()
    async def check():
        with pytest.raises(HTTPException) as timeout:
            await queue.execute(None, request(), lambda _: gate.wait(3))
        assert timeout.value.status_code == 504
        with pytest.raises(HTTPException) as busy:
            await queue.execute(None, request(), lambda _: None)
        assert busy.value.status_code == 429
    with queue.pool:
        try:
            asyncio.run(check())
        finally:
            gate.set()
