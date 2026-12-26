// Fake mail server of the notification tests (notify-channels, notify-targets). SMTP reply codes: RFC 5321, https://www.rfc-editor.org/rfc/rfc5321
import net from 'node:net';

/**
 * One SMTP session.
 * @param {net.Socket} socket
 * @param {(mail: string) => void} taken called with the text of every accepted mail
 * @param {() => boolean} refuses the recipient is refused (550)
 * @param {() => number} rejects reply code to the sent message, 0 = accepted
 */
function smtpSession(socket, taken, refuses, rejects) {
  let buffer = '', body = null;
  /** One line of the client. @param {string} line */
  const take = (line) => {
    if (body !== null) {
      if (line !== '.') { body.push(line); return; }
      const code = rejects();
      if (!code) taken(body.join('\n'));
      body = null;
      socket.write(code ? `${code} message rejected\r\n` : '250 queued\r\n');
    } else if (line.startsWith('RCPT') && refuses()) socket.write('550 no such mailbox\r\n');
    else if (line === 'DATA') { body = []; socket.write('354 go\r\n'); } else socket.write(line === 'QUIT' ? '221 bye\r\n' : '250 ok\r\n');
  };
  socket.on('error', () => {});
  socket.on('data', (d) => {
    const lines = (buffer + d).split('\r\n');
    buffer = String(lines.pop());
    lines.forEach(take);
  });
  socket.write('220 fake ESMTP\r\n');
}

/**
 * Start the fake on 127.0.0.1.
 * @param {(mail: string) => void} taken
 * @param {() => boolean} [refuses]
 * @param {() => number} [rejects]
 * @returns {Promise<{ port: number, close: () => void }>}
 */
export async function smtpFake(taken, refuses = () => false, rejects = () => 0) {
  const server = net.createServer((socket) => smtpSession(socket, taken, refuses, rejects));
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve(undefined)); });
  /** Stop listening. */
  const close = () => { server.close(); };
  return { port: /** @type {net.AddressInfo} */ (server.address()).port, close };
}
