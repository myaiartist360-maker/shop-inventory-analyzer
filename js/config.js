// Loads master capture-targets and LLM config at runtime.
// Both files sit under /config and can be swapped without rebuilding.
window.SIA = window.SIA || {};

SIA.Config = (function () {
  let targets = null;
  let llm = null;

  async function loadJSON(path) {
    const res = await fetch(path + '?v=' + Date.now(), { cache: 'no-cache' });
    if (!res.ok) throw new Error('Failed to load ' + path + ' (' + res.status + ')');
    return res.json();
  }

  async function load() {
    const [t, l] = await Promise.all([
      loadJSON('config/capture-targets.json'),
      loadJSON('config/llm-config.json').catch(() => ({ enabled: false }))
    ]);
    targets = t;
    llm = l;
    return { targets, llm };
  }

  return {
    load,
    get targets() { return targets; },
    get llm() { return llm; }
  };
})();
