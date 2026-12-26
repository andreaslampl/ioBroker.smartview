'use strict';

/* SmartView: pages with tiles or floor plans, live values over /ws, commands, cameras, doorbell, push. */

const $ = id => document.getElementById(id);
const SV = {
  layout: null,
  draft: null, // copy being edited
  editing: false,
  allowEdit: false,
  me: null, // {usersEnabled, name, admin, control, manageUsers}
  icons: [],
  states: {}, // id -> {val, ack, ts, unit, type, states, missing}
  writable: new Set(),
  pinIds: new Set(), // data points of PIN protected tiles
  pinFree: {}, // data point -> values sent without PIN (alarm tile: arming, detector on)
  prevStates: {}, // id -> state before the last command (back after a wrong PIN)
  page: null,
  ws: null,
  connected: false,
  sheet: null, // {tile, el} open control sheet
  cam: null, // full screen camera {el, id, ring}
  ringDismissed: false,
  dragging: false,
};

// ---------------- helpers ----------------

function esc(s) {
  return String(s === undefined || s === null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function api(path, options = {}) {
  const res = await fetch('api/' + path, { headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', ...options });
  if (!res.ok) {
    let text = await res.text();
    try {
      text = JSON.parse(text).error || text;
    } catch (e) {
      // plain text
    }
    throw new Error(text || 'HTTP ' + res.status);
  }
  return res.status === 204 ? null : res.json();
}

function toast(text, error) {
  const t = $('toast');
  t.textContent = text;
  t.className = error ? 'error' : '';
  t.style.display = text ? 'block' : 'none';
  clearTimeout(toast.timer);
  if (text) toast.timer = setTimeout(() => toast(''), error ? 6000 : 2500);
}

function device() {
  const forced = new URLSearchParams(location.search).get('device');
  if (forced === 'phone' || forced === 'touch') return forced;
  return window.innerWidth < 700 ? 'phone' : 'touch';
}

function layout() {
  return SV.editing ? SV.draft : SV.layout;
}

function st(id) {
  return id ? SV.states[id] : undefined;
}

function val(id) {
  const s = st(id);
  return s ? s.val : undefined;
}

function truthy(v) {
  if (typeof v === 'string') return v !== '' && v !== '0' && v.toLowerCase() !== 'false';
  return Boolean(v);
}

function toNum(v) {
  if (typeof v === 'boolean') return v ? 1 : 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function parseTexts(texts) {
  const map = {};
  for (const part of String(texts || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) map[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return map;
}

/** Value as text, with texts map, common.states, decimals and unit. */
function fmt(t, id, opts = {}) {
  const s = st(id);
  if (!s || s.missing || s.val === null || s.val === undefined) return { text: '–', unit: '' };
  const v = s.val;
  const map = parseTexts(t.texts);
  if (map[String(v)] !== undefined) return { text: map[String(v)], unit: '' };
  if (s.states && s.states[String(v)] !== undefined) return { text: String(s.states[String(v)]), unit: '' };
  if (typeof v === 'boolean') {
    const [on, off] = boolTexts(s.role) || [opts.onText || 'Ein', opts.offText || 'Aus'];
    return { text: v ? on : off, unit: '' };
  }
  const unit = t.unit !== undefined && t.unit !== '' ? t.unit : s.unit || '';
  if (typeof v === 'number') {
    const d = t.decimals !== undefined ? t.decimals : Number.isInteger(v) ? 0 : Math.abs(v) < 10 ? 2 : 1;
    return { text: v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }), unit };
  }
  return { text: typeof v === 'object' ? JSON.stringify(v) : String(v), unit };
}

/** Texts for true/false by the role of the data point (contacts, motion, alarms). */
function boolTexts(role) {
  role = String(role || '');
  if (/window|door|contact|lock|opening/.test(role)) return /lock/.test(role) ? ['Offen', 'Verriegelt'] : ['Offen', 'Zu'];
  if (/motion|presence/.test(role)) return ['Bewegung', 'Ruhe'];
  if (/alarm|fire|smoke|water|leak|warning|error|maintenance/.test(role)) return ['Alarm', 'OK'];
  return null;
}

const DEFAULT_ICON = { weather: 'wx-partly', vent: 'fan', chart: 'chart', waste: 'trash', firedet: 'smokedet', car: 'car', robot: 'vacuum', color: 'bulb', appliances: 'washer', fire: 'fire', arrive: 'arrive', leave: 'leave', contact: 'contact', climate: 'dehum', radio: 'music', alarm: 'shield', wallbox: 'charger', planview: 'map', gate: 'gate', energy: 'energy', windows: 'window', html: 'grid', page: 'home', multi: 'gauge', switch: 'bulb', dimmer: 'bulb', blind: 'blind', value: 'gauge', button: 'scene', thermostat: 'thermometer', camera: 'cctv', link: 'link', heading: 'info' };

function tileIcon(t) {
  // a link in edit mode (raw layout) shows the symbol of its original
  if (t.type === 'ref') {
    const o = RefLogic.find(layout(), t.ref);
    return t.icon || (o && o.type !== 'ref' ? tileIcon(o) : 'link');
  }
  if (!t.icon && t.type === 'climate' && t.climKind === 'ac') return 'aircon';
  if (!t.icon && t.type === 'robot' && t.robotKind === 'mower') return 'mower';
  if (!t.icon && t.type === 'firedet') return FD_ICON[t.fdKind || t.fdAuto] || 'smokedet';
  if (!t.icon && t.type === 'gate' && t.gateKind === 'lock') return 'lock';
  return t.icon || DEFAULT_ICON[t.type] || 'info';
}

/** Symbol of a tile, rotated when set in the tile dialog. */
function tileIc(t) {
  const svg = icon(tileIcon(t));
  return t.rotate ? svg.replace('<svg ', '<svg style="transform:rotate(' + Number(t.rotate) + 'deg)" ') : svg;
}

function tileIds(t) {
  return ['state', 'status', 'switchState', 'stop', 'setStatus', 'humidity', 'mode', 'modeStatus', 'heating', 'window', 'windAlarm', 'rainAlarm', 'open', 'close', 'posOpen', 'posClosed', 'plugged', 'energy', 'ctrl', 'current', 'warnWhen', 'command', 'alarm', 'error'].map(k => t[k])
    .concat((t.rows || []).map(r => r.state))
    .concat(['switch', 'blind', 'button'].includes(t.type) ? (t.entries || []).flatMap(e => [e.state, e.status]) : [])
    .concat(t.type === 'wallbox' && wbCar(t) ? [wbCar(t).soc, wbCar(t).range] : [])
    .concat((t.circuits || []).flatMap(c => CIRC_KEYS.map(k => c[k])))
    .concat((t.areas || []).flatMap(a => ALARM_KEYS.filter(k => k !== 'detectors').map(k => a[k])))
    .concat([t, ...(t.areas || [])].flatMap(a => (Array.isArray(a.detectors) ? a.detectors : []).flatMap(d => [d.open, d.deact])))
    .concat(['bright', 'rgb', 'red', 'green', 'blue', 'white', 'battery', 'connected', 'lat', 'lon', 'track', 'mapImage', 'confirmable', 'dirty', 'soc', 'range', 'charging', 'power', 'plugged', 'locked', 'mileage', 'updated', 'climate', 'charge'].map(k => t[k]))
    .concat(t.type === 'robot' ? (t.zones || []).map(z => z.state) : [])
    .concat(['ready', 'openText', 'alarmText', 'station', 'playing', 'volume', 'title', 'group', 'online', 'tilt', 'target', 'temp', 'fan', 'preAlarm', 'faultText', 'disabledText', 'lastMsg', 'connection', 'fault', 'disabled'].map(k => t[k]))
    .concat(t.type === 'fire' ? (t.detectors || []).flatMap(d => [d.state, d.alarm, d.fault, d.off, d.mode]) : [])
    .concat((t.rooms || []).flatMap(r => RADIO_KEYS.map(k => r[k])))
    .concat((t.sensors || []).flatMap(r => [r.humidity, r.temp]))
    .concat((t.windows || []).flatMap(w => [w.state, w.tilt]))
    .concat((t.devices || []).flatMap(d => [d.state, d.remain]))
    .concat(t.type === 'vent' ? [t.pump, t.aq].concat(t.outputs || []) : [])
    .filter(Boolean);
}

// ---------------- tile logic ----------------

function switchOn(t) {
  const v = val(t.status || t.state);
  return t.invert ? !truthy(v) : truthy(v);
}

/** switch that always sends one value / push button: its own data point says nothing about on/off */
function swTrigger(t) {
  return t.type === 'switch' && ['true', 'false', 'push'].includes(t.sendMode);
}

function swPush(t) {
  return t.type === 'switch' && t.sendMode === 'push' && !tileEntries(t);
}

// ---------------- several entries in one tile (central functions, scenes): chosen in the sheet ----------------

/** [{...tile, label, state, …, _e}] - the tile's own data point is entry 1 (if set); null without extra entries */
function tileEntries(t) {
  if (!['switch', 'blind', 'button'].includes(t.type) || !Array.isArray(t.entries) || !t.entries.length) return null;
  const base = Object.assign({}, t, { entries: null });
  const list = [];
  if (t.state) list.push(Object.assign({}, base, { label: t.entryLabel || t.label || 'Eintrag 1', _e: 0 }));
  t.entries.forEach((e, i) => list.push(Object.assign({}, base, {
    label: e.label || 'Eintrag ' + (i + 2), state: e.state, status: e.status || '', stop: e.stop || '',
    sendMode: e.sendMode || '', value: e.value, also: [], onDelay: 0, offDelay: 0, autoOff: 0, _e: i + 1,
  })));
  return list;
}

function entryStatus(x) {
  if (x.type === 'switch') return swKnown(x) ? (switchOn(x) ? 'Ein' : 'Aus') : '';
  if (x.type === 'blind') return blindText(x);
  return '';
}

/** tile line: "2 Ein" / "Alle aus" (switches with feedback), else the number of entries */
function entriesSummary(t) {
  const list = tileEntries(t) || [];
  if (t.type === 'switch') {
    const known = list.filter(swKnown);
    const on = known.filter(switchOn).length;
    if (on) return on + ' Ein';
    if (known.length && known.length === list.length) return 'Alle aus';
  }
  return list.length + ' Einträge';
}

function entriesSheet(t) {
  const list = tileEntries(t) || [];
  const w = blindWords(t);
  return '<div class="entries">' + list.map((x, i) => {
    const d = ' data-e="' + i + '"';
    let btns = '';
    if (t.type === 'switch') {
      btns = x.sendMode === 'push' ? '<button type="button" class="primary" data-push="' + esc(x.state) + '">Drücken</button>'
        : '<button type="button" data-a="ent-off"' + d + '>Aus</button><button type="button" class="primary" data-a="ent-on"' + d + '>Ein</button>';
    } else if (t.type === 'blind') {
      btns = '<button type="button" data-a="ent-up"' + d + ' aria-label="' + w[0] + '">' + icon('up') + '</button>' +
        (x.stop ? '<button type="button" data-a="ent-stop"' + d + ' aria-label="Stopp">' + icon('stop') + '</button>' : '') +
        '<button type="button" data-a="ent-down"' + d + ' aria-label="' + w[1] + '">' + icon('down') + '</button>';
    } else {
      btns = '<button type="button" class="primary" data-a="ent-press"' + d + '>Auslösen</button>';
    }
    const stt = entryStatus(x);
    return '<div class="entry' + (x.type === 'switch' && swKnown(x) && switchOn(x) ? ' on' : '') + '"><span class="ename">' + esc(x.label) +
      (stt ? '<small>' + esc(stt) + '</small>' : '') + '</span><span class="ebtns">' + btns + '</span></div>';
  }).join('') + '</div>';
}

function entryAction(t, a, i) {
  const x = (tileEntries(t) || [])[i];
  if (!x) return;
  if (a === 'ent-on') send(x.state, !x.invert);
  else if (a === 'ent-off') send(x.state, Boolean(x.invert));
  else if (a === 'ent-up') blindWrite(x, 100);
  else if (a === 'ent-down') blindWrite(x, 0);
  else if (a === 'ent-stop') send(x.stop, true);
  else if (a === 'ent-press') press(x);
}

/** Ein / Aus, or null when unknown (also for a trigger switch without status data point) */
function swKnown(t) {
  if (swTrigger(t) && !t.status) return false;
  const v = val(t.status || t.state);
  return v !== undefined && v !== null;
}

function pushMark(el, t) {
  if (swPush(t) && t.state && !SV.editing) el.dataset.push = t.state;
  else delete el.dataset.push;
}

// push button tiles (data-push = data point): pressed while the finger / mouse button is down
let pushEl = null;
function sendHold(id, down) {
  if (!id) return;
  if (SV.me && SV.me.control === false) return down && toast('Nur ansehen – du darfst hier nicht schalten', true);
  if (!SV.ws || SV.ws.readyState !== 1) return down && toast('Keine Verbindung zum ioBroker', true);
  // with PIN: no holding possible (the PIN dialog comes in between) -> one press of the set length
  if (SV.pinIds && SV.pinIds.has(id)) return down && send(id, true);
  SV.ws.send(JSON.stringify({ type: 'set', id, val: down, hold: true }));
}
document.addEventListener('pointerdown', e => {
  const el = e.target.closest && e.target.closest('[data-push]');
  if (!el || SV.editing || e.button > 0) return;
  pushEl = el;
  el.classList.add('pressed');
  sendHold(el.dataset.push, true);
});
function pushUp() {
  if (!pushEl) return;
  const el = pushEl;
  pushEl = null;
  el.classList.remove('pressed');
  sendHold(el.dataset.push, false);
}
document.addEventListener('pointerup', pushUp);
document.addEventListener('pointercancel', pushUp);
window.addEventListener('blur', pushUp);

function dimLevel(t) {
  return toNum(val(t.status || t.state));
}

function dimOn(t) {
  if (t.switchState && val(t.switchState) !== undefined && val(t.switchState) !== null) {
    if (!truthy(val(t.switchState))) return false;
  }
  return dimLevel(t) > 0 || (Boolean(t.switchState) && truthy(val(t.switchState)) && !t.state);
}

/** Blind position as percent open (0 = closed, 100 = open). */
function blindOpen(t) {
  const p = toNum(val(t.status || t.state));
  return pctClosed100(t) ? 100 - p : p;
}

/** Position data points: 100 % = closed? ("Auf/Ab umdrehen", swapped again by "Prozent umdrehen") */
function pctClosed100(t) {
  return Boolean(t.closed100) !== Boolean(t.posInvert);
}

function blindText(t) {
  const lock = blindLock(t);
  if (lock) return lockText(lock);
  const s = st(t.status || t.state);
  if (!s || s.missing || s.val === null || s.val === undefined) return '–';
  // an up/down object (true/false) says nothing about the position
  if (s.type === 'boolean' || typeof s.val === 'boolean') return '';
  const o = Math.round(blindOpen(t));
  // awning: "open" = retracted
  if (t.kind === 'awning') return o >= 99 ? 'Eingefahren' : o <= 1 ? 'Ausgefahren' : 100 - o + ' % ausgefahren';
  return o >= 99 ? 'Offen' : o <= 1 ? 'Zu' : o + ' % offen';
}

/** Words for the blind buttons (awning: retract / extend). */
function blindWords(t) {
  return t.kind === 'awning' ? ['Einfahren', 'Ausfahren'] : ['Auf', 'Ab'];
}

// ---------------- wind/rain lock (set by the adapter, sent as {type:'locks'}) ----------------

function tileKey(t) {
  for (const p of layout().pages) if (p.tiles.includes(t)) return p.id + '/' + t.id;
  return '';
}

function blindLock(t) {
  return t.type === 'blind' && SV.locks ? SV.locks[t._ref || tileKey(t)] || null : null;
}

function lockText(l) {
  if (!l.until) return '🔒 ' + l.reason;
  const s = Math.max(0, Math.round((l.until - Date.now()) / 1000));
  return '🔒 noch ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

/** Blind locked: say why instead of sending. */
function blindBlocked(t) {
  const l = blindLock(t);
  if (!l) return false;
  toast((t.kind === 'awning' ? 'Markise' : 'Rollladen') + ' gesperrt: ' + l.reason + (l.until ? ' – ' + lockText(l).replace('🔒 ', '') : ' (solange der Alarm ansteht)'), true);
  return true;
}

/** the server sends the remaining time; the end is counted with this device's clock */
function clientLocks(locks) {
  const out = {};
  for (const [k, l] of Object.entries(locks || {})) out[k] = { reason: l.reason, until: l.left ? Date.now() + l.left : null };
  return out;
}

function refreshLocked() {
  for (const p of layout() ? layout().pages : []) for (const t of p.tiles) if (t.type === 'blind' && (t.windAlarm || t.rainAlarm)) refresh(t.state || t.status);
}

// ---------------- gate ----------------

/** open | closed | moving | unknown from the end position data points */
function gateStatus(t) {
  const on = id => truthy(val(id));
  const known = id => id && val(id) !== undefined && val(id) !== null;
  if (!known(t.posOpen) && !known(t.posClosed)) return 'unknown';
  if (known(t.posOpen) && on(t.posOpen)) return 'open';
  if (known(t.posClosed) && on(t.posClosed)) return 'closed';
  if (t.posOpen && t.posClosed) return 'moving';
  return t.posOpen ? 'closed' : 'open';
}

function gateText(t) {
  if (t.gateKind === 'lock') return { open: 'Offen', closed: 'Versperrt', moving: 'Entriegelt', unknown: '' }[gateStatus(t)];
  return { open: 'Offen', closed: 'Geschlossen', moving: 'Fährt / Zwischenstellung', unknown: '' }[gateStatus(t)];
}

/** Open / close / stop with checks: already open or closed -> say so, nothing is sent. */
function gateCmd(t, dir) {
  const name = t.label || 'Das Tor';
  const stt = gateStatus(t);
  if (dir === 'open' && stt === 'open') return toast(name + ' ist schon offen');
  if (dir === 'close' && stt === 'closed') return toast(name + (t.gateKind === 'lock' ? ' ist schon versperrt' : ' ist schon zu'));
  const single = t.gateMode === 'single';
  const impulse = single ? t.single === 'impulse' : t.impulse;
  if (single && t.single === 'impulse' && dir !== 'stop' && (stt === 'unknown' || stt === 'moving')) {
    if (!confirm('Stellung von „' + name + '“ unbekannt. Impuls trotzdem senden? Das Tor fährt dann in die nächste Richtung oder bleibt stehen.')) return;
  } else if (t.confirm && dir !== 'stop' && !confirm(name + (dir === 'open' ? ' öffnen?' : t.gateKind === 'lock' ? ' versperren?' : ' schließen?'))) return;
  const id = dir === 'stop' ? t.stop : single ? t.state : dir === 'open' ? t.open : t.close;
  if (!id) return toast('Kein Datenpunkt für ' + (dir === 'open' ? 'Auf' : dir === 'close' ? 'Zu' : 'Stopp'), true);
  if (single && t.single === 'level' && dir !== 'stop') return send(id, dir === 'open');
  if (impulse) return pulse(id);
  send(id, true);
}

function pulse(id) {
  if (SV.me && SV.me.control === false) return toast('Nur ansehen – du darfst hier nicht schalten', true);
  if (!SV.ws || SV.ws.readyState !== 1) return toast('Keine Verbindung zum ioBroker', true);
  withPin(id, pin => SV.ws.send(JSON.stringify({ type: 'pulse', id, ms: 1000, pin })));
}

function gateButtons(t, big) {
  const b = (a, ic, txt) => '<button type="button" data-a="' + a + '" aria-label="' + txt + '">' + icon(ic) + (big ? txt : '') + '</button>';
  // motor lock: open / closed padlock instead of arrows
  if (t.gateKind === 'lock') return b('gopen', 'unlock', 'Aufsperren') + (t.stop ? b('gstop', 'stop', 'Stopp') : '') + b('gclose', 'lock', 'Zusperren');
  return b('gopen', 'up', 'Auf') + (t.stop ? b('gstop', 'stop', 'Stopp') : '') + b('gclose', 'down', 'Zu');
}

// ---------------- wallbox (adapter versicharge + surplus charging of energie) ----------------

const WB_MODES = { pv: 'PV', minpv: 'Min+PV', fast: 'Schnell', off: 'Aus', manual: 'Manuell' };

function wbModes(t) {
  const s = st(t.mode) || {};
  const map = s.states && typeof s.states === 'object' && Object.keys(s.states).length ? s.states : WB_MODES;
  return Object.entries(map).map(([k, v]) => [k, String(v)]);
}

function wbModeText(t) {
  const v = val(t.mode);
  const hit = wbModes(t).find(([k]) => k === String(v));
  return hit ? hit[1] : '';
}

function wbPower(t) {
  const v = Number(val(t.state));
  return t.state && val(t.state) !== null && val(t.state) !== undefined && Number.isFinite(v) ? v : null;
}

// OCPP connector status (ocpp adapter) in German
const OCPP_TEXT = {
  Available: 'Kein Auto angesteckt', Preparing: 'Auto angesteckt', Charging: 'Lädt', SuspendedEV: 'Auto angesteckt – Auto lädt nicht',
  SuspendedEVSE: 'Pausiert', Finishing: 'Laden beendet', Reserved: 'Reserviert', Unavailable: 'Nicht verfügbar', Faulted: 'Störung',
};

function wbStatusText(t) {
  const s = String(val(t.status) || '');
  return OCPP_TEXT[s] || s;
}

/** the car tile linked to a wallbox tile (any page) */
function wbCar(t) {
  if (!t.carTile) return null;
  for (const p of layout().pages) for (const x of p.tiles) if (x.id === t.carTile && x.type === 'car') return x;
  return null;
}

/** "Auto 63 % · 241 km" while a car is plugged in (or charging; unknown plug state counts as plugged) */
function wbCarLine(t) {
  const car = wbCar(t);
  if (!car) return '';
  const pv = t.plugged ? val(t.plugged) : undefined;
  const pluggedOff = pv === false || pv === 0 || pv === 'false' || /^(available|verfügbar|frei|nicht angesteckt|a)$/i.test(wbStatusText(t) || '');
  if (pluggedOff && !wbCharging(t)) return '';
  const c = carInfo(car);
  if (c.soc === null) return '';
  return (car.label || 'Auto') + ' ' + c.soc + ' %' + (c.range !== null ? ' · ' + Math.round(c.range) + ' km' : '');
}

function wbCharging(t) {
  const p = wbPower(t);
  return p !== null ? p >= 50 : /^Lädt/.test(wbStatusText(t));
}

function wbFault(t) {
  return /Fehler|Störung/.test(wbStatusText(t));
}

/** big value: power while charging, else the mode */
function wbBig(t) {
  const p = wbPower(t);
  if (wbCharging(t) && p !== null) return EnergyView.fmtW(p);
  return wbModeText(t) || (p !== null ? EnergyView.fmtW(p) : '–');
}

function wbLine(t) {
  const plugged = t.plugged ? val(t.plugged) : undefined;
  const plain = typeof plugged === 'string' && /^[A-Za-z]+$/.test(plugged) && OCPP_TEXT[plugged];
  const status = wbStatusText(t) || plain || String((plugged === undefined || plugged === null ? '' : truthy(plugged) ? 'Auto angesteckt' : 'Kein Auto angesteckt'));
  // while waiting the control's text says more ("Wartet auf Überschuss", "Startet in 0:40");
  // a limit (heat pump, import limit, "not ready in time") is shown while charging too
  const ctrl = t.ctrl ? String(val(t.ctrl) || '') : '';
  if (!ctrl || /Kein Auto/.test(status) || wbFault(t)) return status;
  return !wbCharging(t) || wbLimited(t) ? ctrl : status;
}

/** energie limits the car (heat pump runs, import limit) */
function wbLimited(t) {
  return Boolean(t.ctrl) && /Wärmepumpe|Bezugsgrenze/.test(String(val(t.ctrl) || ''));
}

function wbModeButtons(t) {
  const cur = String(val(t.mode));
  return wbModes(t).map(([k, v]) => '<button type="button" data-a="wbmode" data-v="' + esc(k) + '"' + (k === cur ? ' class="primary"' : '') + '>' + esc(v) + '</button>').join('');
}

/** manual current (only when energie does not control: mode Manuell or no mode data point) */
function wbManual(t) {
  return t.current && (!t.mode || String(val(t.mode)) === 'manual');
}

function wbCurrentStep(t, d) {
  const s = st(t.current) || {};
  const max = Number.isFinite(Number(s.max)) && Number(s.max) >= 6 ? Number(s.max) : 32;
  const cur = Number(val(t.current)) || 0;
  const next = d > 0 ? (cur < 6 ? 6 : Math.min(max, Math.floor(cur) + 1)) : cur <= 6 ? 0 : Math.ceil(cur) - 1;
  send(t.current, next);
}

function blindWrite(t, openPercent) {
  if (blindBlocked(t)) return;
  const s = st(t.state);
  if (s && s.type === 'boolean') {
    // up/down object (KNX DPT 1.008: false = up, true = down); "Auf/Ab umdrehen" swaps it
    if (openPercent > 0 && openPercent < 100) return toast('Zwischenwerte gehen nur mit einem Positions-Datenpunkt (%)', true);
    const down = openPercent === 0;
    return send(t.state, t.closed100 ? !down : down);
  }
  send(t.state, pctClosed100(t) ? 100 - openPercent : openPercent);
}

function lastLevel(t) {
  try {
    return Number(localStorage.getItem('sv.level.' + t.state)) || 100;
  } catch (e) {
    return 100;
  }
}

function rememberLevel(t, v) {
  if (v > 0) {
    try {
      localStorage.setItem('sv.level.' + t.state, String(v));
    } catch (e) {
      // ignore
    }
  }
}

function toggle(t) {
  if (t.type === 'switch') {
    if (!t.state) return toast('Kein Datenpunkt eingestellt', true);
    const on = switchOn(t);
    send(t.state, t.invert ? on : !on);
  } else if (t.type === 'dimmer') {
    const on = dimOn(t);
    if (t.switchState) {
      send(t.switchState, !on);
      if (!on && t.state && dimLevel(t) === 0) send(t.state, lastLevel(t));
    } else if (t.state) {
      if (on) rememberLevel(t, dimLevel(t));
      send(t.state, on ? 0 : lastLevel(t));
    }
  }
}

function press(t) {
  if (!t.state) return toast('Kein Datenpunkt eingestellt', true);
  if (t.confirm && !confirm((t.label || 'Aktion') + ' wirklich auslösen?')) return;
  const v = t.value === undefined || t.value === '' ? true : t.value;
  send(t.state, v);
}

// ---------------- heating circuits: one tile, several circuits to switch between ----------------

const CIRC_KEYS = ['state', 'setStatus', 'status', 'humidity', 'mode', 'modeStatus', 'heating', 'window'];

/** [{label, state, …}] - the tile's own fields are circuit 1; null without extra circuits */
function thermoCircuits(t) {
  if (!Array.isArray(t.circuits) || !t.circuits.length) return null;
  const pick = (c, label) => Object.assign({ label, modes: c.modes || '' }, ...CIRC_KEYS.map(k => ({ [k]: c[k] || '' })));
  return [pick(t, t.circLabel || 'Kreis 1')].concat(t.circuits.map((c, i) => pick(c, c.label || 'Kreis ' + (i + 2))));
}

/** chosen circuit per tile and device */
function circKey(t) {
  return 'sv.circ.' + t.id + '.' + (t.label || '');
}

function circIndex(t, n) {
  try {
    return Math.min(n - 1, Math.max(0, Number(localStorage.getItem(circKey(t))) || 0));
  } catch (e) {
    return SV.circ && SV.circ[circKey(t)] ? Math.min(n - 1, SV.circ[circKey(t)]) : 0;
  }
}

/** the tile as seen with its chosen circuit (all display and control code works on this) */
function thermoCur(t) {
  const list = thermoCircuits(t);
  if (!list) return t;
  const i = circIndex(t, list.length);
  const out = { ...t, _circ: i, _circs: list };
  for (const k of CIRC_KEYS) out[k] = list[i][k];
  // mode texts belong to the circuit (FBH: 4 = Normal, radiators: 2 = Normal)
  out.modes = list[i].modes;
  return out;
}

function circSwitch(t, i) {
  const list = t.type === 'alarm' ? alarmAreas(t) : t.type === 'radio' ? radioRooms(t) : thermoCircuits(t);
  if (!list) return;
  const n = ((i % list.length) + list.length) % list.length;
  try {
    localStorage.setItem(circKey(t), String(n));
  } catch (e) {
    SV.circ = SV.circ || {};
    SV.circ[circKey(t)] = n;
  }
  const sheetOpen = document.querySelector('.sheet[data-tile="' + CSS.escape(t.id) + '"]');
  renderPage();
  renderSide();
  if (sheetOpen) openSheet(t);
}

/** ‹ circuit › on the tile, or chips in the sheet */
function circSwitcher(c, chips) {
  if (!c._circs) return '';
  if (chips) return '<div class="row modes circs">' + c._circs.map((x, i) => '<button type="button" data-a="circsel" data-v="' + i + '"' + (i === c._circ ? ' class="primary"' : '') + '>' + esc(x.label) + '</button>').join('') + '</div>';
  return '<div class="circsw"><button type="button" data-a="circ" data-v="-1" aria-label="voriger Kreis">‹</button><span>' + esc(c._circs[c._circ].label) + '</span><button type="button" data-a="circ" data-v="1" aria-label="nächster Kreis">›</button></div>';
}

function thermoStep(t, dir) {
  const step = t.step || 0.5;
  // an unknown setpoint used to count as 0 and jumped to the minimum (10 °C) - now the other data point, else nothing
  const num = id => {
    const v = id ? val(id) : null;
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') return NaN;
    return typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.'));
  };
  const cur = [thermoSetId(t), t.state, t.setStatus].map(num).find(Number.isFinite);
  if (cur === undefined) {
    toast('Sollwert unbekannt – nichts gesendet', true);
    return;
  }
  const s = st(t.state) || {};
  // the tile's limits and the data point's own (e.g. hot water min 35 in a tile whose rooms allow 10) - the narrower wins
  const lim = (a, b, pick) => [a, b].filter(x => x !== undefined && x !== null && x !== '' && Number.isFinite(Number(x))).map(Number).reduce((x, y) => (x === undefined ? y : pick(x, y)), undefined);
  let min = lim(t.min, s.min, Math.max);
  let max = lim(t.max, s.max, Math.min);
  if (min !== undefined && max !== undefined && min > max) {
    // the tile's range is meant for other circuits (rooms 10-30, hot water 35-60): the data point's own range counts
    min = lim(s.min, undefined, Math.max);
    max = lim(s.max, undefined, Math.min);
  }
  let next = Math.round((cur + dir * step) * 100) / 100;
  if (min !== undefined) next = Math.max(min, next);
  if (max !== undefined) next = Math.min(max, next);
  send(t.state, next);
}

/** Setpoint shown: the controller's feedback when there is one (until a command is pending). */
function thermoSetId(t) {
  const cmd = st(t.state);
  if (!t.setStatus || (cmd && cmd.ack === false && Date.now() - (cmd.ts || 0) < 10000)) return t.state;
  return t.setStatus;
}

/**
 * Mode buttons as [[value, text]]: own texts, texts of the data point that is written ("Betriebsart umschalten"),
 * or KNX HVAC modes. Never from the feedback/status data point - its numbers may mean something else
 * (Ochsner: status 1 = Normal Heizbetrieb, mode 1 = Automatik).
 */
function thermoModes(t) {
  let map = parseTexts(t.modes);
  if (!Object.keys(map).length) {
    const s = st(t.mode) || {};
    map = s.states && typeof s.states === 'object' && Object.keys(s.states).length ? s.states : { 1: 'Komfort', 2: 'Standby', 3: 'Nacht', 4: 'Frostschutz' };
  }
  return Object.entries(map).map(([k, v]) => [k, String(v)]);
}

/** button to highlight: the value of the mode data point itself */
function thermoModeKey(t) {
  if (!t.mode) return '';
  const v = val(t.mode);
  return v === null || v === undefined ? '' : String(v);
}

/** mode shown as text: the feedback/status data point with its own texts, else the mode data point */
function thermoMode(t) {
  if (t.modeStatus) {
    const v = val(t.modeStatus);
    if (v === null || v === undefined) return { key: '', text: '–' };
    const s = st(t.modeStatus) || {};
    const text = s.states && typeof s.states === 'object' && s.states[String(v)] !== undefined ? String(s.states[String(v)]) : null;
    return { key: String(v), text: text || String(v) };
  }
  if (!t.mode) return null;
  const k = thermoModeKey(t);
  if (k === '') return { key: '', text: '–' };
  const hit = thermoModes(t).find(([x]) => x === k);
  return { key: k, text: hit ? hit[1] : k };
}

/** Heating: on/off data point or valve position in %. */
function thermoHeat(t) {
  if (!t.heating) return null;
  const v = val(t.heating);
  if (typeof v === 'number' || (typeof v === 'string' && v !== '' && Number.isFinite(Number(v)))) {
    const n = Math.round(Number(v));
    return { on: n > 0, text: n > 0 ? 'Heizt ' + n + ' %' : 'Ventil zu' };
  }
  return { on: truthy(v), text: truthy(v) ? 'Heizt' : 'Heizt nicht' };
}

function thermoWindowOpen(t) {
  return Boolean(t.window) && truthy(val(t.window));
}

/** Short info for tiles and rows: mode, humidity, heating, window. */
function thermoChips(t) {
  const out = [];
  const m = thermoMode(t);
  if (m) out.push(m.text);
  if (t.humidity) out.push(fmt({ decimals: 0, unit: '%' }, t.humidity).text + ' % rF');
  const h = thermoHeat(t);
  if (h && h.on) out.push('🔥');
  if (thermoWindowOpen(t)) out.push('Fenster offen');
  return out;
}

function sendMode(t, key) {
  const s = st(t.mode) || {};
  send(t.mode, s.type !== 'string' && key !== '' && Number.isFinite(Number(key)) ? Number(key) : key);
}

/** Highlight state of a tile: 'on', 'alert' or ''. */
// ---------------- window overview ----------------

/** "3 Min.", "4 Std. 8 Min.", "12 Tage 18 Std." */
function since(ts) {
  if (!ts) return '';
  const m = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (m < 1) return 'gerade eben';
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const min = m % 60;
  if (d) return d + (d === 1 ? ' Tag ' : ' Tage ') + h + ' Std.';
  if (h) return h + ' Std. ' + min + ' Min.';
  return min + ' Min.';
}

/** Status of each window (www/winlogic.js, shared with the adapter's window messages). */
function windowStates(t) {
  return WinLogic.states(t, st);
}

const WIN_RANK = WinLogic.RANK;

function windowEntries(t) {
  return WinLogic.entries(windowStates(t), WinLogic.words(t));
}

/** symbol of a window row: the tile's own per state, else the window symbols */
function winIcon(t, status) {
  if (status === 'open') return t.iconOpen || 'win-open';
  if (status === 'tilt') return t.iconTilt || 'win-tilt';
  return t.iconClosed || 'win-closed';
}

const WIN_TEXT = WinLogic.TEXT;

/** "Warnen, wenn" of the window tile is true (e.g. rain, alarm system armed) and something is open or tilted */
function windowsWarn(t) {
  return WinLogic.warn(t, st, windowStates(t));
}

/** data points of tiles with an on / off delay (no optimistic display for them) */
function delayedIds() {
  const l = layout();
  if (SV._delayed && SV._delayed.layout === l) return SV._delayed.ids;
  const ids = new Set();
  for (const p of l.pages) for (const t of p.tiles) {
    if ((t.type === 'switch' || t.type === 'dimmer') && (t.onDelay > 0 || t.offDelay > 0)) [t.state, t.switchState].filter(Boolean).forEach(id => ids.add(id));
  }
  SV._delayed = { layout: l, ids };
  return ids;
}

// ---------------- delayed switching (on / off delay, auto off; runs in the adapter) ----------------

function pendInfo(t) {
  const p = (SV.pending || {})[t._ref || tilePage(t) + '/' + t.id];
  return p && p.at > Date.now() ? p : null;
}

function pendText(p) {
  const s = Math.max(0, Math.ceil((p.at - Date.now()) / 1000));
  const clock = s >= 60 ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' min' : s + ' s';
  return (p.on ? 'Ein in ' : 'Aus in ') + clock;
}

function pendHtml(t) {
  const p = pendInfo(t);
  return p ? '<div class="pend" data-pend="' + p.at + '" data-on="' + (p.on ? 1 : 0) + '">⏱ ' + pendText(p) + '</div>' : '';
}

function refreshPending() {
  for (const el of document.querySelectorAll('.tile.switch, .tile.dimmer, .tile.blind')) {
    const t = findTile(el.dataset.page, el.dataset.tile);
    if (t) fillTile(el, t);
  }
}

// count down every second; a finished one disappears with the next redraw
setInterval(() => {
  for (const el of document.querySelectorAll('.pend[data-pend]')) {
    const p = { at: Number(el.dataset.pend), on: el.dataset.on === '1' };
    if (p.at <= Date.now()) el.remove();
    else el.textContent = '⏱ ' + pendText(p);
  }
}, 1000);

// ---------------- car ----------------

function carNum(id) {
  const v = val(id);
  const n = v === null || v === undefined || v === '' ? NaN : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** charge level, range, charging text and a short line for the tile */
function carInfo(t) {
  const soc = carNum(t.soc);
  const range = carNum(t.range);
  const chg = CarLogic.chargeText(st(t.charging));
  const charging = CarLogic.charging(st(t.charging));
  const plug = CarLogic.plugged(st(t.plugged));
  const parts = [];
  if (range !== null) parts.push(Math.round(range) + ' km');
  if (charging) parts.push('lädt' + (carNum(t.power) ? ' ' + String(Math.round(carNum(t.power) * 10) / 10).replace('.', ',') + ' kW' : ''));
  else if (plug === true) parts.push('angesteckt');
  return { soc: soc === null ? null : Math.round(soc), range, chg, charging, plug, line: parts.join(' · ') };
}

/** "vor 12 min" for the data time (number ms / s or text) */
function carAge(v) {
  if (v === null || v === undefined || v === '') return '';
  let ts = typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v);
  if (!Number.isFinite(ts)) return String(v);
  return since(ts);
}

function carSheet(t) {
  const c = carInfo(t);
  const row = (label, text) => (text !== '' && text !== null && text !== undefined ? '<div class="mrow"><span>' + label + '</span><b>' + esc(String(text)) + '</b></div>' : '');
  const locked = t.locked ? (val(t.locked) === null || val(t.locked) === undefined ? '' : truthy(val(t.locked)) || /lock/i.test(String(val(t.locked))) && !/unlock/i.test(String(val(t.locked))) ? 'ja' : 'nein') : '';
  const lat = carNum(t.lat);
  const lon = carNum(t.lon);
  const btn = (a, id, on, off) => (id ? '<button type="button" data-a="' + a + '"' + (truthy(val(id)) ? ' class="primary"' : '') + '>' + (truthy(val(id)) ? on : off) + '</button>' : '');
  const buttons = btn('carclim', t.climate, 'Klima aus', 'Klima ein') + btn('carcharge', t.charge, 'Laden stoppen', 'Laden starten');
  return '<div class="bigval">' + (c.soc !== null ? c.soc + ' %' : '–') + '</div>' +
    '<div class="carbar big"><span style="width:' + (c.soc || 0) + '%"></span>' + (carNum(t.target) ? '<i style="left:' + carNum(t.target) + '%"></i>' : '') + '</div>' +
    row('Reichweite', c.range !== null ? Math.round(c.range) + ' km' : '') +
    row('Laden', c.chg) +
    row('Ladeleistung', carNum(t.power) !== null && c.charging ? String(Math.round(carNum(t.power) * 10) / 10).replace('.', ',') + ' kW' : '') +
    row('Stecker', c.plug === null ? '' : c.plug ? 'angesteckt' : 'nicht angesteckt') +
    row('Ziel-Ladestand', carNum(t.target) !== null ? Math.round(carNum(t.target)) + ' %' : '') +
    row('Verriegelt', locked) +
    row('Kilometerstand', carNum(t.mileage) !== null ? Math.round(carNum(t.mileage)).toLocaleString('de-DE') + ' km' : '') +
    row('Daten von', t.updated && carAge(val(t.updated)) ? 'vor ' + carAge(val(t.updated)) : '') +
    (lat !== null && lon !== null ? '<div class="row"><a class="btnlink" href="https://www.openstreetmap.org/?mlat=' + lat + '&mlon=' + lon + '#map=17/' + lat + '/' + lon + '" target="_blank" rel="noopener">📍 Wo steht das Auto?</a></div>' : '') +
    (buttons ? '<div class="row">' + buttons + '</div>' : '');
}

// ---------------- robot (vacuum / lawn mower) ----------------

/** status line, battery, error for tile / row / marker */
function robotInfo(t) {
  const s = st(t.status);
  const err = RobotLogic.hasError(st(t.error));
  const b = Number(val(t.battery));
  const off = t.connected && val(t.connected) === false;
  let line = RobotLogic.statusText(t, s) || '–';
  if (off) line = 'Keine Verbindung';
  // error text from the data point's states (dreame: 68 = "Wischpad entfernen"), else the code
  const e = st(t.error);
  const errText = err ? (e && e.states && e.states[String(e.val)] !== undefined ? String(e.states[String(e.val)]) : 'Störung ' + val(t.error)) : '';
  if (err) line = errText;
  return { line, status: RobotLogic.statusText(t, s) || '', errText, error: err, battery: t.battery && Number.isFinite(b) ? Math.round(b) : null, working: RobotLogic.working(t, s) };
}

/** web:/path -> the web adapter on the host SmartView was opened from */
function robotMapUrl(t) {
  const u = String(t.mapUrl || '');
  if (!u.startsWith('web:')) return u;
  const w = SV.web || { port: 8082, secure: false };
  // inside the https app only an https page can be shown: a web instance with HTTPS, if there is one
  if (location.protocol === 'https:' && w.sslPort) return 'https://' + location.hostname + ':' + w.sslPort + u.slice(4);
  return (w.secure ? 'https:' : 'http:') + '//' + location.hostname + ':' + w.port + u.slice(4);
}

function robotMapImage(t) {
  let v = String(val(t.mapImage) || '');
  if (v && !/^(data:|https?:)/.test(v)) v = 'data:image/png;base64,' + v;
  return v;
}

function robotMap(t) {
  // from outside (Tailscale / relay / VPS) only SmartView itself is reachable, not the web adapter's map page ->
  // the map picture from the data point instead (it comes through SmartView)
  const away = Boolean(SV.me && SV.me.external);
  if (t.mapMode === 'url' && t.mapUrl && away) {
    const v = t.mapImage ? robotMapImage(t) : '';
    return '<div class="robmap">' + (v ? '<img class="robimg" src="' + esc(v) + '" alt="Karte">' : '') +
      '<p class="hint">' + (v ? 'Von unterwegs: Kartenbild statt Live-Karte (die Live-Karte gibt es nur zu Hause).'
        : 'Die Live-Karte gibt es nur zu Hause. Für unterwegs in der Kachel ein „Kartenbild (Datenpunkt)“ wählen.') + '</p></div>';
  }
  if (t.mapMode === 'url' && t.mapUrl) {
    const url = robotMapUrl(t);
    // an http page cannot be shown inside an https page (iPhone app): offer it in its own window
    const blocked = location.protocol === 'https:' && url.startsWith('http:');
    return '<div class="robmap">' + (blocked ? '<p class="hint">Die Karte kommt vom web-Adapter über http – in der https-App kann der Browser sie nicht einbetten. ' +
      (SV.web && SV.web.sslPort ? '' : 'SmartView findet keine eingeschaltete web-Instanz mit HTTPS. ') +
      'Abhilfe: eine zweite web-Instanz mit „Sicher (HTTPS)“ und dem Let\'s-Encrypt-Zertifikat anlegen und einschalten, danach diese Seite neu laden. Bis dahin:</p>' :
      '<iframe class="robframe" data-src="' + esc(url) + '" src="' + esc(url) + '" loading="lazy"></iframe>') +
      '<a class="btnlink" href="' + esc(url) + '" target="_blank" rel="noopener">Karte groß öffnen</a></div>';
  }
  if (t.mapMode === 'image' && t.mapImage) {
    const v = robotMapImage(t);
    return v ? '<div class="robmap"><img class="robimg" src="' + esc(v) + '" alt="Karte"></div>' : '';
  }
  if (t.mapMode === 'gps' && t.mapImg) {
    const cal = RobotLogic.parseCal(t.cal);
    if (!cal) return '<div class="robmap"><img class="robimg" src="files/' + encodeURIComponent(t.mapImg) + '" alt=""><p class="hint">Bild noch nicht eingemessen (✎ Kachel → Karte).</p></div>';
    const pos = RobotLogic.toXY(cal, val(t.lat), val(t.lon));
    const track = RobotLogic.parseTrack(val(t.track)).map(p => RobotLogic.toXY(cal, p.lat, p.lon)).filter(Boolean);
    const svg = '<svg class="robtrack" viewBox="0 0 100 100" preserveAspectRatio="none">' +
      (track.length > 1 ? '<polyline points="' + track.map(p => p.x.toFixed(2) + ',' + p.y.toFixed(2)).join(' ') + '"/>' : '') + '</svg>';
    const dot = pos ? '<span class="robdot" style="left:' + pos.x.toFixed(2) + '%;top:' + pos.y.toFixed(2) + '%">' + icon(tileIcon(t)) + '</span>' : '';
    return '<div class="robmap gps"><img class="robimg" src="files/' + encodeURIComponent(t.mapImg) + '" alt="">' + svg + dot + '</div>';
  }
  return '';
}

/** start / pause / home right on the tile (the sheet has all of them) */
function robotButtons(t, r) {
  const b = (k, ic, title) => (t[k] ? '<button type="button" data-a="rob" data-v="' + k + '" aria-label="' + title + '" title="' + title + '">' + icon(ic) + '</button>' : '');
  const mower = t.robotKind === 'mower';
  const html = b('start', 'play', mower ? 'Mähen' : 'Saugen') + b('pause', 'pause', 'Pause') + b('home', 'home', mower ? 'Parken' : 'Zur Station');
  return html ? '<div class="ctl">' + html + '</div>' : '';
}

function robotSheet(t) {
  const r = robotInfo(t);
  const mower = t.robotKind === 'mower';
  const btn = (k, text, primary) => (t[k] ? '<button type="button" data-a="rob" data-v="' + k + '"' + (primary ? ' class="primary"' : '') + '>' + text + '</button>' : '');
  const areas = (t.areas || []).length && t.areaId && t.areaStart ? '<div class="robareas">' + t.areas.map(a => '<button type="button" data-a="robarea" data-v="' + esc(a.id) + '">' + (mower ? 'Mähen: ' : 'Reinigen: ') + esc(a.label) + '</button>').join('') + '</div>' : '';
  const canConfirm = t.confirm && r.error && (!t.confirmable || truthy(val(t.confirmable)));
  const zones = (t.zones || []).length ? '<div class="robzones"><div class="mrow"><span>Sperrzonen' + (truthy(val(t.dirty)) ? ' (werden abgeglichen)' : '') + '</span></div>' +
    t.zones.map((z, i) => {
      const on = truthy(val(z.state));
      return '<div class="mrow"><span>' + esc(z.label) + '</span><button type="button" data-a="robzone" data-v="' + i + '"' + (on ? ' class="primary"' : '') + '>' + (on ? 'aktiv' : 'aus') + '</button></div>';
    }).join('') + '</div>' : '';
  return '<div class="bigval">' + esc(r.status || r.line) + '</div>' +
    (r.error ? '<div class="robwarn">⚠ ' + esc(r.errText) + '</div>' : '') +
    (canConfirm ? '<div class="row"><button type="button" data-a="rob" data-v="confirm" class="primary">Fehler quittieren</button></div>' : '') +
    (r.battery !== null ? '<div class="mrow"><span>Akku</span><b>' + r.battery + ' %</b></div>' : '') +
    '<div class="row robbtns">' + btn('start', mower ? 'Mähen' : 'Saugen', !r.working) + btn('resume', 'Nach Plan') + btn('pause', 'Pause') +
    btn('stop', 'Stopp') + btn('home', mower ? 'Parken' : 'Zur Station', r.working) + btn('homeNext', 'Parken bis Plan') + '</div>' + areas + robotRooms(t) + zones + robotMap(t);
}

/** rooms picked in the sheet (per tile, kept over re-renders); first time = the switches as the adapter has them */
function robotPicked(t) {
  SV.robRooms = SV.robRooms || {};
  const key = t._ref || tilePage(t) + '/' + t.id;
  if (!SV.robRooms[key]) SV.robRooms[key] = new Set((t.segRooms || []).filter(r => truthy(val(r.state))).map(r => r.state));
  return SV.robRooms[key];
}

/** Roborock: rooms as chips (several at once), then "Räume reinigen" */
function robotRooms(t) {
  if (!(t.segRooms || []).length || !t.segStart) return '';
  const picked = robotPicked(t);
  const floors = [...new Set(t.segRooms.map(r => r.floor))];
  const chip = r => '<button type="button" data-a="robroom" data-v="' + esc(r.state) + '"' + (picked.has(r.state) ? ' class="primary"' : '') + '>' + esc(r.label) + '</button>';
  const n = t.segRooms.filter(r => picked.has(r.state)).length;
  return '<div class="robrooms"><div class="mrow"><span>Räume</span></div>' +
    floors.map(f => (f ? '<div class="robfloor muted">' + esc(f) + '</div>' : '') + '<div class="robareas">' + t.segRooms.filter(r => r.floor === f).map(chip).join('') + '</div>').join('') +
    (floors.length > 1 ? '<p class="hint">Räume einer Etage auf einmal – der Roboter muss auf dieser Etage stehen.</p>' : '') +
    '<div class="row"><button type="button" data-a="robclean" class="primary"' + (n ? '' : ' disabled') + '>' + (n ? (n === 1 ? '1 Raum' : n + ' Räume') + ' reinigen' : 'Räume antippen, dann reinigen') + '</button></div></div>';
}

// ---------------- color light (RGBW) ----------------

/** key the adapter knows the tile by (a link acts through its original) */
function colorKey(t) {
  return t._ref || tilePage(t) + '/' + t.id;
}

/** what the light shows: on, brightness, css color, name of the preset (or Farbwechsel / Farbe) */
function colorInfo(t) {
  const cur = ColorLogic.current(t, val, id => (st(id) || {}).max);
  const colors = ColorLogic.parseColors(t.colors);
  const s = (SV.colors || {})[colorKey(t)] || {};
  const hasW = Boolean(t.white) || Boolean(t.rgb && (ColorLogic.parseColor(val(t.rgb)) || {}).w !== undefined);
  const idx = s.fx ? colors.findIndex(c => c.fx) : ColorLogic.matchPreset(colors, cur, hasW);
  const name = s.fx ? (idx >= 0 ? colors[idx].label : 'Farbwechsel') : idx >= 0 ? colors[idx].label : 'Farbe';
  return { ...cur, colors, idx, fx: Boolean(s.fx), name };
}

function colorText(t, c) {
  c = c || colorInfo(t);
  return c.on ? c.name + (c.bright !== null ? ' · ' + Math.round(c.bright) + ' %' : '') : 'Aus';
}

/** symbol in the light's color while on (color changer: rainbow) */
function colorIc(t, c) {
  const style = c.on ? (c.fx ? ' style="color:#e040fb"' : c.css ? ' style="color:' + c.css + '"' : '') : '';
  return '<span class="tic' + (c.fx && c.on ? ' cfx' : '') + '"' + style + '>' + tileIc(t) + '</span>';
}

/** css of a preset button */
function presetCss(c) {
  if (c.fx) return 'background:conic-gradient(red,yellow,lime,cyan,blue,magenta,red)';
  const rgb = ColorLogic.rgbOnly(c);
  return 'background:' + ColorLogic.rgbHex(rgb);
}

function colorSheet(t) {
  const c = colorInfo(t);
  const presets = c.colors.map((p, i) => '<button type="button" class="cpre' + (i === c.idx && c.on ? ' active' : '') + '" data-a="cpre" data-v="' + i + '">' +
    '<span class="cdot" style="' + presetCss(p) + '"></span>' + esc(p.label) + '</button>').join('');
  const own = t.rgb || t.red ? '<label class="cown">Eigene Farbe <input type="color" data-kind="rgb" value="' + ColorLogic.rgbHex(c.rgb) + '"></label>' : '';
  return '<div class="bigval" data-out>' + esc(colorText(t, c)) + '</div>' +
    (t.bright ? '<input type="range" data-kind="bright" min="1" max="100" step="1" value="' + Math.round(c.bright || 0) + '" aria-label="Helligkeit">' : '') +
    '<div class="cpresets">' + presets + '</div>' + own +
    '<div class="row"><button type="button" data-a="coff">Aus</button><button type="button" data-a="con" class="primary">Ein</button></div>';
}

function colorCmd(t, action, arg) {
  if (SV.me && SV.me.control === false) return toast('Nur ansehen – du darfst hier nicht schalten', true);
  if (!SV.ws || SV.ws.readyState !== 1) return toast('Keine Verbindung zum ioBroker', true);
  withPin(t.state || t.bright || t.rgb, pin => SV.ws.send(JSON.stringify({ type: 'color', key: colorKey(t), action, arg, pin })));
}

/** the adapter's color changer started / stopped */
function refreshColors() {
  for (const el of document.querySelectorAll('.tile.color, .lrow.color, .marker.color')) {
    const t = findTile(el.dataset.page, el.dataset.tile);
    if (!t) continue;
    if (el.classList.contains('lrow')) fillRow(el, t);
    else if (el.classList.contains('marker')) fillMarker(el, t);
    else fillTile(el, t);
  }
  if (SV.sheet && SV.sheet.tile && SV.sheet.tile.type === 'color') {
    const sh = document.querySelector('.sheet');
    if (sh) fillSheet(sh, SV.sheet.tile);
  }
}

// ---------------- ventilation (stages via contacts, lock, automatic - runs in the adapter) ----------------

function ventKey(t) {
  return t._ref || tilePage(t) + '/' + t.id;
}

/** {stage shown, label, line, cls, s (adapter status), lock} */
function ventInfo(t) {
  const s = (SV.vents || {})[ventKey(t)] || null;
  const act = VentLogic.actual(t, val);
  const lk = VentLogic.lock(t, val, Boolean(s && s.reason));
  const stage = act !== null && act >= 0 ? act : s ? s.eff : 0;
  let line = '';
  let cls = '';
  const boostLeft = s && s.boostUntil ? s.boostUntil - (Date.now() + (SV.ventOff || 0)) : 0;
  if (s && s.reason) {
    line = 'Gesperrt: ' + s.reason;
    cls = 'warn';
  } else if (!s && !lk.allowed) {
    line = 'Gesperrt: ' + lk.reason;
    cls = 'warn';
  } else if (act === -1) {
    line = 'Kontakte passen zu keiner Stufe';
    cls = 'bad';
  } else if (boostLeft > 0) {
    line = 'Stoßlüften noch ' + Math.max(1, Math.ceil(boostLeft / 60000)) + ' min';
  } else if (s && s.mode === 'auto') {
    line = 'Automatik' + (t.aq ? ' · ' + fmt({}, t.aq).text + (fmt({}, t.aq).unit ? ' ' + fmt({}, t.aq).unit : '') : '');
  }
  return { stage, label: act === -1 ? '?' : VentLogic.stageLabel(t, stage), line, cls, s, lock: lk, boost: boostLeft > 0 };
}

function ventCmd(t, action, arg) {
  if (SV.me && SV.me.control === false) return toast('Nur ansehen – du darfst hier nicht schalten', true);
  if (!SV.ws || SV.ws.readyState !== 1) return toast('Keine Verbindung zum ioBroker', true);
  withPin((t.outputs || [])[0], pin => SV.ws.send(JSON.stringify({ type: 'vent', key: ventKey(t), action, arg, pin })));
}

function ventSheet(t) {
  const v = ventInfo(t);
  const mode = v.s ? v.s.mode : '';
  const st = VentLogic.stages(t);
  const btn = (a, label, on, val0) => '<button type="button" data-a="' + a + '"' + (val0 !== undefined ? ' data-v="' + val0 + '"' : '') + (on ? ' class="primary"' : '') + '>' + esc(label) + '</button>';
  const info = [];
  if (t.temp) {
    const f = fmt({ decimals: 1 }, t.temp);
    info.push(['Außentemperatur', esc(f.text) + ' ' + esc(f.unit || '°C')]);
  }
  if (t.pump) info.push(['Heizungspumpe', v.lock.pump === null ? '–' : v.lock.pump ? '<span class="ok">läuft</span>' : 'steht']);
  if (t.temp || t.pump) info.push(['Freigabe', v.lock.allowed ? '<span class="ok">ja</span>' : '<span class="bad">nein</span>']);
  if (t.aq) {
    const f = fmt({}, t.aq);
    info.push(['Luftqualität', esc(f.text) + (f.unit ? ' ' + esc(f.unit) : '')]);
  }
  if (mode === 'auto' && v.s && v.s.auto) info.push(['Automatik will', esc(VentLogic.stageLabel(t, v.s.auto))]);
  return '<div class="bigval" data-out>' + esc(v.label) + '</div>' +
    (v.line ? '<p class="' + (v.cls === 'bad' ? 'bad' : v.cls === 'warn' ? 'warntxt' : 'muted') + '" style="text-align:center;margin:4px 0 0">' + esc(v.line) + '</p>' : '') +
    '<div class="row modes">' + btn('voff', 'Aus', mode === 'off' && !v.boost) + st.map(x => btn('vstage', x.label, mode === 'manual' && v.s.stage === x.n && !v.boost, x.n)).join('') + '</div>' +
    '<div class="row">' + (t.aq ? btn('vauto', 'Automatik', mode === 'auto' && !v.boost) : '') + (v.boost ? btn('vboostoff', 'Stoßlüften beenden', true) : btn('vboost', 'Stoßlüften (' + (t.boostMin || 30) + ' min)')) + '</div>' +
    (info.length ? '<div class="mrows sheetrows">' + info.map(([k, x]) => '<div class="mrow"><span>' + k + '</span><b>' + x + '</b></div>').join('') + '</div>' : '');
}

function refreshVents() {
  for (const el of document.querySelectorAll('.tile.vent, .lrow.vent, .marker.vent')) {
    const t = findTile(el.dataset.page, el.dataset.tile);
    if (!t) continue;
    if (el.classList.contains('lrow')) fillRow(el, t);
    else if (el.classList.contains('marker')) fillMarker(el, t);
    else fillTile(el, t);
  }
  if (SV.sheet && SV.sheet.tile && SV.sheet.tile.type === 'vent') {
    const sh = document.querySelector('.sheet');
    if (sh) fillSheet(sh, SV.sheet.tile);
  }
}

// ---------------- waste collection (iCal, fetched by the adapter) ----------------

function wasteData(t, pageId) {
  const key = t._ref || ((tilePage(t) || pageId) + '/' + t.id);
  return (SV.waste || {})[key] || null;
}

/** tile / sheet content: next collection days with coloured dots; `full` = all of the next 60 days + status */
function wasteHtml(t, pageId, full) {
  const d = wasteData(t, pageId);
  const today = WasteLogic.dayKey(new Date());
  const tomorrow = WasteLogic.addDays(today, 1);
  const days = WasteLogic.days(d ? d.entries : [], today, full ? 60 : t.wasteDays || 14, t.hide);
  const multi = new Set((t.sources || []).map(x => x.label)).size > 1;
  const first = days[0];
  const sum = !d ? 'wird geladen …' : first ? WasteLogic.dayText(first.date, today) : d.error ? 'Fehler' : 'keine Termine';
  const soon = first && (first.date === today || first.date === tomorrow);
  const row = day => '<div class="wday' + (day.date === today ? ' today' : day.date === tomorrow ? ' tomorrow' : '') + '">' +
    '<span class="wdate">' + esc(WasteLogic.dayText(day.date, today)) + '</span><span class="witems">' +
    day.items.map(it => '<span class="wbin"><i style="background:' + it.kind.color + '"></i>' + esc(it.title) +
      (multi && it.source ? ' <small>' + esc(it.source) + '</small>' : '') + '</span>').join('') + '</span></div>';
  const list = full ? days : days.slice(0, 6);
  return '<div class="whead">' + tileIc(t) + '<span class="grow">' + esc(full ? t.label || 'Müllabfuhr' : tlabel(t, 'Müllabfuhr')) + '</span>' +
    '<span class="wsum' + (soon ? ' onc' : d && d.error && !first ? ' bad' : '') + '">' + esc(sum) + '</span></div>' +
    (list.length ? '<div class="wastelist">' + list.map(row).join('') + '</div>' : '') +
    (d && d.error ? '<div class="wasteerr">⚠ ' + esc(d.error) + '</div>' : '') +
    (full ? '<p class="hint">' + (d && d.updated ? 'Kalender geladen ' + (since(d.updated) === 'gerade eben' ? 'gerade eben' : 'vor ' + since(d.updated)) : 'Noch nicht geladen') + '</p>' : '');
}

function wasteState(t, pageId) {
  const d = wasteData(t, pageId);
  const today = WasteLogic.dayKey(new Date());
  const first = WasteLogic.days(d ? d.entries : [], today, 2, t.hide)[0];
  return first ? 'on' : '';
}

/** adapter loaded the calendars again (or the day changed): redraw */
function refreshWaste() {
  for (const el of document.querySelectorAll('.tile.waste, .lrow.waste, .marker.waste')) {
    const t = findTile(el.dataset.page, el.dataset.tile);
    if (!t) continue;
    if (el.classList.contains('lrow')) fillRow(el, t);
    else if (el.classList.contains('marker')) fillMarker(el, t);
    else fillTile(el, t);
  }
  if (SV.sheet && SV.sheet.tile && SV.sheet.tile.type === 'waste') {
    const box = document.querySelector('.sheet .winsheet');
    if (box) box.innerHTML = wasteHtml(SV.sheet.tile, tilePage(SV.sheet.tile), true);
  }
}

// ---------------- weather forecast (Open-Meteo, fetched by the adapter) ----------------

function weatherData(t, pageId) {
  const key = t._ref || ((tilePage(t) || pageId) + '/' + t.id);
  return (SV.weather || {})[key] || null;
}

/** own outside temperature (weather station) if the tile has one with a number */
function weatherOwnTemp(t) {
  const s = t.state ? st(t.state) : null;
  return s && typeof s.val === 'number' && !s.missing ? s.val : null;
}

function wxIcon(c, day, cls) {
  const w = WeatherLogic.code(c, day);
  return '<span class="wxi k-' + (w.icon === 'wx-night' || w.icon === 'wx-partlynight' ? 'night' : w.kind) + (cls ? ' ' + cls : '') + '" title="' + esc(w.text) + '">' + icon(w.icon) + '</span>';
}

function wxDeg(v) {
  return WeatherLogic.num(v) + '°';
}

/** head of tile and sheet: symbol, temperature, condition, place, today's max / min */
function weatherHead(t, d) {
  const w = d && d.data;
  const n = w ? w.now : null;
  const own = weatherOwnTemp(t);
  const temp = own !== null ? own : n ? n.t : null;
  const today = w ? WeatherLogic.upcoming(w)[0] : null;
  const c = n ? WeatherLogic.code(n.code, n.day) : null;
  const line = c ? c.text + (n.feel !== null && Math.abs(n.feel - (temp === null ? n.t : temp)) >= 2 ? ' · gefühlt ' + wxDeg(n.feel) : '') : '';
  return '<div class="wxhead">' + (n ? wxIcon(n.code, n.day, 'big') : '<span class="wxi big">' + tileIc(t) + '</span>') +
    '<div class="wxmain"><div class="wxtemp">' + (temp === null ? '–' : WeatherLogic.num(temp, 1)) + '<small>°C</small></div>' +
    '<div class="wxtext">' + esc(line) + '</div></div>' +
    '<div class="wxplace"><span>' + esc(loTile === t ? t.place || '' : t.label || t.place || 'Wetter') + '</span>' +
    (today ? '<span class="wxmm"><b>' + wxDeg(today.max) + '</b> ' + wxDeg(today.min) + '</span>' : '') + '</div></div>';
}

function weatherProblem(d) {
  if (!d) return 'wird geladen …';
  if (d.error === 'noplace') return 'Kein Ort: im Kachel-Dialog einen Ort suchen oder in ioBroker den Standort eintragen (System-Einstellungen).';
  if (!d.data) return d.error ? '⚠ ' + d.error : 'wird geladen …';
  if (Date.now() - d.updated > 3 * 3600000) return '⚠ Vorhersage von vor ' + since(d.updated) + (d.error ? ' – ' + d.error : '');
  return '';
}

/** tile: head + the next days */
function weatherHtml(t, pageId) {
  const d = weatherData(t, pageId);
  const w = d && d.data;
  const days = w ? WeatherLogic.upcoming(w).slice(0, t.wxDays || 5) : [];
  const prob = weatherProblem(d);
  return weatherHead(t, d) +
    (days.length ? '<div class="wxdays">' + days.map(x => '<div class="wxd"><span class="wxdn">' + esc(WeatherLogic.dayName(x, w)) + '</span>' +
      wxIcon(x.code, 1) + '<span class="wxt"><b>' + wxDeg(x.max) + '</b> <small>' + wxDeg(x.min) + '</small></span>' +
      '<span class="wxp">' + (x.p >= 20 || x.mm >= 1 ? (x.p !== null ? x.p + ' %' : WeatherLogic.num(x.mm, 1) + ' mm') : '') + '</span></div>').join('') + '</div>' : '') +
    (prob ? '<div class="wasteerr">' + esc(prob) + '</div>' : '');
}

/** sheet: details, next 24 hours, 7 days */
function weatherSheetHtml(t) {
  const d = weatherData(t);
  const w = d && d.data;
  if (!w) return weatherHead(t, d) + '<p class="hint">' + esc(weatherProblem(d)) + '</p>';
  const n = w.now;
  const days = WeatherLogic.upcoming(w);
  const today = days[0];
  const own = weatherOwnTemp(t);
  const chips = [
    own !== null && n.t !== null ? ['Vorhersage', WeatherLogic.num(n.t, 1) + ' °C'] : null,
    n.feel !== null ? ['Gefühlt', WeatherLogic.num(n.feel, 1) + ' °C'] : null,
    n.rh !== null ? ['Luftfeuchte', n.rh + ' %'] : null,
    n.wind !== null ? ['Wind', n.wind + ' km/h' + (n.gust ? ' (Böen ' + n.gust + ')' : '')] : null,
    n.mm ? ['Niederschlag', WeatherLogic.num(n.mm, 1) + ' mm'] : null,
    today && today.rise ? ['Sonne', '↑ ' + WeatherLogic.timeText(today.rise, w.offset) + '  ↓ ' + WeatherLogic.timeText(today.set, w.offset)] : null,
  ].filter(Boolean);
  const hours = WeatherLogic.nextHours(w, Date.now(), 24);
  const lo = Math.min(...days.map(x => x.min).filter(v => v !== null));
  const hi = Math.max(...days.map(x => x.max).filter(v => v !== null));
  const span = hi - lo || 1;
  const prob = weatherProblem(d);
  return weatherHead(t, d) +
    '<div class="wxchips">' + chips.map(c => '<span><small>' + esc(c[0]) + '</small>' + esc(c[1]) + '</span>').join('') + '</div>' +
    '<div class="wxhours">' + hours.map(h => '<div class="wxh"><span>' + WeatherLogic.timeText(h.ts, w.offset).slice(0, 2) + '</span>' + wxIcon(h.code, h.day) +
      '<b>' + wxDeg(h.t) + '</b><small class="wxp">' + (h.p >= 10 ? h.p + ' %' : '') + '</small></div>').join('') + '</div>' +
    '<div class="wxlist">' + days.map(x => {
      const c = WeatherLogic.code(x.code, 1);
      const left = ((x.min - lo) / span) * 100;
      const width = Math.max(4, ((x.max - x.min) / span) * 100);
      return '<div class="wxrow"><span class="wxdn"><b>' + esc(WeatherLogic.dayName(x, w, Date.now(), true)) + '</b><small>' + WeatherLogic.dateText(x.ts, w.offset) + '</small></span>' +
        wxIcon(x.code, 1) + '<span class="wxrt">' + esc(c.text) +
        '<small>' + [x.p >= 10 || x.mm >= 0.5 ? '💧 ' + (x.p !== null ? x.p + ' % ' : '') + WeatherLogic.num(x.mm, 1) + ' mm' : '', x.gust >= 40 ? '💨 ' + x.gust + ' km/h' : ''].filter(Boolean).map(v => '<span>' + esc(v) + '</span>').join(' ') + '</small></span>' +
        '<span class="wxrange"><small>' + wxDeg(x.min) + '</small><i><em style="left:' + left.toFixed(1) + '%;width:' + width.toFixed(1) + '%"></em></i><b>' + wxDeg(x.max) + '</b></span></div>';
    }).join('') + '</div>' +
    (prob ? '<div class="wasteerr">' + esc(prob) + '</div>' : '') +
    '<p class="hint">Wetterdaten: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> · aktualisiert ' + (since(d.updated) === 'gerade eben' ? 'gerade eben' : 'vor ' + since(d.updated)) + '</p>';
}

/** adapter loaded a forecast (or time went on): redraw */
function refreshWeatherTiles() {
  for (const el of document.querySelectorAll('.tile.weather, .lrow.weather, .marker.weather')) {
    const t = findTile(el.dataset.page, el.dataset.tile);
    if (!t) continue;
    if (el.classList.contains('lrow')) fillRow(el, t);
    else if (el.classList.contains('marker')) fillMarker(el, t);
    else fillTile(el, t);
  }
  if (SV.sheet && SV.sheet.tile && SV.sheet.tile.type === 'weather') {
    const box = document.querySelector('.sheet .wxsheet');
    if (box) box.innerHTML = weatherSheetHtml(SV.sheet.tile);
  }
}

// ---------------- household appliances ----------------

/** status of each device: from the adapter (it remembers "Fertig"), else what the data point says right now */
/** id of the page a tile object belongs to (the tile may be shown elsewhere, e.g. in a side panel) */
function tilePage(t) {
  const pages = layout().pages;
  const p = pages.find(x => x.tiles.includes(t)) || pages.find(x => x.tiles.some(y => y.id === t.id && y.type === t.type));
  return p ? p.id : '';
}

function appEntries(t, pageId) {
  pageId = tilePage(t) || pageId;
  return (t.devices || []).map((d, i) => {
    const key = pageId + '/' + (t._ref ? t._ref.split('/')[1] : t.id) + '/' + i;
    const keyed = t._ref ? t._ref + '/' + i : key;
    const a = (SV.apps || {})[keyed];
    const r = AppLogic.reading(d, st);
    const status = a ? a.status : r.run ? 'run' : r.run === null ? 'unknown' : 'off';
    return { d, key: keyed, status, since: a ? a.since : 0, runSince: a ? a.runSince : 0, remain: AppLogic.remaining(d, st), w: r.w };
  });
}

function appClock(ms) {
  const min = Math.max(0, Math.round(ms / 60000));
  return min >= 60 ? Math.floor(min / 60) + ':' + String(min % 60).padStart(2, '0') + ' h' : min + ' min';
}

function appliancesHtml(t, pageId) {
  let list = appEntries(t, pageId);
  const run = list.filter(e => e.status === 'run').length;
  const done = list.filter(e => e.status === 'done').length;
  const sum = run || done ? [run ? run + ' läuft' : '', done ? done + ' fertig – antippen = gesehen' : ''].filter(Boolean).join(' · ') : 'alle aus';
  if (t.onlyActive) list = list.filter(e => e.status === 'run' || e.status === 'done');
  const row = e => {
    let detail = '';
    if (e.status === 'run') detail = e.remain ? 'noch ' + appClock(e.remain) : e.runSince ? 'seit ' + since(e.runSince) : '';
    else if (e.status === 'done' && e.since) detail = 'seit ' + since(e.since);
    const text = e.status === 'unknown' ? '–' : AppLogic.TEXT[e.status];
    return '<div class="win app ' + e.status + '"' + (e.status === 'done' ? ' data-appkey="' + esc(e.key) + '" title="Antippen = gesehen"' : '') + '>' +
      '<span class="wic">' + icon(e.d.icon || 'washer') + '</span><span class="wname">' + esc(e.d.label || 'Gerät') + '</span>' +
      '<span class="wst">' + esc(text) + (detail ? ' <small>' + esc(detail) + '</small>' : '') + '</span></div>';
  };
  return '<div class="whead">' + tileIc(t) + '<span class="grow">' + esc(tlabel(t, 'Haushaltsgeräte')) + '</span>' +
    '<span class="wsum' + (done ? ' warn' : run ? ' onc' : '') + '">' + esc(sum) + '</span></div>' +
    (list.length ? '<div class="wlist">' + list.map(row).join('') + '</div>' : '');
}

/** adapter sent new statuses: redraw appliance tiles, rows, markers and an open sheet */
function refreshApps() {
  for (const el of document.querySelectorAll('.tile.appliances, .lrow.appliances, .marker.appliances')) {
    const t = findTile(el.dataset.page, el.dataset.tile);
    if (!t) continue;
    if (el.classList.contains('lrow')) fillRow(el, t);
    else if (el.classList.contains('marker')) fillMarker(el, t);
    else fillTile(el, t);
  }
  if (SV.sheet && SV.sheet.tile && SV.sheet.tile.type === 'appliances') {
    const box = document.querySelector('.sheet .winsheet');
    if (box) box.innerHTML = appliancesHtml(SV.sheet.tile);
  }
}

// a tap on a finished device = seen (back to "Aus" on every device)
document.addEventListener('click', ev => {
  const row = ev.target.closest && ev.target.closest('[data-appkey]');
  if (!row || SV.editing) return;
  ev.stopPropagation();
  if (SV.ws && SV.ws.readyState === 1) SV.ws.send(JSON.stringify({ type: 'appAck', key: row.dataset.appkey }));
}, true);

/**
 * Rows of the appliances tile must fit into the tile (own size or the space the grid gives): first compact rows, then
 * without the small "seit / noch" line, then two columns. Measured after the browser laid the tile out.
 */
function fitApps(el) {
  const steps = ['', 'c1', 'c2', 'c3'];
  el.classList.remove('c1', 'c2', 'c3');
  // the list scrolls inside a tile with own height: compare the list with the room it got
  const over = () => {
    const wl = el.querySelector('.wlist');
    return el.scrollHeight > el.clientHeight + 1 || Boolean(wl && wl.scrollHeight > wl.clientHeight + 1);
  };
  requestAnimationFrame(() => {
    if (!el.isConnected || !el.classList.contains('fixh')) return; // without own height the tile grows with its rows
    for (const s of steps) {
      if (s) el.classList.add(s);
      if (!over()) return;
    }
  });
}

function appliancesState(t, pageId) {
  const list = appEntries(t, pageId);
  return list.some(e => e.status === 'done') ? 'warn' : list.some(e => e.status === 'run') ? 'on' : '';
}

function windowsHtml(t) {
  const list = windowStates(t);
  const open = list.filter(w => w.status === 'open').length;
  const tilt = list.filter(w => w.status === 'tilt').length;
  const w = WinLogic.words(t);
  const sum = open || tilt ? [open ? open + ' ' + w.open : '', tilt ? tilt + ' ' + w.tilt : ''].filter(Boolean).join(' · ') : w.all;
  // "gelb wie eingeschaltet" instead of red (e.g. lights that are on are no alarm)
  const calm = t.openColor === 'on';
  const warn = windowsWarn(t);
  const longMs = t.warnMin > 0 ? t.warnMin * 60000 : 0;
  let entries = windowEntries(t);
  // only open / tilted ones (open first); everything closed = just the heading
  if (t.onlyOpen) entries = entries.filter(e => e.status !== 'closed').sort((a, b) => WIN_RANK[b.status] - WIN_RANK[a.status]);
  const row = e => {
    const active = e.status === 'open' || e.status === 'tilt';
    const long = active && longMs && e.ts && Date.now() - e.ts >= longMs;
    const cls = 'win ' + e.status + (calm ? ' calm' : '') + (long ? ' long' : '') + (warn && active ? ' warnnow' : '') + (e.group ? ' wgroup' : '');
    const n = e.group ? e.members.filter(x => x.status === 'open' || x.status === 'tilt').length : 0;
    const st = e.group && n > 1 ? n + ' ' + (e.members.some(x => x.status === 'open') ? w.open : w.tilt) : w[e.status];
    return '<div class="' + cls + '"><span class="wic">' + icon(winIcon(t, e.status)) + '</span>' +
      '<span class="wname">' + esc(e.label) + (e.detail ? '<small class="wdetail">' + esc(e.detail) + '</small>' : '') + '</span>' +
      '<span class="wst">' + esc(st) + (e.ts && e.status !== 'unknown' ? ' <small>' + (long ? '⚠ ' : '') + 'seit ' + since(e.ts) + '</small>' : '') + '</span></div>';
  };
  return '<div class="whead">' + tileIc(t) + '<span class="grow">' + esc(tlabel(t, 'Fenster')) + '</span>' +
    (warn ? '<span class="wwarn">' + esc(t.warnText || 'Achtung') + '</span>' : '') +
    '<span class="wsum' + (open ? (calm ? ' onc' : ' bad') : tilt ? ' warn' : '') + '">' + esc(sum) + '</span></div>' +
    (entries.length ? '<div class="wlist">' + entries.map(row).join('') + '</div>' : '');
}

// ---------------- single detector / sounder of the FC20 (floor plan symbols) ----------------

const FD_ICON = { smoke: 'smokedet', heat: 'heatdet', manual: 'callpoint', sounder: 'sounder' };
const FD_WORD = { smoke: 'Rauchmelder', heat: 'Wärmemelder', manual: 'Handmelder', sounder: 'Sounder' };

/** worst first: ALARM > Voralarm > Störung > abgeschaltet > Ruhe; text = the panel's own state text when there is one */
function fdInfo(t) {
  const on = id => Boolean(id && truthy(val(id)));
  const f = { alarm: on(t.alarm), pre: on(t.preAlarm), fault: on(t.fault), off: on(t.disabled) };
  const own = t.state ? String(val(t.state) || '') : '';
  if (!f.alarm && !f.pre && !f.off && own && !/^(ruhe|normal|ok)$/i.test(own.trim())) f.fault = true; // e.g. "Abnormal"
  f.text = f.alarm ? 'ALARM' : f.pre ? 'Voralarm' : f.fault ? 'Störung' : f.off ? 'abgeschaltet' : 'Ruhe';
  f.detail = own && own.toLowerCase() !== f.text.toLowerCase() ? own : '';
  f.known = Boolean(t.state || t.alarm);
  return f;
}

function tileState(t, pageId) {
  if (t.type === 'firedet') {
    const f = fdInfo(t);
    return f.alarm ? 'alert' : f.pre ? 'warn' : f.fault ? 'fault' : f.off ? 'detoff' : '';
  }
  if (t.type === 'appliances') return appliancesState(t, pageId);
  if (t.type === 'waste') return wasteState(t, pageId);
  if (t.type === 'windows') {
    if (windowsWarn(t)) return 'alert';
    if (!windowStates(t).some(w => w.status === 'open')) return '';
    return t.openColor === 'on' ? 'on' : 'alert';
  }
  if (t.type === 'radio') return radioPlaying(radioCur(t)) ? 'on' : '';
  if (t.type === 'fire') {
    const f = fireInfo(t);
    return f.alarm ? 'alert' : f.pre || f.fault || f.offline ? 'warn' : '';
  }
  if (t.type === 'contact') {
    const c = contactStatus(t).status;
    return c === 'open' ? 'alert' : c === 'tilt' ? 'warn' : '';
  }
  if (t.type === 'climate') return t.alarm && truthy(val(t.alarm)) ? 'alert' : climOn(t) ? 'on' : '';
  if (t.type === 'alarm') {
    const a = alarmInfo(alarmCur(t));
    return a.alarm || alarmElsewhere(t).length ? 'alert' : a.mode === 'armed' || a.mode === 'home' ? 'on' : '';
  }
  if (t.type === 'switch' && tileEntries(t)) return tileEntries(t).some(x => swKnown(x) && switchOn(x)) ? 'on' : '';
  if (t.type === 'switch') return swKnown(t) && switchOn(t) ? 'on' : '';
  if (t.type === 'dimmer') return dimOn(t) ? 'on' : '';
  if (t.type === 'color') return colorInfo(t).on ? 'on' : '';
  if (t.type === 'vent') {
    const v = ventInfo(t);
    return v.cls === 'bad' ? 'alert' : v.cls === 'warn' && v.s && v.s.mode !== 'off' ? 'warn' : v.stage > 0 ? 'on' : '';
  }
  if (t.type === 'car') return CarLogic.charging(st(t.charging)) ? 'on' : '';
  if (t.type === 'robot') return RobotLogic.hasError(st(t.error)) ? 'alert' : RobotLogic.working(t, st(t.status)) ? 'on' : '';
  if (t.type === 'blind') return blindLock(t) ? 'alert' : '';
  if (t.type === 'gate') return gateStatus(t) === 'open' ? 'on' : gateStatus(t) === 'moving' ? 'alert' : '';
  if (t.type === 'wallbox') return wbFault(t) ? 'alert' : wbCharging(t) ? 'on' : '';
  if (t.type === 'thermostat') {
    const c = thermoCur(t);
    return thermoHeat(c) && thermoHeat(c).on ? 'on' : '';
  }
  if (t.type === 'value' && t.highlight && t.highlight !== 'none') {
    const s = st(t.state);
    if (!s || s.val === null || s.val === undefined) return '';
    const on = truthy(s.val);
    return (t.highlight === 'on' && on) || (t.highlight === 'off' && !on) ? 'alert' : '';
  }
  return '';
}

function missingIds(t) {
  return [...new Set(tileIds(t).filter(id => st(id) && st(id).missing))];
}

function missing(t) {
  return missingIds(t).length > 0;
}

/** ⚠ in the corner: which data points do not exist (tap shows them) */
function warnMark(t) {
  const ids = missingIds(t);
  return ids.length ? '<span class="warnmark" data-missing="' + esc(ids.join('\n')) + '" title="Datenpunkt nicht gefunden:\n' + esc(ids.join('\n')) + '">⚠</span>' : '';
}

document.addEventListener('click', ev => {
  const m = ev.target.closest && ev.target.closest('.warnmark[data-missing]');
  if (!m) return;
  ev.stopPropagation();
  ev.preventDefault();
  const ids = m.dataset.missing.split('\n');
  toast((ids.length > 1 ? 'Diese Datenpunkte gibt es nicht' : 'Diesen Datenpunkt gibt es nicht') + ' (✎ Kachel → Feld neu wählen): ' + ids.join(', '), true);
}, true);

// ---------------- commands ----------------

function send(id, value) {
  if (!id) return;
  if (SV.me && SV.me.control === false) return toast('Nur ansehen – du darfst hier nicht schalten', true);
  if (!SV.ws || SV.ws.readyState !== 1) return toast('Keine Verbindung zum ioBroker', true);
  withPin(id, pin => sendNow(id, value, pin), value);
}

function sendNow(id, value, pin) {
  SV.ws.send(JSON.stringify({ type: 'set', id, val: value, pin }));
  // switched with a delay: the tile shows "Ein in …" instead of the new value
  if (delayedIds().has(id)) return;
  // show the new value right away; the confirmed value replaces it (or the old one comes back after a wrong PIN)
  const s = SV.states[id] || {};
  SV.prevStates[id] = s;
  SV.states[id] = { ...s, val: value, ack: false, ts: Date.now(), missing: false };
  refresh(id);
}

// ---------------- PIN (checked by the server; the page only asks for it) ----------------

/** a protected data point: ask for the PIN before every command (the owner wants no remembered PIN) */
function withPin(id, fn, value) {
  if (!SV.pinIds || !SV.pinIds.has(id)) return fn(undefined);
  if (value !== undefined && (SV.pinFree[id] || []).includes(String(value))) return fn(undefined);
  // while the control window of one tile stays open (max. 1 min) its PIN is asked once, e.g. Unscharf + Quittieren;
  // closing the window forgets it
  const sp = SV.sheetPin;
  if (sp && SV.sheet && sp.sheet === SV.sheet && Date.now() < sp.until) return fn(sp.pin);
  askPin().then(pin => {
    if (!pin) return;
    if (SV.sheet) SV.sheetPin = { sheet: SV.sheet, pin, until: Date.now() + 60000 };
    fn(pin);
  });
}

/** answer of the server for a protected command */
function pinResult(msg) {
  SV.sheetPin = null; // a wrong PIN is not used again
  if (SV.prevStates[msg.id]) {
    SV.states[msg.id] = SV.prevStates[msg.id];
    refresh(msg.id);
  }
  toast(msg.result === 'locked' ? 'Zu viele falsche PINs – 5 Minuten gesperrt' : msg.result === 'need' ? 'PIN nötig' : 'PIN falsch', true);
}

/** PIN pad (touch) - also typed on a keyboard; resolves with the digits or null */
function askPin() {
  return new Promise(resolve => {
    const ov = document.createElement('div');
    ov.className = 'overlay pinov';
    ov.innerHTML = '<div class="sheet pinpad"><h3>' + icon('lock') + '<span class="grow">PIN eingeben</span><button type="button" class="iconbtn" data-close aria-label="Abbrechen">' + icon('close') + '</button></h3>' +
      '<div class="pindots" aria-live="polite"></div><div class="pinkeys">' +
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].map(k => '<button type="button" data-k="' + k + '"' + (k === 'OK' ? ' class="primary"' : '') + '>' + k + '</button>').join('') + '</div></div>';
    let pin = '';
    const dots = ov.querySelector('.pindots');
    const show = () => (dots.textContent = pin ? '●'.repeat(pin.length) : ' ');
    const done = v => {
      document.removeEventListener('keydown', key, true);
      ov.remove();
      resolve(v);
    };
    const press = k => {
      if (k === 'OK') return pin.length >= 4 ? done(pin) : toast('Mindestens 4 Ziffern', true);
      if (k === '⌫') pin = pin.slice(0, -1);
      else if (/^\d$/.test(k) && pin.length < 8) pin += k;
      show();
    };
    const key = e => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('⌫');
      else if (e.key === 'Enter') press('OK');
      else if (e.key === 'Escape') done(null);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener('keydown', key, true);
    ov.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (e.target === ov || (b && b.hasAttribute('data-close'))) return done(null);
      if (b && b.dataset.k) press(b.dataset.k);
    });
    show();
    document.body.appendChild(ov);
  });
}

// ---------------- alarm system ----------------

function sameVal(v, want) {
  if (want === undefined || want === null || want === '') return false;
  return String(v) === String(want) || (typeof v === 'boolean' && String(Number(v)) === String(want));
}

/** value text from the alarm tile's settings as the data point wants it */
function typedVal(text) {
  if (text === 'true') return true;
  if (text === 'false') return false;
  const n = Number(text);
  return text !== '' && Number.isFinite(n) ? n : text;
}

const ALARM_KEYS = ['status', 'command', 'alarm', 'error', 'ready', 'openText', 'alarmText', 'valueOff', 'valueArm', 'valueHome', 'detectors'];

/** [{label, status, …}] - the tile's own fields are area 1; null without more areas */
function alarmAreas(t) {
  if (!Array.isArray(t.areas) || !t.areas.length) return null;
  const pick = (a, label) => Object.assign({ label }, ...ALARM_KEYS.map(k => ({ [k]: a[k] || '' })));
  return [pick(t, t.areaLabel || 'Bereich 1')].concat(t.areas.map((a, i) => pick(a, a.label || 'Bereich ' + (i + 2))));
}

/** the tile as seen with its chosen area (index per device, like the heating circuits) */
function alarmCur(t) {
  const list = alarmAreas(t);
  if (!list) return t;
  const i = circIndex(t, list.length);
  const out = { ...t, _circ: i, _circs: list };
  for (const k of ALARM_KEYS) out[k] = list[i][k];
  out.area = list[i].area; // only for hints (not a data point)
  return out;
}

const RADIO_KEYS = ['station', 'playing', 'volume', 'title', 'group', 'online', 'preset', 'control'];

/** [{label, station, …}] - the tile's own fields are room 1; null without more rooms */
function radioRooms(t) {
  if (!Array.isArray(t.rooms) || !t.rooms.length) return null;
  const pick = (r, label) => Object.assign({ label }, ...RADIO_KEYS.map(k => ({ [k]: r[k] || '' })));
  return [pick(t, t.roomLabel || 'Raum 1')].concat(t.rooms.map((r, i) => pick(r, r.label || 'Raum ' + (i + 2))));
}

/** the tile as seen with its chosen room (index per device, like the heating circuits) */
function radioCur(t) {
  const list = radioRooms(t);
  if (!list) return t;
  const i = circIndex(t, list.length);
  const out = { ...t, _circ: i, _circs: list };
  for (const k of RADIO_KEYS) out[k] = list[i][k];
  return out;
}

function radioPlaying(c) {
  return Boolean(c.playing && truthy(val(c.playing)));
}

/** "Ö3" while playing, else "Aus" ("–" without a value) */
function radioText(c) {
  const s = st(c.station);
  if (c.online && val(c.online) === false) return 'offline';
  if (radioPlaying(c)) return String(val(c.station) || 'Spielt');
  return s && !s.missing && s.val !== undefined ? 'Aus' : '–';
}

/** station names from the station data point (sonos-radio: common.states = the station table) */
function radioStations(c) {
  const s = st(c.station) || {};
  if (Array.isArray(s.states)) return s.states.map(String);
  return s.states && typeof s.states === 'object' ? Object.keys(s.states) : [];
}

/** presets (WiiM app / Sonos favorites + playlists) as buttons + back / pause / next */
function radioPresets(c) {
  let html = '';
  const s = c.preset ? st(c.preset) : null;
  const list = s && s.states && typeof s.states === 'object' ? Object.entries(s.states).filter(([k]) => Number(k) > 0) : [];
  if (list.length) {
    const cur = radioPlaying(c) ? String(val(c.preset)) : '';
    html += '<p class="muted" style="text-align:center;margin:10px 0 0">Favoriten &amp; Playlists</p><div class="row modes radiost">' +
      list.map(([k, name]) => '<button type="button" data-a="rpreset" data-v="' + esc(k) + '"' + (k === cur ? ' class="primary"' : '') + '>' + esc(String(name)) + '</button>').join('') + '</div>';
  }
  if (c.control) {
    const playing = radioPlaying(c);
    html += '<div class="row"><button type="button" data-a="rctl" data-v="prev" aria-label="zurück">⏮</button>' +
      '<button type="button" data-a="rctl" data-v="' + (playing ? 'pause' : 'resume') + '">' + (playing ? '⏸ Pause' : '▶ Abspielen') + '</button>' +
      '<button type="button" data-a="rctl" data-v="next" aria-label="weiter">⏭</button></div>';
  }
  return html;
}

function radioVolStep(c, dir) {
  const v = Number(val(c.volume)) || 0;
  // next step of 2 (23 -> 24 / 22)
  send(c.volume, Math.max(0, Math.min(100, dir > 0 ? Math.floor(v / 2) * 2 + 2 : Math.ceil(v / 2) * 2 - 2)));
}

// ---------------- "Haus verlassen" ----------------

/** every tile of the layout once (plan markers and tiles may repeat data points; commands are deduplicated by id) */
function allTiles() {
  return (layout() ? layout().pages : []).flatMap(p => p.tiles);
}

/** preview of a leave / arrive tile (www/scenelogic.js; the adapter computes it again when running) */
function scenePlan(t) {
  return SceneLogic.plan(t, allTiles(), st, { locked: x => (blindLock(x) ? blindLock(x).reason : '') });
}

/** runs in the adapter (delay, message); a PIN request comes back as {type:'pin', scene} */
function sceneRun(t, pin) {
  if (SV.me && SV.me.control === false) return toast('Nur ansehen – du darfst hier nicht schalten', true);
  if (!SV.ws || SV.ws.readyState !== 1) return toast('Keine Verbindung zum ioBroker', true);
  const [page, tile] = (t._ref || tileKey(t)).split('/');
  SV.ws.send(JSON.stringify({ type: 'scene', page, tile, pin }));
}

function sceneResult(msg) {
  closeSheet();
  toast(msg.text);
}

// ---------------- window contact, dehumidifier / air conditioner ----------------

/** one contact tile as a window row: {status: open|tilt|closed|unknown, ts} */
function contactStatus(t) {
  return WinLogic.states({ windows: [{ state: t.state, tilt: t.tilt, invert: t.invert, invert2: t.invert2, logic: t.logic, map: t.map }] }, st)[0];
}

function contactText(t) {
  return WinLogic.TEXT[contactStatus(t).status];
}

/** closed contact with "wenn zu ausblenden": not shown on the plan (in edit mode it stays) */
function contactHidden(t) {
  return Boolean(t.type === 'contact' && t.hideClosed && !SV.editing && contactStatus(t).status === 'closed');
}

function climOn(t) {
  const id = t.status || t.state;
  const v = id ? val(id) : null;
  if (v === null || v === undefined) return false;
  return t.invert ? !truthy(v) : truthy(v);
}

/** mean of the rooms' humidity or temperature (null without values) */
function climMean(t, key) {
  const vals = (t.sensors || []).map(r => (r[key] ? val(r[key]) : null)).filter(v => v !== null && v !== undefined && v !== '').map(v => Number(String(v).replace(',', '.'))).filter(Number.isFinite);
  return vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null;
}

const deNum = (v, d) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });

/** the main value: humidity for a dehumidifier, temperature for an air conditioner (the other if missing); rooms -> mean */
function climMain(t) {
  const want = t.climKind === 'ac' ? 'temp' : 'humidity';
  const mean = climMean(t, want);
  if (mean !== null) return { key: want, text: 'Ø ' + deNum(mean, want === 'temp' ? 1 : 0), unit: want === 'temp' ? '°C' : '%' };
  const order = t.climKind === 'ac' ? ['temp', 'humidity'] : ['humidity', 'temp'];
  const key = order.find(k => t[k] && st(t[k]) && !st(t[k]).missing);
  if (!key) return null;
  const f = fmt({ decimals: key === 'temp' ? 1 : 0 }, t[key]);
  return { key, text: f.text, unit: f.unit || (key === 'temp' ? '°C' : '%') };
}

function climTarget(t) {
  if (!t.target) return null;
  const f = fmt({ decimals: t.climKind === 'ac' ? 1 : 0 }, t.target);
  return f.text === '–' ? null : f.text + ' ' + (f.unit || (t.climKind === 'ac' ? '°C' : '%'));
}

/** [[value, text]] of the mode / fan buttons: own texts, else the data point's states */
function climChoices(t, key, texts) {
  if (!t[key]) return [];
  const own = parseTexts(t[texts]);
  const map = Object.keys(own).length ? own : (st(t[key]) || {}).states || {};
  return Array.isArray(map) ? map.map((x, i) => [String(i), String(x)]) : Object.entries(map).map(([k, x]) => [k, String(x)]);
}

function climChoiceText(t, key, texts) {
  const v = t[key] ? val(t[key]) : null;
  if (v === null || v === undefined) return '';
  const hit = climChoices(t, key, texts).find(([k]) => sameVal(v, k));
  return hit ? hit[1] : String(v);
}

function climLine(t) {
  if (t.alarm && truthy(val(t.alarm))) return ['alarmtxt', 'Störung / Tank voll'];
  const parts = [climOn(t) ? 'Ein' : 'Aus'];
  const tg = climTarget(t);
  if (tg) parts.push('Soll ' + tg);
  const m = climChoiceText(t, 'mode', 'modes');
  if (m && climOn(t)) parts.push(m);
  if (climAuto(t)) parts.push('Auto');
  return ['', parts.join(' · ')];
}

function climAuto(t) {
  return Boolean(t.auto && Number.isFinite(t.autoOn) && Number.isFinite(t.autoOff) && t.autoOff < t.autoOn);
}

function climSwitch(t, on) {
  send(t.state, t.invert ? !on : on);
}

function climStep(t, dir) {
  // same rules as the heating setpoint (unknown value -> nothing, limits of tile and data point)
  thermoStep({ ...t, state: t.target, setStatus: '', step: t.step || (t.climKind === 'ac' ? 0.5 : 5) }, dir);
}

function climSend(t, key, v) {
  const s = st(t[key]) || {};
  send(t[key], s.type !== 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : v);
}

/**
 * mode (armed / home / off / other), text (from the data point's states, else the mode), alarm, error text,
 * ready to arm (undefined = unknown), open detectors, detectors in alarm
 */
function alarmInfo(t) {
  const s = st(t.status) || {};
  const v = s.val;
  const mode = sameVal(v, t.valueArm) ? 'armed' : sameVal(v, t.valueHome) ? 'home' : sameVal(v, t.valueOff) ? 'off' : 'other';
  const known = { armed: 'Scharf', home: 'Intern scharf', off: 'Unscharf' }[mode];
  // the data point's own text first (e.g. NOX "Unscharf – Ausgangsverzögerung", SPC "Teilscharf A"), else the mode
  const text = s.states && v !== null && v !== undefined && s.states[v] !== undefined ? String(s.states[v]) : known || (v === null || v === undefined ? '–' : String(v));
  const r = t.ready ? st(t.ready) : null;
  const ready = r && !r.missing && r.val !== null && r.val !== undefined ? truthy(r.val) : undefined;
  return {
    mode,
    text,
    alarm: Boolean(t.alarm && truthy(val(t.alarm))),
    error: t.error ? String(val(t.error) || '') : '',
    ready,
    open: t.openText ? String(val(t.openText) || '') : '',
    triggered: t.alarmText ? String(val(t.alarmText) || '') : '',
  };
}

/** other areas of the tile with an alarm (shown while another area is chosen) */
function alarmElsewhere(t) {
  const list = alarmAreas(t);
  if (!list) return [];
  const c = alarmCur(t);
  return list.filter((a, i) => i !== c._circ && a.alarm && truthy(val(a.alarm))).map(a => a.label);
}

/** line under the state: ALARM (+ which detectors), not ready (+ which are open), ready, error */
function alarmLine(t, c, a) {
  if (a.alarm) return ['alarmtxt', 'ALARM' + (a.triggered ? ': ' + a.triggered : '')];
  const other = alarmElsewhere(t);
  if (other.length) return ['alarmtxt', 'ALARM in ' + other.join(', ')];
  if (a.mode !== 'armed' && a.mode !== 'home' && a.ready === false) return ['wblim', 'nicht bereit' + (a.open ? ': ' + a.open + ' offen' : '')];
  if (a.mode !== 'armed' && a.mode !== 'home' && a.ready === true) return ['okline', 'scharfschaltbereit'];
  if (a.error) return ['wblim', a.error];
  return null;
}

/** detectors of the chosen area: open / closed / switched off, with off/on buttons when switching is allowed */
function alarmDetectors(c) {
  const list = Array.isArray(c.detectors) ? c.detectors : [];
  if (!list.length) {
    // "Melder anzeigen" is ticked but nothing was found when saving: say why instead of showing nothing
    if (!c.showDetectors) return '';
    return '<h4 class="dethead">Melder</h4><div class="mrows sheetrows"><div class="mrow"><span class="muted">' +
      (c.area ? 'Keine Melder für ' + esc(c.area) + ' gefunden. NOX: im NOX-Adapter muss die Exportliste eingefügt sein (dann gibt es inputs.N.area). Danach diese Kachel einmal neu speichern.'
        : 'Im Feld „Bereich aus NOX- oder SPC-Adapter“ den Bereich eintragen (z. B. nox_alarmzentrale.0.areas.1) und speichern.') + '</span></div></div>';
  }
  // open ones first (they block arming), then switched off, then closed; the index stays the one in the layout
  const rank = d => (d.open && truthy(val(d.open)) && !(d.deact && truthy(val(d.deact))) ? 0 : d.deact && truthy(val(d.deact)) ? 1 : 2);
  const order = list.map((d, i) => [d, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]);
  const rows = order.map(([d, i]) => {
    const off = Boolean(d.deact && truthy(val(d.deact)));
    const open = Boolean(d.open && truthy(val(d.open)));
    const stx = off ? '<span class="warnc">abgeschaltet</span>' : open ? '<span class="bad">offen</span>' : '<span class="ok">zu</span>';
    const btn = c.control && d.deact ? '<button type="button" data-a="deact" data-v="' + i + '">' + (off ? 'Einschalten' : 'Abschalten') + '</button>' : '';
    return '<div class="mrow det' + (off ? ' off' : '') + (open && !off ? ' open' : '') + '"><span>' + esc(d.label) + '</span><b>' + stx + '</b>' + btn + '</div>';
  });
  return '<h4 class="dethead">Melder</h4><div class="mrows sheetrows detlist">' + rows.join('') + '</div>';
}

// ---------------- fire alarm panel (FC20) ----------------

/** worst state first: ALARM > Voralarm > Störung > Abschaltung > keine Verbindung > Ruhe */
function fireInfo(t) {
  const on = id => Boolean(id && truthy(val(id)));
  const txt = id => (id ? String(val(id) || '') : '');
  const f = { alarm: on(t.alarm), pre: on(t.preAlarm), fault: on(t.fault), off: on(t.disabled), offline: Boolean(t.connection && val(t.connection) === false) };
  f.text = f.alarm ? 'ALARM' : f.pre ? 'Voralarm' : f.fault ? 'Störung' : f.offline ? 'keine Verbindung' : f.off ? 'Abschaltung aktiv' : 'Ruhe';
  f.alarmList = txt(t.alarmText);
  f.faultList = txt(t.faultText);
  f.offList = txt(t.disabledText);
  f.line = f.alarm ? ['alarmtxt', f.alarmList] : f.fault && f.faultList ? ['wblim', f.faultList] : f.off && f.offList ? ['wblim', 'ab: ' + f.offList] : null;
  return f;
}

/** mode values to switch a detector off / on (accepted modes of the object: Abgeschaltet 12 / Aus 0, Eingeschaltet 11 / Ein 1) */
function fireModes(d) {
  const states = (d.mode && (st(d.mode) || {}).states) || {};
  const pick = keys => keys.find(k => states[k] !== undefined);
  return { off: pick(['12', '0']), on: pick(['11', '1']) };
}

function fireDetectors(t) {
  const list = Array.isArray(t.detectors) ? t.detectors : [];
  if (!list.length) return '';
  const rows = list.map((d, i) => {
    const off = Boolean(d.off && truthy(val(d.off)));
    const alarm = Boolean(d.alarm && truthy(val(d.alarm)));
    const fault = Boolean(d.fault && truthy(val(d.fault)));
    const full = d.state ? String(val(d.state) || '') : '';
    const text = full.length > 12 ? full.replace(/\s*\(.*\)\s*$/, '') || full : full; // "Abnormal (Wartung, …)" -> "Abnormal"
    // a text other than Ruhe/Normal without the fault flag (e.g. "Abnormal" = battery low) is not shown as fine
    const odd = Boolean(text) && !/^(ruhe|normal|ok)$/i.test(text.trim());
    const stx = alarm ? '<span class="bad">' + esc(text || 'Alarm') + '</span>' : off ? '<span class="warnc">abgeschaltet</span>' : fault || odd ? '<span class="warnc">' + esc(text || 'Störung') + '</span>' : '<span class="ok">' + esc(text || 'Ruhe') + '</span>';
    const m = fireModes(d);
    const v = off ? m.on : m.off;
    const btn = t.control && v !== undefined ? '<button type="button" data-a="fdet" data-v="' + i + '">' + (off ? 'Einschalten' : 'Abschalten') + '</button>' : '';
    return '<div class="mrow det' + (off ? ' off' : '') + '"><span>' + esc(d.label) + '</span><b title="' + esc(full) + '">' + stx + '</b>' + btn + '</div>';
  });
  return '<h4 class="dethead">Melder</h4><div class="mrows sheetrows detlist">' + rows.join('') + '</div>';
}

function alarmButtons(t) {
  if (!t.command || !t.control) return '';
  const a = alarmInfo(t);
  return [['off', 'Unscharf', t.valueOff], ['home', 'Intern scharf', t.valueHome], ['armed', 'Scharf', t.valueArm]]
    .filter(([, , v]) => v !== undefined && v !== '')
    .map(([m, txt, v]) => '<button type="button" data-a="alarm" data-v="' + esc(v) + '"' + (a.mode === m ? ' class="primary"' : '') + '>' + txt + '</button>').join('');
}

// ---------------- rendering ----------------

function applyTheme() {
  let theme = (layout() && layout().theme) || 'dark';
  try {
    theme = localStorage.getItem('sv.theme') || theme;
  } catch (e) {
    // ignore
  }
  document.documentElement.dataset.theme = theme;
}

function visibleTiles(page) {
  const dev = device();
  return page.tiles.filter(t => SV.editing || t.device === 'all' || !t.device || t.device === dev);
}

function currentPage() {
  const l = layout();
  const id = decodeURIComponent(location.hash.slice(1));
  return l.pages.find(p => p.id === id) || l.pages.find(p => !p.hidden) || l.pages[0] || null;
}

function sidePages() {
  const l = layout();
  if (!l.side || !l.side.enabled || device() !== 'touch') return null;
  const get = ids => ids.map(id => l.pages.find(p => p.id === id)).filter(Boolean);
  const top = get(l.side.top);
  const bottom = get(l.side.bottom);
  return top.length || bottom.length ? { top, bottom } : null;
}

function render() {
  const l = layout();
  if (!l) return;
  applyTheme();
  document.title = l.title;
  $('title').textContent = l.title;
  const page = currentPage();
  SV.page = page;
  $('pageTitle').textContent = page ? page.name : '';
  document.body.classList.toggle('editing', SV.editing);
  $('editBar').hidden = !SV.editing;
  $('editBtn').hidden = !SV.allowEdit || SV.editing;
  // without page bar: "zurück" leads to the first page (the menu)
  $('backBtn').hidden = !(l.hideNav && !SV.editing && page && l.pages[0] && page.id !== l.pages[0].id);
  tickClock();
  renderHeader();
  renderNav();
  renderPage();
  renderSide();
  if (typeof Intercom !== 'undefined') Intercom.sync();
}

function renderNav() {
  const nav = $('nav');
  nav.textContent = '';
  const l = layout();
  const side = sidePages();
  const inSide = new Set(side ? side.top.concat(side.bottom).map(p => p.id) : []);
  for (const p of l.pages) {
    // pages shown in the right panel need no entry on the touch PC (still there in edit mode)
    if ((inSide.has(p.id) || p.hidden) && !SV.editing) continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'navitem' + (SV.page && p.id === SV.page.id ? ' active' : '');
    b.innerHTML = icon(p.type === 'plan' && p.icon === 'home' ? 'map' : p.icon) + '<span class="lbl">' + esc(p.name) + '</span>';
    b.onclick = () => {
      location.hash = encodeURIComponent(p.id);
    };
    if (SV.editing) {
      const cfg = document.createElement('span');
      cfg.className = 'cfg';
      cfg.innerHTML = icon('edit');
      cfg.title = 'Seite bearbeiten';
      cfg.onclick = e => {
        e.stopPropagation();
        Editor.editPage(p);
      };
      b.appendChild(cfg);
    }
    nav.appendChild(b);
  }
  if (SV.editing) {
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'navitem navadd';
    add.innerHTML = icon('plus') + '<span class="lbl">Seite</span>';
    add.onclick = () => Editor.addPage();
    nav.appendChild(add);
  }
  nav.hidden = !SV.editing && (l.hideNav || nav.children.length < 2);
  $('app').classList.toggle('nonav', nav.hidden);
}

function renderPage() {
  const main = $('main');
  main.textContent = '';
  const page = SV.page;
  if (!page) {
    main.innerHTML = SV.me && SV.me.usersEnabled && !SV.me.admin
      ? '<p class="muted">Für dich sind keine Seiten freigegeben. Bitte den Administrator fragen.</p>'
      : '<p class="muted">Noch keine Seite. Oben auf ✎ tippen und mit „+ Seite“ beginnen.</p>';
    return;
  }
  renderPageInto(main, page);
}

// ---------------- free grid (page.free): tiles at column gx / row gy ----------------

/**
 * Rows a content tile (energy flow, HTML, windows, plan) really needs in the free grid, measured in the browser;
 * kept per tile object, not saved in the layout.
 */
const autoRows = new WeakMap();

/** Columns and rows a tile takes in the free grid. */
function freeSpan(t, cols) {
  if (t.type === 'heading') return { w: cols, h: 1 };
  const s = AUTO_H.includes(t.type)
    ? { w: t.size === 'l' ? cols : t.type === 'planview' ? 3 : 2, h: autoRows.get(t) || 1 }
    : { w: t.size === 'w' || t.size === 'l' ? 2 : 1, h: t.size === 'l' ? 2 : 1 };
  // own size from the tile dialog or the size grip
  if (t.sw) s.w = t.sw;
  if (t.sh) s.h = t.sh;
  return { w: Math.min(s.w, cols), h: s.h };
}

/** tile types whose height follows their content (unless a height is set) */
const AUTO_H = ['html', 'windows', 'appliances', 'waste', 'weather', 'energy', 'planview', 'chart'];

/** Columns/rows of a tile element; fixed height for normal tiles, minimum height for content tiles. */
function sizeTile(el, t, w, h, withRow) {
  el.style.gridColumn = (withRow ? t.gx + ' / ' : '') + 'span ' + w;
  if (withRow || t.sh) el.style.gridRow = (withRow ? t.gy + ' / ' : '') + 'span ' + h;
  // label above the tile: every row it spans is that much taller (the label stays above the first row only)
  const px = 'calc(' + h + ' * var(--th) + ' + (h - 1) + ' * (var(--gap)' + (labelOut(t) ? ' + var(--lo)' : '') + '))';
  // a content tile with its own height keeps exactly that height (content scrolls / the flow is scaled) - otherwise a
  // taller content would stretch the rows and pull the tiles beside it apart; a plan tile is fitted into it
  el.classList.toggle('fixh', Boolean(AUTO_H.includes(t.type) && t.sh));
  if (AUTO_H.includes(t.type) && !t.sh) el.style.minHeight = '';
  else el.style.height = px;
}

/** Normal grid: own sizes, never wider than the columns there are (phone: 2). */
function applySizes(grid, page) {
  const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length || 1;
  for (const el of grid.querySelectorAll(':scope > .tile[data-tile]')) {
    const t = page.tiles.find(x => x.id === el.dataset.tile);
    if (t && (t.sw || t.sh || t.type === 'planview')) {
      const s = freeSpan(t, cols);
      sizeTile(el, t, s.w, s.h, false);
    }
  }
}

/** Gives tiles without a (valid) place the first free cell; later tiles that overlap earlier ones move too. */
function layoutFree(tiles, cols, keep) {
  const used = new Set();
  const fits = (gx, gy, s) => {
    if (gx < 1 || gx + s.w - 1 > cols || gy < 1) return false;
    for (let x = gx; x < gx + s.w; x++) for (let y = gy; y < gy + s.h; y++) if (used.has(x + ',' + y)) return false;
    return true;
  };
  const take = (t, s) => {
    for (let x = t.gx; x < t.gx + s.w; x++) for (let y = t.gy; y < t.gy + s.h; y++) used.add(x + ',' + y);
  };
  // the tile just dropped keeps its place, the others make room
  const order = keep ? [tiles.find(t => t.id === keep), ...tiles.filter(t => t.id !== keep)].filter(Boolean) : tiles;
  const later = [];
  for (const t of order) {
    const s = freeSpan(t, cols);
    if (t.type === 'heading') t.gx = 1;
    if (t.gx && t.gy && fits(t.gx, t.gy, s)) take(t, s);
    else later.push(t);
  }
  for (const t of later) {
    const s = freeSpan(t, cols);
    for (let gy = 1; ; gy++) {
      let gx = 1;
      while (gx <= cols && !fits(gx, gy, s)) gx++;
      if (gx <= cols) {
        t.gx = gx;
        t.gy = gy;
        take(t, s);
        break;
      }
    }
  }
  return used;
}

/** Tiles follow each other in one simple order (phone, or a free grid too narrow): the page's own phone order applies. */
function phoneOrdered(box, page) {
  return page.type !== 'plan' && page.type !== 'list' && (device() === 'phone' || Boolean(page.free && freeNarrow(box, page)));
}

/** Tiles in the page's phone order; tiles not in it (new ones) keep their place relative to the normal order, at the end. */
function byPhoneOrder(tiles, page) {
  const order = page.phoneOrder || [];
  if (!order.length) return tiles;
  const pos = id => {
    const i = order.indexOf(id);
    return i < 0 ? order.length : i;
  };
  return tiles.map((t, i) => [t, i]).sort((a, b) => pos(a[0].id) - pos(b[0].id) || a[1] - b[1]).map(x => x[0]);
}

/** Free grid only where the columns are wide enough; on the phone the tiles just follow each other. */
function freeNarrow(box, page) {
  return (fitWidth(page) || box.clientWidth || innerWidth) / (page.cols || 6) < 105;
}

/** Page laid out at a fixed width and scaled to the screen (not on the phone, not while editing): that width, else 0. */
/**
 * Fit of a page on THIS device: an own choice of the device (localStorage sv.fit.<page>, set in the menu or the page dialog
 * with "nur dieses Gerät") wins over the page setting that applies to all devices. {fit: ''|'width'|'screen', designW}
 */
function pageFit(page) {
  if (!page) return { fit: '', designW: 0 };
  let own = null;
  try {
    own = JSON.parse(localStorage.getItem('sv.fit.' + page.id) || 'null');
  } catch (e) {
    own = null;
  }
  if (own && own.fit) return own.fit === 'off' ? { fit: '', designW: 0 } : { fit: own.fit, designW: own.designW || page.designW || 1280 };
  return { fit: page.fit || '', designW: page.designW || 1280 };
}

function setOwnFit(pageId, value) {
  try {
    if (value) localStorage.setItem('sv.fit.' + pageId, JSON.stringify(value));
    else localStorage.removeItem('sv.fit.' + pageId);
  } catch (e) {
    // private mode: nothing remembered
  }
}

function fitWidth(page) {
  const f = pageFit(page);
  return f.fit && !SV.editing && device() !== 'phone' ? f.designW : 0;
}

/** Zoom of a scaled page: width of the container / design width; "screen" also fits the height (no scrolling). */
function applyFit(grid) {
  const page = grid._fit;
  const box = grid.parentElement;
  if (!page || !box) return;
  const css = getComputedStyle(box);
  const padX = parseFloat(css.paddingLeft) + parseFloat(css.paddingRight);
  const padY = parseFloat(css.paddingTop) + parseFloat(css.paddingBottom);
  grid.style.zoom = '';
  const w = fitWidth(page);
  let z = Math.max(0.1, (box.clientWidth - padX) / w);
  if (pageFit(page).fit === 'screen' && box.id === 'main') {
    const h = grid.offsetHeight;
    // a few px to spare: rounding of the zoomed rows must not bring back a scroll bar
    if (h > 0) z = Math.min(z, (box.clientHeight - padY - 10) / h);
  }
  z = Math.floor(z * 1000) / 1000;
  grid.style.zoom = String(z);
  grid._zoom = z;
}

/** Content of a page (tiles, list or floor plan) into a container. */
function renderPageInto(box, page) {
  if (page.type === 'plan') return renderPlan(box, page);
  if (page.type === 'list') return renderList(box, page);
  const grid = document.createElement('div');
  grid.className = 'grid';
  let tiles = visibleTiles(page);
  const free = page.free && !freeNarrow(box, page);
  if (page.free) {
    const cols = page.cols || 6;
    const used = layoutFree(page.tiles, cols);
    tiles = tiles.slice().sort((a, b) => a.gy - b.gy || a.gx - b.gx);
    if (free) {
      grid.classList.add('free');
      grid.style.setProperty('--cols', cols);
    }
    grid.dataset.cols = cols;
    grid._used = used;
  }
  const phone = phoneOrdered(box, page);
  if (phone) {
    tiles = byPhoneOrder(tiles, page);
    grid.dataset.phone = '1';
  }
  const measure = [];
  for (const t of tiles) {
    const el = renderTile(t, page);
    if (free) {
      const s = freeSpan(t, page.cols || 6);
      sizeTile(el, t, s.w, s.h, true);
      // content tiles keep their natural height and take as many rows as that needs (else one tall row
      // would leave dead space beside them)
      if (AUTO_H.includes(t.type) && !t.sh) {
        el.style.alignSelf = 'start';
        el.style.minHeight = 'var(--th)';
        measure.push([el, t]);
      }
    }
    grid.appendChild(el);
  }
  if (free && SV.editing) {
    // empty cells (plus one more row) to drop tiles on
    const cols = page.cols || 6;
    const rows = Math.max(0, ...page.tiles.map(t => t.gy + freeSpan(t, cols).h - 1)) + 1;
    for (let gy = 1; gy <= rows; gy++) {
      for (let gx = 1; gx <= cols; gx++) {
        if (grid._used.has(gx + ',' + gy)) continue;
        const c = document.createElement('div');
        c.className = 'cell';
        c.dataset.gx = gx;
        c.dataset.gy = gy;
        c.style.gridColumn = String(gx);
        c.style.gridRow = String(gy);
        grid.appendChild(c);
      }
    }
  }
  if (SV.editing) {
    const add = document.createElement('div');
    add.className = 'tile addtile';
    add.innerHTML = icon('plus') + '<span>Kachel</span>';
    add.onclick = () => Editor.addTile(page);
    grid.appendChild(add);
    Editor.sortable(grid, page, '.tile[data-tile]');
  }
  const fw = fitWidth(page);
  if (fw) {
    grid.classList.add('fit');
    grid.style.width = fw + 'px';
    grid._fit = page;
  }
  box.appendChild(grid);
  if (!free) applySizes(grid, page);
  if (fw) applyFit(grid);
  if (measure.length) watchRows(grid, measure);
}

/** Rows needed by content tiles; when that changes, the page is laid out again (once per change). */
function watchRows(grid, measure) {
  const css = getComputedStyle(grid);
  const th = parseFloat(css.getPropertyValue('--th')) || 130;
  const gap = parseFloat(css.rowGap) || 12;
  const check = () => {
    let changed = false;
    for (const [el, t] of measure) {
      if (!el.isConnected) continue;
      const rows = Math.max(1, Math.ceil((el.getBoundingClientRect().height / (grid._zoom || 1) + gap - 2) / (th + gap)));
      if (rows !== (autoRows.get(t) || 1)) {
        autoRows.set(t, rows);
        changed = true;
      }
    }
    if (changed && !document.querySelector('.tile.dragging')) {
      clearTimeout(watchRows.timer);
      watchRows.timer = setTimeout(() => {
        renderPage();
        renderSide();
      }, 60);
    }
  };
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => (grid.isConnected ? check() : ro.disconnect()));
    for (const [el] of measure) ro.observe(el);
  } else setTimeout(check, 300);
}

