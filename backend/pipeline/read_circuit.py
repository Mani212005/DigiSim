"""
Module: read_circuit.py
Purpose: The whole photo-to-circuit pipeline in one call: detection -> net tracing -> net graph -> JSON export.
"""

from pathlib import Path

import cv2

from pipeline.circuit_exporter import CircuitExporter
from pipeline.detector import GateDetector
from pipeline.graph_builder import GraphBuilder
from pipeline.label_attach import rapidocr_recognizer
from pipeline.net_tracer import NetTracer


class UnreadableImageError(ValueError):
    """The file is not a picture that can be decoded."""


def read_circuit(detector: GateDetector, image_path: Path) -> dict[str, object]:
    """
    Read the circuit drawn in a picture.

    Args:
        detector: Loaded symbol detector.
        image_path: Picture on disk.
    Returns:
        The exporter's schema_version 2 payload plus "status" and the raw "detections".
    Raises:
        UnreadableImageError: When the file cannot be decoded as a picture.
    """
    image = cv2.imread(str(image_path))
    if image is None:
        raise UnreadableImageError("Could not decode the uploaded image")
    detections = detector.detect(image_path)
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
    return payload
