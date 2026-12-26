// Every button and switch of printers and the filament pages, and the menus (tests/every-button.mjs).
import { sweep } from './every-button.mjs';

await sweep(['#printer', '#colors', '#calibration', '#profile'], { menus: true });
