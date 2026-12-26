// Jumps into the settings (tests/field-jumps.mjs): desktop, every third jump. Without Edge: skipped.
import { jumpRun } from './field-jumps.mjs';

await jumpRun(1280, 0, 1, 3);
