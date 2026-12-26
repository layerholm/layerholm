// Every button and switch of the settings areas of account, sales to others and features (tests/every-button.mjs).
import { settingsSweep } from './every-button-settings.mjs';

await settingsSweep(['account', 'others', 'features']);
