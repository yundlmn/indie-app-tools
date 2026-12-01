import { lang } from '../i18n.js';
import { ALL } from './country-codes.js';

// App Store countries by two-letter code. Names come from the browser
// (Intl.DisplayNames); flags are regional-indicator emoji. A store that
// doesn't exist or has no chart just fails and is skipped by the scan.
//
// Deliberately left out: Russia (ru), Belarus (by) and Iran (ir). Only the
// countries listed here are ever offered, scanned or opened from a link.

// The lists themselves are in country-codes.js.
export { ALL, MAJOR, flag, isAllowed } from './country-codes.js';

// Names in the interface language.
const names = new Intl.DisplayNames([lang, 'en'], { type: 'region' });
export const countryName = (code) => {
  try {
    return names.of(code.toUpperCase()) ?? code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
};

// Country list sorted by name, for the store picker.
export const byName = () => [...ALL].sort((a, b) => countryName(a).localeCompare(countryName(b), lang));
