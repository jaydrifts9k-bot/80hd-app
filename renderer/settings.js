/* 80HD Launcher - Settings page (GPL-3.0-or-later)
   Layout, groups, copy, presets and the PS5 Pro detail list follow VODKA 0.8.1's launcher
   (launcher/src/pages/settings/*, graphics-presets.ts, vram-fit.ts, controls.ts; skuza and contributors). */
/* global window, document, VRAM */
(function () {
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const api = (n, ...a) => window.hd.call(n, ...a);
  const toast = (m, bad) => window.hdToast(m, bad);

  let SS = null;               // settings state from main
  let defs = new Map();
  let lf = new Map();          // launch field meta
  let tab = 'graphics';
  let search = '';
  let changedOnly = false;
  let focusKey = null;
  let vramOpen = false;
  let presetUndo = null;       // { launch, settings } for the last preset / console change
  let trimUndo = null;
  let capture = null;          // { action, index } while waiting for a key
  let busy = false;

  const TABS = [['graphics', 'Graphics'], ['display', 'Display'], ['controls', 'Controls'], ['game', 'Game'], ['launcher', 'Launcher'], ['advanced', 'Advanced']];
  const GROUPS = {
    graphics: [
      ['Preset', ['preset', 'console']],
      ['Image quality', ['upscaler', 'upscaler_mode', 'upscaler_sharpener', 'upscaler_sharpening', 'ray_reconstruction']],
      ['Frame generation', ['frame_generation', 'frame_generator', 'useMfgUnlocker']],
      ['Input delay', ['reflex', 'frame_warp']],
      ['Detail', ['texture_detail', 'draw_scale', 'crowd_density', 'traffic_density']],
      ['Effects', ['motion_blur', 'depth_of_field', 'vignette', 'aim_vignette', 'dark_edges', 'heat_haze']],
      ['Experimental', ['neural_rendering', 'neural_rendering_scale']],
    ],
    display: [
      ['Screen', ['display_mode', 'resolution', 'ultrawide', 'vsync', 'frame_rate']],
      ['Brightness and HDR', ['gamma', 'hdr', 'hdr_peak_brightness', 'hdr_paper_white', 'hdr_black_level', 'hdr_brightness']],
      ['Overlays', ['perfOverlay', 'panel_scale', 'perf_alerts', 'hidePipelineBanner']],
    ],
    controls: [
      ['Mouse', ['nativeAim', 'aimSensitivity', 'sensitivity', 'invertY', 'menuMouse', 'wheelWeaponSwitch']],
      ['Keyboard', ['prompts', 'nativeActions', 'autoPadLayout', 'keyboardDriving', 'vehicleAutoCenter', 'sprintMode']],
      ['Controller', ['dsInput', 'dsTriggers', 'dsTriggerStrength', 'dsHaptics', 'dsLightbar', 'left_stick_sensitivity', 'left_stick_curve', 'right_stick_sensitivity', 'right_stick_curve']],
      ['Key bindings', ['keybinds']],
    ],
    game: [
      ['General', ['gameLanguage', 'skipIntro']],
      ['Camera', ['first_person', 'first_person_fov']],
      ['Fixes', ['weatherFix', 'rainFix', 'rain_fix']],
      ['Owned content', ['ultimateEdition', 'viceCityPack']],
    ],
    launcher: [
      ['Appearance', ['theme', 'bgPhotos', 'bgInterval', 'bgZoom']],
      ['80HD F9 panel', ['eightyCore', 'useEightyCore']],
      ['Behavior', ['autoMinimize', 'autoRuntimes', 'version']],
      ['Folders', ['gameDir', 'builtinCore', 'vodkaExe', 'dataDir', 'cacheDir', 'bindings', 'eightyDir']],
    ],
    advanced: [
      ['Rendering', ['dlssPreset', 'dlssInt8', 'frame_warp_reach', 'scaling_mode', 'taa', 'motion_blur_scale', 'motion_blur_limit']],
      ['Performance', ['asyncCompute', 'subrenderWorkers', 'prepareMode', 'lazyPipelines', 'gpuCrashDiagnostics']],
      ['Memory', ['cardBudget', 'streamBudget', 'keptMipsMb', 'mipBias', 'dstorageCacheGb']],
      ['Presentation', ['allowTearing', 'sync_interval']],
      ['Overrides', ['mfgUnlocker', 'shaderReplace', 'driverProfile']],
      ['Engine overrides', ['@experimental']],
    ],
  };
  const PERCENT = new Set(['draw_scale', 'crowd_density', 'traffic_density', 'panel_scale', 'left_stick_sensitivity', 'right_stick_sensitivity']);
  const HDR = ['hdr_peak_brightness', 'hdr_black_level', 'hdr_brightness', 'hdr_paper_white'];
  const PATHS = {
    gameDir: ['Game', 'The folder with game_scarlett_master.exe.', 'folder'],
    vodkaExe: ['VODKA core', 'vodka.exe of your VODKA build.', 'exe'],
    dataDir: ['Saves and settings', 'Saves and settings.ini (shared with the VODKA launcher and F10).', 'folder'],
    cacheDir: ['Shader cache', 'Compiled shaders. Keep it on a fast SSD.', 'folder'],
    bindings: ['Key bindings file', 'Optional. Leave empty to use bindings.ini in the game folder.', 'ini'],
    shaderReplace: ['Shader replacements folder', 'Leave empty to use shader-replace next to vodka.exe.', 'folder'],
    eightyDir: ['80HD project', 'Your 80HD folder (80HD Studio, chain converter).', 'folder'],
  };
  const BINDING_ROWS = {
    nativeAim: 'toggle', aimSensitivity: 'number', sensitivity: 'number', invertY: 'toggle', menuMouse: 'toggle', wheelWeaponSwitch: 'toggle',
    prompts: 'promptStyleOptions', nativeActions: 'toggle', autoPadLayout: 'toggle', keyboardDriving: 'toggle',
    vehicleAutoCenter: 'autoCenterOptions', sprintMode: 'sprintModeOptions',
  };
  const SINGLE = ['Headlights', 'QuickThrow', 'SwitchShoulder', 'Dive', 'VehicleAim', 'Horn', 'Handbrake', 'AircraftYawLeft', 'AircraftYawRight', 'AircraftGear', 'RightStickMouse'];

  // ------------------------------------------------------------ PS5 Pro and presets (graphics-presets.ts)
  const proDetail = {
    bvh_quality: 'ultra', rt_directional_shadows: 'low', rt_lod_light_shadows: 'on', rt_dynamic_shadows: 'on',
    global_illumination_quality: 'high', reflection_quality: 'high', mirror_quality: 'high', directional_shadow_quality: 'high',
    local_shadow_quality: 'high', shadow_soft_shadows: 'high', directional_screen_space_shadow_quality: '2', lighting_quality: 'high',
    particle_quality: 'high', subsurface_scatter_quality: 'high', tessellation: 'high', texture_quality: 'high', volumetrics_quality: 'medium',
    water_quality: 'high', async_compute_enabled: 'on', damage_models_enabled: 'on', decal_quality: 'high', decoration_resolution_shift: '0',
    deepsurface_quality: 'high', fur_display_quality: 'high', hair_gpu_memory_budget: 'high', hair_simulation_quality: 'high',
    texture_streaming_quality: 'medium', ped_max_texture_quality: 'high', ped_prop_max_texture_quality: 'high', pom_quality: 'high',
    shadow_alpha_shadow_quality: 'high', shadow_alpha_tinted_shadows: 'on', shadow_grass_shadows: 'high', shadow_long_shadows: 'on',
    shadow_particle_shadows: 'on', tree_tessellation_enabled: 'off', vehicle_max_texture_quality: 'ultra', vehicle_hd_count: '2',
    volumetrics_lighting_quality: 'medium', volumetrics_raymarch_resolution_unclamped: 'on', water_lighting_quality: 'high',
    water_simulation_quality: 'high', water_surface_wave_sim_quality: 'high', weapon_max_texture_quality: 'medium', map_msaa: 'on',
    vrs_enabled: 'on', timecycle_quality: 'medium',
  };
  const PRESETS = [
    { id: 'max-fps', label: 'Max FPS', mode: 'performance', draw: '50%', density: '40%', hint: 'Highest FPS for 8 GB GPUs. Softer image.' },
    { id: 'performance', label: 'Performance', mode: 'balanced', draw: '70%', density: '50%', hint: 'Smooth FPS with clean visuals.' },
    { id: 'balanced', label: 'Balanced', mode: 'quality', draw: '80%', density: '75%', hint: 'Best mix of sharpness and FPS.' },
    { id: 'quality', label: 'Quality', mode: 'quality', draw: '100%', density: '100%', hint: 'Full draw distance, crowds, and sharp upscaling.' },
  ];
  const hw = () => SS.hardware || {};
  const nvidia = () => hw().vendorId === 0x10de || ['turing', 'ampere', 'ada', 'blackwell'].includes(hw().arch);
  const sv = key => (Object.hasOwn(SS.values, key) ? SS.values[key] : 'default');
  function activeConsole() {
    if (SS.launch.console !== 'series-x') return 'series-s';
    const e = Object.entries(proDetail);
    return e.filter(([k, v]) => sv(k) === v).length > e.length / 2 ? 'ps5-pro' : 'series-x';
  }
  function consoleEdit(id) {
    const pro = id === 'ps5-pro';
    if (!pro && activeConsole() !== 'ps5-pro') return { launch: { console: id }, settings: {} };
    const nv = nvidia();
    const dlss = nv && ['default', 'dlss'].includes(sv('upscaler'));
    const settings = Object.assign({}, proDetail, { ray_reconstruction: nv ? 'on' : 'default', reflex: nv ? 'boost' : 'default' });
    if (!pro) for (const [k, v] of Object.entries(settings)) {
      if (sv(k) !== v) delete settings[k]; else settings[k] = k === 'reflex' && dlss ? 'on' : 'default';
    }
    return { launch: { console: pro ? 'series-x' : id }, settings };
  }
  function frameGenProvider(arch, int8, multiplier, generator = 'dlss') {
    if (!['default', 'dlss'].includes(generator) || !['2x', '3x', '4x'].includes(multiplier)) return 'none';
    if (arch === 'blackwell') return 'native';
    if (arch === 'ada') return multiplier === '2x' ? 'native' : 'unlocker';
    if (arch === 'ampere' || arch === 'turing') return int8 ? 'int8' : 'unlocker';
    return 'none';
  }
  function smartFrameGeneration() {
    const provider = nvidia() ? frameGenProvider(hw().arch, SS.launch.dlssInt8 !== 'off', '2x', 'dlss') : 'none';
    const { streamline, mfg } = SS.runtimeReady || {};
    const unlock = provider === 'unlocker' && streamline && mfg && sv('neural_rendering') !== 'on';
    const dlss = streamline && (provider === 'native' || provider === 'int8' || unlock);
    return { launch: { useMfgUnlocker: !!unlock }, settings: { frame_generator: dlss ? 'dlss' : 'fsr', frame_generation: '2x' } };
  }
  function graphicsPresets() {
    const fg = smartFrameGeneration();
    return PRESETS.map(p => ({ ...p, launch: fg.launch, settings: Object.assign({}, fg.settings, {
      upscaler: nvidia() ? 'dlss' : 'fsr', upscaler_mode: p.mode, texture_detail: p.id === 'max-fps' ? '1 level down' : 'full',
      draw_scale: p.draw, lod_scale: 'default', crowd_density: p.density, traffic_density: p.density,
    }) }));
  }
  const matchesPreset = p => Object.entries(p.settings).every(([k, v]) => k === 'frame_generation' || k === 'frame_generator' || sv(k) === v);
  function undoFor(edit) {
    return { launch: Object.fromEntries(Object.keys(edit.launch).map(k => [k, SS.launch[k]])), settings: Object.fromEntries(Object.keys(edit.settings).map(k => [k, sv(k)])) };
  }
  async function applyEdit(edit, msg) {
    await set({ values: edit.settings, launch: edit.launch }, msg);
  }

  // ------------------------------------------------------------ state + writes
  async function set(change, msg) {
    if (busy) return;
    busy = true;
    try {
      SS = await api('settings:set', change);
      render();
      window.hdRefreshState && window.hdRefreshState();
      if (msg) toast(msg);
    } catch (e) { toast(e.message, true); } finally { busy = false; }
  }
  async function load() {
    try { SS = await api('settings:state'); } catch (e) { toast(e.message, true); return; }
    defs = new Map(SS.definitions.map(d => [d.key, d]));
    lf = new Map(SS.ui.launchFields.map(f => [f.key, f]));
    render();
  }

  // ------------------------------------------------------------ labels / values
  const copyOf = key => SS.ui.settingCopy[key] || {};
  function labelOf(key) {
    if (key === 'preset') return 'Quality preset';
    if (key === 'console') return 'Console quality';
    if (PATHS[key]) return PATHS[key][0];
    if (key === 'autoMinimize') return 'Minimize 80HD while playing';
    const c = copyOf(key); if (c.label) return c.label;
    if (defs.has(key)) return defs.get(key).label;
    if (lf.has(key)) return lf.get(key).label;
    if (key === 'theme') return 'Theme';
    if (key === 'bgPhotos') return 'Background photos';
    if (key === 'eightyCore') return '80HD core';
    if (key === 'builtinCore') return 'Use 80HD\'s own VODKA';
    if (key === 'useEightyCore') return 'Use the 80HD core';
    if (key === 'bgInterval') return 'Change photo every';
    if (key === 'bgZoom') return 'Slow zoom';
    if (key === 'version') return 'Version';
    if (key === 'driverProfile') return 'NVIDIA driver profile';
    return key;
  }
  function descOf(key) {
    const c = copyOf(key);
    const d = defs.get(key);
    if (d && d.page === 'untested') return (SS.ui.settingCopy.experimental || {}).description + ' ' + d.about;
    if (c.description) return c.description;
    if (d) return d.about;
    if (lf.has(key)) return lf.get(key).description;
    if (PATHS[key]) return PATHS[key][1];
    if (key === 'theme') return '80HD\'s colors. The in-game F9 and F10 overlays use the same accent.';
    if (key === 'builtinCore') {
      const b = SS.builtin;
      const imp = b.imported ? ` Your runtimes, settings and own mods were brought over from ${b.imported.from} on first start; that folder is not changed.` : '';
      return `80HD comes with VODKA ${SS.vodkaVersion || ''} (vodka.exe, from the official release), VISE, the 80HD Mod Menu and the Car HUD, installed in ${b.root}. Updates to 80HD update these files but keep your settings and anything you changed.${imp} Off uses the vodka.exe you choose below, such as a separate VODKA install.`;
    }
    if (key === 'eightyCore') return 'VODKA built from its own source with one change: when 80HD starts the game, F9 shows the 80HD panel (small, full, hidden) with real FPS and frame generation numbers. It sits next to vodka.exe as vodka-80hd.exe; vodka.exe and the VODKA launcher are not changed. Build it once per VODKA version: a PowerShell window opens, checks for Git, Rust and Visual Studio Build Tools (and can install them), then builds. It has no PGO profile like official builds, so FPS can be a little lower: compare with the switch below.';
    if (key === 'useEightyCore') return 'Off starts the stock vodka.exe, with VODKA\'s own F9 panel.';
    if (key === 'bgPhotos') return 'Drop .jpg, .png or .webp photos into this folder and they show on the home page. Wide 16:9 pictures look best. Changes show up right away.';
    if (key === 'bgInterval') return 'How long each background photo stays before it fades to the next one.';
    if (key === 'bgZoom') return 'The home page photo slowly zooms in a little and back out.';
    return '';
  }
  const choiceLabel = (key, v) => {
    if (v === 'default') {
      const d = defs.get(key);
      if (key === 'upscaler_mode') return 'Auto';
      if (key === 'upscaler' || key === 'frame_generator') return 'Auto';
      return d && d.layerDefault ? `Default (${d.layerDefault})` : 'Game default';
    }
    if (key === 'upscaler') return { off: 'TAAU', dlss: 'DLSS', fsr: 'FSR', xess: 'XeSS' }[v] || v;
    if (key === 'frame_generator') return { dlss: 'DLSS', fsr: 'FSR', xess: 'XeSS' }[v] || v;
    if (key === 'upscaler_mode' && v === 'native') return 'Native (DLAA)';
    if (key === 'upscaler_sharpener') return v.toUpperCase();
    return v.charAt(0).toUpperCase() + v.slice(1);
  };
  function isChanged(key) {
    if (key === 'resolution') return SS.launch.resolution !== 'default';
    if (defs.has(key)) return sv(key) !== 'default';
    if (key === 'console') return SS.launch.console !== SS.launchDefaults.console || activeConsole() === 'ps5-pro';
    if (Object.hasOwn(SS.launchDefaults, key)) return JSON.stringify(SS.launch[key] ?? null) !== JSON.stringify(SS.launchDefaults[key] ?? null);
    if (BINDING_ROWS[key] && SS.bindings) return SS.bindings[key] !== SS.bindingDefaults[key];
    if (key === 'theme') return SS.theme !== '80hd';
    if (key === 'bgInterval') return SS.bg.interval !== 20;
    if (key === 'useEightyCore') return !SS.core.use;
    if (key === 'builtinCore') return !SS.builtin.use;
    if (key === 'bgZoom') return !SS.bg.zoom;
    if (key === 'bindings' || key === 'shaderReplace') return !!SS.paths[key];
    return false;
  }
  function resetKey(key) {
    if (key === 'resolution') return { launch: { resolution: 'default' } };
    if (defs.has(key)) return { values: { [key]: 'default' } };
    if (key === 'console') return consoleEdit(SS.launchDefaults.console);
    if (Object.hasOwn(SS.launchDefaults, key)) return { launch: { [key]: SS.launchDefaults[key] } };
    if (BINDING_ROWS[key]) return { bindings: { [key]: SS.bindingDefaults[key] } };
    if (key === 'theme') return { theme: '80hd' };
    if (key === 'bgInterval') return { bg: { interval: 20 } };
    if (key === 'useEightyCore') return { useEightyCore: true };
    if (key === 'builtinCore') return { useBuiltinCore: true };
    if (key === 'bgZoom') return { bg: { zoom: true } };
    return null;
  }

  // ------------------------------------------------------------ rows
  function stepper(key, values, current, labels) {
    const i = Math.max(0, values.indexOf(current));
    const lab = labels ? labels[i] : choiceLabel(key, values[i]);
    const dots = values.length <= 12 ? `<div class="dots">${values.map((_, j) => `<i class="${j === i ? 'on' : ''}"></i>`).join('')}</div>` : '';
    return `<div class="stepper" data-step="${esc(key)}">
      <button class="sp" data-dir="-1" ${i === 0 ? 'disabled' : ''}>‹</button>
      <div class="sv"><span>${esc(lab)}</span>${dots}</div>
      <button class="sp" data-dir="1" ${i === values.length - 1 ? 'disabled' : ''}>›</button></div>`;
  }
  function seg(key, options, current) {
    return `<div class="seg" data-seg="${esc(key)}">${options.map(([v, l]) => `<button data-v="${esc(v)}" class="${v === current ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>`;
  }
  function control(key) {
    const d = defs.get(key);
    if (key === 'preset') {
      const ps = graphicsPresets();
      const active = ps.find(matchesPreset);
      return `<div class="preset-wrap">${seg('preset', ps.map(p => [p.id, p.label]).concat(active ? [] : [['custom', 'Custom']]), active ? active.id : 'custom')}
        ${presetUndo ? '<button class="link-btn" data-undo-preset>Undo</button>' : ''}</div>`;
    }
    if (key === 'console') {
      const low = SS.hardware && SS.hardware.vramBytes && SS.hardware.vramBytes < 11.5 * 2 ** 30;
      return seg('console', [['series-s', 'Series S'], ['series-x', 'Series X'], ['ps5-pro', low ? 'PS5 Pro ⚠' : 'PS5 Pro']], activeConsole());
    }
    if (key === 'resolution') {
      const f = { choices: [['default', 'Auto'], ...VRAM.resolutionChoices.map(r => [r, r.replace('x', '×')])] };
      return stepper('resolution', f.choices.map(c => c[0]), SS.launch.resolution, f.choices.map(c => c[1]));
    }
    if (d) {
      const cur = sv(key);
      if (d.choices.length === 2 && d.choices[0] === 'off' && d.choices[1] === 'on' && d.layerDefault) {
        const eff = cur === 'default' ? d.layerDefault : cur;
        return `<input type="checkbox" class="sw" data-def-toggle="${esc(key)}" ${eff === 'on' ? 'checked' : ''}>`;
      }
      if (PERCENT.has(key)) {
        const eff = cur === 'default' ? (d.layerDefault || '100%') : cur;
        const i = Math.max(0, d.choices.indexOf(eff));
        return `<div class="slider-wrap"><input type="range" data-def-range="${esc(key)}" min="0" max="${d.choices.length - 1}" step="1" value="${i}"><b>${esc(eff)}</b></div>`;
      }
      return stepper(key, ['default', ...d.choices], cur);
    }
    if (lf.has(key)) {
      const f = lf.get(key);
      const v = SS.launch[key];
      if (f.control === 'toggle') return `<input type="checkbox" class="sw" data-launch-toggle="${esc(key)}" ${v ? 'checked' : ''}>`;
      if (f.control === 'select' || f.control === 'segmented') {
        const vals = f.choices.map(c => c[0]);
        return stepper(key, vals, String(v), f.choices.map(c => c[1]));
      }
      if (f.control === 'integer' || f.control === 'decimal') {
        return `<div class="num-wrap"><input class="num" data-launch-num="${esc(key)}" data-kind="${f.control}" placeholder="${esc(f.placeholder || '')}" value="${v == null ? '' : esc(v)}">${f.unit ? `<span>${esc(f.unit)}</span>` : ''}</div>`;
      }
      if (f.control === 'dll') return `<div class="path-wrap"><input data-launch-path="${esc(key)}" value="${esc(v || '')}" placeholder="Built-in" spellcheck="false"><button class="btn" data-browse-launch="${esc(key)}">Browse</button></div>`;
    }
    if (key === 'resolution') {
      const f = { choices: [['default', 'Auto'], ...VRAM.resolutionChoices.map(r => [r, r.replace('x', '×')])] };
      return stepper('resolution', f.choices.map(c => c[0]), SS.launch.resolution, f.choices.map(c => c[1]));
    }
    if (key === 'gameLanguage' && lf.has(key)) return '';
    if (BINDING_ROWS[key]) {
      const b = SS.bindings || SS.bindingDefaults;
      const kind = BINDING_ROWS[key];
      if (kind === 'toggle') return `<input type="checkbox" class="sw" data-bind-toggle="${esc(key)}" ${b[key] ? 'checked' : ''}>`;
      if (kind === 'number') return `<div class="num-wrap"><input class="num" data-bind-num="${esc(key)}" value="${esc(b[key])}"></div>`;
      const opts = SS.ui[kind].map(o => [o.value, o.label]);
      return seg('bind:' + key, opts, b[key]);
    }
    if (key === 'theme') return `<div class="theme-dots">${Object.entries(SS.themes).map(([id, t]) => `<button data-theme="${id}" title="${esc(t.name)}" class="${SS.theme === id ? 'on' : ''}" style="--c:${t.accent}"><i></i>${esc(t.name)}</button>`).join('')}</div>`;
    if (key === 'eightyCore') {
      const c = SS.core;
      const status = !c.built ? 'Not built' : c.matches ? `Built for VODKA ${esc(c.version)}` : `Built for VODKA ${esc(c.version || '?')}, you have ${esc(c.vodka || '?')}: rebuild`;
      return `<span class="${c.built && c.matches ? '' : 'muted'}" style="${c.built && !c.matches ? 'color:var(--warn)' : ''}">${status}</span><button class="btn ${c.built && c.matches ? '' : 'primary'}" data-core-build style="margin-left:12px">${c.built ? 'Rebuild' : 'Build'}</button>`;
    }
    if (key === 'builtinCore') return `${SS.builtin.use && !SS.builtin.ok ? `<span style="color:var(--warn);margin-right:12px">${esc(SS.builtin.error || 'Not installed')}</span>` : ''}<input type="checkbox" class="sw" data-builtin-use ${SS.builtin.use ? 'checked' : ''}>`;
    if (key === 'useEightyCore') return `<input type="checkbox" class="sw" data-core-use ${SS.core.use ? 'checked' : ''}>`;
    if (key === 'bgPhotos') return `<span class="muted">${SS.bg.photos.length} photo${SS.bg.photos.length === 1 ? '' : 's'}</span><button class="btn" data-bg-open style="margin-left:12px">Open folder</button>`;
    if (key === 'bgInterval') { const v = [0, 10, 20, 30, 60, 120, 300]; return stepper('bgInterval', v.map(String), String(SS.bg.interval), v.map(x => (x ? (x < 60 ? x + ' seconds' : x / 60 + (x === 60 ? ' minute' : ' minutes')) : 'Never'))); }
    if (key === 'bgZoom') return `<input type="checkbox" class="sw" data-bg-zoom ${SS.bg.zoom ? 'checked' : ''}>`;
    if (key === 'version') return `<span class="muted">80HD ${esc(SS.appVersion)} · VODKA core ${esc(SS.vodkaVersion || '?')}</span>`;
    if (PATHS[key]) return `<div class="path-wrap"><input data-path="${esc(key)}" value="${esc(SS.paths[key] || '')}" spellcheck="false"><button class="btn" data-browse-path="${esc(key)}">Browse</button></div>`;
    if (key === 'driverProfile') return `<button class="btn" data-nvprofile ${nvidia() ? '' : 'disabled'}>Apply</button>`;
    return '';
  }
  function dimmed(key) {
    if (HDR.includes(key)) return sv('hdr') !== 'on';
    if (key === 'neural_rendering_scale') return sv('neural_rendering') !== 'on';
    if (key === 'frame_warp_reach') return sv('frame_warp') !== 'on';
    if (key === 'first_person_fov') return sv('first_person') !== 'on';
    if (key === 'aimSensitivity') return SS.bindings && !SS.bindings.nativeAim;
    if (['upscaler_mode', 'upscaler_sharpening', 'upscaler_sharpener', 'ray_reconstruction'].includes(key)) return sv('upscaler') === 'off';
    if (['dlssPreset', 'dlssInt8', 'ray_reconstruction', 'reflex', 'useMfgUnlocker', 'mfgUnlocker'].includes(key)) return !nvidia();
    return false;
  }
  function badge(key) {
    const t = copyOf(key).tag;
    const d = defs.get(key);
    const start = d && d.when === 'start' ? '<span class="tagc">Restart</span>' : '';
    return (t ? `<span class="tagc">${esc(t)}</span>` : '') + start;
  }
  function row(key) {
    if (key === 'gameLanguage') {
      const f = lf.get('gameLanguage');
      return rowWrap(key, stepper('gameLanguage', f.choices.map(c => c[0]), SS.launch.gameLanguage, f.choices.map(c => c[1])));
    }
    if (key === 'keybinds') return keybindsBlock();
    if (key === '@experimental') return experimentalBlock();
    return rowWrap(key, control(key));
  }
  function rowWrap(key, ctl) {
    if (!ctl && ctl !== '') return '';
    return `<div class="srow ${focusKey === key ? 'focused' : ''} ${dimmed(key) ? 'dim' : ''}" data-row="${esc(key)}">
      <div class="sl">${esc(labelOf(key))}${isChanged(key) ? '<span class="cdot" title="Changed"></span>' : ''}${badge(key)}</div>
      <div class="sc">${ctl}</div></div>`;
  }
  function experimentalBlock() {
    const keys = SS.definitions.filter(d => d.page === 'untested').map(d => d.key);
    const changed = keys.filter(isChanged).length;
    return `<details class="exp" ${changed || search ? 'open' : ''}><summary>${keys.length} engine settings never tested on PC${changed ? ` · ${changed} changed` : ''}</summary>
      ${keys.filter(visible).map(k => rowWrap(k, control(k))).join('')}</details>`;
  }
  function tokenLabel(t) { return ({ Mouse1: 'LMB', Mouse2: 'RMB', Mouse3: 'MMB', Mouse4: 'MB4', Mouse5: 'MB5', WheelUp: 'Wheel ↑', WheelDown: 'Wheel ↓' })[t] || t; }
  function keybindsBlock() {
    if (!SS.bindings) return '<div class="mod-note">bindings.ini was not found. Set the game folder under Launcher → Folders.</div>';
    const keys = SS.bindings.keys;
    return SS.ui.keybindGroups.map(g => `<div class="kb-group"><div class="kb-title">${esc(g.title)}</div>
      ${g.actions.filter(a => visible(a.key)).map(a => {
        const list = keys[a.key] || [];
        const changed = JSON.stringify(list) !== JSON.stringify(SS.defaultKeys[a.key] || []);
        const cap = capture && capture.action === a.key;
        return `<div class="srow kb ${focusKey === a.key ? 'focused' : ''}" data-row="${esc(a.key)}" data-kb="${esc(a.key)}">
          <div class="sl">${esc(a.label)} <span class="muted small">${esc(a.pad)}</span>${changed ? '<span class="cdot"></span>' : ''}</div>
          <div class="sc kb-keys">${list.map((t, i) => `<span class="kchip">${esc(tokenLabel(t))}<button data-kb-del="${esc(a.key)}" data-i="${i}">×</button></span>`).join('')}
          ${cap ? '<span class="kchip cap">Press a key…</span>' : (!SINGLE.includes(a.key) || !list.length ? `<button class="kadd" data-kb-add="${esc(a.key)}">+</button>` : `<button class="kadd" data-kb-add="${esc(a.key)}">↺</button>`)}
          </div></div>`;
      }).join('')}</div>`).join('');
  }

  // ------------------------------------------------------------ search / changed filter
  function visible(key) {
    if (changedOnly && !isChanged(key) && key !== 'keybinds' && key !== '@experimental') return false;
    if (!search) return true;
    const q = search.toLowerCase();
    if (key === 'keybinds' || key === '@experimental') return true;
    const kb = SS.ui.keybindGroups.flatMap(g => g.actions).find(a => a.key === key);
    const text = (labelOf(key) + ' ' + descOf(key) + ' ' + key + (kb ? ' ' + kb.label + ' ' + kb.description : '')).toLowerCase();
    return text.includes(q);
  }
  function allKeys(t) { return GROUPS[t].flatMap(([, keys]) => keys); }
  function changedCount(t) {
    let n = 0;
    for (const k of allKeys(t)) {
      if (k === '@experimental') n += SS.definitions.filter(d => d.page === 'untested' && isChanged(d.key)).length;
      else if (k === 'keybinds') n += SS.bindings ? Object.keys(SS.defaultKeys).filter(a => JSON.stringify(SS.bindings.keys[a] || []) !== JSON.stringify(SS.defaultKeys[a])).length : 0;
      else if (k !== 'preset' && isChanged(k)) n++;
    }
    return n;
  }

  // ------------------------------------------------------------ VRAM card
  function fit() {
    if (!SS.hardware || !SS.hardware.vramBytes) return null;
    return VRAM.evaluate(SS.model, SS.hardware, SS.launch, SS.values, SS.observed);
  }
  const n1 = v => v.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  function vramCard() {
    const f = fit();
    if (!f || !f.budget_gb) return '<div class="vcard"><b>VRAM</b><div class="muted small">Graphics card memory unknown.</div></div>';
    const scale = Math.max(f.estimated_gb, f.total_vram_gb, f.budget_gb);
    const unc = f.observed ? 0.15 : 0.3;
    const pro = (f.segments.find(s => s.id === 'proDetail') || {}).gb || 0;
    const parts = f.segments.filter(s => s.id !== 'proDetail').map(s => (s.id === 'console' && pro ? { ...s, gb: s.gb + pro, labelKey: 'PS5 Pro' } : s)).sort((a, b) => b.gb - a.gb);
    const pct = gb => (100 * gb / scale).toFixed(2) + '%';
    const spread = Math.min(unc, scale - f.estimated_gb);
    const last = f.observed;
    const history = last && (last.maxPressureLevel <= 1 && last.overTargetSamples * 100 <= last.totalSamples
      ? `Last run: ${n1(last.peakUsedMb / 1024)} GB peak of ${n1(f.budget_gb)} GB (no memory slowdowns)`
      : `Last run: ${n1(last.peakUsedMb / 1024)} GB peak of ${n1(f.budget_gb)} GB (memory pressure seen)`);
    const reasons = f.verdict === 'fits' ? [['1 level down', '2 levels down'].includes(sv('texture_detail')) ? 'Fits.' : 'Fits. Full texture detail.'] : f.reasons;
    const canTrim = f.verdict === 'over' && f.trim_actions.length > 0;
    return `<div class="vcard ${f.verdict} ${vramOpen ? 'open' : ''}">
      <button class="vhead" data-vram-toggle><b>VRAM</b><span><b>${n1(f.estimated_gb - unc)}–${n1(f.estimated_gb + unc)}</b> of ${n1(f.budget_gb)} GB</span><i class="chev">⌄</i></button>
      <div class="vtrack" style="--limit:${pct(f.budget_gb)}">${parts.map(p => `<i data-seg="${p.id}" style="width:${pct(p.gb)}"></i>`).join('')}${spread > 0 ? `<i class="spread" style="width:${pct(spread)}"></i>` : ''}</div>
      ${last ? `<div class="lastrun">${esc(history)}</div>` : ''}
      <div class="vuses" ${vramOpen ? '' : 'hidden'}>
        ${reasons.map(r => `<p>${esc(r)}</p>`).join('')}
        ${parts.map(p => `<button data-use="${p.id}"><span>${esc(p.labelKey)}</span><bdi>${n1(p.gb)} GB</bdi></button>`).join('')}
      </div>
      ${canTrim || trimUndo ? `<div class="vact">${canTrim ? '<button class="link-btn" data-trim>Trim to fit</button>' : '<span class="muted small">Graphics settings trimmed.</span>'}${trimUndo ? '<button class="link-btn" data-trim-undo>Undo</button>' : ''}</div>` : ''}
    </div>`;
  }
  function lowerTier(f) {
    const presets = graphicsPresets();
    const active = presets.findIndex(matchesPreset);
    const profile = activeConsole();
    if (active < 0 && profile !== 'ps5-pro') return null;
    const edit = { launch: {}, settings: {} };
    const measure = () => VRAM.evaluate(SS.model, SS.hardware, Object.assign({}, SS.launch, edit.launch), Object.assign({}, SS.values, edit.settings), SS.observed);
    let result = f;
    for (const a of f.trim_actions) {
      if (a.key !== 'texture_detail') continue;
      edit.settings.texture_detail = a.value;
      if (measure().verdict !== 'over') return edit;
    }
    delete edit.settings.texture_detail;
    for (const id of profile === 'ps5-pro' ? ['series-x', 'series-s'] : profile === 'series-x' ? ['series-s'] : []) {
      const pe = consoleEdit(id);
      Object.assign(edit.launch, pe.launch); Object.assign(edit.settings, pe.settings);
      result = measure();
      if (result.verdict !== 'over') return edit;
    }
    for (let i = active - 1; i >= 0; i--) {
      for (const [k, v] of Object.entries(presets[i].settings)) if (k !== 'frame_generator' && k !== 'frame_generation') edit.settings[k] = v;
      result = measure();
      if (result.verdict !== 'over') return edit;
    }
    return result.estimated_gb < f.estimated_gb ? edit : null;
  }

  // ------------------------------------------------------------ info panel
  function infoPanel() {
    const key = focusKey;
    if (!key) return '<div class="ipanel muted">Point at a setting to see what it does.</div>';
    const kb = SS.ui.keybindGroups.flatMap(g => g.actions).find(a => a.key === key);
    if (kb) return `<div class="ipanel"><h3>${esc(kb.label)}</h3><p>${esc(kb.description || 'Keyboard and mouse keys for ' + kb.pad + '.')}</p>
      <p class="muted small">Default: ${esc((SS.defaultKeys[key] || []).join(', ') || 'none')}</p>
      <button class="btn" data-kb-reset="${esc(key)}">Reset</button></div>`;
    if (key === 'preset') {
      const ps = graphicsPresets(); const a = ps.find(matchesPreset);
      return `<div class="ipanel"><h3>Quality preset</h3><p>${esc(copyOf('preset').description || '')}</p>${a ? `<p class="muted">${esc(a.hint)}</p>` : '<p class="muted">Custom: your own mix.</p>'}</div>`;
    }
    const c = copyOf(key);
    const d = key === 'resolution' ? null : defs.get(key);
    const level = n => ['No', 'A little', 'Somewhat', 'A lot'][n];
    const rows = [];
    if (c.impact) {
      const raises = ['frame_generation', 'upscaler', 'asyncCompute', 'dlssInt8'], affects = ['upscaler_mode', 'frame_rate', 'subrenderWorkers'], lowersLag = ['reflex', 'frame_warp'];
      const load = Math.max(c.impact.GPU || 0, c.impact.CPU || 0);
      if (load) rows.push(raises.includes(key) ? ['Raises FPS', level(key === 'frame_generation' ? 3 : load)] : [affects.includes(key) ? 'Affects FPS' : 'Lowers FPS', level(load)]);
      if (c.impact.Latency) rows.push([lowersLag.includes(key) ? 'Lowers input delay' : 'Adds input delay', level(c.impact.Latency)]);
      if (c.impact.VRAM) {
        const f = fit(); const seg = f && f.segments.find(s => s.id === key);
        rows.push(['Uses VRAM', seg ? n1(seg.gb) + ' GB' : level(c.impact.VRAM)]);
      }
    }
    let extra = '';
    if (key === 'upscaler_mode' || key === 'upscaler') {
      const dim = VRAM.renderDimensions(SS.launch.console, SS.launch.resolution, sv('upscaler_mode'), sv('upscaler'), nvidia(), SS.hardware, SS.launch.ultrawide);
      if (dim) extra += `<p class="muted">Renders at ${esc(dim)}.</p>`;
    }
    if (d && d.when === 'start') extra += `<p class="warn-note">Takes effect at the next start: ${esc(d.whenWhy || '')}.</p>`;
    if (d && d.env) extra += `<p class="muted small">settings.ini key <code>${esc(d.key)}</code> · ${esc(d.env)}</p>`;
    else if (d) extra += `<p class="muted small">settings.ini key <code>${esc(d.key)}</code></p>`;
    const r = resetKey(key);
    let defText = d ? choiceLabel(key, 'default') : Object.hasOwn(SS.launchDefaults, key) ? String(SS.launchDefaults[key] ?? 'Default') : '';
    if (key === 'console') defText = 'Series S';
    else if (lf.has(key) && lf.get(key).choices) { const c = lf.get(key).choices.find(x => x[0] === String(SS.launchDefaults[key])); if (c) defText = c[1]; }
    else if (typeof SS.launchDefaults[key] === 'boolean') defText = SS.launchDefaults[key] ? 'On' : 'Off';
    else if (key === 'resolution') defText = 'Auto';
    return `<div class="ipanel"><h3>${esc(labelOf(key))}</h3>${descOf(key) ? `<p>${esc(descOf(key))}</p>` : ''}
      ${rows.length ? `<dl class="costs">${rows.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>` : ''}
      ${extra}
      ${r && isChanged(key) ? `<button class="btn" data-reset-key="${esc(key)}">Reset${defText ? ' to ' + esc(defText.replace(/^Default \((.*)\)$/, '$1')) : ''}</button>` : ''}</div>`;
  }

  // ------------------------------------------------------------ summary + render
  function summary() {
    const ps = graphicsPresets(); const a = ps.find(matchesPreset);
    const con = { 'series-s': 'Series S', 'series-x': 'Series X', 'ps5-pro': 'PS5 Pro' }[activeConsole()];
    const up = sv('upscaler'); const upl = up === 'default' ? (nvidia() ? 'DLSS' : 'FSR') : choiceLabel('upscaler', up);
    const mode = sv('upscaler_mode'); const ml = mode === 'default' ? (VRAM.defaultUpscalerMode(SS.launch.console) === 'quality' ? 'Quality' : 'Performance') : choiceLabel('upscaler_mode', mode);
    const res = VRAM.outputSize(SS.launch.console, SS.launch.resolution, SS.hardware, SS.launch.ultrawide).replace('x', '×');
    return `${a ? a.label : 'Custom'}, ${con}, ${upl} ${up === 'off' ? '' : ml}, ${res}`.replace(/ ,/g, ',');
  }
  function render() {
    if (!SS) return;
    const page = $('#page-settings');
    const scroller = page.querySelector('.s-main');
    const scroll = scroller ? scroller.scrollTop : 0;
    const tabsHtml = TABS.map(([id, l]) => `<button data-tab="${id}" class="${tab === id && !search ? 'on' : ''}">${l}</button>`).join('');
    let body = '';
    const tabsToShow = search ? TABS.map(t => t[0]) : [tab];
    for (const t of tabsToShow) {
      const groups = GROUPS[t].map(([title, keys]) => {
        const rows = keys.filter(k => k === 'keybinds' || k === '@experimental' || visible(k)).map(row).join('');
        if (!rows.replace(/<details[\s\S]*?<\/summary>\s*<\/details>/g, '').trim()) return '';
        return `<div class="sgroup"><h4>${esc(title)}</h4>${rows}</div>`;
      }).join('');
      if (groups) body += (search ? `<div class="stab-title">${esc(TABS.find(x => x[0] === t)[1])}</div>` : '') + groups;
    }
    if (!body) body = `<div class="mod-note">${search ? 'No setting matches “' + esc(search) + '”.' : 'Nothing changed in this section.'}</div>`;
    const n = changedCount(tab);
    page.innerHTML = `
      <div class="s-top">
        <div class="s-tabs">${tabsHtml}</div>
        <div class="s-tools">
          <label class="s-search"><span>⌕</span><input id="sSearch" placeholder="Find a setting" value="${esc(search)}" spellcheck="false"></label>
          <div class="s-prof"><select id="sProfile">${SS.profiles.map(p => `<option ${p === SS.activeProfile ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>
            <button class="btn icon" id="sProfMenu" title="Profile actions">⋯</button>
            <div class="pmenu" id="pMenu" hidden>
              <button data-pa="create">New profile…</button><button data-pa="rename">Rename…</button><button data-pa="delete">Delete</button>
              <hr><button data-pa="import">Import…</button><button data-pa="export">Export…</button></div></div>
        </div>
      </div>
      <div class="s-body">
        <div class="s-main">${body}</div>
        <aside class="s-side">${vramCard()}${infoPanel()}
          <div class="s-sideact"><button class="btn ${changedOnly ? 'on' : ''}" id="sChanged">Show changed <span class="cnt">(${n})</span></button><button class="link-btn" id="sResetSec" ${n && !search ? '' : 'disabled'}>Reset section</button></div>
          <div class="s-sum"><b>${esc(summary())}</b><span class="muted small">${esc(SS.iniFile)}</span></div>
        </aside>
      </div>
      <div class="namebox" id="nameBox" hidden><div class="modal-box small"><h3 id="nbTitle"></h3><input id="nbInput" maxlength="40"><div class="bar"><span class="grow"></span><button class="btn" id="nbCancel">Cancel</button><button class="btn primary" id="nbOk">OK</button></div></div></div>`;
    const sc = page.querySelector('.s-main'); if (sc) sc.scrollTop = scroll;
    wire(page);
  }

  // ------------------------------------------------------------ events
  function askName(title, value) {
    return new Promise(resolve => {
      const box = $('#nameBox'); box.hidden = false;
      $('#nbTitle').textContent = title; const inp = $('#nbInput'); inp.value = value || ''; inp.focus(); inp.select();
      const done = v => { box.hidden = true; resolve(v); };
      $('#nbOk').onclick = () => done(inp.value.trim());
      $('#nbCancel').onclick = () => done(null);
      inp.onkeydown = e => { if (e.key === 'Enter') done(inp.value.trim()); if (e.key === 'Escape') done(null); };
    });
  }
  async function profileAct(a) {
    $('#pMenu').hidden = true;
    let name;
    if (a === 'create') { name = await askName('New profile', 'Profile ' + SS.profiles.length); if (!name) return; }
    if (a === 'rename') { if (SS.activeProfile === 'Default') return toast('The Default profile cannot be renamed.', true); name = await askName('Rename profile', SS.activeProfile); if (!name) return; }
    try { SS = await api('profiles:action', a, name); render(); if (a !== 'export') toast({ create: 'Profile created', rename: 'Profile renamed', delete: 'Profile deleted', import: 'Profile imported' }[a] || 'Saved'); else toast('Profile exported'); }
    catch (e) { toast(e.message, true); }
  }
  function wire(page) {
    page.querySelectorAll('[data-tab]').forEach(b => (b.onclick = () => { tab = b.dataset.tab; search = ''; focusKey = null; render(); const m = document.querySelector('#page-settings .s-main'); if (m) m.scrollTop = 0; }));
    const si = $('#sSearch');
    si.oninput = () => { search = si.value; render(); const n = $('#sSearch'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
    $('#sProfile').onchange = e => guardSet(async () => { SS = await api('profiles:action', 'select', e.target.value); render(); toast('Switched to ' + e.target.value); });
    $('#sProfMenu').onclick = () => { $('#pMenu').hidden = !$('#pMenu').hidden; };
    page.querySelectorAll('[data-pa]').forEach(b => (b.onclick = () => profileAct(b.dataset.pa)));
    $('#sChanged').onclick = () => { changedOnly = !changedOnly; render(); };
    $('#sResetSec').onclick = () => resetSection();
    page.querySelectorAll('[data-row]').forEach(r => {
      r.addEventListener('mouseenter', () => { if (focusKey !== r.dataset.row) { focusKey = r.dataset.row; refreshSide(); page.querySelectorAll('.srow.focused').forEach(x => x.classList.remove('focused')); r.classList.add('focused'); } });
    });
    page.querySelectorAll('[data-step]').forEach(st => st.querySelectorAll('.sp').forEach(b => (b.onclick = () => step(st.dataset.step, Number(b.dataset.dir)))));
    page.querySelectorAll('[data-seg]').forEach(sg => sg.querySelectorAll('button').forEach(b => (b.onclick = () => segPick(sg.dataset.seg, b.dataset.v))));
    page.querySelectorAll('[data-def-toggle]').forEach(t => (t.onchange = () => {
      const d = defs.get(t.dataset.defToggle); const v = t.checked ? 'on' : 'off';
      set({ values: { [d.key]: v === d.layerDefault ? 'default' : v } });
    }));
    page.querySelectorAll('[data-def-range]').forEach(r => {
      const d = defs.get(r.dataset.defRange);
      r.oninput = () => { r.nextElementSibling.textContent = d.choices[r.value]; };
      r.onchange = () => { const v = d.choices[r.value]; set({ values: { [d.key]: v === d.layerDefault ? 'default' : v } }); };
    });
    page.querySelectorAll('[data-launch-toggle]').forEach(t => (t.onchange = () => set({ launch: { [t.dataset.launchToggle]: t.checked } })));
    page.querySelectorAll('[data-launch-num]').forEach(i => (i.onchange = () => {
      const raw = i.value.trim();
      const v = raw === '' ? null : i.dataset.kind === 'decimal' ? Number(raw) : Math.round(Number(raw));
      if (raw !== '' && !Number.isFinite(v)) return toast('Enter a number or leave it empty.', true);
      set({ launch: { [i.dataset.launchNum]: v } });
    }));
    page.querySelectorAll('[data-launch-path]').forEach(i => (i.onchange = () => set({ launch: { [i.dataset.launchPath]: i.value.trim() } })));
    page.querySelectorAll('[data-browse-launch]').forEach(b => (b.onclick = async () => { const f = await api('pick:file', '', 'DLL', ['dll']); if (f) set({ launch: { [b.dataset.browseLaunch]: f } }); }));
    page.querySelectorAll('[data-bind-toggle]').forEach(t => (t.onchange = () => set({ bindings: { [t.dataset.bindToggle]: t.checked } })));
    page.querySelectorAll('[data-bind-num]').forEach(i => (i.onchange = () => { const v = Number(i.value); if (!Number.isFinite(v) || v <= 0) return toast('Enter a number above 0.', true); set({ bindings: { [i.dataset.bindNum]: v } }); }));
    page.querySelectorAll('[data-theme]').forEach(b => (b.onclick = () => { window.hdApplyTheme(b.dataset.theme); set({ theme: b.dataset.theme }); }));
    page.querySelectorAll('[data-path]').forEach(i => (i.onchange = () => savePath(i.dataset.path, i.value.trim())));
    page.querySelectorAll('[data-browse-path]').forEach(b => (b.onclick = async () => {
      const k = b.dataset.browsePath; const kind = PATHS[k][2];
      const f = kind === 'folder' ? await api('pick:folder', SS.paths[k]) : await api('pick:file', SS.paths[k], kind === 'exe' ? 'vodka.exe' : 'bindings.ini', [kind]);
      if (f) savePath(k, f);
    }));
    page.querySelectorAll('[data-core-build]').forEach(b => (b.onclick = async () => { try { await api('core:build'); toast('Build window opened. Come back here when it says Done.'); } catch (e) { toast(e.message, true); } }));
    page.querySelectorAll('[data-builtin-use]').forEach(t => (t.onchange = () => set({ useBuiltinCore: t.checked })));
    page.querySelectorAll('[data-core-use]').forEach(t => (t.onchange = () => set({ useEightyCore: t.checked })));
    page.querySelectorAll('[data-bg-open]').forEach(b => (b.onclick = () => api('bg:open')));
    page.querySelectorAll('[data-bg-zoom]').forEach(t => (t.onchange = () => set({ bg: { zoom: t.checked } })));
    page.querySelectorAll('[data-nvprofile]').forEach(b => (b.onclick = async () => { try { toast(await api('nvprofile')); } catch (e) { toast(e.message, true); } }));
    page.querySelectorAll('[data-undo-preset]').forEach(b => (b.onclick = async () => { const u = presetUndo; presetUndo = null; await applyEdit(u, 'Undone'); }));
    page.querySelectorAll('[data-reset-key]').forEach(b => (b.onclick = () => { const r = resetKey(b.dataset.resetKey); if (r) set(r, 'Reset'); }));
    page.querySelectorAll('[data-vram-toggle]').forEach(b => (b.onclick = () => { vramOpen = !vramOpen; refreshSide(); }));
    page.querySelectorAll('[data-use]').forEach(b => (b.onclick = () => jumpTo(b.dataset.use)));
    page.querySelectorAll('[data-trim]').forEach(b => (b.onclick = async () => {
      const f = fit(); if (!f) return;
      const tier = lowerTier(f);
      const edit = tier || VRAM.trimEdits(SS.launch, SS.values, f.trim_actions).apply;
      const undo = undoFor(edit);
      presetUndo = null;
      await applyEdit(edit, 'Trimmed to fit');
      trimUndo = undo; refreshSide();
    }));
    page.querySelectorAll('[data-trim-undo]').forEach(b => (b.onclick = async () => { const u = trimUndo; trimUndo = null; await applyEdit(u, 'Undone'); }));
    // key bindings
    page.querySelectorAll('[data-kb-add]').forEach(b => (b.onclick = e => { e.stopPropagation(); capture = { action: b.dataset.kbAdd }; render(); }));
    page.querySelectorAll('[data-kb-del]').forEach(b => (b.onclick = () => {
      const a = b.dataset.kbDel; const list = [...(SS.bindings.keys[a] || [])]; list.splice(Number(b.dataset.i), 1);
      set({ bindings: { keys: { [a]: list } } });
    }));
    page.querySelectorAll('[data-kb-reset]').forEach(b => (b.onclick = () => set({ bindings: { keys: { [b.dataset.kbReset]: SS.defaultKeys[b.dataset.kbReset] || [] } } }, 'Reset')));
  }
  function refreshSide() {
    const side = document.querySelector('#page-settings .s-side');
    if (!side) return;
    const act = side.querySelector('.s-sideact').outerHTML, sum = side.querySelector('.s-sum').outerHTML;
    side.innerHTML = vramCard() + infoPanel() + act + sum;
    wire(document.querySelector('#page-settings'));
  }
  function jumpTo(key) {
    for (const [t, groups] of Object.entries(GROUPS)) if (groups.some(([, keys]) => keys.includes(key))) { tab = t; search = ''; }
    focusKey = key; render();
    const el = document.querySelector(`#page-settings [data-row="${key}"]`);
    if (el) el.scrollIntoView({ block: 'center' });
  }
  async function guardSet(fn) { try { await fn(); } catch (e) { toast(e.message, true); } }
  async function savePath(key, value) {
    try { await api('config:save', { [key]: value }); await load(); toast('Saved'); window.hdRefreshState && window.hdRefreshState(); } catch (e) { toast(e.message, true); }
  }
  function step(key, dir) {
    const d = key === 'resolution' ? null : defs.get(key);
    if (d) { const vals = ['default', ...d.choices]; const i = vals.indexOf(sv(key)); const v = vals[Math.max(0, Math.min(vals.length - 1, i + dir))]; return set({ values: { [key]: v } }); }
    if (key === 'resolution') { const vals = ['default', ...VRAM.resolutionChoices]; const i = vals.indexOf(SS.launch.resolution); return set({ launch: { resolution: vals[Math.max(0, Math.min(vals.length - 1, i + dir))] } }); }
    if (key === 'bgInterval') { const v = ['0', '10', '20', '30', '60', '120', '300']; const i = v.indexOf(String(SS.bg.interval)); return set({ bg: { interval: Number(v[Math.max(0, Math.min(v.length - 1, i + dir))]) } }); }
    if (lf.has(key)) {
      const vals = lf.get(key).choices.map(c => c[0]); const cur = String(SS.launch[key]); const i = vals.indexOf(cur);
      let v = vals[Math.max(0, Math.min(vals.length - 1, (i < 0 ? 0 : i) + dir))];
      if (key === 'subrenderWorkers') v = Number(v);
      return set({ launch: { [key]: v } });
    }
  }
  async function segPick(key, v) {
    if (key === 'preset') {
      const p = graphicsPresets().find(x => x.id === v); if (!p) return;
      const edit = { launch: p.launch, settings: p.settings };
      presetUndo = undoFor(edit); trimUndo = null;
      return applyEdit(edit, p.label);
    }
    if (key === 'console') {
      if (v === activeConsole()) return;
      const edit = consoleEdit(v);
      presetUndo = undoFor(edit); trimUndo = null;
      return applyEdit(edit, { 'series-s': 'Series S', 'series-x': 'Series X', 'ps5-pro': 'PS5 Pro' }[v]);
    }
    if (key.startsWith('bind:')) return set({ bindings: { [key.slice(5)]: v } });
  }
  async function resetSection() {
    const changes = { values: {}, launch: {}, bindings: { keys: {} } };
    for (const k of allKeys(tab)) {
      if (k === '@experimental') { SS.definitions.filter(d => d.page === 'untested' && isChanged(d.key)).forEach(d => (changes.values[d.key] = 'default')); continue; }
      if (k === 'keybinds') { if (SS.bindings) for (const a of Object.keys(SS.defaultKeys)) changes.bindings.keys[a] = SS.defaultKeys[a]; continue; }
      if (k === 'preset' || !isChanged(k)) continue;
      const r = resetKey(k); if (!r) continue;
      Object.assign(changes.values, r.values || r.settings || {}); Object.assign(changes.launch, r.launch || {});
      for (const [bk, bv] of Object.entries(r.bindings || {})) changes.bindings[bk] = bv;
      if (r.theme) changes.theme = r.theme;
      if (r.bg) changes.bg = Object.assign(changes.bg || {}, r.bg);
      if (typeof r.useEightyCore === 'boolean') changes.useEightyCore = r.useEightyCore;
      if (typeof r.useBuiltinCore === 'boolean') changes.useBuiltinCore = r.useBuiltinCore;
    }
    if (!Object.keys(changes.bindings.keys).length) delete changes.bindings.keys;
    if (!Object.keys(changes.bindings).length) delete changes.bindings;
    await set(changes, TABS.find(t => t[0] === tab)[1] + ' reset');
  }
  // key capture
  const named = { Backspace: 'Backspace', Tab: 'Tab', Enter: 'Enter', NumpadEnter: 'Enter', ShiftLeft: 'Shift', ShiftRight: 'Shift', ControlLeft: 'Ctrl', ControlRight: 'Ctrl', AltLeft: 'Alt', AltRight: 'Alt', CapsLock: 'CapsLock', Space: 'Space', ArrowLeft: 'Left', ArrowUp: 'Up', ArrowRight: 'Right', ArrowDown: 'Down' };
  const extraVk = { PageUp: 0x21, PageDown: 0x22, End: 0x23, Home: 0x24, Insert: 0x2d, Delete: 0x2e, Semicolon: 0xba, Equal: 0xbb, Comma: 0xbc, Minus: 0xbd, Period: 0xbe, Slash: 0xbf, Backquote: 0xc0, BracketLeft: 0xdb, Backslash: 0xdc, BracketRight: 0xdd, Quote: 0xde };
  function keyToken(e) {
    const { code, key } = e;
    if (/^Numpad[0-9]$/.test(code)) return 'Num' + code.slice(6);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^[a-z0-9]$/i.test(key)) return key.toUpperCase();
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (named[code]) return named[code];
    if (/^F([1-9]|1[0-2])$/.test(code)) return code;
    if (extraVk[code] != null) return '0x' + extraVk[code].toString(16).toUpperCase().padStart(2, '0');
    return null;
  }
  function commitCapture(tok) {
    const a = capture.action; capture = null;
    if (!tok) return render();
    let list = [...(SS.bindings.keys[a] || [])];
    if (SINGLE.includes(a)) list = [tok]; else if (!list.includes(tok)) list.push(tok);
    set({ bindings: { keys: { [a]: list } } });
  }
  document.addEventListener('keydown', e => {
    if (!capture) return;
    e.preventDefault(); e.stopPropagation();
    if (e.code === 'Escape') { capture = null; return render(); }
    commitCapture(keyToken(e));
  }, true);
  document.addEventListener('mousedown', e => {
    if (!capture || e.target.closest('[data-kb-add]')) return;
    const m = { 0: 'Mouse1', 2: 'Mouse2', 1: 'Mouse3', 3: 'Mouse4', 4: 'Mouse5' }[e.button];
    e.preventDefault(); commitCapture(m);
  }, true);
  document.addEventListener('wheel', e => { if (!capture) return; e.preventDefault(); commitCapture(e.deltaY < 0 ? 'WheelUp' : 'WheelDown'); }, { capture: true, passive: false });

  window.hdSettings = { load, render, summary: () => (SS ? summary() : ''), profile: () => (SS ? SS.activeProfile : '') };
})();
