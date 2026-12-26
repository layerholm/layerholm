// Fake mail server (SMTP without TLS) for the tests: accepts and keeps every mail; one address is refused.
/** Every mail the server accepted, oldest first. */
export const mails = [];
/**
 * Line in the DATA part: "." ends the mail (stored in mails), otherwise append text (undo dot stuffing).
 * @param {import('node:net').Socket} s connection
 * @param {{ inData: boolean, cur: { from: string, to: string[], data: string } }} st state of the connection
 * @param {string} line line without CRLF
 * @returns {void}
 */
function smtpDataLine(s, st, line) {
  if (line === '.') { st.inData = false; mails.push(st.cur); st.cur = { from: '', to: [], data: '' }; s.write('250 OK gespeichert\r\n'); }
  else st.cur.data += `${line.startsWith('..') ? line.slice(1) : line}\r\n`;
}
/**
 * Answer one command line of the fake SMTP server.
 * @param {import('node:net').Socket} s connection
 * @param {{ inData: boolean, cur: { from: string, to: string[], data: string } }} st state of the connection
 * @param {string} line line without CRLF
 * @returns {void}
 */
function smtpLine(s, st, line) {
  if (st.inData) return smtpDataLine(s, st, line);
  const u = line.toUpperCase();
  if (u.startsWith('EHLO')) s.write('250-schein\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n');
  else if (u.startsWith('MAIL FROM')) { st.cur.from = line; s.write('250 OK\r\n'); }
  else if (u.startsWith('RCPT TO')) { if (/kaputt@/.test(line)) s.write('550 Postfach gibt es nicht\r\n'); else { st.cur.to.push(line); s.write('250 OK\r\n'); } }
  else if (u === 'DATA') { st.inData = true; s.write('354 los\r\n'); }
  else if (u === 'QUIT') { s.write('221 tschüss\r\n'); s.end(); }
  else s.write('502 nö\r\n');
}
/**
 * One connection to the fake SMTP server (plaintext or, with tls.createServer, encrypted).
 * @param {import('node:net').Socket} s connection
 * @returns {void}
 */
export function smtpConnection(s) {
  let buf = '';
  const st = { inData: false, cur: { from: '', to: [], data: '' } };
  s.write('220 schein ESMTP\r\n');
  s.on('data', (d) => {
    buf += d.toString('latin1');
    let i;
    while ((i = buf.indexOf('\r\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      smtpLine(s, st, line);
    }
  });
  s.on('error', () => {});
}
