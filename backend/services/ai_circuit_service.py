"""
Module: ai_circuit_service.py
Purpose: Multimodal integration using Gemini Vision for photo-to-subcircuit generation.
"""

import base64
import binascii
import json
import os
from typing import Any, Dict

import google.generativeai as genai


class PhotoToPartError(Exception):
    """No part could be read; carries the message for the user and the HTTP status to answer with."""

    def __init__(self, message: str, status: int) -> None:
        """
        Keep the message and status.

        Args:
            message: What went wrong, in words for the user.
            status: HTTP status for the response.
        """
        super().__init__(message)
        self.status = status


def generate_subcircuit_from_photo(image_b64: str, prompt: str = "") -> Dict[str, Any]:
    """
    Generates a subcircuit and component pinout from a board or schematic photo.

    Args:
        image_b64: Base64-encoded image data.
        prompt: Optional user context prompt.

    Returns:
        Structured JSON response containing component pins and subcircuit netlist.

    Raises:
        PhotoToPartError: When the service is not set up, the image is broken or the model gives no usable answer.
    """
    api_key = os.getenv("GEMINI_API_KEY", "")
    if not api_key:
        raise PhotoToPartError("Reading a part from a photo is not set up on this server (GEMINI_API_KEY is missing).", 503)
    try:
        image_bytes = base64.b64decode(image_b64, validate=True)
    except binascii.Error as exc:
        raise PhotoToPartError("The image could not be decoded.", 400) from exc

    genai.configure(api_key=api_key)
    image_parts = [{"mime_type": "image/jpeg", "data": image_bytes}]

    sys_prompt = (
        "You are an expert electronics engineer and EDA tool. Analyze the provided "
        "circuit board or schematic image and synthesize a CustomComponentDefinition JSON.\n"
        "The output must strictly be raw JSON matching this schema:\n"
        "{\n"
        '  "componentName": string,\n'
        '  "category": string,\n'
        '  "confidence": float (0-1),\n'
        '  "unverifiedPins": [string],\n'
        '  "pins": [{ "id": string, "label": string, "type": "INPUT"|"OUTPUT"|"BIDIRECTIONAL", "side": "LEFT"|"RIGHT"|"TOP"|"BOTTOM" }],\n'
        '  "subcircuit": {\n'
        '    "nodes": [{ "id": string, "type": string, "position": {"x": number, "y": number}, "data": {"label": string, "value": number} }],\n'
        '    "edges": [{ "id": string, "source": string, "target": string, "sourceHandle": string, "targetHandle": string }]\n'
        "  }\n"
        "}\n"
        "Only output the JSON object."
    )

    try:
        model = genai.GenerativeModel("gemini-1.5-pro")
        response = model.generate_content([sys_prompt, image_parts[0], prompt])
        text = response.text.strip()
        if text.startswith("```json"):
            text = text[7:]
        if text.endswith("```"):
            text = text[:-3]
        part = json.loads(text)
    except Exception as exc:
        print(f"Gemini API Error: {exc}")
        raise PhotoToPartError("The AI service could not read a part from this photo.", 502) from exc
    if not isinstance(part, dict) or not isinstance(part.get("pins"), list) or not isinstance(part.get("subcircuit"), dict):
        raise PhotoToPartError("The AI service gave an answer that is not a part.", 502)
    return part
