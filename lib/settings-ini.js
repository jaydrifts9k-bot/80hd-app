// settings.ini (VODKA's data\7952987A\settings.ini), ported from VODKA 0.8.1
// launcher/src-tauri/src/settings.rs (GPL-3.0-or-later, skuza and contributors).
// Same rules: only non-default values are stored, [picture] / [untested] sections,
// comments and unknown lines are kept, values must be one of the option's choices.
const fs = require('fs');
const path = require('path');

const DEFAULT = 'default';
const DEFS = require('../data/vodka-settings-0.8.1.json');
const byKey = new Map(DEFS.map(d => [d.key, d]));
const atLaunch = d => d.target === 'OutputSize';

function iniPath(dataDir) { return path.join(dataDir, '7952987A', 'settings.ini'); }

function entry(line) {
  const t = line.trim();
  if (!t || /^[;#[]/.test(t)) return null;
  const i = t.indexOf('=');
  if (i < 0) return null;
  return [t.slice(0, i).trim(), t.slice(i + 1).split(/[;#]/)[0].trim()];
}
function isDefaultValue(def, value) {
  return value.toLowerCase() === 'default' || (def.target === 'UpscalerScale' && value.toLowerCase() === 'auto');
}
function parseValue(def, value) {
  if (isDefaultValue(def, value)) return DEFAULT;
  const hit = def.choices.find(c => c.toLowerCase() === value.toLowerCase());
  if (hit) return hit;
  const n = Number(value.replace(/%$/, ''));
  if (Number.isFinite(n)) {
    // numeric match on the choice's number (percent choices are stored as 0.5 etc. by F10)
    for (const c of def.choices) {
      const cv = c.endsWith('%') ? Number(c.slice(0, -1)) / 100 : Number(c);
      if (Number.isFinite(cv) && Math.abs(cv - n) < 1e-4) return c;
      if (c.endsWith('%') && Math.abs(Number(c.slice(0, -1)) - n) < 1e-4 && value.endsWith('%')) return c;
    }
  }
  return null;
}
function parse(text) {
  const values = {};
  for (const line of (text || '').replace(/^\uFEFF+/, '').split(/\r?\n/)) {
    const e = entry(line);
    if (!e) continue;
    const def = byKey.get(e[0]);
    if (!def || atLaunch(def)) continue;
    const v = parseValue(def, e[1]);
    if (v == null) continue;
    if (v === DEFAULT) delete values[e[0]]; else values[e[0]] = v;
  }
  return values;
}
function readOptional(p) { try { return fs.readFileSync(p, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return ''; throw e; } }
function load(dataDir) { return parse(readOptional(iniPath(dataDir))); }
function commentOnly(line) {
  const i = line.search(/[;#]/);
  if (i < 0) return null;
  const lead = line.slice(0, line.length - line.trimStart().length);
  return lead + line.slice(i);
}
function validChoice(def, value) { return value === DEFAULT || def.choices.includes(value); }

function rewrite(text, changes) {
  for (const [key, value] of Object.entries(changes)) {
    const def = byKey.get(key);
    if (!def) throw new Error('Unknown setting ' + key);
    if (atLaunch(def)) throw new Error(key + ' is a launch setting');
    if (!validChoice(def, value)) throw new Error('Invalid value for ' + def.label);
  }
  const source = text.replace(/^\uFEFF+/, '');
  const bom = text.slice(0, text.length - source.length);
  const newline = source.includes('\r\n') || !source ? '\r\n' : '\n';
  const lines = source ? source.split(/\r?\n/) : [];
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  const last = new Map();
  lines.forEach((l, i) => { const e = entry(l); if (e) last.set(e[0], i); });
  const explicitDefaults = new Set();
  for (const l of lines) {
    const e = entry(l); if (!e) continue;
    const def = byKey.get(e[0]); if (!def) continue;
    const v = parseValue(def, e[1]);
    if (v === DEFAULT) explicitDefaults.add(e[0]); else if (v != null) explicitDefaults.delete(e[0]);
  }
  const written = new Set();
  const out = [];
  lines.forEach((line, i) => {
    const e = entry(line);
    if (!e) { out.push(line); return; }
    const [key, value] = e;
    const def = byKey.get(key);
    if (!def) { out.push(line); return; }
    if (Object.hasOwn(changes, key)) {
      const nv = changes[key];
      if (nv !== DEFAULT && last.get(key) === i) {
        const eq = line.indexOf('=');
        const prefix = line.slice(0, eq);
        const rest = line.slice(eq + 1);
        const after = rest.trimStart();
        const ws = rest.slice(0, rest.length - after.length);
        const ci = after.search(/[;#]/);
        const suffix = ci < 0 ? '' : ' ' + after.slice(ci);
        out.push(`${prefix}=${ws}${nv}${suffix}`);
        written.add(key);
      } else { const c = commentOnly(line); if (c) out.push(c); }
    } else if (atLaunch(def) || explicitDefaults.has(key) || isDefaultValue(def, value)) {
      const c = commentOnly(line); if (c) out.push(c);
    } else out.push(line);
  });
  for (const [page, section] of [['picture', 'picture'], ['untested', 'untested']]) {
    const additions = DEFS.filter(d => d.page === page && Object.hasOwn(changes, d.key) && changes[d.key] !== DEFAULT && !written.has(d.key))
      .map(d => `${d.key} = ${changes[d.key]}`);
    if (!additions.length) continue;
    const header = `[${section}]`;
    let start = -1;
    out.forEach((l, i) => { if (l.trim().toLowerCase() === header) start = i; });
    if (start >= 0) {
      let end = out.length;
      for (let i = start + 1; i < out.length; i++) if (out[i].trimStart().startsWith('[')) { end = i; break; }
      let after = start;
      for (let i = end - 1; i > start; i--) if (entry(out[i])) { after = i; break; }
      out.splice(after + 1, 0, ...additions);
    } else {
      if (out.length && out[out.length - 1] !== '') out.push('');
      out.push(header, ...additions);
    }
  }
  if (!out.length) return bom;
  return bom + out.join(newline) + newline;
}

function writeAtomic(p, data) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = p + '.80hd-' + process.pid + '.tmp';
  fs.writeFileSync(tmp, data);
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, p); return; } catch (e) {
      if ((e.code === 'EPERM' || e.code === 'EACCES' || e.code === 'EBUSY') && i < 20) { const t = Date.now() + 25; while (Date.now() < t); continue; }
      try { fs.unlinkSync(tmp); } catch {}
      throw e;
    }
  }
}
function save(dataDir, changes) {
  const p = iniPath(dataDir);
  const before = readOptional(p);
  const after = rewrite(before, changes);
  if (after !== before || !fs.existsSync(p)) writeAtomic(p, after);
  return parse(after);
}
// A profile replaces every setting: all others go back to default.
function applyProfile(dataDir, values) {
  const changes = {};
  for (const d of DEFS) if (!atLaunch(d)) changes[d.key] = DEFAULT;
  for (const [k, v] of Object.entries(values || {})) if (byKey.has(k) && validChoice(byKey.get(k), v)) changes[k] = v;
  return save(dataDir, changes);
}

module.exports = { DEFAULT, DEFS, byKey, iniPath, parse, rewrite, load, save, applyProfile, writeAtomic };
