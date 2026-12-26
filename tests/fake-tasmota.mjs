// Stand-in for a socket with Tasmota on 127.0.0.1: switches and reports 300 W while on. No real device.
import http from 'node:http';

/**
 * Start the socket.
 * @returns {Promise<{ plug: { on: boolean }, address: string, srv: import('node:http').Server }>} address as written into the power settings
 */
export async function startFakeTasmota() {
  const plug = { on: true, dead: false };
  const srv = http.createServer((req, res) => {
    if (plug.dead) { req.socket.destroy(); return; } // unplugged: no answer
    const command = decodeURIComponent((req.url || '').split('cmnd=')[1] || '').replace(/\+/g, ' ');
    if (/^Power O(n|ff)/i.test(command)) plug.on = /^Power On/i.test(command);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(/^Status/.test(command) ? { StatusSNS: { ENERGY: { Power: plug.on ? 300 : 0, Total: 1 } } } : { POWER: plug.on ? 'ON' : 'OFF' }));
  });
  await new Promise((r) => { srv.listen(0, '127.0.0.1', () => r(undefined)); });
  return { plug, address: `tasmota:127.0.0.1:${/** @type {any} */ (srv.address()).port}`, srv };
}
