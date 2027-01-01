'use strict';
/*
 * Layerholm – overview page (route analysis): spending, consumption, prints, costs per printer, range
 * and warranties as tiles and small charts. Spending, prints, consumption and costs apply to the chosen period
 * (period.js, default: all); stock, coverage and warranties always from today on.
 */
// Prefix: analysis – global names in this file are called analysis… or ANALYSIS_… (tools/global-names.mjs checks this)

/* ---------- View: overview ---------- */
/**
 * Chart per bar of the period (month, day or year); the user chooses the type.
 * @param {string} id key of the chart (for the remembered type)
 * @param {string} title name for table and screen reader
 * @param {string[]} buckets bars, oldest first
 * @param {Record<string, number>} values bar → value
 * @param {{ format: (v: number) => string, unit: string }} how value as text and column name of the table
 * @returns {string} HTML
 */
const analysisPeriodChart = (id, title, buckets, values, how) => chartsHtml({ id, title, labels: buckets.map((m) => periodBarTitle(m)),
  xlabels: analysisAxisTexts(buckets), values: buckets.map((m) => values[m] || 0), format: how.format, unit: how.unit });
/** Axis texts of the bars; when a month name would come twice (more than a year), month and year („1/25“). @param {string[]} buckets @returns {string[]} */
function analysisAxisTexts(buckets) {
  const texts = buckets.map((m) => periodBarText(m)), twice = new Set(texts.filter(Boolean)).size < texts.filter(Boolean).length;
  if (!twice) return texts;
  return buckets.map((m) => { const [year, month] = m.split('-'); return `${Number(month)}/${year.slice(-2)}`; });
}
/**
 * Spending per year, split into filament, hotends and other
 * @param {Array<{year: string, cat: string, amount: number}>} byYear stats.byYear
 * @returns {Map<string, AppYearSpending>}
 */
function analysisSpendingByYear(byYear) {
  const years = new Map();
  for (const r of byYear) {
    const y = r.year || '–';
    if (!years.has(y)) years.set(y, { total: 0, Filament: 0, 'Düsen & Hotends': 0, other: 0 });
    const o = years.get(y);
    o.total += r.amount;
    if (r.cat === 'Filament' || r.cat === 'Düsen & Hotends') o[r.cat] += r.amount; else o.other += r.amount;
  }
  return years;
}
/**
 * Target when tapping a category: stock, hotends or the filtered costs page.
 * @param {string} c category
 * @returns {string} address (#…)
 */
const analysisCategoryLink = (c) => (c === 'Filament' ? '#stock' : c === 'Düsen & Hotends' ? '#nozzles' : '#costs?cat=' + encodeURIComponent(c));
/**
 * Bars of spending per category.
 * @param {AppStats} st
 * @returns {string} HTML
 */
function analysisCategoriesHtml(st) {
  return `
    <div class="section-title"><span>Nach Kategorie</span></div>
    <div class="card card-pad">${chartsHtml({ id: 'spend_category', title: 'Ausgaben nach Kategorie', labels: st.byCategory.map((c) => c.cat), values:
      st.byCategory.map((c) => c.amount),
      hrefs: st.byCategory.map((c) => analysisCategoryLink(c.cat)), format: fmtEur, share: true, horizontal: true, unit: 'Betrag' })}</div>`;
}
/**
 * Waste of the failed prints; with open prints the text names the grams the percentage refers to and the open grams.
 * @param {{ failed_grams: number, unrated_g?: number, marked_g?: number }} p
 * @param {number} ratedGrams
 * @param {number} rate percent of the rated grams
 * @returns {string} HTML
 */
function analysisWasteText(p, ratedGrams, rate) {
  const waste = `Ausschuss ${fmtNum(p.failed_grams, 1)} g`;
  if (!p.unrated_g && !p.marked_g) return `${waste} Filament (${rate} %)`;
  const open = p.unrated_g ? ` · ${fmtNum(p.unrated_g, 1)} g noch nicht bewertet` : '';
  return `${waste} von ${fmtNum(ratedGrams, 1)} g bewertetem Filament (${rate} %)${open}`;
}
/**
 * Waste per material. With open prints the percentage stands next to the rated grams, the open grams have their own column.
 * @param {{ material?: string, grams: number, rated_g: number, failed: number }[]} rows
 * @returns {string} HTML
 */
