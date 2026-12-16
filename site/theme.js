(() => {
  try {
    const stored = localStorage.getItem('diffcompare-site-theme');
    if (stored === 'light' || stored === 'dark') {
      document.documentElement.dataset.theme = stored;
    }
  } catch {
    // Storage can be unavailable (private mode, strict privacy settings).
    // The site keeps its dark default in that case.
  }
})();
