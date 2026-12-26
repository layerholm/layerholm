// The double-tap mode over the areas no other sweep file has: interfaces, trash, printer queue (tests/every-button-double.mjs).
import { doubleSweep } from './every-button-double.mjs';

await doubleSweep(['#settings?g=interface', '#trash', '#printer?t=queue']);