/** Optional split screen on the touch PC: panels with tabs on the right. */
function renderSide() {
  const side = $('side');
  const pages = sidePages();
  $('app').classList.toggle('split', Boolean(pages));
  side.hidden = !pages;
  side.textContent = '';
  if (!pages) return;
  SV.sideTab = SV.sideTab || {};
  for (const [key, list] of [['top', pages.top], ['bottom', pages.bottom]]) {
    if (!list.length) continue;
    const box = document.createElement('section');
    box.className = 'sidebox';
    const tabs = document.createElement('div');
    tabs.className = 'sidetabs';
    const cur = list.find(p => p.id === SV.sideTab[key]) || list[0];
    for (const p of list) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = p.name;
      b.className = p.id === cur.id ? 'active' : '';
      b.onclick = () => {
        SV.sideTab[key] = p.id;
        renderSide();
      };
      tabs.appendChild(b);
    }
    if (list.length > 1) box.appendChild(tabs);
    const content = document.createElement('div');
    content.className = 'sidecontent';
    renderPageInto(content, cur);
    box.appendChild(content);
    side.appendChild(box);
  }
}

function renderTile(t, page) {
  const el = document.createElement('div');
  el.className = 'tile ' + t.type + ' size-' + (t.size || '1');
  el.dataset.tile = t.id;
  el.dataset.page = page.id;
  el.dataset.ids = ' ' + tileIds(t).join(' ') + ' ';
  fillTile(el, t);
  if (!SV.editing && Timers.supports(t)) Timers.longPress(el, () => openSheet(t));
  el.addEventListener('click', e => {
    if (SV.editing) return Editor.justDragged() || Editor.editTile(page, t);
    if (e.target.closest('button, input, .marker')) return;
    tileTap(t);
  });
  return el;
}

