/* 80HD Launcher - renderer */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const api = (name, ...a) => window.hd.call(name, ...a);

let S = null;            // state from main
let phase = 'idle';      // idle | preparing | running
let liveLog = [];
let logTab = 'live';
let vodkaUpd = null;
let prepOnly = false, updMsg = '';     // newest VODKA release, from the card menu's update check

const CARD_ART = { 'vodka-80hd': 'card-80hd', 'vodka-carhud': 'card-carhud', 'vodka-clean': 'card-clean' };
const ACCENTS = { Violet: '#8b5cff', Cyan: '#22d3ee', Lime: '#a3e635', Orange: '#fb923c', Red: '#f43f5e', Pink: '#ec4899', Gold: '#f5c542', Ice: '#bfe3ff' };
const KEYS = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F11', 'F12', 'Home', 'End', 'PageUp', 'PageDown', 'Delete'];

function toast(msg, bad) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(t._h); t._h = setTimeout(() => (t.className = 'toast' + (bad ? ' bad' : '')), bad ? 5200 : 2600);
}
async function guard(fn) { try { return await fn(); } catch (e) { toast(e.message, true); } }
const fmtSize = b => (b == null ? '' : b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');

// ------------------------------------------------------------ navigation
function go(page) {
  $$('#nav a').forEach(a => a.classList.toggle('active', a.dataset.page === page));
  $$('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + page));
  ({ runtimes: loadRuntimes, mods: () => { loadMenu(); loadMods(); }, custom: loadCustom, tools: loadTools, logs: loadLog, settings: () => window.hdSettings.load(), about: fillAbout })[page]?.();
}
$$('#nav a').forEach(a => a.addEventListener('click', () => go(a.dataset.page)));
$('#newsLogs').onclick = () => go('logs');

// ------------------------------------------------------------ window
$('#wMin').onclick = () => api('win:min');
$('#wMax').onclick = () => api('win:max');
$('#wClose').onclick = () => api('win:close');

// ------------------------------------------------------------ home
const profile = id => S.profiles.find(p => p.id === id) || S.profiles[0];

function renderHome() {
  const p = profile(S.cfg.selectedProfile);
  $('#heroName').textContent = p.name;
  $('#heroBlurb').textContent = p.blurb || p.tag || '';
  const sum = window.hdSettings && window.hdSettings.summary();
  $('#heroSet').innerHTML = sum ? `<span>${esc(window.hdSettings.profile())}</span>${esc(sum)}` : '';

  const v = S.versions;
  const items = [];
  items.push({ tag: 'vodka', label: 'VODKA', ver: v.vodka ? 'v' + v.vodka : 'not found', text: v.vodka ? `VODKA ${v.vodka} at ${S.vodkaDir}` : 'vodka.exe not found: set it in Settings' });
  items.push({ tag: 'hd', label: '80HD', ver: v.eightyHd ? 'v' + v.eightyHd : 'installed', text: '80HD mod menu · press F5 in game' });
  if (S.core && S.core.active) items.push({ tag: 'hd', label: '80HD CORE', ver: 'v' + S.core.version, text: 'F9: 80HD panel (small, full, hidden)' });
  if (v.vise) items.push({ tag: 'vise', label: 'VISE', ver: 'v' + v.vise, text: `VISE ${v.vise} · Luau scripts and plugins` });
  for (const c of (v.changes || []).slice(1, 2)) items.push({ tag: 'vodka', label: 'VODKA', ver: 'v' + c.version, text: c.title });
  $('#newsList').innerHTML = items.map(i => `
    <div class="news-item"><div class="news-meta"><span class="tag ${i.tag}">${i.label}</span>${esc(i.ver)}</div>
    <div class="news-text" title="${esc(i.text)}">${esc(i.text)}</div></div>`).join('');

  const running = S.running && S.running.profileId;
  const live = S.profiles.filter(p => !p.archived), archived = S.profiles.filter(p => p.archived);
  const upd = vodkaUpd && vodkaUpd.available;
  $('#cards').innerHTML = live.map(pr => {
    const art = CARD_ART[pr.id] || 'card-custom';
    return `<div class="card ${pr.id === S.cfg.selectedProfile ? 'sel' : ''} ${running === pr.id ? 'running' : ''}" data-id="${esc(pr.id)}" style="background-image:url(assets/${art}.jpg)">
      <button class="card-cog" data-cog="${esc(pr.id)}" title="Options"><svg viewBox="0 0 24 24"><path d="M19.4 13a7.6 7.6 0 0 0 0-2l2-1.6a.5.5 0 0 0 .1-.6l-1.9-3.3a.5.5 0 0 0-.6-.2l-2.4 1a7.3 7.3 0 0 0-1.7-1l-.4-2.5a.5.5 0 0 0-.5-.4h-3.8a.5.5 0 0 0-.5.4l-.4 2.5a7.3 7.3 0 0 0-1.7 1l-2.4-1a.5.5 0 0 0-.6.2L2.6 8.8a.5.5 0 0 0 .1.6l2 1.6a7.6 7.6 0 0 0 0 2l-2 1.6a.5.5 0 0 0-.1.6l1.9 3.3c.1.2.4.3.6.2l2.4-1c.5.4 1.1.7 1.7 1l.4 2.5c0 .2.2.4.5.4h3.8c.3 0 .5-.2.5-.4l.4-2.5c.6-.3 1.2-.6 1.7-1l2.4 1c.2.1.5 0 .6-.2l1.9-3.3a.5.5 0 0 0-.1-.6zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z"/></svg></button>
      <div class="card-body"><div class="card-name"><b>${esc(pr.name)}</b><span>${esc(pr.tag || 'CUSTOM')}</span></div>
      ${upd ? `<div class="card-ver">${esc(vodkaUpd.current)} <em>UPDATE AVAILABLE</em></div>` : ''}
      <div class="card-blurb">${esc(pr.blurb || '')}</div></div></div>`;
  }).join('') + `<div class="card add" id="addProfile"><div><div class="plus">+</div><b>CUSTOM BUILDS</b><span>${(S.cfg.customProfiles || []).length} builds · add one</span>${archived.length ? `<a class="archived-link" id="archivedLink">${archived.length} archived</a>` : ''}</div></div>`;

  $$('#cards .card[data-id]').forEach(c => c.addEventListener('click', async e => {
    const cog = e.target.closest('[data-cog]');
    if (cog) { e.stopPropagation(); return cardMenu(cog, cog.dataset.cog); }
    if (phase !== 'idle') return;
    S.cfg = await api('config:save', { selectedProfile: c.dataset.id });
    renderHome();
  }));
  const al = $('#archivedLink');
  if (al) al.onclick = e => { e.stopPropagation(); archivedMenu(al, archived); };
  $('#addProfile').onclick = () => openProfile(null);
  renderPhase();
}

// ------------------------------------------------------------ card menu (like VODKA's card menu)
const MI = {
  options: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  locate: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="2.5"/><path d="m14 15 2 2"/>',
  explorer: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  update: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  prepare: '<rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>',
  archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"/>',
};
function closeMenu() { const m = $('#cardMenu'); if (m) m.remove(); document.removeEventListener('mousedown', outside, true); }
function outside(e) { if (!e.target.closest('#cardMenu')) closeMenu(); }
function showMenu(anchor, items) {
  closeMenu();
  const m = document.createElement('div');
  m.id = 'cardMenu'; m.className = 'card-menu';
  m.innerHTML = items.map((it, i) => `<button data-i="${i}" ${it.disabled ? 'disabled' : ''}><svg viewBox="0 0 24 24">${MI[it.icon] || MI.options}</svg><span>${esc(it.label)}</span></button>`).join('');
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px';
  m.style.top = (r.top - h - 8 > 8 ? r.top - h - 8 : r.bottom + 8) + 'px';
  m.querySelectorAll('button').forEach(b => (b.onclick = () => { closeMenu(); items[+b.dataset.i].run(); }));
  setTimeout(() => document.addEventListener('mousedown', outside, true));
}
async function act(action, id) {
  const r = await guard(() => api('card:action', action, id));
  if (r === undefined) return;
  S = await api('state');
  renderHome();
  if (r && r.message) toast(r.message);
}
function cardMenu(anchor, id) {
  const pr = S.profiles.find(p => p.id === id);
  const idle = phase === 'idle';
  const items = [
    { icon: 'options', label: 'Options...', run: () => (pr.builtin ? go('settings') : openProfile(id)) },
    { icon: 'locate', label: 'Locate...', disabled: !idle, run: () => act('locate', id) },
    { icon: 'explorer', label: 'Open in Explorer', run: () => act('explorer', id) },
  ];
  if (vodkaUpd && vodkaUpd.available) items.push({ icon: 'update', label: `Update VODKA (${vodkaUpd.current} → v${vodkaUpd.latest})`, disabled: !idle, run: () => act('update', id).then(() => checkVodka(true)) });
  items.push({ icon: 'prepare', label: 'Pre-compile shaders + pipelines', disabled: !idle, run: async () => {
    const problems = await guard(() => api('game:preflight', id));
    if (!problems) return;
    if (problems.length) { toast(problems[0], true); return; }
    liveLog = []; phase = 'preparing'; renderPhase();
    act('prepare', id);
  } });
  items.push({ icon: 'archive', label: 'Archive', run: () => act('archive', id) });
  showMenu(anchor, items);
}
function archivedMenu(anchor, list) {
  showMenu(anchor, list.map(p => ({ icon: 'archive', label: 'Restore ' + p.name + (p.tag ? ' · ' + p.tag : ''), run: () => act('unarchive', p.id) })));
}
async function checkVodka(force) {
  const r = await api('vodka:update-info', !!force).catch(() => null);
  vodkaUpd = r && !r.error ? r : null;
  if (S) renderHome();
}

function renderPhase(msg) {
  const play = $('#playBtn'), side = $('#sideLaunch'), chip = $('#statusChip');
  const busy = phase !== 'idle';
  play.classList.toggle('running', busy);
  side.classList.toggle('running', busy);
  play.querySelector('svg').innerHTML = busy ? '<rect x="7" y="7" width="10" height="10" rx="1.5"/>' : '<path d="M8 5.5v13l10.5-6.5z"/>';
  $('#playText').textContent = busy ? 'STOP' : 'PLAY';
  $('#sideLaunchText').textContent = busy ? 'Stop' : 'Launch';
  chip.className = 'status-chip nodrag' + (phase === 'preparing' || phase === 'runtimes' ? ' busy' : phase === 'running' ? ' live' : '');
  const p = S && profile(S.cfg.selectedProfile);
  if (phase === 'updating') { $('#statusText').textContent = 'Updating VODKA'; $('#runInfo').innerHTML = esc(updMsg || 'Updating VODKA…'); }
  else if (phase === 'runtimes') { $('#statusText').textContent = 'Installing runtimes'; $('#runInfo').innerHTML = `Installing the runtimes <b>${esc(p.name)}</b> needs, then starting…`; }
  else if (phase === 'preparing') { $('#statusText').textContent = 'Preparing shaders'; $('#runInfo').innerHTML = prepOnly ? 'Pre-compiling shaders and pipelines…' : `Preparing shaders for <b>${esc(p.name)}</b>, then starting the game…`; }
  else if (phase === 'running') { $('#statusText').textContent = 'Playing ' + p.name; $('#runInfo').innerHTML = `<b>${esc(p.name)}</b> is running. Press F5 in game for 80HD.`; }
  else {
    const bad = S && S.checks.some(c => !c.ok && c.label !== 'Shader cache');
    $('#statusText').textContent = bad ? 'Setup needed' : 'Ready';
    if (bad) chip.classList.add('bad');
    $('#runInfo').innerHTML = msg ? esc(msg) : bad ? 'Some paths are missing. Open <b>Settings</b> to fix them.' : '';
  }
  $$('#page-mods .sw').forEach(s => (s.disabled = busy || s.dataset.core === '1'));
  renderPrep();
}

async function playOrStop() {
  if (phase === 'updating') return;
  if (phase !== 'idle') { await api('game:stop'); return; }
  const id = S.cfg.selectedProfile;
  const problems = await guard(() => api('game:preflight', id));
  if (!problems) return;
  if (problems.length) { toast(problems[0], true); go('settings'); return; }
  liveLog = [];
  phase = 'preparing';
  renderPhase();
  await guard(() => api('game:launch', id));
}
$('#playBtn').onclick = playOrStop;
$('#sideLaunch').onclick = playOrStop;

window.hd.on('game:state', st => {
  phase = st.phase;
  if (st.phase === 'preparing') prepOnly = !!st.prepareOnly;
  if (st.phase === 'updating') updMsg = st.message || '';
  S.running = phase === 'idle' ? null : { profileId: st.profileId };
  if (phase === 'idle' && st.message) toast(st.message, st.error || (st.code && st.code !== 0));
  renderHome();
  renderPhase(phase === 'idle' ? st.message : '');
});
// Shader preparation progress bar (from VODKA's PROGRESS lines).
const prepState = { done: null, total: null, limit: null };
function renderPrep() {
  const box = $('#prep');
  box.hidden = phase !== 'preparing';
  if (box.hidden) return;
  const { done, total, limit } = prepState;
  const known = done != null && total;
  $('#prepTrack').classList.toggle('indeterminate', !known);
  $('#prepFill').style.width = known ? Math.min(100, (done / total) * 100).toFixed(1) + '%' : '';
  const n = v => v.toLocaleString();
  $('#prepCount').textContent = known ? `${n(done)} / ${n(total)} shaders` + (limit ? ` · ${limit.reason === 'ram' ? 'low memory' : 'pagefile limit'}: ${limit.workers} at a time` : '')
    : 'Finding shaders…';
  $('#prepPct').textContent = known ? Math.floor((done / total) * 100) + '%' : '';
}
window.hd.on('game:progress', p => {
  if (p.done === null && p.total === null && !('limit' in p)) { prepState.done = prepState.total = null; prepState.limit = null; }
  if ('limit' in p) prepState.limit = p.limit;
  if (p.total != null) { prepState.done = p.done; prepState.total = p.total; }
  renderPrep();
});
window.hd.on('game:log', line => {
  liveLog.push(line);
  if (liveLog.length > 3000) liveLog.shift();
  if (logTab === 'live' && $('#page-logs').classList.contains('active')) appendLog(line);
});
window.hd.on('win:max', () => {});

// ------------------------------------------------------------ profiles
let editing = null;
function openProfile(id) {
  editing = id ? S.profiles.find(p => p.id === id) : null;
  $('#profTitle').textContent = editing ? 'Edit build' : 'New custom build';
  $('#prName').value = editing ? editing.name : '';
  $('#prTag').value = editing ? editing.tag || '' : 'VODKA · CUSTOM';
  $('#prBlurb').value = editing ? editing.blurb || '' : '';
  $('#prMods').value = editing ? editing.modsDir || '' : '';
  $('#prNoMods').checked = editing ? !!editing.noMods : false;
  $('#prEnv').value = editing ? editing.env || '' : '';
  $('#prDelete').style.display = editing ? '' : 'none';
  $('#profModal').classList.add('open');
  $('#prName').focus();
}
$('#prCancel').onclick = () => $('#profModal').classList.remove('open');
$('#prBrowse').onclick = async () => { const f = await guard(() => api('pick:folder', $('#prMods').value || S.vodkaDir)); if (f) $('#prMods').value = f; };
$('#prSave').onclick = () => guard(async () => {
  const name = $('#prName').value.trim();
  if (!name) return toast('Give the build a name.', true);
  const p = { id: editing ? editing.id : '', name: name.toUpperCase(), tag: $('#prTag').value.trim().toUpperCase(), blurb: $('#prBlurb').value.trim(),
    modsDir: $('#prMods').value.trim(), noMods: $('#prNoMods').checked, env: $('#prEnv').value };
  S.profiles = await api('profile:save', p);
  S = await api('state');
  $('#profModal').classList.remove('open');
  renderHome();
});
$('#prDelete').onclick = () => guard(async () => {
  await api('profile:delete', editing.id);
  S = await api('state');
  $('#profModal').classList.remove('open');
  renderHome();
});

// ------------------------------------------------------------ runtimes
const RT_INFO = {
  D3D12: 'Microsoft\'s Direct3D 12 runtime. Needed on every PC.',
  DLSS: 'NVIDIA upscaling (Super Resolution).',
  DLSSRR: 'NVIDIA Ray Reconstruction (optional).',
  DLSSLATEWARP: 'Reflex 2 Frame Warp (optional, only if you turn Frame Warp on).',
  DLSSINT8: 'Community DLSS INT8 accelerator for RTX 30 cards (optional, experimental).',
  Streamline: 'NVIDIA Streamline: DLSS Frame Generation and Reflex.',
  MFG: 'Unlocks DLSS Frame Generation on RTX 20/30/40.',
  FSR: 'AMD FidelityFX upscaling and frame generation (any GPU).',
  XeSS: 'Intel XeSS upscaling and frame generation (any GPU).',
  SDL3: 'Controller input (PlayStation, Xbox and others).',
};
let rtBusy = false;
async function loadRuntimes() {
  $('#rtRec').innerHTML = $('#rtOther').innerHTML = '<div class="mod-note">Checking files…</div>';
  const r = await guard(() => api('runtimes:list'));
  if (!r) return;
  const g = r.gpu || {};
  $('#rtSys').innerHTML = [['Graphics', g.gpu || 'Unknown'], ['Video memory', g.vramBytes ? (g.vramBytes / 2 ** 30).toFixed(1) + ' GiB' : '—'], ['Driver', g.driverVersion || '—'], ['Runtimes folder', S.vodkaDir]]
    .map(([k, v]) => `<div><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div></div>`).join('');
  if (r.error) { $('#rtRec').innerHTML = `<div class="warnbox">${esc(r.error)}</div>`; $('#rtOther').innerHTML = ''; return; }
  const row = it => `<div class="rt-item ${it.status}">
      <div class="d"></div>
      <div class="grow"><div class="nm">${esc(it.label)}</div><div class="meta">${esc(RT_INFO[it.id] || '')} <span class="muted small">· ${esc(it.folder ? it.folder + '\\' : 'next to vodka.exe')}</span></div></div>
      ${it.link ? `<a class="src" data-url="${esc(it.link)}">Source ↗</a>` : ''}
      <span class="st-pill ${it.status}">${it.status === 'verified' ? 'Verified' : it.status === 'missing' ? 'Not installed' : 'Different version'}</span>
      <button class="btn ${it.status === 'verified' ? '' : 'primary'}" data-inst="${esc(it.id)}">${it.status === 'verified' ? 'Reinstall' : it.status === 'missing' ? 'Install' : 'Repair'}</button>
    </div>`;
  const rec = r.items.filter(i => i.recommended), other = r.items.filter(i => !i.recommended);
  const ok = rec.filter(i => i.status === 'verified').length;
  $('#rtRecCount').innerHTML = `<span class="tag ${ok === rec.length ? 'ok' : 'warn'}">${ok}/${rec.length} VERIFIED</span>`;
  $('#rtRec').innerHTML = rec.map(row).join('');
  $('#rtOther').innerHTML = other.map(row).join('');
  $('#rtInstallRec').disabled = rtBusy || ok === rec.length;
  $('#rtInstallRec').dataset.ids = rec.filter(i => i.status !== 'verified').map(i => i.id).join(',');
  $$('#page-runtimes [data-inst]').forEach(b => { b.disabled = rtBusy; b.onclick = () => installRt([b.dataset.inst]); });
  $$('#page-runtimes [data-url]').forEach(a => (a.onclick = () => guard(() => api('open:url', a.dataset.url))));
}
async function installRt(ids) {
  if (phase !== 'idle') return toast('Close the game before installing runtimes.', true);
  $('#rtLogPanel').style.display = '';
  $('#rtLog').innerHTML = '';
  rtBusy = true;
  $$('#page-runtimes button').forEach(b => (b.disabled = true));
  const ok = await guard(() => api('runtimes:install', ids));
  if (!ok) { rtBusy = false; loadRuntimes(); }
}
window.hd.on('rt:log', line => {
  const v = $('#rtLog');
  const d = document.createElement('div'); d.className = lineClass(line); d.textContent = line;
  v.appendChild(d); v.scrollTop = v.scrollHeight;
});
window.hd.on('rt:done', code => { rtBusy = false; toast(code === 0 ? 'Runtimes installed and verified' : 'The installer stopped: see its output', code !== 0); loadRuntimes(); });
$('#rtVerify').onclick = () => loadRuntimes();
$('#rtInstallRec').onclick = () => { const ids = $('#rtInstallRec').dataset.ids; if (ids) installRt(ids.split(',')); };

// ------------------------------------------------------------ mods
async function loadMods() {
  const r = await guard(() => api('mods:list'));
  if (!r) return;
  $('#dupWarn').innerHTML = r.duplicates.length ? `<div class="warnbox">${r.duplicates.map(d =>
    `<b>${esc(d.name)}</b> is on in ${d.places.map(esc).join(' and ')}. If both folders load, it runs twice; turn one copy off.`).join('<br>')}<br><span class="muted">The Car HUD folder only loads with the CAR HUD profile.</span></div>` : '';
  $('#modSections').innerHTML = r.sections.map(s => `
    <div class="panel mod-sec">
      <div class="mod-head"><h3>${esc(s.title)}</h3><span class="count">${s.items.filter(i => i.enabled).length} on · ${s.items.length} total</span>
        <span class="grow"></span><button class="btn" data-add="${s.id}">Add…</button><button class="btn" data-open="${esc(s.folder)}">Open folder</button></div>
      <div class="mod-note">${esc(s.note)} <span class="muted small">${esc(s.folder)}</span></div>
      ${s.exists ? '' : '<div class="mod-note">This folder does not exist yet.</div>'}
      ${s.items.map(i => `
        <div class="mod-item ${i.enabled ? '' : 'off'}">
          <input type="checkbox" class="sw" ${i.enabled ? 'checked' : ''} data-core="${i.core ? 1 : 0}" data-sec="${s.id}" data-file="${esc(i.file)}" ${phase !== 'idle' || i.core ? 'disabled' : ''}>
          <div class="grow"><div class="nm">${esc(i.name)} ${i.core ? '<span class="badge">CORE</span>' : ''} ${/80hd/i.test(i.name) ? '<span class="badge hd">80HD</span>' : /^carhud\.asi$/i.test(i.name) ? '<span class="badge hd">CAR HUD</span>' : ''}</div>
          <div class="meta">${fmtSize(i.size)}${i.mtime ? ' · ' + new Date(i.mtime).toLocaleDateString() : ''}</div></div>
        </div>`).join('') || '<div class="mod-note">Nothing here.</div>'}
    </div>`).join('');
  $$('#modSections .sw').forEach(sw => sw.addEventListener('change', () => guard(async () => {
    try { await api('mods:toggle', sw.dataset.sec, sw.dataset.file, sw.checked); }
    catch (e) { sw.checked = !sw.checked; throw e; }
    loadMods();
  })));
  $$('#modSections [data-open]').forEach(b => (b.onclick = () => api('open:path', b.dataset.open)));
  $$('#modSections [data-add]').forEach(b => (b.onclick = () => guard(async () => { await api('mods:add', b.dataset.add); loadMods(); })));
}

// ------------------------------------------------------------ custom content
let customRows = [], addons = [];
async function loadCustom() {
  const r = await guard(() => api('custom:read'));
  if (!r) return;
  customRows = r.rows; addons = r.addons;
  $('#customFile').textContent = r.file;
  renderCustom();
}
function renderCustom() {
  const cats = ['Jewelry', 'Clothing', 'Hats and Glasses', 'Cars', 'Props'];
  $('#customTbl tbody').innerHTML = customRows.map((r, i) => {
    const found = addons.includes((r.model || '').toLowerCase()) || addons.some(a => a.startsWith((r.model || '').toLowerCase() + '_') || a === (r.model || '').toLowerCase());
    const st = r.type === 'car' ? '<span class="tag vise">CAR</span>' : found ? '<span class="tag ok">IN ADDON</span>' : '<span class="tag warn">NOT IN ADDON</span>';
    return `<tr data-i="${i}">
      <td><input list="cats" data-k="category" value="${esc(r.category)}"></td>
      <td><input data-k="name" value="${esc(r.name)}"></td>
      <td><select data-k="type"><option value="wear" ${r.type === 'wear' ? 'selected' : ''}>wear</option><option value="car" ${r.type === 'car' ? 'selected' : ''}>car</option></select></td>
      <td><input data-k="model" value="${esc(r.model)}" spellcheck="false"></td>
      <td><input data-k="notes" value="${esc(r.notes)}"></td>
      <td class="st">${st}</td>
      <td><button class="del" title="Remove">✕</button></td></tr>`;
  }).join('') + `<datalist id="cats">${cats.map(c => `<option value="${c}">`).join('')}</datalist>`;
  $$('#customTbl tbody tr').forEach(tr => {
    const i = +tr.dataset.i;
    tr.querySelectorAll('[data-k]').forEach(el => el.addEventListener('input', () => { customRows[i][el.dataset.k] = el.value; }));
    tr.querySelector('.del').onclick = () => { customRows.splice(i, 1); renderCustom(); };
  });
}
$('#customAdd').onclick = () => { customRows.push({ category: 'Jewelry', name: '', type: 'wear', model: '', notes: '' }); renderCustom(); };
$('#customSave').onclick = () => guard(async () => { customRows = await api('custom:save', customRows); renderCustom(); toast('Custom content saved · 80HD reads it on the next start'); });

// ------------------------------------------------------------ 80HD menu
let menu = { key: 'F5', accent: 'Violet', side: 'left', scale: 0.8, block: true };
async function loadMenu() {
  const r = await guard(() => api('menu:read'));
  if (!r) return;
  const ini = r.ini;
  menu = { key: ini.menu_key || 'F5', accent: ini.accent || 'Violet', side: ini.side || 'left', scale: parseFloat(ini.scale) || 1, block: (ini.block_game_input || 'on') === 'on' };
  $('#mKey').innerHTML = KEYS.map(k => `<option ${k === menu.key ? 'selected' : ''}>${k}</option>`).join('');
  $('#mAccent').innerHTML = Object.entries(ACCENTS).map(([n, c]) => `<button title="${n}" data-a="${n}" style="background:${c}" class="${n === menu.accent ? 'on' : ''}"></button>`).join('');
  $$('#mAccent button').forEach(b => (b.onclick = () => { menu.accent = b.dataset.a; $$('#mAccent button').forEach(x => x.classList.toggle('on', x === b)); preview(); }));
  $$('#mSide button').forEach(b => { b.classList.toggle('on', b.dataset.v === menu.side); b.onclick = () => { menu.side = b.dataset.v; $$('#mSide button').forEach(x => x.classList.toggle('on', x === b)); preview(); }; });
  $('#mScale').value = menu.scale;
  $('#mBlock').checked = menu.block;
  $('#mCars').value = r.cars;
  $('#menuFile').textContent = r.present ? r.file : '80HD.asi is not in plugins\\ (turned off?)';
  preview();
}
function preview() {
  $('#mScaleV').textContent = Number(menu.scale).toFixed(2);
  $('#mPreview').classList.toggle('right', menu.side === 'right');
  $('#mPreview').style.setProperty('--acc', ACCENTS[menu.accent] || '#8b5cff');
  $('.mm').style.transform = `scale(${0.75 + (menu.scale - 0.8) * 1.2})`;
  $('#mmKey').textContent = menu.key;
}
$('#mKey').onchange = e => { menu.key = e.target.value; preview(); };
$('#mScale').oninput = e => { menu.scale = parseFloat(e.target.value); preview(); };
$('#mBlock').onchange = e => { menu.block = e.target.checked; };
$('#menuSave').onclick = () => guard(async () => {
  if (phase !== 'idle') return toast('Close the game first: 80HD writes this file while it runs.', true);
  await api('menu:save', { menu_key: menu.key, accent: menu.accent, side: menu.side, scale: Number(menu.scale).toFixed(2), block_game_input: menu.block ? 'on' : 'off' });
  toast('80HD settings saved');
});
$('#carsSave').onclick = () => guard(async () => { await api('menu:saveCars', $('#mCars').value); toast('Cars saved · they show in Search Cars next start'); });

// ------------------------------------------------------------ tools
async function loadTools() {
  const t = await guard(() => api('tools:list'));
  if (!t) return;
  $('#toolGrid').innerHTML = t.map(x => `<div class="tool ${x.available ? '' : 'na'}" data-id="${x.id}">
    <div class="k">${x.kind === 'folder' ? 'FOLDER' : 'TOOL'}</div><b>${esc(x.name)}</b><span>${esc(x.available ? x.desc : 'Not found: ' + (x.path || ''))}</span></div>`).join('');
  $$('#toolGrid .tool').forEach(el => (el.onclick = () => !el.classList.contains('na') && guard(() => api('tools:run', el.dataset.id))));
}

// ------------------------------------------------------------ logs
function lineClass(l) { return l.startsWith('[80HD]') ? 'l80' : /\b(ERROR|error|panic|Crash)\b/.test(l) ? 'lerr' : /\bWARN\b/.test(l) ? 'lwarn' : ''; }
function appendLog(line) {
  const v = $('#logView');
  const atEnd = v.scrollTop + v.clientHeight >= v.scrollHeight - 30;
  const d = document.createElement('div'); d.className = lineClass(line); d.textContent = line;
  v.appendChild(d);
  while (v.childNodes.length > 3000) v.removeChild(v.firstChild);
  if (atEnd) v.scrollTop = v.scrollHeight;
}
async function loadLog() {
  const v = $('#logView');
  v.innerHTML = '';
  if (logTab === 'live') {
    const lines = liveLog.length ? liveLog : (await guard(() => api('game:log'))) || [];
    if (!lines.length) v.textContent = 'Nothing yet. Press PLAY and VODKA\'s output shows here as it runs.';
    else lines.forEach(appendLog);
    $('#logFile').textContent = '';
  } else {
    const r = await guard(() => api('logs:read', logTab));
    if (!r) return;
    r.text.split(/\r?\n/).forEach(appendLog);
    $('#logFile').textContent = r.file;
  }
  v.scrollTop = v.scrollHeight;
}
$$('#logTabs [data-l]').forEach(b => (b.onclick = () => { logTab = b.dataset.l; $$('#logTabs [data-l]').forEach(x => x.classList.toggle('active', x === b)); loadLog(); }));
$('#logRefresh').onclick = loadLog;

// ------------------------------------------------------------ about
function fillAbout() {
  $('#checkList').innerHTML = S.checks.map(c => `<div class="check ${c.ok ? '' : 'no'}"><div class="d"></div><div><div>${esc(c.label)}</div><span>${esc(c.detail)}</span></div></div>`).join('');
}
$('#openLicense').onclick = () => guard(() => api('open:license'));

// ------------------------------------------------------------ background photos (slow zoom + rotation)
let bg = { photos: [], interval: 20, zoom: true }, bgIndex = 0, bgTimer = null, bgFront = 'bgA';
function setLayer(el, url) { el.style.backgroundImage = url ? `url("${url}")` : ''; }
function showPhoto(i, instant) {
  const url = bg.photos.length ? bg.photos[i % bg.photos.length] : null;
  const back = bgFront === 'bgA' ? 'bgB' : 'bgA';
  const next = document.getElementById(instant ? bgFront : back), prev = document.getElementById(instant ? back : bgFront);
  const swap = () => {
    setLayer(next, url);
    next.style.animation = 'none'; void next.offsetWidth; next.style.animation = '';   // restart the zoom with each photo
    next.classList.add('on'); if (!instant) prev.classList.remove('on');
    if (!instant) bgFront = back;
    document.querySelector('.backdrop').style.backgroundImage = url ? `url("${url}")` : '';
  };
  if (!url) return swap();
  const img = new Image(); img.onload = swap; img.onerror = () => { bg.photos.splice(i % bg.photos.length, 1); }; img.src = url;
}
function applyBg(state, keepIndex) {
  bg = state;
  document.querySelector('.hero-bg').classList.toggle('zoom', !!bg.zoom);
  document.documentElement.style.setProperty('--zoom-time', Math.max(6, Number(bg.interval) || 20) + 's');
  if (!keepIndex || bgIndex >= bg.photos.length) bgIndex = 0;
  showPhoto(bgIndex, true);
  clearInterval(bgTimer);
  if (bg.photos.length > 1 && Number(bg.interval) > 0) bgTimer = setInterval(() => { bgIndex = (bgIndex + 1) % bg.photos.length; showPhoto(bgIndex); }, Number(bg.interval) * 1000);
}
window.hd.on('bg:changed', st => applyBg(st, true));

// ------------------------------------------------------------ themes
const THEME_GRADS = {
  '80hd': ['#f8107f', '#fb3f5c', '#fb6d20'], vice: ['#ff4d8d', '#c04dff', '#4dc3ff'], ocean: ['#18e0d0', '#1aa6e8', '#3a6bff'],
  leonida: ['#ff9442', '#ff5f6d', '#ffc371'], obsidian: ['#ffffff', '#c9c9c9', '#8a8a8a'], vodka: ['#f97316', '#fb923c', '#fdba74'],
};
function applyTheme(id) {
  const g = THEME_GRADS[id] || THEME_GRADS['80hd'];
  const r = document.documentElement.style;
  r.setProperty('--grad', `linear-gradient(100deg, ${g[0]} 0%, ${g[1]} 50%, ${g[2]} 100%)`);
  r.setProperty('--acc', g[1]);
  document.body.dataset.theme = id;
}
window.hdApplyTheme = applyTheme;
window.hdToast = toast;
window.hdRefreshState = async () => { S = await api('state'); renderHome(); };

// ------------------------------------------------------------ start
(async () => {
  S = await api('state');
  applyTheme(S.cfg.theme);
  try { applyBg(await api('bg:state')); } catch {}
  $('#appVer').textContent = '80HD Launcher v' + (S.appVersion || '');
  if (S.running) phase = 'running';
  renderHome();
  try { await window.hdSettings.load(); renderHome(); } catch {}
  checkVodka(false);
  setTimeout(checkUpdates, 1500);
})();

// ------------------------------------------------------------ update pop-up
let updQueue = [];
async function checkUpdates() {
  const r = await api('updates:check').catch(() => null);
  if (!r) return;
  updQueue = [];
  if (r.app) updQueue.push(Object.assign({ kind: 'app' }, r.app));
  if (r.vodka) updQueue.push(Object.assign({ kind: 'vodka' }, r.vodka));
  nextUpdate();
}
function nextUpdate() {
  const u = updQueue.shift();
  const m = $('#updModal');
  if (!u) { m.classList.remove('open'); return; }
  const isApp = u.kind === 'app';
  $('#updKicker').textContent = isApp ? '80HD UPDATE' : 'VODKA UPDATE';
  $('#updTitle').textContent = `${isApp ? '80HD' : 'VODKA'} ${u.latest} is available`;
  $('#updVers').textContent = `You have ${u.current}.` + (isApp ? ' 80HD closes, installs the update and opens again.' : ' Your settings, mods and shader cache stay.');
  $('#updNotes').textContent = (u.notes || '').trim();
  $('#updStatus').textContent = '';
  ['#updNow', '#updLater', '#updSkip'].forEach(b => ($(b).disabled = false));
  $('#updLater').onclick = () => nextUpdate();
  $('#updSkip').onclick = async () => { await api('updates:skip', u.kind, u.latest); nextUpdate(); };
  $('#updNow').onclick = async () => {
    if (phase !== 'idle') { $('#updStatus').textContent = 'Close the game first, then try again.'; return; }
    ['#updNow', '#updLater', '#updSkip'].forEach(b => ($(b).disabled = true));
    $('#updStatus').textContent = isApp ? 'Downloading the installer…' : 'Downloading VODKA…';
    try {
      const r = await api(isApp ? 'updates:install-app' : 'updates:install-vodka');
      if (isApp) { $('#updStatus').textContent = 'Installing. 80HD will open again in a moment.'; return; }
      toast((r && r.message) || 'VODKA updated.');
      await checkVodka(true);
      S = await api('state'); renderHome();
      nextUpdate();
    } catch (e) {
      $('#updStatus').textContent = e.message;
      ['#updNow', '#updLater', '#updSkip'].forEach(b => ($(b).disabled = false));
    }
  };
  m.classList.add('open');
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') { $('#profModal').classList.remove('open'); closeMenu(); } });