function analysisFailMaterialHtml(rows) {
  if (!rows.length) return '';
  /** Grams of prints nobody has rated yet. */
  const open = (m) => m.grams - m.rated_g, split = rows.some((m) => open(m) > 0);
  /** Lost grams and their share of the rated grams. */
  const failed = (m) => (m.failed ? `${fmtNum(m.failed, 1)} g (${fmtPct(Math.round((m.failed / m.rated_g) * 100))})` : '–');
  /** Table row of a material. */
  const row = (m) => `<tr><td>${esc(m.material || '–')}</td><td>${fmtNum(split ? m.rated_g : m.grams, 1)} g</td><td>${failed(m)}</td>${split
    ? `<td>${open(m) > 0 ? `${fmtNum(open(m), 1)} g` : '–'}</td>` : ''}</tr>`;
  return `<div class="tbl-wrap" data-css="margin-top:8px"><table class="tbl"><tr><th>Material</th><th>${split ? 'Bewertet' : 'Gedruckt'}</th><th>Fehldruck</th>${split
    ? '<th>Noch offen</th>' : ''}</tr>${rows.map(row).join('')}</table></div>`;
}
/**
 * Key figures of the prints with failed-print rate, reasons and waste per material.
 * @param {AppInsights} ins
 * @returns {string} HTML
 */
function analysisPrintStatsHtml(ins) {
  const p = ins.prints;
  const rated = p.count - (p.unrated || 0) - (p.marked || 0), ratedGrams = p.grams - (p.unrated_g || 0) - (p.marked_g || 0);
  const failRate = rated ? Math.round((p.failed / rated) * 100) : 0;
  const failGramRate = ratedGrams > 0 ? Math.round((p.failed_grams / ratedGrams) * 100) : 0;
  return `
      <div class="small">Fehldrucke: <b class="${failRate > 10 ? 'bad-txt' : ''}">${p.failed} von ${rated} (${fmtPct(failRate)})</b>
        ${p.unrated ? ` · ${p.unrated} noch nicht bewertet` : ''}${p.marked ? ` · ${p.marked} Test oder Abbruch` : ''}${p.partial
        ? ` <span class="muted">(davon ${p.partial} teilweise)</span>` : ''} · ${analysisWasteText(p, ratedGrams, failGramRate)} · ${fmtEur(p.failed_cost)}</div>
      ${ins.fail_reasons && ins.fail_reasons.length ? `<div class="small muted" data-css="margin-top:4px">Gründe: ${ins.fail_reasons.map((r) => `${esc(r.reason)} ${r.n}×`).join(
        ' · ')}</div>` : ''}
      ${analysisFailMaterialHtml(ins.fail_by_material)}
      ${stockFailAnalysis(ins)}`;
}
/** Costs per print hour; with several printers depreciation and power for each one. @param {CostRates} rates @returns {string} HTML */
function analysisRatesHtml(rates) {
  const source = rates.consumables_source === 'real' ? 'aus echten Kosten' : 'Pauschale';
  const material = `Verbrauchsmaterial ${fmtEur(rates.consumables_per_h)} (${source})`;
  const note = rates.power_note ? `<br>${esc(rates.power_note)}` : '';
  if (!rates.per_printer?.length) return `Kosten pro Stunde: Anteil Druckerpreis ${fmtEur(rates.depreciation_per_h)} · ${material} · Strom ${fmtEur(rates.power_per_h)}${note}`;
  return `Kosten pro Stunde, für alle Drucker: ${material}<br>${analysisPrinterRatesHtml(rates.per_printer)}${note}`;
}
/** One line per printer. @param {{ name: string, depreciation_per_h: number, power_per_h: number }[]} list @returns {string} HTML */
const analysisPrinterRatesHtml = (list) => list.map((p) => `${esc(p.name)}: Anteil Druckerpreis ${fmtEur(p.depreciation_per_h)} · Strom ${fmtEur(p.power_per_h)}`).join('<br>');
/**
 * "Prints" section; without recorded prints a note on recording the first one.
 * @param {AppInsights} ins
 * @returns {string} HTML
 */
