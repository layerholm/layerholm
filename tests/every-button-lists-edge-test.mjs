// Every button and filter of empty spools, invoices and guests (tests/every-button.mjs).
import { sweep } from './every-button.mjs';

await sweep(['#empty-spools', '#invoices', '#guests']);
