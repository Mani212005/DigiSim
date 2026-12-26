"""
Module: test_mcp_server.py
Purpose: Verify DigiSim's MCP tool calls and JSON-RPC responses.
"""

import base64
import io
import json
from pathlib import Path

import cv2
import numpy as np
import pytest

import mcp_server
from mcp_server import (
    digisim_create_circuit,
    digisim_detect_circuit_photo,
    digisim_export_spice,
    digisim_simulate_mna,
    handle_rpc_request,
)
from pipeline.detector import Detection


def test_digisim_create_circuit() -> None:
    """Convert a gate netlist to connected DigiSim canvas nodes."""
    netlist = {
        "circuit_name": "Test Gate Circuit",
        "components": [
            {"id": "1", "type": "SWITCH", "label": "Sw 1", "x": 50, "y": 100},
            {"id": "2", "type": "AND", "label": "AND 1", "x": 250, "y": 100},
            {"id": "3", "type": "LED", "label": "LED 1", "x": 450, "y": 100},
        ],
        "connections": [
            {"from": "1", "to": "2.a"},
            {"from": "2", "to": "3"},
        ],
    }

    res = digisim_create_circuit(netlist)
    assert res["status"] == "ok"
    assert len(res["nodes"]) == 3
    assert res["nodes"][0]["type"] == "input"
    assert res["nodes"][1]["type"] == "andGate"
    assert res["nodes"][2]["type"] == "output"
    assert len(res["edges"]) == 2


def _part(part_id: str, part_type: str, **data: object) -> dict:
    """Build one canvas node."""
    return {"id": part_id, "type": part_type, "data": {"label": part_id, **data}}


def _wire(source: str, target: str) -> dict:
    """Build one canvas wire from "part/terminal" ends; a part without a slash has a single terminal."""
    (src, _, src_pin), (dst, _, dst_pin) = source.partition("/"), target.partition("/")
    return {"id": f"{source}-{target}", "source": src, "sourceHandle": src_pin and f"s:{src_pin}" or None, "target": dst, "targetHandle": dst_pin and f"t:{dst_pin}" or None}


def test_simulation_solves_an_unequal_divider() -> None:
    """Match 9 V across 6k and 3k worked out by hand: 1 mA, with 3 V at the middle."""
    circuit = {
        "nodes": [_part("V1", "vsource", param=9), _part("R1", "resistor", param=6000), _part("R2", "resistor", param=3000), _part("G", "ground")],
        "edges": [_wire("V1/pos", "R1/a"), _wire("R1/b", "R2/a"), _wire("R2/b", "G/gnd"), _wire("V1/neg", "G/gnd")],
    }

    res = digisim_simulate_mna(circuit)
    assert res["status"] == "ok"
    assert res["terminal_voltages"]["R1"] == pytest.approx({"a": 9, "b": 3}, rel=1e-4)
    assert res["terminal_voltages"]["R2"] == pytest.approx({"a": 3, "b": 0}, rel=1e-4)
    assert res["currents"]["R1"] == pytest.approx(0.001, rel=1e-4)


@pytest.mark.parametrize(("a", "b", "expected"), [(0, 0, 1), (0, 1, 1), (1, 0, 1), (1, 1, 0)])
def test_simulation_evaluates_logic(a: int, b: int, expected: int) -> None:
    """Follow the NAND truth table on a circuit made by the server's own create tool."""
    circuit = digisim_create_circuit(
        {
            "components": [{"id": "A", "type": "INPUT", "value": a}, {"id": "B", "type": "INPUT", "value": b}, {"id": "N", "type": "NAND"}, {"id": "Y", "type": "OUTPUT"}],
            "connections": [{"from": "A", "to": "N.a"}, {"from": "B", "to": "N.b"}, {"from": "N", "to": "Y"}],
        }
    )

    res = digisim_simulate_mna(circuit)
    assert res["status"] == "ok"
    assert res["logic_values"]["Y"] == expected
    assert "terminal_voltages" not in res


