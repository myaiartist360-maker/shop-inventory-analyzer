# Analyzer

**Type:** module (SIA.Analyzer)
**File:** `js/analyzer.js`
**Layer:** Analyze

## What it does
Pure function module. Takes `session`, the array of per-image `deepAnalyze` records from [[Detector]], and the full [[CaptureTargets]] config, and returns the final result JSON — shop name, shop type, QR details, inventory count, value estimate, overall confidence, and a human narrative.

## Key responsibilities
- `extractShopName(signageText)` — rank OCR lines by length × uppercase ratio to pick the most plausible signboard line
- `pickShopType(allOcrText, keywords)` — substring tally against the keyword map in [[CaptureTargets]]
- `parseQRPayload(raw)` — detect `upi://`, `http(s)://`, `tel:` forms and extract VPA / payee / host
- `estimateInventory(imageResults)` — extrapolate visible COCO count by an edge-density multiplier
- `estimateValue(shopType, totalItems, unitValueTable)` — compute low/mid/high range
- `combineConfidence(parts)` — weighted average of component confidences
- `buildNarrative(result)` — short agent-readable summary

## Depends on
- [[CaptureTargets]] — `shopTypeKeywords` and `unitValueINR` tables
- [[Detector]] — consumes its `deepAnalyze` output shape

## Used by
- [[app]] — single call site in `finishSession`

## Design rationale
The analyzer is deterministic and does **no** I/O. Every output is traceable back to its inputs, which is essential when a field agent or auditor asks "why is the estimate ₹85,000?" — you can answer "200 items × ₹120/unit (grocery) × 0.7–1.4 range". An LLM-first approach would make the number harder to defend.

## Key logic
Inventory estimation is the most subjective calculation:
```
visible    = max(objectCount across inventory images)
density    = mean(edgeDensity across inventory images)
multiplier = 6 + min(14, density * 120)        // 6× to 20× range
total      = round(visible * multiplier)
```
Density caps the multiplier so an over-cluttered but small shelf doesn't blow up the estimate. If COCO failed entirely, a density-only fallback produces a rough number with confidence explicitly marked 0.35 so downstream users discount it.

Value estimation wraps the unit value in ±30 / ±40% bounds:
```
low  = items * unit * 0.7
mid  = items * unit
high = items * unit * 1.4
```

Overall confidence is a weighted average (weights: shopName=2, shopType=2, qr=2, inventory=3, cert=1) so inventory quality dominates.

## Notes
- Unit values in [[CaptureTargets]] are INR and represent average item cost. Operators can tune these without touching code.
- The analyzer is an ideal target for unit tests — pure function, JSON in / JSON out.
