// Every button and switch of the settings areas for power and storage places (tests/every-button.mjs).
import { settingsSweep } from './every-button-settings.mjs';

await settingsSweep(['power', 'pv', 'storage']);
