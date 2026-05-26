// Optional LLM augmentation. Runs only when config/llm-config.json has
// enabled=true and a key is present. Called AFTER the code-based analyzer,
// so failure here never breaks the core result.
window.SIA = window.SIA || {};

SIA.LLM = (function () {

  function isEnabled(cfg) {
    if (!cfg || cfg.enabled === false || cfg.mode === 'off') return false;
    const p = cfg.providers && cfg.providers[cfg.provider];
    return !!(p && p.apiKey);
  }

  function buildPrompt(baseResult) {
    const ocrText = (baseResult.perImage || [])
      .map(r => r.text && r.text.raw ? `[${r.targetId}]\n${r.text.raw}` : null)
      .filter(Boolean).join('\n\n');
    return (
      'You are refining a shop inventory analysis. Given the code-derived ' +
      'result and OCR text below, return STRICT JSON with these keys: ' +
      'shopName, shopType, shopTypeConfidence (0-1), ' +
      'qrSummary, estimatedInventoryValueINR {low, mid, high}, ' +
      'notes (array of short strings). No prose outside JSON.\n\n' +
      'Code result:\n' + JSON.stringify({
        shopName: baseResult.shopName,
        shopType: baseResult.shopType,
        qr: baseResult.qr,
        inventory: baseResult.inventory,
        valueEstimate: baseResult.valueEstimate
      }, null, 2) +
      '\n\nOCR text:\n' + (ocrText || '(none)')
    );
  }

  async function callAnthropic(cfg, prompt) {
    const p = cfg.providers.anthropic;
    const res = await fetch(p.endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': p.apiKey,
        ...(p.headers || {})
      },
      body: JSON.stringify({
        model: p.model,
        max_tokens: p.maxTokens || 1024,
        messages: [{ role: 'user', content: prompt }]
      })
    });
    if (!res.ok) throw new Error('Anthropic ' + res.status);
    const j = await res.json();
    const text = (j.content || []).map(c => c.text || '').join('');
    return text;
  }

  async function callOpenAI(cfg, prompt) {
    const p = cfg.providers.openai;
    const res = await fetch(p.endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'authorization': 'Bearer ' + p.apiKey
      },
      body: JSON.stringify({
        model: p.model,
        max_tokens: p.maxTokens || 1024,
        messages: [
          { role: 'system', content: 'Return strict JSON only.' },
          { role: 'user', content: prompt }
        ]
      })
    });
    if (!res.ok) throw new Error('OpenAI ' + res.status);
    const j = await res.json();
    return j.choices && j.choices[0] && j.choices[0].message ? j.choices[0].message.content : '';
  }

  async function callGemini(cfg, prompt) {
    const p = cfg.providers.gemini;
    const url = p.endpoint + '?key=' + encodeURIComponent(p.apiKey);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: p.maxTokens || 1024 }
      })
    });
    if (!res.ok) throw new Error('Gemini ' + res.status);
    const j = await res.json();
    return (((j.candidates || [])[0] || {}).content || {}).parts
      ? j.candidates[0].content.parts.map(pt => pt.text).join('')
      : '';
  }

  function extractJSON(text) {
    if (!text) return null;
    const fence = text.match(/```(?:json)?\s*([\s\S]+?)```/);
    const body = fence ? fence[1] : text;
    const start = body.indexOf('{');
    const end = body.lastIndexOf('}');
    if (start < 0 || end < 0) return null;
    try { return JSON.parse(body.slice(start, end + 1)); } catch (e) { return null; }
  }

  async function augment(baseResult, cfg) {
    if (!isEnabled(cfg)) return baseResult;
    const prompt = buildPrompt(baseResult);
    let raw = '';
    try {
      if (cfg.provider === 'anthropic') raw = await callAnthropic(cfg, prompt);
      else if (cfg.provider === 'openai') raw = await callOpenAI(cfg, prompt);
      else if (cfg.provider === 'gemini') raw = await callGemini(cfg, prompt);
    } catch (e) {
      baseResult.llm = { ok: false, error: e.message };
      return baseResult;
    }
    const parsed = extractJSON(raw);
    baseResult.llm = { ok: !!parsed, provider: cfg.provider, raw, parsed };
    if (parsed && cfg.mode === 'replace') {
      baseResult.llmOverride = parsed;
    } else if (parsed) {
      if (parsed.shopName && !baseResult.shopName) baseResult.shopName = parsed.shopName;
      if (parsed.estimatedInventoryValueINR) {
        baseResult.valueEstimate = {
          ...baseResult.valueEstimate,
          ...parsed.estimatedInventoryValueINR
        };
      }
      if (parsed.notes) baseResult.llmNotes = parsed.notes;
    }
    return baseResult;
  }

  return { augment, isEnabled };
})();
