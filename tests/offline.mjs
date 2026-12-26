// The servers a test starts reach only this machine, also when the script is run on its own: tests/all.mjs sets the same for the whole run.
// Without this a click on „Suchen“ or a version check would really ask the internet.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const block = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'network-block.mjs')).href;
process.env.LAYERHOLM_HMS_URL ||= 'http://127.0.0.1:9/hms-off';
process.env.LAYERHOLM_NO_NETWORK_PROFILE = '1';
if (!String(process.env.NODE_OPTIONS || '').includes('network-block.mjs')) process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS || ''} --import=${block}`.trim();
