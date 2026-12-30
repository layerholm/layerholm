// The printer names a slot during a print that waits for no booking reason (the column is empty): nothing to retry, and no error.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bookOnSlot } from '../../layerholm/lib/printing/end-due.js';

test('a job without remembered reasons: no error, no booking', () => {
  let booked = 0;
  /** Counts what would be booked. */
  const autoBook = () => { booked++; };
  /** The booking as the module reaches it. */
  const assist = () => ({ autoBook });
  for (const book_reason of [null, undefined, '', 'null', '[]']) bookOnSlot(assist, { id: 1, book_reason });
  assert.equal(booked, 0);
});
