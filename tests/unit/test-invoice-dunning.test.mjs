// A test invoice can be dunned before it is due. The new deadline then never lies before the due date.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { startServer, client, setFeatures } from '../helpers.mjs';

test('dunning a test invoice early counts the new deadline from its due date', async () => {
  const S = await startServer(), api = client(S.H);
  try {
    await api('POST', 'auth/setup', { name: 'boss', password: 'Test-pass-4711x' });
    await setFeatures(api, { invoicing: true, customers: true, board: true, dunning: true });
    await api('PUT', 'settings', { biz_name: 'Werkstatt', biz_street: 'Weg 1', biz_zip: '12345', biz_city: 'Ort', biz_taxno: '11/111/11111', biz_small: '1',
      biz_email: 'test@example.org' });
    const customer = (await api('POST', 'customers', { name: 'Kunde', street: 'Str. 2', zip: '12345', city: 'Ort' })).body;
    const project = (await api('POST', 'projects', { name: 'Auftrag' })).body;
    await api('PUT', `projects/${project.id}`, { name: 'Auftrag', customer_id: customer.id, price_agreed: 120 });
    const invoice = (await api('POST', `invoices/project/${project.id}`, { service_date: '2026-10-01' })).body;
    const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
    try { db.prepare("UPDATE invoices SET is_test = 1, due_date = date('now', '+30 days') WHERE id = ?").run(invoice.id); } finally { db.close(); }
    const sent = await api('POST', `invoices/${invoice.id}/reminder`, { pay_days: 7 });
    assert.equal(sent.status, 201);
    const left = (Date.parse(sent.body.pay_until) - Date.now()) / 86400000;
    assert.ok(left > 35 && left < 38, `${left} days left`);
  } finally { await S.stop(); }
});