function analysisPrintsHtml(ins) {
  return `
    <div class="section-title"><span>Drucke</span><a class="small"${featHref('#prints')}>${routeOff('prints') ? '' : 'alle ›'}</a></div>
    <div class="card card-pad">
      ${ins.prints.count ? analysisPrintStatsHtml(ins) : ins.period && !ins.period.all ? '<span class="muted">Keine Drucke in diesem Zeitraum.</span>'
    : `<span class="muted">Noch keine Drucke erfasst. ${routeOff('print') ? '' : '<a href="#print">Ersten Druck erfassen ›</a>'}</span>`}
      <div class="muted small" data-css="margin-top:8px">${analysisRatesHtml(ins.rates)}</div>
    </div>`;
}
/** Rows of a printer card with what was bought; none for `Nur ansehen`. @param {any} pr @param {boolean} all without period limit @returns {string} */
function analysisPurchaseRowsHtml(pr, all) {
  if (pr.total === undefined) return '';
  return `<tr><td>Anschaffung${pr.purchase_date ? ` <span class="muted small">(${fmtDate(pr.purchase_date)})</span>` : ''}</td>
          <td data-css="text-align:right">${all || pr.price ? fmtEur(pr.price) : '<span class="muted small">nicht im Zeitraum</span>'}</td></tr>
        ${pr.ams_price ? `<tr><td>${terms('Mehrfarb-Einheit')} <span class="muted small">(Anschaffung laut Kaufbeleg)</span></td><td data-css="text-align:right">${fmtEur(
          pr.ams_price)}</td></tr>` : ''}
        <tr><td>Zubehör, Ersatzteile, Hotends <span class="muted small">(${pr.items.length} Posten)</span></td><td data-css="text-align:right">${fmtEur(pr.extras)}</td></tr>`;
}
/**
 * Cost card of a printer: purchase, accessories, filament, electricity and assigned items.
 * @param {AppPrinterCost} pr
 * @param {boolean} all without period limit („bisher zusammen“)
 * @returns {string} HTML
 */
function analysisPrinterCostCardHtml(pr, all) {
  return `
    <div class="card card-pad" data-css="margin-bottom:10px">
      <div data-css="display:flex;justify-content:space-between;gap:8px;align-items:baseline"><b>${iconHtml('printer')} ${esc(pr.name)}${pr.active
        ? '' : ' <span class="pill">inaktiv</span>'}</b>${pr.total === undefined ? '' :
           `<span><span class="muted small">${all ? 'bisher zusammen' : 'im Zeitraum'} </span><b>${fmtEur(pr.total)}</b></span>`}</div>
      <div class="tbl-wrap" data-css="margin-top:6px"><table class="tbl">
        ${analysisPurchaseRowsHtml(pr, all)}
        <tr><td>Filament <span class="muted small">(${counted(pr.prints, 'Druck', 'Drucke')} · ${fmtWeight(pr.grams, 2)})</span></td><td data-css="text-align:right">${fmtEur(
          pr.material)}</td></tr>
        <tr><td>Strom <span class="muted small">(${pagesFmtHours(pr.hours)} Druckzeit${pr.kwh ? ` · gemessen: ${fmtNum(pr.kwh,
          1)} kWh · ohne Messung pauschal` : ''})</span></td><td data-css="text-align:right">${fmtEur(pr.power)}</td></tr>
      </table></div>
      ${purchaseReceiptSummaryHtml('printer', pr.id)}
      ${pr.hours && pr.extras !== undefined ? `<div class="muted small" data-css="margin-top:4px">Laufende Kosten pro Druckstunde: ${fmtEur((pr.extras + pr.material +
        pr.power) / pr.hours)} (Zubehör, Filament, Strom; ohne Anschaffung)</div>` : ''}
      ${pr.items.length ? `<details data-css="margin-top:6px"><summary class="small">Zugeordnete Posten</summary><div class="small">${pr.items.map((x) =>
        `<div class="item" data-css="padding:4px 0"><span class="grow">${esc(x.label)}<div class="line2">${esc([fmtDate(x.date), x.cat].filter(Boolean).join(
          ' · '))}</div></span><span>${fmtPaid(x.price)}</span></div>`).join(
            '')}</div></details>` : '<div class="muted small" data-css="margin-top:4px">Noch nichts zugeordnet: bei Ausgaben oder Hotends „Gehört zu Drucker“ wählen.</div>'}
    </div>`;
}
/**
 * Costs per printer; empty if no printers are set up.
 * @param {AppInsights} ins
 * @returns {string} HTML
 */
