from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

def test_health():
    assert client.get("/health").json()["status"] == "ok"

def test_registry():
    assert "yolo26n" in client.get("/model").json()["options"]
    assert client.post("/model", json={"model":"unknown"}).status_code == 422

def test_bad_upload():
    assert client.post("/detect", json={"image_url":"bad"}).status_code == 422
    assert client.post("/mask", json={"image_url":"bad","x":2,"y":0}).status_code == 422
