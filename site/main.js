(() => {
  'use strict';

  const root = document.documentElement;
  const storageKey = 'diffcompare-site-theme';
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const themeToggle = document.querySelector('[data-theme-toggle]');

  const applyTheme = (theme, persist) => {
    root.dataset.theme = theme;
    if (themeMeta) {
      themeMeta.setAttribute('content', theme === 'light' ? '#f6f8fb' : '#080b11');
    }
    if (themeToggle) {
      const next = theme === 'dark' ? '浅色' : '深色';
      themeToggle.setAttribute('aria-label', `切换到${next}主题`);
      themeToggle.title = `切换到${next}主题`;
    }
    if (persist) {
      try {
        localStorage.setItem(storageKey, theme);
      } catch {
        // Keep the in-page theme even if persistence is unavailable.
      }
    }
  };

  applyTheme(root.dataset.theme === 'light' ? 'light' : 'dark', false);

  themeToggle?.addEventListener('click', () => {
    applyTheme(root.dataset.theme === 'light' ? 'dark' : 'light', true);
  });

  // Accessible tab sets: click, Left/Right, Home and End all work.
  document.querySelectorAll('[data-tabs]').forEach((group) => {
    const tabs = Array.from(group.querySelectorAll('[role="tab"]'));
    const panels = Array.from(group.querySelectorAll('[role="tabpanel"]'));
    if (tabs.length === 0) return;

    const activate = (tab, moveFocus) => {
      tabs.forEach((candidate) => {
        const selected = candidate === tab;
        candidate.setAttribute('aria-selected', String(selected));
        candidate.tabIndex = selected ? 0 : -1;
        candidate.classList.toggle('is-active', selected);
      });
      panels.forEach((panel) => {
        const visible = panel.id === tab.getAttribute('aria-controls');
        panel.hidden = !visible;
        panel.classList.toggle('is-active', visible);
      });
      if (moveFocus) tab.focus();
    };

    tabs.forEach((tab) => {
      // Warm the screenshot only when someone shows intent to view that tab.
      const panel = document.getElementById(tab.getAttribute('aria-controls') || '');
      const screenshot = panel?.querySelector('img');
      const warm = () => {
        if (screenshot && screenshot.loading !== 'eager') screenshot.loading = 'eager';
      };
      tab.addEventListener('pointerenter', warm);
      tab.addEventListener('focus', warm);
      tab.addEventListener('click', () => activate(tab, false));
      tab.addEventListener('keydown', (event) => {
        const current = tabs.indexOf(tab);
        let next = current;
        if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
        else if (event.key === 'ArrowLeft') next = (current - 1 + tabs.length) % tabs.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = tabs.length - 1;
        else return;
        event.preventDefault();
        activate(tabs[next], true);
      });
    });

    const initial = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true') || tabs[0];
    activate(initial, false);
  });
})();
