# CaptureTargets

**Type:** config (master file)
**File:** `config/capture-targets.json`
**Layer:** Config

## What it does
The single source of truth for the capture workflow. Each target entry defines a step the agent walks through — the prompt shown on screen, the hint, the detectors to run on live frames, and the threshold-like fields (`minObjects`, `minTextChars`) the detector uses. Also hosts two lookup tables used by [[Analyzer]]: `shopTypeKeywords` and `unitValueINR`.

## Key responsibilities
- Define the ordered target list ([[Camera]] walks it in order via [[app]])
- Define `autoCaptureThreshold` and `holdMs` (consumed by [[Camera]])
- Provide `shopTypeKeywords` lookup (consumed by [[Analyzer]])
- Provide `unitValueINR` per shop type (consumed by [[Analyzer]])

## Depends on
(none — this is a data file)

## Used by
- [[Config]] — loads and exposes this
- [[Camera]] — reads thresholds and the target list
- [[Analyzer]] — reads the lookup tables
- [[Detector]] — reads `detectors`, `minObjects`, `minTextChars` per target

## Design rationale
Keeping the workflow in JSON means non-developers (ops, pilot program owners) can reshape what the app captures — add a new target, change a threshold, extend the shop-type keyword list — without shipping code. The same app serves grocery audits, pharmacy audits, jewellery audits by swapping this file.

## Notes
- Adding a target with a detector that [[Detector]] doesn't know about will silently produce a low score — [[Detector]] is the type registry for detectors.
- `unitValueINR` numbers are rough anchors, not audit-grade. Update them per region / category before production use.
