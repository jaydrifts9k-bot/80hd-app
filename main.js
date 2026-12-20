// 80HD Launcher - main process (GPL-3.0-or-later)
// Starts the user's VODKA build exactly the way the VODKA 0.8.1 launcher does
// (ported from launcher/src-tauri/src/process/environment.rs, platform/windows/launch.rs and
// process/plan.rs), edits the same settings.ini and bindings.ini, and manages 80HD's mods.
const { app, BrowserWindow, ipcMain, dialog, shell, screen, protocol, net } = require('electron');
const { pathToFileURL } = require('url');
// hdbg://img/<file> serves photos from the Backgrounds folder to the page.
protocol.registerSchemesAsPrivileged([{ scheme: 'hdbg', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const ini = require('./lib/settings-ini');
const bindings = require('./lib/bindings');
const bundle = require('./lib/bundle');
const vupd = require('./lib/vodka-update');
const aupd = require('./lib/app-update');

const APPDATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const LOCALAPPDATA = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
// 80HD's own game core (VODKA + VISE + 80HD Mod Menu + Car HUD), installed from resources\game.
const GAME_ROOT = path.join(LOCALAPPDATA, '80HD', 'VODKA');
const BUILTIN_EXE = path.join(GAME_ROOT, 'vodka.exe');
const OLD_VODKA = path.join(LOCALAPPDATA, 'VODKA');
const bundleSrc = () => { const a = path.join(process.resourcesPath || '', 'game'); return exists(path.join(a, '80hd-bundle.json')) ? a : path.join(__dirname, 'game'); };
let gameSetup = { ok: true };
const VODKA_LAUNCHER_CFG = path.join(APPDATA, 'app.skuza.vodka', 'launcher-config.json');
const GAME_EXE = 'game_scarlett_master.exe';

let win = null;
let cfgPath = null;
let cfg = null;
let game = null;
let runLog = [];

// ---------------------------------------------------------------- config
function exists(p) { try { return !!p && fs.existsSync(p); } catch { return false; } }
function readJson(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } }

// VODKA 0.8.1 LaunchOptions::default (launcher/src-tauri/src/config.rs)
const LAUNCH_DEFAULTS = {
  console: 'series-s', resolution: 'default', skipIntro: true, streamBudget: null, cardBudget: null, keptMipsMb: null,
  ultimateEdition: false, viceCityPack: false, dlssPreset: 'default', dlssInt8: 'off', rt: 'hardware', mipBias: null,
  subrenderWorkers: 0, lazyPipelines: false, prepareMode: 'full', perfOverlay: false, hidePipelineBanner: false,
  autoMinimize: true, autoRuntimes: true, gameLanguage: 'auto', ultrawide: false, disableNativeMods: false,
  allowTearing: true, vsync: false, asyncCompute: true, weatherFix: false, rainFix: false, gpuCrashDiagnostics: false,
  dsInput: 'auto', dsTriggers: true, dsTriggerStrength: 'strong', dsLightbar: 'dynamic', dsHaptics: true,
  dstorageCacheGb: null, useMfgUnlocker: true, mfgUnlocker: '',
};
const pickLaunch = obj => Object.fromEntries(Object.keys(LAUNCH_DEFAULTS).map(k => [k, obj && Object.hasOwn(obj, k) ? obj[k] : LAUNCH_DEFAULTS[k]]));

function readVodkaLauncher() {
  const j = readJson(VODKA_LAUNCHER_CFG);
  if (!j) return null;
  const p = j.paths || {};
  return {
    gameDir: p.gameDir || '', vodkaExe: p.larpExe || '', dataDir: p.dataDir || '', cacheDir: p.cacheDir || '',
    bindings: p.bindings || '', shaderReplace: p.shaderReplace || '',
    launch: pickLaunch(j.launch || {}),
    profiles: j.profiles || {}, activeProfile: j.activeProfile || 'Default',
  };
}

function defaults() {
  const v = readVodkaLauncher() || {};
  return {
    gameDir: v.gameDir || '',
    vodkaExe: BUILTIN_EXE,
    useBuiltinCore: true,
    dataDir: v.dataDir || path.join(APPDATA, 'app.skuza.vodka', 'data'),
    cacheDir: v.cacheDir || path.join(APPDATA, 'app.skuza.vodka', 'cache'),
    bindings: v.bindings || '', shaderReplace: v.shaderReplace || '',
    eightyDir: exists('D:\\FurrVI\\80HD') ? 'D:\\FurrVI\\80HD' : '',
    launch: v.launch || pickLaunch({}),
    profiles: v.profiles || {}, activeProfile: v.activeProfile || 'Default',
    theme: '80hd',
    bg: { interval: 20, zoom: true },
    useEightyCore: true,
    selectedProfile: 'vodka-80hd',
    customProfiles: [],
    archived: [],
    skipUpdates: {},
  };
}

function loadConfig() {
  cfgPath = path.join(app.getPath('userData'), 'config.json');
  const d = defaults();
  const saved = readJson(cfgPath);
  if (saved) {
    // 1.0 / 1.1 kept a smaller "graphics" block; move what maps onto VODKA's launch options.
    if (saved.graphics && !saved.launch) {
      const g = saved.graphics;
      saved.launch = Object.assign({}, d.launch, {
        console: g.console || d.launch.console, resolution: g.resolution || d.launch.resolution,
        ultrawide: !!g.ultrawide, vsync: !!g.vsync, allowTearing: g.allowTearing !== false,
        hidePipelineBanner: !!g.hidePipelineBanner, asyncCompute: g.asyncCompute !== false,
        useMfgUnlocker: g.useMfgUnlocker !== false, weatherFix: !!g.weatherFix, rainFix: !!g.rainFix,
        lazyPipelines: !!g.lazyPipelines, prepareMode: g.prepareMode || 'full',
        autoMinimize: saved.minimizeOnLaunch !== false,
      });
      delete saved.graphics; delete saved.minimizeOnLaunch;
    }
    cfg = Object.assign(d, saved);
    cfg.bg = Object.assign({ interval: 20, zoom: true }, saved.bg || {});
    cfg.launch = pickLaunch(Object.assign({}, d.launch, saved.launch || {}));
  } else cfg = d;
  if (cfg.useBuiltinCore !== false) cfg.vodkaExe = BUILTIN_EXE;
  if (cfg.selectedProfile === 'vodka-carhud' && !exists(path.join(vodkaDir(), 'furrvi-car-hud'))) cfg.selectedProfile = 'vodka-80hd';
  // VODKA can name an active profile it keeps no copy of; adopt it from the current settings.
  cfg.profiles = cfg.profiles || {};
  if (cfg.activeProfile && cfg.activeProfile !== 'Default' && !cfg.profiles[cfg.activeProfile]) {
    cfg.profiles[cfg.activeProfile] = { launch: Object.assign({}, cfg.launch), settings: (() => { try { return ini.load(cfg.dataDir); } catch { return {}; } })() };
  }
  saveConfig();
}
// Install or update the bundled game files; the first time, bring over an existing VODKA setup.
function setupGame() {
  const log = l => { runLog.push(l); console.log(l); };
  try {
    gameSetup = bundle.sync(bundleSrc(), GAME_ROOT, log);
    if (!cfg.importedVodka && exists(path.join(OLD_VODKA, 'vodka.exe'))) {
      const files = (readJson(path.join(bundleSrc(), '80hd-bundle.json')) || {}).files || {};
      const r = bundle.importVodka(OLD_VODKA, GAME_ROOT, files, log);
      cfg.importedVodka = { from: OLD_VODKA, at: new Date().toISOString(), files: r.imported };
      saveConfig();
    }
  } catch (e) {
    gameSetup = { ok: false, error: e.message };
    log('[80HD] Game files: ' + e.message);
  }
}
function saveConfig() {
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
}
const vodkaDir = () => path.dirname(cfg.vodkaExe);
// The 80HD core: VODKA built from source with the 80HD F9 panel (core\Build-80HD-Core.ps1).
function coreInfo() {
  const exe = path.join(vodkaDir(), 'vodka-80hd.exe');
  const info = readJson(path.join(vodkaDir(), 'vodka-80hd.json')) || {};
  const vodka = (() => { const ch = readText(path.join(vodkaDir(), 'CHANGELOG.md'), 0) || ''; const m = ch.match(/^## ([0-9][^\s]*) - /m); return m ? m[1] : null; })();
  const built = exists(exe);
  const matches = built && !!info.vodka && info.vodka === vodka;
  return { exe, built, version: info.vodka || null, builtAt: info.built || null, vodka, matches, use: cfg.useEightyCore !== false, active: built && matches && cfg.useEightyCore !== false };
}
const coreScript = () => { const a = path.join(process.resourcesPath || '', 'core', 'Build-80HD-Core.ps1'); return exists(a) ? a : path.join(__dirname, 'core', 'Build-80HD-Core.ps1'); };
const settingsValues = () => { try { return ini.load(cfg.dataDir); } catch { return {}; } };
const bindingsFile = () => bindings.resolve(cfg.gameDir, cfg.bindings);

// ---------------------------------------------------------------- profiles ("Play as")
function builtinProfiles() {
  const vd = vodkaDir();
  return [
    { id: 'vodka-80hd', name: 'VODKA', tag: '80HD · VISE', builtin: true,
      blurb: 'With VISE, the 80HD Mod Menu (F5), the Car HUD and every plugin and script you add.',
      modsDir: '', noMods: false, env: '' },
    ...(exists(path.join(vd, 'furrvi-car-hud')) ? [{ id: 'vodka-carhud', name: 'CAR HUD', tag: 'VODKA · VICEHOOK', builtin: true,
      blurb: 'Adds the furrvi-car-hud folder as an extra mods folder (older ViceHook setup).',
      modsDir: path.join(vd, 'furrvi-car-hud'), noMods: false, env: '' }] : []),
    { id: 'vodka-clean', name: 'CLEAN', tag: 'NO NATIVE MODS', builtin: true,
      blurb: 'VODKA with native mods off (LARP_NO_MODS). VISE still loads its own plugins.',
      modsDir: '', noMods: true, env: '' },
  ];
}
const allProfiles = () => builtinProfiles().concat(cfg.customProfiles || []).map(p => Object.assign({}, p, { archived: (cfg.archived || []).includes(p.id) }));

// ---------------------------------------------------------------- versions / status
function readText(p, max) {
  try { const s = fs.readFileSync(p, 'utf8'); return max ? s.slice(-max) : s; } catch { return null; }
}
function versions() {
  const vd = vodkaDir();
  const out = { vodka: null, vise: null, viceHook: null, eightyHd: null, changes: [] };
  const ch = readText(path.join(vd, 'CHANGELOG.md'));
  if (ch) {
    const heads = [...ch.matchAll(/^## ([0-9][^\s]*) - (.+)$/gm)].slice(0, 3);
    if (heads.length) out.vodka = heads[0][1];
    out.changes = heads.map(h => ({ tag: 'VODKA', version: h[1], title: h[2] }));
  }
  const vb = readJson(path.join(vd, 'vise-bundle.json'));
  if (vb) out.vise = vb.version;
  for (const f of [path.join(vd, 'mods', 'ViceHook.log'), path.join(vd, 'furrvi-car-hud', 'ViceHook.log'), path.join(vd, 'vise.log')]) {
    const t = readText(f, 200000);
    if (!t) continue;
    const m = [...t.matchAll(/80HD (\d+\.\d+[^\s]*) running/g)].pop();
    if (m && !out.eightyHd) out.eightyHd = m[1];
    const h = t.match(/ViceHook (\d+\.\d+\.\d+)/);
    if (h && !out.viceHook) out.viceHook = h[1];
  }
  return out;
}

function checks() {
  const list = [];
  const gameExe = path.join(cfg.gameDir || '', 'game_scarlett_master.exe');
  if (cfg.useBuiltinCore !== false) list.push({ ok: gameSetup.ok, label: 'Game files (VODKA, VISE, 80HD, Car HUD)', detail: gameSetup.ok ? GAME_ROOT : gameSetup.error });
  list.push({ ok: exists(cfg.vodkaExe), label: 'vodka.exe', detail: cfg.vodkaExe });
  list.push({ ok: exists(gameExe), label: 'Game folder', detail: cfg.gameDir || 'not set' });
  list.push({ ok: exists(cfg.dataDir), label: 'VODKA data (saves, settings.ini)', detail: cfg.dataDir });
  list.push({ ok: exists(cfg.cacheDir), label: 'Shader cache', detail: cfg.cacheDir });
  return list;
}

// ---------------------------------------------------------------- mods
const MOD_EXT = /\.(asi|dll)$/i;
function modSections() {
  const vd = vodkaDir();
  return [
    { id: 'vise', title: 'VISE plugins', folder: path.join(vd, 'plugins'), style: 'dir', ext: /\.asi$/i,
      note: 'Loaded by VISE on every profile. Turned-off plugins go to plugins\\.disabled, like VISE\'s own manager does.',
      core: ['vise-luau.asi', 'vise-menu.asi', 'vise-mnk.asi', 'vise-textures.asi', 'vise-vfs.asi'] },
    { id: 'scripts', title: 'Luau scripts', folder: path.join(vd, 'scripts'), style: 'dir', ext: /\.luau$/i,
      note: 'Run by vise-luau.asi. Turned-off scripts go to scripts\\.disabled.', core: [] },
    { id: 'native', title: 'Native mods (mods folder)', folder: path.join(vd, 'mods'), style: 'suffix', ext: MOD_EXT,
      note: 'VODKA\'s own mods folder. Turned-off files get a .disabled ending.', core: [] },
    ...(exists(path.join(vd, 'furrvi-car-hud')) ? [{ id: 'carhud', title: 'Car HUD folder (old)', folder: path.join(vd, 'furrvi-car-hud'), style: 'suffix', ext: MOD_EXT,
      note: 'The older ViceHook setup. The Car HUD now ships as a VISE plugin (plugins\\CarHUD.asi).', core: ['ViceHook.dll'] }] : []),
  ];
}
function listDir(d) { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } }

function listMods() {
  const sections = modSections().map(s => {
    const items = [];
    for (const e of listDir(s.folder)) {
      if (!e.isFile()) continue;
      if (s.style === 'suffix') {
        const base = e.name.replace(/\.disabled$/i, '');
        if (!s.ext.test(base)) continue;
        items.push({ name: base, enabled: !/\.disabled$/i.test(e.name), file: path.join(s.folder, e.name) });
      } else if (s.ext.test(e.name)) {
        items.push({ name: e.name, enabled: true, file: path.join(s.folder, e.name) });
      }
    }
    if (s.style === 'dir') {
      const dd = path.join(s.folder, '.disabled');
      for (const e of listDir(dd)) if (e.isFile() && s.ext.test(e.name))
        items.push({ name: e.name, enabled: false, file: path.join(dd, e.name) });
    }
    for (const it of items) {
      it.core = s.core.some(c => c.toLowerCase() === it.name.toLowerCase());
      try { const st = fs.statSync(it.file); it.size = st.size; it.mtime = st.mtimeMs; } catch {}
    }
    items.sort((a, b) => (a.core - b.core) || a.name.localeCompare(b.name));
    return { id: s.id, title: s.title, folder: s.folder, note: s.note, exists: exists(s.folder), items };
  });
  // same plugin enabled in two places would load twice
  const seen = {};
  for (const s of sections) for (const it of s.items) if (it.enabled && /\.asi$/i.test(it.name)) {
    (seen[it.name.toLowerCase()] = seen[it.name.toLowerCase()] || []).push(s.title);
  }
  const duplicates = Object.entries(seen).filter(([, v]) => v.length > 1).map(([k, v]) => ({ name: k, places: v }));
  return { sections, duplicates };
}

function toggleMod(sectionId, file, enable) {
  if (game) throw new Error('Close the game before turning mods on or off.');
  const s = modSections().find(x => x.id === sectionId);
  if (!s) throw new Error('Unknown section');
  const name = path.basename(file);
  let target;
  if (s.style === 'suffix') {
    target = enable ? file.replace(/\.disabled$/i, '') : (/\.disabled$/i.test(file) ? file : file + '.disabled');
  } else {
    const base = name;
    target = enable ? path.join(s.folder, base) : path.join(s.folder, '.disabled', base);
    fs.mkdirSync(path.dirname(target), { recursive: true });
  }
  if (target === file) return;
  if (exists(target)) throw new Error(`${path.basename(target)} is already there. Remove one copy first.`);
  fs.renameSync(file, target);
}

function addMod(sectionId, src) {
  const s = modSections().find(x => x.id === sectionId);
  if (!s) throw new Error('Unknown section');
  const target = path.join(s.folder, path.basename(src));
  if (exists(target)) throw new Error(`${path.basename(src)} is already in ${s.title}.`);
  fs.mkdirSync(s.folder, { recursive: true });
  fs.copyFileSync(src, target);
}

// ---------------------------------------------------------------- 80HD menu files
function eightyFile(name) { return path.join(vodkaDir(), 'plugins', name); }
function parseIni(text) {
  const vals = {};
  for (const line of (text || '').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) vals[m[1]] = m[2];
  }
  return vals;
}
function writeIni(file, changes) {
  let text = readText(file) || '# 80HD settings. 80HD rewrites this file when you change something in its Settings page.\n[80HD]\n';
  for (const [k, v] of Object.entries(changes)) {
    const re = new RegExp(`^\\s*${k}\\s*=.*$`, 'm');
    if (re.test(text)) text = text.replace(re, () => `${k} = ${v}`);
    else text = text.replace(/\s*$/, `\n${k} = ${v}\n`);
  }
  fs.writeFileSync(file, text);
}
function parseCustom(text) {
  const rows = [];
  for (const line of (text || '').split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const p = line.split('|').map(s => s.trim());
    rows.push({ category: p[0] || '', name: p[1] || '', type: p[2] || 'wear', model: p[3] || '', notes: p.slice(4).join(' | ') });
  }
  return rows;
}
function customHeader(text) {
  const lines = (text || '').split(/\r?\n/);
  const head = [];
  for (const l of lines) { if (l.trim().startsWith('#')) head.push(l); else break; }
  return head.length ? head.join('\n') : '# 80HD custom content. One item per line:\n#   Category | Name | type | model | notes';
}
function addonModels() {
  const d = path.join(vodkaDir(), 'mods', 'stream', 'addon');
  const names = new Set();
  const walk = (dir, depth) => {
    for (const e of listDir(dir)) {
      if (e.isDirectory() && depth < 3) walk(path.join(dir, e.name), depth + 1);
      else if (e.isFile()) names.add(e.name.toLowerCase().replace(/\.[^.]+$/, ''));
    }
  };
  walk(d, 0);
  return [...names];
}

// ---------------------------------------------------------------- tools
function findStudio() {
  if (!cfg.eightyDir) return null;
  const d = path.join(cfg.eightyDir, 'tool');
  const exes = listDir(d).filter(e => e.isFile() && /^80HD-Studio.*\.exe$/i.test(e.name)).map(e => e.name);
  const ver = n => (n.match(/(\d+)\.(\d+)/) || [0, 0, 0]).slice(1).map(Number);
  exes.sort((a, b) => { const x = ver(a), y = ver(b); return (y[0] - x[0]) || (y[1] - x[1]); });
  return exes.length ? path.join(d, exes[0]) : null;
}
function tools() {
  const vd = vodkaDir();
  const studio = findStudio();
  return [
    { id: 'studio', name: '80HD Studio', desc: 'Convert FiveM items and fit them on Jason or Lucia before importing.', path: studio, kind: 'exe' },
    { id: 'chain', name: 'Convert Chain', desc: 'Run your chain converter (chain\\Convert-Chain.cmd).', path: cfg.eightyDir ? path.join(cfg.eightyDir, 'chain', 'Convert-Chain.cmd') : '', kind: 'cmd' },
    { id: 'vodka-launcher', name: 'VODKA launcher', desc: 'Open the original VODKA launcher (Runtimes, Repair, PC Setup).', path: path.join(vd, 'vodka-launcher.exe'), kind: 'exe' },
    { id: 'game-folder', name: 'Game folder', desc: cfg.gameDir, path: cfg.gameDir, kind: 'folder' },
    { id: 'vodka-folder', name: 'VODKA folder', desc: vd, path: vd, kind: 'folder' },
    { id: '80hd-folder', name: '80HD project', desc: cfg.eightyDir, path: cfg.eightyDir, kind: 'folder' },
    { id: 'screenshots', name: 'Photo mode screenshots', desc: path.join(cfg.dataDir, 'screenshots'), path: path.join(cfg.dataDir, 'screenshots'), kind: 'folder' },
  ].filter(t => t.id !== 'vodka-launcher' || exists(t.path)).map(t => Object.assign(t, { available: !!t.path && exists(t.path) }));
}
function runTool(id) {
  const t = tools().find(x => x.id === id);
  if (!t || !t.available) throw new Error('Not found: ' + (t ? t.path : id));
  if (t.kind === 'folder') return shell.openPath(t.path);
  if (t.kind === 'cmd') {
    spawn('cmd.exe', ['/c', 'start', '""', t.path], { cwd: path.dirname(t.path), detached: true, stdio: 'ignore', windowsHide: true }).unref();
    return;
  }
  spawn(t.path, [], { cwd: path.dirname(t.path), detached: true, stdio: 'ignore' }).unref();
}

// ---------------------------------------------------------------- hardware
let hwCache = null;
function archFromName(n) {
  if (/RTX\s*50\d{2}/i.test(n) || /RTX PRO \d{4} Blackwell/i.test(n)) return 'blackwell';
  if (/RTX\s*40\d{2}/i.test(n) || /RTX\s*\d{4}\s*Ada/i.test(n)) return 'ada';
  if (/RTX\s*30\d{2}/i.test(n) || /RTX A\d{4}/i.test(n)) return 'ampere';
  if (/RTX\s*20\d{2}|GTX\s*16\d{2}|TITAN RTX/i.test(n)) return 'turing';
  if (/RX\s*9\d{3}/i.test(n)) return 'rdna4';
  if (/RX\s*7\d{3}/i.test(n)) return 'rdna3';
  if (/RX\s*6\d{3}/i.test(n)) return 'rdna2';
  return 'unknown';
}
function vendorFromName(n) {
  if (/nvidia|geforce|rtx|gtx|quadro/i.test(n)) return 0x10de;
  if (/amd|radeon/i.test(n)) return 0x1002;
  if (/intel|\barc\b/i.test(n)) return 0x8086;
  return undefined;
}
function display() {
  try { const d = screen.getPrimaryDisplay(); return { displayWidth: Math.round(d.size.width * d.scaleFactor), displayHeight: Math.round(d.size.height * d.scaleFactor) }; }
  catch { return {}; }
}
function detectHardware() {
  if (hwCache) return Promise.resolve(Object.assign({}, hwCache, display()));
  return new Promise(resolve => {
    const done = h => { hwCache = h; resolve(Object.assign({}, h, display())); };
    // The VODKA launcher logs the adapter it measured (same numbers its VRAM card uses).
    const log = readText(path.join(APPDATA, 'app.skuza.vodka', 'logs', 'launcher.log'), 600000) || '';
    const m = [...log.matchAll(/GPU: ([^|\r\n]+?) \| Arch: (\w+) \| VRAM \(MiB\): (\d+) \| Driver: ([^\r\n]+)/g)].pop();
    if (m) {
      const name = m[1].trim();
      return done({ gpu: name, arch: m[2], vramBytes: Number(m[3]) * 2 ** 20, driverVersion: m[4].trim(), vendorId: vendorFromName(name), from: 'VODKA launcher log' });
    }
    if (process.platform !== 'win32') return done({ gpu: 'Unknown GPU', arch: 'unknown', from: 'none' });
    const ps = "Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue | ForEach-Object { $_.DriverDesc + '|' + $_.'HardwareInformation.qwMemorySize' + '|' + $_.DriverVersion + '|' + $_.MatchingDeviceId }";
    let out = '';
    const p = spawn('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true });
    p.stdout.on('data', d => (out += d));
    p.on('error', () => done({ gpu: 'Unknown GPU', arch: 'unknown', from: 'none' }));
    p.on('exit', () => {
      const rows = out.split(/\r?\n/).filter(Boolean).map(r => r.split('|'));
      const pick = rows.sort((a, b) => (Number(b[1]) || 0) - (Number(a[1]) || 0))[0] || ['Unknown GPU'];
      const name = (pick[0] || 'Unknown GPU').trim();
      const ven = /VEN_10DE/i.test(pick[3]) ? 0x10de : /VEN_1002/i.test(pick[3]) ? 0x1002 : /VEN_8086/i.test(pick[3]) ? 0x8086 : vendorFromName(name);
      done({ gpu: name, arch: archFromName(name), vramBytes: Number(pick[1]) || 0, driverVersion: (pick[2] || '').trim(), vendorId: ven, from: 'Windows' });
    });
  });
}
function vramObserved() {
  const o = readJson(path.join(cfg.dataDir, '7952987A', 'vram-observed.json'));
  if (!o || o.schema !== 1 || !(o.windows >= 3) || !(o.medianBudgetMb > 0)) return null;
  return o;
}

// ---------------------------------------------------------------- what this launch needs (VODKA launcher/src/runtimePlan.ts)
const PKG = { agility: 'D3D12', sdl: 'SDL3', dlss: 'DLSS', fsr: 'FSR', xess: 'XeSS', 'dlss-rr': 'DLSSRR', 'dlss-int8': 'DLSSINT8', 'dlss-latewarp': 'DLSSLATEWARP', streamline: 'Streamline', mfg: 'MFG' };
function frameGenProvider(arch, int8, multiplier, generator = 'dlss') {
  if (!['default', 'dlss'].includes(generator) || !['2x', '3x', '4x'].includes(multiplier)) return 'none';
  switch (arch) {
    case 'blackwell': return 'native';
    case 'ada': return multiplier === '2x' ? 'native' : 'unlocker';
    case 'ampere': case 'turing': return int8 ? 'int8' : 'unlocker';
    default: return 'none';
  }
}
function launchHook(arch, int8, multiplier, generator = 'dlss', neuralRendering = false) {
  const provider = frameGenProvider(arch, int8, multiplier, generator);
  if (provider === 'unlocker' || provider === 'int8') return provider;
  const xess = generator === 'xess' && ['2x', '3x', '4x'].includes(multiplier);
  if (xess || !['ampere', 'turing'].includes(arch || '')) return 'none';
  if (int8) return 'int8';
  return neuralRendering ? 'none' : 'unlocker';
}
function wantedRuntimes(hw, values, launch) {
  const rtx = (hw && hw.vendorId === 0x10de);
  const automatic = rtx ? 'dlss' : 'fsr';
  const provider = v => (v === 'default' || (!rtx && v === 'dlss') ? automatic : v);
  const up = provider(values.upscaler || 'default');
  const fg = provider(values.frame_generator || 'default');
  const generation = values.frame_generation || 'default';
  const int8 = launch.dlssInt8 !== 'off';
  const wanted = new Set(['agility', 'sdl']);
  if (up !== 'off') wanted.add(up);
  if (up === 'dlss') { if (values.ray_reconstruction === 'on') wanted.add('dlss-rr'); if (int8) wanted.add('dlss-int8'); }
  if (rtx && values.frame_warp === 'on') wanted.add('dlss-latewarp');
  if (!['default', 'off'].includes(generation)) wanted.add(fg === 'dlss' ? 'streamline' : fg);
  const hook = rtx ? launchHook(hw.arch, int8, generation, fg, values.neural_rendering === 'on') : 'none';
  if (hook === 'int8') { wanted.add('streamline'); wanted.add('dlss-int8'); }
  if (hook === 'unlocker' && launch.useMfgUnlocker) { wanted.add('streamline'); if (!launch.mfgUnlocker) wanted.add('mfg'); }
  return [...wanted].map(id => PKG[id]);
}

// ---------------------------------------------------------------- launching (VODKA process/environment.rs)
const MANAGED = ['LARP_LOG', 'LARP_GAME_DIR', 'LARP_CACHE_DIR', 'LARP_SHADER_REPLACE', 'LARP_DATA_DIR', 'LARP_DLSS_PATH', 'LARP_FSR_PATH',
  'LARP_XESS_PATH', 'LARP_STREAMLINE_DIR', 'LARP_MNK_BINDINGS', 'LARP_OVERLAY_THEME', 'LARP_XESS_FG', 'LARP_MFG_UNLOCKER', 'LARP_DLSS_PRESET',
  'LARP_DLSS_INT8', 'LARP_DLSS_INT8_DIR', 'LARP_DLSS_INT8_FG', 'LARP_OWNED', 'LARP_RT', 'LARP_SUBRENDER_WORKERS', 'LARP_LAZY_PIPELINES',
  'LARP_PERF_OVERLAY', 'LARP_HIDE_PIPELINE_BANNER', 'LARP_GAME_LANGUAGE', 'LARP_ULTRAWIDE', 'LARP_MODS_DIR', 'LARP_NO_TEARING', 'LARP_VSYNC',
  'LARP_ASYNC_COMPUTE', 'LARP_WEATHER_FIX', 'LARP_RAIN_FIX', 'LARP_DS_TRIGGERS', 'LARP_DS_HAPTICS', 'LARP_DS_TRIGGER_STRENGTH', 'LARP_DS_LIGHTBAR',
  'LARP_MIP_BIAS', 'LARP_KEPT_MIPS_MB', 'LARP_DSTORAGE_CACHE_GB', 'LARP_NO_MODS', 'LARP_OVERLAY_BRAND'];
const SETTING_ENVS = ini.DEFS.filter(d => d.env).map(d => d.env);

const THEMES = {
  '80hd': { overlay: 'obsidian', accent: '#fb3f5c', name: '80HD' },
  vice: { overlay: 'vice', accent: '#ff4d8d', name: 'Vice' },
  ocean: { overlay: 'ocean', accent: '#18e0d0', name: 'Ocean' },
  leonida: { overlay: 'leonida', accent: '#ff9442', name: 'Leonida' },
  obsidian: { overlay: 'obsidian', accent: '#e8e8e8', name: 'Obsidian' },
  vodka: { overlay: 'ember', accent: '#f97316', name: 'VODKA' },
};
function runtimeDir(name, file) {
  const a = path.join(vodkaDir(), name);
  if (exists(path.join(a, file))) return a;
  const b = path.join(cfg.gameDir || '', 'bin', name);
  if (exists(path.join(b, file))) return b;
  return null;
}
function defaultResolution(consoleId, disp) {
  // controls.ts outputSize / hardware::default_resolution
  const x = consoleId === 'series-x';
  const { displayWidth: width, displayHeight: height } = disp || {};
  if (width == null || height == null) return x ? '3840x2160' : '1920x1080';
  const sizes = ['3840x2400', '3840x2160', '3440x1440', '2560x1600', '2560x1440', '1920x1200', '1920x1080', '1680x1050', '1664x936', '1280x800', '1280x720'];
  const cap = x ? 3840 * 2400 : 2560 * 1440;
  let largest;
  for (const size of sizes) {
    const [w, h] = size.split('x').map(Number);
    if (w > width || h > height || w * h > cap) continue;
    if (w * height === h * width) return size;
    largest = largest || size;
  }
  return largest || '1280x720';
}

// kind: 'play' | 'shaders'. playAs: 80HD's "Play as" card (mods folder / native mods off).
function buildLaunch(kind, playAs, hw) {
  const L = cfg.launch, vd = vodkaDir();
  const env = Object.assign({}, process.env);
  for (const k of Object.keys(env)) {
    const u = k.toUpperCase();
    if (MANAGED.includes(u) || SETTING_ENVS.includes(u)) delete env[k];
  }
  env.LARP_LOG = 'info'; env.NO_COLOR = '1';
  env.LARP_GAME_DIR = cfg.gameDir;
  env.LARP_CACHE_DIR = cfg.cacheDir;
  const shaderReplace = cfg.shaderReplace || path.join(vd, 'shader-replace');
  if (!exists(shaderReplace)) throw new Error(`Missing 'shader-replace' folder next to vodka.exe (${shaderReplace}). Extract the full vodka-win64.zip archive into one folder.`);
  env.LARP_SHADER_REPLACE = shaderReplace;
  const notes = [];
  if (kind === 'shaders') {
    env.LARP_DATA_DIR = cfg.dataDir;
    if (L.prepareMode !== 'balanced') return finish();
  } else {
    env.LARP_DATA_DIR = cfg.dataDir;
    const bf = bindingsFile();
    if (bf && exists(bf)) env.LARP_MNK_BINDINGS = bf;
    const t = THEMES[cfg.theme] || THEMES['80hd'];
    env.LARP_OVERLAY_THEME = `${t.overlay};accent=${t.accent}`;
  }
  env.LARP_DLSS_PATH = runtimeDir('dlss', 'nvngx_dlss.dll') || path.join(vd, 'dlss');
  env.LARP_FSR_PATH = runtimeDir('fsr', 'amd_fidelityfx_loader_dx12.dll') || path.join(vd, 'fsr');
  env.LARP_XESS_PATH = runtimeDir('xess', 'libxess.dll') || runtimeDir('xess', 'libxess_fg.dll') || path.join(vd, 'xess');
  const streamline = runtimeDir('streamline', 'sl.interposer.dll');
  if (streamline) env.LARP_STREAMLINE_DIR = streamline;
  // FrameGenChoice::resolve from the saved settings
  const saved = settingsValues();
  const generator = saved.frame_generator || 'default';
  const multiplier = saved.frame_generation || 'off';
  const xessRate = generator === 'xess' && ['2x', '3x', '4x'].includes(multiplier) ? Number(multiplier[0]) : null;
  const startsDlss = xessRate == null && ['2x', '3x', '4x'].includes(multiplier) && ['default', 'dlss'].includes(generator);
  if (kind === 'play' && xessRate) env.LARP_XESS_FG = String(xessRate);
  // dlss_fg_runtime
  const int8 = L.dlssInt8 !== 'off';
  let runtime = 'none';
  if (streamline && xessRate == null && (int8 || L.useMfgUnlocker)) {
    const arch = hw && hw.vendorId === 0x10de ? hw.arch : null;
    if ((arch === 'turing' || arch === 'ampere') && int8) runtime = 'int8';
    else if ((arch === 'turing' || arch === 'ampere') && L.useMfgUnlocker && (startsDlss || saved.neural_rendering !== 'on')) runtime = 'unlocker';
    else if (arch === 'ada' && L.useMfgUnlocker && startsDlss && multiplier !== '2x') runtime = 'unlocker';
  }
  let mfg = null;
  if (runtime === 'unlocker') {
    mfg = L.mfgUnlocker || [path.join(vd, 'mfg', 'MFGUnlocker.dll'), path.join(cfg.gameDir || '', 'bin', 'mfg', 'MFGUnlocker.dll')].find(exists) || null;
    if (L.mfgUnlocker && !exists(L.mfgUnlocker)) { if (kind === 'play' && startsDlss) throw new Error('Custom MFG-Unlocker DLL not found: ' + L.mfgUnlocker); mfg = null; }
    if (!mfg) notes.push('DLSS Frame Generation needs MFG-Unlocker on this GPU. Install it on the Runtimes page.');
  }
  if (mfg) env.LARP_MFG_UNLOCKER = mfg;
  else if (runtime === 'int8') env.LARP_DLSS_INT8_FG = '1';
  // resolution
  let output = null;
  if (L.resolution !== 'default') output = L.resolution;
  else {
    const d = hw || {};
    const wide = L.ultrawide && d.displayWidth && d.displayHeight && d.displayWidth * 9 > d.displayHeight * 16 + 1;
    if (!wide) {
      const size = defaultResolution(L.console, d);
      if (size !== defaultResolution(L.console, null)) output = size;
    }
  }
  if (output) env.LARP_RESOLUTION = output;
  if (int8 && !mfg) {
    env.LARP_DLSS_INT8 = L.dlssInt8;
    env.LARP_DLSS_INT8_DIR = runtimeDir('dlss-int8', 'dlssg_sm86.dll') || path.join(vd, 'dlss-int8');
  }
  env.LARP_RT = 'hardware';
  env.LARP_ULTRAWIDE = L.ultrawide ? '1' : '0';
  // mods: VODKA's "native mods off" or one extra folder; 80HD's Play-as cards choose these
  const noMods = L.disableNativeMods || (playAs && playAs.noMods);
  if (noMods) env.LARP_NO_MODS = '1';
  else if (playAs && playAs.modsDir) env.LARP_MODS_DIR = playAs.modsDir;
  if (L.mipBias != null && L.mipBias !== '') env.LARP_MIP_BIAS = String(L.mipBias);
  if (L.gpuCrashDiagnostics) env.LARP_D3D12_DRED = '1';
  if (L.dsInput === 'native') { env.LARP_DUALSENSE = 'native'; env.LARP_DS_SDL = '0'; }
  else if (L.dsInput === 'sdl') { env.LARP_DUALSENSE = 'auto'; env.LARP_DS_SDL = '1'; }
  if (kind === 'shaders') return finish();
  if (L.dlssPreset !== 'default') env.LARP_DLSS_PRESET = L.dlssPreset;
  const owned = [[L.ultimateEdition, '9PN4LLBR8RCH'], [L.viceCityPack, '9PLVSSH8849X']].filter(x => x[0]).map(x => x[1]);
  if (owned.length) env.LARP_OWNED = owned.join(',');
  if (Number(L.subrenderWorkers) > 0) env.LARP_SUBRENDER_WORKERS = String(L.subrenderWorkers);
  env.LARP_LAZY_PIPELINES = L.lazyPipelines ? '1' : '0';
  env.LARP_PERF_OVERLAY = L.perfOverlay ? '1' : '0';
  if (L.hidePipelineBanner) env.LARP_HIDE_PIPELINE_BANNER = '1';
  if (L.gameLanguage && L.gameLanguage !== 'auto') env.LARP_GAME_LANGUAGE = L.gameLanguage;
  if (!L.allowTearing) env.LARP_NO_TEARING = '1';
  if (L.vsync) env.LARP_VSYNC = '1';
  if (!L.asyncCompute) env.LARP_ASYNC_COMPUTE = '0';
  if (L.weatherFix) env.LARP_WEATHER_FIX = '1';
  if (L.rainFix) env.LARP_RAIN_FIX = '1';
  if (!L.dsTriggers) env.LARP_DS_TRIGGERS = '0';
  if (!L.dsHaptics) env.LARP_DS_HAPTICS = '0';
  if (['strong', 'medium', 'weak', 'off'].includes(L.dsTriggerStrength)) env.LARP_DS_TRIGGER_STRENGTH = L.dsTriggerStrength;
  if (L.dsLightbar && L.dsLightbar !== 'dynamic') env.LARP_DS_LIGHTBAR = L.dsLightbar;
  if (L.keptMipsMb) env.LARP_KEPT_MIPS_MB = String(L.keptMipsMb);
  if (L.dstorageCacheGb != null && L.dstorageCacheGb !== '') env.LARP_DSTORAGE_CACHE_GB = String(L.dstorageCacheGb);
  for (const line of ((playAs && playAs.env) || '').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (m) env[m[1]] = m[2];
  }
  return finish();

  function finish() {
    let args;
    if (kind === 'shaders') {
      args = ['prepare-shaders', cfg.gameDir, '--console', L.console];
      if (L.prepareMode === 'balanced') args.push('--prepare-mode', 'balanced');
      else if (L.prepareMode !== 'fast') args.push('--pipelines');
    } else {
      args = ['run', path.join(cfg.gameDir, GAME_EXE), '--execute', '--console', L.console];
      if (L.streamBudget) args.push('--stream-budget', String(L.streamBudget));
      if (L.cardBudget) args.push('--card-budget', String(L.cardBudget));
      args.push('--');
      if (L.skipIntro) args.push('-skipToIIS');
    }
    return { env, args, notes };
  }
}

function logLine(line) {
  runLog.push(line);
  if (runLog.length > 3000) runLog.splice(0, runLog.length - 3000);
  if (win && !win.isDestroyed()) win.webContents.send('game:log', line);
}
function setPhase(phase, extra) {
  if (win && !win.isDestroyed()) win.webContents.send('game:state', Object.assign({ phase, profileId: game && game.profileId }, extra || {}));
}
function helperPath() {
  const packed = path.join(process.resourcesPath || '', 'native', '80hd-run.exe');
  return exists(packed) ? packed : path.join(__dirname, 'native', '80hd-run.exe');
}
function logsDir() { const d = path.join(app.getPath('userData'), 'logs'); fs.mkdirSync(d, { recursive: true }); return d; }
function runStep(args, env, label, logFile, exe = cfg.vodkaExe) {
  return new Promise(resolve => {
    logLine(`[80HD] ${label}: ${path.basename(exe)} ${args.map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}`);
    const proc = spawn(helperPath(), [logFile, vodkaDir(), exe, ...args], { env, windowsHide: true });
    game.proc = proc;
    let buf = '';
    // Shader preparation progress, the lines VODKA's own launcher reads (launcher/src/shaderStats.ts).
    const prep = label === 'Prepare shaders';
    const send = p => { if (win && !win.isDestroyed()) win.webContents.send('game:progress', p); };
    if (prep) send({ done: null, total: null });
    const line = t => {
      if (prep) {
        const pg = t.match(/^\s*PROGRESS\s+(\d+)\/(\d+)/i);
        if (pg) { send({ done: +pg[1], total: +pg[2] }); return; }   // every 2 s: keep it out of the log view
        const lim = t.match(/^\s*COMPILE_LIMIT (commit|ram|none) (\d+)/);
        if (lim) { send({ limit: lim[1] === 'none' ? null : { reason: lim[1], workers: +lim[2] } }); return; }
        const fin = t.match(/^\s*prepared\s+(\d+)\/(\d+) shaders \((\d+) cached, (\d+) newly translated, (\d+) pipelines, (\d+) skipped\)/i);
        if (fin) send({ done: +fin[1] + +fin[6], total: +fin[2], cached: +fin[3], translated: +fin[4], pipelines: +fin[5], final: true });
        const old = t.match(/^\s*programs\s+(\d+)\s+translated\s+of\s+(\d+)/i);
        if (old) send({ done: +old[1], total: +old[2] });
      }
      logLine(t);
    };
    const onData = d => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i).replace(/\r$/, '')); buf = buf.slice(i + 1); }
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.on('error', e => { logLine(`[80HD] could not start: ${e.message}`); resolve(-1); });
    proc.on('exit', code => { if (buf) line(buf); resolve(code == null ? -1 : code); });
  });
}

async function launch(profileId, opts = {}) {
  if (game) throw new Error('The game is already running.');
  if (rtProc) throw new Error('Wait for the runtime install to finish.');
  const profile = allProfiles().find(p => p.id === profileId) || builtinProfiles()[0];
  const gameExe = path.join(cfg.gameDir || '', GAME_EXE);
  if (!exists(cfg.vodkaExe)) throw new Error(`vodka.exe not found: ${cfg.vodkaExe}`);
  if (!exists(gameExe)) throw new Error(`${GAME_EXE} not found in ${cfg.gameDir || '(no game folder set)'}`);
  if (busyWith) throw new Error(busyWith);
  if (profile.modsDir && !exists(profile.modsDir)) throw new Error(`Mods folder not found: ${profile.modsDir}`);
  if (!opts.prepareOnly) { cfg.selectedProfile = profile.id; saveConfig(); }
  const L = cfg.launch;
  const hw = await detectHardware();
  runLog = [];
  game = { proc: null, profileId: profile.id, startedAt: Date.now(), stopped: false };
  logLine(`[80HD] ${new Date().toLocaleString()} - ${profile.name} (${profile.tag || 'custom'}) · settings profile: ${cfg.activeProfile}`);

  // Install missing runtimes this launch needs (VODKA: "Install runtimes automatically")
  if (L.autoRuntimes) {
    try {
      const r = await listRuntimes();
      const missing = r.items.filter(i => i.recommended && i.status !== 'verified').map(i => i.id);
      if (missing.length) {
        setPhase('runtimes');
        logLine(`[80HD] Installing missing runtimes first: ${missing.join(', ')}`);
        const code = await installRuntimes(missing, logLine);
        if (code !== 0) logLine('[80HD] Runtime install did not finish; starting anyway.');
      }
    } catch (e) { logLine('[80HD] Runtime check skipped: ' + e.message); }
    if (game.stopped) { game = null; setPhase('idle', { message: 'Stopped.' }); return; }
  }

  const core = coreInfo();
  const exe = core.active ? core.exe : cfg.vodkaExe;
  if (core.active) logLine(`[80HD] Using the 80HD core (VODKA ${core.version} with the 80HD F9 panel).`);
  else if (core.built && core.use && !core.matches) logLine(`[80HD] vodka-80hd.exe was built for VODKA ${core.version || '?'}, you have ${core.vodka || '?'}: using vodka.exe. Rebuild it in Settings > Launcher.`);
  setPhase('preparing', { prepareOnly: !!opts.prepareOnly });
  const prep = buildLaunch('shaders', profile, hw);
  // "Pre-compile shaders + pipelines": the full prepare, whatever the Prepare setting says.
  if (opts.prepareOnly) prep.args = ['prepare-shaders', cfg.gameDir, '--console', L.console, '--pipelines'];
  const pcode = await runStep(prep.args, prep.env, 'Prepare shaders', path.join(logsDir(), 'prepare-shaders.log'), exe);
  if (game.stopped) { game = null; setPhase('idle', { message: 'Stopped.' }); return; }
  if (opts.prepareOnly) {
    const message = pcode === 0 ? 'Shaders and pipelines are ready.' : `Pre-compile ended with exit code ${pcode}. See Logs.`;
    logLine('[80HD] ' + message);
    game = null;
    setPhase('idle', { message, code: pcode });
    return;
  }
  if (pcode !== 0) logLine(`[80HD] Prepare shaders ended with exit code ${pcode}; starting the game anyway (it compiles what's missing as it goes).`);

  const play = buildLaunch('play', profile, hw);
  if (core.active) play.env.LARP_OVERLAY_BRAND = '80hd';
  play.notes.forEach(n => logLine('[80HD] ' + n));
  logLine(`[80HD] env: ${Object.keys(play.env).filter(k => /^LARP_/i.test(k)).sort().map(k => `${k}=${play.env[k]}`).join('  ')}`);
  setPhase('running');
  if (L.autoMinimize && win) win.minimize();
  const code = await runStep(play.args, play.env, 'Play', path.join(logsDir(), 'last-run.log'), exe);
  const hex = '0x' + ((code >>> 0).toString(16).toUpperCase().padStart(8, '0'));
  let message = code === 0 ? 'Game closed.' : `Game ended with code ${hex}.`;
  if ((code >>> 0) === 0xC0000005) message += ' Crash inside game code: check the pagefile (System Managed) and your game files, or try the CLEAN card to rule out a mod.';
  if (game && game.stopped) message = 'Stopped.';
  logLine(`[80HD] ${message}`);
  game = null;
  if (win && !win.isDestroyed() && win.isMinimized()) win.restore();
  setPhase('idle', { message, code });
}
// ---------------------------------------------------------------- card menu (VODKA's card "···" menu)
let busyWith = null;
const currentVodka = () => versions().vodka;
async function vodkaUpdateInfo(force) {
  try { return await vupd.check(net.fetch, currentVodka(), { force }); } catch (e) { return { error: e.message, current: currentVodka(), available: false }; }
}
async function updateVodka() {
  if (game || rtProc || busyWith) throw new Error('Wait until the game and other jobs have finished.');
  const info = await vodkaUpdateInfo(true);
  if (info.error) throw new Error('Could not check for updates: ' + info.error);
  if (!info.available) return { message: `VODKA ${info.current} is the newest release.` };
  busyWith = 'VODKA is updating.';
  setPhase('updating', { message: `Updating VODKA to ${info.latest}` });
  try {
    const r = await vupd.install(net.fetch, info, vodkaDir(), logLine);
    if (cfg.useBuiltinCore !== false) bundle.recordUpdate(vodkaDir(), r.files);
    const c = coreInfo();
    if (c.built && !c.matches) logLine('[80HD] The 80HD core was built for the old VODKA. 80HD uses vodka.exe until you rebuild it (Settings > Launcher).');
    return { message: `VODKA updated to ${r.version}.` };
  } finally {
    busyWith = null;
    setPhase('idle');
  }
}
async function cardAction(action, id) {
  const p = allProfiles().find(x => x.id === id);
  if (!p) throw new Error('Unknown card.');
  if (action === 'explorer') { const e = await shell.openPath(vodkaDir()); if (e) throw new Error(e); return {}; }
  if (action === 'locate') {
    if (game) throw new Error('Close the game first.');
    const r = await dialog.showOpenDialog(win, { title: 'Locate vodka.exe', defaultPath: vodkaDir(), properties: ['openFile'], filters: [{ name: 'VODKA core', extensions: ['exe'] }] });
    if (r.canceled) return {};
    const f = r.filePaths[0];
    if (!/vodka[^\\/]*\.exe$/i.test(path.basename(f)) && !exists(path.join(path.dirname(f), 'shader-replace'))) throw new Error('That does not look like a VODKA build (no shader-replace folder next to it).');
    cfg.vodkaExe = f;
    cfg.useBuiltinCore = path.resolve(f) === path.resolve(BUILTIN_EXE);
    saveConfig();
    return { message: cfg.useBuiltinCore ? 'Using 80HD\'s own VODKA.' : 'Using ' + f };
  }
  if (action === 'prepare') {
    launch(id, { prepareOnly: true }).catch(e => { logLine('[80HD] ' + e.message); game = null; setPhase('idle', { message: e.message, error: true }); });
    return {};
  }
  if (action === 'archive' || action === 'unarchive') {
    cfg.archived = (cfg.archived || []).filter(x => x !== id);
    if (action === 'archive') {
      if (allProfiles().filter(x => !x.archived && x.id !== id).length === 0) throw new Error('Keep at least one card.');
      cfg.archived.push(id);
      if (cfg.selectedProfile === id) cfg.selectedProfile = allProfiles().find(x => !x.archived).id;
    }
    saveConfig();
    return {};
  }
  if (action === 'update') return updateVodka();
  throw new Error('Unknown action ' + action);
}
function stop() {
  if (!game) return;
  game.stopped = true;
  try { game.proc && game.proc.kill(); } catch {}
  try { rtProc && rtProc.kill(); } catch {}
}

// ---------------------------------------------------------------- runtimes (VODKA's get-runtimes.ps1)
// The list, download links and SHA-256 pins are read from VODKA's own script, so they always match
// the installed VODKA version. Installing runs that script (it downloads from the publishers and
// checks SHA-256 and the Authenticode signer before it puts anything in place).
const crypto = require('crypto');
const runtimeScript = () => path.join(vodkaDir(), 'scripts', 'get-runtimes.ps1');

function parseRuntimes() {
  const text = readText(runtimeScript());
  if (!text) return null;
  const vars = {};
  for (const m of text.matchAll(/^\$(\w+)\s*=\s*'([^']+)'\s*$/gm)) vars[m[1]] = m[2];
  const sub = v => v.replace(/\$(\w+)/g, (_, k) => vars[k] || '');
  const start = text.indexOf('$runtimes = @{');
  if (start < 0) return null;
  const body = text.slice(start);
  const heads = [...body.matchAll(/^ {4}(\w+) = @\{\s*$/gm)];
  const list = [];
  heads.forEach((h, i) => {
    const chunk = body.slice(h.index, i + 1 < heads.length ? heads[i + 1].index : body.indexOf('\n}\n', h.index));
    const get = k => { const m = chunk.match(new RegExp(`^\\s+${k} = (?:'([^']*)'|"([^"]*)"|\\$(\\w+))`, 'm')); return m ? sub(m[1] || m[2] || ('$' + m[3])) : ''; };
    const files = [...chunk.matchAll(/New-RuntimeFile '([^']+)' '([0-9A-Fa-f]{64})'(?: '([^']+)')?/g)].map(m => ({ name: m[1], sha256: m[2].toUpperCase(), source: m[3] || m[1] }));
    const archive = get('Archive'), base = get('Base');
    list.push({ id: h[1], label: get('Label') || h[1], folder: get('Folder'), signer: get('Signer'), archive, base, files, link: sourceLink(archive, base) });
  });
  return list;
}
function sourceLink(archive, base) {
  const u = archive || base || '';
  let m = u.match(/^(https:\/\/github\.com\/[^/]+\/[^/]+)\/releases\/download\/([^/]+)(?:\/|$)/);
  if (m) return `${m[1]}/releases/tag/${m[2]}`;
  m = u.match(/^(https:\/\/github\.com\/[^/]+\/[^/]+)\/raw\/([0-9a-f]{7,40})/);
  if (m) return `${m[1]}/tree/${m[2]}`;
  m = u.match(/api\.nuget\.org\/v3-flatcontainer\/([^/]+)\/([^/]+)\//);
  if (m) return `https://www.nuget.org/packages/${m[1]}/${m[2]}`;
  return u;
}
function sha256File(p) {
  return new Promise(res => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(p).on('error', () => res(null)).on('data', d => h.update(d)).on('end', () => res(h.digest('hex').toUpperCase()));
  });
}
async function verifyRuntime(rt) {
  const dir = rt.folder ? path.join(vodkaDir(), rt.folder) : vodkaDir();
  let missing = 0, bad = 0;
  for (const f of rt.files) {
    const p = path.join(dir, f.name);
    if (!exists(p)) { missing++; continue; }
    if ((await sha256File(p)) !== f.sha256) bad++;
  }
  return { dir, status: missing === rt.files.length ? 'missing' : (missing || bad) ? 'different' : 'verified', missing, bad };
}
async function listRuntimes() {
  const rts = parseRuntimes();
  const hw = await detectHardware();
  if (!rts) return { gpu: hw, script: runtimeScript(), error: 'get-runtimes.ps1 was not found in your VODKA folder. Use Repair in the VODKA launcher to restore it.', items: [], recommended: [] };
  const rec = wantedRuntimes(hw, settingsValues(), cfg.launch).filter(id => rts.some(r => r.id === id));
  const items = [];
  for (const rt of rts) items.push(Object.assign(rt, await verifyRuntime(rt), { recommended: rec.includes(rt.id) }));
  return { gpu: hw, script: runtimeScript(), items, recommended: rec, installing: !!rtProc };
}
let rtProc = null;
function installRuntimes(ids, sink) {
  if (rtProc) return Promise.reject(new Error('An install is already running.'));
  if (!exists(runtimeScript())) return Promise.reject(new Error('get-runtimes.ps1 not found: ' + runtimeScript()));
  if (!ids || !ids.length) return Promise.reject(new Error('Nothing to install.'));
  const send = line => { if (win && !win.isDestroyed()) win.webContents.send('rt:log', line); if (sink) sink(line); };
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', runtimeScript(), '-Destination', vodkaDir(), '-Components', ids.join(',')];
  send(`[80HD] Installing ${ids.join(', ')} with VODKA's get-runtimes.ps1`);
  return new Promise(resolve => {
    rtProc = spawn('powershell.exe', args, { cwd: vodkaDir(), windowsHide: true });
    const onData = d => d.toString('utf8').split(/\r?\n/).filter(l => l.trim()).forEach(send);
    rtProc.stdout.on('data', onData);
    rtProc.stderr.on('data', onData);
    rtProc.on('error', e => send('[80HD] ' + e.message));
    rtProc.on('exit', code => {
      rtProc = null;
      send(code === 0 ? '[80HD] Done. Files verified.' : `[80HD] The installer stopped with code ${code}. See the lines above.`);
      if (win && !win.isDestroyed()) win.webContents.send('rt:done', code);
      resolve(code);
    });
  });
}

// ---------------------------------------------------------------- settings profiles (VODKA profiles.rs: { name, launch, settings })
function snapshotProfile() { return { launch: Object.assign({}, cfg.launch), settings: settingsValues() }; }
function syncActiveProfile() {
  if (cfg.activeProfile && cfg.activeProfile !== 'Default' && cfg.profiles[cfg.activeProfile]) {
    cfg.profiles[cfg.activeProfile] = snapshotProfile();
  }
  saveConfig();
}
function profileAction(action, name, file) {
  const clean = n => String(n || '').trim().slice(0, 40);
  switch (action) {
    case 'create': {
      const n = clean(name);
      if (!n || n === 'Default') throw new Error('Choose another name.');
      if (cfg.profiles[n]) throw new Error(`A profile named ${n} already exists.`);
      cfg.profiles[n] = snapshotProfile(); cfg.activeProfile = n; break;
    }
    case 'select': {
      if (game) throw new Error('Close the game before switching profiles.');
      if (name === 'Default') { cfg.activeProfile = 'Default'; break; }
      const p = cfg.profiles[name];
      if (!p) throw new Error('No profile named ' + name);
      cfg.launch = pickLaunch(Object.assign({}, cfg.launch, p.launch || {}));
      ini.applyProfile(cfg.dataDir, p.settings || {});
      cfg.activeProfile = name; break;
    }
    case 'rename': {
      const n = clean(name), old = cfg.activeProfile;
      if (old === 'Default' || !cfg.profiles[old]) throw new Error('The Default profile cannot be renamed.');
      if (!n || n === 'Default' || cfg.profiles[n]) throw new Error('Choose another name.');
      cfg.profiles[n] = cfg.profiles[old]; delete cfg.profiles[old]; cfg.activeProfile = n; break;
    }
    case 'delete': {
      const old = cfg.activeProfile;
      if (old === 'Default') throw new Error('The Default profile cannot be deleted.');
      delete cfg.profiles[old]; cfg.activeProfile = 'Default'; break;
    }
    case 'export': {
      const n = cfg.activeProfile;
      const p = n === 'Default' ? snapshotProfile() : cfg.profiles[n];
      fs.writeFileSync(file, JSON.stringify({ name: n, launch: p.launch, settings: p.settings }, null, 2));
      return;
    }
    case 'import': {
      const raw = fs.readFileSync(file, 'utf8');
      if (raw.length > 256 * 1024) throw new Error('That file is too big to be a profile.');
      const j = JSON.parse(raw.replace(/^\uFEFF/, ''));
      const settings = {};
      for (const [k, v] of Object.entries(j.settings || {})) {
        const d = ini.byKey.get(k);
        if (!d) continue;
        if (v !== 'default' && !d.choices.includes(v)) throw new Error(`Profile setting ${k} has an invalid value: ${v}`);
        if (v !== 'default') settings[k] = v;
      }
      let n = clean(j.name) || path.basename(file, path.extname(file));
      if (n === 'Default') n = 'Imported';
      let i = 2; const base = n; while (cfg.profiles[n]) n = `${base} ${i++}`;
      cfg.profiles[n] = { launch: pickLaunch(Object.assign({}, cfg.launch, j.launch || {})), settings };
      return profileAction('select', n);
    }
  }
  saveConfig();
}


// ---------------------------------------------------------------- background photos
const BG_EXT = /\.(jpe?g|png|webp|gif|bmp|avif)$/i;
const bgDir = () => path.join(app.getPath('userData'), 'Backgrounds');
function ensureBgDir() {
  const d = bgDir();
  if (!exists(d)) {
    fs.mkdirSync(d, { recursive: true });
    // start the folder with the built-in art so it stays in the rotation until removed
    try { fs.copyFileSync(path.join(__dirname, 'renderer', 'assets', 'hero.jpg'), path.join(d, '80HD.jpg')); } catch {}
    try { fs.writeFileSync(path.join(d, 'README.txt'), 'Drop .jpg, .png or .webp photos here. 80HD shows them on its home page and changes photo every few seconds\r\n(Settings > Launcher > Background). Wide 16:9 pictures, 1920x1080 or bigger, look best.\r\n'); } catch {}
  }
  return d;
}
function listBackgrounds() {
  const d = ensureBgDir();
  return listDir(d).filter(e => e.isFile() && BG_EXT.test(e.name)).map(e => {
    let m = 0; try { m = Math.round(fs.statSync(path.join(d, e.name)).mtimeMs); } catch {}
    return `hdbg://img/${encodeURIComponent(e.name)}?v=${m}`;
  }).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}
function bgState() { return { dir: bgDir(), photos: listBackgrounds(), interval: cfg.bg.interval, zoom: cfg.bg.zoom }; }
let bgWatch = null, bgTimer = null;
function watchBackgrounds() {
  try {
    bgWatch = fs.watch(ensureBgDir(), () => {
      clearTimeout(bgTimer);
      bgTimer = setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.send('bg:changed', bgState()); }, 600);
    });
  } catch {}
}

// ---------------------------------------------------------------- window + ipc
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1180, minHeight: 760,
    frame: false, backgroundColor: '#0b0a12', show: false, title: '80HD',
    icon: path.join(__dirname, 'renderer', 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('maximize', () => win.webContents.send('win:max', true));
  win.on('unmaximize', () => win.webContents.send('win:max', false));
}
function handle(name, fn) {
  ipcMain.handle(name, async (_e, ...args) => {
    try { return { ok: true, value: await fn(...args) }; } catch (e) { return { ok: false, error: e.message || String(e) }; }
  });
}
const UI = require('./data/vodka-ui-0.8.1.json');
const VRAM_MODEL = require('./data/vram-model.json');

async function settingsState() {
  let b = null;
  try { b = bindings.read(bindingsFile()); } catch {}
  return {
    definitions: ini.DEFS, ui: UI, model: VRAM_MODEL,
    values: settingsValues(), iniFile: ini.iniPath(cfg.dataDir),
    launch: cfg.launch, launchDefaults: LAUNCH_DEFAULTS,
    bindings: b, bindingDefaults: Object.fromEntries(Object.entries(bindings.FIELDS).map(([k, f]) => [k, f[2]])), defaultKeys: bindings.DEFAULT_KEYS,
    hardware: await detectHardware(), observed: vramObserved(),
    profiles: ['Default', ...Object.keys(cfg.profiles || {}).filter(n => n !== 'Default')], activeProfile: cfg.activeProfile || 'Default',
    theme: cfg.theme, themes: Object.fromEntries(Object.entries(THEMES).map(([k, t]) => [k, { name: t.name, accent: t.accent }])),
    paths: { gameDir: cfg.gameDir, vodkaExe: cfg.vodkaExe, dataDir: cfg.dataDir, cacheDir: cfg.cacheDir, bindings: cfg.bindings, shaderReplace: cfg.shaderReplace, eightyDir: cfg.eightyDir },
    vodkaVersion: versions().vodka, appVersion: app.getVersion(), bg: bgState(), core: coreInfo(),
    builtin: { use: cfg.useBuiltinCore !== false, root: GAME_ROOT, ok: gameSetup.ok, error: gameSetup.error || null, id: gameSetup.id || null, imported: cfg.importedVodka || null },
    runtimeReady: { streamline: !!runtimeDir('streamline', 'sl.interposer.dll'), mfg: !!(cfg.launch.mfgUnlocker ? exists(cfg.launch.mfgUnlocker) : exists(path.join(vodkaDir(), 'mfg', 'MFGUnlocker.dll'))) },
  };
}

app.whenReady().then(() => {
  app.setAppUserModelId('EightyHD.80HD.Launcher');
  loadConfig();
  if (cfg.useBuiltinCore !== false) setupGame();
  protocol.handle('hdbg', req => {
    const name = path.basename(decodeURIComponent(new URL(req.url).pathname));
    const file = path.join(bgDir(), name);
    if (!BG_EXT.test(name) || !exists(file)) return new Response('not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  watchBackgrounds();
  handle('bg:state', () => bgState());
  handle('core:build', () => {
    if (game) throw new Error('Close the game before building the 80HD core.');
    const script = coreScript();
    if (!exists(script)) throw new Error('Build script missing: ' + script);
    // A visible PowerShell window: the build asks before installing tools and shows its progress.
    const line = `/d /c start "80HD core build" powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${script}" -Vodka "${vodkaDir()}"`;
    spawn('cmd.exe', [line], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }).unref();
    return true;
  });
  handle('bg:open', () => shell.openPath(ensureBgDir()));

  handle('state', () => ({
    cfg, profiles: allProfiles(), versions: versions(), checks: checks(),
    running: game ? { profileId: game.profileId, startedAt: game.startedAt } : null,
    vodkaDir: vodkaDir(), vodkaLauncherCfg: exists(VODKA_LAUNCHER_CFG) ? VODKA_LAUNCHER_CFG : null,
    appVersion: app.getVersion(), core: coreInfo(),
  }));
  handle('settings:state', () => settingsState());
  handle('nvprofile', () => {
    if (game) throw new Error('Close the game first.');
    const env = Object.assign({}, process.env, { LARP_LOG: 'info', NO_COLOR: '1' });
    return new Promise((resolve, reject) => {
      const c = coreInfo();
      const p = spawn(helperPath(), [path.join(logsDir(), 'nvprofile.log'), vodkaDir(), c.active ? c.exe : cfg.vodkaExe, 'nvprofile'], { env, windowsHide: true });
      let out = ''; p.stdout.on('data', d => (out += d));
      p.on('error', reject);
      p.on('exit', code => (code === 0 ? resolve(out.trim().split(/\r?\n/).pop() || 'Done') : reject(new Error((out.trim().split(/\r?\n/).pop() || 'vodka.exe nvprofile failed') + ` (code ${code})`))));
    });
  });
  // { values: {key: value|'default'}, launch: {...}, bindings: {...} }
  handle('settings:set', async change => {
    if (change.values && Object.keys(change.values).length) ini.save(cfg.dataDir, change.values);
    if (change.launch) {
      for (const [k, v] of Object.entries(change.launch)) if (Object.hasOwn(LAUNCH_DEFAULTS, k)) cfg.launch[k] = v;
    }
    if (change.bindings) bindings.update(bindingsFile(), change.bindings);
    if (change.theme && THEMES[change.theme]) cfg.theme = change.theme;
    if (typeof change.useEightyCore === 'boolean') cfg.useEightyCore = change.useEightyCore;
    if (typeof change.useBuiltinCore === 'boolean') {
      if (game) throw new Error('Close the game first.');
      cfg.useBuiltinCore = change.useBuiltinCore;
      if (cfg.useBuiltinCore) { cfg.vodkaExe = BUILTIN_EXE; setupGame(); }
      else if (path.resolve(cfg.vodkaExe) === path.resolve(BUILTIN_EXE)) cfg.vodkaExe = path.join(OLD_VODKA, 'vodka.exe');
    }
    if (change.bg) { cfg.bg = Object.assign(cfg.bg, change.bg); if (win && !win.isDestroyed()) win.webContents.send('bg:changed', bgState()); }
    syncActiveProfile();
    return settingsState();
  });
  handle('profiles:action', async (action, name) => {
    let file;
    if (action === 'export') {
      const r = await dialog.showSaveDialog(win, { defaultPath: `${cfg.activeProfile}.json`, filters: [{ name: 'Profile', extensions: ['json'] }] });
      if (r.canceled) return settingsState();
      file = r.filePath;
    } else if (action === 'import') {
      const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Profile', extensions: ['json'] }] });
      if (r.canceled) return settingsState();
      file = r.filePaths[0];
    }
    profileAction(action, name, file);
    return settingsState();
  });
  handle('config:save', patch => {
    for (const k of ['gameDir', 'vodkaExe', 'dataDir', 'cacheDir', 'bindings', 'shaderReplace', 'eightyDir', 'selectedProfile']) if (Object.hasOwn(patch, k)) cfg[k] = patch[k];
    if (Object.hasOwn(patch, 'vodkaExe')) cfg.useBuiltinCore = path.resolve(cfg.vodkaExe || '') === path.resolve(BUILTIN_EXE);
    saveConfig(); return cfg;
  });
  handle('config:import', () => {
    const v = readVodkaLauncher();
    if (!v) throw new Error('VODKA launcher settings not found at ' + VODKA_LAUNCHER_CFG);
    Object.assign(cfg, { gameDir: v.gameDir, vodkaExe: cfg.useBuiltinCore !== false ? BUILTIN_EXE : v.vodkaExe || cfg.vodkaExe, dataDir: v.dataDir || cfg.dataDir, cacheDir: v.cacheDir || cfg.cacheDir, bindings: v.bindings, shaderReplace: v.shaderReplace });
    cfg.launch = v.launch;
    saveConfig(); return cfg;
  });
  handle('profile:save', p => {
    cfg.customProfiles = cfg.customProfiles || [];
    if (!p.id) p.id = 'custom-' + Date.now();
    const i = cfg.customProfiles.findIndex(x => x.id === p.id);
    if (i >= 0) cfg.customProfiles[i] = p; else cfg.customProfiles.push(p);
    saveConfig(); return allProfiles();
  });
  handle('profile:delete', id => {
    cfg.customProfiles = (cfg.customProfiles || []).filter(p => p.id !== id);
    if (cfg.selectedProfile === id) cfg.selectedProfile = 'vodka-80hd';
    saveConfig(); return allProfiles();
  });
  handle('game:launch', id => { launch(id).catch(e => { logLine('[80HD] ' + e.message); game = null; setPhase('idle', { message: e.message, error: true }); }); return true; });
  handle('game:preflight', id => {
    const profile = allProfiles().find(p => p.id === id) || builtinProfiles()[0];
    const problems = checks().filter(c => !c.ok && c.label !== 'Shader cache').map(c => `${c.label}: ${c.detail}`);
    if (profile.modsDir && !exists(profile.modsDir)) problems.push('Mods folder: ' + profile.modsDir);
    return problems;
  });
  handle('game:stop', () => stop());
  handle('card:action', (action, id) => cardAction(action, id));
  // Update pop-up: 80HD's own releases first, then VODKA's. "Skip this version" is remembered.
  handle('updates:check', async () => {
    const skip = cfg.skipUpdates || {};
    const out = {};
    if (app.isPackaged) {
      try { const a = await aupd.check(net.fetch, app.getVersion()); if (a.available && skip.app !== a.latest) out.app = a; } catch (e) { console.log('80HD update check: ' + e.message); }
    }
    const v = await vodkaUpdateInfo(false);
    if (v.available && skip.vodka !== v.latest) out.vodka = v;
    return out;
  });
  handle('updates:skip', (kind, version) => { cfg.skipUpdates = Object.assign({}, cfg.skipUpdates, { [kind]: version }); saveConfig(); return true; });
  handle('updates:install-app', async () => {
    if (game || busyWith) throw new Error('Close the game first.');
    const a = await aupd.check(net.fetch, app.getVersion());
    if (!a.available) throw new Error('80HD is up to date.');
    await aupd.install(net.fetch, a, logLine);
    setTimeout(() => app.quit(), 600);
    return true;
  });
  handle('updates:install-vodka', () => updateVodka());
  handle('vodka:update-info', force => vodkaUpdateInfo(!!force));
  handle('game:log', () => runLog);
  handle('mods:list', () => listMods());
  handle('mods:toggle', (s, f, en) => { toggleMod(s, f, en); return listMods(); });
  handle('mods:add', async s => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Mods', extensions: ['asi', 'dll', 'luau'] }] });
    if (r.canceled) return listMods();
    for (const f of r.filePaths) addMod(s, f);
    return listMods();
  });
  handle('menu:read', () => ({
    file: eightyFile('80HD.ini'), ini: parseIni(readText(eightyFile('80HD.ini'))),
    cars: readText(eightyFile('80HD_cars.txt')) || '', carsFile: eightyFile('80HD_cars.txt'),
    present: exists(eightyFile('80HD.asi')),
  }));
  handle('menu:save', changes => { writeIni(eightyFile('80HD.ini'), changes); return parseIni(readText(eightyFile('80HD.ini'))); });
  handle('menu:saveCars', text => { fs.writeFileSync(eightyFile('80HD_cars.txt'), text.replace(/\r?\n/g, '\r\n')); return true; });
  handle('custom:read', () => {
    const f = eightyFile('80HD_custom.txt'), t = readText(f);
    return { file: f, rows: parseCustom(t), addons: addonModels() };
  });
  handle('custom:save', rows => {
    const f = eightyFile('80HD_custom.txt');
    const head = customHeader(readText(f));
    const body = rows.filter(r => r.name && r.model).map(r => [r.category, r.name, r.type, r.model, r.notes || ''].map(x => String(x).replace(/\|/g, '/').trim()).join(' | '));
    fs.writeFileSync(f, (head + '\n' + body.join('\n') + '\n').replace(/\r?\n/g, '\r\n'));
    return parseCustom(readText(f));
  });
  handle('runtimes:list', () => listRuntimes());
  handle('runtimes:install', ids => {
    if (game) throw new Error('Close the game before installing runtimes.');
    installRuntimes(ids).catch(() => {}); return true;
  });
  handle('open:url', u => { if (/^https:\/\//.test(u)) return shell.openExternal(u); throw new Error('Not a web link'); });
  handle('tools:list', () => tools());
  handle('tools:run', id => runTool(id));
  handle('logs:read', which => {
    const vd = vodkaDir();
    const files = {
      run: path.join(logsDir(), 'last-run.log'),
      vise: path.join(vd, 'vise.log'),
      vicehook: path.join(vd, 'mods', 'ViceHook.log'),
      carhud: path.join(vd, 'furrvi-car-hud', 'ViceHook.log'),
      prepare: path.join(logsDir(), 'prepare-shaders.log'),
    };
    const f = files[which];
    return { file: f, text: readText(f, 120000) || '(empty or not found)' };
  });
  handle('open:path', p => shell.openPath(p));
  handle('open:license', () => { const a = path.join(process.resourcesPath || '', 'LICENSE'); return shell.openPath(exists(a) ? a : path.join(__dirname, 'LICENSE')); });
  handle('pick:folder', async def => {
    const r = await dialog.showOpenDialog(win, { defaultPath: def || undefined, properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('pick:file', async (def, name, ext) => {
    const r = await dialog.showOpenDialog(win, { defaultPath: def || undefined, properties: ['openFile'], filters: [{ name, extensions: ext }] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('win:min', () => win.minimize());
  handle('win:max', () => (win.isMaximized() ? win.unmaximize() : win.maximize()));
  handle('win:close', () => win.close());

  createWindow();
});

app.on('window-all-closed', () => app.quit());
