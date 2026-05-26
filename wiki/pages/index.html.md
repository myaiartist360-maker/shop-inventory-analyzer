# index.html

**Type:** module (HTML entry)
**File:** `index.html`
**Layer:** UI

## What it does
Single-page shell for the whole app. Declares five stacked `<section class="screen">` elements — session / consent / camera / processing / results — plus script tags that load third-party detectors from CDN and the project's JS modules in order.

## Key responsibilities
- Set the mobile viewport meta (`viewport-fit=cover`, `user-scalable=no`)
- Declare the DOM skeleton for every screen and the result tabs
- Load `jsQR`, `Tesseract.js`, `tfjs`, `coco-ssd` from CDN with `defer`
- Load `config.js`, `detector.js`, `camera.js`, `analyzer.js`, `llm.js`, `ui.js`, `app.js` with `defer`

## Depends on
- [[style.css]] — the only stylesheet
- [[app]] — the boot-time controller
- All project JS modules — scripts are `defer`red so they execute after parse in source order

## Used by
- The browser (entry point)

## Design rationale
Zero build step. No webpack, no Vite, no npm. The whole app is vanilla HTML/CSS/JS so it drops onto any static host including a shared-tier Hostinger account. CDN-loading the heavy ML libs keeps the repository small.

## Notes
- Script order matters: `config.js` must load before `detector.js` (which uses `SIA.Config`), and `app.js` last. `defer` preserves the declared order.
- If a CDN lib fails, the app degrades instead of crashing — [[Detector]] feature-tests each library before using it.
