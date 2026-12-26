// Opening a port with patience: a taken port, a missing address or a forbidden port gets a German sentence with the remedy, and a few more
// tries (the old instance is still ending, the network is not up yet at boot). The tries also keep the restart loop of systemd or the Windows
// service slow. Entry: openWithRetry(server, options). Used by lib/http/server-start.js and gateway/lib/start.js.

/** Tries after the first one */
export const OPEN_TRIES = 5;
/** Pause between two tries */
export const OPEN_WAIT_MS = 3000;

/**
 * What to do about a port that cannot be used. start-windows.ps1 sets the ports itself, there the variable would be overwritten.
 * @param {string} portName name of the setting
 * @returns {string} German
 */
function otherPort(portName) {
  if (process.env.LAYERHOLM_STARTER !== 'start-windows') return `stelle mit ${portName} einen anderen Port ein`;
  if (portName === 'PORT') return 'starte Layerholm mit einem anderen Port: start-windows.cmd -Port 3001';
  return 'wähle mit start-windows.cmd -Setup einen anderen HTTPS-Port';
}

/**
 * The sentence for a failed listen.
 * @param {NodeJS.ErrnoException} error
 * @param {{ port: number, host: string, portName: string, hostName: string }} where names of the settings
 * @returns {string} German
 */
export function portProblem(error, { port, host, portName, hostName }) {
  if (error.code === 'EADDRINUSE') {
    return `Der Port ${port} ist belegt (EADDRINUSE). Beende das andere Programm oder ${otherPort(portName)}.`;
  }
  if (error.code === 'EADDRNOTAVAIL') {
    return `Die Adresse ${host} gibt es auf diesem Gerät nicht (EADDRNOTAVAIL). Prüfe die Einstellung ${hostName} oder entferne sie.`;
  }
  if (error.code === 'EACCES') {
    return `Der Port ${port} ist nicht erlaubt (EACCES). Nimm einen anderen Port, am besten über 1024: ${otherPort(portName)}.`;
  }
  return `Der Port ${port} lässt sich nicht öffnen: ${error.message}`;
}

/**
 * Listen; if it fails, say why and try again.
 * @param {import('node:net').Server} server
 * @param {{ port: number, host: string, portName?: string, hostName?: string, tries?: number, waitMs?: number }} options
 * @returns {Promise<void>} resolves when the port is open
 * @throws {Error} with the German sentence after the last try
 */
export function openWithRetry(server, { port, host, portName = 'PORT', hostName = 'HOST', tries = OPEN_TRIES, waitMs = OPEN_WAIT_MS }) {
  return new Promise((resolve, reject) => {
    /** One try. @param {number} left tries that remain @returns {void} */
    const attempt = (left) => {
      /** The port is open. @returns {void} */
      const opened = () => { server.removeListener('error', failed); resolve(); };
      /** The port did not open. @param {NodeJS.ErrnoException} error @returns {void} */
      const failed = (error) => {
        server.removeListener('listening', opened);
        const problem = portProblem(error, { port, host, portName, hostName });
        if (left <= 0) { reject(new Error(problem, { cause: error })); return; }
        if (left === tries) console.error(`${problem} Neuer Versuch in wenigen Sekunden.`);
        setTimeout(() => attempt(left - 1), waitMs);
      };
      server.once('listening', opened);
      server.once('error', failed);
      server.listen(port, host);
    };
    attempt(tries);
  });
}
