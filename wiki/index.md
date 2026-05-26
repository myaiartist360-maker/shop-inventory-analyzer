# Wiki Index

> Last updated: 2026-04-22 · 12 pages · ingested from `D:/ClaudeCode Projects/shop-inventory-analyzer`

## By layer

### UI
- [[index.html]] — single-page shell with five stacked screens
- [[style.css]] — mobile-first dark theme with safe-area insets
- [[UI]] — screen switching, tab wiring, result rendering

### Control
- [[app]] — top-level controller, owns session state, walks capture targets

### Config
- [[Config]] — loads both JSON configs at runtime
- [[CaptureTargets]] — master file defining targets, thresholds, lookup tables
- [[LLMConfig]] — optional LLM provider / mode / key

### Capture
- [[Camera]] — `getUserMedia` wrapper + green-box overlay + capture trigger
- [[AutoCapture]] — stability check that fires when the score holds for `holdMs`

### Detect
- [[Detector]] — object / text / QR evaluation, live and post-capture

### Analyze
- [[Analyzer]] — deterministic synthesis of the final result JSON

### Augment
- [[LLM]] — optional LLM refinement of the analyzer output

## Sources
| File                              | Wiki pages                     |
|-----------------------------------|--------------------------------|
| `index.html`                      | [[index.html]]                 |
| `css/style.css`                   | [[style.css]]                  |
| `js/config.js`                    | [[Config]]                     |
| `js/camera.js`                    | [[Camera]], [[AutoCapture]]    |
| `js/detector.js`                  | [[Detector]]                   |
| `js/analyzer.js`                  | [[Analyzer]]                   |
| `js/llm.js`                       | [[LLM]]                        |
| `js/ui.js`                        | [[UI]]                         |
| `js/app.js`                       | [[app]]                        |
| `config/capture-targets.json`     | [[CaptureTargets]]             |
| `config/llm-config.json`          | [[LLMConfig]]                  |
