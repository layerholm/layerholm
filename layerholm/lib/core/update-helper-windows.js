// Windows part of the update helper (tools/windows/update-helper, set up by Layerholm-Setup.exe with the task „Update-Helfer einrichten“):
// where its state lies and how the app starts it. The setup allows the service of the app to start this one scheduled task and nothing else.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { WINDOWS_SERVICE } from './update-prompt.js';

/** Scheduled task that the setup creates (tools/windows/update-helper/update-task.ps1) */
export const WINDOWS_TASK = 'Layerholm-Update';
const START_MS = 20000;

/** State folder of the helper, next to the program folder. @param {string} appDir folder the app runs from @returns {string} */
export const windowsStateDir = (appDir) => path.join(path.dirname(appDir), 'update-state');

/** Installed with the setup (and not started from a folder)? @param {string} appDir @returns {boolean} */
export const windowsBySetup = (appDir) => !!appDir && fs.existsSync(path.join(path.dirname(appDir), WINDOWS_SERVICE));

/** Start the scheduled task of the helper. @returns {Promise<void>} @throws {Error} if Windows does not start it */
export function windowsTaskStart() {
  const program = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'schtasks.exe');
  return new Promise((done, failed) => {
    execFile(program, ['/run', '/tn', WINDOWS_TASK], { windowsHide: true, timeout: START_MS }, (e) => (e ? failed(e) : done()));
  });
}
