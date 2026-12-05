// Boot: renders the house page from engine files. Replaced by the real app later.
const app = document.getElementById('app');
app.innerHTML = `
<main class="wrap">
  <header>
    <p class="eyebrow">הבית שלך, מבוסס על מנוע משותף</p>
    <h1>הבית שלי</h1>
    <p class="lede">אם כל השורות ירוקות, ה-artifact הזה הורכב מקבצי המנוע שהועתקו ולא ממשהו שנכתב מחדש.</p>
  </header>
  <ul class="rows" id="rows"></ul>
  <p class="note" id="where"></p>
  <div class="probe" id="probe" aria-hidden="true"></div>
</main>`;

const $ = (id) => document.getElementById(id);
function row(label) {
  const li = document.createElement('li');
  li.className = 'row';
  const l = document.createElement('span');
  l.className = 'label';
  l.textContent = label;
  const p = document.createElement('span');
  p.className = 'pill idle';
  p.textContent = 'בודק…';
  li.append(l, p);
  $('rows').append(li);
  return (kind, text) => { p.className = 'pill ' + kind; p.textContent = text; };
}
const r1 = row('קובץ מנוע (ES module)');
const r2 = row('מודול פנימי (import יחסי)');
const r3 = row('קובץ נתונים (fetch יחסי)');
const r4 = row('גיליון סגנונות נפרד');
const r5 = row('זהות הצופה (capability)');
$('where').textContent = location.host + location.pathname;

try {
  const eng = await import('./engine.js');
  r1('ok', 'נטען: ' + eng.ENGINE_VERSION);
  r2('ok', 'נטען: ' + eng.MOD_VERSION_SEEN);
} catch (e) {
  r1('bad', 'נכשל: ' + String((e && e.message) || e));
  r2('idle', 'לא נבדק');
}
try {
  const res = await fetch(new URL('./data.json', import.meta.url));
  const d = await res.json();
  r3('ok', String(d.label) + ' (n=' + d.n + ')');
} catch (e) {
  r3('bad', 'נכשל: ' + String((e && e.message) || e));
}
try {
  const v = getComputedStyle($('probe')).getPropertyValue('--engine-mark').trim();
  if (v === '1') r4('ok', 'הוחל');
  else r4('warn', 'לא הוחל');
} catch (e) {
  r4('bad', 'נכשל');
}
try {
  const u = window.claude && window.claude.use ? await window.claude.use('user') : null;
  if (!u) r5('warn', 'לא זמין');
  else r5('ok', (await u.isOwner()) ? 'זמין, בעלים' : 'זמין, לא בעלים');
} catch (e) {
  r5('bad', 'נכשל');
}
