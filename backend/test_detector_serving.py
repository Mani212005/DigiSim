"""
Module: test_detector_serving.py
Purpose: Verify circuit detector readiness, checkpoint metadata and unavailable responses.
"""

import sys
from hashlib import sha256
from pathlib import Path
from pickle import UnpicklingError
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

import app as backend


def test_detector_readiness_after_install(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """
    Keep the API live before installation, load lazily on first detection and then report the checkpoint.

    Args:
        tmp_path: Temporary directory for the checkpoint file.
        monkeypatch: Replaces worker state and the heavyweight YOLO loader.
    """
    checkpoint = tmp_path / "best.pt"
    load_model = Mock(return_value=SimpleNamespace(names={1: "AND", 0: "NMOS"}))
    monkeypatch.setattr(backend, "_WEIGHTS_PATH", checkpoint)
    monkeypatch.setattr(backend, "_detector", None)
    monkeypatch.setattr(backend, "_failed_checkpoint", None)
    monkeypatch.setitem(sys.modules, "ultralytics", SimpleNamespace(YOLO=load_model))
    client = backend.app.test_client()

    response = client.get("/health")
    assert response.status_code == 200
    assert response.json == {
        "status": "ok",
        "model": {"name": "digisim-circuit", "ready": False, "version": None, "classes": []},
    }
    assert client.post("/auth/guest").status_code == 200
    for route in ("/detect_circuit", "/api/detect-circuit"):
        response = client.post(route)
        assert response.status_code == 503
        assert response.json["status"] == "pipeline_not_ready"
        assert "MODEL_WEIGHTS_PATH" in response.json["message"]
    load_model.assert_not_called()

    checkpoint.write_bytes(b"digi-test-checkpoint")
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json["model"]["ready"] is False
    load_model.assert_not_called()

    assert client.post("/detect_circuit").status_code == 400
    load_model.assert_called_once_with(str(checkpoint))
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json["model"] == {
        "name": "digisim-circuit",
        "ready": True,
        "version": f"sha256:{sha256(checkpoint.read_bytes()).hexdigest()}",
        "classes": ["NMOS", "AND"],
    }
    load_model.assert_called_once_with(str(checkpoint))


def test_corrupt_checkpoint_preserves_liveness(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """
    Return a friendly unavailable response when the checkpoint loader rejects the file.

    Args:
        tmp_path: Temporary directory for the corrupt checkpoint.
        monkeypatch: Replaces worker state and injects a checkpoint read error.
    """
    checkpoint = tmp_path / "best.pt"
    checkpoint.touch()
    monkeypatch.setattr(backend, "_WEIGHTS_PATH", checkpoint)
    monkeypatch.setattr(backend, "_detector", None)
    monkeypatch.setattr(backend, "_failed_checkpoint", None)
    load_model = Mock(side_effect=UnpicklingError("Invalid checkpoint"))
    monkeypatch.setitem(sys.modules, "ultralytics", SimpleNamespace(YOLO=load_model))
    client = backend.app.test_client()

    health = client.get("/health")
    assert health.status_code == 200
    assert health.json["model"]["ready"] is False
    load_model.assert_not_called()
    assert client.post("/auth/guest").status_code == 200
    assert client.post("/detect_circuit").status_code == 503
    assert client.post("/detect_circuit").status_code == 503
    assert client.get("/health").status_code == 200
    load_model.assert_called_once()

    checkpoint.write_bytes(b"replacement-checkpoint")
    assert client.post("/detect_circuit").status_code == 503
    assert load_model.call_count == 2
