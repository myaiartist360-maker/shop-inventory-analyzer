// Detection module. Runs lightweight, code-based detectors per target type
// and returns a unified "match" score used by the camera for auto-capture.
// Libraries are loaded opportunistically via CDN; missing libs fall back to
// simple image statistics so the app still works offline-ish.
window.SIA = window.SIA || {};

SIA.Detector = (function () {
  let cocoModel = null;
  let cocoLoading = null;

  async function ensureCoco() {
    if (cocoModel) return cocoModel;
    if (!window.cocoSsd || !window.tf) return null;
    if (!cocoLoading) cocoLoading = window.cocoSsd.load({ base: 'lite_mobilenet_v2' });
    try { cocoModel = await cocoLoading; } catch (e) { cocoModel = null; }
    return cocoModel;
  }

  // Extract an ImageData from a video element at a given downscale.
  function grabFrame(video, maxW = 480) {
    if (!video.videoWidth) return null;
    const scale = Math.min(1, maxW / video.videoWidth);
    const w = Math.round(video.videoWidth * scale);
    const h = Math.round(video.videoHeight * scale);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(video, 0, 0, w, h);
    return { canvas: c, imageData: ctx.getImageData(0, 0, w, h), width: w, height: h };
  }

  // Sobel-like edge density -> proxy for "rich visual content" (text/shelves).
  function edgeDensity(imgData) {
    const { data, width, height } = imgData;
    let edges = 0, total = 0;
    const gray = new Uint8ClampedArray(width * height);
    for (let i = 0, j = 0; i < data.length; i += 4, j++) {
      gray[j] = (data[i] * 0.299 + data[i+1] * 0.587 + data[i+2] * 0.114) | 0;
    }
    for (let y = 1; y < height - 1; y += 2) {
      for (let x = 1; x < width - 1; x += 2) {
        const i = y * width + x;
        const gx = gray[i+1] - gray[i-1];
        const gy = gray[i+width] - gray[i-width];
        if ((gx*gx + gy*gy) > 900) edges++;
        total++;
      }
    }
    return edges / Math.max(1, total);
  }

  // Blurriness: variance of Laplacian (approx). Lower = blurrier.
  function sharpness(imgData) {
    const { data, width, height } = imgData;
    let sum = 0, sum2 = 0, n = 0;
    for (let y = 2; y < height - 2; y += 3) {
      for (let x = 2; x < width - 2; x += 3) {
        const i = (y * width + x) * 4;
        const c = (data[i] + data[i+1] + data[i+2]) / 3;
        const u = (data[i - width*4] + data[i - width*4+1] + data[i - width*4+2]) / 3;
        const d = (data[i + width*4] + data[i + width*4+1] + data[i + width*4+2]) / 3;
        const l = (data[i - 4] + data[i - 3] + data[i - 2]) / 3;
        const r = (data[i + 4] + data[i + 5] + data[i + 6]) / 3;
        const lap = (u + d + l + r) - 4 * c;
        sum += lap; sum2 += lap*lap; n++;
      }
    }
    const mean = sum / Math.max(1, n);
    const variance = (sum2 / Math.max(1, n)) - (mean * mean);
    return variance;
  }

  // Rough "text region" bounding box via horizontal edge projection.
  function largestTextRegion(imgData) {
    const { data, width, height } = imgData;
    const rowEdges = new Float32Array(height);
    const gray = new Uint8ClampedArray(width * height);
    for (let i = 0, j = 0; i < data.length; i += 4, j++) {
      gray[j] = (data[i] * 0.299 + data[i+1] * 0.587 + data[i+2] * 0.114) | 0;
    }
    for (let y = 1; y < height - 1; y++) {
      let e = 0;
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        e += Math.abs(gray[i+1] - gray[i-1]);
      }
      rowEdges[y] = e / width;
    }
    // Find the densest contiguous band.
    let best = { score: 0, y0: 0, y1: 0 };
    const win = Math.max(10, Math.floor(height * 0.08));
    let acc = 0;
    for (let y = 0; y < win; y++) acc += rowEdges[y];
    for (let y = win; y < height; y++) {
      acc += rowEdges[y] - rowEdges[y - win];
      if (acc > best.score) best = { score: acc, y0: y - win, y1: y };
    }
    // Horizontal extent of the band.
    let xMin = width, xMax = 0;
    for (let y = best.y0; y <= best.y1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        if (Math.abs(gray[i+1] - gray[i-1]) > 30) {
          if (x < xMin) xMin = x;
          if (x > xMax) xMax = x;
        }
      }
    }
    if (xMax <= xMin) return null;
    return {
      x: xMin, y: best.y0,
      w: xMax - xMin, h: best.y1 - best.y0,
      score: best.score / win
    };
  }

  function qrScan(imgData) {
    if (!window.jsQR) return null;
    try {
      const q = window.jsQR(imgData.data, imgData.width, imgData.height, {
        inversionAttempts: 'dontInvert'
      });
      if (!q) return null;
      const pts = q.location;
      const xs = [pts.topLeftCorner.x, pts.topRightCorner.x, pts.bottomLeftCorner.x, pts.bottomRightCorner.x];
      const ys = [pts.topLeftCorner.y, pts.topRightCorner.y, pts.bottomLeftCorner.y, pts.bottomRightCorner.y];
      return {
        data: q.data,
        box: {
          x: Math.min(...xs), y: Math.min(...ys),
          w: Math.max(...xs) - Math.min(...xs),
          h: Math.max(...ys) - Math.min(...ys)
        }
      };
    } catch (e) { return null; }
  }

  async function cocoDetect(canvas) {
    const model = await ensureCoco();
    if (!model) return [];
    try {
      const preds = await model.detect(canvas, 20, 0.4);
      return preds || [];
    } catch (e) { return []; }
  }

  // Orchestrates per-target evaluation.
  // Returns { ok, score, boxes: [{x,y,w,h,label?,score?,kind}], meta }.
  // Coords are in the downscaled frame's space (width/height in meta).
  async function evaluate(target, video) {
    const frame = grabFrame(video, 480);
    if (!frame) return { ok: false, score: 0, boxes: [] };
    const { canvas, imageData, width, height } = frame;
    const sharp = sharpness(imageData);
    const dens = edgeDensity(imageData);
    const sharpOk = sharp > 35;
    const out = { ok: false, score: 0, boxes: [], meta: { sharp, dens, width, height } };

    if (target.detectors.includes('qr_code')) {
      const q = qrScan(imageData);
      if (q) {
        out.ok = true;
        out.score = 0.95;
        out.boxes.push({ ...q.box, kind: 'qr', label: 'QR Code', score: 0.95 });
        out.meta.qrData = q.data;
        return out;
      }
    }

    if (target.detectors.includes('text_density') ||
        target.detectors.includes('largest_text_region') ||
        target.detectors.includes('document_edge')) {
      const region = largestTextRegion(imageData);
      if (region) {
        const sizeFrac = (region.w * region.h) / (width * height);
        const base = Math.min(1, region.score / 40) * 0.55 +
                     Math.min(1, sizeFrac * 4) * 0.25 +
                     Math.min(1, dens * 25) * 0.15 +
                     (sharpOk ? 0.05 : 0);
        out.score = Math.max(out.score, base);
        out.boxes.push({
          x: region.x, y: region.y, w: region.w, h: region.h,
          kind: 'text', label: 'Text', score: base
        });
        out.ok = base >= 0.6;
      }
    }

    if (target.detectors.includes('object_count')) {
      const preds = await cocoDetect(canvas);
      const min = target.minObjects || 3;
      const count = preds.length;
      // fallback: even without COCO, use edge density proxy
      const proxy = Math.min(1, dens * 18);
      const score = count > 0 ? Math.min(1, count / min) : proxy;
      if (score > out.score) {
        out.score = score;
        out.ok = score >= 0.7 && (count >= min || proxy >= 0.7);
      }
      if (preds.length) {
        // Push one box PER object so the camera can render them individually.
        preds.forEach(p => {
          out.boxes.push({
            x: p.bbox[0], y: p.bbox[1], w: p.bbox[2], h: p.bbox[3],
            kind: 'object', label: p.class, score: p.score
          });
        });
        out.meta.objects = preds.map(p => ({ class: p.class, score: p.score }));
        out.meta.objectCount = count;
      }
    }

    return out;
  }

  // Post-capture deep analysis on a full-resolution data URL.
  async function deepAnalyze(target, dataUrl) {
    const img = await loadImage(dataUrl);
    const maxW = 800;
    const scale = Math.min(1, maxW / img.width);
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const imageData = ctx.getImageData(0, 0, c.width, c.height);

    const result = {
      targetId: target.id,
      sharpness: sharpness(imageData),
      edgeDensity: edgeDensity(imageData)
    };

    if (target.detectors.includes('qr_code')) {
      const q = qrScan(imageData);
      if (q) result.qr = q;
    }

    if (target.detectors.includes('object_count')) {
      const preds = await cocoDetect(c);
      result.objects = preds.map(p => ({ class: p.class, score: +p.score.toFixed(3) }));
      result.objectCount = preds.length;
    }

    if (target.detectors.some(d => ['text_density', 'largest_text_region', 'document_edge'].includes(d))) {
      const text = await ocrText(c);
      if (text) result.text = text;
    }

    return result;
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  async function ocrText(canvas) {
    if (!window.Tesseract) return null;
    try {
      const { data } = await window.Tesseract.recognize(canvas, 'eng', {
        // silence noisy logs
        logger: () => {}
      });
      const txt = (data && data.text || '').trim();
      return txt ? { raw: txt, confidence: data.confidence || 0 } : null;
    } catch (e) { return null; }
  }

  return { evaluate, deepAnalyze, ensureCoco };
})();
