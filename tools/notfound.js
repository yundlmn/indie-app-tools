import './shared/i18n.js';
import { TOOLS } from './shared/tools.js';
import './shared/site.js';
import './home.css';

const path = location.pathname;
document.querySelector('#path').textContent = path;
document.querySelector('#path2').textContent = path;
const ls = document.querySelector('#ls');
for (const t of TOOLS.filter((x) => x.status === 'live')) {
  const a = document.createElement('a');
  a.href = `/${t.id}/`;
  a.textContent = `${t.id}/`;
  ls.append(a, '  ');
}
