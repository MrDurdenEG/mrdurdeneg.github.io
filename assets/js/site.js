(() => {
  'use strict';
  const root = document.documentElement;
  const announce = message => {
    const status = document.getElementById('announcer');
    if (status) status.textContent = message;
  };

  // A saved choice wins. Storage restrictions never prevent reading the site.
  const themeToggle = document.querySelector('.theme-toggle');
  function updateThemeButton() {
    const light = root.dataset.theme === 'light';
    themeToggle?.setAttribute('aria-label', `Switch to ${light ? 'dark' : 'light'} theme`);
    themeToggle?.setAttribute('aria-pressed', String(light));
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f6f5ef' : '#101412');
  }
  updateThemeButton();
  themeToggle?.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
    try { localStorage.setItem('durden-theme', root.dataset.theme); } catch (_) {}
    updateThemeButton();
  });

  // Native dialog gives Escape handling, focus containment, and inert background.
  const dialog = document.getElementById('search-dialog');
  const input = document.getElementById('search-input');
  const results = document.getElementById('search-results');
  const status = document.getElementById('search-status');
  let searchIndex;
  let indexPromise;
  let searchOpener;
  const normalize = value => value.normalize('NFKD').toLowerCase();

  async function loadSearchIndex() {
    if (!indexPromise) {
      indexPromise = fetch(dialog.dataset.indexUrl)
        .then(response => {
          if (!response.ok) throw new Error('Search index unavailable');
          return response.json();
        })
        .then(entries => {
          searchIndex = entries.map(entry => ({ ...entry, haystack: normalize([entry.title, ...(entry.tags || []), entry.summary, entry.content].join(' ')) }));
        })
        .catch(error => { indexPromise = null; throw error; });
    }
    return indexPromise;
  }

  async function renderSearch() {
    const query = input.value.trim();
    results.replaceChildren();
    status.textContent = 'Loading the notebook…';
    try { await loadSearchIndex(); }
    catch (_) {
      status.textContent = 'Search could not load. Check your connection, then type to try again. You can also browse Writeups.';
      return;
    }
    // Discard a stale search if the user has typed again during the fetch.
    if (query !== input.value.trim()) return;
    const terms = normalize(query).split(/\s+/).filter(Boolean);
    const matches = searchIndex.filter(entry => terms.every(term => entry.haystack.includes(term)));
    const shown = matches.slice(0, 20);
    status.textContent = query
      ? `${matches.length} ${matches.length === 1 ? 'writeup' : 'writeups'} found for “${query}”${matches.length > shown.length ? ` · Showing ${shown.length}` : ''}.`
      : `Browse ${matches.length} ${matches.length === 1 ? 'writeup' : 'writeups'}, or search for a technique.`;
    for (const entry of shown) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = entry.url;
      const meta = document.createElement('div');
      meta.className = 'search-result-meta';
      meta.textContent = `${entry.date} / ${entry.minutes} min read`;
      const title = document.createElement('h3');
      title.textContent = entry.title;
      const summary = document.createElement('p');
      summary.textContent = entry.summary;
      link.append(meta, title, summary);
      item.append(link);
      results.append(item);
    }
  }

  function openSearch(event) {
    if (!dialog || dialog.open) return;
    searchOpener = event?.currentTarget instanceof HTMLElement ? event.currentTarget : document.activeElement;
    dialog.showModal();
    document.body.classList.add('search-open');
    input.focus();
    renderSearch();
  }
  document.querySelectorAll('[data-search-open]').forEach(button => button.addEventListener('click', openSearch));
  document.querySelector('[data-search-close]')?.addEventListener('click', () => dialog.close());
  input?.addEventListener('input', renderSearch);
  dialog?.addEventListener('close', () => {
    document.body.classList.remove('search-open');
    searchOpener?.focus();
  });
  dialog?.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && dialog?.open) {
      event.preventDefault();
      dialog.close();
      return;
    }
    const editing = event.target instanceof Element && (event.target.matches('input,textarea,select') || event.target.isContentEditable);
    const slash = event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !editing;
    const commandK = event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey);
    if (slash || commandK) { event.preventDefault(); openSearch(); }
  });

  async function copyText(text) {
    if (navigator.clipboard?.writeText) {
      try { await navigator.clipboard.writeText(text); return; } catch (_) {}
    }
    // Works in local previews and browsers without the Clipboard API.
    const field = document.createElement('textarea');
    field.value = text;
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.append(field);
    field.select();
    const copied = document.execCommand('copy');
    field.remove();
    if (!copied) throw new Error('Copy unavailable');
  }
  document.querySelectorAll('.prose pre').forEach(pre => {
    const code = pre.querySelector('code');
    if (!code?.textContent.trim()) return;
    let wrapper = pre.closest('.highlight');
    if (!wrapper) {
      wrapper = document.createElement('div');
      wrapper.className = 'copy-wrapper';
      pre.before(wrapper);
      wrapper.append(pre);
    }
    pre.tabIndex = 0;
    pre.setAttribute('aria-label', 'Code block; scroll horizontally to read long lines');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'copy-button';
    button.textContent = 'Copy';
    button.setAttribute('aria-label', 'Copy code to clipboard');
    button.addEventListener('click', async () => {
      try {
        await copyText(code.textContent);
        button.textContent = 'Copied ✓';
        announce('Code copied to clipboard.');
      } catch (_) {
        button.textContent = 'Select code';
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(code);
        selection.removeAllRanges();
        selection.addRange(range);
        announce('Code selected. Use your browser’s copy command.');
      }
      button.focus();
      window.setTimeout(() => { button.textContent = 'Copy'; }, 2200);
    });
    wrapper.append(button);
  });

  const article = document.getElementById('article-content');
  if (article) {
    const progress = document.querySelector('.reading-progress > div');
    const headings = [...article.querySelectorAll('h2[id],h3[id]')];
    const tocLinks = [...document.querySelectorAll('.toc nav a')];
    let scheduled = false;
    function updateReadingPosition() {
      scheduled = false;
      const start = article.getBoundingClientRect().top + window.scrollY;
      const end = start + article.offsetHeight - window.innerHeight;
      const fraction = Math.max(0, Math.min(1, (window.scrollY - start) / Math.max(1, end - start)));
      if (progress) progress.style.transform = `scaleX(${fraction})`;
      const headerHeight = document.querySelector('.site-header')?.offsetHeight || 88;
      if (progress) progress.parentElement.style.top = `${headerHeight}px`;
      const threshold = headerHeight + 38;
      let current = headings[0]?.id;
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top > threshold) break;
        current = heading.id;
      }
      tocLinks.forEach(link => {
        const active = decodeURIComponent(link.hash.slice(1)) === current;
        link.classList.toggle('active', active);
        if (active) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    }
    function scheduleUpdate() {
      if (!scheduled) { scheduled = true; requestAnimationFrame(updateReadingPosition); }
    }
    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate);
    if ('ResizeObserver' in window) new ResizeObserver(scheduleUpdate).observe(article);
    updateReadingPosition();
  }
})();
