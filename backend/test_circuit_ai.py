"""
Module: test_circuit_ai.py
Purpose: Verify that photo-to-part answers with a real result or a clear failure, never an invented part.
"""

import base64
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

import app as backend
from services import ai_circuit_service

ROUTE = "/api/circuit/photo-to-subcircuit"
IMAGE = "data:image/png;base64," + base64.b64encode(b"picture").decode()


def _post(image: str = IMAGE) -> tuple[int, dict]:
    """Send a photo to the route and return its status and body."""
    response = backend.app.test_client().post(ROUTE, json={"image": image})
    return response.status_code, response.json


def _use_model(monkeypatch: pytest.MonkeyPatch, generate: Mock) -> None:
    """Replace the Gemini client."""
    monkeypatch.setenv("GEMINI_API_KEY", "test")
    monkeypatch.setattr(ai_circuit_service.genai, "configure", Mock())
    monkeypatch.setattr(ai_circuit_service.genai, "GenerativeModel", Mock(return_value=SimpleNamespace(generate_content=generate)))


def test_without_a_key(monkeypatch: pytest.MonkeyPatch) -> None:
    """Say that the service is not set up."""
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    status, body = _post()
    assert status == 503
    assert "GEMINI_API_KEY" in body["error"]
    assert set(body) == {"error"}


@pytest.mark.parametrize("generate", [Mock(side_effect=RuntimeError("quota")), Mock(return_value=SimpleNamespace(text="Sorry, I cannot help.")), Mock(return_value=SimpleNamespace(text="[]"))])
def test_failed_or_unusable_answer(monkeypatch: pytest.MonkeyPatch, generate: Mock) -> None:
    """Report a failed call and an unreadable answer as failures."""
    _use_model(monkeypatch, generate)
    status, body = _post()
    assert status == 502
    assert set(body) == {"error"}


def test_broken_image(monkeypatch: pytest.MonkeyPatch) -> None:
    """Reject data that is not base64 before calling the model."""
    generate = Mock()
    _use_model(monkeypatch, generate)
    assert _post("data:image/png;base64,***")[0] == 400
    generate.assert_not_called()


def test_real_answer(monkeypatch: pytest.MonkeyPatch) -> None:
    """Return the model's own answer unchanged."""
    answer = '{"componentName": "NE555", "confidence": 0.4, "pins": [], "subcircuit": {"nodes": [], "edges": []}}'
    _use_model(monkeypatch, Mock(return_value=SimpleNamespace(text=f"```json\n{answer}\n```")))
    status, body = _post()
    assert status == 200
    assert body["componentName"] == "NE555"
