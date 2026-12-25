/* Spaces mod: switches (מתגים) — wall switch boxes, their keys and what each key controls.
   Data: collection mod_switches, one row per box:
     {id, spaceId, code:'MAIN-S1', x, y, rot, wallId, elev (cm, centre of the plate), gang (modules),
      estimate (bool), note, keys:[{n, label, kind, targets:[{t:'pl'|'op', id}], note}]}
   x, y is the point on the wall face; rot is the direction of the plate's back (0 = north, 90 = east …), like a product's rotation.
   Install: copy to home/mods/switches.js and list it in home/mods.json (see engine/guides/mods.md). */

const KINDS = [
  ['light', 'תאורה', '#e0a33a'], ['shutter', 'תריס', '#4a87c5'], ['socket', 'שקע', '#8a8f96'],
  ['scene', 'סצנות', '#9a6ad0'], ['other', 'אחר', '#5aa37a'], ['free', 'פנוי', '#b9b3a8'],
];
const KIND = Object.fromEntries(KINDS.map(([k, l, c]) => [k, { label: l, color: c }]));
const ACCENT = '#e8743a';
const PLATE_H = 8.4;
const plateW = gang => Math.max(8.4, 2.6 + (gang || 2) * 2.35);
const short = code => (code || '').split('-').pop() || '?';
const r1 = v => Math.round(v * 10) / 10;

