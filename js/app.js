// Main controller: stitches config, camera, detection, analyzer, LLM and UI.
(function () {
  const state = {
    session: null,
    targets: null,
    cfg: null,
    captures: [],   // { dataUrl, target, score, auto, meta }
    targetIndex: 0
  };

  document.addEventListener('DOMContentLoaded', init);

  async function init() {
    SIA.UI.wireTabs();
    wireThemeToggle();
    wireSessionScreen();
    wireConsentScreen();
    wireCameraScreen();
    wireResultsScreen();
    wireFeedbackScreen();
    SIA.UI.wireRating();
    try {
      const { targets, llm } = await SIA.Config.load();
      state.targets = targets;
      state.cfg = llm;
      // warm up COCO in the background so the first frame isn't slow
      SIA.Detector.ensureCoco && SIA.Detector.ensureCoco();
    } catch (e) {
      alert('Failed to load config: ' + e.message);
    }
  }

  // Theme toggle: every button with [data-theme-toggle] flips dark<->light
  // and persists the choice to localStorage. The pre-paint script in
  // index.html applies the saved value before the first frame.
  function wireThemeToggle() {
    document.querySelectorAll('[data-theme-toggle]').forEach(btn => {
      btn.addEventListener('click', () => {
        const cur = document.documentElement.getAttribute('data-theme') || 'dark';
        const next = cur === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        try { localStorage.setItem('sia-theme', next); } catch (e) {}
      });
    });
  }

  function wireSessionScreen() {
    const btn = document.getElementById('startSessionBtn');
    const input = document.getElementById('appIdInput');
    btn.addEventListener('click', () => {
      const id = input.value.trim();
      if (!id) { input.focus(); return; }
      state.session = {
        applicationId: id,
        sessionId: 'SID-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
        agentName: document.getElementById('agentNameInput').value.trim() || null,
        startedAt: new Date().toISOString()
      };
      SIA.UI.showScreen('consent');
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') btn.click(); });
  }

  function wireConsentScreen() {
    const chk = document.getElementById('consentChk');
    const go  = document.getElementById('consentContinueBtn');
    const back = document.getElementById('consentBackBtn');
    chk.addEventListener('change', () => { go.disabled = !chk.checked; });
    back.addEventListener('click', () => SIA.UI.showScreen('session'));
    go.addEventListener('click', async () => {
      SIA.UI.showScreen('camera');
      state.captures = [];
      state.targetIndex = 0;
      try {
        await SIA.Camera.start(state.targets.targets, state.targets, onCapture);
        advanceTarget();
      } catch (e) {
        alert('Camera error: ' + e.message + '\nCheck HTTPS and camera permissions.');
        SIA.UI.showScreen('consent');
      }
    });
  }

  function wireCameraScreen() {
    document.getElementById('manualCaptureBtn').addEventListener('click', () => {
      SIA.Camera.manualCapture();
    });
    document.getElementById('skipTargetBtn').addEventListener('click', () => {
      // treat skip as a missed capture
      state.targetIndex++;
      advanceTarget();
    });
    document.getElementById('finishBtn').addEventListener('click', () => {
      finishSession();
    });
  }

  function wireResultsScreen() {
    document.getElementById('restartBtn').addEventListener('click', () => {
      // reset
      state.session = null;
      state.captures = [];
      state.targetIndex = 0;
      document.getElementById('appIdInput').value = '';
      document.getElementById('agentNameInput').value = '';
      document.getElementById('consentChk').checked = false;
      document.getElementById('consentContinueBtn').disabled = true;
      SIA.UI.showScreen('session');
    });
    document.getElementById('copyJsonBtn').addEventListener('click', () => {
      const txt = document.getElementById('jsonOut').textContent;
      navigator.clipboard && navigator.clipboard.writeText(txt);
      flashBtn('copyJsonBtn', 'Copied');
    });
    document.getElementById('downloadJsonBtn').addEventListener('click', () => {
      const txt = document.getElementById('jsonOut').textContent;
      const blob = new Blob([txt], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'shop-analysis-' + (state.session ? state.session.applicationId : 'session') + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 800);
    });
    document.getElementById('goFeedbackBtn').addEventListener('click', () => {
      SIA.UI.renderFeedback(state.lastResult, state.targets);
      SIA.UI.showScreen('feedback');
    });
  }

  // ---------- Feedback / autoresearch loop ----------
  function wireFeedbackScreen() {
    document.getElementById('skipFeedbackBtn').addEventListener('click', () => {
      SIA.UI.showScreen('results');
    });
    document.getElementById('submitFeedbackBtn').addEventListener('click', () => {
      if (!state.lastResult) return;
      const fb = SIA.UI.getFeedback();
      SIA.Learn.recordCorrection(state.lastResult, fb);
      // Trigger one fixed-budget experiment immediately (autoresearch keep-or-discard).
      const exp = SIA.Learn.runExperiment(state.targets);
      SIA.UI.renderLearnStats();
      alert(
        'Feedback recorded.\n' +
        'Experiment: ' + (exp.accepted
          ? 'ACCEPTED — ' + exp.acceptedChange
          : 'rejected (' + (exp.candidatesTried || 0) + ' candidates tried, baseline still best)') +
        '\nMetric: ' + (exp.bestScore != null ? exp.bestScore.toFixed(3) : 'n/a')
      );
    });
    document.getElementById('runExperimentBtn').addEventListener('click', () => {
      const exp = SIA.Learn.runExperiment(state.targets);
      SIA.UI.renderLearnStats();
      alert(exp.ok
        ? ('Experiment ' + (exp.accepted ? 'ACCEPTED — ' + exp.acceptedChange : 'rejected')
           + '\nMetric: ' + exp.bestScore.toFixed(3) + '  (was ' + exp.baseScore.toFixed(3) + ')')
        : exp.reason);
    });
    document.getElementById('viewLogBtn').addEventListener('click', () => {
      SIA.UI.showExperimentLog();
    });
    document.getElementById('exportLearnBtn').addEventListener('click', () => {
      const payload = {
        learnings: SIA.Learn.learnings(),
        corrections: SIA.Learn.corrections(),
        experimentLog: SIA.Learn.experimentLog()
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'sia-learnings.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 800);
    });
  }

  function flashBtn(id, text) {
    const b = document.getElementById(id);
    const orig = b.textContent;
    b.textContent = text;
    setTimeout(() => { b.textContent = orig; }, 1200);
  }

  function advanceTarget() {
    const targets = state.targets.targets;
    if (state.targetIndex >= targets.length) {
      finishSession();
      return;
    }
    const t = targets[state.targetIndex];
    SIA.UI.setTargetPrompt(t, state.targetIndex, targets.length);
    SIA.Camera.setTarget(t);
  }

  async function onCapture({ dataUrl, target, score, auto, meta }) {
    state.captures.push({ dataUrl, target, score, auto, meta });
    state.targetIndex++;
    advanceTarget();
  }

  async function finishSession() {
    SIA.Camera.stop();
    if (!state.captures.length) {
      alert('No captures recorded. Please capture at least one image.');
      SIA.UI.showScreen('consent');
      return;
    }
    SIA.UI.showScreen('processing');
    SIA.UI.setProcessing('Running deep analysis on captured images…', 5);
    const total = state.captures.length;
    const imageResults = [];
    for (let i = 0; i < state.captures.length; i++) {
      const cap = state.captures[i];
      SIA.UI.setProcessing(`Analyzing ${cap.target.label}…`, 5 + (i / total) * 70);
      try {
        const r = await SIA.Detector.deepAnalyze(cap.target, cap.dataUrl);
        imageResults.push(r);
      } catch (e) {
        imageResults.push({ targetId: cap.target.id, error: e.message });
      }
    }
    SIA.UI.setProcessing('Synthesizing result…', 78);
    let result = await SIA.Analyzer.analyze(state.session, imageResults, state.targets);
    if (SIA.LLM.isEnabled(state.cfg)) {
      SIA.UI.setProcessing('Augmenting with LLM…', 88);
      try { result = await SIA.LLM.augment(result, state.cfg); } catch (e) { /* ignore */ }
    }
    SIA.UI.setProcessing('Rendering…', 96);
    state.lastResult = result;
    SIA.UI.renderResults(result, state.captures);
    SIA.UI.showScreen('results');
  }
})();
