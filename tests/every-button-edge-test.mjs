// Every button and filter of stock (tests/every-button.mjs says what a click has to do). The other pages are split over the
// every-button-*-edge-test.mjs files so that each stays well below the time limit.
import { sweep } from './every-button.mjs';

await sweep(['#stock']);
