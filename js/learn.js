// Autoresearch-style improvement loop for the analyzer.
//
// Mirrors the karpathy/autoresearch shape:
//   - Single artifact under edit:  learnings.json (analog of train.py)
//   - Clear metric:                agreement score with user corrections
//                                  (analog of val_bpb — lower is better)
//   - Fixed-budget iteration:      N candidate mutations per experiment
//   - Keep-or-discard rule:        only commit if new score < current score
//   - Experiment log:              every iteration appended to log
//   - Instructions in markdown:    config/improvement-program.md describes
//                                  the allowed mutation rules
//
// Everything lives in localStorage so the static-host deployment works.
window.SIA = window.SIA || {};

SIA.Learn = (function () {
  const LS_LEARNINGS = 'sia-learnings-v1';
  const LS_HISTORY   = 'sia-corrections-v1';
  const LS_LOG       = 'sia-experiment-log-v1';
  const BUDGET       = 16;   // candidate mutations per experiment

  // ---------- Storage helpers ----------
  function load(key, def) {
    try { return JSON.parse(localStorage.getItem(key)) || def; }
    catch (e) { return def; }
  }
  function save(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  // ---------- Public state ----------
  function learnings() {
    return load(LS_LEARNINGS, {
      version: 1,
      shopTypeKeywordBoost: {},     // { type: [extraKeyword, ...] }
      unitValueScale: {},           // { type: factor (multiplicative) }
      inventoryMultiplierBoost: 0,  // additive  (default formula: 6 + min(14, density*120))
      shopNameStripPatterns: []     // regex strings to strip from OCR shop name
    });
  }
  function corrections() { return load(LS_HISTORY, []); }
  function experimentLog() { return load(LS_LOG, []); }

  // ---------- Recording a correction ----------
  // `original` is the full analyzer result JSON. `correction` has only the
  // fields the user changed plus a `rating` 1-5.
  function recordCorrection(original, correction) {
    // Pull the OCR text + analyzer inputs we'll need at replay time.
    const ocrAll = (original.perImage || [])
      .map(r => (r.text && r.text.raw) || '')
      .filter(Boolean)
      .join('\n');
    const entry = {
      ts: new Date().toISOString(),
      applicationId: original.applicationId,
      sessionId: original.sessionId,
      original: {
        shopName: original.shopName,
        shopType: original.shopType ? original.shopType.type : null,
        totalItems: original.inventory ? original.inventory.totalItems : 0,
        visibleInFrame: original.inventory ? original.inventory.visibleInFrame || 0 : 0,
        unitValueINR: original.valueEstimate ? original.valueEstimate.unitValueINR : 0,
        qrVpa: original.qr ? original.qr.vpa || null : null,
        ocrText: ocrAll
      },
      corrected: {
        shopName: correction.shopName || null,
        shopType: correction.shopType || null,
        totalItems: Number.isFinite(correction.totalItems) ? correction.totalItems : null,
        unitValueINR: Number.isFinite(correction.unitValueINR) ? correction.unitValueINR : null,
        qrVpa: correction.qrVpa || null,
        notes: correction.notes || ''
      },
      rating: correction.rating || null
    };
    const hist = corrections();
    hist.push(entry);
    save(LS_HISTORY, hist);
    return entry;
  }

  // ---------- Replay & scoring ----------
  // Re-predict each historical correction using a candidate `learnings` blob,
  // compute the agreement error (lower = better).
  function predictWithLearnings(L, c, targetsConfig) {
    // shopType: keyword tally on ocrText, with boosted keywords from L.
    const text = (c.original.ocrText || '').toLowerCase();
    const base = targetsConfig.shopTypeKeywords;
    const tally = {};
    Object.entries(base).forEach(([type, words]) => {
      const extra = (L.shopTypeKeywordBoost[type] || []);
      const set = words.concat(extra);
      let hits = 0;
      set.forEach(w => { if (text.includes(w.toLowerCase())) hits++; });
      if (hits) tally[type] = hits;
    });
    const ranked = Object.entries(tally).sort((a, b) => b[1] - a[1]);
    const shopType = ranked.length ? ranked[0][0] : c.original.shopType;

    // totalItems: replay with the boosted multiplier.
    const baseMul = 12;
    const mul = baseMul + (L.inventoryMultiplierBoost || 0);
    const visible = c.original.visibleInFrame || 0;
    const totalItems = visible > 0
      ? Math.round(visible * mul)
      : c.original.totalItems;

    // unitValueINR: base table * scale per shopType.
    const scale = (L.unitValueScale[shopType] || 1);
    const baseUnit = targetsConfig.unitValueINR[shopType] ||
                     targetsConfig.unitValueINR.default || 200;
    const unitValueINR = Math.round(baseUnit * scale);

    return { shopType, totalItems, unitValueINR };
  }

  function score(L, hist, targetsConfig) {
    if (!hist.length) return 0;
    let total = 0;
    hist.forEach(c => {
      const pred = predictWithLearnings(L, c, targetsConfig);
      // shopType: 0 if match, 1 if wrong
      if (c.corrected.shopType) {
        total += pred.shopType === c.corrected.shopType ? 0 : 1;
      }
      // totalItems: relative error capped at 1
      if (Number.isFinite(c.corrected.totalItems) && c.corrected.totalItems > 0) {
        const err = Math.abs(pred.totalItems - c.corrected.totalItems) / c.corrected.totalItems;
        total += Math.min(1, err);
      }
      // unitValueINR: relative error capped at 1
      if (Number.isFinite(c.corrected.unitValueINR) && c.corrected.unitValueINR > 0) {
        const err = Math.abs(pred.unitValueINR - c.corrected.unitValueINR) / c.corrected.unitValueINR;
        total += Math.min(1, err);
      }
    });
    return +(total / hist.length).toFixed(4);
  }

  // ---------- Mutation proposers ----------
  // Each proposer returns a deep-cloned candidate learnings.
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function proposeKeywordAddition(L, hist, targetsConfig) {
    // Find a correction where shopType was wrong. Mine candidate keywords
    // from its OCR text (tokens not already in the base keyword set for
    // the corrected type) and add the best-scoring one.
    const wrong = hist.filter(c => c.corrected.shopType &&
                                   c.corrected.shopType !== c.original.shopType);
    if (!wrong.length) return null;
    const pick = wrong[Math.floor(Math.random() * wrong.length)];
    const corrType = pick.corrected.shopType;
    const known = new Set((targetsConfig.shopTypeKeywords[corrType] || [])
      .concat(L.shopTypeKeywordBoost[corrType] || []));
    const tokens = (pick.original.ocrText || '')
      .toLowerCase()
      .replace(/[^a-z\s]/g, ' ')
      .split(/\s+/)
      .filter(t => t.length >= 4 && !known.has(t));
    if (!tokens.length) return null;
    const token = tokens[Math.floor(Math.random() * tokens.length)];
    const next = clone(L);
    next.shopTypeKeywordBoost[corrType] = (next.shopTypeKeywordBoost[corrType] || []).concat(token);
    return { L: next, change: `add keyword "${token}" → ${corrType}` };
  }

  function proposeUnitValueTweak(L, hist) {
    const wrong = hist.filter(c => Number.isFinite(c.corrected.unitValueINR) &&
                                   c.corrected.unitValueINR > 0);
    if (!wrong.length) return null;
    const pick = wrong[Math.floor(Math.random() * wrong.length)];
    const type = pick.corrected.shopType || pick.original.shopType;
    const next = clone(L);
    const cur = next.unitValueScale[type] || 1;
    const ratio = pick.corrected.unitValueINR / (pick.original.unitValueINR || 1);
    // Move halfway toward the corrected ratio
    const candidate = +(cur * (1 + (ratio - 1) * 0.5)).toFixed(3);
    next.unitValueScale[type] = Math.max(0.2, Math.min(5, candidate));
    return { L: next, change: `unit value scale[${type}] -> ${next.unitValueScale[type]}` };
  }

  function proposeMultiplierTweak(L) {
    const next = clone(L);
    const delta = Math.round((Math.random() - 0.5) * 6);  // ±3
    next.inventoryMultiplierBoost = (next.inventoryMultiplierBoost || 0) + delta;
    next.inventoryMultiplierBoost = Math.max(-6, Math.min(10, next.inventoryMultiplierBoost));
    return { L: next, change: `inventory multiplier boost -> ${next.inventoryMultiplierBoost}` };
  }

  // ---------- Run one experiment ----------
  // Generates BUDGET candidate mutations, scores each, keeps the best
  // candidate IFF it strictly improves the metric. Appends an entry to the
  // experiment log either way.
  function runExperiment(targetsConfig) {
    const hist = corrections();
    if (!hist.length) {
      return { ok: false, reason: 'No corrections collected yet.' };
    }
    const cur = learnings();
    const baseScore = score(cur, hist, targetsConfig);
    let bestChange = null;
    let bestScore = baseScore;
    let bestL = cur;
    const tried = [];
    for (let i = 0; i < BUDGET; i++) {
      const which = i % 3;
      let proposal = null;
      if (which === 0) proposal = proposeKeywordAddition(cur, hist, targetsConfig);
      else if (which === 1) proposal = proposeUnitValueTweak(cur, hist);
      else proposal = proposeMultiplierTweak(cur);
      if (!proposal) continue;
      const s = score(proposal.L, hist, targetsConfig);
      tried.push({ change: proposal.change, score: s });
      if (s < bestScore) {
        bestScore = s;
        bestChange = proposal.change;
        bestL = proposal.L;
      }
    }
    const accepted = bestChange != null && bestScore < baseScore;
    if (accepted) save(LS_LEARNINGS, bestL);

    const logEntry = {
      ts: new Date().toISOString(),
      corpusSize: hist.length,
      baseScore,
      bestScore: accepted ? bestScore : baseScore,
      accepted,
      acceptedChange: accepted ? bestChange : null,
      candidatesTried: tried.length,
      bestRejected: !accepted && tried.length
        ? tried.sort((a, b) => a.score - b.score)[0]
        : null
    };
    const log = experimentLog();
    log.push(logEntry);
    save(LS_LOG, log);
    return { ok: true, ...logEntry };
  }

  // ---------- Helpers used by Analyzer ----------
  // Returns a *patched* shopTypeKeywords table that the Analyzer can use.
  function patchedShopTypeKeywords(targetsConfig) {
    const L = learnings();
    const out = JSON.parse(JSON.stringify(targetsConfig.shopTypeKeywords));
    Object.entries(L.shopTypeKeywordBoost || {}).forEach(([type, words]) => {
      out[type] = (out[type] || []).concat(words);
    });
    return out;
  }
  // Returns a *patched* unitValueINR table.
  function patchedUnitValueINR(targetsConfig) {
    const L = learnings();
    const out = {};
    Object.entries(targetsConfig.unitValueINR).forEach(([type, v]) => {
      const scale = L.unitValueScale[type] || 1;
      out[type] = Math.round(v * scale);
    });
    return out;
  }
  function inventoryMultiplierBoost() {
    return (learnings().inventoryMultiplierBoost || 0);
  }

  function resetAll() {
    [LS_LEARNINGS, LS_HISTORY, LS_LOG].forEach(k => localStorage.removeItem(k));
  }

  return {
    recordCorrection, runExperiment,
    learnings, corrections, experimentLog,
    patchedShopTypeKeywords, patchedUnitValueINR, inventoryMultiplierBoost,
    resetAll, BUDGET
  };
})();
