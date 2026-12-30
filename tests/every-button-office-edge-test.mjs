// Every button and switch of „Wartet auf dich“, maintenance, repairs, reminders, customers, stocktaking and humidity (tests/every-button.mjs).
import { sweep } from './every-button.mjs';

await sweep(['#waiting', '#maintenance', '#repairs', '#dunnings', '#customers', '#stocktaking', '#humidity']);
