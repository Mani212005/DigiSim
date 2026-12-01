"""
Module: capture_digisim.py
Purpose: Capture a held-out DigiSim canvas dataset with DOM annotations and
         measure image-to-netlist truth-table equivalence through the T8 pipeline.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import sys
from collections import Counter
from pathlib import Path
from typing import Any

import cv2
import networkx as nx
import numpy as np

HERE = Path(__file__).resolve().parent
ML_DIR = HERE.parents[1] / "ml"
sys.path[:0] = [str(HERE.parent), str(ML_DIR)]

from pipeline.circuit_exporter import source_handle, target_handle  # noqa: E402
from pipeline.class_map import CLASS_NAMES, CLASS_TERMINALS, CLASS_TO_NODE_TYPE  # noqa: E402

WIDTH, HEIGHT = 860, 650
CMOS = ("INV", "NAND", "NOR")
GATES = ("AND", "OR", "NOT", "NAND", "NOR", "XOR", "XNOR")
FAMILIES = tuple(f"cmos_{kind.lower()}" for kind in CMOS) + tuple(f"gate_{kind.lower()}" for kind in GATES)
NODE_CLASSES = {CLASS_TO_NODE_TYPE[name]: name for name in CLASS_NAMES}
SHEET_SAMPLES_PER_FAMILY = 3


def make_case(index: int, rng: random.Random) -> tuple[str, dict[str, list[dict[str, Any]]]]:
    """
    Generate one canvas fixture with deterministic topology and randomized placement.

    Args:
        index: Zero-based sample number, used to balance circuit families.
        rng: Seeded layout randomizer.
    Returns:
        Circuit family and ReactFlow nodes and edges.
    """
    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []
    types: dict[str, str] = {}
    shift_x, shift_y = rng.randint(-24, 24), rng.randint(-16, 16)
    scale_x, scale_y = rng.uniform(0.87, 1.13), rng.uniform(0.87, 1.10)

    def node(name: str, cls: str, x: int, y: int, label: str | None = None) -> str:
        """Add a placed node and return its fixture-local id."""
        cid = f"{index:04d}-{name}"
        node_type = CLASS_TO_NODE_TYPE[cls]
        types[cid] = node_type
        nodes.append(
            {
                "id": cid,
                "type": node_type,
                "position": {"x": round(x * scale_x + shift_x), "y": round(y * scale_y + shift_y)},
                "data": {"label": label or name, "value": 0},
            }
        )
        return cid

    def wire(src: str, src_pin: str, dst: str, dst_pin: str) -> None:
        """Add an edge between canonical terminals using the app's handle ids."""
        edges.append(
            {
                "id": f"{index:04d}-e{len(edges)}",
                "source": src,
                "sourceHandle": source_handle(types[src], src_pin),
                "target": dst,
                "targetHandle": target_handle(types[dst], dst_pin),
            }
        )

    if index % 2:
        kind = GATES[(index // 2) % len(GATES)]
        a = node("A", "INPUT_PORT", 100, 206)
        first = node("U1", kind, 320, 250, kind)
        wire(a, "out", first, "a")
        if kind != "NOT":
            b = node("B", "INPUT_PORT", 100, 315)
            wire(b, "out", first, "b")
        # Exercise gate-to-gate routing with a second stage on half the fixtures.
        if (index // (2 * len(GATES))) % 2:
            second = node("U2", "NOT", 500, 256, "NOT")
            wire(first, "out", second, "a")
            first = second
        wire(first, "out", node("Y", "OUTPUT_PORT", 675, 262), "a")
        return f"gate_{kind.lower()}", {"nodes": nodes, "edges": edges}

    kind = CMOS[(index // 2) % len(CMOS)]
    if kind == "INV":
        a = node("A", "INPUT_PORT", 95, 252)
        p1 = node("MP1", "PMOS", 337, 182)
        n1 = node("MN1", "NMOS", 337, 344)
        out = node("Y", "OUTPUT_PORT", 675, 258)
        gnd = node("VSS", "GND", 356, 495)
        vdd = node("VDD", "VDD", 525, 100)
        wire(a, "out", p1, "g")
        wire(a, "out", n1, "g")
        wire(vdd, "pos", p1, "s")
        wire(p1, "d", out, "a")
        wire(n1, "d", out, "a")
        wire(n1, "s", gnd, "gnd")
    else:
        nand = kind == "NAND"
        a = node("A", "INPUT_PORT", 90, 156)
        # Stagger the branches so a gate wire cannot run through the adjacent FET.
        b = node("B", "INPUT_PORT", 44, 219 if nand else 250)
        p1 = node("MP1", "PMOS", 322, 154)
        p2 = node("MP2", "PMOS", 473 if nand else 322, 229 if nand else 255)
        n1 = node("MN1", "NMOS", 322, 322 if nand else 370)
        n2 = node("MN2", "NMOS", 322 if nand else 473, 444 if nand else 423)
        out = node("Y", "OUTPUT_PORT", 675, 278 if nand else 325)
        gnd = node("VSS", "GND", 340, 540)
        vdd = node("VDD", "VDD", 565, 74)
        wire(a, "out", p1, "g")
        wire(a, "out", n1, "g")
        wire(b, "out", p2, "g")
        wire(b, "out", n2, "g")
        wire(vdd, "pos", p1, "s")
        if nand:
            wire(vdd, "pos", p2, "s")
            wire(p1, "d", out, "a")
            wire(n1, "s", n2, "d")
        else:
            wire(p1, "d", p2, "s")
            wire(n2, "d", out, "a")
            wire(n1, "s", gnd, "gnd")
        wire(p2, "d", out, "a")
        wire(n1, "d", out, "a")
        wire(n2, "s", gnd, "gnd")
    return f"cmos_{kind.lower()}", {"nodes": nodes, "edges": edges}


def terminal(node_type: str, handle: str | None, role: str) -> str:
    """
    Translate a DOM handle or fixture edge endpoint to its canonical terminal.

    Args:
        node_type: DigiSim node type.
        handle: ReactFlow handle id, absent for the default handle.
        role: Source or target.
    Returns:
        Canonical circuit terminal name.
    """
    if handle:
        return handle.split(":", 1)[-1]
    return "out" if role == "source" else CLASS_TERMINALS[NODE_CLASSES[node_type]][0]


def annotate(state: dict[str, list[dict[str, Any]]], measured: dict[str, Any]) -> tuple[dict[str, Any], str]:
    """
    Join DOM geometry with source state and derive ground-truth nets from edges.

    Args:
        state: Source nodes and edges.
        measured: Measured canvas bounds, node rectangles and handles.
    Returns:
        Schema 2 netlist with pixel boxes and pins, plus normalized YOLO labels.
    """
    components = []
    yolo = []
    graph = nx.Graph()
    node_types: dict[str, str] = {}
    width, height = measured["width"], measured["height"]
    geometry = {node["id"]: node for node in measured["nodes"]}
    for node in state["nodes"]:
        cid, node_type = node["id"], node["type"]
        node_types[cid] = node_type
        cls = NODE_CLASSES[node_type]
        measured_node = geometry[cid]
        x1, y1, x2, y2 = measured_node["bbox"]
        if not (0 <= x1 < x2 <= width and 0 <= y1 < y2 <= height):
            raise ValueError(f"{cid} box falls outside the captured image: {measured_node['bbox']}")
        pins = {}
        for handle in measured_node["handles"]:
            name = terminal(node_type, handle["id"], handle["role"])
            point = {"x": handle["x"], "y": handle["y"]}
            if name in pins and pins[name] != point:
                raise ValueError(f"{cid}:{name} has misaligned source and target handles")
            pins[name] = point
        if set(pins) != set(CLASS_TERMINALS[cls]):
            raise ValueError(f"{cid} pins {sorted(pins)} do not match the {cls} terminals")
        graph.add_nodes_from(f"{cid}:{pin}" for pin in pins)
        components.append({"id": cid, "type": node_type, "class": cls, "label": node["data"]["label"], "bbox": measured_node["bbox"], "pins": pins})
        coords = ((x1 + x2) / (2 * width), (y1 + y2) / (2 * height), (x2 - x1) / width, (y2 - y1) / height)
        yolo.append(f"{CLASS_NAMES.index(cls)} " + " ".join(f"{v:.8f}" for v in coords))

    for edge in state["edges"]:
        src, dst = edge["source"], edge["target"]
        source = f"{src}:{terminal(node_types[src], edge['sourceHandle'], 'source')}"
        target = f"{dst}:{terminal(node_types[dst], edge['targetHandle'], 'target')}"
        if source not in graph or target not in graph:
            raise ValueError(f"Edge {edge['id']} refers to an unmeasured handle")
        graph.add_edge(source, target)
    groups = sorted(sorted(pins) for pins in nx.connected_components(graph) if len(pins) > 1)
    nets = [{"id": f"n{index}", "pins": pins} for index, pins in enumerate(groups)]
    net_by_pin = {pin: net["id"] for net in nets for pin in net["pins"]}
    for component in components:
        for name, point in component["pins"].items():
            point["net"] = net_by_pin.get(f"{component['id']}:{name}")
    return {
        "schema_version": 2,
        "image": {"width": width, "height": height},
        "components": components,
        "nets": nets,
        "edges": state["edges"],
    }, "\n".join(yolo) + "\n"


def save_json(path: Path, data: object) -> None:
    """Write deterministic UTF-8 JSON to a file."""
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def decode_image(data: bytes, path: Path) -> np.ndarray:
    """Decode the captured PNG or fail with its filename."""
    image = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError(f"Cannot read {path}")
    return image


def draw_overlay(image: np.ndarray, netlist: dict[str, Any]) -> np.ndarray:
    """Overlay each class box and terminal center on a review copy of the screenshot."""
    result = image.copy()
    for part in netlist["components"]:
        x1, y1, x2, y2 = map(round, part["bbox"])
        cv2.rectangle(result, (x1, y1), (x2, y2), (185, 87, 18), 2)
        cv2.putText(result, part["class"], (x1, y1 - 6), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (185, 87, 18), 1, cv2.LINE_AA)
        for pin in part["pins"].values():
            cv2.circle(result, (round(pin["x"]), round(pin["y"])), 3, (25, 95, 230), -1, cv2.LINE_AA)
    return result


def write_sheet(path: Path, samples: list[tuple[str, np.ndarray]]) -> None:
    """Build a contact sheet of sample ids, symbol boxes and pin centers."""
    columns = min(SHEET_SAMPLES_PER_FAMILY, len(samples))
    tile_width, tile_height = 430, 349
    rows = (len(samples) + columns - 1) // columns
    sheet = np.full((rows * tile_height, columns * tile_width, 3), 230, dtype=np.uint8)
    for index, (stem, image) in enumerate(samples):
        y, x = (index // columns) * tile_height, (index % columns) * tile_width
        sheet[y + 22 : y + 347, x : x + tile_width] = cv2.resize(image, (tile_width, 325), interpolation=cv2.INTER_AREA)
        cv2.putText(sheet, stem, (x + 10, y + 16), cv2.FONT_HERSHEY_SIMPLEX, 0.46, (20, 20, 20), 1, cv2.LINE_AA)
    if not cv2.imwrite(str(path), sheet):
        raise OSError(f"Cannot write {path}")


def capture(url: str, out: Path, count: int, seed: int, executable: Path | None) -> None:
    """
    Capture the fixture set with one browser and write aligned image, label and netlist files.

    Args:
        url: Opt-in DigiSim development server URL.
        out: New output directory, outside the repository.
        count: Number of screenshots.
        seed: Layout random seed.
        executable: Optional installed Chromium executable.
    """
    from playwright.sync_api import sync_playwright

    out.mkdir(parents=True)
    for name in ("images", "labels", "netlists", "states"):
        (out / name).mkdir()
    rng = random.Random(seed)
    protocol = (HERE / "screenshot_canvas.js").read_text(encoding="utf-8")
    sheet: dict[str, list[tuple[str, np.ndarray]]] = {}
    entries = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=executable,
            args=["--renderer-process-limit=2", "--disable-gpu", "--num-raster-threads=2"],
        )
        page = browser.new_page(viewport={"width": WIDTH, "height": HEIGHT}, device_scale_factor=1)
        # Replay the anonymous session locally and keep font metrics independent of the network.
        page.route("**/auth/me", lambda route: route.fulfill(json={"user": {"guest": True}}))
        page.route("https://fonts.googleapis.com/**", lambda route: route.abort())
        page.add_init_script("localStorage.setItem('digisim_tour_completed', '1');")
        page.goto(url, wait_until="domcontentloaded")
        page.locator(".react-flow__node").first.wait_for()
        page.add_script_tag(content=protocol)
        page.evaluate("prepareCanvas()")
        for index in range(count):
            family, state = make_case(index, rng)
            stem = f"{family}_{index:04d}"
            measured = page.evaluate("state => measureCanvas(state)", state)
            netlist, yolo = annotate(state, measured)
            image_path = out / "images" / f"{stem}.png"
            png = page.screenshot(path=image_path)
            image = decode_image(png, image_path)
            if image.shape[:2] != (HEIGHT, WIDTH):
                raise ValueError(f"Wrong screenshot dimensions for {stem}: {image.shape[:2]}")
            save_json(out / "states" / f"{stem}.json", state)
            save_json(out / "netlists" / f"{stem}.json", netlist)
            (out / "labels" / f"{stem}.txt").write_text(yolo, encoding="utf-8")
            entries.append({"id": stem, "family": family, "sha256": hashlib.sha256(png).hexdigest()})
            reviewed = sheet.setdefault(family, [])
            if len(reviewed) < SHEET_SAMPLES_PER_FAMILY:
                reviewed.append((stem, draw_overlay(image, netlist)))
            if (index + 1) % 25 == 0:
                print(f"Captured {index + 1}/{count}", flush=True)
        browser_version = browser.version
        browser.close()
    write_sheet(out / "contact-sheet.png", [sample for family in FAMILIES for sample in sheet.get(family, [])])
    save_json(out / "manifest.json", {"seed": seed, "count": count, "chromium": browser_version, "samples": entries})


def reconstruct(out: Path) -> None:
    """
    Run the merged T8 image tracer/exporter with ground-truth symbol geometry.

    Args:
        out: Captured dataset directory.
    """
    from eval_netlist import evaluate_netlists

    from pipeline.circuit_exporter import CircuitExporter
    from pipeline.detector import Detection
    from pipeline.graph_builder import GraphBuilder
    from pipeline.net_tracer import NetTracer

    predictions = out / "reconstructed"
    predictions.mkdir(exist_ok=True)
    manifest = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    tracer, builder, exporter = NetTracer(), GraphBuilder(), CircuitExporter()
    for sample in manifest["samples"]:
        stem = sample["id"]
        image_path = out / "images" / f"{stem}.png"
        png = image_path.read_bytes()
        if hashlib.sha256(png).hexdigest() != sample["sha256"]:
            raise ValueError(f"Image changed since capture: {image_path}")
        image = decode_image(png, image_path)
        netlist = json.loads((out / "netlists" / f"{stem}.json").read_text(encoding="utf-8"))
        detections = []
        for part in netlist["components"]:
            x1, y1, x2, y2 = part["bbox"]
            pins = {name: (pin["x"], pin["y"]) for name, pin in part["pins"].items()}
            detections.append(Detection(part["class"], 1.0, (x1 + x2) / 2, (y1 + y2) / 2, x2 - x1, y2 - y1, pins))
        traced = tracer.trace(image, detections)
        save_json(predictions / f"{stem}.json", exporter.export(builder.build(traced)))
    report = evaluate_netlists(out / "netlists", predictions, domain_rules=tuple((family + "_", family) for family in FAMILIES))
    save_json(out / "round-trip.json", report)
    print(json.dumps({"overall": report["overall"], "families": dict(Counter(item["family"] for item in manifest["samples"]))}, indent=2))


def main() -> None:
    """Parse capture or reconstruction arguments and run the requested stage."""
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    captures = commands.add_parser("capture", help="Write screenshot fixtures")
    captures.add_argument("--url", default="http://127.0.0.1:3000")
    captures.add_argument("--out", type=Path, required=True)
    captures.add_argument("--chromium", type=Path, help="Path to an installed Chrome or Chromium binary")
    captures.add_argument("--count", type=int, default=500)
    captures.add_argument("--seed", type=int, default=3)
    evaluation = commands.add_parser("evaluate", help="Run T8 and compare truth tables")
    evaluation.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    cv2.setNumThreads(2)
    if args.command == "capture":
        if args.count < 1:
            parser.error("--count must be positive")
        capture(args.url, args.out.resolve(), args.count, args.seed, args.chromium)
    else:
        reconstruct(args.out.resolve())


if __name__ == "__main__":
    main()