// ---------------- list page (rows like a classic touch panel) ----------------

function renderList(box, page) {
  const list = document.createElement('div');
  list.className = 'list';
  for (const t of visibleTiles(page)) {
    const el = document.createElement('div');
    el.className = 'lrow ' + t.type;
    el.dataset.tile = t.id;
    el.dataset.page = page.id;
    el.dataset.ids = ' ' + tileIds(t).join(' ') + ' ';
    fillRow(el, t);
    if (!SV.editing && Timers.supports(t)) Timers.longPress(el, () => openSheet(t));
    el.addEventListener('click', e => {
      if (SV.editing) return Editor.justDragged() || Editor.editTile(page, t);
      if (e.target.closest('button, input')) return;
      if (['camera', 'link', 'page', 'thermostat', 'value', 'multi', 'dimmer', 'blind', 'alarm', 'radio', 'climate', 'contact', 'leave', 'arrive', 'fire', 'firedet', 'color', 'vent', 'robot', 'car'].includes(t.type)) tileTap(t);
    });
    list.appendChild(el);
  }
  if (SV.editing) {
    const add = document.createElement('div');
    add.className = 'lrow addrow';
    add.innerHTML = icon('plus') + '<span>Eintrag</span>';
    add.onclick = () => Editor.addTile(page);
    list.appendChild(add);
    Editor.sortable(list, page, '.lrow[data-tile]');
  }
  const fw = fitWidth(page);
  if (fw) {
    list.classList.add('fit');
    list.style.width = fw + 'px';
    list._fit = page;
  }
  box.appendChild(list);
  if (fw) applyFit(list);
}

