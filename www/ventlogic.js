/*
 * Ventilation tile (Lüftung): pure logic, used by the page (www/app.js) and the adapter (lib/ventctl.js).
 *   - stages -> switched contacts: `stageMap` "1;1,2;1,2,3" (stage 1 = contact 1, stage 2 = contacts 1+2, ...);
 *     empty = stage n switches contacts 1..n (number of stages = number of contacts); `stageNames` "Klein;Normal;Intensiv"
 *   - lock (heating register): runs only when the outside temperature is at least `minTemp` °C OR the heating pump runs;
 *     without a valid reading of a configured sensor it stays off (safe side); 0.5 K hysteresis once locked
 *   - automatic by air quality: `aqStages` "800=2;1200=3" (value >= threshold -> stage), below = `aqBase` (default 1),
 *     going down only below threshold - `aqHyst`
 * UMD: window.VentLogic in the browser, module.exports in node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VentLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const HYST_TEMP = 0.5;

  function truthy(v) {
    if (v === true) return true;
    if (v === false || v === null || v === undefined || v === '') return false;
    if (typeof v === 'number') return v > 0;
    const s = String(v).trim().toLowerCase();
    if (['true', 'on', 'ein', 'an', 'yes', 'ja', 'läuft', 'run', 'running'].includes(s)) return true;
    const n = Number(s.replace(',', '.'));
    return Number.isFinite(n) && n > 0;
  }

  function num(v) {
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
    const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }

  function outputs(t) {
    return (Array.isArray(t && t.outputs) ? t.outputs : []).filter(Boolean);
  }

  /** [{n, label, on: [contact index 0..]}] */
  function stages(t) {
    const n = outputs(t).length;
    const names = String((t && t.stageNames) || '').split(';').map(s => s.trim());
    let list = [];
    const map = String((t && t.stageMap) || '').trim();
    if (map) {
      list = map.split(';').map(part => [...new Set(part.split(',').map(x => Number(x.trim())).filter(x => Number.isInteger(x) && x >= 1 && x <= n))].map(x => x - 1).sort((a, b) => a - b)).filter(on => on.length);
    }
    if (!list.length) {
      for (let i = 1; i <= n; i++) list.push(Array.from({ length: i }, (_, k) => k));
    }
    return list.slice(0, 9).map((on, i) => ({ n: i + 1, label: names[i] || 'Stufe ' + (i + 1), on }));
  }

  /** contact states for a stage (0 = all off) */
  function pattern(t, stage) {
    const st = stages(t).find(s => s.n === stage);
    return outputs(t).map((_, i) => Boolean(st && st.on.includes(i)));
  }

  /** stage the contacts show: 0 = off, n, null = unknown (some contacts without value), -1 = no stage fits */
  function actual(t, val) {
    const outs = outputs(t);
    if (!outs.length) return null;
    const cur = outs.map(id => val(id));
    if (cur.some(v => v === null || v === undefined)) return null;
    const on = cur.map(truthy);
    if (!on.some(Boolean)) return 0;
    const st = stages(t).find(s => on.every((x, i) => x === s.on.includes(i)));
    return st ? st.n : -1;
  }

  function stageLabel(t, n) {
    if (!n) return 'Aus';
    const st = stages(t).find(s => s.n === n);
    return st ? st.label : 'Stufe ' + n;
  }

  function fmtTemp(v) {
    return (Math.round(v * 10) / 10).toString().replace('.', ',') + ' °C';
  }

  /**
   * May the unit run? {allowed, reason, temp, pump} - wasLocked adds the hysteresis (allowed again at minTemp + 0.5 K).
   * No sensor configured = no lock.
   */
  function lock(t, val, wasLocked) {
    const hasTemp = Boolean(t.temp);
    const hasPump = Boolean(t.pump);
    if (!hasTemp && !hasPump) return { allowed: true, reason: '', temp: null, pump: null };
    const min = num(t.minTemp) === null ? 5 : num(t.minTemp);
    const temp = hasTemp ? num(val(t.temp)) : null;
    const pumpRaw = hasPump ? val(t.pump) : undefined;
    const pump = hasPump && pumpRaw !== null && pumpRaw !== undefined ? truthy(pumpRaw) !== Boolean(t.pumpInvert) : null;
    const warm = temp !== null && temp >= min + (wasLocked ? HYST_TEMP : 0);
    if (warm || pump === true) return { allowed: true, reason: '', temp, pump };
    const why = [];
    if (hasTemp) why.push(temp === null ? 'keine Außentemperatur' : 'zu kalt (' + fmtTemp(temp) + ', ab ' + fmtTemp(min) + ')');
    if (hasPump) why.push(pump === null ? 'Heizungspumpe unbekannt' : 'Heizungspumpe aus');
    return { allowed: false, reason: why.join(', '), temp, pump };
  }

  /** [{at, stage}] sorted by threshold */
  function aqSteps(t) {
    const max = stages(t).length;
    return String((t && t.aqStages) || '').split(';').map(p => {
      const m = /^\s*(-?[\d.,]+)\s*=\s*(\d+)\s*$/.exec(p);
      return m ? { at: Number(m[1].replace(',', '.')), stage: Math.min(max, Number(m[2])) } : null;
    }).filter(x => x && Number.isFinite(x.at)).sort((a, b) => a.at - b.at);
  }

  /** stage the air quality asks for; prev = stage of the automatic so far (hysteresis going down) */
  function autoStage(t, value, prev) {
    const max = stages(t).length;
    const base = Math.min(max, num(t.aqBase) === null ? 1 : Math.max(0, Math.round(num(t.aqBase))));
    const v = num(value);
    if (v === null) return base;
    const hyst = num(t.aqHyst) === null ? 50 : Math.max(0, num(t.aqHyst));
    let stage = base;
    for (const s of aqSteps(t)) {
      // a step reached before stays until the value is below threshold - hysteresis
      const reach = prev !== undefined && prev !== null && prev >= s.stage ? s.at - hyst : s.at;
      if (v >= reach) stage = Math.max(stage, s.stage);
    }
    return stage;
  }

  /** what the unit should do: {stage, why: off|manual|auto|boost} (before the lock) */
  function wanted(t, mem, aqValue, now) {
    if (mem.boostUntil && mem.boostUntil > now) {
      const max = stages(t).length;
      const b = num(t.boostStage);
      return { stage: b && b >= 1 ? Math.min(max, b) : max, why: 'boost' };
    }
    if (mem.mode === 'auto' && t.aq) return { stage: autoStage(t, aqValue, mem.autoStage), why: 'auto' };
    if (mem.mode === 'manual') return { stage: Math.min(stages(t).length, Math.max(0, mem.stage || 0)), why: 'manual' };
    return { stage: 0, why: 'off' };
  }

  return { truthy, num, outputs, stages, pattern, actual, stageLabel, lock, aqSteps, autoStage, wanted, fmtTemp };
});
