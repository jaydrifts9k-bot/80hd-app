// VRAM estimate, "Trim to fit" and the Last run badge, ported from VODKA 0.8.1
// launcher/src/budget.ts and controls.ts (GPL-3.0-or-later, skuza and contributors).
/* global window */
(function () {
  const resolutionChoices = ['3840x2400', '3840x2160', '3440x1440', '2560x1600', '2560x1440', '1920x1200', '1920x1080', '1680x1050', '1664x936', '1280x800', '1280x720'];
  const seriesSNative = new Set(['1280x720', '1280x800', '1664x936', '1680x1050', '1920x1080', '1920x1200', '2560x1440']);

  function outputSize(profile, resolution, display, ultrawide = false) {
    if (resolution !== 'default') return resolution;
    const { displayWidth: width, displayHeight: height } = display || {};
    const x = profile === 'series-x';
    if (width == null || height == null) return x ? '3840x2160' : '1920x1080';
    if (ultrawide && width >= 640 && width <= 7680 && height >= 360 && height <= 4320) return `${width}x${height}`;
    const cap = x ? 3840 * 2400 : 2560 * 1440;
    let largest;
    for (const size of resolutionChoices) {
      const [w, h] = size.split('x').map(Number);
      if (w > width || h > height || w * h > cap) continue;
      if (w * height === h * width) return size;
      largest = largest || size;
    }
    return largest || '1280x720';
  }
  function allowsNative(profile, resolution, upscaler, nvidia, display, ultrawide = false) {
    if (profile !== 'series-s') return true;
    return nvidia && (upscaler === 'dlss' || upscaler === 'default') && seriesSNative.has(outputSize(profile, resolution, display, ultrawide));
  }
  function defaultUpscalerMode(profile) { return profile === 'series-s' ? 'quality' : 'performance'; }
  const renderScales = new Map([['native', 1], ['ultra quality', 0.77], ['quality', 2 / 3], ['balanced', 0.58], ['performance', 0.5], ['ultra performance', 1 / 3]]);
  function renderDimensions(profile, resolution, mode, upscaler, nvidia, display, ultrawide = false) {
    const output = outputSize(profile, resolution, display, ultrawide);
    const backend = upscaler === 'default' ? (nvidia ? 'dlss' : 'fsr') : upscaler;
    const effective = mode === 'default' || mode === 'auto' ? defaultUpscalerMode(profile)
      : mode === 'native' && !allowsNative(profile, output, upscaler, nvidia) ? 'quality' : mode;
    const scale = renderScales.get(effective);
    if (!scale || !/^\d+x\d+$/.test(output) || !['dlss', 'fsr', 'xess'].includes(backend)) return '';
    const unit = backend === 'dlss' && scale === 1 ? 1 : 16;
    return output.split('x').map(Number).map(side =>
      Math.max(1, Math.min(Math.floor(side / unit), Math.round(side * Math.fround(scale) / unit))) * unit).join('×');
  }

  const trims = [
    ['neural_rendering', 'off'], ['ray_reconstruction', 'off'], ['frame_warp', 'off'],
    ['dlssInt8', 'off'], ['dlssPreset', 'default'], ['texture_detail', '1 level down'],
    ['texture_detail', '2 levels down'], ['frame_generation', 'off'], ['upscaler_mode', 'performance'], ['console', 'series-s'],
  ];
  const isLaunchTrim = key => key === 'console' || key === 'dlssPreset' || key === 'dlssInt8';

  function signatureFields(hw, launch, v) {
    return {
      console: launch.console, resolution: outputSize(launch.console, launch.resolution, hw, launch.ultrawide),
      dlssPreset: launch.dlssPreset, dlssInt8: launch.dlssInt8,
      streamBudget: launch.streamBudget ?? 0, cardBudget: launch.cardBudget ?? 0, keptMipsMb: launch.keptMipsMb ?? 0,
      upscaler: v.upscaler ?? 'default', upscalerMode: v.upscaler_mode ?? 'default', scalingMode: v.scaling_mode ?? 'default',
      rayReconstruction: v.ray_reconstruction ?? 'default', frameGeneration: v.frame_generation ?? 'default',
      frameGenerator: v.frame_generator ?? 'default', textureDetail: v.texture_detail ?? 'default',
      frameWarp: v.frame_warp ?? 'default', neuralRendering: v.neural_rendering ?? 'default',
      neuralRenderingScale: v.neural_rendering_scale ?? 'default',
      bvhQuality: v.bvh_quality ?? 'default', vehicleMaxTextureQuality: v.vehicle_max_texture_quality ?? 'default',
      proDetail: launch.console === 'series-x' && v.bvh_quality === 'ultra' && v.vehicle_max_texture_quality === 'ultra',
    };
  }
  const clamp = (value, low, high) => Math.max(low, Math.min(value, high));
  const round = value => Math.sign(value) * Math.round(Math.abs(value));

  function autoStreamMiB(m, bytes, budget, nvidiaWine, x) {
    const physical = bytes / 2 ** 20 || budget;
    const available = Math.min(physical, budget);
    if (available <= 0 || (!nvidiaWine && physical >= m.split)) return x ? m.stream_x : m.stream_s;
    const divisor = nvidiaWine ? m.stream_wine_divisor : m.stream_divisor;
    const cap = nvidiaWine ? m.stream_wine_cap_mib : m.stream_cap_mib;
    return Math.min(Math.floor(available * 16 / divisor) / 16, cap);
  }

  function measure(m, hw, launch, values, observedBudget) {
    const arch = (hw && hw.arch) || 'unknown';
    const total = Math.round(((hw && hw.vramBytes) || 0) / 2 ** 20);
    const reserve = clamp(Math.floor(total * m.reserve_percent / 100), m.reserve_min, m.reserve_max);
    let budget = observedBudget > 0 ? observedBudget : Math.max(0, total - reserve);
    if (launch.cardBudget && launch.cardBudget > 0) budget = Math.min(launch.cardBudget, budget);
    const tier = budget < m.split ? 0 : 1;
    const s = signatureFields(hw, launch, values);
    const x = s.console === 'series-x';
    const nvidia = (hw && hw.vendorId === 0x10de) || ['turing', 'ampere', 'ada', 'blackwell'].includes(arch);
    const amd = (hw && hw.vendorId === 0x1002) || arch.startsWith('rdna');
    const enabled = s.upscaler !== 'off';
    const dlss = nvidia && ['dlss', 'default'].includes(s.upscaler);
    const rr = dlss && s.rayReconstruction === 'on';
    const scales = m.scales;
    const mode = s.upscalerMode === 'native' && !allowsNative(s.console, s.resolution, s.upscaler, nvidia, hw) ? 'quality' : s.upscalerMode;
    const ratio = Object.hasOwn(scales, mode) ? scales[mode] : [];
    const [a, b] = enabled ? ratio : s.scalingMode.split('/').map(Number);
    const [da, db] = scales[defaultUpscalerMode(s.console)];
    const scale = a > 0 && b >= a ? a / b : da / db;
    const [w, h] = s.resolution.split('x').map(Number);
    const pixels = w > 0 && h > 0 && w <= 65535 && h <= 65535 ? w * h : m.output_pixels;
    const out = pixels / 1e6;
    const delta = out - m.output_pixels / 1e6;
    const output = clamp(round(delta * m.output_rate), m.output_min, m.output_max);
    const internal = clamp(round((out * scale * scale - m.internal_pixels / 1e6) * m.internal_rate), m.internal_min, m.internal_max);
    let base = (x ? m.series_x : m.series_s)[tier] + Math.min(output, 0) + Math.min(internal, 0);
    if (amd) base += m.amd[tier];
    if (s.textureDetail === '1 level down') base -= m.texture_one[tier];
    if (s.textureDetail === '2 levels down') base -= m.texture_two[tier];
    if (s.streamBudget > 0) {
      const auto = autoStreamMiB(m, (hw && hw.vramBytes) || 0, budget, false, x);
      base += clamp(round((s.streamBudget - auto) * m.stream_percent / 100), m.stream_min, m.stream_max);
    }
    if (s.keptMipsMb > 0) {
      const auto = clamp(Math.floor(budget / m.kept_divisor), m.kept_min, m.kept_max);
      base += round((s.keptMipsMb - auto) * m.kept_percent / 100);
    }
    const segments = [];
    let estimate = 0;
    const add = (id, labelKey, cost, kind) => { if (cost <= 0) return; estimate += cost; segments.push({ id, labelKey, gb: cost / 1024, kind }); };
    add('console', x ? 'Series X' : 'Series S', base, 'base');
    if (s.proDetail) add('proDetail', 'PS5 Pro detail', m.pro[tier], 'base');
    add('resolution', 'Resolution', output, 'base');
    add('upscaler_mode', 'Upscaler mode', internal, 'feature');
    const extra = Math.max(0, round(delta * m.feature_rate));
    if (rr) add('ray_reconstruction', 'Ray Reconstruction', m.rr[tier] - (s.dlssInt8 !== 'off' ? m.int8_discount : 0) + extra, 'experimental');
    if (nvidia && enabled && s.neuralRendering === 'on') {
      const nr = ['25%', '50%', '75%'].includes(s.neuralRenderingScale) ? parseInt(s.neuralRenderingScale) / 100 : 1;
      add('neural_rendering', 'Neural Rendering', m.neural_base + round(m.neural_rate * (out / (m.output_pixels / 1e6)) * nr * nr), 'experimental');
    }
    const fallback = !nvidia && s.frameGenerator === 'dlss';
    const multiplier = fallback && ['3x', '4x'].includes(s.frameGeneration) ? '2x' : s.frameGeneration;
    const fg = enabled ? m.fg[['2x', '3x', '4x'].indexOf(multiplier)] : 0;
    const alternate = fallback || ['fsr', 'xess'].includes(s.frameGenerator);
    if (fg) add('frame_generation', 'Frame generation', fg + (alternate ? m.alternate_generator : 0) + extra, 'feature');
    if (nvidia && enabled && s.frameWarp === 'on' && (!fg || !alternate)) {
      add('frame_warp', 'Reflex Frame Warp', (fg ? m.warp_with_fg : m.warp) + Math.max(0, round(delta * m.warp_rate)), 'experimental');
    }
    const over = budget > 0 && estimate >= budget + m.over;
    const tight = budget > 0 && estimate + Math.max(Math.floor(budget / m.margin_divisor), m.margin_min) >= budget;
    const flagged = [];
    const reasons = [];
    if (tight) {
      flagged.push(...segments.map(p => p.id).filter(id => id !== 'console' || x));
      if (s.textureDetail !== '2 levels down') flagged.push('texture_detail');
      reasons.push(over ? 'Likely too much for this GPU. Expect stutter or softer textures.' : 'Fits. Distant textures may soften in busy areas.');
    }
    const int8Preset = ['m-int8', 'm-perf'].includes(launch.dlssInt8) ? 'M' : ['l-int8', 'l-perf'].includes(launch.dlssInt8) ? 'L' : undefined;
    const preset = int8Preset || launch.dlssPreset;
    const compute = budget > 0 && dlss && !rr && (arch === 'turing' || arch === 'ampere') && ['M', 'L'].includes(preset);
    if (compute) { flagged.push(int8Preset ? 'dlssInt8' : 'dlssPreset'); reasons.push(`DLSS preset ${preset} is demanding on this GPU. Try preset K.`); }
    return { verdict: over ? 'over' : tight || compute ? 'tight' : 'fits', estimated_gb: estimate / 1024, budget_gb: budget / 1024,
      total_vram_gb: total / 1024, arch, segments, flagged_controls: flagged, reasons, trim_actions: [] };
  }

  function evaluate(m, hw, launchIn, settings, last) {
    const launch = Object.assign({}, launchIn);
    const values = Object.assign({}, settings);
    const observed = last && last.schema === 1 && last.windows >= 3 && last.gpu && hw && last.gpu === hw.gpu ? last : undefined;
    const run = () => measure(m, hw, launch, values, observed ? observed.medianBudgetMb : 0);
    const fit = run();
    if (observed && Object.entries(signatureFields(hw, launch, values)).every(([k, v]) => observed[k] === v)) fit.observed = observed;
    let current = fit;
    for (const [key, value] of trims) {
      if (current.verdict === 'fits') break;
      if (current.verdict !== 'over' && key !== 'dlssInt8' && key !== 'dlssPreset') continue;
      if (!current.flagged_controls.includes(key)) continue;
      if (key === 'texture_detail' && values[key] === value) continue;
      if (isLaunchTrim(key)) launch[key] = value; else values[key] = value;
      const next = run();
      if (next.estimated_gb >= current.estimated_gb && key !== 'dlssInt8' && key !== 'dlssPreset') {
        if (isLaunchTrim(key)) launch[key] = launchIn[key]; else values[key] = settings[key];
        continue;
      }
      fit.trim_actions.push({ key, value });
      current = next;
    }
    return fit;
  }
  function trimEdits(launchIn, settings, actions) {
    const apply = { launch: {}, settings: {} }, undo = { launch: {}, settings: {} };
    for (const { key, value } of actions) {
      if (isLaunchTrim(key)) { apply.launch[key] = value; undo.launch[key] = launchIn[key]; }
      else { apply.settings[key] = value; undo.settings[key] = settings[key] ?? 'default'; }
    }
    return { apply, undo };
  }
  window.VRAM = { outputSize, allowsNative, defaultUpscalerMode, renderDimensions, measure, evaluate, trimEdits, signatureFields, resolutionChoices };
})();