/**
 * HTML from a data point (e.g. a table made by a script), shown in a shadow root so its styles stay
 * inside. Scripts, event handlers, frames, forms and javascript: links are removed - a data point
 * must not be able to run code in SmartView (which can switch things).
 */
function safeHtml(text) {
  const doc = new DOMParser().parseFromString('<!doctype html><body>' + String(text === null || text === undefined ? '' : text), 'text/html');
  doc.body.querySelectorAll('script,iframe,frame,object,embed,link,meta,base,form,input,button,textarea,select,noscript,template').forEach(n => n.remove());
  for (const n of doc.body.querySelectorAll('*')) {
    for (const a of [...n.attributes]) {
      const name = a.name.toLowerCase();
      const v = a.value.replace(/[\s\u0000-\u001f]+/g, '').toLowerCase();
      if (name.startsWith('on') || (/^(href|src|xlink:href|action|formaction|srcset|poster|background)$/.test(name) && /^(javascript|vbscript|data:text\/html)/.test(v))) {
        n.removeAttribute(a.name);
      }
    }
    // pictures of the ioBroker web adapter (VIS): "/vis.0/…/img.png" or "img/x.png" -> through SmartView
    if (n.tagName === 'IMG' && n.getAttribute('src')) {
      const src = n.getAttribute('src').trim();
      if (src.startsWith('/') && !src.startsWith('//')) n.setAttribute('src', 'web' + src);
      else if (!/^[a-z][a-z0-9+.-]*:|^\/\//i.test(src)) n.setAttribute('src', 'web/vis-2/' + src);
    }
  }
  return doc.body.innerHTML;
}

function renderHtml(host, value) {
  if (!host) return;
  const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
  root.innerHTML = '<style>:host{display:block;overflow:auto;color:inherit;font:inherit}table{border-collapse:collapse;max-width:100%}img,svg{max-width:100%}</style>' +
    (value === null || value === undefined || value === '' ? '<span style="opacity:.6">–</span>' : safeHtml(value));
}

function fillRow(el, t) {
  if (t.type === 'energy') return energyTile(el, t);
  if (t.type === 'chart') return chartTile(el, t);
  const stt = tileState(t);
  el.classList.toggle('on', stt === 'on');
  el.classList.toggle('alert', stt === 'alert');
  el.classList.toggle('warn', stt === 'warn');
  el.classList.toggle('fault', stt === 'fault');
  el.classList.toggle('detoff', stt === 'detoff');
  el.classList.toggle('missing', missing(t));
  const head = '<span class="lic">' + tileIc(t) + '</span><span class="lname">' + esc(t.label || '') + '</span>';
  let ctl = '';
  switch (t.type) {
    case 'heading':
      el.innerHTML = '<span class="lname">' + esc(t.label) + '</span>';
      return;
    case 'windows':
      el.classList.add('htmlrow');
      el.innerHTML = windowsHtml(t);
      return;
    case 'appliances':
      el.classList.add('htmlrow');
      el.innerHTML = appliancesHtml(t, el.dataset.page);
      return;
    case 'waste':
      el.classList.add('htmlrow');
      el.innerHTML = wasteHtml(t, el.dataset.page);
      return;
    case 'weather':
      el.classList.add('htmlrow');
      el.innerHTML = weatherHtml(t, el.dataset.page);
      return;
    case 'html':
      el.classList.add('htmlrow');
      el.innerHTML = (t.label ? '<div class="hlabel">' + esc(t.label) + '</div>' : '') + '<div class="htmlhost"></div>' + warnMark(t);
      renderHtml(el.querySelector('.htmlhost'), val(t.state));
      return;
    case 'switch': {
      if (tileEntries(t)) {
        ctl = '<button type="button" class="lon" data-a="entries">AUSWAHL</button><span class="lval">' + esc(entriesSummary(t)) + '</span>';
        break;
      }
      const known = swKnown(t);
      ctl = (swPush(t) ? '<button type="button" class="lon" data-push="' + esc(t.state || '') + '">DRÜCKEN</button>' : '<button type="button" class="lon" data-a="on">EIN</button><button type="button" class="loff" data-a="off">AUS</button>') +
        '<span class="lamp' + (known ? (switchOn(t) ? ' on' : ' off') : '') + '"></span>';
      break;
    }
    case 'dimmer': {
      const lvl = Math.round(dimOn(t) ? dimLevel(t) : 0);
      ctl = '<button type="button" data-a="dimdown" aria-label="dunkler">' + icon('minus') + '</button><button type="button" data-a="dimup" aria-label="heller">' + icon('plus') + '</button>' +
        '<span class="lbar"><span style="width:' + lvl + '%"></span></span><span class="lval">' + lvl + ' %</span>';
      break;
    }
    case 'car': {
      const c = carInfo(t);
      ctl = '<span class="lval">' + (c.soc !== null ? c.soc + ' %' : '–') + (c.line ? ' · ' + esc(c.line) : '') + '</span>';
      break;
    }
    case 'robot': {
      const r = robotInfo(t);
      ctl = '<span class="lval' + (r.error ? ' bad' : '') + '">' + esc(r.line) + (r.battery !== null ? ' · ' + r.battery + ' %' : '') + '</span>';
      break;
    }
    case 'vent': {
      const v = ventInfo(t);
      ctl = (v.line ? '<span class="lsub' + (v.cls ? ' ' + v.cls : '') + '">' + esc(v.line) + '</span>' : '') + '<span class="lval">' + esc(v.label) + '</span>';
      break;
    }
    case 'color': {
      const c = colorInfo(t);
      ctl = '<button type="button" class="lon" data-a="con">EIN</button><button type="button" class="loff" data-a="coff">AUS</button>' +
        '<span class="lval">' + esc(colorText(t, c)) + '</span><span class="lamp' + (c.on ? ' on' : ' off') + '"' + (c.on && c.css ? ' style="background:' + c.css + '"' : '') + '></span>';
      break;
    }
    case 'blind':
      if (tileEntries(t)) {
        ctl = '<button type="button" data-a="entries">AUSWAHL</button><span class="lval">' + esc(entriesSummary(t)) + '</span>';
        break;
      }
      ctl = '<button type="button" data-a="up" aria-label="' + blindWords(t)[0] + '">' + icon('up') + '</button><button type="button" data-a="down" aria-label="' + blindWords(t)[1] + '">' + icon('down') + '</button>' +
        (t.stop ? '<button type="button" data-a="stop">STOPP</button>' : '') + '<span class="lval">' + blindText(t) + '</span>';
      break;
    case 'gate':
      ctl = gateButtons(t) + '<span class="lval">' + gateText(t) + '</span>';
      break;
    case 'alarm': {
      const c = alarmCur(t);
      const a = alarmInfo(c);
      const line = alarmLine(t, c, a);
      ctl = (c._circs ? '<button type="button" data-a="circ" data-v="1" aria-label="nächster Bereich">⇄</button><span class="lsub">' + esc(c._circs[c._circ].label) + '</span>' : '') +
        (line ? '<span class="lsub ' + line[0] + '">' + esc(line[1]) + '</span>' : '') + '<span class="lval">' + esc(a.text) + '</span>';
      break;
    }
    case 'firedet': {
      const f = fdInfo(t);
      ctl = (f.detail ? '<span class="lsub">' + esc(f.detail) + '</span>' : '') + '<span class="lval' + (f.alarm ? ' alarmtxt' : '') + '">' + esc(f.text) + '</span>';
      break;
    }
    case 'fire': {
      const f = fireInfo(t);
      ctl = (f.line && f.line[1] ? '<span class="lsub ' + f.line[0] + '">' + esc(f.line[1]) + '</span>' : '') + '<span class="lval">' + esc(f.text) + '</span>';
      break;
    }
    case 'contact': {
      const c = contactStatus(t);
      ctl = (c.ts && c.status !== 'unknown' ? '<span class="lsub">seit ' + since(c.ts) + '</span>' : '') + '<span class="lval">' + esc(contactText(t)) + '</span>';
      break;
    }
    case 'climate': {
      const line = climLine(t);
      const m = climMain(t);
      ctl = '<span class="lsub ' + line[0] + '">' + esc(line[1]) + '</span>' + (m ? '<span class="lval">' + esc(m.text + ' ' + m.unit) + '</span>' : '') +
        (t.state ? '<button type="button" data-a="' + (climOn(t) ? 'cloff' : 'clon') + '">' + (climOn(t) ? 'AUS' : 'EIN') + '</button>' : '');
      break;
    }
    case 'radio': {
      const c = radioCur(t);
      const sub = (c._circs ? [c._circs[c._circ].label] : []).concat(radioPlaying(c) && c.title && val(c.title) ? [String(val(c.title))] : []).join(' · ');
      ctl = (c._circs ? '<button type="button" data-a="circ" data-v="1" aria-label="nächster Raum">⇄</button>' : '') + (sub ? '<span class="lsub">' + esc(sub) + '</span>' : '') +
        (radioPlaying(c) ? '<button type="button" data-a="rstop" aria-label="Stopp">' + icon('stop') + '</button>' : '') + '<span class="lval">' + esc(radioText(c)) + '</span>';
      break;
    }
    case 'wallbox':
      ctl = '<span class="lsub' + (wbLimited(t) ? ' wblim' : '') + '">' + esc(wbLine(t)) + '</span><span class="lval">' + esc(wbBig(t)) + '</span>';
      break;
    case 'thermostat': {
      const c = thermoCur(t);
      const f = fmt({ decimals: 1, unit: c.unit }, thermoSetId(c));
      const a = c.status ? fmt({ decimals: 1, unit: c.unit }, c.status) : null;
      const sub = (c._circs ? [c._circs[c._circ].label] : []).concat(a ? ['Ist ' + a.text + ' ' + (a.unit || '°C')] : []).concat(thermoChips(c)).join(' · ');
      ctl = (c._circs ? '<button type="button" data-a="circ" data-v="1" aria-label="nächster Kreis">⇄</button>' : '') + (sub ? '<span class="lsub">' + esc(sub) + '</span>' : '') +
        (t.fixedSet ? '<span class="lval">' + esc(f.text) + ' ' + esc(f.unit || '°C') + '</span>' :
          '<button type="button" data-a="minus" aria-label="weniger">' + icon('minus') + '</button><span class="lval">' + esc(f.text) + ' ' + esc(f.unit || '°C') + '</span><button type="button" data-a="plus" aria-label="mehr">' + icon('plus') + '</button>');
      break;
    }
    case 'value': {
      const f = fmt(t, t.state);
      ctl = '<span class="lval big">' + esc(f.text) + (f.unit ? ' ' + esc(f.unit) : '') + '</span>';
      break;
    }
    case 'multi':
      ctl = '<span class="lmulti">' + (t.rows || []).map(r => {
        const f = fmt({ decimals: r.decimals, unit: r.unit }, r.state);
        return '<span><small>' + esc(r.label) + '</small> ' + esc(f.text) + (f.unit ? ' ' + esc(f.unit) : '') + '</span>';
      }).join('') + '</span>';
      break;
    case 'button':
      ctl = tileEntries(t) ? '<button type="button" data-a="entries">AUSWAHL</button>' : '<button type="button" data-a="press">Auslösen</button>';
      break;
    case 'camera':
      el.innerHTML = head + (t.camera ? '<span class="lcamwrap"><img class="camimg lcam" alt="" data-cam="' + esc(t.camera) + '"></span>' : '');
      const img = el.querySelector('img.camimg');
      if (img) {
        if (t.detectBoxes) {
          const wrap = img.parentElement;
          wrap.dataset.det = '1';
          wrap._det = () => drawDetect(wrap, t);
        }
        loadCam(img);
        startCams();
      }
      return;
    case 'link':
    case 'page':
      ctl = '<span class="lval">›</span>';
      break;
  }
  el.innerHTML = head + '<span class="lctl">' + ctl + '</span>' + warnMark(t);
  bindControls(el, t);
  Timers.mark(el, t);
  dragHandle(el);
}

/** Edit mode: grip to move a tile at once (touch screens turn a long press into a right click). */
function dragHandle(el) {
  if (SV.editing && !el.querySelector(':scope > .dragh')) el.insertAdjacentHTML('beforeend', '<span class="dragh" title="Ziehen zum Verschieben" aria-label="Verschieben">⠿</span>');
  // tiles (not list rows): grip to change the size
  if (SV.editing && el.classList.contains('tile') && !el.querySelector(':scope > .sizeh')) el.insertAdjacentHTML('beforeend', '<span class="sizeh" title="Ziehen ändert die Größe" aria-label="Größe ändern">◢</span>');
}

function pageName(id) {
  const p = layout().pages.find(x => x.id === id);
  return p ? p.name : '';
}

function pageIcon(id) {
  const p = layout().pages.find(x => x.id === id);
  return p ? p.icon : 'home';
}

function tileTap(t) {
  if (t.type === 'page') {
    if (t.target) location.hash = encodeURIComponent(t.target);
    return;
  }
  if (t.type === 'multi' || t.type === 'energy' || t.type === 'waste' || t.type === 'weather' || t.type === 'chart') return openSheet(t);
  // plan tile: a tap beside the symbols opens the plan page only with the tick "openPlan"
  if (t.type === 'planview') {
    if (t.target && t.openPlan) location.hash = encodeURIComponent(t.target);
    return;
  }
  if (tileEntries(t)) return openSheet(t);
  // push button: pressed and released by pointerdown / pointerup (data-push), the click does nothing more
  if (swPush(t)) return;
  if (t.type === 'switch' || t.type === 'dimmer') return toggle(t);
  if (t.type === 'button') return press(t);
  if (t.type === 'camera') return openCam(t.camera, t.label, false, t);
  if (t.type === 'link') return openLink(t);
  if (t.type === 'blind' || t.type === 'gate' || t.type === 'thermostat' || t.type === 'value' || t.type === 'wallbox' || t.type === 'alarm' || t.type === 'radio' || t.type === 'climate' || t.type === 'contact' || t.type === 'leave' || t.type === 'arrive' || t.type === 'fire' || t.type === 'color' || t.type === 'vent' || t.type === 'robot' || t.type === 'car' || t.type === 'firedet') return openSheet(t);
}

// ---------------- label above the tile (layout.labelOut / tile labelPos) ----------------

/** tile currently drawn with its label outside: its inner name lines stay empty */
let loTile = null;

function labelOut(t) {
  if (!t || t.type === 'heading') return false;
  const l = layout();
  return t.labelPos === 'out' || (t.labelPos !== 'in' && Boolean(l && l.labelOut));
}

/** name inside the tile ('' while it is shown above) */
function tlabel(t, def) {
  return loTile === t ? '' : t.label || def || '';
}

/** the name above the tile (kept as first child, the tile's content is redrawn below it) */
function outLabel(el, t) {
  const on = labelOut(t);
  el.classList.toggle('lout', on);
  let o = el.querySelector(':scope > .olbl');
  if (!on) {
    if (o) o.remove();
    return;
  }
  if (!o) {
    o = document.createElement('div');
    o.className = 'olbl';
  }
  if (el.firstChild !== o) el.prepend(o);
  o.textContent = t.label || '';
}

function fillTile(el, t) {
  loTile = labelOut(t) ? t : null;
  try {
    fillTileInner(el, t);
  } finally {
    loTile = null;
  }
  outLabel(el, t);
}

function fillTileInner(el, t) {
  if (t.type === 'energy') return energyTile(el, t);
  if (t.type === 'chart') return chartTile(el, t);
  if (t.type === 'planview') return planTile(el, t);
  pushMark(el, t);
  const stt = tileState(t);
  el.classList.toggle('on', stt === 'on');
  el.classList.toggle('alert', stt === 'alert');
  el.classList.toggle('warn', stt === 'warn');
  el.classList.toggle('fault', stt === 'fault');
  el.classList.toggle('detoff', stt === 'detoff');
  el.classList.toggle('missing', missing(t));
  el.classList.toggle('tap', !['heading', 'html', 'windows', 'appliances'].includes(t.type) && !(t.type === 'planview' && !t.openPlan));
  const label = '<div class="lbl">' + esc(tlabel(t)) + '</div>';
  const ic = '<span class="tic">' + tileIc(t) + '</span>';
  let html = '';
  switch (t.type) {
    case 'heading':
      html = esc(t.label);
      break;
    case 'switch':
      if (tileEntries(t)) {
        html = '<div class="row1">' + ic + '<span class="tval">' + esc(entriesSummary(t)) + '</span></div>' + label;
        break;
      }
      html = '<div class="row1">' + ic + '<span class="tval">' + (swKnown(t) ? (switchOn(t) ? 'Ein' : 'Aus') : swPush(t) ? 'Taster' : swTrigger(t) ? 'Impuls' : '–') + '</span></div>' + label;
      break;
    case 'dimmer': {
      const on = dimOn(t);
      html = '<div class="row1">' + ic + '<span class="tval">' + (on ? Math.round(dimLevel(t)) + ' %' : 'Aus') + '</span></div>' + label;
      if (t.state) html += '<input type="range" min="0" max="100" step="1" value="' + Math.round(dimLevel(t)) + '" aria-label="Helligkeit">';
      break;
    }
    case 'car': {
      const c = carInfo(t);
      html = '<div class="row1">' + ic + '<span class="tval">' + (c.soc !== null ? c.soc + ' %' : '–') + '</span></div>' +
        '<div class="carbar"><span style="width:' + (c.soc || 0) + '%"></span></div>' +
        '<div class="tsub">' + esc(c.line) + '</div>' + label;
      break;
    }
    case 'robot': {
      const r = robotInfo(t);
      // small tile: status at the top, name + battery below, buttons at the bottom
      html = '<div class="row1">' + ic + '<span class="tval' + (r.error ? ' bad' : '') + '">' + esc(r.line) + '</span></div>' +
        '<div class="lbl">' + esc(tlabel(t)) + (r.battery !== null ? (tlabel(t) ? ' · ' : '') + r.battery + ' %' : '') + '</div>' + robotButtons(t, r);
      break;
    }
    case 'vent': {
      const v = ventInfo(t);
      html = '<div class="row1">' + ic + '<span class="tval">' + esc(v.label) + '</span></div>' +
        (v.line ? '<div class="tsub' + (v.cls ? ' ' + v.cls : '') + '">' + esc(v.line) + '</div>' : '') + label;
      break;
    }
    case 'color': {
      const c = colorInfo(t);
      html = '<div class="row1">' + colorIc(t, c) + '<span class="tval">' + (c.on ? (c.bright !== null ? Math.round(c.bright) + ' %' : 'Ein') : 'Aus') + '</span></div>' +
        (c.on ? '<div class="tsub">' + esc(c.name) + '</div>' : '') + label;
      break;
    }
    case 'blind':
      if (tileEntries(t)) {
        html = '<div class="row1">' + ic + '<span class="tval">' + esc(entriesSummary(t)) + '</span></div>' + label;
        break;
      }
      html = '<div class="row1">' + ic + '<span class="tval">' + blindText(t) + '</span></div>' + label +
        '<div class="ctl"><button type="button" data-a="up" aria-label="' + blindWords(t)[0] + '">' + icon('up') + '</button>' +
        (t.stop ? '<button type="button" data-a="stop" aria-label="Stopp">' + icon('stop') + '</button>' : '') +
        '<button type="button" data-a="down" aria-label="' + blindWords(t)[1] + '">' + icon('down') + '</button></div>';
      break;
    case 'gate':
      html = '<div class="row1">' + ic + '<span class="tval">' + gateText(t) + '</span></div>' + label + '<div class="ctl">' + gateButtons(t) + '</div>';
      break;
    case 'alarm': {
      // several areas: ‹ area › instead of the label line, like the heating circuits
      const c = alarmCur(t);
      const a = alarmInfo(c);
      const line = alarmLine(t, c, a);
      html = '<div class="row1">' + ic + '</div><div class="big">' + esc(a.text) + '</div>' +
        (line ? '<div class="tsub ' + line[0] + '">' + esc(line[1]) + '</div>' : '') + (c._circs ? circSwitcher(c) : label);
      break;
    }
    case 'firedet': {
      const f = fdInfo(t);
      html = '<div class="row1">' + ic + '<span class="tval' + (f.alarm ? ' alarmtxt' : '') + '">' + esc(f.text) + '</span></div>' + label;
      break;
    }
    case 'fire': {
      const f = fireInfo(t);
      html = '<div class="row1">' + ic + '</div><div class="big' + (f.alarm ? ' alarmtxt' : '') + '">' + esc(f.text) + '</div>' +
        (f.line && f.line[1] ? '<div class="tsub ' + f.line[0] + '">' + esc(f.line[1]) + '</div>' : '') + label;
      break;
    }
    case 'ref': {
      // edit mode (or the original is gone): a placeholder with the original's name
      const o = RefLogic.find(layout(), t.ref);
      html = '<div class="row1">' + ic + '<span class="tval">↪</span></div><div class="lbl">' + esc(loTile === t ? '' : t.label || (o ? o.label || o.type : '')) + '</div>' +
        '<div class="tsub">' + (o ? 'Verknüpfung' : 'Original fehlt') + '</div>';
      break;
    }
    case 'leave':
    case 'arrive':
      html = '<div class="row1">' + ic + '</div>' + label;
      break;
    case 'contact': {
      const c = contactStatus(t);
      html = '<div class="row1">' + ic + '</div><div class="big">' + esc(contactText(t)) + '</div>' +
        (c.ts && c.status !== 'unknown' ? '<div class="tsub">seit ' + since(c.ts) + '</div>' : '') + label;
      break;
    }
    case 'climate': {
      const m = climMain(t);
      const line = climLine(t);
      html = '<div class="row1">' + ic + '<span class="tval">' + (m ? esc(m.text + ' ' + m.unit) : '') + '</span></div>' +
        '<div class="big">' + (climOn(t) ? 'Ein' : 'Aus') + '</div><div class="tsub ' + line[0] + '">' + esc(line[1].replace(/^(Ein|Aus)( · )?/, '')) + '</div>' + label;
      break;
    }
    case 'radio': {
      const c = radioCur(t);
      const title = radioPlaying(c) && c.title ? String(val(c.title) || '') : '';
      const vol = c.volume ? fmt({ decimals: 0, unit: '%' }, c.volume) : null;
      html = '<div class="row1">' + ic + '<span class="tval">' + esc(vol && vol.text !== '–' && radioPlaying(c) ? vol.text + ' %' : '') + '</span></div>' +
        '<div class="big">' + esc(radioText(c)) + '</div>' + (title ? '<div class="tsub">' + esc(title) + '</div>' : '') + (c._circs ? circSwitcher(c) : label);
      break;
    }
    case 'wallbox': {
      const kwh = t.energy ? fmt({ decimals: 1, unit: 'kWh' }, t.energy) : null;
      html = '<div class="row1">' + ic + '<span class="tval">' + esc(kwh && kwh.text !== '–' ? kwh.text + ' kWh' : '') + '</span></div>' +
        '<div class="big">' + esc(wbBig(t)) + '</div><div class="tsub' + (wbLimited(t) ? ' wblim' : '') + '">' + esc(wbLine(t)) + '</div>' +
        (wbCarLine(t) ? '<div class="tsub wbcar">🚗 ' + esc(wbCarLine(t)) + '</div>' : '') + label +
        (t.mode && (t.size === 'l' || (t.sh || 0) >= 2) ? '<div class="ctl wbm">' + wbModeButtons(t) + '</div>' : '');
      break;
    }
    case 'value': {
      const f = fmt(t, t.state);
      html = '<div class="row1">' + ic + '</div><div class="big">' + esc(f.text) + (f.unit ? '<small>' + esc(f.unit) + '</small>' : '') + '</div>' + label;
      break;
    }
    case 'button':
      html = '<div class="row1">' + ic + (tileEntries(t) ? '<span class="tval">' + esc(entriesSummary(t)) + '</span>' : '') + '</div>' + label;
      break;
    case 'thermostat': {
      // tap opens the sheet with − / +; with several circuits ‹ › switches them on the tile
      const c = thermoCur(t);
      const f = fmt({ decimals: 1, unit: c.unit }, thermoSetId(c));
      const a = c.status ? fmt({ decimals: 1, unit: c.unit }, c.status) : null;
      const chips = thermoChips(c);
      html = '<div class="row1">' + ic + '<span class="tval">' + (a ? 'Ist ' + esc(a.text) + ' ' + esc(a.unit || '°C') : '') + '</span></div>' +
        '<div class="big">' + esc(f.text) + '<small>' + esc(f.unit || '°C') + '</small></div>' +
        (chips.length ? '<div class="tsub">' + esc(chips.join(' · ')) + '</div>' : '') + (c._circs ? circSwitcher(c) : label);
      break;
    }
    case 'camera':
      html = (t.camera ? '<img class="camimg" alt="" data-cam="' + esc(t.camera) + '">' : '<div class="planempty">Keine Kamera gewählt</div>') + '<span class="camlbl">' + esc(tlabel(t)) + '</span>';
      break;
    case 'link':
      html = '<div class="row1">' + ic + '</div>' + label;
      break;
    case 'page':
      // menu button: name top left, large symbol bottom right
      html = '<div class="pname">' + esc(loTile === t ? '' : t.label || pageName(t.target)) + '</div><span class="pic">' + icon(t.icon || pageIcon(t.target)) + '</span>';
      break;
    case 'html':
      html = (tlabel(t) ? '<div class="hlabel">' + esc(t.label) + '</div>' : '') + '<div class="htmlhost"></div>';
      break;
    case 'windows':
      html = windowsHtml(t);
      break;
    case 'appliances':
      html = appliancesHtml(t, el.dataset.page);
      break;
    case 'waste':
      html = wasteHtml(t, el.dataset.page);
      break;
    case 'weather':
      html = weatherHtml(t, el.dataset.page);
      break;
    case 'multi': {
      const rows = t.rows || [];
      if (rows.length === 1) {
        const f = fmt({ decimals: rows[0].decimals, unit: rows[0].unit }, rows[0].state);
        html = '<div class="row1">' + ic + '</div><div class="big">' + esc(f.text) + (f.unit ? '<small>' + esc(f.unit) + '</small>' : '') + '</div>' + label;
      } else {
        html = '<div class="mhead">' + ic + '<span class="mlabel">' + esc(tlabel(t)) + '</span></div><div class="mrows">' + rows.map(r => {
          const f = fmt({ decimals: r.decimals, unit: r.unit }, r.state);
          return '<div class="mrow"><span>' + esc(r.label) + '</span><b>' + esc(f.text) + (f.unit ? ' ' + esc(f.unit) : '') + '</b></div>';
        }).join('') + '</div>';
      }
      break;
    }
  }
  html += warnMark(t);
  if (t.pin) html += '<span class="pinmark" title="mit PIN geschützt">' + icon('lock') + '</span>';
  if (t.type === 'switch' || t.type === 'dimmer' || t.type === 'blind') html += pendHtml(t);
  el.innerHTML = html;
  if (t.type === 'appliances') fitApps(el);
  if (t.type === 'html') renderHtml(el.querySelector('.htmlhost'), val(t.state));
  bindControls(el, t);
  Timers.mark(el, t);
  dragHandle(el);
  el.classList.toggle('multirow', t.type === 'multi' && (t.rows || []).length > 1);
  if (t.type === 'camera') {
    const img = el.querySelector('img.camimg');
    if (t.detectBoxes) {
      el.dataset.det = '1';
      el._det = () => drawDetect(el, t);
      if (img && img.complete && img.naturalWidth) drawDetect(el, t);
    }
    if (img) loadCam(img);
    startCams();
  }
}

function bindControls(el, t) {
  for (const b of el.querySelectorAll('button[data-a]')) {
    b.onclick = e => {
      e.stopPropagation();
      if (SV.editing) {
        const p = pageOf(el);
        return p && Editor.editTile(p, t);
      }
      const a = b.dataset.a;
      if (a === 'entries') return openSheet(t);
      if (a.startsWith('ent-')) return entryAction(t, a, Number(b.dataset.e));
      if (a === 'dimup' || a === 'dimdown') {
        const cur = dimOn(t) ? dimLevel(t) : 0;
        const next = Math.max(0, Math.min(100, Math.round((cur + (a === 'dimup' ? 10 : -10)) / 10) * 10));
        if (t.switchState && next > 0 && !dimOn(t)) send(t.switchState, true);
        if (t.state) send(t.state, next);
        else if (t.switchState) send(t.switchState, next > 0);
        return;
      }
      if (a === 'wbcar') {
        const car = wbCar(t);
        if (car) openSheet(car);
        return;
      }
      if (t.type === 'car' && (a === 'carclim' || a === 'carcharge')) {
        const id = a === 'carclim' ? t.climate : t.charge;
        return send(id, !truthy(val(id)));
      }
      if (t.type === 'robot' && a === 'rob') return send(t[b.dataset.v], true);
      if (t.type === 'robot' && a === 'robzone') {
        const z = (t.zones || [])[Number(b.dataset.v)];
        if (z && truthy(val(t.dirty))) return toast('Sperrzonen werden gerade mit der Husqvarna-Cloud abgeglichen – später nochmal versuchen', true);
        if (z) send(z.state, !truthy(val(z.state)));
        return;
      }
      if (t.type === 'robot' && a === 'robroom') {
        const set = robotPicked(t);
        if (set.has(b.dataset.v)) set.delete(b.dataset.v);
        else {
          // only one floor / map at a time: the robot cleans rooms of the floor it is on
          const room = (t.segRooms || []).find(r => r.state === b.dataset.v);
          for (const r of t.segRooms || []) if (room && r.floor !== room.floor) set.delete(r.state);
          set.add(b.dataset.v);
        }
        const sh = SV.sheet && SV.sheet.el.querySelector('.sheet');
        if (sh) fillSheet(sh, SV.sheet.tile);
        return;
      }
      if (t.type === 'robot' && a === 'robclean') {
        // room switches (chosen true, all others false), then the start; dreame: active map first
        const set = robotPicked(t);
        if (!set.size) return;
        const first = (t.segRooms || []).find(r => set.has(r.state));
        if (t.segMap && first && first.map !== undefined && String(val(t.segMap)) !== first.map) send(t.segMap, first.map);
        for (const r of t.segRooms || []) {
          if (truthy(val(r.state)) !== set.has(r.state)) send(r.state, set.has(r.state));
        }
        setTimeout(() => send(t.segStart, true), 1000);
        toast((set.size === 1 ? '1 Raum wird' : set.size + ' Räume werden') + ' gereinigt');
        return;
      }
      if (t.type === 'robot' && a === 'robarea') {
        // husqvarna: work area id first, then the start button
        send(t.areaId, typedVal(b.dataset.v));
        setTimeout(() => send(t.areaStart, true), 500);
        return;
      }
      if (t.type === 'vent' && ['voff', 'vstage', 'vauto', 'vboost', 'vboostoff'].includes(a)) {
        return ventCmd(t, a.slice(1), a === 'vstage' ? Number(b.dataset.v) : undefined);
      }
      if (t.type === 'color' && ['con', 'coff', 'cpre', 'cnext'].includes(a)) {
        if (a === 'cpre') return colorCmd(t, 'preset', Number(b.dataset.v));
        return colorCmd(t, a === 'con' ? 'on' : a === 'coff' ? 'off' : 'next');
      }
      if ((a === 'up' || a === 'down' || a === 'stop') && blindBlocked(t)) return;
      if (a === 'gopen') gateCmd(t, 'open');
      else if (a === 'gclose') gateCmd(t, 'close');
      else if (a === 'gstop') gateCmd(t, 'stop');
      else if (a === 'up') blindWrite(t, 100);
      else if (a === 'down') blindWrite(t, 0);
      else if (a === 'stop') send(t.stop, true);
      else if ((a === 'plus' || a === 'minus') && t.fixedSet) return;
      else if (a === 'plus') thermoStep(thermoCur(t), 1);
      else if (a === 'minus') thermoStep(thermoCur(t), -1);
      else if (a === 'mode') sendMode(thermoCur(t), b.dataset.v);
      else if (a === 'circ') {
        const c = t.type === 'alarm' ? alarmCur(t) : t.type === 'radio' ? radioCur(t) : thermoCur(t);
        circSwitch(t, (c._circ || 0) + Number(b.dataset.v));
      } else if (a === 'circsel') circSwitch(t, Number(b.dataset.v));
      else if (a === 'wbmode') send(t.mode, b.dataset.v);
      else if (a === 'wbplus') wbCurrentStep(t, 1);
      else if (a === 'wbminus') wbCurrentStep(t, -1);
      else if (a === 'on') t.type === 'switch' ? send(t.state, !t.invert) : t.switchState ? send(t.switchState, true) : send(t.state, lastLevel(t));
      else if (a === 'off') t.type === 'switch' ? send(t.state, Boolean(t.invert)) : t.switchState ? send(t.switchState, false) : (rememberLevel(t, dimLevel(t)), send(t.state, 0));
      else if (a === 'press') press(t);
      else if (a === 'wasteref') {
        if (SV.ws && SV.ws.readyState === 1) SV.ws.send(JSON.stringify({ type: 'wasteRefresh' }));
        toast('Kalender wird geladen …');
      }
      else if (a === 'scene') sceneRun(t);
      else if (a === 'fsilence') send(t.silence, true);
      else if (a === 'freset') {
        if (confirm('Brandmeldeanlage wirklich zurücksetzen?')) send(t.reset, true);
      } else if (a === 'fdself') {
        // single detector tile: off / on via its mode
        if (!t.mode || !t.control) return;
        const off = Boolean(t.disabled && truthy(val(t.disabled)));
        const m = fireModes(t);
        const v = off ? m.on : m.off;
        if (v === undefined) return toast('Diese Betriebsart kennt der Melder nicht', true);
        if (!off && !confirm('„' + (t.label || 'Melder') + '“ abschalten? ' + (t.fdAuto === 'sounder' || t.fdKind === 'sounder' ? 'Er alarmiert dann nicht mehr.' : 'Er meldet dann keinen Brand mehr.'))) return;
        send(t.mode, Number(v));
      } else if (a === 'fdet') {
        const d = (t.detectors || [])[Number(b.dataset.v)];
        if (!d || !d.mode) return;
        const off = Boolean(d.off && truthy(val(d.off)));
        const m = fireModes(d);
        const v = off ? m.on : m.off;
        if (v === undefined) return;
        if (!off && !confirm('Melder „' + d.label + '“ abschalten? Er meldet dann keinen Brand mehr.')) return;
        send(d.mode, Number(v));
      }
      else if (a === 'clon') climSwitch(t, true);
      else if (a === 'cloff') climSwitch(t, false);
      else if (a === 'clplus') climStep(t, 1);
      else if (a === 'clminus') climStep(t, -1);
      else if (a === 'clmode') climSend(t, 'mode', b.dataset.v);
      else if (a === 'clfan') climSend(t, 'fan', b.dataset.v);
      else if (a === 'rplay') send(radioCur(t).station, b.dataset.v);
      else if (a === 'rstop') send(radioCur(t).playing, false);
      else if (a === 'rpreset') send(radioCur(t).preset, Number(b.dataset.v));
      else if (a === 'rctl') send(radioCur(t).control, b.dataset.v);
      else if (a === 'rvol') radioVolStep(radioCur(t), Number(b.dataset.v));
      else if (a === 'alarm') {
        const c = alarmCur(t);
        const info = alarmInfo(c);
        const arming = b.dataset.v !== String(c.valueOff);
        if (arming && info.ready === false && !confirm('Nicht scharfschaltbereit' + (info.open ? ' – offen: ' + info.open : '') + '.\nTrotzdem scharf schalten?')) return;
        send(c.command, typedVal(b.dataset.v));
      } else if (a === 'alarmack') {
        // NOX control.ackAll: acknowledges every alarm of the panel
        send(t.ack, true);
      } else if (a === 'deact') {
        // switch a detector off or on again (NOX: inputs.N.deactivated)
        const d = (alarmCur(t).detectors || [])[Number(b.dataset.v)];
        if (d && d.deact) send(d.deact, !truthy(val(d.deact)));
      }
      else if (a === 'open') openCam(t.camera, t.label);
    };
  }
  // color light: own color from the browser's color picker
  for (const ci of el.querySelectorAll('input[type=color][data-kind=rgb]')) {
    ci.addEventListener('click', e => e.stopPropagation());
    ci.addEventListener('change', () => {
      if (!SV.editing) colorCmd(t, 'rgb', ci.value);
    });
  }
  for (const r of el.querySelectorAll('input[type=range]')) {
    const out = el.querySelector('[data-out]');
    r.addEventListener('pointerdown', e => {
      e.stopPropagation();
      SV.dragging = true;
    });
    r.addEventListener('click', e => e.stopPropagation());
    r.addEventListener('input', () => {
      if (r.dataset.kind === 'bright') return;
      if (out) out.textContent = r.dataset.kind === 'blind' ? r.value + ' % offen' : r.value + ' %';
    });
    r.addEventListener('change', () => {
      SV.dragging = false;
      if (SV.editing) return;
      const v = Number(r.value);
      if (r.dataset.kind === 'blind') blindWrite(t, v);
      else if (r.dataset.kind === 'bright') send(t.bright, Math.max(1, v));
      else {
        rememberLevel(t, v);
        send(t.state, v);
      }
    });
  }
}

/** Data point changed: redraw tiles, markers and the open sheet that show it. */
function refresh(id) {
  const sel = '[data-ids~="' + CSS.escape(id) + '"]';
  for (const el of document.querySelectorAll(sel)) {
    if (el.contains(document.activeElement) && document.activeElement.type === 'range' && SV.dragging) continue;
    const t = el.classList.contains('sheet') ? SV.sheet && SV.sheet.tile : findTile(el.dataset.page, el.dataset.tile);
    if (!t) continue;
    if (el.classList.contains('lrow')) fillRow(el, t);
    else if (el.classList.contains('marker')) fillMarker(el, t);
    else if (el.classList.contains('sheet')) fillSheet(el, t);
    else fillTile(el, t);
  }
  if (layout() && id === layout().ring.state) checkRing();
  if (layout() && (layout().header || []).some(h => h.state === id)) renderHeader();
}

function findTile(pageId, id) {
  const page = layout().pages.find(p => p.id === pageId);
  return page ? page.tiles.find(t => t.id === id) : null;
}

/** Page of a rendered tile/row/marker element. */
function pageOf(el) {
  const holder = el.closest('[data-page]');
  return holder ? layout().pages.find(p => p.id === holder.dataset.page) : null;
}

// ---------------- floor plan ----------------

function renderPlan(main, page) {
  camPop(null);
  const tools = SV.editing ? Editor.planTools(page) : document.createElement('div');
  tools.classList.add('plantools');
  const bar = SV.editing ? null : layerBar(page);
  if (bar && page.image) tools.appendChild(bar);
  if (page.image) {
    // zoom for small screens
    for (const [txt, f] of [['+', 1.5], ['−', 1 / 1.5]]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = txt;
      b.title = f > 1 ? 'Vergrößern' : 'Verkleinern';
      b.onclick = () => {
        SV.planZoom = SV.planZoom || {};
        SV.planZoom[page.id] = Math.min(4, Math.max(1, Math.round(planZoom(page) * f * 100) / 100));
        renderPage();
      };
      tools.insertBefore(b, tools.firstChild);
    }
  }
  if (tools.children.length) main.appendChild(tools);
  const wrap = document.createElement('div');
  wrap.className = 'planwrap';
  if (!page.image) {
    wrap.innerHTML = '<div class="planempty">' + (SV.editing ? 'Noch kein Grundriss – oben „Bild wählen“ tippen.' : 'Noch kein Grundriss hinterlegt.') + '</div>';
    main.appendChild(wrap);
    return;
  }
  const plan = document.createElement('div');
  plan.className = 'plan ms-' + (page.markerSize || 'm');
  const zoom = planZoom(page);
  plan.style.width = zoom * 100 + '%';
  const img = document.createElement('img');
  img.className = 'planimg';
  img.src = 'files/' + encodeURIComponent(page.image);
  img.alt = page.name;
  plan.appendChild(img);
  for (const t of visibleTiles(page)) plan.appendChild(renderMarker(t, page));
  if (SV.editing) plan.addEventListener('click', e => Editor.planClick(e, page, plan));
  wrap.appendChild(plan);
  main.appendChild(wrap);
  const fw = fitWidth(page);
  if (fw) {
    // laid out at the design width and zoomed as a whole, so the symbols grow and shrink with the plan
    plan.classList.add('fit');
    plan.style.width = fw + 'px';
    plan._fit = page;
    img.onload = () => applyPlanFit(plan);
    if (img.complete) applyPlanFit(plan);
    return;
  }
  // fit the plan to the height of the screen on wide screens
  img.onload = () => {
    if (zoom === 1 && device() === 'touch') {
      const maxH = wrap.clientHeight || window.innerHeight - 120;
      const ratio = img.naturalWidth / img.naturalHeight;
      const w = Math.min(wrap.clientWidth, maxH * ratio);
      plan.style.width = w + 'px';
    }
  };
}

/** Zoom of a scaled floor plan: width of its frame / design width; "screen" also fits the visible height. */
function applyPlanFit(plan) {
  const page = plan._fit;
  const wrap = plan.parentElement;
  const img = plan.querySelector('img.planimg');
  if (!page || !wrap || !img || !img.naturalWidth) return;
  const w = fitWidth(page);
  let z = wrap.clientWidth / w;
  if (pageFit(page).fit === 'screen') {
    const box = wrap.closest('#main, .sidecontent') || wrap.parentElement;
    const pad = parseFloat(getComputedStyle(box).paddingBottom) || 0;
    const bottom = Math.min(innerHeight, box.getBoundingClientRect().bottom) - pad;
    const availH = bottom - wrap.getBoundingClientRect().top - 2;
    const h = w * img.naturalHeight / img.naturalWidth;
    if (availH > 50) z = Math.min(z, availH / h);
  }
  z = Math.max(0.05, Math.round(z * planZoom(page) * 1000) / 1000);
  plan.style.zoom = String(z);
}

function planZoom(page) {
  return (SV.planZoom && SV.planZoom[page.id]) || 1;
}

/** A floor plan page as a tile: picture + symbols, scaled to the tile. */
function planTile(el, t) {
  el.classList.add('planview', 'tap');
  const page = layout().pages.find(p => p.id === t.target && p.type === 'plan');
  el.innerHTML = (loTile !== t && (t.label || page) ? '<div class="hlabel">' + esc(t.label || page.name) + '</div>' : '') + '<div class="pvbox"></div>';
  const box = el.querySelector('.pvbox');
  if (!page || !page.image) {
    box.innerHTML = '<div class="planempty">' + (page ? 'Diese Grundriss-Seite hat noch kein Bild.' : 'Grundriss-Seite wählen (✎ → Kachel)') + '</div>';
  } else {
    const plan = document.createElement('div');
    plan.className = 'plan ms-' + (page.markerSize || 'm');
    const img = document.createElement('img');
    img.className = 'planimg';
    img.src = 'files/' + encodeURIComponent(page.image);
    img.alt = page.name;
    plan.appendChild(img);
    for (const mt of visibleTiles(page)) plan.appendChild(renderMarker(mt, page, true));
    box.appendChild(plan);
    const bar = SV.editing ? null : layerBar(page, true);
    if (bar) el.appendChild(bar);
    // with an own height: the whole plan fits into the tile
    const fit = () => {
      if (!t.sh || !img.naturalWidth) return;
      const r = img.naturalWidth / img.naturalHeight;
      plan.style.width = Math.min(box.clientWidth, box.clientHeight * r) + 'px';
    };
    img.onload = fit;
    if (img.complete) fit();
  }
  dragHandle(el);
}

// ---------------- floor plan layers (Gewerke) and camera preview ----------------

const LAYERS = [
  ['licht', 'Licht', 'bulb'],
  ['beschattung', 'Beschattung', 'blind'],
  ['klima', 'Heizung / Klima', 'thermometer'],
  ['fenster', 'Fenster / Türen', 'window'],
  ['sicherheit', 'Sicherheit', 'shield'],
  ['brand', 'Brand', 'fire'],
  ['kamera', 'Kamera', 'camera'],
  ['energie', 'Energie', 'bolt'],
  ['sonstiges', 'Sonstiges', 'info'],
];
const LAYER_TYPE = { vent: 'klima', firedet: 'brand', fire: 'brand', contact: 'fenster', climate: 'klima', alarm: 'sicherheit', camera: 'kamera', blind: 'beschattung', thermostat: 'klima', gate: 'fenster', windows: 'fenster', energy: 'energie', wallbox: 'energie', dimmer: 'licht', color: 'licht' };
const LAYER_ICON = {
  bulb: 'licht', lamp: 'licht', walllamp: 'licht', ceiling: 'licht', lantern: 'licht',
  blind: 'beschattung', awning: 'beschattung',
  heat: 'klima', thermometer: 'klima', fan: 'klima', drop: 'klima',
  window: 'fenster', door: 'fenster', garage: 'fenster', gate: 'fenster',
  alarm: 'sicherheit', shield: 'sicherheit', lock: 'sicherheit', motion: 'sicherheit',
  fire: 'brand', smokedet: 'brand', heatdet: 'brand', callpoint: 'brand', sounder: 'brand', camera: 'kamera', cctv: 'kamera', dome: 'kamera', contact: 'fenster', dehum: 'klima', aircon: 'klima',
  socket: 'energie', power: 'energie', bolt: 'energie', energy: 'energie', charger: 'energie', car: 'energie',
};

/** layer of a tile: chosen in the dialog, else by type, else by symbol */
function tileLayer(t) {
  if (t.layer && LAYERS.some(l => l[0] === t.layer)) return t.layer;
  return LAYER_TYPE[t.type] || LAYER_ICON[tileIcon(t)] || 'sonstiges';
}

/** hidden layers per plan page and device (only a view setting, not saved in the layout) */
function hiddenLayers(page) {
  try {
    return new Set(JSON.parse(localStorage.getItem('sv.layers.' + page.id) || '[]'));
  } catch (e) {
    return new Set();
  }
}

function setHiddenLayers(page, set) {
  try {
    localStorage.setItem('sv.layers.' + page.id, JSON.stringify([...set]));
  } catch (e) {
    // private mode: only for this view
  }
}

/** buttons to show/hide the layers of a plan (only when it has at least two) */
function layerBar(page, small) {
  const tiles = visibleTiles(page);
  const used = LAYERS.filter(l => tiles.some(t => tileLayer(t) === l[0]));
  if (used.length < 2) return null;
  const hidden = hiddenLayers(page);
  const bar = document.createElement('div');
  bar.className = 'layerbar' + (small ? ' small' : '');
  bar.dataset.page = page.id;
  for (const [key, name, ic] of used) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lchip' + (hidden.has(key) ? ' off' : '');
    b.dataset.layer = key;
    b.title = name + ' ein-/ausblenden';
    b.innerHTML = icon(ic) + (small ? '' : '<span>' + esc(name) + '</span>');
    b.addEventListener('click', e => {
      e.stopPropagation();
      const h = hiddenLayers(page);
      if (h.has(key)) h.delete(key);
      else h.add(key);
      setHiddenLayers(page, h);
      applyLayers(page);
    });
    bar.appendChild(b);
  }
  return bar;
}

