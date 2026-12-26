// Rows that the sample data does not contain, for the double-tap sweep: without them their buttons would not exist.

/** Rows for the buttons that need them. @param {(method: string, path: string, body?: any, role?: string, type?: string) => Promise<any>} call a test client */
export async function seedRows(call) {
  const printer = await call('POST', 'printers', { name: 'Werkbank' });
  const low = await call('POST', 'parts', { name: 'Magnet 6x3', stock: 0, min: 5 });
  await call('POST', 'maintenance', { printer_id: printer.body.id, title: 'Filter tauschen', every_days: 30, part_id: low.body.id, part_qty: 1 });
  await call('POST', 'locations', { name: 'Regal A' });
  const gone = await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Blau', weight_g: 1000 });
  await call('DELETE', `spools/${gone.body.id}`);
  await call('POST', 'shopping', { material: 'PLA', color: 'Grau' });
  await call('POST', 'interface/hooks', { name: 'Test', url: 'http://127.0.0.1:9/hook', events: ['print'] });
  await call('POST', 'interface/keys', { name: 'Test' });
  await call('POST', 'wishes', { title: 'Vasenhalter' });
  const gcode = '; estimated printing time (normal mode) = 1h 0m 0s\n; filament used [g] = 10\n; filament_type = PLA\nG28\n';
  await call('POST', 'planned/upload?name=holder.gcode', gcode, 'a', 'application/octet-stream');
}
