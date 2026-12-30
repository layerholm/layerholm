'use strict';
/* Layerholm – "Power" page: meter readings per socket, history per day (printing/idle/AMS), costs per month.
   Provides: renderPower, powerDays, power… sub-functions.
   Depends on: basics.js.
   Classic script: all top-level names are global (other scripts use them) – do not rename. */
// Prefix: power – global names in this file start with power… or POWER_… (tools/global-names.mjs checks this)

/* ================= Power ================= */
let powerDays = 30;
const POWER_DAY_CHOICES = [7, 30, 90];
const POWER_COLORS = { print: 'var(--accent)', idle: '#8a9199', ams: '#e8890c' };
const POWER_IDLE_HINT_SHARE = 0.3; // note „Leerlauf ausschalten“ from 30 % idle share on
/** Power: meter readings per socket, history per day (printing / idle / drying), costs per month. @returns {Promise<void>} */
async function renderPower() {
  routerSetTitle('Strom');
  const s = await api('GET', `power/stats?days=${powerDays}`);
  const priceNow = s.tariff ? s.tariff.price_now : s.price;
  routerSetTopinfo(priceNow ? `${fmtNum(priceNow, 2)} €/kWh` : '');
  if (!s.meters.length) {
    view.innerHTML = `<div class="empty">Noch keine Steckdose zugeordnet.<br>
      ${byRole('Trag deine Leisten ein und ordne', 'Ein Admin trägt die Leisten ein und ordnet')} Drucker/${terms('Mehrfarb-Einheiten')}
      den Dosen zu.<br><a href="#settings?g=power&amp;f=pw-outlets">Einstellungen › Strom &amp; Steckdosen</a></div>`;
    return;
  }
  view.innerHTML = powerPageHtml(s);
  $$('[data-pwd]', view).forEach((b) => b.addEventListener('click', () => {
    powerDays = Number(b.dataset.pwd);
    renderPower();
  }));
}
/**
 * "Power" page: total meter reading, per socket, history.
 * @param {PowerStats} s
 * @returns {string} HTML
 */
function powerPageHtml(s) {
  const fmt = powerFormatters(s);
  // sockets without measurement have no meter reading: without any measuring socket there is no total (never 0 kWh)
  const measuring = s.meters.some((m) => m.measured !== false);
  return `
    ${measuring ? powerTotalHtml(s, fmt) : ''}
    <div class="card">${powerMeterRowsHtml(s, fmt)}</div>
    ${measuring || s.since ? powerHistoryCardHtml(s, fmt) : powerUnmeasuredHtml()}
    ${powerFooterHtml(s, fmt)}`;
}
/**
 * Total meter reading of the measuring sockets.
 * @param {PowerStats} s
 * @param {PowerFormatters} fmt
 * @returns {string} HTML
 */
function powerTotalHtml(s, fmt) {
  const metersWh = s.meters.reduce((a, m) => a + (m.wh || 0), 0);
  const some = s.meters.some((m) => m.measured === false);
  return `<div class="card card-pad">
      <div class="muted small">Seit Anschluss der Steckdosen (Zählerstand)</div>
      <div class="big" data-css="font-size:1.6rem">${fmt.kwh(metersWh)} kWh · ${fmt.eur(metersWh)}</div>
      <div class="muted small">gerechnet mit ${s.tariff ? 'dem Grundpreis, weil der Zählerstand keine Uhrzeit hat' : 'dem heutigen Strompreis'} (${fmtNum(s.price, 2)} €/kWh, unter
        <a href="#settings?g=power&amp;f=power_price">Einstellungen › Strom & Steckdosen</a>)${some ? '. Steckdosen, die nicht messen, fehlen in dieser Summe' : ''}</div>
    </div>`;
}
/** Explanation when no socket measures power. @returns {string} HTML */
function powerUnmeasuredHtml() {
  return `<div class="card card-pad" data-css="margin-top:10px">Deine Steckdosen messen keinen Strom, die App schaltet sie nur.
      Für die Druckkosten rechnet sie mit der Watt-Angabe des Druckers (<a href="#settings?g=printer">${terms('Einstellungen › Drucker & Mehrfarb-Einheiten')}</a>).</div>`;
}
/**
 * History card with the choice of days.
 * @param {PowerStats} s
 * @param {PowerFormatters} fmt
 * @returns {string} HTML
 */
