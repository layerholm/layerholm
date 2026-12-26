// Every button and switch of the settings areas for backup, time and library (tests/every-button.mjs).
import { settingsSweep } from './every-button-settings.mjs';

await settingsSweep(['backup', 'time', 'libset']);
