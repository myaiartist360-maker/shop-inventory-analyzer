# Wiki Log

## 2026-04-22 ingest | Initial build

- Source: `D:/ClaudeCode Projects/shop-inventory-analyzer`
- Files read: 9 project files (1 HTML, 1 CSS, 7 JS, 2 JSON config)
- Pages written: 12
- Layers identified: UI, Control, Config, Capture, Detect, Analyze, Augment
- God nodes: [[app]], [[Detector]], [[CaptureTargets]]
- Notes:
  - Every module is deliberately dependency-free at the JS level — loaded via `defer` scripts and communicating through the global `SIA` namespace.
  - Third-party libs (tfjs, coco-ssd, tesseract, jsqr) are CDN-only; the app feature-tests each one before use and degrades gracefully.
  - The LLM layer is config-gated and ships disabled by default.