function analysisPrinterCostsHtml(ins) {
  if (!(ins.by_printer && ins.by_printer.printers.length)) return '';
  const all = !ins.period || ins.period.all;
  return `
    <div class="section-title"><span>Kosten je Drucker</span><a class="small"${featHref('#costs')}>${routeOff('costs') ? '' : 'Zuordnen ›'}</a></div>
    ${ins.by_printer.printers.map((pr) => analysisPrinterCostCardHtml(pr, all)).join('')}
    ${ins.by_printer.unassigned_expenses ? `<div class="muted small" data-css="margin:-4px 2px 10px">Ohne Drucker-Zuordnung: ${fmtEur(
      ins.by_printer.unassigned_expenses)} Zubehör und Sonstiges.</div>` : ''}`;
}
/**
 * Bars of the filament consumption in the period.
 * @param {AppInsights} ins
 * @param {AppPeriod} zr period with bars
 * @returns {string} HTML
 */
function analysisUsageHtml(ins, zr) {
  const kgMap = Object.fromEntries(ins.months.map((m) => [m.month, m.kg]));
  const kgSum = zr.buckets.reduce((s, m) => s + (kgMap[m] || 0), 0);
  return `
    <div class="section-title"><span>Filament-Verbrauch (${esc(periodText(zr))})</span><span>${fmtKg(kgSum, 2)}</span></div>
    <div class="card card-pad">
      ${ins.usage_since ? `${analysisPeriodChart('usage_period', 'Filament-Verbrauch', zr.buckets, kgMap, { format: (v) => fmtKg(v, 2), unit: 'kg' })}
      <div class="muted small" data-css="margin-top:6px">Gezählt seit ${fmtDate(ins.usage_since)} aus erfassten Drucken, Restgewicht-Änderungen und verbrauchten Rollen.</div>`
    : '<span class="muted small">Layerholm zählt den Verbrauch mit, sobald du Drucke erfasst oder Restgewichte änderst.</span>'}
    </div>`;
}
/**
 * Consumption per material as bars including the value of the material used.
 * @param {AppInsights} ins
 * @returns {string} HTML, empty without data
 */
function analysisUseByMaterialHtml(ins) {
  if (!(ins.use_by_material && ins.use_by_material.length)) return '';
  const title = ins.period ? periodText(ins.period) : '12 Monate';
  return `
    <div class="section-title"><span>Verbraucht nach Material (${esc(title)})</span></div>
    <div class="card card-pad">${chartsHtml({ id: 'usage_material', title: 'Verbrauch nach Material', labels: ins.use_by_material.map((u) => u.material), values:
      ins.use_by_material.map((u) => u.kg),
      format: (v) => fmtKg(v, 2), share: true, horizontal: true, unit: 'kg' })}
      <div class="muted small" data-css="margin-top:6px">Materialwert verbraucht: ${fmtEur(ins.use_by_material.reduce((s, u) => s + (u.cost || 0), 0))}</div></div>`;
}
/**
 * What the stocktakings could not find, apart from the consumption; only if there is any.
 * @param {AppInsights} ins
 * @returns {string} HTML, empty without a shortfall
 */
