'use strict';
/* Layerholm – badges (badges page): milestones of the workshop. They belong to the installation. What this device has already reported, it remembers itself. */
// Prefix: badges – global names of this file are called badges… or BADGES_… (tools/global-names.mjs checks this)

/** Words and icon of each badge by id (ids come from lib/billing/badges.js). */
const BADGES_TEXT = {
  first_print: ['printer', 'Erster Druck', 'Dein erster Druck ist erfasst.'],
  prints_10: ['printer', '10 Drucke', 'Zehn Drucke sind erfasst.'],
  prints_100: ['printer', '100 Drucke', 'Hundert Drucke sind erfasst.'],
  prints_1000: ['trophy', '1000 Drucke', 'Tausend Drucke sind erfasst.'],
  filament_1kg: ['stock', '1 kg Filament', 'Du hast ein Kilogramm Filament verdruckt.'],
  filament_10kg: ['stock', '10 kg Filament', 'Du hast zehn Kilogramm Filament verdruckt.'],
  filament_100kg: ['stock', '100 kg Filament', 'Du hast hundert Kilogramm Filament verdruckt.'],
  hours_100: ['clock', '100 Druckstunden', 'Deine Drucker liefen zusammen 100 Stunden.'],
  first_spool_empty: ['empty-spool', 'Erste Rolle leer', 'Du hast eine Rolle ganz aufgebraucht.'],
  scale_used: ['balance', 'Waage benutzt', 'Die Waage hat eine Rolle gewogen.'],
  streak_30: ['medal', '30 Tage ohne Fehldruck', '30 Tage lang ist kein Druck misslungen, bei mindestens 10 Drucken.'],
};
/** Unit words for the progress line (a space first, or nothing when the title says it). */
const BADGES_UNITS = { prints: '', kg: ' kg', hours: ' Stunden', spools: '', readings: '', days: ' Tagen' };
/** Key in localStorage: ids of badges this device has already announced. */
const BADGES_SEEN_KEY = 'badgesSeen';
const BADGES_PERCENT = 100;

/**
 * One badge as a card.
 * @param {{ id: string, unit: string, target: number, value: number, earned: boolean }} b badge from GET badges
 * @returns {string} HTML
 */
function badgesCardHtml(b) {
  const [icon, title, text] = BADGES_TEXT[b.id] || ['medal', b.id, ''];
  const width = Math.round((b.value / b.target) * BADGES_PERCENT);
  const progress = b.earned ? '<div class="small bd-done">Erreicht</div>'
    : `<div class="bar"><i data-css="width:${width}%;background:var(--accent)"></i></div>
    <div class="small muted">${b.unit === 'kg' && b.value < 1 ? fmtKg(b.value) : fmtNum(b.value, 1)} von ${fmtNum(b.target, 0)}${BADGES_UNITS[b.unit] || ''}</div>`;
  return `<div class="card card-pad bd-card${b.earned ? ' earned' : ''}"><div class="bd-icon" aria-hidden="true">${iconHtml(icon)}</div><b>${title}</b>
    <div class="small">${text}</div>${progress}</div>`;
}

/** Badges page. @returns {Promise<void>} */
async function renderBadges() {
  routerSetTitle('Abzeichen');
  let r;
  try { r = await api('GET', 'badges'); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  routerSetTopinfo(`${r.earned} von ${r.total}`);
  view.innerHTML = `<p class="muted small">Die Abzeichen gehören zu deiner Werkstatt und gelten für alle, die sie nutzen. Ein Abzeichen bleibt, auch wenn du alte Drucke löschst.
    Die App berechnet sie aus deinen eigenen Daten und sendet nichts nach außen.</p><div class="bd-grid">${r.badges.map(badgesCardHtml).join('')}</div>`;
  badgesRemember(r);
}

/**
 * Remember on this device which badges it has shown.
 * @param {{ badges: { id: string, earned: boolean }[] }} r answer of GET badges
 * @returns {void}
 */
function badgesRemember(r) {
  try { localStorage.setItem(BADGES_SEEN_KEY, JSON.stringify(r.badges.filter((b) => b.earned).map((b) => b.id))); } catch { /* storage blocked: the notice may come again */ }
}

/**
 * Ids this device has already announced, or null when it never checked.
 * @returns {string[]|null}
 */
function badgesSeen() {
  try { return JSON.parse(localStorage.getItem(BADGES_SEEN_KEY) || 'null'); } catch { return null; /* unreadable: counts as never checked */ }
}

/**
 * After start: announce badges earned since the last check with a short notice. The first check on a device stays silent.
 * @returns {Promise<void>}
 */
async function badgesCheckNew() {
  if (!feat('badges')) return;
  try {
    const r = await api('GET', 'badges'), seen = badgesSeen();
    const fresh = seen ? r.badges.filter((b) => b.earned && !seen.includes(b.id)) : [];
    if (fresh.length) {
      const names = fresh.map((b) => (BADGES_TEXT[b.id] || [])[1] || b.id).join(', ');
      toastWhenFree(`${fresh.length > 1 ? 'Neue Abzeichen' : 'Neues Abzeichen'}: ${names}`, 'Ansehen', () => { location.hash = '#badges'; }, () => badgesRemember(r));
      return;
    }
    badgesRemember(r);
  } catch (e) { console.warn(e); }
}
ROUTES['badges'] = renderBadges;
