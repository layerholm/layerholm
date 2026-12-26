// Every button and switch of the analysis pages (tests/every-button.mjs).
import { sweep } from './every-button.mjs';

await sweep(['#analysis', '#print-statistics', '#costs', '#power', '#year-review', '#monthreview', '#badges']);