function analysisShortfallHtml(ins) {
  const lost = ins.shortfall;
  if (!lost) return '';
  return `
    <div class="card" data-css="margin-top:10px"><div class="item"><span class="grow"><b>Fehlbestand</b>
      <div class="line2">${counted(lost.spools, 'Rolle', 'Rollen')} bei der Inventur nicht gefunden (${esc(ins.period ? periodText(ins.period) : '12 Monate')})</div></span>
      <span class="small"><b>${fmtWeight(lost.g)}</b> · ${fmtEur(lost.cost)}</span></div></div>`;
}
/**
 * Most-used colors and projects by cost; missing parts are dropped.
 * @param {AppInsights} ins
 * @returns {string} HTML
 */
function analysisColorsProjectsHtml(ins) {
  const title = ins.period ? periodText(ins.period) : '12 Monate';
  return `
    ${ins.use_by_color && ins.use_by_color.length ? `
    <div class="section-title"><span>Meistgenutzte Farben (${esc(title)})</span></div>
    <div class="card">${ins.use_by_color.map((u) => `
      <div class="item">${spoolDot(u, 'sm')}<span class="grow"><b>${esc([u.material, u.color].filter(Boolean).join(' '))}</b><div class="line2">${esc(u.manufacturer
        || '')}</div></span><span class="small"><b>${fmtKg(u.kg, 2)}</b></span></div>`).join('')}</div>` : ''}

    ${ins.top_projects && ins.top_projects.length ? `
    <div class="section-title"><span>Projekte nach Kosten</span><a class="small"${featHref('#projects')}>${routeOff('projects') ? '' : 'alle ›'}</a></div>
    <div class="card">${ins.top_projects.map((p) => `
      <div class="item"><span class="grow"><b>${esc(p.name)}</b>${p.closed
        ? ' <span class="muted small">(abgeschlossen)</span>' : ''}<div class="line2">${p.prints} ${p.prints === 1 ? 'Druck' : 'Drucke'} · ${fmtNum(p.grams, 1)} g ·
          ${pagesFmtHours(
          p.hours)}</div></span><span class="price">${fmtEur(p.cost)}</span></div>`).join('')}</div>` : ''}`;
}
/**
 * Coverage: below 2 weeks red, below ~6 weeks yellow
 * @param {AppInsights} ins
 * @returns {string} HTML, empty without data
 */
function analysisReachHtml(ins) {
  if (!ins.reach.length) return '';
  return `
    <div class="section-title"><span>Reichweite (bei aktuellem Verbrauch)</span></div>
    <div class="card card-pad tbl-wrap"><table class="tbl">
      <tr><th>Sorte</th><th>Vorrat</th><th>pro Woche</th><th>reicht</th></tr>
      ${ins.reach.map((r) => `<tr><td>${esc(r.label)}</td><td>${fmtWeight(r.remaining_g)}</td><td>${fmtNum(r.per_week_g, 0)} g</td>
        <td class="${r.days < 14 ? 'bad-txt' : r.days < 45 ? 'warn-txt' : ''}"><b>${r.days < 14 ? counted(r.days,
            'Tag', 'Tage') : `${Math.round(r.days / 7)} Wochen`}</b></td></tr>`).join('')}
    </table></div>`;
}
/**
 * Spending per bar of the period and table per year.
 * @param {AppStats} st
 * @param {AppPeriod} zr period with bars
 * @returns {string} HTML
 */
