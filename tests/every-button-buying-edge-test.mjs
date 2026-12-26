// Every button and switch of purchasing, goods receipt, order mails, library, wishes and print archive (tests/every-button.mjs).
import { sweep } from './every-button.mjs';

await sweep(['#purchase', '#inflow', '#goods-receipt', '#order-mail', '#library', '#wishes', '#archive']);