/** show/hide the markers of all views of this plan (page and plan tiles); alarms always stay visible (CSS) */
function applyLayers(page) {
  const hidden = hiddenLayers(page);
  const sel = '[data-page="' + CSS.escape(page.id) + '"]';
  for (const m of document.querySelectorAll('.marker' + sel)) m.classList.toggle('lhidden', hidden.has(m.dataset.layer));
  for (const b of document.querySelectorAll('.layerbar' + sel + ' .lchip')) b.classList.toggle('off', hidden.has(b.dataset.layer));
}

/** mouse over a camera symbol: small live picture next to it; null removes it */
function camPop(el, t) {
  const old = document.querySelector('.campop');
  if (old) old.remove();
  if (!el || !document.body.contains(el)) return;
  const box = document.createElement('div');
  box.className = 'campop';
  box.innerHTML = '<img class="camimg" alt="" data-cam="' + esc(t.camera) + '">' + (t.label ? '<span>' + esc(t.label) + '</span>' : '');
  document.body.appendChild(box);
  const r = el.getBoundingClientRect();
  const w = Math.min(320, window.innerWidth - 16);
  const h = w * 0.5625 + 34;
  box.style.width = w + 'px';
  box.style.left = Math.min(window.innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2)) + 'px';
  box.style.top = (r.top - h - 10 >= 8 ? r.top - h - 10 : Math.min(window.innerHeight - h - 8, r.bottom + 10)) + 'px';
  loadCam(box.querySelector('img'));
  startCams();
}

