# DigiSim: Ultra-Modern Digital Logic & Schematic Circuit Simulator

[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue.svg)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-cyan.svg)](https://react.dev/)
[![ReactFlow](https://img.shields.io/badge/ReactFlow-11-purple.svg)](https://reactflow.dev/)
[![Python](https://img.shields.io/badge/Python-3.11+-yellow.svg)](https://www.python.org/)
[![YOLOv8](https://img.shields.io/badge/YOLOv8-Ultralytics-000000.svg)](https://docs.ultralytics.com/)

**DigiSim** is an interactive, browser-based digital logic circuit simulator that combines **manual drag-and-drop circuit creation** with **automated ML-based image-to-circuit detection**. 

Build and simulate logic circuits manually on a dark glassmorphic canvas, or upload a picture/schematic of a circuit to let DigiSim automatically detect the gates, trace the wires, and construct the interactive circuit for you.

Photo detection currently runs only from the Python pipeline in this repository. In the app it is marked "Not ready yet" ([plan](docs/photo-recognition-plan.md)).

## 🔬 Transistor-first workflow (Cadence-style)

DigiSim no longer ships ready-made NOT/AND/OR/NAND/NOR/XOR primitives in the
palette. The base building blocks are **NMOS/PMOS transistors, supplies
(VDD/GND), digital inputs/outputs, and wires**:

1. Place NMOS/PMOS from **Transistors**, add a Voltage Source (VDD), Ground,
   two Inputs and one Output.
2. Wire a CMOS gate (e.g. NAND: 2× PMOS in parallel to VDD, 2× NMOS in series
   to GND, gates to A/B, drains to Y). The switch-level solver shows the
   correct truth table live on the canvas (press **T**).
3. Drag-select the gate, click **Package** in the selection toolbar, name it
   (e.g. `NAND`), and save it to **My Library → Standard Cells**.
4. Reuse the cell anywhere — including inside another cell (e.g. an AND built
   from a NAND cell + a NOT cell). Double-click a cell to drill down to its
   transistors. Cells persist in `localStorage` across reloads.
5. My Library is pre-seeded with transistor-built **NOT, NAND, NOR** plus
   hierarchical **AND (NAND+NOT), OR (NOR+NOT), XOR (4× NAND)** — open any of
   them to inspect down to transistors.

Legacy note: canvases saved with the old `andGate`/`nandGate`/… primitives
still load, render, and simulate (hidden compatibility path), but new designs
should use the seeded cells or package their own.

---

## ⚡ Key Features

- **⚡ Glassmorphic Dark UI (v2.0 Pro)**: Ultra-modern, responsive dark layout (`#0B0F19`) with glowing status indicators, translucent navbars, and custom ReactFlow node styling.
- **🎨 Consolidated Component Library**: Categorized drag-and-drop sidebar featuring transistors (NMOS/PMOS), IO controls (Toggle Switches, LED Probes, Clock Signals), Analog components, and a personal **My Library** of transistor-built standard cells.
- **🔍 ⌘K Component Search**: Instant search and filtering across the entire component palette.
- **⚙️ Real-time Simulation Engine**: Relaxation-based digital gate evaluation, a switch-level CMOS solver (NMOS/PMOS + supplies resolve to correct truth tables), and Modified Nodal Analysis (MNA) solver for analog nodes with live signal propagation (HIGH/LOW/Z/X).
- **📸 ML Image-to-Circuit Detection**:
  - **YOLOv8 Schematic Detection**: Detects schematic symbols, then traces wires classically (OpenCV skeleton nets, junction vs crossover, pin assignment) into a net-based NetworkX graph. See [Machine learning status](#-machine-learning-status) for what the detector currently recognises.
  - **DINOv2 Physical Board Analysis**: Physical board photo component recognition using DINOv2 embeddings and OCR.
- **📄 Human & LLM-Parsable Netlist JSON Schema**: Export and import circuits using an intuitive, semantic JSON format (`input_A.out -> and_1.a`) with 100% loss-free round-trip reconstruction.

---

## 🛠️ Tech Stack

### Frontend
- **Framework**: React 19, TypeScript
- **Canvas & Nodes**: ReactFlow v11
- **Styling**: Tailwind CSS v4, Glassmorphism, DaisyUI v5

### Backend (Image Recognition & Pipeline)
- **Engine**: Python 3.11+ (the Docker image uses 3.12), Flask, `uv`
- **Machine Learning**: Ultralytics YOLOv8, PyTorch, DINOv2, OpenCV, NetworkX

---

## 🚀 Quick Start

### 1. Clone the Repository
```bash
git clone https://github.com/Mani212005/DigiSim.git
cd DigiSim
```

### 2. Run the Site (Port 8787)
Needs Node 22.12 or later. This runs the app, accounts and saved projects.
```bash
(cd frontend && npm ci --legacy-peer-deps && npm run build)
cd worker && npm ci
sed "s/^SESSION_SECRET=.*/SESSION_SECRET=$(openssl rand -hex 32)/" .dev.vars.example > .dev.vars
npm run dev
```
Open [http://localhost:8787](http://localhost:8787) in your browser. More in
[`docs/hosting-cloudflare.md`](docs/hosting-cloudflare.md).

### 3. Run the Python Backend (Port 5001, optional)
Only for working on the detection pipeline. The site does not use it.
```bash
cd backend
uv sync
uv run python app.py
```

### 4. Model Context Protocol (MCP) Server Setup
See [DigiSim Model Context Protocol (MCP) Server](#-digisim-model-context-protocol-mcp-server) below for setup instructions and tool capabilities.

---

## 🔌 DigiSim Model Context Protocol (MCP) Server

DigiSim includes a stdio Model Context Protocol (MCP) server allowing AI agents (like Claude Desktop, Antigravity, and Cursor) to generate circuits, run MNA simulations, detect breadboard/schematic photos, and export SPICE netlists.

### Available MCP Tools
- `digisim_create_circuit`: JSON netlist to schematic generator.
- `digisim_simulate_mna`: Solve a circuit with the same solvers as the canvas: DC voltages and currents for analog circuits, logic values for gates and CMOS. Needs Node.js and the installed frontend packages.
- `digisim_detect_circuit_photo`: Read the parts and wires in a base64 picture. Needs a detector checkpoint (`MODEL_WEIGHTS_PATH`).
- `digisim_export_spice`: Generate SPICE netlist text from canvas JSON.

A tool that cannot answer says so: the `status` is `not_supported`, `not_available`, `no_parts_found` or `error`, with the reason and without any values or parts.

### Registration Instructions
To register DigiSim's MCP server with Claude Desktop or Antigravity, add the following to your `claude_desktop_config.json` or MCP settings:

```json
{
  "mcpServers": {
    "digisim": {
      "command": "uv",
      "args": [
        "run",
        "--directory",
        "/absolute/path/to/DigiSim/backend",
        "python",
        "mcp_server.py"
      ]
    }
  }
}
```

---

## 🌐 Hosting

The new site runs on Cloudflare: one Worker for the app and its API, and a D1
database. Setup, deploys, limits and rollback:
[`docs/hosting-cloudflare.md`](docs/hosting-cloudflare.md). Turning a photo into
a circuit comes in step 2: [`docs/photo-recognition-plan.md`](docs/photo-recognition-plan.md).

Until the switch is confirmed, the old site stays on Vercel and Render:
[`docs/deploy-vercel-render.md`](docs/deploy-vercel-render.md).

---

## 🧠 Machine Learning Status

The image-to-circuit pipeline is four strictly sequential stages: YOLOv8 detection
(`backend/pipeline/detector.py`), classical OpenCV net tracing
(`net_tracer.py`, no neural network), net-based NetworkX graph building
(`graph_builder.py`) and DigiSim JSON export (`circuit_exporter.py`). Details:
[`agent_docs/ml-pipeline.md`](https://github.com/Mani212005/DigiSim/blob/474aabc07827dc2c0eadf07ff78166e5c112ed0a/agent_docs/ml-pipeline.md) (archived at the audit commit).

- **T7 trained a 14-class detector for transistor and gate schematics.** It
  covers NMOS, PMOS, supplies, ports, junctions and seven gate classes. The
  checkpoints are available for evaluation. Run A and the retrain both missed
  the quality gates on held-out data. See the [T7 results](https://github.com/Mani212005/DigiSim/blob/474aabc07827dc2c0eadf07ff78166e5c112ed0a/agent_docs/ml-pipeline.md#t7-retrain-cycle-2026-11-18-gates-still-not-met).
- **Training is transfer learning only** (pretrained COCO weights, never random
  init), with the gate: F1 >= 0.95 and accuracy >= 0.95 per class before a phase
  advances. Training and evaluation entry points are `ml/train.py` and
  `ml/evaluate.py`.
- **DigiSim checkpoints are distributed privately.** See the
  [two-step local setup, Render mount and browser ONNX export](docs/deploy-vercel-render.md#schematic-detector-weights).

---

## 📜 Data and Licences

| Item | Source | Licence | Notes |
|------|--------|---------|-------|
| `My First Project.yolov8/` (46 images, 6 gate classes) | Roboflow Universe, workspace `cirzer`, project `my-first-project-yz9wf`, exported 2026-06-15 | CC BY 4.0 (annotations) | Attribution required: "cirzer / my-first-project-yz9wf" via https://universe.roboflow.com/cirzer/my-first-project-yz9wf. The licence covers the annotations; some source images appear to be figures from the web and may carry their own licences, so do not redistribute the images as a public dataset. |
| Synthetic training images | Generated by `backend/data_gen/` | Project's own | Produced by code in this repository; no third-party imagery. |
| CGHD (hand-drawn circuit diagrams, DFKI) | Zenodo record 15333233; pilot of 4 drafters fetched from the Hugging Face mirror (not vendored) | CC BY 4.0 per the Zenodo record | Real hand-drawn data for the frozen eval set. Not in this repository (only hashes, counts and our NMOS/PMOS labels are); keep attribution when used. The dataset's own repo and mirrors state conflicting licences, so follow the Zenodo terms. Details: [`ml/DATA_LICENSES.md`](ml/DATA_LICENSES.md). |

The ML ingestion and screenshot pipelines read the tracked Roboflow export
from `My First Project.yolov8/`.

The 50 JPEGs in `Sampleimages/` were uploaded together on 2025-07-28 (commit
`f4d1535`). The upload records no original sources, creators, or image
licences. Of those JPEGs, 46 match the Roboflow export byte for byte. The other
four are used for held-out qualitative evaluation. See the
[real-data provenance and usage notes](ml/DATA_LICENSES.md#3-sampleimages---4-spare-images-with-our-labels)
for the filenames, annotation details, and redistribution guidance.

Keep generated datasets, weights, and training runs out of git (see
`.gitignore`).

### Third-party model licences

- **Ultralytics YOLOv8 / YOLO11 is licensed under AGPL-3.0.** The detector
  depends on the `ultralytics` package, and weights trained or fine-tuned with
  it are generally treated as derivative of it. If you run a modified
  DigiSim as a network service or redistribute it together with such weights,
  AGPL-3.0 obligations (offering the corresponding source to users) can apply,
  and they differ from DigiSim's MIT licence. Ultralytics sells an
  Enterprise licence as the alternative. Review this before any commercial or
  closed deployment; this note is not legal advice.
- **DINOv2** (physical board analysis) is distributed by Meta under Apache-2.0
  and is loaded through `torch.hub` at runtime.

---

## 📄 License

DigiSim's own code is licensed under the [MIT License](LICENSE).
Third-party models, datasets and their different terms are listed in
[Data and Licences](#-data-and-licences).

