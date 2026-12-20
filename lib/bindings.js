// bindings.ini (VODKA's mouse and keyboard settings). Field names and defaults from VODKA 0.8.1
// launcher/src/pages/settings/bindings.ts and src-tauri/src/bindings.rs (GPL-3.0-or-later).
// 80HD edits the file in place: it changes only the lines it is told to and keeps the rest.
const fs = require('fs');
const path = require('path');

const FIELDS = {
  sensitivity: ['Sensitivity', 'number', 0.135], nativeAim: ['NativeAim', 'bool', true], aimSensitivity: ['AimSensitivity', 'number', 0.0015],
  invertY: ['InvertY', 'bool', false], menuMouse: ['MenuMouse', 'bool', true], prompts: ['Prompts', 'text', 'auto'],
  keyboardDriving: ['KeyboardDriving', 'bool', true], vehicleAutoCenter: ['VehicleAutoCenter', 'text', 'auto'],
  nativeActions: ['NativeActions', 'bool', true], autoPadLayout: ['AutoPadLayout', 'bool', true],
  wheelWeaponSwitch: ['WheelWeaponSwitch', 'bool', true], sprintMode: ['SprintMode', 'text', 'tap'],
};
const DEFAULT_KEYS = {
  MoveUp: ['W'], MoveDown: ['S'], MoveLeft: ['A'], MoveRight: ['D'], Sprint: [],
  RT: ['Mouse1'], LT: ['Mouse2'], A: ['Shift', 'Enter'], B: ['R', 'Backspace'],
  X: ['Space', 'X'], Y: ['F'], LB: ['Tab'], RB: ['Q', 'Mouse5'], LS: ['Ctrl'], RS: ['C', 'Mouse3'],
  Menu: ['Esc'], View: ['V'], DpadUp: ['Up'], DpadDown: ['Down'], DpadLeft: ['Left'], DpadRight: ['E', 'Right'],
  Headlights: ['H'], QuickThrow: ['G'], SwitchShoulder: ['X'], Dive: ['Ctrl'], VehicleAim: ['Mouse2'],
  Horn: ['N'], Handbrake: ['Space'], AircraftYawLeft: ['Q'], AircraftYawRight: ['E'],
  AircraftPitchForward: ['Shift'], AircraftPitchBack: ['Ctrl'], AircraftGear: ['G'], Focus: ['CapsLock', 'Mouse4'],
  RightStickMouse: ['Alt'], LookUp: ['I'], LookDown: ['K'], LookLeft: ['J'], LookRight: ['L'],
};

// Where VODKA looks for it: a configured file, else the game folder's bindings.ini.
function resolve(gameDir, configured) {
  if (configured) return configured;
  return gameDir ? path.join(gameDir, 'bindings.ini') : '';
}
function read(file) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch {}
  const out = { exists: !!text, file, keys: {} };
  for (const [k, [, , def]] of Object.entries(FIELDS)) out[k] = def;
  for (const [k, v] of Object.entries(DEFAULT_KEYS)) out.keys[k] = [...v];
  const lower = Object.fromEntries(Object.entries(FIELDS).map(([k, f]) => [f[0].toLowerCase(), k]));
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#') || t.startsWith(';')) continue;
    const i = t.indexOf('=');
    if (i < 0) continue;
    const name = t.slice(0, i).trim(), value = t.slice(i + 1).trim();
    const field = lower[name.toLowerCase()];
    if (field) {
      const type = FIELDS[field][1];
      out[field] = type === 'bool' ? /^(1|on|true|yes)$/i.test(value) : type === 'number' ? Number(value) : value.toLowerCase();
    } else if (Object.hasOwn(DEFAULT_KEYS, name)) {
      out.keys[name] = /^none$/i.test(value) || !value ? [] : value.split(',').map(s => s.trim()).filter(Boolean);
    }
  }
  return out;
}
function format(field, value) {
  const type = FIELDS[field][1];
  return type === 'bool' ? (value ? '1' : '0') : String(value);
}
// changes: { fieldName: value } and/or { keys: { Action: [..] } }
function update(file, changes) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch {}
  const nl = text.includes('\r\n') || !text ? '\r\n' : '\n';
  const lines = text ? text.replace(/\r?\n$/, '').split(/\r?\n/) : ['# Edit while the game is closed, or live via F10 -> Controls.'];
  const set = (name, value) => {
    const re = new RegExp('^\\s*' + name + '\\s*=', 'i');
    const i = lines.findIndex(l => re.test(l));
    const line = `${name} = ${value}`;
    if (i >= 0) lines[i] = line; else lines.push(line);
  };
  for (const [k, v] of Object.entries(changes)) {
    if (k === 'keys') for (const [action, list] of Object.entries(v)) {
      if (!Object.hasOwn(DEFAULT_KEYS, action)) continue;
      set(action, list.length ? list.join(', ') : 'none');
    } else if (FIELDS[k]) set(FIELDS[k][0], format(k, v));
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.join(nl) + nl);
  return read(file);
}
module.exports = { FIELDS, DEFAULT_KEYS, resolve, read, update };
