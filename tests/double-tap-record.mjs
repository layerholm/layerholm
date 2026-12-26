// Page script of the double-tap sweep and of the double-tap table: holds every changing request for 700 ms, answers it in the page (nothing
// is stored or sent), and notes which click bindings (file:line) a tap reaches.
export const RECORD_DOUBLE = `(() => { if (window.__note) return;
  window.__sent = []; window.__pressed = window.__pressed || new Set();
  // a filled window would ask before leaving: the browser dialog would stop the run
  addEventListener('beforeunload', (e) => e.stopImmediatePropagation(), true);
  const real = window.fetch;
  window.fetch = async (url, options = {}) => {
    const method = (options.method || 'GET').toUpperCase();
    if (method === 'GET') return real(url, options);
    const body = typeof options.body === 'string' ? options.body : options.body ? '[' + (options.body.size || 'data') + ']' : '';
    window.__sent.push(method + ' ' + String(url).replace(location.origin, '') + ' ' + body.replace(/"request_id":"\\w+"/, ''));
    window.__open = (window.__open || 0) + 1;
    await new Promise((r) => setTimeout(r, 700)); // a slow server: the request is still open at the second tap
    window.__open -= 1;
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  /** file:line of the script that bound the listener */
  const site = () => (/\\/([\\w-]+\\.js)(?:\\?[^:)]*)?:(\\d+):\\d+/.exec(new Error().stack.split('\\n').slice(3).join('\\n')) || []).slice(1).join(':');
  /** Note the binding on the element. */
  const bound = (el) => { (el.__sites = el.__sites || []).push(site()); };
  const add = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, fn, opt) { if (type === 'click') bound(this); return add.call(this, type, fn, opt); };
  const onclick = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'onclick');
  Object.defineProperty(HTMLElement.prototype, 'onclick', { ...onclick, set(fn) { bound(this); onclick.set.call(this, fn); } });
  window.__note = (el) => { for (let n = el; n; n = n.parentNode) for (const s of n.__sites || []) window.__pressed.add(s); };
})();`;
