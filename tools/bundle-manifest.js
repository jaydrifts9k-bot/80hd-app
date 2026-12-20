// Writes game\80hd-bundle.json: every bundled file with its SHA-256, and an id that changes when any file does.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..', 'game');
const files = {};
(function walk(d, rel) {
  for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) walk(path.join(d, e.name), r);
    else if (r !== '80hd-bundle.json') files[r] = crypto.createHash('sha256').update(fs.readFileSync(path.join(d, e.name))).digest('hex');
  }
})(root, '');
const vodka = (fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').match(/^## ([0-9][^\s]*) - /m) || [])[1];
const vise = JSON.parse(fs.readFileSync(path.join(root, 'vise-bundle.json'), 'utf8')).version;
const all = crypto.createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 10);
const out = { id: `vodka-${vodka}+vise-${vise}+${all}`, vodka, vise, files };
fs.writeFileSync(path.join(root, '80hd-bundle.json'), JSON.stringify(out, null, 1));
console.log(out.id, Object.keys(files).length, 'files');
