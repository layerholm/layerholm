// Where the Windows update helper gets releases from: the only source, not from the environment, the data folder or the app settings.
// This file lies in the program folder, which only administrators may change. tools/windows/setup-check.ps1 replaces it in the test VM.
export const SOURCE = {
  repo: 'https://github.com/layerholm/layerholm',
  api: 'https://api.github.com/repos/layerholm/layerholm',
  protocol: 'https:',
};
