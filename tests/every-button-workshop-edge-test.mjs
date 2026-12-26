// Every button and switch of small parts, hotends, plates, accessories and AMS (tests/every-button.mjs).
import { sweep } from './every-button.mjs';

await sweep(['#small-parts', '#nozzles', '#plates', '#accessories', '#ams']);
