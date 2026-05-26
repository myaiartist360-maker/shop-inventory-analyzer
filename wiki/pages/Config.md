# Config

**Type:** module (SIA.Config)
**File:** `js/config.js`
**Layer:** Config

## What it does
Tiny loader that `fetch`es both `config/capture-targets.json` and `config/llm-config.json` with a cache-busting timestamp, and exposes them as `SIA.Config.targets` / `SIA.Config.llm` getters.

## Key responsibilities
- Fetch both JSON configs in parallel
- Disable HTTP caching so redeploys pick up immediately
- Gracefully default `llm` to `{ enabled: false }` if its file is missing

## Depends on
- [[CaptureTargets]] — the JSON file being loaded
- [[LLMConfig]] — the JSON file being loaded

## Used by
- [[app]] — called once on DOMContentLoaded

## Design rationale
Loading config from JSON at runtime (rather than bundling it into JS) means operators can edit capture targets or rotate LLM keys by replacing a file on the server — no redeploy of HTML/JS required. The `?v=timestamp` query string defeats aggressive browser/CDN caching.

## Notes
- If the network fails entirely, the app becomes unusable — no offline fallback exists (by design, since the config defines the workflow).
