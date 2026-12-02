// The site's accent colour, which a visitor can change in the footer. Each
// page's <head> applies the saved choice before the first paint (a copy of
// these values is inlined there, see the pages' head script); this module is
// for the footer's dots.
export const ACCENTS = {
  green: { hex: '#3ddc97', rgb: '61, 220, 151' },
  blue: { hex: '#5aa9ff', rgb: '90, 169, 255' },
  purple: { hex: '#a78bfa', rgb: '167, 139, 250' },
  orange: { hex: '#ff9f43', rgb: '255, 159, 67' },
  pink: { hex: '#f472b6', rgb: '244, 114, 182' },
};
const KEY = 'iat:accent';

export function currentAccent() {
  try {
    const a = localStorage.getItem(KEY);
    return a in ACCENTS ? a : 'green';
  } catch {
    return 'green';
  }
}

export function setAccent(name) {
  const a = ACCENTS[name] ?? ACCENTS.green;
  const root = document.documentElement.style;
  root.setProperty('--accent', a.hex);
  root.setProperty('--accent-rgb', a.rgb);
  root.setProperty('--accent-soft', `rgba(${a.rgb}, 0.12)`);
  try {
    if (name === 'green') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, name);
  } catch {}
}