function analysisSpendingHtml(st, zr) {
  const mMap = Object.fromEntries(st.byMonth.map((m) => [m.month, m.amount]));
  const years = analysisSpendingByYear(st.byYear);
  return `
    <div class="section-title"><span>Ausgaben (${esc(periodText(zr))})</span><span>${fmtEur(zr.buckets.reduce((s, m) => s + (mMap[m] || 0), 0))}</span></div>
    <div class="card card-pad">${analysisPeriodChart('spend_period', 'Ausgaben', zr.buckets, mMap, { format: fmtEur, unit: 'Betrag' })}</div>

    <div class="section-title"><span>Nach Jahr</span></div>
    <div class="card card-pad tbl-wrap"><table class="tbl">
      <tr><th>Jahr</th><th>Filament</th><th>Hotends</th><th>Sonstiges</th><th>Gesamt</th></tr>
      ${[...years.entries()].map(([y, o]) => `<tr><td>${esc(y)}</td><td>${fmtEur(o.Filament)}</td><td>${fmtEur(o['Düsen & Hotends'])}</td><td>${fmtEur(
        o.other)}</td><td><b>${fmtEur(o.total)}</b></td></tr>`).join('') || '<tr><td colspan="5" class="muted">Noch keine Daten</td></tr>'}
    </table></div>`;
}
/**
 * Tables of the filament spending by material and by manufacturer.
 * @param {AppStats} st
 * @returns {string} HTML
 */
