# LLM

**Type:** module (SIA.LLM)
**File:** `js/llm.js`
**Layer:** Augment

## What it does
Optional augmentation layer that sends the [[Analyzer]] result plus consolidated OCR text to a configured provider (Anthropic, OpenAI, or Gemini) and either refines selected fields (`mode: augment`) or replaces the whole result (`mode: replace`). Only runs when [[LLMConfig]] has `enabled=true` and an `apiKey`.

## Key responsibilities
- `isEnabled(cfg)` — single predicate used by [[app]] to decide whether to call this module
- `buildPrompt(baseResult)` — assembles a strict-JSON prompt with the code-derived result and OCR excerpts
- Provider-specific callers: `callAnthropic`, `callOpenAI`, `callGemini`
- `extractJSON(text)` — robust parser: strips ```json fences, hunts for first/last braces
- `augment(baseResult, cfg)` — orchestrates the call and merges parsed output into `baseResult`

## Depends on
- [[LLMConfig]] — reads provider, endpoint, model, apiKey, mode
- [[Analyzer]] — consumes its output shape

## Used by
- [[app]] — called in `finishSession` after `Analyzer.analyze`

## Design rationale
Two deliberate decisions:
1. **Augment, not own.** The default (`mode: augment`) lets the LLM refine a few fields (shopName, value, notes) while the deterministic numbers stand. This keeps the output defensible.
2. **Never break the main result.** If the fetch throws, `baseResult.llm = { ok: false, error }` is attached and the function still returns `baseResult`. [[app]] swallows the throw anyway as a second safety net.

API keys living in a client-side JSON file is an **intentional tradeoff** for easy static hosting (e.g. Hostinger). For production at scale, route through a lightweight backend proxy instead — see `README.md`.

## Key logic
Augment merge rules:
```
if (parsed.shopName && !base.shopName)        base.shopName = parsed.shopName
if (parsed.estimatedInventoryValueINR)        merge into base.valueEstimate
if (parsed.notes)                             base.llmNotes = parsed.notes
```
Replace mode attaches the parsed object as `base.llmOverride` but still keeps the original `base` alongside — never loses the deterministic trail.

## Notes
- Anthropic's browser call requires the `anthropic-dangerous-direct-browser-access: true` header — already included in [[LLMConfig]].
- Gemini passes its API key via query string, which is fine for short-lived field keys but avoid it with long-lived secrets.
