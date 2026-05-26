# Shop Inventory Analyzer

Mobile-first browser app for field agents: capture a shop's signage, certificate, QR machine, and inventory; get a structured analysis of shop name, type, QR details, total items, estimated value and confidence.

- **Zero build step.** Plain HTML/CSS/JS. Drop onto any static host.
- **Code-first analysis.** Deterministic numbers — OCR, QR decode, object detection.
- **Optional LLM augmentation.** Flip one flag in `config/llm-config.json`.
- **Runs in the browser.** No server needed except to serve files over HTTPS.

## Quick start (local)

```bash
# Python 3 one-liner — serve over HTTP on port 8000
cd shop-inventory-analyzer
python -m http.server 8000

# Open on your phone's browser (same Wi-Fi):
#   http://<your-computer-ip>:8000
```

**Camera requires HTTPS or localhost.** For device testing, use:
- `ngrok http 8000` to get an HTTPS URL, or
- Chrome DevTools → remote debugging → forward port

## Deploy to Hostinger

1. Zip the project root (include `.htaccess`, `index.html`, `css/`, `js/`, `config/`, `wiki/` optional).
2. In Hostinger hPanel → **File Manager** → `public_html/`.
3. Upload and extract the zip.
4. Ensure your domain has SSL enabled (Hostinger → SSL → Install).
5. Visit `https://yourdomain.com/`. `.htaccess` forces HTTPS.

### Subdirectory deploy
Drop the project into `public_html/shops/` and access at `https://yourdomain.com/shops/`. No path changes needed — all asset paths are relative.

## Configuration

### `config/capture-targets.json`
Master workflow. Add / remove / reorder capture targets. Each target:
```json
{
  "id": "shop_name",
  "label": "Shop Name / Signboard",
  "prompt": "Point camera at the shop name signboard.",
  "hint": "Frame the whole signboard in view.",
  "detectors": ["text_density", "largest_text_region"],
  "minTextChars": 4,
  "required": true
}
```
Supported `detectors`: `text_density`, `largest_text_region`, `document_edge`, `qr_code`, `object_count`.

Also tune:
- `autoCaptureThreshold` (default 0.72)
- `holdMs` (default 900)
- `shopTypeKeywords` — maps keywords → shop type
- `unitValueINR` — avg item cost per shop type for value estimation

### `config/llm-config.json`
Default: `enabled: false` (code-only analysis). To turn on:
```json
{
  "enabled": true,
  "provider": "anthropic",
  "mode": "augment",
  "providers": {
    "anthropic": {
      "model": "claude-opus-4-7",
      "apiKey": "sk-ant-...",
      ...
    }
  }
}
```
**Security note:** API keys in a browser-fetched JSON are readable by anyone with the URL. Acceptable for pilots / internal tools. For production, front the LLM call with a lightweight backend proxy.

Modes:
- `augment` — LLM refines specific fields (shop name, value estimate, notes)
- `replace` — LLM produces full JSON alongside the deterministic result
- `off` — equivalent to `enabled: false`

## How auto-capture works

1. Camera opens on the rear lens (`facingMode: environment`).
2. For each target, `detector.evaluate()` runs every animation frame on a 480 px downscaled frame.
3. Score ≥ threshold + stable for `holdMs` → flash + JPEG snap → advance to next target.
4. Manual capture button and skip button are always available.
5. After the last target, every captured image is re-analyzed at 800 px with Tesseract OCR + COCO-SSD + jsQR.

## Output

Results screen has four tabs:
- **Summary** — stats grid + narrative paragraph
- **Details** — per-section reasoning
- **Images** — all captures with tag
- **JSON** — full structured output, with Copy and Download buttons

Example JSON:
```json
{
  "applicationId": "APP-2026-001234",
  "sessionId": "SID-...",
  "shopName": "SHARMA GENERAL STORE",
  "shopType": { "type": "grocery", "confidence": 0.75, "hits": 2 },
  "qr": { "type": "upi", "vpa": "sharma@okhdfc", "payee": "Sharma Stores" },
  "inventory": { "totalItems": 184, "visibleInFrame": 12, "method": "coco+density", "confidence": 0.72 },
  "valueEstimate": { "low": 15456, "mid": 22080, "high": 30912, "unitValueINR": 120, "currency": "INR" },
  "confidence": 0.74,
  "narrative": "Shop \"SHARMA GENERAL STORE\" classified as grocery ...",
  "perImage": [ ... ]
}
```

## Project structure

```
shop-inventory-analyzer/
├── index.html              Entry point
├── .htaccess               Apache / Hostinger config (HTTPS, permissions)
├── css/style.css           Mobile-first theme
├── js/
│   ├── config.js           Loads JSON configs
│   ├── detector.js         Image-stat + OCR + QR + COCO detection
│   ├── camera.js           Video stream + auto-capture loop
│   ├── analyzer.js         Deterministic result synthesis
│   ├── llm.js              Optional LLM augmentation
│   ├── ui.js               Screen / tab / result rendering
│   └── app.js              Top-level controller
├── config/
│   ├── capture-targets.json  Master workflow
│   └── llm-config.json       Optional LLM settings
└── wiki/                   Generated architecture wiki + graph.html
```

## Architecture wiki

Open `wiki/graph.html` in a browser for an interactive codebase graph, or browse:
- `wiki/index.md` — catalog by layer
- `wiki/_overview.md` — layer map, god nodes, suggested questions
- `wiki/pages/*.md` — per-module pages with `[[wikilinks]]`

## Browser support

- **iOS Safari 14.5+** — works; Safari may require user tap before starting camera (handled via consent button).
- **Android Chrome 90+** — works.
- **Desktop Chrome/Firefox/Safari** — works with webcam; COCO-SSD may take 5–10 s to load first time.

## Privacy

- All captures and analysis happen in the browser.
- Nothing is uploaded unless you explicitly enable the LLM layer.
- Downloaded JSON is the only export — no telemetry.

## Troubleshooting

| Symptom | Fix |
|---|---|
| "Camera error" on consent | Enable HTTPS; check site permissions for camera |
| Auto-capture never fires | Lower `autoCaptureThreshold` (e.g. 0.65); improve lighting |
| Blank COCO results | Check network — tfjs + coco-ssd load from jsdelivr; CDN block breaks object detection but app still works via density fallback |
| OCR gibberish | Hold phone steady; avoid glare; re-capture |
