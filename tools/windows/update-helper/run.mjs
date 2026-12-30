// Start of the Layerholm update helper on Windows. The setup puts this folder into the program folder (only administrators may change it) and
// sets up the task "Layerholm-Update", which runs this file as SYSTEM with the node.exe next to it. The app may start the task, nothing else.
import path from 'node:path';
import { updateRun } from './helper.mjs';
import { SOURCE } from './source.mjs';

process.exitCode = await updateRun({ root: path.resolve(import.meta.dirname, '..'), source: SOURCE });
