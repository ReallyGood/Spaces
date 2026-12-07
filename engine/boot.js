/* Spaces boot loader — lets a Home be a ~1 KB index.html that loads the engine from a CDN with <script src> only.
   (Artifact pages cannot fetch() cross-origin, so everything here is scripts/stylesheets, never fetch.) */
(() => {
  const cs = document.currentScript, base = new URL('./', cs.src).href;
  const el = (tag, props, parent) => new Promise((ok, bad) => {
    const e = document.createElement(tag); Object.assign(e, props);
    e.onload = () => ok(e); e.onerror = () => bad(new Error('load failed: ' + (props.src || props.href)));
    (parent || document.head).appendChild(e) });
  const js = (name, type) => el('script', { src: base + name, ...(type ? { type } : {}) }, document.body);
  (async () => {
    try {
      document.head.insertAdjacentHTML('beforeend',
        '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Frank+Ruhl+Libre:wght@500;700&family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans+Hebrew:wght@400;500;600&display=swap">');
      // styles: a <link> if the page allows it, otherwise the same CSS as a string injected into <style>
      const cssP = el('link', { rel: 'stylesheet', href: base + 'engine.css' }).catch(async () => {
        await js('engine.css.js'); const s = document.createElement('style'); s.textContent = window.SPACES_CSS; document.head.appendChild(s) });
      await Promise.all([js('shell.js'), js('version.js'), js('seed/demo.js'), cssP]);
      document.body.insertAdjacentHTML('afterbegin', window.SPACES_SHELL);
      await js('app.js');
      await js('app3d.js', 'module');
    } catch (e) {
      document.body.innerHTML = '<div style="font:16px system-ui;padding:24px;direction:rtl">לא הצלחתי לטעון את Spaces: ' + (e && e.message || e) + '</div>' }
  })();
})();
