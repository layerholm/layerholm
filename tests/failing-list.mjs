// What the runner shows of a red `node --test` file: every failed test with its place first, then the details.
// Used by tests/all.mjs.

/**
 * Lines for the section "failing tests" of the node test reporter.
 * @param {string} section output from "✖ failing tests:" on
 * @param {number} limit lines of details
 * @returns {string[]}
 */
export function failingList(section, limit) {
  const lines = section.split(/\r?\n/);
  const failed = lines.flatMap((line, i) => (line.startsWith('test at ') ? [`${lines[i + 1] || ''}  (${line.slice('test at '.length)})`] : []));
  if (!failed.length) return lines.slice(0, limit);
  return [`${failed.length} failed:`, ...failed, '', 'Details:', ...lines.slice(0, limit)];
}
