// 80HD's own updates: the newest stable release on GitHub that has an installer (80HD-Setup-<version>.exe)
// and a SHA256SUMS.txt. The installer is checked against that file, then run silently; it restarts 80HD.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { newer } = require('./vodka-update');

const REPO = 'jaydrifts9k-bot/80hd-app';
const SETUP = /^80HD-Setup-([0-9][^/]*)\.exe$/i;
const SUMS = 'SHA256SUMS.txt';
const UA = { 'User-Agent': '80HD-Launcher' };

let cache = null;
async function check(fetchFn, current, { force = false } = {}) {
  if (force || !cache || Date.now() - cache.at > 60 * 60 * 1000) {
    const r = await fetchFn(`https://api.github.com/repos/${REPO}/releases?per_page=10`, { headers: Object.assign({ Accept: 'application/vnd.github+json' }, UA) });
    if (r.status === 404) { cache = { at: Date.now(), info: null }; return { current, available: false }; }
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
    const list = await r.json();
    const rel = list.find(x => !x.draft && !x.prerelease && x.assets.some(a => SETUP.test(a.name)) && x.assets.some(a => a.name === SUMS));
    cache = { at: Date.now(), info: rel ? (() => {
      const setup = rel.assets.find(a => SETUP.test(a.name));
      return {
        latest: rel.tag_name.replace(/^v/i, ''), name: rel.name || rel.tag_name, page: rel.html_url,
        notes: String(rel.body || '').slice(0, 1500), setup: setup.browser_download_url, setupName: setup.name, size: setup.size,
        sums: rel.assets.find(a => a.name === SUMS).browser_download_url,
      };
    })() : null };
  }
  const info = cache.info;
  return info ? Object.assign({}, info, { current, available: newer(current, info.latest) }) : { current, available: false };
}

// Download, verify, start the installer silently and return; the caller quits 80HD right after.
async function install(fetchFn, info, log = () => {}) {
  log(`[80HD] Downloading ${info.setupName}…`);
  const sums = await (await fetchFn(info.sums, { headers: UA })).text();
  const line = sums.split(/\r?\n/).map(l => l.trim().match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/)).find(m => m && path.basename(m[2]) === info.setupName);
  if (!line) throw new Error(`${SUMS} has no line for ${info.setupName}.`);
  const r = await fetchFn(info.setup, { headers: UA });
  if (!r.ok) throw new Error(`Download failed (${r.status})`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (crypto.createHash('sha256').update(buf).digest('hex') !== line[1].toLowerCase()) throw new Error('The download does not match its checksum. Nothing was changed.');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), '80hd-update-')), info.setupName);
  fs.writeFileSync(file, buf);
  log('[80HD] Checksum OK. Installing; 80HD restarts by itself.');
  spawn(file, ['/S', '/UPDATE'], { detached: true, stdio: 'ignore', windowsHide: false }).unref();
}

module.exports = { check, install, REPO };