function powerHistoryCardHtml(s, fmt) {
  return `<div class="section-title"><span>Verlauf</span><span class="seg">${POWER_DAY_CHOICES.map((n) => `<button type="button" data-pwd="${n}" class="${powerDays === n
      ? 'on' : ''}">${n} Tage</button>`).join('')}</span></div>
    <div class="card card-pad">
      ${s.since ? powerHistoryHtml(s, fmt)
    : '<div class="muted small">Der Verlauf beginnt jetzt. Die App schreibt stündlich mit. Frühere Tage gibt es nur in der Shelly Cloud.</div>'}
    </div>`;
}
/**
 * Sum of a field over all days or months.
 * @param {PowerDay[]} arr
 * @param {string} k field name (print, idle, ams, eur, grid)
 * @returns {number}
 */
const powerSum = (arr, k) => arr.reduce((a, x) => a + x[k], 0);
/** Note below the history when the price depends on the time. @param {{ mode: string, source: string }} t @returns {string} HTML */
const powerTariffNote = (t) => `<div class="muted small">Im Verlauf rechnet die App jede Stunde mit dem Preis, der dann galt.${t.mode === 'ha' && t.source !== 'sensor'
  ? ' Der Sensor liefert gerade keinen aktuellen Preis.' : ''}</div>`;
/** Total consumption (Wh) of a day or month. @param {PowerDay} x @returns {number} */
const powerTotal = (x) => x.print + x.idle + x.ams;
/** kWh display (no decimals from 100 kWh) and costs at today's price @param {PowerStats} s @returns {PowerFormatters} */
function powerFormatters(s) {
  return { kwh: (wh) => fmtNum(wh / 1000, wh >= 100000 ? 0 : 2), eur: (wh) => fmtEur((wh / 1000) * s.price) };
}
/**
 * Meter readings since connection
 * @param {PowerStats} s
 * @param {PowerFormatters} fmt
 * @returns {string} HTML
 */
function powerMeterRowsHtml(s, fmt) {
  return s.meters.map((m) => `<div class="item"><span class="grow"><b>${esc(m.label)}</b><div class="line2">${esc(m.where)}${m.w != null ? ` · gerade ${fmtNum(m.w,
    0)} W` : ''}</div></span>
    <span data-css="text-align:right">${powerMeterValueHtml(m, fmt)}</span></div>`).join('');
}
/**
 * Right side of a meter row.
 * @param {Record<string, any>} m meter
 * @param {PowerFormatters} fmt
 * @returns {string} HTML
 */
function powerMeterValueHtml(m, fmt) {
  if (m.measured === false) return '<span class="muted">misst nicht</span>';
  return m.wh != null ? `${fmt.kwh(m.wh)} kWh<div class="line2">${fmt.eur(m.wh)}</div>` : '<span class="muted">–</span>';
}
/**
 * Bars: printing / idle / drying per day
 * @param {PowerStats} s
 * @param {PowerFormatters} fmt
 * @returns {string} HTML
 */
function powerBarsHtml(s, fmt) {
  const max = Math.max(1, ...s.daily.map(powerTotal));
  return s.daily.map((d) => {
    const total = powerTotal(d);
    const seg = (k) => (d[k] > 0 ? `<i data-css="height:${(d[k] / max) * 100}%;background:${cssCol(POWER_COLORS[k])}"></i>` : '');
    return `<div class="pw-bar" title="${esc(fmtDate(d.date))}: ${fmt.kwh(total)} kWh · ${fmtEur(d.eur)}">${seg('ams')}${seg('idle')}${seg(
      'print')}</div>`;
  }).join('');
}
/**
 * History: daily bars, axis, legend per device, total with PV and idle hints.
 * @param {PowerStats} s
 * @param {PowerFormatters} fmt
 * @returns {string} HTML
 */
function powerHistoryHtml(s, fmt) {
  const per = { print: powerSum(s.daily, 'print'), idle: powerSum(s.daily, 'idle'), ams: powerSum(s.daily, 'ams') };
  const perT = per.print + per.idle + per.ams;
  // Costs: from the server per day/month (including PV share) – for the split per device, the average price derived from it
  const eurT = powerSum(s.daily, 'eur'), gridT = powerSum(s.daily, 'grid');
  const perWh = perT > 0 ? eurT / perT : s.price / 1000;
  const legend = [['print', 'Drucken'], ['idle', 'Drucker Leerlauf'], ['ams', 'Trocknen (' + terms('Mehrfarb-Einheit') + ')']]
    .map(([k, t]) => `<span><i class="pr-dot" data-css="background:${cssCol(POWER_COLORS[k])}"></i>${t} <b>${fmt.kwh(per[k])} kWh</b> · ${fmtEur(per[k] * perWh)}</span>`).join('');
  const pvWh = Math.max(0, perT - gridT);
  return `<div class="pw-chart">${powerBarsHtml(s, fmt)}</div>
        <div class="pw-axis muted small"><span>${esc(fmtDate(s.daily[0].date))}</span><span>heute</span></div>
        <div class="pw-legend small">${legend}</div>${s.tariff ? powerTariffNote(s.tariff) : ''}
        <div data-css="margin-top:8px">Zusammen <b>${fmt.kwh(perT)} kWh · ${fmtEur(eurT)}</b>${s.pv && perT ? `<div class="small">${iconHtml('sun')} davon von der PV ${fmt.kwh(
          pvWh)} kWh (${Math.round((pvWh / perT) * 100)} %), gerechnet mit ${fmtNum(s.pv.feed_in, 3)} €/kWh Einspeisevergütung</div>` : ''}${perT
            && per.idle / perT > POWER_IDLE_HINT_SHARE ? `<div class="muted small">Davon ${Math.round((
              per.idle / perT) * 100)} % Leerlauf des Druckers. Schalte ihn aus, wenn er länger nicht druckt, das spart Strom.</div>` : ''}</div>`;
}
/**
 * Table per month and hints on print costs and recording.
 * @param {PowerStats} s
 * @param {PowerFormatters} fmt
 * @returns {string} HTML
 */
function powerFooterHtml(s, fmt) {
  const months = s.monthly.map((m) => `<tr><td>${esc(new Date(`${m.month}-15`).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }))}</td>
    <td>${fmt.kwh(m.print)}</td><td>${fmt.kwh(m.idle)}</td><td>${fmt.kwh(m.ams)}</td><td><b>${fmtEur(m.eur)}</b></td></tr>`).join('');
  return `
    ${months ? `<div class="section-title"><span>Je Monat</span><span class="muted small">kWh</span></div>
    <div class="card card-pad" data-css="overflow-x:auto"><table class="tbl"><tr><th>Monat</th><th>Drucken</th><th>Leerlauf</th>
      <th>${terms('Mehrfarb-Einheit')}</th><th>Kosten</th>` +
      `</tr>${months}</table></div>` : ''}

    ${s.prints.n ? `<div class="muted small" data-css="margin:10px 2px">${counted(s.prints.n, 'erfasster Druck', 'erfasste Drucke')} mit gemessenem Strom: ${fmt.kwh(
      s.prints.wh)} kWh · ${fmtEur(s.prints.eur)} in den Druckkosten.</div>` : ''}
    ${s.meters.some((m) => m.measured !== false) || s.since ? `<div class="muted small" data-css="margin:10px 2px">Aufgezeichnet${s.since ? ` seit ${esc(fmtDate(
      s.since))}` : ''}. „Seit Anschluss“ ist der Gesamtzähler der Steckdose, auch mit der Zeit vor der App.</div>` : ''}`;
}
