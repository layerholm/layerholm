'use strict';
/*
 * Layerholm – colour alarms (shopping list › Farb-Alarm): warn when one material in one colour runs short, over all manufacturers. The server computes
 * the shortage into the order suggestion (lib/inventory/color-alarms.js).
 */
// Prefix: colorAlarm – global names in this file start with colorAlarm… (tools/global-names.mjs checks this)

/** One saved alarm with its remove button. @param {any} a @param {number} i @returns {string} HTML */
const colorAlarmRowHtml = (a, i) => `<div class="item"><span class="grow"><b>${esc(a.material)} in ${esc(a.color)}</b>
  <div class="line2">unter ${fmtNum(a.min, 0)} ${a.unit === 'g' ? 'g' : a.min === 1 ? 'Rolle' : 'Rollen'}</div></span>
  <button type="button" class="icon-btn" data-alarm-del="${i}" aria-label="Alarm löschen" title="Alarm löschen">${ICON.close}</button></div>`;

/** The window: saved alarms and the fields for a new one. @param {any[]} alarms @returns {string} HTML */
const colorAlarmBodyHtml = (alarms) => `<p class="muted small" data-css="margin-top:0">Die App zählt über alle Hersteller und rechnet mit, was unterwegs
  ist oder auf dem Einkaufszettel steht. „PLA“ zählt PLA Matte und PLA+ mit, PLA CF nicht.</p>
  <div class="card">${alarms.map(colorAlarmRowHtml).join('') || '<div class="empty">Noch kein Alarm.</div>'}</div>
  <div class="form-grid"><label class="field">Material<input type="text" name="material" list="dl-material" placeholder="PLA"></label>
    <label class="field">Farbe<select name="color">${COLOR_FLOW.map((c) => `<option>${c}</option>`).join('')}</select></label>
    <label class="field">Warnen unter<input type="text" inputmode="numeric" name="min" placeholder="500"></label>
    <label class="field">Einheit<select name="unit"><option value="g">Gramm</option><option value="spools">Rollen</option></select></label></div>`;

/** Change the alarms as they are now on the server and keep the answer. @param {(list: any[]) => any[]} change @returns {Promise<void>} */
async function colorAlarmSave(change) {
  const list = (await api('GET', 'settings')).color_alarms || [];
  state.settings = await api('PUT', 'settings', { color_alarms: change(list) });
}

/** Open the window „Farb-Alarm“. @returns {Promise<void>} */
async function colorAlarmDialog() {
  const alarms = (await api('GET', 'settings')).color_alarms || [];
  formOpenModal({
    title: 'Farb-Alarm', body: colorAlarmBodyHtml(alarms), submitLabel: 'Alarm anlegen', cancelLabel: 'Schließen',
    /** Save the new alarm. @param {Record<string, any>} d @returns {Promise<boolean>} false = the window stays open */
    onSubmit: async (d) => {
      const alarm = { material: String(d.material || '').trim(), color: d.color, unit: d.unit, min: parseNum(d.min) };
      if (!alarm.material || !(alarm.min > 0)) { toast('Material und Menge angeben'); return false; }
      await colorAlarmSave((list) => [...list, alarm]);
      toast('Alarm angelegt');
      return true;
    },
  });
  $$('#modal [data-alarm-del]').forEach((b) => b.addEventListener('click', lockedClick(async () => {
    const gone = JSON.stringify(alarms[Number(b.dataset.alarmDel)]);
    await colorAlarmSave((list) => list.filter((a) => JSON.stringify(a) !== gone));
    await colorAlarmDialog();
  })));
}
