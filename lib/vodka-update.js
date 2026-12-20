// Update VODKA the way VODKA's own launcher does (launcher/src-tauri/src/updater.rs): the newest stable
// release of skuza-oss/vodka on GitHub, vodka-win64.zip checked against the release's SHA256SUMS.txt,
// and only the release's own files are put in place (vodka.exe, shader-replace, get-runtimes.ps1, notices).
// The VODKA launcher (vodka-launcher.exe) and the Linux scripts are not installed: 80HD is the launcher.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const API = 'https://api.github.com/repos/skuza-oss/vodka/releases?per_page=15';
const ASSET = 'vodka-win64.zip';
const SUMS = 'SHA256SUMS.txt';
const MAX_ZIP = 256 * 1024 * 1024;
// What an update may write, relative to the VODKA folder (VODKA's allowed_release_entry, minus the launcher and Linux).
const RELEASE_FILE = /^(vodka\.exe|LICENSE|README\.md|CHANGELOG\.md|scripts\/get-runtimes\.ps1|licenses\/[A-Za-z0-9._-]+\.txt|shader-replace\/[0-9a-f]{16}\.[a-z]+\.[a-z]+|shader-replace\/nvidia-od\/[0-9a-f]{16}\.[a-z]+\.[a-z]+)$/;

function parse(v) {
  const m = String(v || '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
  return m ? { n: [+m[1], +m[2], +m[3]], pre: m[4] || '' } : null;
}
function newer(current, latest) {
  const a = parse(current), b = parse(latest);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a.n[i] !== b.n[i]) return b.n[i] > a.n[i];
  return !!a.pre && !b.pre;
}

let cache = null;
async function check(fetchFn, current, { force = false } = {}) {
  if (!force && cache && Date.now() - cache.at < 60 * 60 * 1000) return Object.assign({}, cache.info, { current, available: newer(current, cache.info.latest) });
  const r = await fetchFn(API, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': '80HD-Launcher' } });
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
  const list = await r.json();
  const rel = list.find(x => !x.draft && !x.prerelease && x.assets.some(a => a.name === ASSET) && x.assets.some(a => a.name === SUMS));
  if (!rel) throw new Error('No VODKA release with ' + ASSET + ' was found.');
  const info = {
    latest: rel.tag_name.replace(/^v/i, ''), tag: rel.tag_name, name: rel.name || rel.tag_name, page: rel.html_url,
    zip: rel.assets.find(a => a.name === ASSET).browser_download_url,
    sums: rel.assets.find(a => a.name === SUMS).browser_download_url,
    size: rel.assets.find(a => a.name === ASSET).size,
  };
  cache = { at: Date.now(), info };
  return Object.assign({}, info, { current, available: newer(current, info.latest) });
}

function expand(zip, dest) {
  return new Promise((resolve, reject) => {
    const ps = `$ErrorActionPreference='Stop'; Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${dest.replace(/'/g, "''")}' -Force`;
    const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true });
    let err = '';
    p.stderr.on('data', d => (err += d));
    p.on('error', reject);
    p.on('exit', code => (code === 0 ? resolve() : reject(new Error('Could not unpack the release: ' + err.trim().split('\n')[0]))));
  });
}
function walk(dir, rel = '', out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) walk(path.join(dir, e.name), r, out); else if (e.isFile()) out.push(r);
  }
  return out;
}
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

async function install(fetchFn, info, root, log = () => {}) {
  log(`[80HD] Downloading VODKA ${info.latest} from GitHub (${Math.round(info.size / 1048576)} MB)…`);
  const sums = await (await fetchFn(info.sums, { headers: { 'User-Agent': '80HD-Launcher' } })).text();
  const line = sums.split(/\r?\n/).map(l => l.trim().match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/)).find(m => m && path.basename(m[2]) === ASSET);
  if (!line) throw new Error(SUMS + ' has no line for ' + ASSET);
  const r = await fetchFn(info.zip, { headers: { 'User-Agent': '80HD-Launcher' } });
  if (!r.ok) throw new Error(`Download failed (${r.status})`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_ZIP) throw new Error('The download is larger than any VODKA release.');
  if (sha(buf) !== line[1].toLowerCase()) throw new Error('The download does not match the release checksum. Nothing was changed.');
  log('[80HD] Checksum OK.');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), '80hd-vodka-'));
  try {
    const zip = path.join(tmp, ASSET);
    fs.writeFileSync(zip, buf);
    const out = path.join(tmp, 'x');
    await expand(zip, out);
    // The archive holds the files at its top level or inside one folder.
    let base = out;
    const top = fs.readdirSync(out);
    if (top.length === 1 && fs.statSync(path.join(out, top[0])).isDirectory() && !fs.existsSync(path.join(out, 'vodka.exe'))) base = path.join(out, top[0]);
    const files = walk(base).filter(f => RELEASE_FILE.test(f));
    if (!files.includes('vodka.exe') || !files.includes('CHANGELOG.md') || !files.some(f => f.startsWith('shader-replace/'))) throw new Error('The release is missing vodka.exe, CHANGELOG.md or shader-replace.');
    const written = {};
    // Stage every file first, then swap them in, so a failure leaves the old version working.
    const staged = [];
    for (const f of files) {
      const dest = path.join(root, ...f.split('/'));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const data = fs.readFileSync(path.join(base, ...f.split('/')));
      fs.writeFileSync(dest + '.80hd-new', data);
      staged.push(dest);
      written[f] = sha(data);
    }
    for (const dest of staged) fs.renameSync(dest + '.80hd-new', dest);
    // Shader replacements from the old version that the new one no longer has would still load: retire them.
    let removed = 0;
    for (const sub of ['shader-replace', 'shader-replace/nvidia-od']) {
      const d = path.join(root, ...sub.split('/'));
      let list = [];
      try { list = fs.readdirSync(d, { withFileTypes: true }); } catch {}
      for (const e of list) {
        const rel = sub + '/' + e.name;
        if (e.isFile() && RELEASE_FILE.test(rel) && !written[rel]) { fs.unlinkSync(path.join(d, e.name)); removed++; }
      }
    }
    log(`[80HD] VODKA ${info.latest} installed: ${files.length} files${removed ? `, ${removed} old shader files retired` : ''}. Your shader cache is kept.`);
    return { version: info.latest, files: written };
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  }
}

module.exports = { check, install, newer, RELEASE_FILE };
