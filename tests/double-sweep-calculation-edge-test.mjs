// The double-tap mode over the calculation and the calendar (tests/every-button-double.mjs); the board has its own file, both take too long together.
import { doubleSweep } from './every-button-double.mjs';

await doubleSweep(['#calculation', '#calendar']);
