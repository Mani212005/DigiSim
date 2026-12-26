# Step 2: photo to circuit in the browser

Status: planned. The app says "Not ready yet", and the server answers 503.

## Approach

Run the detector on the visitor's own device. A Worker has neither the memory
nor the CPU time for it, and photos then never leave the device. The code is
already in the repository but not connected: `frontend/src/logic/vision/` and
`frontend/src/components/PhotoToSchematicModal.tsx`.

## Decide first

1. **May the model be public?** Anything the browser downloads is public. The
   checkpoint is private today, and weights trained with Ultralytics are treated
   as AGPL-3.0. This is the owner's decision.
2. **Is it good enough?** It scored 0.72 F1 on real drawings; the goal is 0.95.
   If it ships before that, call it an early version, and always show the
   review step before anything lands on the canvas.

## Build

1. **Split the model.** The ONNX file is about 46 MB and one static file may be
   25 MiB at most. A script splits it into parts under 20 MiB and writes a small
   manifest: version, part names, total size, and a SHA-256 for each part and
   for the whole.
2. **Load it once.** Download only when someone first opens the dialog, and show
   progress. Check each part, join them, check the whole, then keep it in the
   browser's Cache Storage under its version. A failed part is fetched again on
   its own. Old versions are deleted.
3. **Use the small runtime.** Import `onnxruntime-web/wasm`. The default build
   brings a 28 MB file that Cloudflare refuses. Run it in a web worker so the
   canvas stays responsive.
4. **Allow it in `frontend/public/_headers`.** Add `'wasm-unsafe-eval'` to
   `script-src`, `worker-src 'self'`, and `camera=(self)`.
5. **Connect the dialog** to the sidebar entry. Its result replaces the canvas,
   so it must ask first, like the other actions that do.
6. **Remove the 503 routes** and `AI_LIMIT` from the Worker if nothing on the
   server needs them.

## Done when

- The first use works on a mid-range phone and a laptop, with the time measured
  on each. The second use works offline.
- A damaged or missing part gives a clear message, never a wrong circuit.
- The browser gives the same detections as the Python model on the four held-out
  sample images.
