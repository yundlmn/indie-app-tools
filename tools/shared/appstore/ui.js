// Bits of interface shared by the App Store tools.
import { t } from '../i18n.js';
import { EXAMPLE, EXAMPLE_PLAY } from '../tools.js';

// A readable, translated message for a failed lookup or request.
export function errorText(err) {
  if (err?.code === 'notFound') return t('common.appNotFound');
  if (err?.status) return t('common.appleError', { status: err.status });
  return err?.message ?? String(err);
}

// "No link handy? Try Duolingo." with the app name as a link that calls
// onPick(example): EXAMPLE or, for Google Play, EXAMPLE_PLAY (shared/tools.js).
export function exampleLine(el, onPick, play = false) {
  const example = play ? EXAMPLE_PLAY : EXAMPLE;
  const link = document.createElement('a');
  link.href = '#';
  link.textContent = example.name;
  link.addEventListener('click', (e) => {
    e.preventDefault();
    onPick(example);
  });
  const [before, after = ''] = t('common.example').split('{app}');
  el.replaceChildren(before, link, after);
}
