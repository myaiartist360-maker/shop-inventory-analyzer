# Camera

**Type:** module (SIA.Camera)
**File:** `js/camera.js`
**Layer:** Capture

## What it does
Wraps `getUserMedia` to open the rear camera on mobile, runs a per-frame evaluation loop via [[Detector]], draws a green / amber corner box overlay on a `<canvas>` pinned to the video, and fires capture when the match score stays above `autoCaptureThreshold` for `holdMs` milliseconds.

## Key responsibilities
- Request the rear camera, retry with `video:true` if `facingMode: environment` fails
- Resize the overlay canvas to match the video's rendered size (DPR-aware)
- Drive the detection loop via `requestAnimationFrame`
- Maintain `lastGoodSince` timestamp for stable-match detection
- Draw a labeled box per detected object/text/QR (multiple boxes per frame)
- Drive the centered watermark-style capture-type indicator and the top-left detected-objects pill list
- Snap a JPEG data URL on auto- or manual-capture and pass it to the callback from [[app]]

## Depends on
- [[Detector]] — receives the live frame evaluation
- [[CaptureTargets]] — reads `autoCaptureThreshold` and `holdMs` from this config
- [[AutoCapture]] — the concept described in this page's logic section

## Used by
- [[app]] — calls `Camera.start(targets, cfg, onCapture)`, `setTarget(target)`, `manualCapture()`, `stop()`

## Design rationale
Keeping the loop on `requestAnimationFrame` makes the detection frequency scale with the browser's rendering budget — on a low-end phone it naturally slows down rather than jamming the main thread. The dashed amber box when score < threshold vs. solid green when ≥ threshold is an intentional signal: the agent learns what "good" looks like.

## Key logic
Per animation frame:
```
r = Detector.evaluate(currentTarget, video)     // returns { ok, score, box, meta }
drawOverlay(r)                                  // green if ok, amber dashed otherwise
if (r.ok && r.score >= threshold):
  lastGoodSince ||= performance.now()
  if (now - lastGoodSince >= holdMs): autoCapture(r)
else:
  lastGoodSince = 0
```

`autoCapture` sets `currentTarget = null` to pause detection until [[app]] calls `setTarget` again — this prevents double-firing on the same target.

## Notes
- The overlay coordinates come from the *downscaled* frame the detector sees (480 px wide). `drawOverlay` rescales them to the overlay's own pixel dimensions. Changing the detector's downscale constant without updating this mapping would offset the box.
- `navigator.vibrate(60)` on capture fails silently on iOS — not a bug, iOS simply doesn't expose vibrate to the web.
- Box colors carry meaning: green = COCO-confident object, blue = text region, amber = QR. The amber dashed box is the only "waiting" signal — solid means detected.
- The centered indicator is dimmed (`opacity .35`) when ≥2 boxes are present so the user can see what was found.
