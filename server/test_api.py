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

def test_split_service_boundaries(monkeypatch):
    import main
    monkeypatch.setattr(main, "service_role", "training")
    assert client.get("/health").status_code == 200
    assert client.post("/detect", json={}).status_code == 404
    assert client.get("/api/training/runs").status_code == 200
    monkeypatch.setattr(main, "service_role", "inference")
    assert client.get("/api/training/runs").status_code == 404
    assert client.post("/checkpoint", json={}).status_code == 404
    assert client.get("/health").status_code == 200
