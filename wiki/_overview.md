# Architecture Overview

## What this system does
Shop Inventory Analyzer is a static, mobile-first web app that walks a field agent through capturing a shop's key evidence (signage, certificate, QR/payment machine, inventory shots) and then synthesizes a structured analysis — shop name, shop type, QR payment details, total items, estimated inventory value and confidence.

The entire pipeline runs **in the browser**. TensorFlow.js + COCO-SSD count objects, Tesseract.js extracts OCR text, jsQR decodes QR codes. The analyzer combines these signals using deterministic code. An LLM layer is **optional** — enabled only when `config/llm-config.json` is switched on — and augments (or replaces) the code-derived result.

## Layer map
| Layer  | Components                              | Role                                              |
|--------|-----------------------------------------|---------------------------------------------------|
| UI     | [[index.html]], [[UI]], [[style.css]]   | Screen shell, tabs, result rendering              |
| Control| [[app]]                                 | Session state, wiring between modules             |
| Config | [[Config]], [[CaptureTargets]], [[LLMConfig]] | Runtime-loaded master rules and LLM settings |
| Capture| [[Camera]], [[AutoCapture]]             | Video stream, green-box overlay, capture trigger  |
| Detect | [[Detector]]                            | Per-frame object / text / QR evaluation           |
| Analyze| [[Analyzer]]                            | Deterministic synthesis to final JSON             |
| Augment| [[LLM]]                                 | Optional LLM refinement                           |

## God nodes
- [[app]] — the single orchestrator; every module is wired through here
- [[Detector]] — touched by [[Camera]] (live evaluation) and [[app]] (post-capture deep analysis)
- [[CaptureTargets]] — drives both [[Camera]] (what to prompt) and [[Analyzer]] (shop-type keywords, unit values)

## Surprising connections
- [[Camera]] is completely dumb about *what* a target means — it only consumes `target.detectors` from [[CaptureTargets]]. That keeps [[Camera]] immutable as new target types are added.
- [[Analyzer]] never touches the DOM and never imports image libs at runtime — it only consumes the structured output of [[Detector]]. This makes it trivially unit-testable.
- [[LLM]] is called *after* [[Analyzer]] finishes. Failure never breaks the main result — it only adds an `llm: { ok: false, error }` stub.

## Main data flow
When an agent finishes capturing:

1. [[app]] iterates captures and calls `Detector.deepAnalyze(target, dataUrl)` for each → returns `{ text, qr, objects, sharpness, edgeDensity }`.
2. [[app]] passes the array of per-image results to `Analyzer.analyze(session, results, targetsConfig)`.
3. [[Analyzer]] extracts shop name from the signage OCR, ranks shop type via keyword match across all OCR text, parses the QR payload, extrapolates inventory count from COCO detections × edge-density multiplier, and computes low/mid/high value using the per-type unit value from [[CaptureTargets]].
4. If [[LLMConfig]] is enabled, [[LLM]] augments the result — either refining specific fields (`mode: augment`) or replacing the whole JSON (`mode: replace`).
5. [[UI]] renders stats, details, images, and raw JSON on the results screen.

## Suggested questions
1. How does auto-capture decide a frame is "ready"? *(answer spans [[Camera]], [[Detector]], [[CaptureTargets]])*
2. Why is the analyzer kept separate from the detector? *(answer spans [[Analyzer]], [[Detector]])*
3. What exactly happens if the LLM API call fails? *(answer spans [[LLM]], [[app]])*
4. How would I add a new capture target — say a "owner photo"? *(answer spans [[CaptureTargets]], [[Camera]], [[Analyzer]])*
5. Why does value estimation use multiple ranges instead of a single number? *(answer in [[Analyzer]])*
