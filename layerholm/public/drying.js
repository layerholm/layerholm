'use strict';
/* Layerholm – drying log per spool: when it was dried, for how long and at which temperature. */
// Prefix: drying – global names in this file are called drying… or DRYING_… (tools/global-names.mjs checks this)

/* ================= Drying log per spool ================= */
/**
 * One row in the drying log with a delete button.
 * @param {WkzDryEntry} entry
 * @returns {string} HTML
 */
function dryingRowHtml(entry) {
  const details = [entry.minutes ? pagesFmtDur(entry.minutes * 60) : 'Dauer unbekannt', entry.temp ? `${fmtNum(entry.temp)} °C` : '', entry.place,
    entry.wh ? `${fmtNum(entry.wh / 1000,
    2)} kWh` : '', entry.note].filter(Boolean).join(' · ');
  return `<div class="item"><span class="grow"><b>${fmtDate(entry.date)}</b>${entry.source === 'ams' ? ' <span class="pill new">' + terms('Mehrfarb-Einheit') + '</span>' : ''}
      <div class="line2">${esc(details)}</div></span>
      <button type="button" class="icon-btn" data-drdel="${entry.id}" data-leave aria-label="Eintrag löschen">${ICON.trash}</button></div>`;
}

/**
 * Dialog content: summary, existing entries, form for a new one.
 * @param {WkzDryEntry[]} log
 * @returns {string} HTML
 */
function dryingLogBodyHtml(log) {
  const totalHours = log.reduce((sum, x) => sum + (x.minutes || 0), 0) / 60;
  const summary = log.length ? `${log.length}× getrocknet${totalHours ? `, zusammen ${fmtNum(totalHours,
    1)} h` : ''}. Trocknet ${terms('eine Mehrfarb-Einheit')} mit dieser Rolle, trägt die App es selbst ein.` : 'Noch nie getrocknet eingetragen.';
  return `${illustrationsHtml('dry')}<p class="muted small" data-css="margin-top:0">${summary}</p>
      ${log.length ? `<div class="card" data-css="max-height:28vh;overflow:auto;margin-bottom:10px">${log.map(dryingRowHtml).join('')}</div>` : ''}
      <div class="section-title"><span>Trocknen eintragen</span></div>
      <div class="form-grid">
        <label class="field">Datum<input type="date" name="date" value="${today()}"${dateAttrs()}></label>
        <label class="field">Dauer (Stunden)<input type="text" inputmode="decimal" name="hours" placeholder="z. B. 8"></label>
        <label class="field">Temperatur (°C)<input type="text" inputmode="numeric" name="temp" placeholder="z. B. 55"></label>
        <label class="field">Womit<input type="text" name="place" placeholder="z. B. Sunlu S4, Ofen, ${terms('Mehrfarb-Einheit')}" list="dl-dryplace"></label>
        <label class="field full">Notiz<input type="text" name="note" placeholder="z. B. knisterte vorher"></label>
      </div><datalist id="dl-dryplace"><option value="Filamenttrockner">
        <option value="${terms('Mehrfarb-Einheit')}"><option value="Backofen"><option value="Dörrautomat"></datalist>`;
}

/**
 * View and add to the drying log of a spool.
 * @param {Spool} s spool
 * @returns {Promise<void>}
 */
async function dryingShowLog(s) {
  let log = [];
  try { log = await api('GET', `drylog?spool=${s.id}`); } catch (e) {
    fail(e);
    return;
  }
  formOpenModal({ title: `Trocknen: ${stockSpoolTitle(s)}`,
    body: dryingLogBodyHtml(log),
    submitLabel: 'Eintragen',
    /** Add a drying run for the spool. */
    async onSubmit(d) {
      await api('POST', 'drylog', { spool_id: s.id, ...d });
      toast('Eingetragen');
      stockRefresh();
    },
  });
  $$('#modal [data-drdel]').forEach((button) => button.addEventListener('click', lockedClick(async () => {
    if (!confirm('Eintrag löschen? Das geht nicht rückgängig.')) return;
    const close = formOwnWindow();
    try {
      await api('DELETE', `drylog/${button.dataset.drdel}`);
      if (close()) dryingShowLog(s);
    } catch (e) { fail(e); }
  })));
}
