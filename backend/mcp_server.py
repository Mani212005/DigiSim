"""
Module: mcp_server.py
Purpose: Model Context Protocol (MCP) stdio server for DigiSim.
Exposes tools for circuit creation, MNA/SPICE simulation, photo vision detection,
and SPICE netlist export over JSON-RPC 2.0 stdio protocol.
"""

import base64
import binascii
import contextlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict

_BACKEND_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(_BACKEND_DIR))
_SOLVER_SCRIPT = _BACKEND_DIR.parent / "frontend" / "scripts" / "solveCircuit.js"
_SOLVER_TIMEOUT_S = 60

# Part names accepted in a netlist, in lower case -> canvas node type.
_PART_TYPES = {
    "and": "andGate",
    "or": "orGate",
    "not": "notGate",
    "nand": "nandGate",
    "nor": "norGate",
    "xor": "xorGate",
    "xnor": "xnorGate",
    "input": "input",
    "switch": "input",
    "output": "output",
    "led": "output",
    "vsource": "vsource",
    "ground": "ground",
    "resistor": "resistor",
    "potentiometer": "potentiometer",
    "nmos": "nmos",
    "pmos": "pmos",
}
_PART_TYPES |= {f"{name}gate": node_type for name, node_type in _PART_TYPES.items() if node_type.endswith("Gate")}
# Terminals of the parts whose wires must name one. Gate outputs, inputs and outputs have a single one.
_ANALOG_TERMINALS = {
    "vsource": ("pos", "neg"),
    "ground": ("gnd",),
    "resistor": ("a", "b"),
    "potentiometer": ("a", "b"),
    "nmos": ("d", "g", "s", "b"),
    "pmos": ("d", "g", "s", "b"),
}
# Netlist fields copied into the part's canvas data.
_PART_VALUES = ("value", "param", "percent", "techNode", "width", "length", "nf")


def _handle(node_id: str, node_type: str, terminal: str, incoming: bool) -> str | None:
    """
    Canvas handle for one end of a connection.

    Args:
        node_id: Part id, for the error message.
        node_type: Canvas node type of the part.
        terminal: Terminal named in the netlist, or an empty string.
        incoming: Whether the connection ends at this part.
    Returns:
        Handle id, or None where the part has a single unnamed one.
    Raises:
        ValueError: When the terminal is missing or does not exist.
    """
    if node_type in _ANALOG_TERMINALS:
        names = _ANALOG_TERMINALS[node_type]
        name = terminal or (names[0] if len(names) == 1 else "")
        if name in names:
            return f"{'t' if incoming else 's'}:{name}"
    elif not incoming:
        if terminal in ("", "out") and node_type != "output":
            return None
        names = ("out",) if node_type != "output" else ()
    elif node_type == "output":
        if terminal in ("", "a"):
            return None
        names = ("a",)
    else:
        names = {"input": (), "notGate": ("a",)}.get(node_type, ("a", "b"))
        name = terminal or (names[0] if len(names) == 1 else "")
        if name in names:
            return name
    raise ValueError(f"The connection {'to' if incoming else 'from'} '{node_id}' must name one of these terminals: {', '.join(names) or 'none, it has no such side'}")


