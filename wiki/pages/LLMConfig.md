# LLMConfig

**Type:** config
**File:** `config/llm-config.json`
**Layer:** Config

## What it does
Declares whether an LLM should participate in analysis. Three providers are pre-wired (Anthropic, OpenAI, Gemini). Default ships with `enabled: false` so the deployment is fully code-based out of the box.

## Key responsibilities
- `enabled` — master on/off switch
- `provider` — which of the three pre-wired providers to use
- `mode` — `augment` (refine fields) vs `replace` (override full result) vs `off`
- Per-provider: endpoint, model, apiKey, maxTokens, extra headers

## Depends on
(none — data file)

## Used by
- [[Config]] — loads and exposes this
- [[LLM]] — reads every field here

## Design rationale
A config-flag-driven LLM layer (rather than a build-time decision) lets the same deployment serve both a free-tier (code-only) and a premium-tier (LLM-augmented) customer by editing one file. It also makes A/B testing trivial.

## Notes
- **Key exposure:** storing a long-lived API key in a browser-fetchable JSON is a known risk. Acceptable for pilots and internal tools; for production, put a thin backend proxy in front and have the front-end call that.
- The LLM prompt built in [[LLM]] `buildPrompt` requires strict JSON output. If you change `mode` semantics, also update the prompt template.
