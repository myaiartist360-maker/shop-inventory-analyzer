// Camera module.
// Two decoupled loops:
//   - renderTick (60 fps via rAF): paints the latest detection result onto
//     the overlay so boxes feel responsive even when detection is slow.
//   - detectTick (as-fast-as-possible): runs the async detector and updates
//     the shared `latestResult` state. Auto-capture lives here.
window.SIA = window.SIA || {};

SIA.Camera = (function () {
  const video   = document.getElementById('camVideo');
  const overlay = document.getElementById('camOverlay');
  const flashEl = document.getElementById('flash');
  const aimFrameEl = document.getElementById('aimFrame');
  const captureBtnEl = document.getElementById('manualCaptureBtn');
  const octx    = overlay.getContext('2d');

  // Inject the progress ring into the capture button once.
  if (captureBtnEl && !captureBtnEl.querySelector('.progress-ring')) {
    const ring = document.createElement('span');
    ring.className = 'progress-ring';
    captureBtnEl.appendChild(ring);
  }

  let stream = null;
  let running = false;
  let currentTarget = null;
  let cfg = null;
  let lastGoodSince = 0;
  let onCaptureCb = null;
  let rafId = 0;

  // Shared state between detect loop and render loop.
  let latestResult = null;       // last successful Detector.evaluate output
  let detecting = false;         // re-entrancy guard for detect loop
  let detectGen = 0;             // generation counter — bumped on setTarget to drop stale results

  async function start(targets, config, cb) {
    cfg = config;
    onCaptureCb = cb;
    if (stream) stop();
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width:  { ideal: 1920 },
          height: { ideal: 1080 }
        },
        audio: false
      });
    } catch (e) {
      // retry with any camera
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    }
    video.srcObject = stream;
    await new Promise(res => {
      if (video.readyState >= 2) return res();
      video.onloadedmetadata = () => res();
    });
    await video.play();
    resizeOverlay();
    window.addEventListener('resize', resizeOverlay);
    running = true;
    // Kick off both loops independently
    rafId = requestAnimationFrame(renderTick);
    detectTick();
  }

  function resizeOverlay() {
    const r = video.getBoundingClientRect();
    overlay.width  = Math.max(1, r.width  * devicePixelRatio);
    overlay.height = Math.max(1, r.height * devicePixelRatio);
    overlay.style.width  = r.width  + 'px';
    overlay.style.height = r.height + 'px';
  }

  function setTarget(target) {
    currentTarget = target;
    lastGoodSince = 0;
    detectGen++;            // drop any in-flight detection result for the previous target
    latestResult = null;
    drawIdleOverlay();
    updateStatus(null);
    updateDetectedList(null);
  }

  function stop() {
    running = false;
    cancelAnimationFrame(rafId);
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null;
    video.srcObject = null;
    octx.clearRect(0, 0, overlay.width, overlay.height);
  }

  // ============================================================
  // Render loop - 60 fps - just paints latestResult onto the canvas.
  // ============================================================
  function renderTick() {
    if (!running) return;
    drawOverlay(latestResult);
    updateStatus(latestResult);
    updateDetectedList(latestResult);
    rafId = requestAnimationFrame(renderTick);
  }

  // ============================================================
  // Detect loop - runs detector continuously without blocking rendering.
  // ============================================================
  async function detectTick() {
    if (!running) return;
    if (currentTarget && !detecting) {
      detecting = true;
      const myGen = detectGen;
      try {
        const r = await SIA.Detector.evaluate(currentTarget, video);
        if (myGen === detectGen && currentTarget) {
          r.timestamp = performance.now();
          latestResult = r;
          // auto-capture only fires from the detect loop so it stays in sync
          // with the freshest score.
          const threshold = (cfg && cfg.autoCaptureThreshold) || 0.72;
          const hold      = (cfg && cfg.holdMs)               || 900;
          if (r.ok && r.score >= threshold) {
            if (!lastGoodSince) lastGoodSince = performance.now();
            if (performance.now() - lastGoodSince >= hold) {
              await autoCapture(r);
            }
          } else {
            lastGoodSince = 0;
          }
        }
      } catch (e) { /* swallow per-frame errors */ }
      detecting = false;
    }
    // Yield to the event loop so rAF can paint. Re-queue detection.
    if (running) setTimeout(detectTick, 0);
  }

  function drawIdleOverlay() {
    octx.clearRect(0, 0, overlay.width, overlay.height);
  }

  // Color per box kind so the user can tell at a glance what was detected.
  const KIND_COLOR = {
    object: { good: '#22c55e', wait: '#facc15' },
    text:   { good: '#38bdf8', wait: '#38bdf8' },
    qr:     { good: '#f59e0b', wait: '#f59e0b' }
  };

  function drawOverlay(r) {
    octx.clearRect(0, 0, overlay.width, overlay.height);
    if (!r || !r.boxes || !r.boxes.length || !r.meta) return;
    const sx = overlay.width  / r.meta.width;
    const sy = overlay.height / r.meta.height;
    const threshold = (cfg && cfg.autoCaptureThreshold) || 0.72;
    const overallGood = r.ok && r.score >= threshold;
    // Fade boxes if the freshest result is older than ~700 ms — gives a
    // visual hint that the model is still chewing.
    const age = r.timestamp ? (performance.now() - r.timestamp) : 0;
    const fade = age > 700 ? Math.max(0.35, 1 - (age - 700) / 1500) : 1;
    octx.globalAlpha = fade;

    r.boxes.forEach(b => {
      const x = b.x * sx, y = b.y * sy, w = b.w * sx, h = b.h * sy;
      const kind = b.kind || 'object';
      const colors = KIND_COLOR[kind] || KIND_COLOR.object;
      const solid = kind === 'object' ? (b.score || 0) >= 0.5 : overallGood;
      const stroke = solid ? colors.good : colors.wait;
      octx.lineWidth = (kind === 'object' ? 3 : 4) * devicePixelRatio;
      octx.strokeStyle = stroke;
      octx.setLineDash(solid ? [] : [12, 8]);
      roundRect(octx, x, y, w, h, 10 * devicePixelRatio);
      octx.stroke();

      // Corner marks only for "primary" frames (text / qr) — keeps per-object
      // drawing cheap when many objects are detected.
      if (kind !== 'object') {
        octx.setLineDash([]);
        octx.lineWidth = 6 * devicePixelRatio;
        const c = 22 * devicePixelRatio;
        octx.beginPath();
        octx.moveTo(x, y + c); octx.lineTo(x, y); octx.lineTo(x + c, y);
        octx.moveTo(x + w - c, y); octx.lineTo(x + w, y); octx.lineTo(x + w, y + c);
        octx.moveTo(x + w, y + h - c); octx.lineTo(x + w, y + h); octx.lineTo(x + w - c, y + h);
        octx.moveTo(x + c, y + h); octx.lineTo(x, y + h); octx.lineTo(x, y + h - c);
        octx.stroke();
      }

      // Label chip pinned above the box
      if (b.label) {
        octx.setLineDash([]);
        const text = b.score
          ? `${b.label} ${(b.score * 100).toFixed(0)}%`
          : b.label;
        const fontPx = 13 * devicePixelRatio;
        octx.font = `600 ${fontPx}px -apple-system, "Segoe UI", Roboto, sans-serif`;
        const padX = 8 * devicePixelRatio, padY = 4 * devicePixelRatio;
        const metrics = octx.measureText(text);
        const tw = metrics.width + padX * 2;
        const th = fontPx + padY * 2;
        const lx = Math.max(2, Math.min(overlay.width - tw - 2, x));
        let ly = y - th - 2 * devicePixelRatio;
        if (ly < 2) ly = y + 2 * devicePixelRatio;
        octx.fillStyle = stroke;
        roundRect(octx, lx, ly, tw, th, 6 * devicePixelRatio);
        octx.fill();
        octx.fillStyle = '#0b1326';
        octx.fillText(text, lx + padX, ly + th - padY - (2 * devicePixelRatio));
      }
    });
    octx.globalAlpha = 1;
  }

  // Update the compact target pill's status text & "hot" state, plus the
  // aim-frame hot state and the capture-button progress ring.
  function updateStatus(r) {
    const pill   = document.getElementById('targetPill');
    const status = document.getElementById('targetStatus');
    const threshold = (cfg && cfg.autoCaptureThreshold) || 0.72;
    const hold = (cfg && cfg.holdMs) || 900;

    // Hold progress for the ring (0..100)
    let prog = 0;
    if (lastGoodSince) {
      prog = Math.min(100, ((performance.now() - lastGoodSince) / hold) * 100);
    }
    if (captureBtnEl) {
      captureBtnEl.style.setProperty('--prog', prog.toFixed(1));
    }

    if (!pill || !status) return;
    if (!r || !r.boxes || !r.boxes.length) {
      pill.classList.remove('hot');
      if (aimFrameEl) aimFrameEl.classList.remove('hot');
      if (captureBtnEl) captureBtnEl.classList.remove('hot');
      status.textContent = 'Looking…';
      return;
    }
    const overallGood = r.ok && r.score >= threshold;
    if (overallGood) {
      pill.classList.add('hot');
      if (aimFrameEl) aimFrameEl.classList.add('hot');
      if (captureBtnEl) captureBtnEl.classList.add('hot');
      status.textContent = 'Hold steady…';
    } else {
      pill.classList.remove('hot');
      if (aimFrameEl) aimFrameEl.classList.remove('hot');
      if (captureBtnEl) captureBtnEl.classList.remove('hot');
      status.textContent = `${r.boxes.length} found · ${(r.score * 100).toFixed(0)}%`;
    }
  }

  // Top-right list of unique detected labels.
  let lastListKey = '';
  function updateDetectedList(r) {
    const list = document.getElementById('detectedList');
    if (!list) return;
    if (!r || !r.boxes || !r.boxes.length) {
      if (lastListKey !== '') { list.innerHTML = ''; lastListKey = ''; }
      return;
    }
    const byKey = new Map();
    r.boxes.forEach(b => {
      const key = (b.kind || 'object') + ':' + (b.label || '?');
      const prev = byKey.get(key);
      if (!prev || (b.score || 0) > (prev.score || 0)) {
        byKey.set(key, { label: b.label, kind: b.kind || 'object', score: b.score || 0 });
      }
    });
    const items = [...byKey.values()].sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 6);
    const key = items.map(i => i.kind + ':' + i.label + ':' + (i.score * 10 | 0)).join('|');
    if (key === lastListKey) return;
    lastListKey = key;
    list.innerHTML = items.map(i => {
      const kindCls = i.kind === 'text' ? 'txt' : i.kind === 'qr' ? 'qr' : '';
      const txt = i.score ? `${i.label} ${(i.score * 100).toFixed(0)}%` : i.label;
      return `<span class="det-pill ${kindCls}">${escapeHtml(txt)}</span>`;
    }).join('');
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function doFlash() {
    flashEl.classList.add('active');
    setTimeout(() => flashEl.classList.remove('active'), 140);
    try { if (navigator.vibrate) navigator.vibrate(60); } catch (e) {}
  }

  function snapDataUrl(maxW = 1280) {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw) return null;
    const scale = Math.min(1, maxW / vw);
    const w = Math.round(vw * scale), h = Math.round(vh * scale);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(video, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.82);
  }

  async function autoCapture(r) {
    if (!currentTarget || !onCaptureCb) return;
    const target = currentTarget;
    currentTarget = null;
    detectGen++;
    latestResult = null;
    lastGoodSince = 0;
    doFlash();
    const dataUrl = snapDataUrl();
    octx.clearRect(0, 0, overlay.width, overlay.height);
    await onCaptureCb({ dataUrl, target, score: r.score, auto: true, meta: r.meta });
  }

  async function manualCapture() {
    if (!currentTarget || !onCaptureCb) return;
    const target = currentTarget;
    currentTarget = null;
    detectGen++;
    latestResult = null;
    lastGoodSince = 0;
    doFlash();
    const dataUrl = snapDataUrl();
    octx.clearRect(0, 0, overlay.width, overlay.height);
    await onCaptureCb({ dataUrl, target, score: 0, auto: false, meta: {} });
  }

  return { start, stop, setTarget, manualCapture };
})();