function renderMarker(t, page, inTile) {
  const el = document.createElement('div');
  el.className = 'marker ' + t.type;
  el.dataset.tile = t.id;
  el.dataset.page = page.id;
  el.dataset.layer = tileLayer(t);
  if (!SV.editing && hiddenLayers(page).has(el.dataset.layer)) el.classList.add('lhidden');
  el.dataset.ids = ' ' + tileIds(t).join(' ') + ' ';
  el.style.left = t.x + '%';
  el.style.top = t.y + '%';
  fillMarker(el, t);
  if (SV.editing) {
    // inside a plan tile the symbols are moved on the plan page itself
    if (!inTile) el.addEventListener('pointerdown', e => Editor.markerDown(e, page, t, el));
  } else {
    if (Timers.supports(t)) Timers.longPress(el, () => openSheet(t));
    if (t.type === 'camera' && t.camera) {
      el.addEventListener('pointerenter', e => {
        if (e.pointerType === 'mouse') camPop(el, t);
      });
      el.addEventListener('pointerleave', () => camPop(null));
    }
    el.addEventListener('click', e => {
      // inside a plan tile: the tile itself must not react (it would open the plan page)
      if (inTile) e.stopPropagation();
      if (t.type === 'switch' || t.type === 'button') return tileTap(t);
      if (t.type === 'camera') {
        camPop(null);
        return openCam(t.camera, t.label);
      }
      if (t.type === 'link') return openLink(t);
      openSheet(t);
    });
  }
  return el;
}

function fillMarker(el, t) {
  pushMark(el, t);
  const stt = tileState(t);
  el.classList.toggle('on', stt === 'on');
  el.classList.toggle('alert', stt === 'alert');
  el.classList.toggle('cam', t.type === 'camera');
  el.classList.toggle('warn', stt === 'warn');
  el.classList.toggle('fault', stt === 'fault');
  el.classList.toggle('detoff', stt === 'detoff');
  el.classList.toggle('chide', contactHidden(t));
  let v = '';
  if (t.type === 'value') {
    const f = fmt(t, t.state);
    v = f.text + (f.unit ? ' ' + f.unit : '');
  } else if (t.type === 'dimmer') v = dimOn(t) ? Math.round(dimLevel(t)) + ' %' : '';
  else if (t.type === 'color') v = colorInfo(t).on ? colorText(t) : '';
  else if (t.type === 'vent') v = ventInfo(t).stage > 0 ? ventInfo(t).label : '';
  else if (t.type === 'robot') v = robotInfo(t).line;
  else if (t.type === 'car') v = carInfo(t).soc !== null ? carInfo(t).soc + ' %' : '';
  else if (t.type === 'blind') v = blindText(t);
  else if (t.type === 'gate') v = gateText(t);
  else if (t.type === 'alarm') v = alarmInfo(alarmCur(t)).text;
  else if (t.type === 'fire') v = fireInfo(t).text === 'Ruhe' ? '' : fireInfo(t).text;
  else if (t.type === 'firedet') v = fdInfo(t).text === 'Ruhe' ? '' : fdInfo(t).text;
  else if (t.type === 'radio') v = radioPlaying(radioCur(t)) ? radioText(radioCur(t)) : '';
  else if (t.type === 'climate') {
    const m = climMain(t);
    v = m ? m.text + ' ' + m.unit : '';
  }
  else if (t.type === 'wallbox') v = wbBig(t);
  else if (t.type === 'energy') {
    const d = energyData(t);
    v = d && d.s ? EnergyView.fmtW(d.s.pv) : '';
  }
  else if (t.type === 'windows') {
    const n = windowStates(t).filter(w => w.status !== 'closed' && w.status !== 'unknown').length;
    v = n ? n + ' ' + WinLogic.words(t).open : '';
  } else if (t.type === 'weather') {
    const d = weatherData(t);
    const own = weatherOwnTemp(t);
    const temp = own !== null ? own : d && d.data ? d.data.now.t : null;
    v = temp === null ? '' : WeatherLogic.num(temp, 1) + ' °C';
  } else if (t.type === 'waste') {
    const d = wasteData(t);
    const today = WasteLogic.dayKey(new Date());
    const first = WasteLogic.days(d ? d.entries : [], today, t.wasteDays || 14, t.hide)[0];
    v = first ? WasteLogic.dayText(first.date, today) + ': ' + first.items.map(i => i.title).join(', ') : '';
  } else if (t.type === 'appliances') {
    const l = appEntries(t, tilePage(t));
    const n = l.filter(e => e.status === 'done').length;
    v = n ? n + ' fertig' : l.some(e => e.status === 'run') ? 'läuft' : '';
  } else if (t.type === 'thermostat') {
    const c = thermoCur(t);
    const f = fmt({ decimals: 1, unit: c.unit }, c.status || c.state);
    v = f.text + (f.unit ? ' ' + f.unit : ' °C');
  }
  const orig = t.type === 'ref' ? RefLogic.find(layout(), t.ref) : null;
  el.title = t.label || (orig ? '↪ ' + (orig.label || '') : '');
  el.innerHTML = '<div class="dot">' + tileIc(t) + '</div>' + (v ? '<div class="mval">' + esc(v) + '</div>' : '');
  Timers.mark(el, t);
}