@pytest.mark.parametrize(
    ("circuit", "reason"),
    [
        ({"nodes": [_part("V1", "vsource", param=5), _part("C1", "capacitor", param=10)], "edges": [_wire("V1/pos", "C1/a"), _wire("C1/b", "V1/neg")]}, "C1"),
        ({"nodes": [_part("I", "input", value=1), _part("R1", "resistor", param=100)], "edges": [_wire("I", "R1/a")]}, "logic"),
        ({"nodes": [_part("I", "input", value=1), _part("N", "andGate"), _part("Y", "output")], "edges": [_wire("I", "N/a"), _wire("N", "Y")]}, "input b"),
        ({"nodes": [_part("V1", "vsource", param=5), _part("G", "ground")], "edges": [_wire("V1/pos", "G/gnd"), _wire("V1/neg", "G/gnd")]}, "short"),
    ],
)
def test_simulation_says_what_it_cannot_solve(circuit: dict, reason: str) -> None:
    """Name the problem and return no values for a circuit the solver cannot answer."""
    res = digisim_simulate_mna(circuit)
    assert res["status"] == "not_supported"
    assert reason in res["reason"]
    assert set(res) == {"status", "reason"}


@pytest.mark.parametrize(
    "circuit",
    [
        {},
        {"nodes": [], "edges": []},
        {"nodes": [_part("R1", "resistor")], "edges": []},
        {"nodes": [_part("V1", "vsource", param=5), _part("R1", "resistor", param=100)], "edges": [{"id": "e", "source": "V1", "target": "R1"}]},
        {"nodes": [_part("R1", "resistor", param=100)], "edges": [_wire("R1/a", "missing/a")]},
    ],
)
def test_simulation_rejects_an_incomplete_circuit(circuit: dict) -> None:
    """Refuse missing values, unclear wires and unknown parts instead of assuming something."""
    res = digisim_simulate_mna(circuit)
    assert res["status"] == "error"
    assert set(res) == {"status", "error"}


def test_simulation_without_node_is_not_supported(monkeypatch: pytest.MonkeyPatch) -> None:
    """Say that the solver is unavailable when Node.js is not installed."""
    monkeypatch.setattr(mcp_server.shutil, "which", lambda _: None)
    res = digisim_simulate_mna({"nodes": [_part("R1", "resistor", param=100)], "edges": []})
    assert res["status"] == "not_supported"
    assert "Node.js" in res["reason"]


def test_create_circuit_refuses_unknown_parts() -> None:
    """Never replace an unknown part with a gate, and never wire to a part that does not exist."""
    unknown = digisim_create_circuit({"components": [{"id": "U1", "type": "FLUX_CAPACITOR"}]})
    assert unknown["status"] == "error"
    assert "FLUX_CAPACITOR" in unknown["error"]
    assert "nodes" not in unknown

    dangling = digisim_create_circuit({"components": [{"id": "1", "type": "INPUT"}], "connections": [{"from": "1", "to": "2.a"}]})
    assert dangling["status"] == "error"


def _photo() -> str:
    """Encode a small white picture."""
    ok, png = cv2.imencode(".png", np.full((64, 64, 3), 255, np.uint8))
    assert ok
    return base64.b64encode(png.tobytes()).decode()


class _Detector:
    """Stands in for the YOLO model with fixed detections or a failure."""

    def __init__(self, detections: list[Detection] | Exception) -> None:
        """Keep the answer to give."""
        self.answer = detections

    def detect(self, _: Path) -> list[Detection]:
        """Return or raise the fixed answer."""
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


def _use_detector(monkeypatch: pytest.MonkeyPatch, answer: list[Detection] | Exception) -> None:
    """Load the stand-in instead of the model."""
    monkeypatch.setattr(mcp_server, "load_detector", lambda _: _Detector(answer))


def _assert_no_parts(res: dict) -> None:
    """Check that an answer carries no parts or wires at all."""
    assert not res.get("detections")
    assert not res.get("nodes")
    assert not res.get("edges")


def test_photo_without_parts(monkeypatch: pytest.MonkeyPatch) -> None:
    """Report an empty photo as empty."""
    _use_detector(monkeypatch, [])
    res = digisim_detect_circuit_photo(_photo())
    assert res["status"] == "no_parts_found"
    _assert_no_parts(res)


@pytest.mark.parametrize("image", ["", "not base64!", base64.b64encode(b"plain text, not a picture").decode()])
def test_broken_photo(monkeypatch: pytest.MonkeyPatch, image: str) -> None:
    """Report a file that is not a picture as an error, before the model runs."""
    _use_detector(monkeypatch, AssertionError("the model must not run"))
    res = digisim_detect_circuit_photo(image)
    assert res["status"] == "error"
    assert res["error"]
    _assert_no_parts(res)


