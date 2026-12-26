'use strict';
// Names of files the browser saves and people read; they are German like the interface (server side: lib/util/user-file-names.js).

/** Name of the colour palette download. @param {boolean} filtered only a selection @param {string} day date @param {string} extension @returns {string} */
const paletteFileName = (filtered, day, extension) => `farbpalette${filtered ? '-auswahl' : ''}-${day}.${extension}`;
