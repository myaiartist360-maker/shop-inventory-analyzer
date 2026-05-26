// UI helpers: screen switching, results rendering, tabs.
window.SIA = window.SIA || {};

SIA.UI = (function () {

  function showScreen(name) {
    document.querySelectorAll('.screen').forEach(s => {
      s.classList.toggle('active', s.dataset.screen === name);
    });
    // reset scroll on the now-active screen
    const active = document.querySelector('.screen.active');
    if (active) active.scrollTop = 0;
  }

  // Icon glyph per target id - drives the top pill + brief splash title.
  const TARGET_ICONS = {
    shop_name:         '🏪',
    certificate:       '📜',
    qr_machine:        '📱',
    inventory_wide:    '🏬',
    inventory_closeup: '🔍'
  };

  // Short ALL-CAPS label for the top pill / splash.
  function shortLabel(target) {
    const id = (target.id || '').toUpperCase().replace(/_/g, ' ');
    return id || (target.label || '').toUpperCase();
  }

  let flashTimer = null;
  function flashTitle(target) {
    const el = document.getElementById('camFlashTitle');
    const icon = document.getElementById('camFlashIcon');
    const text = document.getElementById('camFlashText');
    if (!el) return;
    if (icon) icon.textContent = TARGET_ICONS[target.id] || '📷';
    if (text) text.textContent = shortLabel(target);
    // Force re-trigger of the entry animation
    el.classList.remove('show');
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => el.classList.remove('show'), 1200);
  }

  function setTargetPrompt(target, index, total) {
    // Compact top pill
    const pill   = document.getElementById('targetPill');
    const icon   = document.getElementById('targetIcon');
    const label  = document.getElementById('targetLabel');
    const status = document.getElementById('targetStatus');
    if (icon)   icon.textContent   = TARGET_ICONS[target.id] || '📷';
    if (label)  label.textContent  = shortLabel(target);
    if (status) status.textContent = 'Looking…';
    if (pill)   pill.classList.remove('hot');

    document.getElementById('progressPill').textContent = (index + 1) + ' / ' + total;
    document.getElementById('promptText').textContent = target.prompt;
    document.getElementById('hintText').textContent = target.hint || '';

    // Brief splash that fades out
    flashTitle(target);

    const list = document.getElementById('detectedList');
    if (list) list.innerHTML = '';
  }

  function setProcessing(status, pct) {
    document.getElementById('processingStatus').textContent = status;
    document.getElementById('procBar').style.width = Math.max(0, Math.min(100, pct)) + '%';
  }

  function renderResults(result, captures) {
    // sub line
    document.getElementById('resultSessionSub').textContent =
      'App ID: ' + result.applicationId + ' · ' + new Date(result.timestamp).toLocaleString();

    // stats
    const stats = [
      { k: 'Shop Name',    v: result.shopName || '—' },
      { k: 'Shop Type',    v: result.shopType.type + ' (' + Math.round(result.shopType.confidence * 100) + '%)' },
      { k: 'Total Items',  v: result.inventory.totalItems.toLocaleString() },
      { k: 'Value (mid)',  v: '₹' + result.valueEstimate.mid.toLocaleString() },
      { k: 'Value Range',  v: '₹' + result.valueEstimate.low.toLocaleString() + ' – ₹' + result.valueEstimate.high.toLocaleString() },
      { k: 'Overall Conf.', v: Math.round(result.confidence * 100) + '%' }
    ];
    const sg = document.getElementById('statGrid');
    sg.innerHTML = stats.map(s =>
      `<div class="stat"><div class="k">${escapeHtml(s.k)}</div><div class="v">${escapeHtml(String(s.v))}</div></div>`
    ).join('');

    document.getElementById('narrativeText').textContent = result.narrative;

    // details
    const details = [];
    details.push(detail('Shop Name Source',
      result.shopName ? 'Detected from signage OCR.' : 'Could not extract a reliable shop name.'));
    details.push(detail('Shop Type Reasoning',
      'Keyword match across all OCR text. Hits: ' +
      (result.shopType.hits || 0) + '. Confidence ' +
      Math.round(result.shopType.confidence * 100) + '%.'));
    if (result.qr) {
      details.push(detail('QR / Payment', 'Type: ' + result.qr.type +
        (result.qr.vpa ? '\nVPA: ' + result.qr.vpa : '') +
        (result.qr.payee ? '\nPayee: ' + result.qr.payee : '') +
        (result.qr.host ? '\nHost: ' + result.qr.host : '') +
        '\nRaw: ' + result.qr.raw));
    } else {
      details.push(detail('QR / Payment', 'No QR payload decoded.'));
    }
    details.push(detail('Inventory Estimation',
      'Method: ' + result.inventory.method +
      (result.inventory.visibleInFrame ? '\nVisible in frame: ' + result.inventory.visibleInFrame : '') +
      '\nEstimated total: ' + result.inventory.totalItems +
      '\nConfidence: ' + Math.round(result.inventory.confidence * 100) + '%'));
    details.push(detail('Value Estimate',
      'Unit value assumed: ₹' + result.valueEstimate.unitValueINR +
      '\nLow ₹' + result.valueEstimate.low.toLocaleString() +
      ' · Mid ₹' + result.valueEstimate.mid.toLocaleString() +
      ' · High ₹' + result.valueEstimate.high.toLocaleString()));
    if (result.certificateExtract) {
      details.push(detail('Certificate OCR Excerpt',
        result.certificateExtract.slice(0, 600)));
    }
    if (result.llm) {
      details.push(detail('LLM Augmentation',
        result.llm.ok ? 'Provider: ' + result.llm.provider +
          (result.llmNotes ? '\nNotes:\n- ' + result.llmNotes.join('\n- ') : '')
          : 'LLM call failed: ' + (result.llm.error || 'unknown')));
    }
    document.getElementById('detailsList').innerHTML = details.join('');

    // images
    const grid = document.getElementById('imgGrid');
    grid.innerHTML = captures.map(c =>
      `<div class="tile">
         <img src="${c.dataUrl}" alt="${escapeHtml(c.target.id)}" />
         <span class="tag">${escapeHtml(c.target.label)}</span>
       </div>`
    ).join('');

    // json
    document.getElementById('jsonOut').textContent = JSON.stringify(result, null, 2);
  }

  function detail(title, text) {
    return `<div class="detail"><h4>${escapeHtml(title)}</h4><div class="txt" style="white-space:pre-wrap">${escapeHtml(text)}</div></div>`;
  }

  // ------------- Feedback screen rendering -------------
  let pickedRating = null;
  function renderFeedback(result, targetsConfig) {
    pickedRating = null;
    document.querySelectorAll('#ratingRow .rate').forEach(b => b.classList.remove('on'));

    const name = result.shopName || '';
    const stype = result.shopType ? result.shopType.type : '';
    const items = result.inventory ? result.inventory.totalItems : 0;
    const unit  = result.valueEstimate ? result.valueEstimate.unitValueINR : 0;
    const qrVpa = result.qr ? (result.qr.vpa || '') : '';

    document.getElementById('fbShopName').value   = name;
    document.getElementById('fbTotalItems').value = items;
    document.getElementById('fbUnitValue').value  = unit;
    document.getElementById('fbQrVpa').value      = qrVpa;
    document.getElementById('fbNotes').value      = '';

    document.getElementById('fbShopNameOrig').textContent = 'Detected: ' + (name || '(none)');
    document.getElementById('fbShopTypeOrig').textContent = 'Detected: ' + (stype || '(unknown)');
    document.getElementById('fbTotalItemsOrig').textContent = 'Detected: ' + items;
    document.getElementById('fbUnitValueOrig').textContent  = 'Detected: ₹' + unit;
    document.getElementById('fbQrVpaOrig').textContent      = 'Detected: ' + (qrVpa || '(none)');

    // shop-type select - options from targets config
    const sel = document.getElementById('fbShopType');
    const types = Object.keys(targetsConfig.shopTypeKeywords);
    sel.innerHTML = ['unknown'].concat(types).map(t =>
      `<option value="${t}" ${t === stype ? 'selected' : ''}>${escapeHtml(t)}</option>`
    ).join('');

    renderLearnStats();
  }

  function getFeedback() {
    const num = id => {
      const v = parseFloat(document.getElementById(id).value);
      return Number.isFinite(v) ? v : null;
    };
    return {
      rating: pickedRating,
      shopName: document.getElementById('fbShopName').value.trim() || null,
      shopType: document.getElementById('fbShopType').value || null,
      totalItems: num('fbTotalItems'),
      unitValueINR: num('fbUnitValue'),
      qrVpa: document.getElementById('fbQrVpa').value.trim() || null,
      notes: document.getElementById('fbNotes').value.trim() || ''
    };
  }

  function wireRating() {
    document.querySelectorAll('#ratingRow .rate').forEach(b => {
      b.addEventListener('click', () => {
        pickedRating = parseInt(b.dataset.rate, 10);
        document.querySelectorAll('#ratingRow .rate').forEach(x =>
          x.classList.toggle('on', parseInt(x.dataset.rate, 10) <= pickedRating));
      });
    });
  }

  function renderLearnStats() {
    if (!window.SIA || !SIA.Learn) return;
    const el = document.getElementById('learnStats');
    if (!el) return;
    const hist = SIA.Learn.corrections();
    const log  = SIA.Learn.experimentLog();
    const L    = SIA.Learn.learnings();
    const last = log[log.length - 1];
    el.innerHTML = `
      <div class="ls-row"><span class="k">Corrections collected</span><span class="v">${hist.length}</span></div>
      <div class="ls-row"><span class="k">Experiments run</span><span class="v">${log.length}</span></div>
      <div class="ls-row"><span class="k">Last metric</span><span class="v">${last ? last.bestScore.toFixed(3) : '—'}</span></div>
      <div class="ls-row"><span class="k">Accepted change</span><span class="v">${last && last.accepted ? escapeHtml(last.acceptedChange) : '—'}</span></div>
      <div class="ls-row"><span class="k">Keyword boosts</span><span class="v">${Object.keys(L.shopTypeKeywordBoost).length}</span></div>
      <div class="ls-row"><span class="k">Unit-value scales</span><span class="v">${Object.keys(L.unitValueScale).length}</span></div>
      <div class="ls-row"><span class="k">Inventory mult. boost</span><span class="v">${L.inventoryMultiplierBoost || 0}</span></div>
    `;
  }

  function showExperimentLog() {
    const pre = document.getElementById('experimentLogOut');
    if (!pre || !SIA.Learn) return;
    pre.textContent = JSON.stringify({
      log: SIA.Learn.experimentLog(),
      learnings: SIA.Learn.learnings()
    }, null, 2);
    pre.classList.toggle('hidden');
  }

  function escapeHtml(s) {
    return (s == null ? '' : String(s))
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function wireTabs() {
    document.querySelectorAll('.tab').forEach(t => {
      t.addEventListener('click', () => {
        const name = t.dataset.tab;
        document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === t));
        document.querySelectorAll('.tab-panel').forEach(p =>
          p.classList.toggle('active', p.dataset.panel === name));
      });
    });
  }

  return {
    showScreen, setTargetPrompt, setProcessing, renderResults, wireTabs,
    renderFeedback, getFeedback, wireRating, renderLearnStats, showExperimentLog
  };
})();