// ---------------- energy flow (ioBroker.energie, www/energy-view.js) ----------------

function energyData(t) {
  try {
    const v = val(t.state);
    return typeof v === 'string' && v ? JSON.parse(v) : null;
  } catch (e) {
    return null;
  }
}

function energyCss() {
  if (document.getElementById('energyCss')) return;
  const st = document.createElement('style');
  st.id = 'energyCss';
  st.textContent = EnergyView.css;
  document.head.appendChild(st);
}

function kwhFmt(v) {
  return (Math.round(Number(v) || 0)).toLocaleString('de-DE') + ' kWh';
}

/** billing year of energie 0.10.0 (live.bill): used vs. expected so far, projection, money; '' when switched off there */
function billHtml(b, big) {
  if (!b) return '';
  let h = '<div class="ebill' + (big ? ' big' : '') + '"><div class="ebhead">Jahresabrechnung</div>';
  if (!b.ready || b.diffPct === null || b.diffPct === undefined) {
    return h + '<div class="muted">' + esc(b.status || 'Noch zu wenig Daten') + '</div></div>';
  }
  const p = Math.round(b.diffPct);
  const cls = p >= 5 ? 'over' : p <= -2 ? 'under' : 'plan';
  const word = p > 0 ? p + ' % über Plan' : p < 0 ? -p + ' % unter Plan' : 'genau im Plan';
  // bar: used against expected so far (marker), scale up to 150 % of the expected value
  const max = Math.max(b.expected * 1.5, b.used) || 1;
  const pct = v => Math.min(100, (v / max) * 100).toFixed(1);
  h += '<div class="ebword ' + cls + '">' + esc(word) + '</div>' +
    '<div class="ebbar ' + cls + '"><i style="width:' + pct(b.used) + '%"></i><b style="left:' + pct(b.expected) + '%" title="erwartet"></b></div>' +
    '<div class="ebline">Bisher ' + kwhFmt(b.used) + ' · erwartet ' + kwhFmt(b.expected) + '</div>' +
    '<div class="ebline">Hochrechnung ' + kwhFmt(b.projection) + ' · Prognose ' + kwhFmt(b.forecast) + '</div>';
  if (typeof b.result === 'number') {
    const r = Math.round(b.result);
    h += '<div class="ebmoney ' + (r < 0 ? 'over' : 'under') + '">' + (r < 0 ? 'ca. ' + (-r).toLocaleString('de-DE') + ' € Nachzahlung' : 'ca. ' + r.toLocaleString('de-DE') + ' € Guthaben') + '</div>';
  }
  return h + '</div>';
}

/** Tile / list row: the flow is built once and then only updated (the animation keeps running). */
function energyTile(el, t) {
  energyCss();
  el.classList.add('energy', 'tap');
  if (el.classList.contains('lrow')) el.classList.add('htmlrow');
  const show = t.show || 'flow';
  el.classList.toggle('eonly', show === 'today' || show === 'chart' || show === 'bill');
  if (!el._ef || !el.contains(el._ef.box)) {
    // parts: flow (flow, stats), today's values (stats, today), day chart (chart)
    const parts = (show === 'flow' || show === 'stats' ? '<div class="eflow"></div>' : '') + (show === 'stats' || show === 'today' ? '<div class="estats"></div>' : '') + (show === 'chart' ? '<div class="echart"></div>' : '') + (show === 'bill' ? '<div class="ebillbox"></div>' : '');
    el.innerHTML = (tlabel(t) ? '<div class="hlabel">' + esc(t.label) + '</div>' : '') + (t.instance ? parts : '<div class="planempty">Keine Energie-Instanz gewählt</div>');
    const box = el.querySelector('.eflow, .estats, .echart, .ebillbox');
    el._ef = { box, flow: el.querySelector('.eflow') ? EnergyView.flow(el.querySelector('.eflow')) : null, chartAt: 0 };
  }
  dragHandle(el);
  const d = energyData(t);
  el.classList.toggle('missing', Boolean(t.instance) && !d);
  if (d && d.s) {
    if (el._ef.flow) el._ef.flow.update(d.s, d.view);
    const st = el.querySelector('.estats');
    if (st) EnergyView.stats(st, d.today, d.s.battery !== null);
  }
  const bb = el.querySelector('.ebillbox');
  if (bb && d) {
    const h = billHtml(d.bill) || '<p class="muted">Keine Jahresabrechnung vom energie-Adapter: Reiter „Jahresabrechnung“ anhaken und Beginn (z. B. 01.03.) und Prognose in kWh eintragen (ab energie 0.10.0; was fehlt, steht im Log von energie).</p>';
    if (bb._h !== h) bb.innerHTML = bb._h = h;
  }
  // today's curve: new 5-minute values, so reload every 5 minutes at most
  const ch = el.querySelector('.echart');
  if (ch && t.instance && Date.now() - el._ef.chartAt > 300000) {
    el._ef.chartAt = Date.now();
    api('energy/day?instance=' + encodeURIComponent(t.instance))
      .then(day => (day.error ? Promise.reject(new Error(day.error)) : EnergyView.chart(ch, day)))
      .catch(e => (ch.innerHTML = '<p class="muted">' + esc(e.message) + '</p>'));
  }
}

/** Large view: flow, today's values, day chart with day navigation. */
function energySheet(sh, t) {
  energyCss();
  sh.classList.add('energy');
  if (!sh._ef) {
    sh.innerHTML = '<h3><span class="grow">' + esc(t.label || 'Energiefluss') + '</span><button type="button" class="iconbtn" data-close aria-label="Schließen">' + icon('close') + '</button></h3>' +
      '<div class="egrid"><div class="eflow"></div><div><div class="echead"><b data-stitle>Heute</b></div><div class="estats"></div><div class="echead"><b data-title>Tagesverlauf heute</b><span class="grow"></span>' +
      '<button type="button" class="iconbtn" data-prev aria-label="Tag davor">‹</button><button type="button" class="iconbtn" data-next aria-label="Tag danach">›</button></div><div class="echart"></div><div class="ebillbox"></div></div></div>';
    sh.querySelector('[data-close]').onclick = closeSheet;
    sh._ef = { flow: EnergyView.flow(sh.querySelector('.eflow')), date: null, dates: [], today: null };
    const load = async date => {
      try {
        const day = await api('energy/day?instance=' + encodeURIComponent(t.instance) + (date ? '&date=' + date : ''));
        if (day.error) throw new Error(day.error);
        sh._ef.date = date;
        sh._ef.dates = day.dates || [];
        sh._ef.today = sh._ef.today || (!date ? day.date : null);
        sh.querySelector('[data-title]').textContent = date ? new Date(day.date + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }) : 'Tagesverlauf heute';
        EnergyView.chart(sh.querySelector('.echart'), day);
        // the day values follow the chosen day (today: live values, see below)
        sh.querySelector('[data-stitle]').textContent = date ? new Date(day.date + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }) : 'Heute';
        if (date) {
          const sum = day.summary;
          if (sum) EnergyView.stats(sh.querySelector('.estats'), sum, sh._ef.bat || sum.charge > 0 || sum.discharge > 0);
          else sh.querySelector('.estats').innerHTML = '<p class="muted">Für diesen Tag sind keine Tageswerte gespeichert.</p>';
        } else {
          const d = energyData(t);
          if (d && d.s) EnergyView.stats(sh.querySelector('.estats'), d.today, d.s.battery !== null);
        }
        sh.querySelector('[data-prev]').disabled = sh._ef.dates.indexOf(day.date) <= 0;
        sh.querySelector('[data-next]').disabled = !date;
      } catch (e) {
        sh.querySelector('.echart').innerHTML = '<p class="muted">' + esc(e.message) + '</p>';
      }
    };
    sh.querySelector('[data-prev]').onclick = () => {
      const i = sh._ef.dates.indexOf(sh._ef.date || sh._ef.today);
      if (i > 0) load(sh._ef.dates[i - 1]);
    };
    sh.querySelector('[data-next]').onclick = () => {
      const i = sh._ef.dates.indexOf(sh._ef.date);
      const next = sh._ef.dates[i + 1];
      load(next && next !== sh._ef.today ? next : null);
    };
    load(null);
  }
  const d = energyData(t);
  if (d && d.s) {
    sh._ef.flow.update(d.s, d.view);
    sh._ef.bat = d.s.battery !== null;
    // live values only while "today" is shown
    if (!sh._ef.date) EnergyView.stats(sh.querySelector('.estats'), d.today, d.s.battery !== null);
  }
  // billing year (only when switched on in energie)
  const bb = sh.querySelector('.ebillbox');
  const bh = d ? billHtml(d.bill, true) : '';
  if (bb._h !== bh) bb.innerHTML = bb._h = bh;
}

// ---------------- charts (www/chartview.js, data from /api/history) ----------------

function chartUrl(t, hours, end) {
  return 'history?page=' + encodeURIComponent(tilePage(t)) + '&tile=' + encodeURIComponent(t.id) + '&hours=' + hours + (end ? '&end=' + end : '');
}

function chartOpts(t, extra) {
  return { yMin: t.yMin, yMax: t.yMax, ...extra };
}

/** Tile / list row: built once, data reloaded every 5 minutes at most (tile refreshes come with every state change). */
function chartTile(el, t) {
  el.classList.add('chart', 'tap');
  if (el.classList.contains('lrow')) el.classList.add('htmlrow');
  if (!el._ch || !el.contains(el._ch.box)) {
    el.innerHTML = (tlabel(t) ? '<div class="hlabel">' + esc(t.label) + ' <small>' + esc(ChartView.rangeText(t.hours || 24)) + '</small></div>' : '') + '<div class="chbox"></div>';
    el._ch = { box: el.querySelector('.chbox'), at: 0, data: null };
  }
  dragHandle(el);
  if (!(t.rows || []).some(r => r.state)) {
    el._ch.box.innerHTML = '<p class="muted">Keine Datenpunkte gewählt</p>';
    return;
  }
  const height = () => (el.classList.contains('fixh') ? Math.max(50, el.clientHeight - el._ch.box.offsetTop - 12) : 0);
  if (Date.now() - el._ch.at > 300000) {
    el._ch.at = Date.now();
    api(chartUrl(t, t.hours || 24))
      .then(d => {
        el._ch.data = d;
        ChartView.draw(el._ch.box, d, chartOpts(t, { compact: true, height: height() }));
      })
      .catch(e => (el._ch.box.innerHTML = '<p class="muted">' + esc(e.message) + '</p>'));
  }
}

/**
 * Chart with range buttons and ‹ › (earlier / later) in a box; `small` = inside the sheet of a value tile: it stays hidden
 * when the data point is not recorded (no history adapter or switched off for it).
 */
function histPanel(box, t, small) {
  box.className = 'histbox' + (small ? ' small' : '');
  const ranges = [6, 24, 168, 720, 8760];
  const st = { hours: small ? 24 : t.hours || 24, end: 0 };
  box.innerHTML = (small ? '<div class="echead"><b>Verlauf</b></div>' : '') +
    '<div class="chtools"><span class="chranges">' + ranges.map(h => '<button type="button" data-h="' + h + '">' + ChartView.rangeText(h) + '</button>').join('') + '</span>' +
    '<button type="button" class="iconbtn" data-prev aria-label="früher">‹</button><button type="button" class="iconbtn" data-next aria-label="später">›</button></div>' +
    '<div class="chperiod muted"></div><div class="chbig"></div>';
  if (small) box.hidden = true;
  const big = box.querySelector('.chbig');
  const load = () => {
    for (const b of box.querySelectorAll('[data-h]')) b.classList.toggle('primary', Number(b.dataset.h) === st.hours);
    box.querySelector('[data-next]').disabled = !st.end;
    api(chartUrl(t, st.hours, st.end))
      .then(d => {
        // value tiles: only show the chart when something was recorded
        if (small && !d.series.some(s => s.recorded || s.points.length > 1)) return;
        box.hidden = false;
        const f = new Date(d.from);
        const e = new Date(d.to);
        const o = { day: 'numeric', month: 'numeric', year: st.hours > 720 ? 'numeric' : undefined };
        box.querySelector('.chperiod').textContent = st.end
          ? f.toLocaleDateString('de-DE', o) + ' ' + f.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' – ' + e.toLocaleDateString('de-DE', o) + ' ' + e.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
          : 'bis jetzt';
        ChartView.draw(big, d, chartOpts(t));
      })
      .catch(err => {
        if (!small) big.innerHTML = '<p class="muted">' + esc(err.message) + '</p>';
      });
  };
  box.querySelectorAll('[data-h]').forEach(b => (b.onclick = () => {
    st.hours = Number(b.dataset.h);
    st.end = 0;
    load();
  }));
  box.querySelector('[data-prev]').onclick = () => {
    st.end = (st.end || Date.now()) - st.hours * 3600000;
    load();
  };
  box.querySelector('[data-next]').onclick = () => {
    const n = st.end + st.hours * 3600000;
    st.end = n >= Date.now() - 60000 ? 0 : n;
    load();
  };
  load();
}

function chartSheet(sh, t) {
  if (sh._ch) return;
  sh._ch = true;
  sh.classList.add('chartsheet');
  sh.innerHTML = '<h3>' + tileIc(t) + '<span class="grow">' + esc(t.label || 'Verlauf') + '</span><button type="button" class="iconbtn" data-close aria-label="Schließen">' + icon('close') + '</button></h3><div class="histslot"></div>';
  sh.querySelector('[data-close]').onclick = closeSheet;
  histPanel(sh.querySelector('.histslot'), t, false);
}

// ---------------- control sheet ----------------

function openSheet(t) {
  closeSheet();
  const ov = document.createElement('div');
  ov.className = 'overlay bottom';
  const sh = document.createElement('div');
  sh.className = 'sheet';
  sh.dataset.tile = t.id;
  sh.dataset.ids = ' ' + tileIds(t).join(' ') + ' ';
  ov.appendChild(sh);
  ov.addEventListener('click', e => {
    if (e.target === ov) closeSheet();
  });
  document.body.appendChild(ov);
  SV.sheet = { tile: t, el: ov };
  fillSheet(sh, t);
}

function closeSheet() {
  SV.sheetPin = null;
  if (SV.sheet) {
    SV.sheet.el.remove();
    SV.sheet = null;
  }
}

function fillSheet(sh, t) {
  if (t.type === 'energy') return energySheet(sh, t);
  if (t.type === 'chart') return chartSheet(sh, t);
  let body = '';
  if (tileEntries(t)) {
    body = entriesSheet(t);
  } else if (t.type === 'switch') {
    body = '<div class="bigval">' + (swKnown(t) ? (switchOn(t) ? 'Ein' : 'Aus') : swPush(t) ? 'Taster' : 'Impuls') + '</div>' +
      (swPush(t) ? '<div class="row"><button type="button" class="primary" data-push="' + esc(t.state || '') + '">Drücken</button></div>' : '') +
      '<div class="row"><button type="button" data-a="off">Aus</button><button type="button" data-a="on" class="primary">Ein</button></div>' +
      (swTrigger(t) && !t.status ? '<p class="hint">Ohne Rückmelde-Datenpunkt wird bei Ein und bei Aus gleich gesendet.</p>' : '');
  } else if (t.type === 'dimmer') {
    body = '<div class="bigval" data-out>' + (dimOn(t) ? Math.round(dimLevel(t)) + ' %' : 'Aus') + '</div>' +
      (t.state ? '<input type="range" min="0" max="100" step="1" value="' + Math.round(dimLevel(t)) + '">' : '') +
      '<div class="row"><button type="button" data-a="off">Aus</button><button type="button" data-a="on" class="primary">Ein</button></div>';
  } else if (t.type === 'car') {
    body = carSheet(t);
  } else if (t.type === 'robot') {
    body = robotSheet(t);
  } else if (t.type === 'color') {
    body = colorSheet(t);
  } else if (t.type === 'vent') {
    body = ventSheet(t);
  } else if (t.type === 'blind') {
    const w = blindWords(t);
    body = '<div class="bigval" data-out>' + blindText(t) + '</div>' +
      (blindLock(t) ? '' : '<input type="range" data-kind="blind" min="0" max="100" step="5" value="' + Math.round(blindOpen(t)) + '">') +
      '<div class="row"><button type="button" data-a="up">' + icon('up') + w[0] + '</button>' +
      (t.stop ? '<button type="button" data-a="stop">' + icon('stop') + 'Stopp</button>' : '') +
      '<button type="button" data-a="down">' + icon('down') + w[1] + '</button></div>';
  } else if (t.type === 'gate') {
    body = '<div class="bigval">' + (gateText(t) || '–') + '</div><div class="row">' + gateButtons(t, true) + '</div>';
  } else if (t.type === 'alarm') {
    const c = alarmCur(t);
    const a = alarmInfo(c);
    const info = [];
    if (a.ready !== undefined) info.push(['Scharfschaltbereit', a.ready ? '<span class="ok">ja</span>' : '<span class="bad">nein</span>']);
    if (a.open) info.push(['Offen', esc(a.open)]);
    if (a.triggered) info.push(['Ausgelöst', '<span class="bad">' + esc(a.triggered) + '</span>']);
    if (a.error) info.push(['Letztes Schalten fehlgeschlagen', esc(a.error)]);
    const other = alarmElsewhere(t);
    if (other.length) info.push(['Alarm auch in', '<span class="bad">' + esc(other.join(', ')) + '</span>']);
    const offList = (Array.isArray(c.detectors) ? c.detectors : []).filter(d => d.deact && truthy(val(d.deact))).map(d => d.label);
    if (offList.length) info.push(['Abgeschaltet', '<span class="warnc">' + esc(offList.join(', ')) + '</span>']);
    body = circSwitcher(c, true) + '<div class="bigval' + (a.alarm ? ' alarmtxt' : '') + '">' + esc(a.alarm ? 'ALARM – ' + a.text : a.text) + '</div>' +
      (c.command && c.control ? '<div class="row modes">' + alarmButtons(c) + '</div>' : '') +
      (t.ack && t.control ? '<div class="row"><button type="button" data-a="alarmack"' + (a.alarm || alarmElsewhere(t).length ? ' class="primary"' : '') + '>Alarm quittieren</button></div>' : '') +
      (info.length ? '<div class="mrows sheetrows">' + info.map(([k, v]) => '<div class="mrow"><span>' + k + '</span><b>' + v + '</b></div>').join('') + '</div>' : '') +
      alarmDetectors(c);
  } else if (t.type === 'firedet') {
    const f = fdInfo(t);
    const kind = t.fdKind || t.fdAuto || 'smoke';
    const info = [['Art', esc(FD_WORD[kind] || 'Melder')]];
    if (f.detail) info.push(['Zustand der Zentrale', esc(f.detail)]);
    if (f.fault) info.push(['Störung', '<span class="warnc">ja</span>']);
    if (f.off) info.push(['Abgeschaltet', '<span class="warnc">ja</span>']);
    const m = fireModes(t);
    const v = f.off ? m.on : m.off;
    const btn = t.control && t.mode && v !== undefined ? '<div class="row"><button type="button" data-a="fdself"' + (f.off ? ' class="primary"' : '') + '>' + (f.off ? 'Einschalten' : 'Abschalten') + '</button></div>' : '';
    body = '<div class="bigval' + (f.alarm ? ' alarmtxt' : '') + '">' + esc(f.text) + '</div>' + btn +
      '<div class="mrows sheetrows">' + info.map(([k, x]) => '<div class="mrow"><span>' + k + '</span><b>' + x + '</b></div>').join('') + '</div>' +
      (f.known ? '' : '<p class="hint">Noch keine Datenpunkte – im Bearbeiten-Modus den Melder wählen und speichern.</p>');
  } else if (t.type === 'fire') {
    const f = fireInfo(t);
    const info = [];
    if (f.alarmList) info.push(['Alarm', '<span class="bad">' + esc(f.alarmList) + '</span>']);
    if (f.pre) info.push(['Voralarm', '<span class="warnc">ja</span>']);
    if (f.faultList || f.fault) info.push(['Störung', '<span class="warnc">' + esc(f.faultList || 'ja') + '</span>']);
    if (f.offList || f.off) info.push(['Abgeschaltet', '<span class="warnc">' + esc(f.offList || 'ja') + '</span>']);
    if (t.lastMsg && val(t.lastMsg)) info.push(['Letzte Meldung', esc(String(val(t.lastMsg)))]);
    if (t.connection) info.push(['Verbindung zur Zentrale', f.offline ? '<span class="bad">getrennt</span>' : '<span class="ok">ok</span>']);
    const btns = t.control ? [t.silence ? '<button type="button" data-a="fsilence">Akustik ab</button>' : '', t.reset ? '<button type="button" data-a="freset" class="primary">Rücksetzen</button>' : ''].join('') : '';
    body = '<div class="bigval' + (f.alarm ? ' alarmtxt' : '') + '">' + esc(f.text) + '</div>' + (btns ? '<div class="row">' + btns + '</div>' : '') +
      (info.length ? '<div class="mrows sheetrows">' + info.map(([k, v]) => '<div class="mrow"><span>' + k + '</span><b>' + v + '</b></div>').join('') + '</div>' : '') + fireDetectors(t);
  } else if (t.type === 'leave' || t.type === 'arrive') {
    const plan = scenePlan(t);
    const n = plan.now.size + plan.later.size + plan.alarmLater.size;
    body = (plan.warn.length ? '<div class="mrows sheetrows">' + plan.warn.map(w => '<div class="mrow"><span class="warnc">⚠ ' + esc(w) + '</span></div>').join('') + '</div>' : '') +
      '<div class="mrows sheetrows">' + (plan.groups.length ? plan.groups.map(([g, c]) => '<div class="mrow"><span>' + esc(g) + '</span><b>' + c + '</b></div>').join('') : '<div class="mrow"><span class="muted">' + (t.type === 'leave' ? 'Es ist schon alles aus.' : 'Es ist schon alles so.') + '</span></div>') + '</div>' +
      '<div class="row"><button type="button" data-a="scene" class="primary"' + (n ? '' : ' disabled') + '>' + icon(t.type === 'leave' ? 'leave' : 'home') + esc(t.label || (t.type === 'leave' ? 'Haus verlassen' : 'Ankommen')) + '</button></div>';
  } else if (t.type === 'contact') {
    const c = contactStatus(t);
    body = '<div class="bigval">' + esc(contactText(t)) + '</div>' + (c.ts && c.status !== 'unknown' ? '<p class="muted" style="text-align:center;margin:0">seit ' + since(c.ts) + '</p>' : '');
  } else if (t.type === 'climate') {
    const info = [];
    if (t.temp) info.push(['Temperatur', esc(fmt({ decimals: 1 }, t.temp).text) + ' ' + esc(fmt({}, t.temp).unit || '°C')]);
    if (t.humidity) info.push(['Luftfeuchte', esc(fmt({ decimals: 0 }, t.humidity).text) + ' ' + esc(fmt({}, t.humidity).unit || '%')]);
    if (t.alarm) info.push(['Störung / Tank', truthy(val(t.alarm)) ? '<span class="bad">ja</span>' : '<span class="ok">nein</span>']);
    // rooms: humidity · temperature each, then the means
    for (const r of t.sensors || []) {
      const h = r.humidity ? fmt({ decimals: 0 }, r.humidity) : null;
      const tp = r.temp ? fmt({ decimals: 1 }, r.temp) : null;
      info.push([esc(r.label || 'Raum'), [h ? esc(h.text) + ' ' + esc(h.unit || '%') : '', tp ? esc(tp.text) + ' ' + esc(tp.unit || '°C') : ''].filter(Boolean).join(' · ')]);
    }
    const mh = climMean(t, 'humidity');
    const mt = climMean(t, 'temp');
    if ((t.sensors || []).length > 1 && (mh !== null || mt !== null)) info.push(['Mittelwert', [mh !== null ? deNum(mh, 0) + ' %' : '', mt !== null ? deNum(mt, 1) + ' °C' : ''].filter(Boolean).join(' · ')]);
    if (climAuto(t)) info.push(['Automatik', 'ein ab ' + deNum(t.autoOn, 0) + ' %, aus bei ' + deNum(t.autoOff, 0) + ' %']);
    const modes = climChoices(t, 'mode', 'modes');
    const fans = climChoices(t, 'fan', 'fans');
    const btns = (list, key, act) => '<div class="row modes">' + list.map(([k, x]) => '<button type="button" data-a="' + act + '" data-v="' + esc(k) + '"' + (t[key] && sameVal(val(t[key]), k) ? ' class="primary"' : '') + '>' + esc(x) + '</button>').join('') + '</div>';
    body = '<div class="bigval' + (t.alarm && truthy(val(t.alarm)) ? ' alarmtxt' : '') + '">' + (climOn(t) ? 'Ein' : 'Aus') + '</div>' +
      (t.state ? '<div class="row"><button type="button" data-a="cloff">Aus</button><button type="button" data-a="clon" class="primary">Ein</button></div>' : '') +
      (t.target ? '<p class="muted" style="text-align:center;margin:8px 0 0">' + (t.climKind === 'ac' ? 'Solltemperatur' : 'Soll-Luftfeuchte') + '</p><div class="row"><button type="button" data-a="clminus" aria-label="weniger">' + icon('minus') + '</button><span class="bigval sm">' + esc(climTarget(t) || '–') + '</span><button type="button" data-a="clplus" aria-label="mehr">' + icon('plus') + '</button></div>' : '') +
      (modes.length ? '<p class="muted" style="text-align:center;margin:8px 0 0">Betriebsart</p>' + btns(modes, 'mode', 'clmode') : '') +
      (fans.length ? '<p class="muted" style="text-align:center;margin:8px 0 0">Lüfter</p>' + btns(fans, 'fan', 'clfan') : '') +
      (info.length ? '<div class="mrows sheetrows">' + info.map(([k, v]) => '<div class="mrow"><span>' + k + '</span><b>' + v + '</b></div>').join('') + '</div>' : '');
  } else if (t.type === 'radio') {
    const c = radioCur(t);
    const cur = radioPlaying(c) ? String(val(c.station) || '') : '';
    const info = [];
    if (cur && c.title && val(c.title)) info.push(['Titel', esc(String(val(c.title)))]);
    if (c.group && val(c.group)) info.push(['Zusammen mit', esc(String(val(c.group)))]);
    if (c.online && val(c.online) === false) info.push(['Lautsprecher', '<span class="bad">nicht erreichbar</span>']);
    const vol = Math.round(Number(val(c.volume)) || 0);
    body = circSwitcher(c, true) + '<div class="bigval">' + esc(radioText(c)) + '</div>' +
      '<div class="row modes radiost">' + radioStations(c).map(n => '<button type="button" data-a="rplay" data-v="' + esc(n) + '"' + (n === cur ? ' class="primary"' : '') + '>' + esc(n) + '</button>').join('') + '</div>' +
      radioPresets(c) +
      (c.playing ? '<div class="row"><button type="button" data-a="rstop"' + (cur ? '' : ' disabled') + '>' + icon('stop') + 'Stopp</button></div>' : '') +
      (c.volume ? '<div class="row"><button type="button" data-a="rvol" data-v="-1" aria-label="leiser">' + icon('minus') + '</button><span class="bigval sm">' + vol + ' %</span><button type="button" data-a="rvol" data-v="1" aria-label="lauter">' + icon('plus') + '</button></div>' : '') +
      (info.length ? '<div class="mrows sheetrows">' + info.map(([k, v]) => '<div class="mrow"><span>' + k + '</span><b>' + v + '</b></div>').join('') + '</div>' : '');
  } else if (t.type === 'wallbox') {
    const info = [];
    const p = wbPower(t);
    if (t.status || t.plugged) info.push(['Zustand', esc(wbLine(t) === String(val(t.ctrl) || '') ? wbStatusText(t) || '–' : wbLine(t))]);
    if (t.ctrl) info.push(['Laderegelung', esc(String(val(t.ctrl) || '–'))]);
    if (p !== null) info.push(['Ladeleistung', esc(EnergyView.fmtW(p))]);
    if (t.energy) info.push(['Geladen', esc(fmt({ decimals: 2, unit: 'kWh' }, t.energy).text) + ' kWh']);
    if (t.current) {
      const c = Number(val(t.current));
      info.push(['Ladestrom', Number.isFinite(c) ? (c >= 6 ? esc(String(c).replace('.', ',')) + ' A' : 'Pause') : '–']);
    }
    const carLine = wbCarLine(t);
    body = '<div class="bigval">' + esc(wbBig(t)) + '</div>' +
      (carLine ? '<div class="row"><button type="button" data-a="wbcar" class="wbcarbtn">🚗 ' + esc(carLine) + ' ›</button></div>' : '') +
      (t.mode ? '<div class="row modes">' + wbModeButtons(t) + '</div>' : '') +
      (wbManual(t) ? '<div class="row"><button type="button" data-a="wbminus" aria-label="weniger Strom">' + icon('minus') + '</button><button type="button" data-a="wbplus" aria-label="mehr Strom">' + icon('plus') + '</button></div>' : '') +
      (info.length ? '<div class="mrows sheetrows">' + info.map(([k, v]) => '<div class="mrow"><span>' + k + '</span><b>' + v + '</b></div>').join('') + '</div>' : '');
  } else if (t.type === 'thermostat') {
    const c = thermoCur(t);
    const f = fmt({ decimals: 1, unit: c.unit }, thermoSetId(c));
    const u = x => esc(x.unit || '°C');
    const info = [];
    if (c.status) {
      const a = fmt({ decimals: 1, unit: c.unit }, c.status);
      info.push([c._circs ? 'Ist-Temperatur' : 'Raumtemperatur', esc(a.text) + ' ' + u(a)]);
    }
    if (c.humidity) info.push(['Luftfeuchte', esc(fmt({ decimals: 0, unit: '%' }, c.humidity).text) + ' %']);
    const m = thermoMode(c);
    if (m) info.push([c.modeStatus ? 'Status' : 'Betriebsart', esc(m.text)]);
    const h = thermoHeat(c);
    if (h) info.push(['Heizung', esc(h.text)]);
    if (c.window) info.push(['Fenster', thermoWindowOpen(c) ? '<span class="bad">offen</span>' : 'zu']);
    body = circSwitcher(c, true) + '<p class="muted" style="text-align:center;margin:0">Soll' + (c._circs ? ' – ' + esc(c._circs[c._circ].label) : '') + '</p><div class="bigval">' + esc(f.text) + ' ' + u(f) + '</div>' +
      (t.fixedSet ? '' : '<div class="row"><button type="button" data-a="minus" aria-label="kälter">' + icon('minus') + '</button><button type="button" data-a="plus" aria-label="wärmer">' + icon('plus') + '</button></div>') +
      (c.mode ? '<div class="row modes">' + thermoModes(c).map(([k, v]) => '<button type="button" data-a="mode" data-v="' + esc(k) + '"' + (thermoModeKey(c) === k ? ' class="primary"' : '') + '>' + esc(v) + '</button>').join('') + '</div>' : '') +
      (info.length ? '<div class="mrows sheetrows">' + info.map(([k, v]) => '<div class="mrow"><span>' + k + '</span><b>' + v + '</b></div>').join('') + '</div>' : '');
  } else if (t.type === 'value') {
    const f = fmt(t, t.state);
    const s = st(t.state);
    body = '<div class="bigval">' + esc(f.text) + (f.unit ? ' <small>' + esc(f.unit) + '</small>' : '') + '</div>' +
      (s && s.ts ? '<p class="muted" style="text-align:center">aktualisiert ' + new Date(s.ts).toLocaleString('de-DE') + '</p>' : '');
  } else if (t.type === 'button') {
    body = '<div class="row"><button type="button" data-a="press" class="primary">Auslösen</button></div>';
  } else if (t.type === 'windows') {
    body = '<div class="winsheet">' + windowsHtml(t) + '</div>';
  } else if (t.type === 'appliances') {
    body = '<div class="winsheet">' + appliancesHtml(t, tilePage(t)) + '</div>';
  } else if (t.type === 'weather') {
    body = '<div class="wxsheet">' + weatherSheetHtml(t) + '</div>';
  } else if (t.type === 'waste') {
    body = '<div class="winsheet">' + wasteHtml(t, tilePage(t), true) + '</div>' +
      (SV.me && SV.me.control === false ? '' : '<div class="row"><button type="button" data-a="wasteref">Kalender jetzt neu laden</button></div>');
  } else if (t.type === 'html') {
    body = '<div class="htmlhost sheethtml"></div>';
  } else if (t.type === 'multi') {
    body = '<div class="mrows sheetrows">' + (t.rows || []).map(r => {
      const f = fmt({ decimals: r.decimals, unit: r.unit }, r.state);
      return '<div class="mrow"><span>' + esc(r.label) + '</span><b>' + esc(f.text) + (f.unit ? ' ' + esc(f.unit) : '') + '</b></div>';
    }).join('') + '</div>';
  }
  // charts of value / multi tiles (only with a history adapter); kept over re-renders like the map frame
  if (t.type === 'value' || t.type === 'multi') body += '<div class="histslot"></div>';
  const hist = sh.querySelector('.histbox');
  // a map page in a frame must not reload with every status change
  const frame = sh.querySelector('iframe.robframe');
  sh.innerHTML = '<h3>' + tileIc(t) + '<span class="grow">' + esc(t.label || '') + '</span><button type="button" class="iconbtn" data-close aria-label="Schließen">' + icon('close') + '</button></h3>' + body;
  const slot = sh.querySelector('iframe.robframe');
  if (frame && slot && frame.dataset.src === slot.dataset.src) slot.replaceWith(frame);
  const hslot = sh.querySelector('.histslot');
  if (hslot) {
    if (hist) hslot.replaceWith(hist);
    else histPanel(hslot, t, true);
  }
  if (Timers.supports(t) && !SV.editing) {
    body = '<div class="row"><button type="button" data-timer>⏰ Zeitschaltuhr' + (Timers.active(t) ? ' (aktiv)' : '') + '</button></div>';
    sh.insertAdjacentHTML('beforeend', body);
    sh.querySelector('[data-timer]').onclick = () => Timers.open(t);
  }
  sh.querySelector('[data-close]').onclick = closeSheet;
  if (t.type === 'html') renderHtml(sh.querySelector('.htmlhost'), val(t.state));
  bindControls(sh, t);
}

