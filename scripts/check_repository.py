"""
Module: check_repository.py
Purpose: Validate tracked source headers and prevent committing local configuration or model weights.
"""

import ast
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEIGHT_EXTENSIONS = {".pt", ".pth", ".onnx", ".safetensors"}
ENV_TEMPLATES = {".env.example", ".env.sample", ".env.template"}
MARKDOWN_LINK = re.compile(r"\]\(([^)\s#]+)(?:#[^)]*)?\)")


def broken_markdown_links(path: Path) -> list[str]:
    """
    Find relative Markdown links whose target file is missing.

    Args:
        path: Absolute path to a Markdown file.
    Returns:
        The relative link targets that do not exist on disk.
    """
    targets = MARKDOWN_LINK.findall(path.read_text(encoding="utf-8"))
    return [target for target in targets if not re.match(r"^[a-z][a-z0-9+.-]*:", target) and not (path.parent / target).exists()]


def source_header_error(path: Path) -> str | None:
    """
    Check the module header format for a supported source file.

    Args:
        path: Absolute path to a Python or TypeScript file.
    Returns:
        An actionable error for a missing or malformed header, or None.
    """
    source = path.read_text(encoding="utf-8")
    if path.suffix == ".py":
        try:
            docstring = ast.get_docstring(ast.parse(source)) or ""
        except SyntaxError as error:
            return f"invalid Python at line {error.lineno}: {error.msg}"
        if not re.match(rf"Module: {re.escape(path.name)}\nPurpose: \S", docstring):
            return "start the module docstring with its filename and purpose"
    elif not re.match(rf"^/\*\*\n\s*\* @file {re.escape(path.name)}\n\s*\* @description \S", source):
        return "start with a JSDoc header containing @file and @description"
    return None


def main() -> int:
    """
    Check the files in Git's index and report every policy violation.

    Returns:
        Zero when every check passes and one when a violation is found.
    """
    indexed = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, check=True, capture_output=True).stdout
    errors: list[str] = []
    for name in indexed.decode().split("\0"):
        if not name:
            continue
        path = ROOT / name
        basename = path.name.lower()
        if path.suffix.lower() in WEIGHT_EXTENSIONS or name.startswith("backend/model/weights/"):
            errors.append(f"{name}: keep local model weights out of Git")
        if (basename == ".env" or basename.startswith(".env.")) and basename not in ENV_TEMPLATES:
            errors.append(f"{name}: keep local environment configuration out of Git")
        if path.suffix in {".py", ".ts", ".tsx"}:
            error = source_header_error(path)
            if error:
                errors.append(f"{name}: {error}")
        if path.suffix == ".md":
            for target in broken_markdown_links(path):
                errors.append(f"{name}: link target {target} does not exist")
    if errors:
        print("\n".join(errors))
    return int(bool(errors))


if __name__ == "__main__":
    raise SystemExit(main())
