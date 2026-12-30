// Which build plate does a print file ask for, and is such a plate entered as "in the printer"?
// The values are those slicers write into a sliced 3MF: "textured_plate" (plate_N.json) or "Textured PEI Plate" (project setting).
// A value or a plate the app does not know never counts as a match: then the person is asked.

/** Plate kinds: name for the user, values in the file, pattern for name and type of a plate of the app. */
const KINDS = [
  { key: 'supertack', label: 'Cool Plate SuperTack', values: ['supertack_plate', 'supertack plate', 'cool plate supertack'], match: /super\s*tack/i },
  { key: 'textured_cool', label: 'Textured Cool Plate', values: ['textured_cool_plate', 'textured cool plate'], match: /textured cool/i },
  { key: 'cool', label: 'Cool Plate', values: ['cool_plate', 'cool plate'], match: /cool ?plate(?!.*super\s*tack)|kaltbett|cryogrip/i },
  { key: 'engineering', label: 'Engineering Plate', values: ['eng_plate', 'engineering_plate', 'engineering plate'], match: /engineering/i },
  { key: 'smooth', label: 'glatte PEI-Platte (High Temp Plate)', values: ['hot_plate', 'high temp plate'],
    match: /high temp|smooth pei|pei.*\bglatt|\bglatt.*pei/i },
  { key: 'textured', label: 'Textured PEI Plate', values: ['textured_plate', 'textured pei plate'],
    match: /textured pei|pei.*strukturiert|strukturiert.*pei/i },
];
/** A value the app does not know is shown as it stands in the file, without markup characters. */
const LABEL_MAX = 40;

/**
 * The plate a print file asks for.
 * @param {unknown} value bed type from the file
 * @returns {{ key: string, label: string }|null} null = the file says nothing
 */
export function bedKind(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  const known = KINDS.find((k) => k.values.includes(text.toLowerCase()));
  if (known) return { key: known.key, label: known.label };
  return { key: '', label: text.replace(/[<>&]/g, '').slice(0, LABEL_MAX) };
}

/**
 * Kinds a plate of the app covers (a plate with two sides covers two). "SuperTack" and "Textured Cool" are kinds of their own.
 * @param {{ name?: unknown, type?: unknown }} plate
 * @returns {string[]}
 */
export function plateKinds(plate) {
  const text = `${plate.name || ''} ${plate.type || ''}`;
  const found = KINDS.filter((k) => k.match.test(text)).map((k) => k.key);
  const special = found.find((k) => k === 'supertack' || k === 'textured_cool');
  return special ? [special] : found;
}

/**
 * The question before a start.
 * @param {unknown} fileBedType bed type from the file
 * @param {{ name: string, type?: string|null }|null} entered plate that is entered as "in the printer"
 * @returns {{ question: string, entered: string }|null} null = nothing to ask
 */
export function bedQuestion(fileBedType, entered) {
  const need = bedKind(fileBedType);
  if (!need) return null;
  if (entered && need.key && plateKinds(entered).includes(need.key)) return null;
  return {
    question: `Die Datei ist für die ${need.label} gemacht. Liegt die drauf?`,
    entered: entered ? `Als „im Drucker“ eingetragen ist: ${entered.name}.` : '',
  };
}