def test_photo_detection_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    """Pass a model failure on as an error."""
    _use_detector(monkeypatch, RuntimeError("out of memory"))
    res = digisim_detect_circuit_photo(_photo())
    assert res["status"] == "error"
    assert "out of memory" in res["error"]
    _assert_no_parts(res)


def test_library_output_stays_out_of_the_protocol(monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    """Write only JSON-RPC to standard output, whatever a vision library prints while it works."""

    def chatty(_: float) -> _Detector:
        print("Loading model...")
        return _Detector([])

    monkeypatch.setattr(mcp_server, "load_detector", chatty)
    request = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "digisim_detect_circuit_photo", "arguments": {"image_b64": _photo()}}}
    monkeypatch.setattr("sys.stdin", io.StringIO(json.dumps(request) + "\n"))
    mcp_server.main()
    out, err = capsys.readouterr()
    assert [json.loads(line)["id"] for line in out.splitlines()] == [1]
    assert "Loading model" in err


def test_photo_without_a_model(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """Say that no model is installed instead of returning sample parts."""
    monkeypatch.setenv("MODEL_WEIGHTS_PATH", str(tmp_path / "missing.pt"))
    res = digisim_detect_circuit_photo(_photo())
    assert res["status"] == "not_available"
    assert "MODEL_WEIGHTS_PATH" in res["error"]
    _assert_no_parts(res)


def test_photo_returns_the_wires_it_traced(monkeypatch: pytest.MonkeyPatch) -> None:
    """Return detected parts, and only wires that are drawn in the picture."""
    image = np.full((200, 400, 3), 255, np.uint8)
    cv2.line(image, (120, 100), (280, 100), (0, 0, 0), 3)
    ok, png = cv2.imencode(".png", image)
    assert ok
    parts = [Detection("INPUT_PORT", 0.9, 100, 100, 40, 40), Detection("OUTPUT_PORT", 0.8, 300, 100, 40, 40), Detection("OUTPUT_PORT", 0.7, 300, 30, 40, 40)]
    _use_detector(monkeypatch, parts)
    res = digisim_detect_circuit_photo(base64.b64encode(png.tobytes()).decode())
    assert res["status"] == "ok"
    assert [d["class"] for d in res["detections"]] == ["INPUT_PORT", "OUTPUT_PORT", "OUTPUT_PORT"]
    assert sorted(n["type"] for n in res["nodes"]) == ["input", "output", "output"]
    assert len(res["edges"]) == 1


def test_digisim_export_spice() -> None:
    """Export the supported circuit components as SPICE elements."""
    circuit = {
        "title": "Test RC Filter",
        "nodes": [
            {"id": "1", "type": "vsource", "data": {"param": 5.0}},
            {"id": "2", "type": "resistor", "data": {"param": 1000}},
            {"id": "3", "type": "capacitor", "data": {"param": 10}},
        ],
        "edges": [
            {"id": "e1", "source": "1", "target": "2"},
            {"id": "e2", "source": "2", "target": "3"},
        ],
    }

    res = digisim_export_spice(circuit)
    assert res["status"] == "ok"
    assert "spice_text" in res
    assert "V1" in res["spice_text"]
    assert "R1" in res["spice_text"]
    assert "C1" in res["spice_text"]


def test_handle_rpc_request() -> None:
    """Initialize, list and call DigiSim tools through JSON-RPC."""
    init_req = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {},
    }
    resp = handle_rpc_request(init_req)
    assert resp["id"] == 1
    assert resp["result"]["serverInfo"]["name"] == "digisim-mcp-server"

    list_req = {
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/list",
        "params": {},
    }
    resp = handle_rpc_request(list_req)
    assert len(resp["result"]["tools"]) == 4

    call_req = {
        "jsonrpc": "2.0",
        "id": 3,
        "method": "tools/call",
        "params": {
            "name": "digisim_create_circuit",
            "arguments": {
                "netlist": {
                    "components": [{"id": "1", "type": "AND"}],
                    "connections": [],
                }
            },
        },
    }
    resp = handle_rpc_request(call_req)
    assert "content" in resp["result"]
    content_text = resp["result"]["content"][0]["text"]
    data = json.loads(content_text)
    assert data["status"] == "ok"
