// 80HD ships its own game core: VODKA's vodka.exe (official release), VISE, the 80HD Mod Menu and the Car HUD.
// The files ship read-only inside the app (resources\game) and are installed into a writable folder,
// %LOCALAPPDATA%\80HD\VODKA, because VISE, the mods and VODKA's runtimes all live next to vodka.exe.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { newer, RELEASE_FILE } = require('./vodka-update');

const STATE = '.80hd-installed.json';
// Settings the player changes in game or in 80HD: installed once, never replaced by an update.
const KEEP = /(\.ini|[\\/]80HD_(cars|custom|custom_fit|keys)\.txt)$/i;
// Files VISE and 80HD's Mods page can turn off (moved into a .disabled folder beside them).
const PARKABLE = /^(plugins|scripts)\/[^/]+$/;

const exists = p => { try { fs.accessSync(p); return true; } catch { return false; } };
const readJson = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };
const sha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const toFs = rel => rel.split('/').join(path.sep);
const isVodkaFile = rel => RELEASE_FILE.test(rel) && !/VISE-LICENSE/i.test(rel);
const vodkaVersion = root => { try { return (fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').match(/^## ([0-9][^\s]*) - /m) || [])[1] || null; } catch { return null; } };

function copyAtomic(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = dest + '.80hd-new';
  fs.copyFileSync(src, tmp);
  fs.renameSync(tmp, dest);
}

// Install or update the bundled files. Files the player changed or removed are left alone.
function sync(src, root, log = () => {}) {
  const bundle = readJson(path.join(src, '80hd-bundle.json'));
  if (!bundle) return { ok: false, error: 'The bundled game files are missing (resources\\game).' };
  const stateFile = path.join(root, STATE);
  const inst = readJson(stateFile) || { id: null, files: {} };
  if (inst.id === bundle.id && exists(path.join(root, 'vodka.exe'))) return { ok: true, changed: 0, id: bundle.id };
  fs.mkdirSync(root, { recursive: true });
  // VODKA updated from its own releases (cog menu > Update VODKA) is newer than the copy in this 80HD: keep it.
  const installedVodka = vodkaVersion(root);
  const skipVodka = !!(installedVodka && bundle.vodka && newer(bundle.vodka, installedVodka));
  if (skipVodka) log(`[80HD] Keeping VODKA ${installedVodka} (newer than the ${bundle.vodka} in this 80HD).`);
  let changed = 0;
  const failed = [];
  const kept = [];
  for (const [rel, hash] of Object.entries(bundle.files)) {
    if (skipVodka && isVodkaFile(rel)) continue;
    const dest = path.join(root, toFs(rel));
    const parked = PARKABLE.test(rel) ? path.join(root, toFs(path.posix.dirname(rel)), '.disabled', path.posix.basename(rel)) : null;
    const target = exists(dest) ? dest : parked && exists(parked) ? parked : null;
    try {
      if (!target) {
        // A plugin or script the player deleted stays deleted; core files always come back.
        if (inst.files[rel] && parked) continue;
        copyAtomic(path.join(src, toFs(rel)), dest);
        changed++;
        continue;
      }
      if (KEEP.test(rel)) continue;
      const cur = sha(target);
      if (cur === hash) continue;
      if (inst.files[rel] && inst.files[rel] !== cur) { kept.push(rel); continue; }
      if (!inst.files[rel] && inst.id) { kept.push(rel); continue; }
      copyAtomic(path.join(src, toFs(rel)), target);
      changed++;
    } catch (e) {
      failed.push(`${rel}: ${e.code || e.message}`);
    }
  }
  // Files an older 80HD installed and this one no longer ships: remove them if nobody changed them.
  for (const [rel, hash] of Object.entries(inst.files)) {
    if (bundle.files[rel] || isVodkaFile(rel)) continue;
    const dest = path.join(root, toFs(rel));
    try { if (exists(dest) && sha(dest) === hash) { fs.unlinkSync(dest); changed++; } } catch { /* in use: try next time */ }
  }
  if (failed.length) {
    failed.forEach(f => log('[80HD] Could not update ' + f));
    return { ok: false, changed, failed, error: 'Some game files are in use. Close the game and restart 80HD.' };
  }
  const files = Object.assign({}, bundle.files);
  if (skipVodka) for (const rel of Object.keys(files)) if (isVodkaFile(rel)) { if (inst.files[rel]) files[rel] = inst.files[rel]; else delete files[rel]; }
  if (skipVodka) for (const [rel, h] of Object.entries(inst.files)) if (isVodkaFile(rel)) files[rel] = h;
  fs.writeFileSync(stateFile, JSON.stringify({ id: bundle.id, installed: new Date().toISOString(), files }, null, 2));
  kept.forEach(rel => log('[80HD] Kept your changed ' + rel));
  log(`[80HD] Game files ${inst.id ? 'updated' : 'installed'} (${bundle.id}): ${changed} files.`);
  return { ok: true, changed, id: bundle.id };
}

// Same drive: a hard link costs no space and no time. Otherwise copy.
function linkOrCopy(src, dest) {
  if (exists(dest)) return false;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try { fs.linkSync(src, dest); } catch { fs.copyFileSync(src, dest); }
  return true;
}
function walk(dir, fn, rel = '') {
  let list;
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of list) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) walk(path.join(dir, e.name), fn, r);
    else if (e.isFile()) fn(path.join(dir, e.name), r);
  }
}

