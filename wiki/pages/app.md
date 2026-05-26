# app

**Type:** module (controller)
**File:** `js/app.js`
**Layer:** Control

## What it does
Top-level orchestrator. Owns the session state object, wires DOM events on every screen, drives the capture loop by advancing through [[CaptureTargets]], and runs the finish-session pipeline that produces the final result.

## Key responsibilities
- Build `state.session` on start (applicationId, sessionId, agent, startedAt)
- Wire session / consent / camera / results screens
- Start [[Camera]] with the target list and a capture callback
- Walk `state.targetIndex` through targets; advance on capture or skip
- On finish: call [[Detector]] `deepAnalyze` per capture, then [[Analyzer]] `analyze`, then optionally [[LLM]] `augment`, then [[UI]] `renderResults`

## Depends on
- [[Config]] — loads capture targets and LLM config at startup
- [[Camera]] — starts / stops camera, sets target
- [[Detector]] — post-capture deep analysis per image
- [[Analyzer]] — synthesizes the final JSON result
- [[LLM]] — optional augmentation
- [[UI]] — screen transitions and rendering
- [[CaptureTargets]] — the list of capture targets to walk

## Used by
- [[index.html]] — included as a deferred script

## Design rationale
Keeping a single controller avoids scattering session state across modules. Every module except [[app]] is stateless or self-contained — they receive inputs and return outputs. That makes it easy to swap any one of them (e.g. replace [[Analyzer]] with an LLM-only version) without rewriting the control flow.

## Key logic
`finishSession()` is the critical path:
1. Stop [[Camera]]
2. Show processing screen with progress bar
3. Loop captures, calling `Detector.deepAnalyze` and appending to `imageResults` — each iteration bumps progress from 5% → 75%
4. Call `Analyzer.analyze(session, imageResults, targetsConfig)` — bumps to 78%
5. If `LLM.isEnabled(cfg)`, await `LLM.augment(result, cfg)` (failures swallowed) — bumps to 88%
6. Call `UI.renderResults(result, captures)` and switch to the results screen

## Notes
- The `alert()` on camera failure is a UX stopgap — a toast component would be nicer.
- `state` is a plain object, not a framework store. Deliberate: no dependencies.
