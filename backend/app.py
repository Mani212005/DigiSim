"""
Module: app.py
Purpose: Flask entry point for DigiSim backend - exposes gate detection and
         circuit pipeline endpoints.
"""

import os
import tempfile
from pathlib import Path
from pickle import UnpicklingError
from threading import Lock

import cv2
from dotenv import load_dotenv
from flask import Flask, Response, jsonify, request
from flask_cors import CORS
from inference_sdk import InferenceHTTPClient

from auth import auth_bp, require_auth
from circuit_ai import circuit_ai_bp
from library import library_bp
from pipeline.circuit_exporter import CircuitExporter
from pipeline.detector import GateDetector
from pipeline.graph_builder import GraphBuilder
from pipeline.label_attach import rapidocr_recognizer
from pipeline.net_tracer import NetTracer
from projects import projects_bp
from recognition import recognition_bp

load_dotenv()

app = Flask(__name__)
# Credentialed CORS so the httpOnly session cookie flows to the frontend origin.
CORS(
    app,
    supports_credentials=True,
    origins=os.getenv("FRONTEND_ORIGIN", "http://localhost:3000,http://localhost:3005,http://localhost:3001,http://127.0.0.1:3000,http://127.0.0.1:3005").split(","),
)
app.register_blueprint(auth_bp)
app.register_blueprint(projects_bp)
app.register_blueprint(library_bp)
app.register_blueprint(recognition_bp)
app.register_blueprint(circuit_ai_bp)


_CLIENT = InferenceHTTPClient(
    api_url="https://serverless.roboflow.com",
    api_key=os.getenv("ROBOFLOW_API_KEY"),
)

MODEL_ID = "my-first-project-yz9wf/1"
_CIRCUIT_MODEL_NAME = "digisim-circuit"

_BACKEND_DIR = Path(__file__).resolve().parent
_WEIGHTS_PATH = Path(os.getenv("MODEL_WEIGHTS_PATH", _BACKEND_DIR / "model" / "weights" / "best.pt"))
_CONFIDENCE = float(os.getenv("DETECTION_CONFIDENCE_THRESHOLD", "0.35"))

_detector: GateDetector | None = None
_failed_checkpoint: tuple[int, int] | None = None
_loading = False
_detector_lock = Lock()


def _get_detector() -> GateDetector | None:
    """
    Load the local detector on first use and cache it for the worker's lifetime.

    A checkpoint that fails to load is not retried until the file changes on disk.

    Returns:
        The cached detector, or None when the checkpoint is absent or cannot be loaded.
    """
    global _detector, _failed_checkpoint, _loading
    with _detector_lock:
        if _detector is None:
            try:
                stat = _WEIGHTS_PATH.stat()
            except OSError:
                return None
            stamp = (stat.st_mtime_ns, stat.st_size)
            if stamp == _failed_checkpoint:
                return None
            _loading = True
            try:
                _detector = GateDetector(_WEIGHTS_PATH, _CONFIDENCE)
            except (OSError, EOFError, UnpicklingError, ValueError, RuntimeError, ImportError, AttributeError, KeyError, TypeError):
                _failed_checkpoint = stamp
                app.logger.exception("Could not load the circuit detector at %s", _WEIGHTS_PATH)
            finally:
                _loading = False
        return _detector


def _model_state() -> str:
    """
    Describe the detector's load state from cheap in-memory state and one stat call.

    Never takes the load lock, imports the ML stack or reads the checkpoint, so it is safe for liveness probes.

    Returns:
        One of "ready" (loaded), "loading" (a request is loading it now), "error" (the current checkpoint
        failed to load), "not_loaded" (checkpoint present, first detection will load it) or "missing"
        (no checkpoint at the configured path).
    """
    if _detector is not None:
        return "ready"
    if _loading:
        return "loading"
    try:
        stat = _WEIGHTS_PATH.stat()
    except OSError:
        return "missing"
    return "error" if (stat.st_mtime_ns, stat.st_size) == _failed_checkpoint else "not_loaded"


@app.route("/health", methods=["GET"])
def health() -> tuple[Response, int]:
    """
    Report service liveness, the detector's load state and its identity once a request has loaded it.

    Returns:
        HTTP 200 with the detector's state, readiness, checkpoint version and class list. Never loads the model.
    """
    detector = _detector
    return (
        jsonify(
            {
                "status": "ok",
                "model": {
                    "name": _CIRCUIT_MODEL_NAME,
                    "state": _model_state(),
                    "ready": detector is not None,
                    "version": detector.version if detector else None,
                    "classes": list(detector.class_names) if detector else [],
                },
            }
        ),
        200,
    )


@app.route("/detect_gates", methods=["POST"])
@require_auth
def detect_gates() -> tuple:
    """
    Run gate detection on an uploaded circuit image via Roboflow cloud inference.

    Returns:
        JSON with a 'detections' list on success, or an 'error' key on failure.
    Raises:
        400: When no image file is included in the request.
        500: When inference or file I/O fails.
    """
    if "image" not in request.files:
        return jsonify({"error": "No image provided"}), 400

    image_file = request.files["image"]
    temp_path: Path | None = None

    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=".jpg") as tmp:
            image_file.save(tmp.name)
            temp_path = Path(tmp.name)

        result = _CLIENT.infer(str(temp_path), model_id=MODEL_ID)
        return jsonify(result), 200

    except (OSError, ValueError, RuntimeError) as exc:
        return jsonify({"error": str(exc)}), 500

    finally:
        if temp_path is not None and temp_path.exists():
            temp_path.unlink()


@app.route("/detect_circuit", methods=["POST"])
@app.route("/api/detect-circuit", methods=["POST"])
@require_auth
def detect_circuit() -> tuple[Response, int]:
    """
    Run the full local pipeline: detection → net tracing → net graph → JSON export.

    Returns:
        JSON in the exporter's schema_version 2 (components with pins, nets, edges, plus the legacy
        'connections' list) on success, 503 while model weights are unavailable,
        or an 'error' key on failure.
    Raises:
        400: When no image file is included in the request.
        500: When any pipeline stage fails.
    """
    detector = _get_detector()
    if detector is None:
        return (
            jsonify(
                {
                    "status": "pipeline_not_ready",
                    "message": "Circuit detector weights are missing or could not be loaded. Set MODEL_WEIGHTS_PATH to a readable DigiSim .pt checkpoint.",
                }
            ),
            503,
        )

    if "image" not in request.files:
        return jsonify({"error": "No image provided"}), 400

    image_file = request.files["image"]
    temp_path: Path | None = None

    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=".jpg") as tmp:
            image_file.save(tmp.name)
            temp_path = Path(tmp.name)

        detections = detector.detect(temp_path)
        image = cv2.imread(str(temp_path))
        if image is None:
            return jsonify({"error": "Could not decode the uploaded image"}), 400
        trace = NetTracer(ocr=rapidocr_recognizer).trace(image, detections)
        payload = CircuitExporter().export(GraphBuilder().build(trace))
        payload["status"] = "ok"
        payload["detections"] = [
            {
                "class": d.class_name,
                "confidence": round(d.confidence, 3),
                "x": round(d.x, 1),
                "y": round(d.y, 1),
                "width": round(d.width, 1),
                "height": round(d.height, 1),
            }
            for d in detections
        ]
        return jsonify(payload), 200

    except (OSError, ValueError, RuntimeError) as exc:
        return jsonify({"error": str(exc)}), 500

    finally:
        if temp_path is not None and temp_path.exists():
            temp_path.unlink()


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5001))
    app.run(host="0.0.0.0", port=port)
