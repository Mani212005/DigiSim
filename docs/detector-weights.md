# Detector weights for the Python backend

Only for working on photo detection. The site does not run this backend: see
[step 2](photo-recognition-plan.md).

Use the private T7 **Run A, stage B** YOLOv8s checkpoint for this setup.
The owner can provide `kaggle_out/run_a/stage_b/best.pt` from the T7 training
artifacts. It has 14 Tier A classes and scored 0.722 micro F1 on the frozen real
test set. Use a staging deployment for evaluation while the quality gates are
open. Public release of the checkpoint or its ONNX export is an owner
decision. [T7 results](https://github.com/Mani212005/DigiSim/blob/474aabc07827dc2c0eadf07ff78166e5c112ed0a/agent_docs/ml-pipeline.md#t7-results-2026-11-18-phase-2-gate-not-met)

- `/detect_gates` works immediately - it uses Roboflow cloud inference and
  only needs `ROBOFLOW_API_KEY`.
- The physical-board proposer loads `yoloe-11s-seg-pf.pt` by default. Set
  `PROPOSER_WEIGHTS` to point to a different proposer checkpoint.

From a fresh clone with `uv` installed, run these two steps at the repository root.
Set `T7_CHECKPOINT` to the path to the downloaded checkpoint.

1. Verify the checkpoint and copy it to the default local path.

   ```sh
   printf '%s  %s\n' '79b3690b78b57112e694fab09bcfdaf817c5e6edb392d518f97ee72da10154b9' "$T7_CHECKPOINT" | sha256sum -c - &&
     install -Dm644 "$T7_CHECKPOINT" backend/model/weights/best.pt
   ```

2. Start the backend. `uv` installs the locked dependencies on the first run.

   ```sh
   uv run --project backend --frozen python backend/app.py
   ```

`GET /health` returns HTTP 200 and `status: "ok"` for the API. It never
loads the model or reads the checkpoint. The first authenticated
`POST /detect_circuit` loads the detector once per worker. After that, the
`model` object reports the detector name (`digisim-circuit`), a `state`, a
`ready` flag, the version (`sha256:` followed by the checkpoint digest), and
`classes` in the checkpoint's class-ID order. `state` is one of `missing` (no
checkpoint at `MODEL_WEIGHTS_PATH`), `not_loaded` (checkpoint present, the first
detection will load it), `loading` (a request is loading it now), `ready`, or
`error` (the current checkpoint failed to load). `ready` is `true` only in the
`ready` state; in every other state `version` is `null` and `classes` is empty.
A checkpoint that fails to load is logged once and not retried until the file
changes. Authenticated
`POST /detect_circuit` returns HTTP 503 with `status: "pipeline_not_ready"`
and checkpoint setup instructions while the detector is unavailable.

## Smoke check

From the repository root, run this with `curl`, `jq`, and `BASE_URL` set to
`http://localhost:5001`. Use a guest session to exercise the same authenticated API as an
image upload in the app. The upload comes first because it loads the detector
that `/health` then reports.

```bash
(
  set -euo pipefail
  cookies=$(mktemp)
  trap 'rm -f "$cookies"' EXIT
  curl -fsS -c "$cookies" -X POST "$BASE_URL/auth/guest" >/dev/null
  curl -fsS -b "$cookies" -F "image=@Sampleimages/first_image.jpg" "$BASE_URL/detect_circuit" |
    jq -e '.status == "ok" and .schema_version == 2 and (.detections | length > 0)'
  curl -fsS "$BASE_URL/health" |
    jq -e '.status == "ok" and .model.name == "digisim-circuit" and .model.state == "ready" and .model.ready and
      .model.version == "sha256:79b3690b78b57112e694fab09bcfdaf817c5e6edb392d518f97ee72da10154b9" and
      (.model.classes | length == 14)'
)
```

Expect HTTP 200 from each request and `true` from both checks.

## Browser ONNX export

Export the same checkpoint with a fixed 640 × 640 input and raw YOLO
output. The browser's WASM detector expects `images` with shape
`[1, 3, 640, 640]` and 18 output channels (4 box coordinates plus 14
class scores). Run this from the repository root after local setup.

```sh
(
  set -eu
  export_dir=$(mktemp -d)
  trap 'rm -rf "$export_dir"' EXIT
  cp backend/model/weights/best.pt "$export_dir/digisim-circuit.pt"
  uv run --project backend --frozen yolo export model="$export_dir/digisim-circuit.pt" \
    format=onnx imgsz=640 batch=1 opset=17 dynamic=False nms=False simplify=True device=cpu
  install -Dm644 "$export_dir/digisim-circuit.onnx" frontend/public/models/digisim-circuit.onnx
)
```

The local frontend serves this gitignored file at
`/models/digisim-circuit.onnx`. Frontend builds that include the file make it
downloadable by anyone who can access the app, so keep it in private builds
until the owner approves distribution.