const RUNTIME_DIRS = ['D3D12', 'dlss', 'dlss-int8', 'dlss-nr-compat', 'streamline', 'mfg', 'fsr', 'xess'];
const RUNTIME_FILES = ['SDL3.dll', 'sdl3-license.txt', 'LICENSE.txt', 'RTX40MFG-UI.ini', 'RTX40MFG-UI-layout.ini', 'RTXMFG-Universal.json'];
const SETTINGS = [
  ['plugins/80HD.ini'], ['plugins/80HD_cars.txt'], ['plugins/80HD_keys.txt'], ['plugins/80HD_custom.txt'], ['plugins/80HD_custom_fit.txt'],
  ['furrvi-car-hud/CarHUD.ini', 'plugins/CarHUD.ini'], ['vise.ini'], ['ViceHook.ini'], ['bindings.ini'],
];

// One time, on a PC that already has a VODKA install: bring its runtimes and the player's own setup over,
// so nothing has to be downloaded again and their settings, add-ons and scripts keep working.
function importVodka(oldDir, root, bundleFiles, log = () => {}) {
  if (!oldDir || !exists(path.join(oldDir, 'vodka.exe')) || path.resolve(oldDir) === path.resolve(root)) return { imported: 0 };
  let n = 0;
  const tryDo = (what, f) => { try { if (f()) n++; } catch (e) { log(`[80HD] Import skipped ${what}: ${e.code || e.message}`); } };
  for (const d of RUNTIME_DIRS) walk(path.join(oldDir, d), (file, rel) => tryDo(d + '/' + rel, () => linkOrCopy(file, path.join(root, d, toFs(rel)))));
  for (const f of RUNTIME_FILES) if (exists(path.join(oldDir, f))) tryDo(f, () => linkOrCopy(path.join(oldDir, f), path.join(root, f)));
  for (const [from, to] of SETTINGS) {
    const s = path.join(oldDir, toFs(from));
    if (exists(s)) tryDo(from, () => { copyAtomic(s, path.join(root, toFs(to || from))); return true; });
  }
  // The player's own content: mods\ add-ons and textures, their Luau scripts and their data, extra plugins.
  const skip = rel => /(^|\/)(ViceHook\.dll(\.disabled)?|[^/]+\.log)$/i.test(rel) || bundleFiles[rel];
  for (const top of ['mods', 'scripts', 'plugins']) {
    walk(path.join(oldDir, top), (file, rel) => {
      const r = top + '/' + rel;
      if (skip(r) || /^plugins\/[^/]+\.(ini|txt|png)$/i.test(r) && !/^plugins\/80HD_/i.test(r)) return;
      const parkedName = r.replace(/\/\.disabled\//, '/');
      if (bundleFiles[parkedName]) {
        // A bundled plugin or script they had turned off stays off.
        const live = path.join(root, toFs(parkedName));
        tryDo(r, () => { if (!exists(live)) return false; fs.mkdirSync(path.dirname(path.join(root, toFs(r))), { recursive: true }); fs.renameSync(live, path.join(root, toFs(r))); return true; });
        return;
      }
      tryDo(r, () => { if (exists(path.join(root, toFs(r)))) return false; copyAtomic(file, path.join(root, toFs(r))); return true; });
    });
  }
  log(`[80HD] Brought ${n} files over from ${oldDir} (runtimes, your settings and your own mods).`);
  return { imported: n };
}

// After a VODKA update: remember the new files as 80HD-installed, so a later 80HD with an even newer VODKA replaces them.
function recordUpdate(root, written) {
  const stateFile = path.join(root, STATE);
  const inst = readJson(stateFile) || { id: null, files: {} };
  for (const rel of Object.keys(inst.files)) if (/^shader-replace\//.test(rel) && !written[rel]) delete inst.files[rel];
  Object.assign(inst.files, written);
  fs.writeFileSync(stateFile, JSON.stringify(inst, null, 2));
}

module.exports = { sync, importVodka, recordUpdate, vodkaVersion };
