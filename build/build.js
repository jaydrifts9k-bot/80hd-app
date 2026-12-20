// Builds the Windows release from this repo: the app folder, the installer and SHA256SUMS.txt.
//   npm install
//   npm run build            (needs NSIS's makensis on PATH for the installer; Windows or Linux)
// The game files (VODKA, VISE, 80HD Mod Menu, Car HUD) must be in game/ first: see game/80HD-README.txt.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { packager } = require('@electron/packager');
const ResEdit = require('resedit');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const pkg = require(path.join(root, 'package.json'));
const [maj, min, pat] = pkg.version.split('.').map(Number);

(async () => {
  if (!fs.existsSync(path.join(root, 'game', 'vodka.exe'))) throw new Error('game/ has no vodka.exe: add the game files first (game/80HD-README.txt).');
  execFileSync(process.execPath, [path.join(root, 'tools', 'bundle-manifest.js')], { stdio: 'inherit' });
  fs.rmSync(dist, { recursive: true, force: true });
  const [out] = await packager({
    dir: root, out: dist, overwrite: true, platform: 'win32', arch: 'x64',
    electronVersion: require('electron/package.json').version,
    name: '80HD', executableName: '80HD', asar: true,
    ignore: [/^\/native\/.*\.c$/, /^\/build-icon\.ico$/, /^\/(game|tools|build|installer|dist|node_modules|\.git)(\/|$)/, /^\/README\.md$/, /^\/\.gitignore$/],
    extraResource: ['native', 'LICENSE', 'core', 'game'].map(f => path.join(root, f)),
    win32metadata: { CompanyName: 'EightyHD', ProductName: '80HD', FileDescription: '80HD Launcher' },
  });
  fs.rmSync(path.join(out, 'resources', 'native', '80hd-run.c'), { force: true });

  // Icon and version on 80HD.exe (no Wine needed).
  const exe = path.join(out, '80HD.exe');
  const e = ResEdit.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(e);
  const ico = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(root, 'build-icon.ico')));
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, groups.length ? groups[0].id : 1, groups.length ? groups[0].lang : 1033, ico.icons.map(i => i.data));
  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
  vi.setStringValues({ lang: 1033, codepage: 1200 }, { ProductName: '80HD', FileDescription: '80HD Launcher', CompanyName: 'EightyHD', OriginalFilename: '80HD.exe', InternalName: '80HD', LegalCopyright: 'EightyHD, GPL-3.0-or-later' });
  vi.setFileVersion(maj, min, pat, 0, 1033); vi.setProductVersion(maj, min, pat, 0, 1033);
  vi.outputToResourceEntries(res.entries);
  res.outputResource(e);
  fs.writeFileSync(exe, Buffer.from(e.generate()));

  const setup = path.join(dist, `80HD-Setup-${pkg.version}.exe`);
  execFileSync('makensis', ['-V2', `-DVERSION=${pkg.version}`, `-DSRC=${out}`, `-DOUT=${setup}`, `-DICON=${path.join(root, 'build-icon.ico')}`, path.join(root, 'installer', '80HD.nsi')], { stdio: 'inherit' });

  const sum = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  fs.writeFileSync(path.join(dist, 'SHA256SUMS.txt'), `${sum(setup)}  ${path.basename(setup)}\n`);
  console.log('Built', setup);
})().catch(e => { console.error(e.message || e); process.exit(1); });
