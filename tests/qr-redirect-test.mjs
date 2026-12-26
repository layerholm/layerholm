// QR codes: the short form (/R7, /F1-01) and the old one (/R/7, /F/1-01) lead to the same place; paths that only look like that do not.
import { ok, startServer } from './helpers.mjs';

const app = await startServer();
/** Redirect of a path (without login). @param {string} p @returns {Promise<{ status: number, to: string|null }>} */
async function where(p) {
  const r = await fetch(`${app.H}${p}`, { redirect: 'manual' });
  return { status: r.status, to: r.headers.get('location') };
}
try {
  for (const [old, short, to] of [['/R/7', '/R7', '/#lid?no=7'], ['/S/12', '/S12', '/#spool?id=12'], ['/T/3', '/T3', '/#variety?id=3'],
    ['/D/5', '/D5', '/#prints?id=5'], ['/F/1-01', '/F1-01', '/#compartment?code=1-01'], ['/r/7', '/r7', '/#lid?no=7']]) {
    const a = await where(old), b = await where(short);
    ok(a.status === 302 && a.to === to, `alte Form ${old} → ${to}`);
    ok(b.status === 302 && b.to === to, `kurze Form ${short} → ${to}`);
  }
  ok((await where('/F/E-12')).to === '/#compartment?code=E-12', 'Code mit Buchstaben vorn bleibt in der Form mit Schrägstrich');
  for (const p of ['/Rx', '/style.css', '/s1.png', '/R7/x/y']) ok((await where(p)).status !== 302, `${p} ist kein QR-Link`);
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
} finally {
  await app.stop();
}