function analysisFilamentTablesHtml(st) {
  /** Price or a dash: nothing priced is no 0,00 €. @param {number|null} n @returns {string} */
  const priceCell = (n) => (n ? fmtEur(n) : '–');
  const paid = st.total !== undefined; // `Nur ansehen` gets no spending, the average prices per roll and kilo stay
  const spentHead = paid ? '<th>Ausgaben</th>' : '', spentCell = (m) => (paid ? `<td>${priceCell(m.spent)}</td>` : '');
  const boughtNote = st.period && !st.period.all ? ` (gekauft ${esc(periodText(st.period))})` : '';
  return `
    <div class="section-title"><span>Filament nach Material${boughtNote}</span></div>
    <div class="card card-pad tbl-wrap"><table class="tbl">
      <tr><th>Material</th><th>Gekauft</th><th>Da</th>${spentHead}<th>Ø Rolle</th><th>€/kg</th></tr>
      ${st.byMaterial.map((m) => `<tr><td>${esc(m.material)}</td><td>${m.bought}</td><td>${m.in_stock}</td>${spentCell(m)}<td>${priceCell(
        m.avg_price)}</td><td>${priceCell(m.per_kg)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Noch keine Daten</td></tr>'}
    </table></div>

    <div class="section-title"><span>Filament nach Hersteller${boughtNote}</span></div>
    <div class="card card-pad tbl-wrap"><table class="tbl">
      <tr><th>Hersteller</th><th>Rollen</th>${spentHead}<th>Ø Rolle</th><th>€/kg</th></tr>
      ${st.byManufacturer.map((m) => `<tr><td>${esc(m.manufacturer)}</td><td>${m.bought}</td>${spentCell(m)}<td>${priceCell(m.avg_price)}</td><td>${priceCell(
        m.per_kg)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Noch keine Daten</td></tr>'}
    </table></div>
    ${paid ? `<p class="muted small" data-css="margin:6px 2px">Ausgaben = Summe aller gekauften Rollen und Proben · Ø Rolle = Durchschnitt der Rollen mit Preis, ohne Proben ·
      €/kg = Preis der Rollen mit Preis geteilt durch ihre Kilo, ohne Proben</p>` : ''}`;
}
/**
 * Warranty: ≤ 30 days red, ≤ 90 days yellow
 * @param {AppInsights} ins
 * @returns {string} HTML, empty without warranties
 */
function analysisWarrantiesHtml(ins) {
  if (!ins.warranties.length) return '';
  const t = today();
  return `
    <div class="section-title"><span>Garantie</span></div>
    <div class="card">${ins.warranties.map((w) => {
    const daysLeft = Math.round((Date.parse(`${w.warranty_until}T12:00:00`) - Date.parse(`${t}T12:00:00`)) / MS_PER_DAY);
    return `<div class="item"><span class="grow"><b>${esc(w.description)}</b><div class="line2">gekauft ${fmtDate(w.date)}${w.order_no ? ` · ${esc(w.order_no)}` : ''}</div></span>
        <span class="small ${daysLeft <= 30 ? 'bad-txt' : daysLeft <= 90 ? 'warn-txt' : 'muted'}">bis ${fmtDate(w.warranty_until)}</span></div>`;
  }).join('')}</div>`;
}
/** Overview page: spending, prints, costs per printer, consumption, range, warranty. @returns {Promise<void>} */
async function renderAnalysis() {
  routerSetTitle('Ausgaben & Verbrauch');
  routerSetTopinfo('');
  chartsBind(view);
  await periodLoad('all', analysisDraw);
}
/** Stock today and used up. @param {any} st @returns {string} */
const analysisStockText = (st) => `Lager heute: ${counted(st.stock.count, 'Rolle', 'Rollen')} im Wert von ${fmtEur(st.stock.value)}`
  + `${st.stock.opened ? ' (angebrochene Rollen mit vollem Kaufpreis)' : ''} · `
  + `${counted(st.used.count, 'Rolle', 'Rollen')} verbraucht (${fmtEur(st.used.value)})`;

/** The large numbers of the period: spending first (not for `Nur ansehen`), then the prints. @param {any} st @param {AppInsights} ins @returns {string} */
function analysisTopHtml(st, ins) {
  const c = /** @type {PeriodCompare} */ (ins.compare);
  const spent = st.total === undefined ? '' : periodTileHtml(fmtEur(st.total), 'Ausgaben', periodChange(st.total, st.previous?.total));
  return `${periodTilesHtml(c, spent)}${periodNotesHtml(c, true)}<div class="muted small stats-notes">${analysisStockText(st)}</div>`;
}
/**
 * Everything else, folded by subject; an opened part stays open (folds.js).
 * @param {any} st
 * @param {AppInsights} ins
 * @param {AppPeriod} zr
 * @returns {string} HTML
 */
function analysisFoldsHtml(st, ins, zr) {
  const paid = st.total !== undefined;
  /** @type {Array<[string, string, string]>} */
  const folds = [['prints', 'Drucke und Fehldrucke', analysisPrintsHtml(ins) + wasteCardHtml(ins.waste, { scan: true })],
    ['usage', 'Filament-Verbrauch', analysisUsageHtml(ins, zr) + analysisUseByMaterialHtml(ins) + analysisShortfallHtml(ins) + analysisColorsProjectsHtml(ins)],
    ['reach', 'Reichweite', analysisReachHtml(ins)],
    ['spend', 'Ausgaben', paid ? analysisCategoriesHtml(st) + analysisSpendingHtml(st, zr) : ''],
    ['printers', 'Kosten je Drucker', analysisPrinterCostsHtml(ins)],
    ['bought', 'Filament nach Material und Hersteller', analysisFilamentTablesHtml(st)],
    ['warranty', 'Garantie', analysisWarrantiesHtml(ins)]];
  return folds.filter(([, , html]) => html.trim()).map(([id, title, html]) => foldKeptHtml(`analysis-${id}`, title, html)).join('');
}
/**
 * Load and draw the overview for a period.
 * @param {string} key period (period.js)
 * @returns {Promise<void>}
 */
async function analysisDraw(key) {
  const q = `?period=${encodeURIComponent(key)}`;
  const [st, ins] = await Promise.all([api('GET', `stats${q}`), api('GET', `insights${q}`), purchaseReceiptLoad(), chartsLoad()]); // purchase receipts for "costs per printer"
  const zr = /** @type {AppPeriod} */ (ins.period);
  view.innerHTML = `
    ${periodSelectionHtml(zr.key, zr.years)}
    ${analysisTopHtml(st, ins)}
    ${analysisFoldsHtml(st, ins, zr)}
    <p data-css="margin-top:18px"><a class="btn block" href="#settings">${iconHtml('gear')} Einstellungen${byRole(', Lagerorte, Backup & Export', '')}</a></p>
    <p><a class="btn block" href="#trash">${iconHtml('trash')} Papierkorb</a></p>`;
  analysisWire();
}
/** Period selection and the look-up of older prints draw the page again. @returns {void} */
function analysisWire() {
  periodBind(view, () => { void renderAnalysis(); });
  wasteWireScan(() => { void renderAnalysis(); });
}
