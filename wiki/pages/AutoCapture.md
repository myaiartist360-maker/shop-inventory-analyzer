# AutoCapture

**Type:** concept
**File:** implemented in `js/camera.js` (see [[Camera]])
**Layer:** Capture

## What it does
The stability check that turns "a good frame" into "take the picture now." A frame evaluated by [[Detector]] returns a match score in [0, 1]. AutoCapture fires only when that score has stayed ≥ `autoCaptureThreshold` for `holdMs` continuous milliseconds.

## Key responsibilities
- Reset `lastGoodSince` to 0 on any bad frame
- Stamp `performance.now()` on the first good frame
- Fire capture when `(now - lastGoodSince) >= holdMs`
- Disable further autocapture on the same target by nulling `currentTarget` inside [[Camera]]

## Depends on
- [[Camera]] — owns the `lastGoodSince` state
- [[Detector]] — produces the score per frame
- [[CaptureTargets]] — provides `autoCaptureThreshold` and `holdMs`

## Used by
- [[Camera]] `loop()` — the only caller

## Design rationale
A single-frame threshold triggers too eagerly on brief flickers (sun hitting a signboard, agent's hand moving the phone). A hold window requires the agent to keep the phone still for roughly a second — which dramatically improves OCR and COCO accuracy in the captured image. The agent also gets visual reinforcement via the solid green box while waiting.

## Notes
- The amber dashed box while the score is building up is important UX: without it, the agent can't tell whether they're close to the threshold or far from it.
- `holdMs` defaults to 900 — tuned empirically; tightening below ~600 gives too many bad captures.
