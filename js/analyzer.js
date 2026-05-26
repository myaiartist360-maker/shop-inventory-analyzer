// Code-first analyzer. Takes the per-image deep analysis from the Detector
// and synthesizes the final result: shop name, shop type, QR details,
// inventory count, estimated value and confidence.
window.SIA = window.SIA || {};

SIA.Analyzer = (function () {

  function norm(s) { return (s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }

  function pickShopType(texts, keywords) {
    const corpus = norm(texts.join(' '));
    const tally = {};
    Object.entries(keywords).forEach(([type, words]) => {
      let hits = 0;
      words.forEach(w => { if (corpus.includes(w)) hits++; });
      if (hits) tally[type] = hits;
    });
    const ranked = Object.entries(tally).sort((a, b) => b[1] - a[1]);
    if (!ranked.length) return { type: 'unknown', confidence: 0.3 };
    const [type, hits] = ranked[0];
    return { type, confidence: Math.min(0.95, 0.45 + hits * 0.15), hits };
  }

  // Pull a plausible shop name: longest uppercase-ish line from the shop_name
  // image, else longest line overall.
  function extractShopName(signageText) {
    if (!signageText) return null;
    const lines = signageText.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (!lines.length) return null;
    const scored = lines.map(l => {
      const letters = l.replace(/[^A-Za-z]/g, '');
      const upper = letters.replace(/[^A-Z]/g, '').length;
      const ratio = letters.length ? upper / letters.length : 0;
      return { line: l, score: l.length + ratio * 20 };
    }).sort((a, b) => b.score - a.score);
    // Clean up common OCR noise.
    let name = scored[0].line
      .replace(/[_|]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (name.length > 60) name = name.slice(0, 60).trim();
    return name || null;
  }

  function parseQRPayload(data) {
    if (!data) return null;
    const out = { raw: data, type: 'unknown' };
    if (/^upi:\/\//i.test(data)) {
      out.type = 'upi';
      const u = new URL(data.replace(/^upi:/i, 'https:'));
      const p = Object.fromEntries(u.searchParams);
      if (p.pa) out.vpa = p.pa;
      if (p.pn) out.payee = decodeURIComponent(p.pn);
      if (p.mc) out.merchantCategory = p.mc;
      if (p.am) out.amount = p.am;
    } else if (/^https?:\/\//i.test(data)) {
      out.type = 'url';
      try { out.host = new URL(data).host; } catch (e) {}
    } else if (/^tel:/i.test(data)) {
      out.type = 'phone';
      out.value = data.replace(/^tel:/i, '');
    } else {
      out.type = 'text';
    }
    return out;
  }

  function estimateInventory(imageResults) {
    const inventoryImages = imageResults.filter(r =>
      r.targetId === 'inventory_wide' || r.targetId === 'inventory_closeup');
    if (!inventoryImages.length) return { totalItems: 0, method: 'none', confidence: 0.2 };

    let maxCounted = 0;
    let densitySum = 0;
    let hasModel = false;
    inventoryImages.forEach(r => {
      if (typeof r.objectCount === 'number' && r.objectCount > 0) {
        hasModel = true;
        maxCounted = Math.max(maxCounted, r.objectCount);
      }
      densitySum += (r.edgeDensity || 0);
    });

    if (hasModel) {
      // Extrapolate: visible count * shelf multiplier based on density,
      // plus any boost learned from past corrections (autoresearch loop).
      const density = densitySum / inventoryImages.length;
      const boost = (SIA.Learn && SIA.Learn.inventoryMultiplierBoost)
        ? SIA.Learn.inventoryMultiplierBoost() : 0;
      const multiplier = 6 + Math.min(14, density * 120) + boost;
      const est = Math.round(maxCounted * multiplier);
      const confidence = Math.min(0.85, 0.5 + Math.min(0.3, maxCounted / 40));
      return { totalItems: est, visible: maxCounted, multiplier: +multiplier.toFixed(1),
               method: 'coco+density', confidence };
    }

    // No model: density-only proxy.
    const density = densitySum / inventoryImages.length;
    const est = Math.round(Math.max(15, density * 1800));
    return { totalItems: est, method: 'density-only', confidence: 0.35 };
  }

  function estimateValue(shopType, totalItems, unitValueTable) {
    const unit = unitValueTable[shopType] || unitValueTable.default || 200;
    const low  = Math.round(totalItems * unit * 0.7);
    const mid  = Math.round(totalItems * unit);
    const high = Math.round(totalItems * unit * 1.4);
    return { low, mid, high, unitValueINR: unit, currency: 'INR' };
  }

  function combineConfidence(parts) {
    // parts = array of {weight, score}
    const total = parts.reduce((s, p) => s + p.weight, 0);
    if (!total) return 0;
    const sum = parts.reduce((s, p) => s + p.weight * p.score, 0);
    return +(sum / total).toFixed(2);
  }

  function buildNarrative(result) {
    const bits = [];
    bits.push(`Shop "${result.shopName || 'Unknown'}" classified as ${result.shopType.type}` +
              ` (confidence ${(result.shopType.confidence * 100).toFixed(0)}%).`);
    if (result.qr && result.qr.type !== 'unknown') {
      bits.push(`QR payment present (${result.qr.type}${result.qr.vpa ? ', VPA ' + result.qr.vpa : ''}).`);
    } else {
      bits.push('QR payment not clearly detected.');
    }
    bits.push(`Estimated ~${result.inventory.totalItems} items across captures.`);
    bits.push(`Estimated inventory value: ₹${result.valueEstimate.low.toLocaleString()}` +
              ` – ₹${result.valueEstimate.high.toLocaleString()}` +
              ` (mid ₹${result.valueEstimate.mid.toLocaleString()}).`);
    return bits.join(' ');
  }

  async function analyze(session, imageResults, targetsConfig) {
    const signageResult = imageResults.find(r => r.targetId === 'shop_name');
    const certResult   = imageResults.find(r => r.targetId === 'certificate');
    const qrResult     = imageResults.find(r => r.targetId === 'qr_machine');

    const allText = imageResults
      .map(r => (r.text && r.text.raw) || '')
      .filter(Boolean);

    const shopName = signageResult && signageResult.text
      ? extractShopName(signageResult.text.raw)
      : null;

    // Apply any learned keyword boosts (autoresearch loop). Falls back to
    // the raw config when SIA.Learn is unavailable.
    const keywords = (SIA.Learn && SIA.Learn.patchedShopTypeKeywords)
      ? SIA.Learn.patchedShopTypeKeywords(targetsConfig)
      : targetsConfig.shopTypeKeywords;
    const shopType = pickShopType(allText, keywords);

    let qr = null;
    if (qrResult && qrResult.qr) qr = parseQRPayload(qrResult.qr.data);
    else {
      // Scan any image for a QR code payload as fallback
      const any = imageResults.find(r => r.qr && r.qr.data);
      if (any) qr = parseQRPayload(any.qr.data);
    }

    const inventory = estimateInventory(imageResults);
    // Apply learned unit-value scaling per shop type.
    const unitTable = (SIA.Learn && SIA.Learn.patchedUnitValueINR)
      ? SIA.Learn.patchedUnitValueINR(targetsConfig)
      : targetsConfig.unitValueINR;
    const valueEstimate = estimateValue(shopType.type, inventory.totalItems, unitTable);

    const confidence = combineConfidence([
      { weight: 2, score: shopName ? 0.8 : 0.3 },
      { weight: 2, score: shopType.confidence },
      { weight: 2, score: qr ? 0.9 : 0.35 },
      { weight: 3, score: inventory.confidence },
      { weight: 1, score: (certResult && certResult.text) ? 0.75 : 0.4 }
    ]);

    const result = {
      applicationId: session.applicationId,
      sessionId: session.sessionId,
      agentName: session.agentName || null,
      timestamp: new Date().toISOString(),
      shopName,
      shopType,
      certificateExtract: certResult && certResult.text ? certResult.text.raw : null,
      qr,
      inventory: {
        totalItems: inventory.totalItems,
        visibleInFrame: inventory.visible || null,
        method: inventory.method,
        confidence: +inventory.confidence.toFixed(2)
      },
      valueEstimate,
      confidence,
      imagesAnalyzed: imageResults.length,
      perImage: imageResults
    };
    result.narrative = buildNarrative(result);
    return result;
  }

  return { analyze, parseQRPayload, extractShopName, pickShopType, estimateInventory, estimateValue };
})();