def digisim_create_circuit(netlist: Dict[str, Any]) -> Dict[str, Any]:
    """
    Generate a DigiSim schematic (nodes & edges) from a JSON netlist description.

    An unknown part, or a connection to a part or terminal that does not exist, is an error.
    """
    components = netlist.get("components", [])
    connections = netlist.get("connections", [])
    circuit_name = netlist.get("circuit_name", "Generated Circuit")

    nodes = []
    edges = []
    types: Dict[str, str] = {}

    for idx, comp in enumerate(components):
        node_id = str(comp.get("id", idx + 1))
        node_type = _PART_TYPES.get(str(comp.get("type", "")).lower())
        if node_type is None:
            return {"status": "error", "error": f"Part '{node_id}' has the unknown type '{comp.get('type')}'. Known types: {', '.join(sorted(_PART_TYPES))}"}
        types[node_id] = node_type
        data = {"label": comp.get("label", f"{comp['type']} {node_id}"), "value": 0 if node_type == "input" else None}
        data |= {key: comp[key] for key in _PART_VALUES if key in comp}
        nodes.append(
            {
                "id": node_id,
                "type": node_type,
                "position": {
                    "x": comp.get("x", (idx % 4) * 220 + 100),
                    "y": comp.get("y", (idx // 4) * 150 + 100),
                },
                "data": data,
            }
        )

    try:
        for idx, conn in enumerate(connections):
            source, _, source_pin = str(conn.get("from", "")).partition(".")
            target, _, target_pin = str(conn.get("to", "")).partition(".")
            for node_id in (source, target):
                if node_id not in types:
                    raise ValueError(f"Connection {idx + 1} names part '{node_id}', which does not exist")
            edges.append(
                {
                    "id": f"e-mcp-{idx + 1}",
                    "source": source,
                    "target": target,
                    "sourceHandle": _handle(source, types[source], source_pin, incoming=False),
                    "targetHandle": _handle(target, types[target], target_pin, incoming=True),
                    "animated": True,
                }
            )
    except ValueError as exc:
        return {"status": "error", "error": str(exc)}

    return {
        "status": "ok",
        "circuit_name": circuit_name,
        "nodes": nodes,
        "edges": edges,
    }


def digisim_simulate_mna(circuit: Dict[str, Any]) -> Dict[str, Any]:
    """
    Solve a circuit with the solvers the DigiSim canvas uses.

    Returns:
        "ok" with terminal_voltages and currents (analog) or logic_values (logic), "not_supported" with
        the reason when the solvers cannot answer, or "error" when the circuit itself is incomplete.
    """
    nodes = circuit.get("nodes")
    edges = circuit.get("edges", [])
    if not isinstance(nodes, list) or not isinstance(edges, list) or not all(isinstance(item, dict) for item in [*nodes, *edges]):
        return {"status": "error", "error": "The circuit needs a list of nodes and a list of edges."}
    node_binary = shutil.which("node")
    if node_binary is None:
        return {"status": "not_supported", "reason": "simulation needs Node.js, which is not installed on this computer"}

    request = {"nodes": [{**node, "data": node.get("data") or {}} for node in nodes], "edges": edges}
    try:
        run = subprocess.run([node_binary, str(_SOLVER_SCRIPT)], input=json.dumps(request), capture_output=True, text=True, timeout=_SOLVER_TIMEOUT_S)
    except subprocess.TimeoutExpired:
        return {"status": "error", "error": f"The solver gave no answer within {_SOLVER_TIMEOUT_S} seconds."}
    if run.returncode != 0:
        if "Cannot find module 'typescript'" in run.stderr:
            return {"status": "not_supported", "reason": "simulation needs the frontend packages; run npm install in the frontend folder"}
        return {"status": "error", "error": f"The solver failed: {run.stderr.strip()[-500:]}"}
    return json.loads(run.stdout)


def load_detector(confidence: float) -> Any:
    """
    Load the symbol detector from MODEL_WEIGHTS_PATH, or the default place.

    Args:
        confidence: Lowest score to accept.
    Returns:
        A loaded pipeline.detector.GateDetector.
    """
    from pipeline.detector import GateDetector  # deferred: the other tools work without the vision packages

    weights = os.getenv("MODEL_WEIGHTS_PATH") or _BACKEND_DIR / "model" / "weights" / "best.pt"
    return GateDetector(Path(weights), confidence)


def digisim_detect_circuit_photo(image_b64: str, confidence: float = 0.35) -> Dict[str, Any]:
    """
    Read the parts and wires in a base64 encoded circuit picture.

    Returns:
        "ok" with the parts found, "no_parts_found", "not_available" when no model can be loaded,
        or "error". Only "ok" carries parts.
    """
    if "," in image_b64:
        image_b64 = image_b64.split(",")[1]
    try:
        img_bytes = base64.b64decode(image_b64, validate=True)
    except binascii.Error as exc:
        return {"status": "error", "error": f"Invalid base64 encoding: {exc}"}

    try:
        from pipeline.read_circuit import read_circuit

        detector = load_detector(confidence)
    except (ImportError, FileNotFoundError) as exc:
        return {"status": "not_available", "error": f"Photo detection is not installed: {exc}. Set MODEL_WEIGHTS_PATH to a DigiSim checkpoint."}

    with tempfile.TemporaryDirectory() as folder:
        picture = Path(folder) / "photo.jpg"
        picture.write_bytes(img_bytes)
        try:
            result = read_circuit(detector, picture)
        except Exception as exc:
            return {"status": "error", "error": f"Photo detection failed: {type(exc).__name__}: {exc}"}

    if not result["components"]:
        return {"status": "no_parts_found", "message": "No circuit parts were found in this picture."}
    nodes = [
        {
            "id": part["id"],
            "type": part["type"],
            "position": {"x": part["x"], "y": part["y"]},
            "data": {"label": part["label"], "detectionConfidence": part["confidence"]},
        }
        for part in result["components"]
    ]
    return {"status": "ok", "detections": result["detections"], "nodes": nodes, "edges": result["edges"], "warnings": result["warnings"]}


def digisim_export_spice(circuit: Dict[str, Any]) -> Dict[str, Any]:
    """
    Generate SPICE netlist text format from canvas JSON (nodes & edges).
    """
    nodes = circuit.get("nodes", [])
    edges = circuit.get("edges", [])
    title = circuit.get("title", "DigiSim Exported Circuit")

    lines = [f"* {title}", "* Generated by DigiSim MCP Server", ".option scale=1u", ""]

    # Build node net dictionary
    net_counter = 1
    edge_nets: Dict[str, str] = {}

    for edge in edges:
        eid = edge["id"]
        edge_nets[eid] = f"N{net_counter:03d}"
        net_counter += 1

    # Map node terminals to nets
    vsrc_count = 1
    res_count = 1
    cap_count = 1
    ind_count = 1
    mos_count = 1

    for node in nodes:
        nid = node["id"]
        ntype = node.get("type", "resistor")
        data = node.get("data", {})
        param = data.get("param", 1000)

        # Find connected nets
        connected_nets = []
        for edge in edges:
            if edge.get("source") == nid or edge.get("target") == nid:
                connected_nets.append(edge_nets[edge["id"]])

        n1 = connected_nets[0] if len(connected_nets) > 0 else f"N_{nid}_1"
        n2 = connected_nets[1] if len(connected_nets) > 1 else "0"

        if ntype in ("vsource", "input"):
            val = data.get("param", 5.0) if ntype == "vsource" else (5.0 if data.get("value") == 1 else 0.0)
            lines.append(f"V{vsrc_count} {n1} 0 DC {val}V")
            vsrc_count += 1
        elif ntype == "resistor":
            lines.append(f"R{res_count} {n1} {n2} {param}")
            res_count += 1
        elif ntype == "capacitor":
            lines.append(f"C{cap_count} {n1} {n2} {param}p")
            cap_count += 1
        elif ntype == "inductor":
            lines.append(f"L{ind_count} {n1} {n2} {param}n")
            ind_count += 1
        elif ntype == "nmos":
            n3 = connected_nets[2] if len(connected_nets) > 2 else "0"
            w = data.get("width", 1.2)
            length_val = data.get("length", 0.18)
            lines.append(f"M{mos_count} {n1} {n2} {n3} 0 NMOS W={w}u L={length_val}u")
            mos_count += 1
        elif ntype in ("andGate", "orGate", "notGate", "nandGate", "norGate", "xorGate", "xnorGate"):
            gate_name = ntype.replace("Gate", "").upper()
            lines.append(f"X{nid} {n1} {n2} DIGISIM_{gate_name}")

    lines.extend(["", ".dc V1 0 5 0.1", ".print dc v(*)", ".end"])

    spice_text = "\n".join(lines)
    return {
        "status": "ok",
        "spice_text": spice_text,
    }


def handle_rpc_request(request_data: Dict[str, Any]) -> Dict[str, Any] | None:
    """
    Handle incoming JSON-RPC 2.0 requests for MCP stdio protocol.
    """
    req_id = request_data.get("id")
    method = request_data.get("method")
    params = request_data.get("params", {})

    if method == "initialize":
        return {"jsonrpc": "2.0", "id": req_id, "result": {"protocolVersion": "2024-11-05", "capabilities": {"tools": {}}, "serverInfo": {"name": "digisim-mcp-server", "version": "1.0.0"}}}

    if method == "notifications/initialized":
        return None

    if method == "tools/list":
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "tools": [
                    {
                        "name": "digisim_create_circuit",
                        "description": "JSON netlist to schematic generator",
                        "inputSchema": {"type": "object", "properties": {"netlist": {"type": "object"}}, "required": ["netlist"]},
                    },
                    {
                        "name": "digisim_simulate_mna",
                        "description": "Solve a circuit (DC voltages and currents, or logic values) with the DigiSim solvers. Answers not_supported, with the reason, when they cannot",
                        "inputSchema": {"type": "object", "properties": {"circuit": {"type": "object"}}, "required": ["circuit"]},
                    },
                    {
                        "name": "digisim_detect_circuit_photo",
                        "description": "Read the parts and wires in a base64 circuit picture. Answers no_parts_found when there are none",
                        "inputSchema": {"type": "object", "properties": {"image_b64": {"type": "string"}, "confidence": {"type": "number"}}, "required": ["image_b64"]},
                    },
                    {
                        "name": "digisim_export_spice",
                        "description": "Generate SPICE netlist text from canvas JSON",
                        "inputSchema": {"type": "object", "properties": {"circuit": {"type": "object"}}, "required": ["circuit"]},
                    },
                ]
            },
        }

    if method == "tools/call":
        tool_name = params.get("name")
        args = params.get("arguments", {})

        try:
            if tool_name == "digisim_create_circuit":
                res = digisim_create_circuit(args.get("netlist", args))
            elif tool_name == "digisim_simulate_mna":
                res = digisim_simulate_mna(args.get("circuit", args))
            elif tool_name == "digisim_detect_circuit_photo":
                res = digisim_detect_circuit_photo(args.get("image_b64", ""), float(args.get("confidence", 0.35)))
            elif tool_name == "digisim_export_spice":
                res = digisim_export_spice(args.get("circuit", args))
            else:
                return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Tool '{tool_name}' not found"}}

            return {"jsonrpc": "2.0", "id": req_id, "result": {"content": [{"type": "text", "text": json.dumps(res, indent=2)}]}}
        except Exception as exc:
            return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32603, "message": str(exc)}}

    return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Method '{method}' not supported"}}


def main() -> None:
    """Main stdio loop reading JSON-RPC lines from stdin."""
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            request_data = json.loads(line)
            # Standard output carries the protocol; vision libraries print their progress there.
            with contextlib.redirect_stdout(sys.stderr):
                response = handle_rpc_request(request_data)
            if response is not None:
                sys.stdout.write(json.dumps(response) + "\n")
                sys.stdout.flush()
        except Exception as err:
            err_resp = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": f"Parse error: {err}"}}
            sys.stdout.write(json.dumps(err_resp) + "\n")
            sys.stdout.flush()


if __name__ == "__main__":
    main()