export default function switches(api) {
  const { esc } = api;
  let mode = null;          // null | 'add' | {pick:key index}
  let drag = null;          // {id, el, sx, sy, moved}
  let armedDel = 0;

  const show = () => api.setting('show') !== false;
  const rowsOf = c => api.rows().filter(r => r.spaceId === c.space?.id).sort((a, b) => (a.code || '').localeCompare(b.code || '', 'he', { numeric: true }));
  const sel = () => api.selected();

  /* ---- pressing a key: light fixtures on / off in 3D (per viewer, not saved in the home's data) ---- */
  const overrides = () => api.setting('lights') || {};
  const fixtureIds = k => (k.targets || []).filter(t => t.t === 'pl').map(t => t.id);
  const pressable = k => k.kind === 'light' && fixtureIds(k).length > 0;
  const fixtureOn = pid => { const o = overrides(); return pid in o ? !!o[pid] : api.ui().night };
  const keyOn = k => fixtureIds(k).some(fixtureOn);
  function press(s, i) {
    const k = s?.keys?.[i]; if (!k) return;
    if (!pressable(k)) { api.toast(k.kind === 'light' ? 'המקש לא מקושר לגוף תאורה בהדמיה' : `מקש של ${KIND[k.kind]?.label || 'אחר'}: אין לו עדיין תצוגה בהדמיה`); return }
    const on = !keyOn(k), o = { ...overrides() }; for (const pid of fixtureIds(k)) o[pid] = on;
    api.setting('lights', o);
  }

  /* ---- geometry: snap a point to the nearest wall face ---- */
  function snapToWall(c, px, py, maxD = 80) {
    let best = null;
    for (const w of c.structure.geometry.walls || []) {
      const [x, y, ww, hh] = w.rect, horiz = ww >= hh;
      const faces = horiz
        ? [{ v: y, n: [0, -1] }, { v: y + hh, n: [0, 1] }]
        : [{ v: x, n: [-1, 0] }, { v: x + ww, n: [1, 0] }];
      for (const f of faces) {
        const along = horiz ? Math.min(x + ww - 4, Math.max(x + 4, px)) : Math.min(y + hh - 4, Math.max(y + 4, py));
        const fx = horiz ? along : f.v, fy = horiz ? f.v : along;
        const side = (px - fx) * f.n[0] + (py - fy) * f.n[1];
        if (side < -2) continue;                       // the point is behind this face
        const d = Math.hypot(px - fx, py - fy);
        if (d > maxD || (best && d >= best.d)) continue;
        const back = [-f.n[0], -f.n[1]];
        const rot = (Math.round(Math.atan2(back[0], -back[1]) * 180 / Math.PI) + 360) % 360;
        best = { d, x: r1(fx), y: r1(fy), rot, wallId: w.id };
      }
    }
    return best;
  }
  const frontOf = (s, k = 6) => { const t = s.rot * Math.PI / 180; return [s.x - Math.sin(t) * k, s.y + Math.cos(t) * k] };
  const roomName = (c, s) => api.roomOf(frontOf(s, 8))?.name || 'מחוץ לחדרים';

  /* ---- targets ---- */
  function targetPt(c, t) {
    if (t.t === 'pl') { const p = c.byId.get(t.id); return p ? [p.x, p.y] : null }
    if (t.t === 'op') {
      const g = c.structure.geometry, o = g.openings.find(o => o.id === t.id), w = o && g.walls.find(w => w.id === o.wallId);
      if (!w) return null; const [x, y, ww, hh] = w.rect, m = (o.from + o.to) / 2;
      return ww >= hh ? [m, y + hh / 2] : [x + ww / 2, m];
    }
    return null;
  }
  function targetName(c, t) {
    if (t.t === 'pl') { const p = c.byId.get(t.id); return p ? api.resolve(p).name : 'פריט שנמחק' }
    if (t.t === 'op') {
      const o = c.structure.geometry.openings.find(o => o.id === t.id);
      if (!o) return 'פתח שנמחק';
      const kind = { window: 'חלון', slider: 'ויטרינה', door: 'דלת', 'sliding-door': 'דלת הזזה' }[o.kind] || 'פתח';
      const w = c.structure.geometry.walls.find(w => w.id === o.wallId), q = targetPt(c, t) || [0, 0], horiz = w && w.rect[2] >= w.rect[3];
      const names = [...new Set([-30, 30].map(dd => api.roomOf(horiz ? [q[0], q[1] + dd] : [q[0] + dd, q[1]])?.name).filter(Boolean))];
      return `${kind}${names.length ? ' · ' + names.join(' / ') : ''}`;
    }
    return '?';
  }
  function pickTarget(c, px, py) {
    let best = null;
    for (const p of c.placements) {
      const fp = api.footprint(p); if (!fp) continue;
      const t = (p.rotation || 0) * Math.PI / 180, dx = px - p.x, dy = py - p.y;
      const lx = dx * Math.cos(t) + dy * Math.sin(t), ly = -dx * Math.sin(t) + dy * Math.cos(t);
      if (Math.abs(lx) <= fp.w / 2 + 6 && Math.abs(ly) <= fp.d / 2 + 6) {
        const a = fp.w * fp.d; if (!best || a < best.a) best = { a, t: { t: 'pl', id: p.id } };
      }
    }
    if (best) return best.t;
    let op = null;
    for (const o of c.structure.geometry.openings) {
      const q = targetPt(c, { t: 'op', id: o.id }); if (!q) continue;
      const w = c.structure.geometry.walls.find(w => w.id === o.wallId), horiz = w.rect[2] >= w.rect[3];
      const along = horiz ? Math.min(o.to, Math.max(o.from, px)) : Math.min(o.to, Math.max(o.from, py));
      const d = horiz ? Math.hypot(px - along, py - q[1]) : Math.hypot(px - q[0], py - along);
      if (d < 50 && (!op || d < op.d)) op = { d, t: { t: 'op', id: o.id } };
    }
    return op?.t || null;
  }

  /* ---- writes ---- */
  const save = (s, patch, label) => api.tx(label || 'עדכון מתג', () => api.put({ ...s, ...patch }));
  function nextCode(c, s) {
    const zone = (api.roomOf(frontOf(s, 8))?.id || 'X').toUpperCase();
    const n = Math.max(0, ...rowsOf(c).filter(r => (r.code || '').startsWith(zone + '-S')).map(r => +((r.code.match(/-S(\d+)$/) || [])[1] || 0))) + 1;
    return `${zone}-S${n}`;
  }
  async function create(c, at) {
    const id = api.newId('sw');
    const s = { id, spaceId: c.space.id, ...at, elev: 115, gang: 2, estimate: true, note: '', keys: [{ n: 1, label: '', kind: 'light', targets: [] }, { n: 2, label: '', kind: 'light', targets: [] }] };
    s.code = nextCode(c, s); delete s.d;
    await api.tx('מתג חדש', () => api.put(s)); mode = null; api.select(id);
  }

  /* ---- plan ---- */
  function plan(g, c, h) {
    if (!show() && !mode) return;
    const k = h.scale(), S = Math.max(5, 9 * k), cur = sel(), list = rowsOf(c);
    const near = new Map();
    for (const s of list) {
      const key = Math.round(s.x / 20) + ':' + Math.round(s.y / 20), n = near.get(key) || 0; near.set(key, n + 1);
      const isSel = s.id === cur, t = s.rot * Math.PI / 180, nx = -Math.sin(t), ny = Math.cos(t);
      const grp = h.el('g', { class: 'sw' + (isSel ? ' sel' : ''), 'data-sw': s.id, style: 'cursor:grab' }, g);
      const body = h.el('g', { transform: `translate(${s.x} ${s.y}) rotate(${s.rot})` }, grp);
      const w = Math.max(S * 1.4, plateW(s.gang) * 1.3);
      h.el('rect', { x: -w / 2, y: 0, width: w, height: S * .55, rx: S * .12, fill: isSel ? ACCENT : 'var(--ink, #2a2a2a)', stroke: ACCENT, 'stroke-width': isSel ? 2.2 * k : 1.2 * k }, body);
      const off = S * (1.7 + n * 1.9), lx = s.x + nx * off, ly = s.y + ny * off, R = S * .95;
      h.el('line', { x1: s.x + nx * S * .55, y1: s.y + ny * S * .55, x2: lx - nx * R, y2: ly - ny * R, stroke: ACCENT, 'stroke-width': 1 * k }, grp);
      h.el('circle', { cx: lx, cy: ly, r: R, fill: isSel ? ACCENT : 'var(--panel, #fff)', stroke: ACCENT, 'stroke-width': 1.6 * k }, grp);
      const tx = h.el('text', { x: lx, y: ly, 'font-size': S * .95, 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: isSel ? '#fff' : ACCENT, 'font-weight': 700, style: 'pointer-events:none' }, grp);
      tx.textContent = short(s.code);
      if (s.estimate) { const q = h.el('text', { x: lx + R * .95, y: ly - R * .8, 'font-size': S * .7, fill: ACCENT, style: 'pointer-events:none' }, grp); q.textContent = '?' }
      grp.addEventListener('pointerdown', e => onDown(e, s));
      if (isSel) drawTargets(g, c, h, s, S, k);
    }
    if (mode) {   // a click layer over the plan while adding a box or picking a target
      const b = c.structure.bounds, pad = 400;
      const r = h.el('rect', { x: b.x - pad, y: b.y - pad, width: b.w + pad * 2, height: b.h + pad * 2, fill: 'transparent', style: 'cursor:crosshair' }, g);
      const ghost = h.el('g', { style: 'pointer-events:none' }, g);
      r.addEventListener('pointermove', e => {
        ghost.replaceChildren(); if (mode !== 'add') return;
        const [px, py] = h.toPlan(e.clientX, e.clientY), at = snapToWall(c, px, py);
        if (at) h.el('rect', { x: -S, y: 0, width: S * 2, height: S * .55, fill: ACCENT, opacity: .7, transform: `translate(${at.x} ${at.y}) rotate(${at.rot})` }, ghost);
      });
      r.addEventListener('pointerdown', e => {
        if (e.button !== 0) return; e.stopPropagation(); e.preventDefault();
        const [px, py] = h.toPlan(e.clientX, e.clientY);
        if (mode === 'add') { const at = snapToWall(c, px, py); if (!at) { api.toast('צריך ללחוץ קרוב לקיר'); return } create(c, at); return }
        const s = api.row(cur), t = pickTarget(c, px, py);
        if (!s || !t) { api.toast('לא נמצא פריט או חלון בנקודה הזו'); return }
        const keys = structuredClone(s.keys || []), key = keys[mode.pick];
        if (key && !(key.targets ||= []).some(x => x.t === t.t && x.id === t.id)) key.targets.push(t);
        mode = null; save(s, { keys }, 'קישור מקש');
      });
    }
  }
  function drawTargets(g, c, h, s, S, k) {
    for (const key of s.keys || []) for (const t of key.targets || []) {
      const p = targetPt(c, t); if (!p) continue; const col = KIND[key.kind]?.color || ACCENT;
      h.el('line', { x1: s.x, y1: s.y, x2: p[0], y2: p[1], stroke: col, 'stroke-width': 1.6 * k, 'stroke-dasharray': `${6 * k} ${4 * k}`, style: 'pointer-events:none' }, g);
      const off = key.kind === 'light' && t.t === 'pl' && !fixtureOn(t.id);
      h.el('circle', { cx: p[0], cy: p[1], r: S * .75, fill: off ? 'var(--panel, #fff)' : col, stroke: col, 'stroke-width': 1.4 * k, style: 'pointer-events:none' }, g);
      const n = h.el('text', { x: p[0], y: p[1], 'font-size': S * .8, 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: off ? col : '#fff', 'font-weight': 700, style: 'pointer-events:none' }, g);
      n.textContent = key.n;
    }
  }
  function onDown(e, s) {
    if (e.button !== 0 || mode) return; e.stopPropagation(); e.preventDefault();
    const c = api.ctx(); let at = null, moved = false; const x0 = e.clientX, y0 = e.clientY, pid = e.pointerId;
    const move = ev => { if (ev.pointerId !== pid) return; if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return; moved = true;
      const [px, py] = api.plan.toPlan(ev.clientX, ev.clientY); at = snapToWall(c, px, py, 120); if (!at) return;
      api.plan.svg.querySelector(`[data-sw="${s.id}"]`)?.setAttribute('opacity', '.35'); ghostAt(at) };
    const up = ev => { if (ev.pointerId !== pid) return; removeEventListener('pointermove', move, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true);
      api.plan.svg.querySelector('.sw-ghost')?.remove();
      if (moved && at) { const { d, ...pos } = at; save(api.row(s.id) || s, pos, 'הזזת מתג').then(() => api.select(s.id)) } else api.select(s.id) };
    // window listeners: a re-render replaces the marker while the pointer is down
    addEventListener('pointermove', move, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
  }
  function ghostAt(at) {
    const svg = api.plan.svg, k = api.plan.scale(), S = Math.max(5, 9 * k);
    let g = svg.querySelector('.sw-ghost'); if (!g) { g = api.plan.el('g', { class: 'sw-ghost', style: 'pointer-events:none' }, svg) }
    g.replaceChildren(); api.plan.el('rect', { x: -S, y: 0, width: S * 2, height: S * .55, fill: ACCENT, transform: `translate(${at.x} ${at.y}) rotate(${at.rot})` }, g);
  }

  /* ---- side panel ---- */
  const panel = {
    title: 'מתגים', modes: ['plan', 'design', '3d'],
    html(c) {
      const list = rowsOf(c), cur = sel();
      const byRoom = new Map(); for (const s of list) { const r = roomName(c, s); (byRoom.get(r) || byRoom.set(r, []).get(r)).push(s) }
      const keysN = list.reduce((a, s) => a + (s.keys?.length || 0), 0), shutters = list.reduce((a, s) => a + (s.keys || []).filter(k => k.kind === 'shutter').length, 0);
      return `<div class="toggles"><label><input type="checkbox" data-sw-show ${show() ? 'checked' : ''}> הצגת מתגים בתכנית ובתלת־ממד</label></div>
        <div style="display:flex;gap:6px;margin:10px 0 6px;flex-wrap:wrap">
          <button type="button" class="mini" data-sw-add aria-pressed="${mode === 'add'}">${mode === 'add' ? 'לחץ ליד קיר בתכנית… (Esc לביטול)' : '+ קופסת מתגים'}</button>
          ${list.length ? '<button type="button" class="mini" data-sw-copy>העתקת טבלה</button>' : ''}
          ${Object.keys(overrides()).length ? '<button type="button" class="mini" data-sw-reset title="כל הגופים חוזרים לברירת המחדל: דולקים בלילה, כבויים ביום">איפוס האורות</button>' : ''}</div>
        ${list.length ? `<p class="muted" style="margin:4px 0 8px">${list.length} קופסאות · ${keysN} מקשים · ${shutters} תריסים</p>` : '<p class="muted">עוד אין מתגים. "+ קופסת מתגים" ואז קליק ליד קיר בתכנית.</p>'}
        ${[...byRoom].map(([r, ss]) => `<div class="grp"><span>${esc(r)}</span><span>${ss.length}</span></div><ul class="rows">${ss.map(s => `<li><button class="rowbtn" data-sw-pick="${esc(s.id)}" aria-current="${s.id === cur}"><span class="sw" style="background:${ACCENT}"></span><span class="nm">${esc(s.code)}${s.estimate ? ' <span class="muted">(משוער)</span>' : ''}</span><span class="n" style="font-family:var(--f-num)">${s.keys?.length || 0}</span></button></li>`).join('')}</ul>`).join('')}`;
    },
    bind(root, c) {
      root.querySelector('[data-sw-show]')?.addEventListener('change', e => api.setting('show', e.target.checked));
      root.querySelector('[data-sw-add]')?.addEventListener('click', () => {
        if (api.ui().mode === '3d') { api.goto('plan') }
        mode = mode === 'add' ? null : 'add'; if (mode) api.setting('show', true); api.render() });
      root.querySelector('[data-sw-copy]')?.addEventListener('click', () => copyTable(c));
      root.querySelector('[data-sw-reset]')?.addEventListener('click', () => api.setting('lights', {}));
      root.querySelectorAll('[data-sw-pick]').forEach(b => b.onclick = () => { mode = null; api.select(b.dataset.swPick); if (api.ui().mode === '3d') look(api.row(b.dataset.swPick)) });
    },
  };
  async function copyTable(c) {
    const lines = ['| קופסה | חדר | גובה | מקש | סוג | שולט על | הערה |', '|---|---|---|---|---|---|---|'];
    for (const s of rowsOf(c)) for (const k of s.keys || [])
      lines.push(`| ${s.code} | ${roomName(c, s)} | ${s.elev ?? ''}${s.estimate ? '≈' : ''} | ${s.code}.${k.n} | ${KIND[k.kind]?.label || ''} | ${[k.label, ...(k.targets || []).map(t => targetName(c, t))].filter(Boolean).join('; ')} | ${k.note || ''} |`);
    const text = lines.join('\n');
    try { await navigator.clipboard.writeText(text); api.toast('הטבלה הועתקה') }
    catch { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); api.toast('הטבלה הועתקה') } catch { api.toast('ההעתקה נחסמה בדפדפן') } ta.remove() }
  }
  function look(s) { if (!s) return; const [fx, fy] = frontOf(s, 1); api.focus3d({ pts: [[fx, fy, s.elev || 115]], room: api.roomOf(frontOf(s, 8))?.id, view: 'walk' }) }

  /* ---- inspector ---- */
  const inspector = {
    html(c, id) {
      const s = api.row(id); if (!s || s.spaceId !== c.space?.id) return null;
      const keys = s.keys || [];
      return `<div class="insp-head" data-dockh="insp"><h3>${esc(s.code)}</h3><span class="chip">קופסת מתגים</span>${api.dockButtons?.() || ''}</div>
        <div class="meta">${esc(roomName(c, s))}${s.estimate ? ' · מיקום וגובה משוערים' : ''}</div>
        <div class="eyebrow" style="margin-top:0">לחיצה על המקשים</div>
        <div class="swplate" style="display:flex;gap:4px;padding:6px;border:1px solid var(--line);border-radius:10px;background:var(--panel-2)">${keys.map((k, i) => { const p = pressable(k), on = p && keyOn(k);
          return `<button type="button" data-sw-press="${i}" data-tip="${esc(`${k.n}. ${k.label || KIND[k.kind]?.label || ''}${p ? (on ? ' · דולק' : ' · כבוי') : ''}`)}" aria-label="${esc(`מקש ${k.n}: ${k.label || ''}${p ? (on ? ', דולק' : ', כבוי') : ''}`)}" aria-pressed="${on}" style="flex:1;min-width:0;height:54px;border-radius:7px;border:1px solid ${on ? '#d79a2b' : 'var(--line)'};background:${on ? '#ffd98a' : 'var(--panel)'};color:${on ? '#5a3c00' : 'inherit'};cursor:pointer;opacity:${p ? 1 : .5};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;font-size:11px;line-height:1.1;padding:2px"><b style="font-family:var(--f-num)">${k.n}</b><span class="sw-lbl" style="overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;max-width:100%;font-size:10.5px;text-align:center;word-break:break-word">${esc(k.label || KIND[k.kind]?.label || '')}</span></button>` }).join('')}</div>
        <p class="muted" style="margin:4px 0 0">מדליק ומכבה בתלת־ממד את מה שהמקש מקושר אליו. מקלדת: 1–${keys.length || 1}.</p>
        <div class="eyebrow">פרטים</div>
        <div class="fields f2" style="margin-bottom:8px">
          <label>קוד<input id="sw-code" value="${esc(s.code)}" style="direction:ltr"></label>
          <label>גובה מרכז (ס״מ)<input id="sw-elev" type="number" step="1" value="${s.elev ?? ''}"></label>
          <label>מודולים<input id="sw-gang" type="number" min="1" max="12" step="1" value="${s.gang ?? 2}"></label>
          <label style="justify-content:flex-end"><span style="display:flex;gap:6px;align-items:center;color:var(--ink)"><input id="sw-est" type="checkbox" ${s.estimate ? 'checked' : ''} style="width:auto;height:auto"> משוער</span></label>
        </div>
        <div class="eyebrow">מקשים</div>
        ${keys.map((k, i) => `<div class="swkey" style="border:1px solid var(--line);border-radius:8px;padding:8px;margin-bottom:6px">
          <div style="display:flex;gap:6px;align-items:center">
            <b style="font-family:var(--f-num);min-width:2.6em;direction:ltr">${esc(short(s.code))}.${k.n}</b>
            <select id="sw-kind-${i}" style="height:28px;border:1px solid var(--line);border-radius:6px;background:var(--panel-2);font-size:12px">${KINDS.map(([v, l]) => `<option value="${v}" ${k.kind === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
            <span style="flex:1"></span>
            <button type="button" class="ico" data-sw-delkey="${i}" title="הסרת המקש" aria-label="הסרת המקש">×</button>
          </div>
          <input id="sw-label-${i}" class="lbl" placeholder="שולט על…" value="${esc(k.label || '')}" style="margin:6px 0 0;height:28px">
          <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:6px">${(k.targets || []).map((t, j) => `<span class="chip ghost">${esc(targetName(c, t))} <button type="button" data-sw-untarget="${i}:${j}" aria-label="הסרת הקישור" style="border:0;background:none;cursor:pointer;color:inherit">×</button></span>`).join('')}
            <button type="button" class="mini" data-sw-target="${i}">${mode?.pick === i ? 'לחץ על פריט או חלון בתכנית…' : '+ קישור'}</button></div>
          <input id="sw-knote-${i}" class="lbl" placeholder="הערה" value="${esc(k.note || '')}" style="margin:6px 0 0;height:28px">
        </div>`).join('')}
        <div class="acts" style="margin-top:6px"><button type="button" class="mini" id="sw-addkey">+ מקש</button>
          <button type="button" class="mini" id="sw-3d">${api.ui().mode === '3d' ? 'מבט על הקופסה' : 'הצגה בתלת־ממד'}</button>
          <button type="button" class="mini danger${Date.now() - armedDel < 5000 ? ' armed' : ''}" id="sw-del">${Date.now() - armedDel < 5000 ? 'ללחוץ שוב למחיקה' : 'מחיקה'}</button></div>
        <label class="fld" style="margin-top:10px">הערה<textarea id="sw-note" rows="2" style="width:100%;box-sizing:border-box;border:1px solid var(--line);border-radius:8px;background:var(--panel-2);padding:6px 8px;font:inherit;font-size:13px">${esc(s.note || '')}</textarea></label>
        <p class="muted" style="margin-top:8px">גרירה בתכנית מזיזה לאורך הקירות. חיצים: הזזה של 1 ס״מ (Shift: 10). Delete מוחק. ⌘Z מבטל.</p>`;
    },
    bind(box, c, id) {
      const s = () => api.row(id); if (!s()) return;
      const num = v => v === '' ? null : +v;
      const on = (sel, ev, fn) => box.querySelector(sel)?.addEventListener(ev, fn);
      on('#sw-code', 'change', e => save(s(), { code: e.target.value.trim() || s().code }));
      on('#sw-elev', 'change', e => save(s(), { elev: num(e.target.value) }));
      on('#sw-gang', 'change', e => save(s(), { gang: Math.max(1, Math.min(12, num(e.target.value) || 1)) }));
      on('#sw-est', 'change', e => save(s(), { estimate: e.target.checked }));
      on('#sw-note', 'change', e => save(s(), { note: e.target.value }));
      const setKey = (i, patch, label) => { const keys = structuredClone(s().keys || []); Object.assign(keys[i], patch); return save(s(), { keys }, label) };
      box.querySelectorAll('[id^="sw-kind-"]').forEach(el => el.onchange = () => setKey(+el.id.split('-').pop(), { kind: el.value }));
      box.querySelectorAll('[id^="sw-label-"]').forEach(el => el.onchange = () => setKey(+el.id.split('-').pop(), { label: el.value }));
      box.querySelectorAll('[id^="sw-knote-"]').forEach(el => el.onchange = () => setKey(+el.id.split('-').pop(), { note: el.value }));
      box.querySelectorAll('[data-sw-delkey]').forEach(b => b.onclick = () => { const keys = structuredClone(s().keys || []); keys.splice(+b.dataset.swDelkey, 1); keys.forEach((k, j) => k.n = j + 1); save(s(), { keys }, 'הסרת מקש') });
      box.querySelectorAll('[data-sw-untarget]').forEach(b => b.onclick = () => { const [i, j] = b.dataset.swUntarget.split(':').map(Number); const keys = structuredClone(s().keys || []); keys[i].targets.splice(j, 1); save(s(), { keys }, 'הסרת קישור') });
      box.querySelectorAll('[data-sw-target]').forEach(b => b.onclick = () => { const i = +b.dataset.swTarget; if (api.ui().mode === '3d') api.goto('plan'); mode = mode?.pick === i ? null : { pick: i }; api.render() });
      on('#sw-addkey', 'click', () => { const keys = structuredClone(s().keys || []); keys.push({ n: keys.length + 1, label: '', kind: 'light', targets: [] }); save(s(), { keys, gang: Math.max(s().gang || 1, keys.length) }, 'מקש חדש') });
      on('#sw-3d', 'click', () => look(s()));
      box.querySelectorAll('[data-sw-press]').forEach(b => { b.onclick = () => press(s(), +b.dataset.swPress); tipOn(b) });
      on('#sw-del', 'click', () => { if (Date.now() - armedDel < 5000) { armedDel = 0; remove(id) } else { armedDel = Date.now(); api.render(); setTimeout(() => api.render(), 5100) } });
    },
  };
  // a quick tooltip with the full name, only when the label on the key is cut
  let tipEl = null;
  function tipOn(b) {
    const hide = () => { tipEl?.remove(); tipEl = null }; hide();
    b.addEventListener('mouseenter', () => { const l = b.querySelector('.sw-lbl'); if (!l || (l.scrollHeight <= l.clientHeight + 1 && l.scrollWidth <= l.clientWidth + 1)) return;
      hide(); tipEl = document.createElement('div'); tipEl.textContent = b.dataset.tip; const r = b.getBoundingClientRect();
      Object.assign(tipEl.style, { position: 'fixed', zIndex: 50, maxWidth: '240px', padding: '6px 9px', borderRadius: '8px', background: 'var(--ink, #222)', color: 'var(--panel, #fff)', fontSize: '12px', lineHeight: '1.35', pointerEvents: 'none', boxShadow: '0 4px 14px rgba(0,0,0,.25)' });
      document.body.appendChild(tipEl); const t = tipEl.getBoundingClientRect();
      tipEl.style.left = Math.max(6, Math.min(innerWidth - t.width - 6, r.left + r.width / 2 - t.width / 2)) + 'px';
      tipEl.style.top = (r.top - t.height - 6 < 6 ? r.bottom + 6 : r.top - t.height - 6) + 'px' });
    b.addEventListener('mouseleave', hide); b.addEventListener('click', hide);
  }
  async function remove(id) { const s = api.row(id); if (!s) return; mode = null; await api.tx(`מחיקת ${s.code}`, () => api.remove(id)); api.select(null) }

  /* ---- keys ---- */
  async function key(e, id) {
    const s = api.row(id); if (!s) return false;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); await remove(id); return true }
    if (/^[1-9]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); press(s, +e.key - 1); return true }
    const st = e.shiftKey ? 10 : 1, mv = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
    if (!mv) return false; e.preventDefault();
    const horiz = s.rot % 180 === 0, d = horiz ? mv[0] : mv[1]; if (!d) return true;
    const c = api.ctx(), at = snapToWall(c, horiz ? s.x + d : s.x, horiz ? s.y : s.y + d, 30);
    if (at && at.wallId === s.wallId) { const { d: _, ...pos } = at; await save(s, pos, 'הזזת מתג') }
    return true;
  }
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && mode) { mode = null; e.stopImmediatePropagation(); api.render() } }, true);

  /* ---- 3D ---- */
  function items3d(c) {
    if (!show()) return [];
    return rowsOf(c).map(s => {
      const W = r1(plateW(s.gang)), n = Math.max(1, s.gang || 2), pitch = (W - 1.6) / n;
      const parts = [{ box: [0, 0, 0, W, 1, PLATE_H], m: 'plate', r: .5 }];
      for (let i = 0; i < n; i++) parts.push({ box: [r1(-W / 2 + .8 + pitch * (i + .5)), .9, 1.6, r1(pitch - .5), .5, PLATE_H - 3.2], m: 'key', r: .3 });
      const product = { id: `mod-switch-${n}`, updatedAt: 'sw2', name: s.code, category: 'other',
        footprint: { shape: 'rect', w: W, d: 1.4 }, height: PLATE_H,
        model: { v: 1, size: [W, 1.4, PLATE_H], materials: { plate: { color: '#f3f1ec', roughness: .35 }, key: { color: '#e9e6df', roughness: .3 } }, parts } };
      const [fx, fy] = frontOf(s, .7);
      return { id: s.id, x: r1(fx), y: r1(fy), rotation: s.rot, elev: Math.max(0, (s.elev ?? 115) - PLATE_H / 2), product };
    });
  }

  function lights(c) { const o = overrides(), out = {}; for (const [pid, v] of Object.entries(o)) if (c.byId.has(pid)) out[pid] = !!v; return out }

  return { name: 'מתגים', plan, panel, inspector, items3d, lights, key };
}
