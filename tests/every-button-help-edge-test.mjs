// Every button and switch of status, log, help, PDFs and the More page (tests/every-button.mjs).
import { sweep } from './every-button.mjs';

await sweep(['#status', '#log', '#help', '#pdfs', '#more']);
