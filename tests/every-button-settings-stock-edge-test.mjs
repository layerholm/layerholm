// Every button and switch of the settings areas for stock and purchasing (tests/every-button.mjs).
import { settingsSweep } from './every-button-settings.mjs';

await settingsSweep(['stock', 'purchase']);
