# UI

**Type:** module (SIA.UI)
**File:** `js/ui.js`
**Layer:** UI

## What it does
Pure presentation helpers — no business logic. Switches visible screens by toggling a `.active` class, updates the camera-screen prompt / hint / progress pill, pushes processing-screen status + bar, renders the results screen (stats grid, details, image tiles, JSON), and wires tab switching.

## Key responsibilities
- `showScreen(name)` — single source of truth for screen visibility
- `setTargetPrompt(target, index, total)` — updates top pill + instruction text during capture
- `setProcessing(status, pct)` — drives the progress bar
- `renderResults(result, captures)` — populates the four tabs (Summary / Details / Images / JSON)
- `wireTabs()` — toggles `.active` class on tab + panel elements

## Depends on
- [[index.html]] — the element IDs this module reads/writes

## Used by
- [[app]] — the only caller

## Design rationale
Everything HTML-escaping-related goes through `escapeHtml` — untrusted strings (OCR extract, QR raw payload, shop name) can legally contain `<` / `>` / `&`. Not escaping them would be an XSS risk when the result is rendered on a shared device.

## Notes
- The module deliberately reads data *out* of the DOM nowhere — [[app]] owns state.
- `detail(title, text)` keeps `white-space: pre-wrap` for multi-line OCR excerpts to render correctly.
