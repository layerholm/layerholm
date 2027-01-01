// Free text of a buyer (personalisation, notes) is personal data. From a variant cell only fixed choices such as colour or size are kept;
// whatever cannot be told apart from free text counts as free text.

/** Names of choices a buyer picks from a list the seller made. */
const FIXED_NAMES = new Set(['color', 'colour', 'primary color', 'secondary color', 'farbe', 'primärfarbe', 'sekundärfarbe', 'size', 'größe', 'material',
  'style', 'stil', 'length', 'länge', 'width', 'breite', 'height', 'höhe', 'diameter', 'durchmesser', 'finish', 'oberfläche']);
/** A choice from a list is short: longest value and most words of it, and the digits in a row that look like a phone number or postcode. */
const VALUE_MAX = 30, WORDS_MAX = 3, LONG_NUMBER = /\d{5}/;

/** Does this look like an entry of a list and not like something typed? @param {string} value @returns {boolean} */
const plainChoice = (value) => !!value && value.length <= VALUE_MAX && value.split(/\s+/).length <= WORDS_MAX && !/[@"„“!?]/.test(value)
  && !LONG_NUMBER.test(value);

/** What the buyer typed at an article: the cell without its fixed choices and without the name of the field. @param {string} raw @returns {string} */
export function typedText(raw) {
  const { fixed, hidden } = fixedChoices(raw);
  if (!hidden) return '';
  const parts = String(raw).trim().replace(/^\[|\]$/g, '').split(/(?=[,;|])/), kept = fixed ? fixed.split(', ').length : 0;
  return parts.slice(kept).join('').replace(/^[,;|\s]+/, '').replace(/^[^:]+:/, '').replace(/\s+/g, ' ').trim();
}

/**
 * The fixed choices of a variant cell ("Color: Red, Personalization: …").
 * @param {string} raw
 * @returns {{ fixed: string, hidden: boolean }} hidden: something was left out
 */
export function fixedChoices(raw) {
  const text = String(raw || '').trim().replace(/^\[|\]$/g, '');
  if (!text) return { fixed: '', hidden: false };
  /** @type {string[]} */
  const kept = [];
  for (const part of text.split(/[,;|]/)) {
    const m = /^\s*([^:]+):(.*)$/.exec(part);
    // a part without a name belongs to the value before it: that value was not complete, so it goes too
    if (!m) kept.pop();
    const [name, value] = m ? [m[1].trim(), m[2].trim()] : ['', ''];
    if (!FIXED_NAMES.has(name.toLowerCase()) || !plainChoice(value)) return { fixed: kept.join(', '), hidden: true };
    kept.push(part.trim());
  }
  return { fixed: kept.join(', '), hidden: false };
}
