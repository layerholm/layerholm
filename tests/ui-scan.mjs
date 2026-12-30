// A sweep over whatever is on the screen, for the kinds of faults that single-element checks miss (art director run 13): text contrast as really painted
// (chosen chips included), small tap targets, unstyled icons in text buttons, links in browser blue, raw Markdown marks and cut off texts in fields and menus.
// uiScan(edge) returns one line per finding; an empty list is clean. Used by tests/ui-look-l13.mjs.

/** Smallest tap target in px */
export const TAP_MIN_PX = 40;
/** Smallest height of a calendar entry under a mouse (WCAG 2.5.8): 40 px each would blow up the month */
const DENSE_MIN_PX = 24;

/** Runs in the page: every check is its own function, window.__scan() collects the findings. */
const SCAN = `(() => {
  const TAP = ${TAP_MIN_PX};
  const BROWSER_LINKS = ['rgb(0, 0, 238)', 'rgb(85, 26, 139)', 'rgb(158, 158, 255)', 'rgb(208, 173, 240)'];
  const MARKDOWN = /(^|[\\s("„])(\\*\\*?|__|\`)(?=[^\\s*_\`])[^*_\`\\n]{0,200}[^\\s*_\`]\\2(?=$|[\\s.,;:!?)"“])|\\]\\(https?:/;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const cache = new Map();
  /** Colour as [r, g, b, alpha] */
  const rgba = (color) => {
    let c = cache.get(color);
    if (c) return c;
    ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = '#000'; ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data; c = [d[0], d[1], d[2], d[3] / 255]; cache.set(color, c); return c;
  };
  /** Paint one colour over another */
  const mix = (under, over, a) => [0, 1, 2].map((i) => over[i] * a + under[i] * (1 - a));
  /** Relative luminance */
  const lum = (c) => c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  /** WCAG contrast ratio */
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  /** Visible on screen */
  const shown = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getClientRects().length > 0;
  /** Element as tag#id.class */
  const name = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + [...e.classList].map((c) => '.' + c).join('');
  /** Parent and element */
  const where = (e) => (e.parentElement ? name(e.parentElement) + ' > ' : '') + name(e);
  /** First words of a text */
  const short = (s) => String(s).replace(/\\s+/g, ' ').trim().slice(0, 40);
  /** Painted colour behind an element and the opacity its text is drawn with. */
  const painted = (e) => { const chain = []; for (let n = e; n; n = n.parentElement) chain.unshift(n);
    let back = rgba(getComputedStyle(document.documentElement).colorScheme.includes('dark') ? '#121212' : '#fff').slice(0, 3), alpha = 1;
    for (const n of chain) {
      const s = getComputedStyle(n), c = rgba(s.backgroundColor);
      alpha *= Number(s.opacity);
      if (c[3] > 0) back = mix(back, c, c[3] * alpha);
    }
    return { back, alpha }; };
  /** The open window, else the page */
  const dialogRoot = () => document.querySelector('dialog[open]') || document.body;
  /** Every text on the screen as [parent element, text] */
  const texts = () => { const w = document.createTreeWalker(dialogRoot(), NodeFilter.SHOW_TEXT), out = [];
    for (let t = w.nextNode(); t; t = w.nextNode()) { const e = t.parentElement;
      if (t.data.trim() && !e.closest('svg, script, style, option, noscript') && shown(e)) out.push([e, t.data]); }
    return out; };
  /** Visible matches */
  const all = (sel) => [...dialogRoot().querySelectorAll(sel)].filter(shown);

  /** Text against what is painted behind it */
  function contrast(found) {
    for (const [e, text] of texts()) {
      if (!/[\\p{L}\\p{N}]/u.test(text) || e.closest(':disabled, [aria-hidden="true"]')) continue;
      const s = getComputedStyle(e), size = parseFloat(s.fontSize), large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
      const { back, alpha } = painted(e), c = rgba(s.color), r = ratio(mix(back, c, c[3] * alpha), back);
      if (r < (large ? 3 : 4.5) - 0.005) found.push('contrast ' + r.toFixed(2) + ' ' + where(e) + ' "' + short(text) + '"');
    }
  }
  /** A link inside a sentence is as tall as its line (WCAG exception). */
  const inSentence = (e) => e.tagName === 'A' && getComputedStyle(e).display === 'inline'
    && [...e.parentElement.childNodes].some((n) => n.nodeType === 3 && n.data.trim().length > 1);
  /** Finger targets */
  function targets(found) {
    for (const e of all('button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button]')) {
      if (e.disabled || inSentence(e)) continue;
      const box = (/^(checkbox|radio)$/.test(e.type) && e.closest('label')) || e, r = box.getBoundingClientRect();
      const high = e.matches('.calendar-it') && matchMedia('(pointer: fine)').matches && innerWidth > 520 ? ${DENSE_MIN_PX} : TAP;
      if (r.width < TAP - 0.5 || r.height < high - 0.5) {
        const size = Math.round(r.width) + 'x' + Math.round(r.height);
        found.push('target ' + size + ' ' + where(e) + ' "' + short(e.textContent || e.value || e.ariaLabel) + '"');
      }
    }
  }
  /** Icons in text buttons */
  function icons(found) {
    for (const svg of all('button svg, a svg, .btn svg, summary svg')) {
      const host = svg.closest('button, a, summary, .btn'), s = getComputedStyle(svg), r = svg.getBoundingClientRect();
      if (!host.textContent.trim()) continue;
      const own = svg.querySelector('[fill], [stroke]') || svg.hasAttribute('fill') || svg.hasAttribute('stroke');
      const black = s.fill === 'rgb(0, 0, 0)' && s.stroke === 'none';
      if (!own && (black || r.width > 40)) found.push('icon unstyled ' + where(host) + ' "' + short(host.textContent) + '"');
    }
  }
  /** Links in the colour of the browser */
  function links(found) {
    for (const a of all('a[href]')) if (BROWSER_LINKS.includes(getComputedStyle(a).color)) found.push('link colour ' + where(a) + ' "' + short(a.textContent) + '"');
  }
  /** Raw Markdown marks */
  function markdown(found) {
    for (const [e, text] of texts()) if (!e.closest('code, pre, textarea, .upd-cmd') && MARKDOWN.test(text)) found.push('markdown ' + where(e) + ' "' + short(text) + '"');
  }
  /** Width of a text in this font */
  const textWidth = (text, s) => { ctx.font = s.font || s.fontWeight + ' ' + s.fontSize + ' ' + s.fontFamily; return ctx.measureText(text).width; };
  /** Room inside the padding */
  const inner = (e, s) => e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
  /** Room a closed select needs for its arrow */
  const ARROW = 18;
  /** Texts wider than their field or menu */
  function cut(found) {
    for (const e of all('input[placeholder], textarea[placeholder], select')) {
      const s = getComputedStyle(e), text = e.tagName === 'SELECT' ? (e.selectedOptions[0]?.textContent || '') : e.value ? '' : e.placeholder;
      const room = inner(e, s) - (e.tagName === 'SELECT' ? ARROW : 0);
      const width = textWidth(text.trim(), s);
      if (e.tagName === 'TEXTAREA' || width <= room + 1) continue;
      found.push('cut ' + where(e) + ' "' + short(text) + '" needs ' + Math.round(width) + ' of ' + Math.round(room));
    }
    for (const e of all('.tabbar *, .subnav *, .seg *, .menu-list *'))
      if (getComputedStyle(e).textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1) found.push('cut ' + where(e) + ' "' + short(e.textContent) + '"');
  }
  /** Run all checks */
  window.__scan = () => { const found = []; for (const check of [contrast, targets, icons, links, markdown, cut]) check(found); return [...new Set(found)]; };
})()`;

/**
 * Run every check on what the page shows now (the open window if there is one).
 * @param {{ evalInPage: (code: string) => Promise<any> }} edge connection
 * @returns {Promise<string[]>} findings, empty when clean
 */
export async function uiScan(edge) {
  await edge.evalInPage(SCAN);
  const finite = 'document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))';
  await edge.evalInPage(`(async () => { await Promise.allSettled(${finite}.map((a) => a.finished)); })()`);
  const found = await edge.evalInPage('window.__scan()');
  if (!Array.isArray(found)) throw new Error('ui scan did not run');
  return found;
}
