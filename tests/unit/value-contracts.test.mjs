// Producer and reader together (R47) for every state that is stored or sent: the words are collected from the code of both sides, not kept as a list.
// A word the producer can deliver and the reader does not know is found, so is a word the reader asks for that nobody delivers (a renaming that
// reached only one side). What the real answers carry is checked in tests/value-flows-test.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTRACTS, unknownTo } from './value-contracts.mjs';

// source guard: words of producer and reader are collected from both sides' code; real answers are checked in tests/value-flows-test.mjs
for (const [name, contract] of Object.entries(CONTRACTS)) {
  test(`value contract: ${name}`, () => {
    const { made, read = {}, asked = {} } = contract();
    for (const [reader, known] of Object.entries(read)) assert.deepEqual(unknownTo(made, known), [], `${reader} does not know these words`);
    for (const [reader, words] of Object.entries(asked)) assert.deepEqual(unknownTo(words, made), [], `${reader} asks for words nobody delivers`);
  });
}

test('value contracts: counter-proof, a word on one side only is found', () => {
  // source guard: counter-check: the known words of the reader are collected from its code
  assert.deepEqual(unknownTo(['good', 'invented'], CONTRACTS['print result']().read['list of prints']), ['invented']);
});
