// Every button and switch of maintenance, repairs, reminders, customers, stocktaking and humidity (tests/every-button.mjs).
import { sweep } from './every-button.mjs';

await sweep(['#maintenance', '#repairs', '#dunnings', '#customers', '#stocktaking', '#humidity']);
