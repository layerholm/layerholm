// Side-effect import for tests that run copies of script parts: names the table of old script names (layerholm/legacy/aliases-p1.tsv), which the scripts read.
process.env.LEGACY_ALIAS_FILE ??= decodeURIComponent(new URL('../../layerholm/legacy/aliases-p1.tsv', import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '');
