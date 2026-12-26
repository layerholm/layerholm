// Every button and switch of the settings areas for invoices, notifications and services (tests/every-button.mjs).
import { settingsSweep } from './every-button-settings.mjs';

await settingsSweep(['invoice', 'notify', 'homeassistant', 'spoolman', 'ki']);
