// A decimal comma never separates (p16a-2): the choices of a selection field are typed as text with commas, „0,4 mm“ stays one choice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanDefs } from '../../layerholm/lib/core/extra-fields.js';

/** Choices of a selection field as the server stores them. @param {string} text @returns {string[]|undefined} */
const choices = (text) => cleanDefs([{ label: 'Düse', type: 'select', options: text }])[0].options;

test('a decimal comma stays inside a choice, a list comma still separates', () => {
  assert.deepEqual(choices('0,4 mm, 1,75 mm, 2,85 mm, 1,5 kg'), ['0,4 mm', '1,75 mm', '2,85 mm', '1,5 kg']);
  assert.deepEqual(choices('a,b; c\nd, 0,6'), ['a', 'b', 'c', 'd', '0,6']);
  // the settings show the stored choices joined with ", ": saving them again changes nothing
  assert.deepEqual(choices(choices('0,4 mm; 0,6 mm').join(', ')), ['0,4 mm', '0,6 mm']);
});
