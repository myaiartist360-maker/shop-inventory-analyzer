# Detector

**Type:** module (SIA.Detector)
**File:** `js/detector.js`
**Layer:** Detect

## What it does
Two public entry points: `evaluate(target, video)` for the live camera loop and `deepAnalyze(target, dataUrl)` for post-capture analysis. Internally combines lightweight image statistics (edge density, Laplacian-variance sharpness, largest-text-region projection) with three optional libraries: `jsQR`, `Tesseract.js`, and `@tensorflow-models/coco-ssd`.

## Key responsibilities
- Grab a downscaled `ImageData` frame from the video element
- Run whichever detectors are listed on the current target (`text_density`, `largest_text_region`, `document_edge`, `qr_code`, `object_count`)
- Return a unified `{ ok, score, box, meta }` so [[Camera]] doesn't need to know which detector won
- On post-capture `deepAnalyze`: run OCR with Tesseract, decode QR, run COCO-SSD, and return a rich per-image record for [[Analyzer]]

## Depends on
- `jsQR` (CDN, optional)
- `Tesseract.js` (CDN, optional)
- `@tensorflow/tfjs` + `coco-ssd` (CDN, optional)
- [[CaptureTargets]] — reads `detectors`, `minObjects`, `minTextChars` from each target

## Used by
- [[Camera]] — live `evaluate` each frame
- [[app]] — post-capture `deepAnalyze` per image

## Design rationale
Every third-party lib is optional. If a CDN fails to load, the fallback is still useful: edge density becomes a proxy for "busy image" when COCO is missing, and the largest-text-region function works with no external libs. This was deliberate — field agents may be on flaky networks.

## Key logic
`evaluate` scoring formula when running text-based detectors:
```
base = min(1, textRegion.score / 40) * 0.55
     + min(1, sizeFrac * 4)          * 0.25
     + min(1, edgeDensity * 25)      * 0.15
     + (sharp > 35 ? 0.05 : 0)
```
This keeps the score stable between 0 and 1 and biases toward large, dense, in-focus text — matching what a shop signboard or certificate looks like.

For `object_count`:
```
count = COCO predictions length
score = count > 0 ? min(1, count / minObjects) : edgeDensityProxy
ok    = score >= 0.7 && (count >= minObjects || proxy >= 0.7)
```

## Notes
- COCO-SSD `lite_mobilenet_v2` is used (~4 MB) to keep the first-frame wait bearable on mobile.
- `deepAnalyze` re-runs the expensive libs on the *captured full-res* data URL (downscaled to 800 px). That's why live eval uses 480 px (speed) but the final analysis uses 800 px (accuracy).
- `ocrText` silences Tesseract's logger — its default logs are very noisy.