// ---------------- cameras ----------------

let camTimer = null;
/** Next single image of a camera tile (only one request per tile at a time). */
// ---------------- livecam AI detection: boxes over the picture ----------------

const DET_ICON = { person: '🧍', vehicle: '🚗', animal: '🐾' };

function detectList(t) {
  if (!t || !t.detectBoxes) return [];
  try {
    const v = JSON.parse(val(t.detectBoxes) || '[]');
    return Array.isArray(v) ? v : [];
  } catch (e) {
    return [];
  }
}

/** boxes (fractions of the picture) over the camera image inside `host`; object-fit cover / contain respected */
function drawDetect(host, t) {
  const img = host && host.querySelector('img');
  if (!img || !t || !t.detectBoxes) return;
  let ov = host.querySelector('.detov');
  if (!ov) {
    ov = document.createElement('div');
    ov.className = 'detov';
    img.insertAdjacentElement('afterend', ov);
  }
  const boxes = detectList(t);
  const W = img.clientWidth;
  const H = img.clientHeight;
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  Object.assign(ov.style, { left: img.offsetLeft + 'px', top: img.offsetTop + 'px', width: W + 'px', height: H + 'px' });
  if (!boxes.length || !nw || !nh || !W || !H) {
    ov.innerHTML = '';
    return;
  }
  const cover = getComputedStyle(img).objectFit === 'cover';
  const k = cover ? Math.max(W / nw, H / nh) : Math.min(W / nw, H / nh);
  const dw = nw * k;
  const dh = nh * k;
  const ox = (W - dw) / 2;
  const oy = (H - dh) / 2;
  const count = {};
  for (const b of boxes) if (!b.st) count[b.g] = (count[b.g] || 0) + 1;
  // st = standing / parked still (VMS): grey dashed, not counted
  ov.innerHTML = boxes.map(b => '<div class="detbox ' + esc(b.g) + (b.st ? ' still' : '') + '" style="left:' + (ox + b.x * dw).toFixed(1) + 'px;top:' + (oy + b.y * dh).toFixed(1) +
    'px;width:' + (b.w * dw).toFixed(1) + 'px;height:' + (b.h * dh).toFixed(1) + 'px"><span>' + esc(b.l) + (b.s ? ' ' + b.s + ' %' : '') + '</span></div>').join('') +
    '<div class="detbadge">' + Object.entries(count).map(([g, n]) => (DET_ICON[g] || '•') + ' ' + n).join(' ') + '</div>';
}

function loadCam(img) {
  if (img.dataset.loading === '1') return;
  img.dataset.loading = '1';
  const done = () => {
    img.dataset.loading = '0';
    const host = img.closest('[data-det]');
    if (host && host._det) host._det();
  };
  img.onload = done;
  img.onerror = () => setTimeout(done, 3000);
  img.src = 'cam/' + encodeURIComponent(img.dataset.cam) + '.jpg?t=' + Date.now();
}

function startCams() {
  if (camTimer) return;
  const tick = () => {
    if (document.visibilityState !== 'visible') return;
    for (const img of document.querySelectorAll('img.camimg')) loadCam(img);
  };
  camTimer = setInterval(tick, device() === 'phone' ? 1500 : 1000);
}

function openCam(id, name, ring, t) {
  if (!id) return toast('Keine Kamera gewählt', true);
  closeCam();
  const el = document.createElement('div');
  el.className = 'camfull' + (ring ? ' ring' : '');
  const door = ring && layout().ring.door;
  el.innerHTML = '<div class="camwrap"><img alt=""></div>' + '<div class="bar"><span class="name">' + esc(ring ? 'Es läutet' + (name ? ' – ' + name : '') : name || '') + '</span>' +
    (door ? '<button type="button" class="door" data-door>Tür öffnen</button>' : '') + '<button type="button" data-close>Schließen</button></div>';
  el.querySelector('img').src = 'cam/' + encodeURIComponent(id) + '.mjpeg';
  el.querySelector('[data-close]').onclick = () => {
    if (ring) SV.ringDismissed = true;
    closeCam();
  };
  const d = el.querySelector('[data-door]');
  if (d) d.onclick = () => {
    send(layout().ring.door, true);
    toast('Tür wird geöffnet');
  };
  document.body.appendChild(el);
  SV.cam = { el, id, ring: Boolean(ring), t: t && t.detectBoxes ? t : null };
  if (SV.cam.t) {
    const wrap = el.querySelector('.camwrap');
    const draw = () => drawDetect(wrap, SV.cam && SV.cam.t);
    el.querySelector('img').onload = draw;
    window.addEventListener('resize', draw);
    SV.cam.draw = draw;
    SV.cam.unbind = () => window.removeEventListener('resize', draw);
  }
}

function closeCam() {
  if (SV.cam && SV.cam.unbind) SV.cam.unbind();
  if (SV.cam) {
    // stop the stream
    const img = SV.cam.el.querySelector('img');
    if (img) img.src = '';
    SV.cam.el.remove();
    SV.cam = null;
  }
}

function checkRing() {
  const r = layout().ring;
  // with the livecam intercom the call screen comes from intercom.js
  if (r.intercom || !r.state || !r.camera) return;
  const ringing = truthy(val(r.state));
  if (ringing && !SV.ringDismissed && !(SV.cam && SV.cam.ring) && !SV.editing) {
    closeSheet();
    openCam(r.camera, '', true);
    if (typeof Screen !== 'undefined') Screen.ring();
  } else if (!ringing) {
    SV.ringDismissed = false;
    if (SV.cam && SV.cam.ring) closeCam();
  }
}

function openLink(t) {
  if (!t.url) return toast('Keine Adresse eingestellt', true);
  const url = t.url;
  // an http page cannot be shown inside an https page
  if (location.protocol === 'https:' && /^http:/i.test(url)) {
    window.open(url, '_blank');
    return;
  }
  closeCam();
  const el = document.createElement('div');
  el.className = 'camfull linkfull';
  el.innerHTML = '<iframe allow="microphone; autoplay; fullscreen"></iframe><div class="bar"><span class="name">' + esc(t.label || '') + '</span><button type="button" data-close>Schließen</button></div>';
  el.querySelector('iframe').src = url;
  el.querySelector('[data-close]').onclick = closeCam;
  document.body.appendChild(el);
  SV.cam = { el, id: null, ring: false };
}

// ---------------- menu, push ----------------

function isIos() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function standalone() {
  return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
}

async function pushSubscription() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager ? reg.pushManager.getSubscription() : null;
}

async function enablePush() {
  if (!window.isSecureContext) throw new Error('Mitteilungen gehen nur über HTTPS – siehe „Zertifikat installieren“.');
  if (isIos() && !standalone()) throw new Error('Am iPhone zuerst „Zum Home-Bildschirm“ und SmartView von dort starten.');
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error('Dieser Browser unterstützt keine Mitteilungen.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Mitteilungen wurden nicht erlaubt (Einstellungen → Mitteilungen → SmartView).');
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await api('push/key');
  const key = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (publicKey.length % 4)) % 4)), c => c.charCodeAt(0));
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const name = (isIos() ? 'iPhone' : navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || 'Gerät';
  await api('push/subscribe', { method: 'POST', body: JSON.stringify({ subscription: sub.toJSON(), name }) });
}

async function disablePush() {
  const sub = await pushSubscription();
  if (sub) {
    await api('push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) });
    await sub.unsubscribe();
  }
}

// ---------------- do not disturb (no ring tone; switch ring.dnd or time window, from the adapter) ----------------

function setDnd(d) {
  SV.dnd = d || null;
  const on = Boolean(SV.dnd && SV.dnd.on);
  document.body.classList.toggle('dnd', on);
  const el = $('dndMark');
  if (el) {
    el.hidden = !on;
    el.title = on ? 'Nicht stören' + (SV.dnd.window && !SV.dnd.manual ? ' (' + SV.dnd.from + '–' + SV.dnd.to + ')' : '') : '';
  }
  if (typeof Intercom !== 'undefined' && Intercom.dndChanged) Intercom.dndChanged();
}

function dndMenuItem(box) {
  const d = SV.dnd || { on: false, manual: false };
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'item';
  b.innerHTML = icon('bell') + 'Nicht stören (kein Klingelton): <b>' + (d.manual ? 'Ein' : 'Aus') + '</b>' +
    (d.window && !d.manual ? ' <small class="muted">– Zeitfenster ' + esc(d.from) + '–' + esc(d.to) + ' aktiv</small>' : '');
  b.onclick = () => {
    if (SV.me && SV.me.control === false) return toast('Nur ansehen – du darfst hier nicht schalten', true);
    if (!SV.ws || SV.ws.readyState !== 1) return toast('Keine Verbindung zum ioBroker', true);
    SV.ws.send(JSON.stringify({ type: 'dnd', on: !d.manual }));
    box.closest('.overlay').remove();
  };
  box.appendChild(b);
}

async function openMenu() {
  closeSheet();
  const ov = document.createElement('div');
  ov.className = 'overlay bottom';
  ov.innerHTML = '<div class="sheet menu"><h3>' + icon('menu') + '<span class="grow">Einstellungen</span><button type="button" class="iconbtn" data-close>' + icon('close') + '</button></h3><div data-log></div><div data-push class="muted">Mitteilungen werden geprüft …</div><div data-dnd></div><div data-ic></div><div data-screen></div><div data-fit></div><div data-users></div>' +
    '<button type="button" class="item" data-cert>' + icon('lock') + 'Zertifikat installieren / HTTPS</button>' +
    (document.fullscreenEnabled ? '<button type="button" class="item" data-full>' + icon('fullscreen') + (document.fullscreenElement ? 'Vollbild beenden' : 'Vollbild (bleibt nach dem Sperren)') + '</button>' : '') +
    '<button type="button" class="item" data-theme>' + icon('moon') + 'Hell / Dunkel</button>' +
    '<button type="button" class="item" data-reload>' + icon('home') + 'Neu laden</button></div>';
  ov.addEventListener('click', e => {
    if (e.target === ov) ov.remove();
  });
  document.body.appendChild(ov);
  ov.querySelector('[data-close]').onclick = () => ov.remove();
  ov.querySelector('[data-cert]').onclick = () => window.open('zertifikat', '_blank');
  ov.querySelector('[data-reload]').onclick = () => location.reload();
  ov.querySelector('[data-theme]').onclick = () => {
    const cur = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    try {
      localStorage.setItem('sv.theme', cur);
    } catch (e) {
      // ignore
    }
    applyTheme();
  };
  const full = ov.querySelector('[data-full]');
  if (full) full.onclick = () => Screen.fullscreen();
  if (typeof Meldungen !== 'undefined') Meldungen.menuItem(ov.querySelector('[data-log]'));
  renderPushMenu(ov.querySelector('[data-push]'));
  if (layout().ring.intercom || layout().ring.state) dndMenuItem(ov.querySelector('[data-dnd]'));
  if (typeof Intercom !== 'undefined') Intercom.menuItems(ov.querySelector('[data-ic]'));
  if (typeof Screen !== 'undefined') Screen.menuItems(ov.querySelector('[data-screen]'));
  fitMenuItem(ov.querySelector('[data-fit]'));
  Users.menuItems(ov.querySelector('[data-users]'));
}

/** ⚙ menu: fit of the shown page on this device only (cycles: as set for all / off / width / whole screen) */
function fitMenuItem(box) {
  const page = SV.page;
  if (!box || !page || device() === 'phone') return;
  const steps = ['', 'off', 'width', 'screen'];
  const words = { '': 'wie für alle eingestellt', off: 'aus', width: 'Breite', screen: 'ganzer Bildschirm' };
  const own = () => {
    try {
      return (JSON.parse(localStorage.getItem('sv.fit.' + page.id) || 'null') || {}).fit || '';
    } catch (e) {
      return '';
    }
  };
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'item';
  const label = () => icon('fullscreen') + '„' + esc(page.name || '') + '“ anpassen (dieses Gerät): <b>' + words[own()] + '</b>';
  b.innerHTML = label();
  b.onclick = () => {
    const next = steps[(steps.indexOf(own()) + 1) % steps.length];
    const m = $('main');
    const c = getComputedStyle(m);
    const w = Math.round(m.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight));
    setOwnFit(page.id, next ? { fit: next, designW: page.designW || w } : null);
    b.innerHTML = label();
    render();
  };
  box.appendChild(b);
}

async function renderPushMenu(box) {
  let html = '';
  let sub = null;
  let registered = false;
  try {
    sub = await pushSubscription();
    if (sub) registered = (await api('push/status', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) })).registered;
  } catch (e) {
    // not supported
  }
  if (!window.isSecureContext) {
    html = '<p class="hint">Mitteilungen gehen nur über <b>HTTPS</b>. Zuerst das Zertifikat installieren und SmartView über die https-Adresse öffnen.</p>';
  } else if (isIos() && !standalone()) {
    html = '<p class="hint">Am iPhone: Teilen <b>□↑</b> → <b>Zum Home-Bildschirm</b>, dann SmartView vom Home-Bildschirm starten und hier Mitteilungen aktivieren.</p>';
  } else if (registered) {
    html = '<button type="button" class="item" data-test>' + icon('bell') + 'Test-Mitteilung senden</button><button type="button" class="item" data-off>' + icon('close') + 'Mitteilungen auf diesem Gerät aus</button>';
  } else {
    html = '<button type="button" class="item primary" data-on>' + icon('bell') + 'Mitteilungen aktivieren</button>';
  }
  box.className = '';
  box.innerHTML = html;
  const on = box.querySelector('[data-on]');
  if (on) on.onclick = async () => {
    try {
      await enablePush();
      toast('Mitteilungen aktiviert');
      renderPushMenu(box);
    } catch (e) {
      toast(e.message, true);
    }
  };
  const off = box.querySelector('[data-off]');
  if (off) off.onclick = async () => {
    await disablePush().catch(() => {});
    toast('Mitteilungen aus');
    renderPushMenu(box);
  };
  const test = box.querySelector('[data-test]');
  if (test) test.onclick = async () => {
    try {
      const r = await api('push/test', { method: 'POST', body: '{}' });
      toast(r.sent ? 'Gesendet an ' + r.sent + ' Gerät(e)' : 'Senden fehlgeschlagen – hat der ioBroker Internet?', !r.sent);
    } catch (e) {
      toast(e.message, true);
    }
  };
}

// ---------------- connection ----------------

let retry = 1000;
function connect() {
  const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + location.pathname.replace(/[^/]*$/, '') + 'ws');
  SV.ws = ws;
  ws.onopen = () => {
    retry = 1000;
    SV.connected = true;
    $('conn').className = 'ok';
  };
  ws.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'apps') {
      SV.apps = msg.apps || {};
      refreshApps();
    } else if (msg.type === 'waste') {
      SV.waste = msg.waste || {};
      refreshWaste();
    } else if (msg.type === 'weather') {
      SV.weather = msg.weather || {};
      refreshWeatherTiles();
    } else if (msg.type === 'pushlog') {
      if (typeof Meldungen !== 'undefined') Meldungen.load();
    } else if (msg.type === 'pending') {
      SV.pending = msg.pending || {};
      refreshPending();
    } else if (msg.type === 'vents') {
      SV.vents = msg.vents || {};
      if (msg.now) SV.ventOff = msg.now - Date.now();
      refreshVents();
    } else if (msg.type === 'colors') {
      SV.colors = msg.colors || {};
      refreshColors();
    } else if (msg.type === 'dnd') {
      setDnd(msg.dnd);
    } else if (msg.type === 'locks') {
      SV.locks = clientLocks(msg.locks);
      refreshLocked();
    } else if (msg.type === 'init') {
      setDnd(msg.dnd);
      SV.apps = msg.apps || {};
      SV.waste = msg.waste || {};
      SV.weather = msg.weather || {};
      SV.colors = msg.colors || {};
      SV.vents = msg.vents || {};
      if (msg.now) SV.ventOff = msg.now - Date.now();
      SV.web = msg.web || null;
      SV.pending = msg.pending || {};
      SV.locks = clientLocks(msg.locks);
      SV.states = msg.states || {};
      SV.writable = new Set(msg.writable || []);
      SV.pinIds = new Set(msg.pinIds || []);
      SV.pinFree = msg.pinFree || {};
      render();
      Timers.load();
      checkRing();
    } else if (msg.type === 'state') {
      SV.states[msg.id] = msg.state;
      refresh(msg.id);
      if (SV.cam && SV.cam.t && SV.cam.t.detectBoxes === msg.id && SV.cam.draw) SV.cam.draw();
    } else if (msg.type === 'timers') {
      Timers.load();
    } else if (msg.type === 'layout') {
      if (SV.saving) return; // our own save, handled in Editor.save
      if (SV.editing) toast('Die Ansicht wurde auf einem anderen Gerät geändert.');
      else loadLayout().then(() => ws.close(), () => location.reload());
    } else if (msg.type === 'scene') {
      sceneResult(msg);
    } else if (msg.type === 'pin' && msg.scene) {
      const [pg, id] = msg.scene.split('/');
      const t = findTile(pg, id);
      if (msg.result === 'need' && t) askPin().then(pin => pin && sceneRun(t, pin));
      else toast(msg.result === 'locked' ? 'Zu viele falsche PINs – 5 Minuten gesperrt' : 'PIN falsch', true);
    } else if (msg.type === 'pin') {
      pinResult(msg);
    } else if (msg.type === 'error') {
      toast(msg.text, true);
    }
  };
  ws.onclose = () => {
    SV.connected = false;
    $('conn').className = '';
    if (SV.ws === ws) setTimeout(connect, retry);
    retry = Math.min(retry * 2, 15000);
  };
}

async function loadLayout() {
  const res = await fetch('api/layout', { credentials: 'same-origin', cache: 'no-store' });
  const r = await res.json().catch(() => ({}));
  if (res.status === 401 && r.login) {
    const err = new Error(r.error || 'Bitte anmelden');
    err.login = true;
    err.title = r.title;
    err.twofa = Boolean(r.twofa);
    throw err;
  }
  if (!res.ok) throw new Error(r.error || 'HTTP ' + res.status);
  SV.me = r.me || null;
  // links ("Verknüpfung") are shown as their original; the editor works on the raw layout
  SV.raw = r.layout;
  SV.layout = RefLogic.resolveAll(r.layout);
  SV.allowEdit = r.allowEdit;
  SV.icons = r.icons;
  SV.types = r.types;
}

/** values next to the clock (Allgemein -> Werte in der Kopfzeile), e.g. outside temperatures and humidity */
function renderHeader() {
  const box = $('hvals');
  const list = (layout() && layout().header) || [];
  box.dataset.ids = ' ' + list.map(h => h.state).join(' ') + ' ';
  box.innerHTML = list.map(h => {
    const f = fmt({ unit: h.unit, decimals: h.decimals }, h.state);
    const s = st(h.state) || {};
    const isNum = typeof s.val === 'number';
    const text = isNum && h.decimals === undefined ? Number(s.val).toLocaleString('de-DE', { maximumFractionDigits: 1 }) : f.text;
    return '<span class="hv">' + (h.label ? '<small>' + esc(h.label) + '</small>' : '') + esc(text) + (f.unit ? ' ' + esc(f.unit) : '') + '</span>';
  }).join('');  fitHeader();
}

/** values next to the clock: the title always stays whole; what does not fit is left out from the end (not cut in half) */
function fitHeader() {
  const box = $('hvals');
  const title = $('title');
  if (!box || !box.children.length) return;
  const items = [...box.children];
  for (const i of items) i.hidden = false;
  // the title needs its full width inside the title box (else the values slide over it)
  const room = () => box.scrollWidth <= box.clientWidth + 1 && (!title || title.getBoundingClientRect().right <= box.getBoundingClientRect().left + 1);
  for (let i = items.length - 1; i >= 0 && !room(); i--) items[i].hidden = true;
}
window.addEventListener('resize', () => fitHeader());

function tickClock() {
  const d = new Date();
  const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const l = layout();
  $('clock').textContent = l && l.showDate ? d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }).replace(',', '') + '  ' + time : time;
}

// start when all scripts (timers.js, intercom.js, users.js, edit.js) are loaded: on a slow first load
// the layout can arrive before them ("Timers is not defined")
async function start() {
  $('menuBtn').innerHTML = icon('menu');
  $('editBtn').innerHTML = icon('edit');
  $('menuBtn').onclick = openMenu;
  $('editBtn').onclick = () => Editor.start();
  $('backBtn').innerHTML = icon('back') + '<span>zurück</span>';
  $('backBtn').onclick = () => {
    location.hash = encodeURIComponent(layout().pages[0].id);
  };
  window.addEventListener('hashchange', () => {
    closeSheet();
    render();
  });
  // hardware home button (LattePanda: its Arduino as USB keyboard, tools/linux-kiosk/home-taste): short press = Home key ->
  // screen dark: only wake; else close the sheet and show the first page. Double press = Ctrl+Shift+End -> screen dark
  // (the next touch only wakes). Not while typing or editing.
  document.addEventListener('keydown', e => {
    const home = (e.key === 'Home' || e.key === 'BrowserHome') && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;
    const dark = e.key === 'End' && e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey;
    if ((!home && !dark) || SV.editing) return;
    if (e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
    e.preventDefault();
    if (dark) {
      if (typeof Screen !== 'undefined') Screen.off();
      return;
    }
    if (typeof Screen !== 'undefined' && Screen.isOff()) {
      Screen.wake();
      return;
    }
    closeSheet();
    // a camera opened by hand (never the ringing doorbell or a call)
    if (SV.cam && !SV.cam.ring) closeCam();
    // menus, dialogs, message list; a PIN pad is cancelled the normal way (its background click)
    for (const ov of document.querySelectorAll('.overlay')) {
      if (ov.classList.contains('pinov')) ov.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      else ov.remove();
    }
    const l = layout();
    const first = l && (l.pages.find(p => !p.hidden) || l.pages[0]);
    if (first && currentPage() !== first) location.hash = encodeURIComponent(first.id);
  });
  let lastDev = device();
  let lastNarrow = null;
  window.addEventListener('resize', () => {
    // free grid pages switch to the simple order on narrow screens
    const page = currentPage();
    const narrow = page && page.free ? freeNarrow($('main'), page) : null;
    if (device() !== lastDev || narrow !== lastNarrow) {
      lastDev = device();
      lastNarrow = narrow;
      render();
    } else {
      for (const g of document.querySelectorAll('.grid.fit, .list.fit')) applyFit(g);
      for (const p of document.querySelectorAll('.plan.fit')) applyPlanFit(p);
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && SV.ws && SV.ws.readyState > 1) connect();
    if (document.visibilityState === 'visible' && typeof Meldungen !== 'undefined') Meldungen.load();
  });
  tickClock();
  setInterval(tickClock, 10000);
  // countdown of wind/rain locks
  setInterval(() => SV.locks && Object.values(SV.locks).some(l => l.until) && refreshLocked(), 1000);
  // window overview: keep the "seit …" times current
  setInterval(() => {
    for (const el of document.querySelectorAll('.tile.windows, .lrow.windows, .tile.appliances, .lrow.appliances')) {
      const t = findTile(el.dataset.page, el.dataset.tile);
      if (t) (el.classList.contains('lrow') ? fillRow : fillTile)(el, t);
    }
  }, 30000);
  // waste tiles: "Morgen" becomes "Heute" at midnight
  setInterval(refreshWaste, 600000);
  // weather tiles: hours / "Heute" move on with the clock
  setInterval(refreshWeatherTiles, 600000);
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
  try {
    await loadLayout();
    render();
    connect();
    if (typeof Meldungen !== 'undefined') Meldungen.start();
  } catch (e) {
    if (e.login) return Users.showLogin(e.title, e.twofa);
    $('main').innerHTML = '<p>Verbindung zum ioBroker fehlgeschlagen: ' + esc(e.message) + '</p>';
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
