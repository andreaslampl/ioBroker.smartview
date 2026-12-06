'use strict';

/*
 * Layout of the visualization: pages with tiles; a page of type "plan" shows a floor plan image
 * with the same tiles as markers (x/y in percent of the image).
 *
 * layout = {
 *   title, theme: 'dark'|'light'|'auto',
 *   showDate, labelOut, hideNav,                     // optional: date in the header, no page bar (menu tiles)
 *   header: [{label, state, unit, decimals}] // optional: values next to the clock (outside temperatures / humidity)
 *   twilight: {state, dark, bright, delay}  // optional: brightness (lx) for the time switches (dusk / dawn)
 *   side: { enabled, top: [pageId], bottom: [pageId] },  // optional split screen on the touch PC
 *   pages: [{ id, name, icon, type: 'tiles'|'list'|'plan', image, tiles: [tile] }],
 *   ring: { state, camera, door, intercom, dndFrom, dndTo, dndQuiet },  // doorbell: show the camera when `state` is true;
 *                                            // dndFrom/dndTo 'HH:MM': do not disturb (no ring tone) automatically;
 *                                            // intercom 'livecam.N' = ring tone, answer, call list via livecam
 *   push: [{ id, enabled, state, cond, value, title, text, page, channels: { app, telegram, whatsapp } }],
 *   telegram: { instance: 'telegram.N'|'', users, ring },  // push rules also via the telegram adapter;
 *                                                          // ring = photo of the doorbell camera
 *   whatsapp: { instance: 'whatsapp-cmb.N'|'', phone, ring },  // CallMeBot: text only
 * }
 * tile = { id, type, label, icon, size, device, x, y, homekit, hkId, ...type fields (see TYPES) }
 *   homekit: device type in homekit-easy ('' = not in HomeKit), hkId: linked homekit-easy device (lib/homekit.js)
 */

const fs = require('node:fs');
const path = require('node:path');
const { cleanChoice } = require('./homekit');
const RobotLogic = require('../www/robotlogic');

/** Tile types: data point fields (w = written by the page) and other options. */
const TYPES = {
    // also: more data points switched together; onDelay / offDelay (s), autoOff (min): lib/switchctl.js in the adapter
    // sendMode: '' = true/false, 'true' / 'false' = always this value (impulse relays, central objects), 'push' = push
    // button (press = true, release = false; at least pushTime s); a command for the state the status shows is skipped
    // entries (switch, blind, button): more data points chosen in the sheet (central functions, scenes); own fields = entry 1
    switch: { states: { state: 'w', status: 'r' }, options: ['invert', 'sendMode', 'pushTime', 'also', 'onDelay', 'offDelay', 'autoOff', 'entryLabel', 'entries'] },
    dimmer: { states: { state: 'w', switchState: 'w', status: 'r' }, options: ['also', 'onDelay', 'offDelay', 'autoOff'] },
    // blind or awning; optional wind/rain protection: drives to a safe position and locks (main.js)
    blind: { states: { state: 'w', stop: 'w', status: 'r', windAlarm: 'r', rainAlarm: 'r' }, options: ['closed100', 'posInvert', 'kind', 'windMin', 'protect', 'lockTime', 'lockUnit', 'also', 'entryLabel', 'entries'] },
    // gate: separate open/close data points or one (true/false or impulse), optional end positions
    gate: {
        states: { open: 'w', close: 'w', state: 'w', stop: 'w', posOpen: 'r', posClosed: 'r', barrier: 'r' },
        // autoClose: minutes open -> the adapter closes it (needs an end position and the tick autoSafe = the drive has a
        // light barrier / safety edge); barrier (true = interrupted, barrierInvert) delays it until free; autoNotify: message
        // gateKind lock: door with motor lock - nothing moves, so closing by time / autoClose needs no light barrier tick
        options: ['gateKind', 'gateMode', 'single', 'impulse', 'confirm', 'autoClose', 'autoSafe', 'barrierInvert', 'autoNotify', 'channels'],
    },
    value: { states: { state: 'r' }, options: ['unit', 'decimals', 'texts', 'highlight'] },
    button: { states: { state: 'w' }, options: ['value', 'confirm', 'entryLabel', 'entries'] },
    // room controller: setpoint, actual, humidity, operating mode (write + feedback), heating/valve, window
    thermostat: {
        states: { state: 'w', setStatus: 'r', status: 'r', humidity: 'r', mode: 'w', modeStatus: 'r', heating: 'r', window: 'r' },
        // circuits: more heating circuits in the same tile (switched on the tile); the own fields are circuit 1
        // fixedSet: set point only shown (no − / +, not writable from the page)
        options: ['step', 'unit', 'min', 'max', 'modes', 'circLabel', 'circuits', 'fixedSet'],
    },
    // camera: livecam channel; detect = draw livecam's AI boxes over the picture (detectBoxes filled on save), detectLog =
    // every detection with its photo into the list "Meldungen" (list) or also as a message (push, channels)
    camera: { states: { detectBoxes: 'r' }, options: ['camera', 'detect', 'detectLog', 'detectWhen', 'detectAlarm', 'channels'] },
    link: { states: {}, options: ['url'] },
    page: { states: {}, options: ['target'] },
    multi: { states: {}, options: ['rows'] }, // rows: [{label, state, unit, decimals}] - read only
    // chart: rows = data points (up to 8), hours shown on the tile, history = history / sql / influxdb instance ('' = system
    // default), record = switch the recording on when saving (main.enableRecording), yMin / yMax = fixed scale
    chart: { states: {}, options: ['rows', 'hours', 'history', 'record', 'yMin', 'yMax'] },
    // HTML text from a data point (e.g. a script's table), scripts removed
    html: { states: { state: 'r' }, options: [] },
    // window overview: windows [{label, state (contact, true = open), tilt (optional, true = tilted), invert}]
    // group: windows with the same area are shown as one entry; onlyOpen: closed ones hidden; warnMin: highlighted when
    // open longer; warnWhen (e.g. rain, alarm armed) + warnText: warning while it is true and a window is open
    // own words / symbols per state and the colour make it usable for other things too ("alle Lichter sind aus")
    // household appliances: devices [{label, icon, kind power|state, state, onW, offMin, runAt, doneAt, remain}] -> Aus /
    // Läuft / Fertig (state machine in the adapter: main checkAppliances); notify = message when one is finished;
    // onlyActive = only running / finished ones; doneHours = "Fertig" goes back to "Aus" after that time (0 = until tapped)
    appliances: { states: {}, options: ['devices', 'onlyActive', 'notify', 'channels', 'doneHours'] },
    // waste collection: sources [{label, url}] = iCal links (e.g. Müll App: app.muellapp.com/ical/…), fetched by the
    // adapter (main refreshWaste); wasteDays = days shown on the tile, hide = words to leave out, notify at notifyTime
    // (HH:MM, default 19:00) the evening before
    waste: { states: {}, options: ['sources', 'wasteDays', 'hide', 'notify', 'notifyTime', 'channels'] },
    // weather forecast from Open-Meteo (fetched by the adapter: main refreshWeather): place = name shown, lat / lon (empty =
    // location of the ioBroker system settings), wxDays = days on the tile; state = own outside temperature (weather
    // station) shown as "now" instead of the forecast's
    weather: { states: { state: 'r' }, options: ['place', 'lat', 'lon', 'wxDays'] },
    windows: {
        states: { warnWhen: 'r' },
        options: ['windows', 'onlyOpen', 'warnMin', 'warnText', 'notify', 'channels', 'wordOpen', 'wordTilt', 'wordClosed', 'wordAll', 'iconOpen', 'iconTilt', 'iconClosed', 'openColor'],
    },
    // alarm system: status (with the values for off / armed / internally armed), command, alarm, error text of the
    // last setting; `area` = NOX area (nox_alarmzentrale.N.areas.M) fills the empty fields
    // ready / openText / alarmText: ready to arm, open detectors, detectors in alarm; `areas` = more areas switched
    // with ‹ › on the tile (the tile's own fields are area 1, `areaLabel` its name)
    // control: switching (arm/disarm, detectors off/on) only with this tick, else display only; showDetectors: the area's
    // detectors in the sheet, `detectors` [{label, open, deact}] filled by the adapter on saving (main fillDetectors)
    // web radio of ioBroker.sonos-radio: picking a room's `station` (sonos-radio.N.rooms.<room>.station) fills the rest;
    // `rooms` = more rooms switched with ‹ › (the tile's own fields are room 1, `roomLabel` its name)
    radio: { states: { station: 'w', playing: 'w', volume: 'w', title: 'r', group: 'r', online: 'r', preset: 'w', control: 'w' }, options: ['radioSrc', 'roomLabel', 'rooms'] },
    alarm: { states: { status: 'r', command: 'w', alarm: 'r', error: 'r', ready: 'r', openText: 'r', alarmText: 'r', ack: 'w' }, options: ['area', 'valueOff', 'valueArm', 'valueHome', 'areaLabel', 'areas', 'control', 'pinArmFree', 'showDetectors', 'detectors', 'notify', 'notifyMode', 'channels'] },
    heading: { states: {}, options: [] },
    // one window / door contact (mainly for floor plans): red when open, orange when tilted, optionally hidden when closed;
    // same logic as a row of the window overview (tilt contact, logic tilt|both|table + map, invert, invert2)
    contact: { states: { state: 'r', tilt: 'r' }, options: ['invert', 'invert2', 'logic', 'map', 'hideClosed'] },
    // dehumidifier / air conditioner: on/off (+ feedback), setpoint (% or °C), actual temperature / humidity, mode and
    // fan speed (texts from `modes` / `fans` or the data point's states), alarm (tank full, fault);
    // sensors: rooms [{label, humidity, temp}] shown in the sheet, their mean humidity drives `auto` (main.js
    // checkClimate: on when the mean rises to autoOn %, off when it falls to autoOff %)
    climate: {
        states: { state: 'w', status: 'r', target: 'w', temp: 'r', humidity: 'r', mode: 'w', fan: 'w', alarm: 'r' },
        options: ['climKind', 'invert', 'step', 'min', 'max', 'modes', 'fans', 'sensors', 'auto', 'autoOn', 'autoOff'],
    },
    // "Haus verlassen": one button for what the other tiles already know - lights (switch/dimmer on layer licht) off,
    // blinds down (awnings in), heating modes to `heatMode`, the alarm tile `alarmArm` armed (only with its "Schalten
    // erlauben"), radio and dehumidifiers off; open windows are listed before. Commands go to the other tiles' data
    // points (already writable, their PINs apply), so this tile has no data points of its own. Runs in the adapter
    // (www/scenelogic.js + main runScene): delayMin delays blinds + alarm, notify sends a message (and warns when the
    // alarm did not arm), external creates smartview.N.scenes.<page>_<tile> to start it from ioBroker (no PIN!).
    // lightTiles / blindTiles: only these tiles (empty = all); extra: more data points of ioBroker [{label, state, value,
    // group light|blind|other}] - light/blind ones go with their tick (blinds delayed), other ones always
    leave: {
        states: {},
        options: ['lightsOff', 'lightsFrom', 'lightTiles', 'blindsDown', 'blindsFrom', 'blindTiles', 'heatMode', 'alarmArm', 'alarmAreas', 'radioOff', 'climateOff', 'extra', 'delayMin', 'alarmDelayMin', 'alarmNotify', 'notify', 'channels', 'external'],
    },
    // fire alarm panel (ioBroker.fc20-cerberus-bacnet): `panel` 'fc20-cerberus-bacnet.N' fills the summary states;
    // reset / silence only with `control` (like the alarm tile, PIN recommended); showDetectors: the panel's detectors
    // (objects.melder.*) with state and disable / enable via their mode, filled by the adapter on saving
    fire: {
        states: { alarm: 'r', alarmText: 'r', preAlarm: 'r', fault: 'r', faultText: 'r', disabled: 'r', disabledText: 'r', lastMsg: 'r', connection: 'r', reset: 'w', silence: 'w' },
        options: ['panel', 'control', 'showDetectors', 'detectors', 'notify', 'notifyFault', 'channels'],
    },
    // one detector / sounder of the FC20 (for floor plans): `fireSrc` = its channel (fc20-cerberus-bacnet.N.objects.melder|sounder.<id>),
    // the data points and the symbol kind (`fdAuto` from the BACnet object name) are filled by the adapter on saving;
    // `fdKind` overrides the symbol; switching off / on (mode) only with `control`
    firedet: {
        states: { state: 'r', alarm: 'r', preAlarm: 'r', fault: 'r', disabled: 'r', mode: 'w' },
        options: ['fireSrc', 'fdKind', 'fdAuto', 'control'],
    },
    // "Ankommen": alarm off (alarmOff = alarm tile id), heating mode back, chosen lights on (only when dark), blinds up
    arrive: { states: {}, options: ['alarmOff', 'alarmAreas', 'extAlarm', 'heatMode', 'lights', 'onlyDark', 'blindsUp', 'blindsFrom', 'blindTiles', 'extra', 'notify', 'channels', 'external'] },
    // link to another tile ('page/tile'): shows that tile (www/reflogic.js), own position / size / label / layer only
    ref: { states: {}, options: ['ref'] },
    // energy flow of the energie adapter: state = <instance>.live (JSON), set from `instance`
    energy: { states: { state: 'r' }, options: ['instance', 'show'] },
    // wallbox: values of a wallbox adapter (charger 'versicharge.N' fills them), mode of energie's surplus charging
    wallbox: { states: { state: 'r', status: 'r', plugged: 'r', energy: 'r', mode: 'w', ctrl: 'r', current: 'w' }, options: ['charger', 'instance', 'carTile'] },
    // color light (RGBW, e.g. Shelly RGBW2 / Plus RGBW PM): switch, brightness, color as one text data point (#rrggbb,
    // #rrggbbww or r,g,b) and/or channels red/green/blue/white; presets `colors` ("Rot=#ff0000;Warmweiß=w;Farbwechsel=fx",
    // www/colorlogic.js), color changer in the adapter (lib/colorlight.js, `fxTime` s per round). KNX push button with one
    // rocker: knxSwitch (1 = on / next color, 0 = off), knxDim (DPT 3.007); feedback written to knxStatus / knxBright.
    color: {
        states: { state: 'w', bright: 'w', rgb: 'w', red: 'w', green: 'w', blue: 'w', white: 'w', knxSwitch: 'r', knxDim: 'r', knxStatus: 'r', knxBright: 'r' },
        options: ['colors', 'fxTime'],
    },
    // ventilation (Lüftung) with switched contacts: `outputs` [ids] (written only by the adapter, lib/ventctl.js), `stageMap`
    // "1;1,2;1,2,3" (empty = stage n -> contacts 1..n), `stageNames`; lock for a heating register: runs only when `temp` >=
    // `minTemp` °C or `pump` is on (`pumpInvert`); automatic by air quality `aq` with `aqStages` "800=2;1200=3", `aqBase`,
    // `aqHyst`; Stoßlüften `boostMin` minutes at `boostStage` (empty = highest). www/ventlogic.js
    vent: {
        states: { temp: 'r', pump: 'r', aq: 'r' },
        options: ['outputs', 'stageMap', 'stageNames', 'minTemp', 'pumpInvert', 'aqStages', 'aqBase', 'aqHyst', 'boostMin', 'boostStage', 'ignoreExt'],
    },
    // vacuum / lawn mower robot, any brand (www/robotlogic.js): status, battery, error, buttons (start, resume = "nach
    // Plan", pause, home, homeNext, stop), GPS lat/lon + track (on an own picture, `mapImg` + `cal`), map image data
    // point, work areas (areaId + areaStart, `areas` [{label, id}] filled on saving), rooms (roborock: `segRooms` [{label,
    // state, floor}] = room switches, the chosen ones true, then segStart; dreame: rooms carry `map`, written to segMap first). `robotSrc` = any data point of a
    // dreame / husqvarna-automower device fills the empty fields (fillRobot)
    robot: {
        states: { status: 'r', battery: 'r', error: 'r', connected: 'r', start: 'w', resume: 'w', pause: 'w', home: 'w', homeNext: 'w', stop: 'w', lat: 'r', lon: 'r', track: 'r', mapImage: 'r', areaId: 'w', areaStart: 'w', segStart: 'w', segMap: 'w', confirm: 'w', confirmable: 'r', dirty: 'r' },
        options: ['robotSrc', 'robotKind', 'texts', 'runAt', 'mapMode', 'mapUrl', 'mapImg', 'cal', 'areas', 'zones', 'segRooms'],
    },
    // car, any brand (www/carlogic.js): `carSrc` = car folder of a car adapter; empty fields are found by name on saving
    // (main fillCar). climate / charge: optional switches (only where the adapter can command the car)
    car: {
        states: { soc: 'r', range: 'r', charging: 'r', power: 'r', plugged: 'r', locked: 'r', mileage: 'r', target: 'r', lat: 'r', lon: 'r', updated: 'r', climate: 'w', charge: 'w' },
        options: ['carSrc'],
    },
    // a floor plan page shown as a tile (several plans on one page, each in its own size)
    // openPlan: a tap beside the symbols opens the plan page (off by default since 0.65.2)
    planview: { states: {}, options: ['target', 'openPlan'] },
};

/** options with a fixed set of values (first = default) */
const SELECTS = {
    kind: ['blind', 'awning'],
    sendMode: ['', 'true', 'false', 'push'],
    protect: ['up', 'down', 'none'],
    lockUnit: ['min', 's'],
    gateMode: ['separate', 'single'],
    gateKind: ['gate', 'lock'],
    fdKind: ['', 'smoke', 'heat', 'manual', 'sounder'],
    fdAuto: ['', 'smoke', 'heat', 'manual', 'sounder'],
    single: ['level', 'impulse'],
    logic: ['tilt', 'both', 'table'],
    climKind: ['dehum', 'ac'],
    robotKind: ['vacuum', 'mower'],
    mapMode: ['none', 'url', 'image', 'gps'],
    openColor: ['bad', 'on'],
    detectLog: ['', 'list', 'push'],
    detectWhen: ['', 'armed', 'set'],
    // leave / arrive: tiles of the page and the extra data points, or only the extra data points
    lightsFrom: ['both', 'points'],
    blindsFrom: ['both', 'points'],
};

/** floor plan layers (Gewerke) a tile can be put on; '' = automatic by type and symbol (app.js tileLayer) */
const LAYERS = ['licht', 'beschattung', 'klima', 'fenster', 'sicherheit', 'brand', 'kamera', 'energie', 'sonstiges'];

const ICONS = [
    'vacuum', 'mower', 'bulb', 'lamp', 'walllamp', 'ceiling', 'lantern', 'awning', 'power', 'socket', 'blind', 'window', 'door', 'garage', 'gate', 'lock', 'alarm', 'shield',
    'motion', 'thermometer', 'heat', 'drop', 'fan', 'sun', 'moon', 'bolt', 'energy', 'camera', 'cctv', 'dome', 'bell', 'music',
    'tv', 'scene', 'home', 'fire', 'water', 'car', 'charger', 'tree', 'info', 'star', 'gauge', 'contact', 'dehum', 'aircon', 'leave',
    'smokedet', 'heatdet', 'callpoint', 'sounder', 'unlock', 'trash', 'chart', 'wx-partly', 'wx-clear', 'wx-cloud', 'wx-rain', 'wx-snow', 'wx-thunder',
];

/** the window symbols of the window overview (icons.js), choosable for its states */
const WIN_ICONS = ['win-open', 'win-tilt', 'win-closed'];

const { RANGES, INSTANCE: HIST_INSTANCE } = require('./history');

const str = (v, max = 200) => String(v === undefined || v === null ? '' : v).slice(0, max);
const num = (v, def) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : def);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ident = (v, def) => (v !== undefined && v !== null && /^[\w-]{1,40}$/.test(String(v)) ? String(v) : def);

function cleanTile(t, i, plan) {
    const type = TYPES[t && t.type] ? t.type : 'switch';
    const out = {
        id: ident(t.id, `t${i + 1}`),
        type,
        label: str(t.label, 60),
        icon: ICONS.includes(t.icon) ? t.icon : '',
        size: ['1', '2', 'w', 'l'].includes(t.size) ? t.size : '1',
        device: ['all', 'phone', 'touch'].includes(t.device) ? t.device : 'all',
    };
    if (LAYERS.includes(t.layer)) {
        out.layer = t.layer;
    }
    // label inside the tile or above it ('' = as in the settings: layout.labelOut)
    if (t.labelPos === 'out' || t.labelPos === 'in') {
        out.labelPos = t.labelPos;
    }
    // PIN protection: only the hash is stored (lib/pin.js), checked by the server
    if (/^s1\$[0-9a-f]{32}\$[0-9a-f]{64}$/.test(String(t.pinHash || ''))) {
        out.pinHash = t.pinHash;
    }
    // symbol rotated in degrees (e.g. a wall lamp towards its wall on the floor plan)
    const rot = Math.round(num(t.rotate, 0)) % 360;
    if (rot) {
        out.rotate = (rot + 360) % 360;
    }
    // own size in columns / rows (empty = default of the type and `size`)
    if (!plan) {
        for (const [k, max] of [['sw', 12], ['sh', 8]]) {
            if (Number.isInteger(Number(t[k])) && Number(t[k]) >= 1 && t[k] !== '' && t[k] !== null) {
                out[k] = clamp(Number(t[k]), 1, max);
            }
        }
    }
    if (plan) {
        out.x = clamp(num(t.x, 50), 0, 100);
        out.y = clamp(num(t.y, 50), 0, 100);
    } else if (Number.isInteger(Number(t.gx)) && Number.isInteger(Number(t.gy)) && t.gx !== '' && t.gy !== '') {
        // free grid (page.free): column and row, 1-based
        out.gx = clamp(Number(t.gx), 1, 12);
        out.gy = clamp(Number(t.gy), 1, 300);
    }
    for (const key of Object.keys(TYPES[type].states)) {
        const id = str(t[key], 300).trim();
        if (id) {
            out[key] = id;
        }
    }
    if (type === 'energy') {
        const inst = /^energie\.\d+$/.test(String(t.instance || '')) ? String(t.instance) : '';
        if (inst) {
            out.state = `${inst}.live`;
        } else {
            delete out.state;
        }
    }
    if (type === 'wallbox') {
        fillWallbox(out, t);
    }
    if (type === 'alarm') {
        fillAlarm(out, t);
    }
    if (type === 'radio') {
        fillRadio(out);
    }
    if (type === 'fire') {
        fillFire(out, t);
    }
    if (type === 'robot') {
        fillRobot(out, t);
    }
    if (type === 'color') {
        // feedback on the button's own group address would be read as a button press again
        for (const k of ['knxStatus', 'knxBright']) {
            if (out[k] && (out[k] === out.knxSwitch || out[k] === out.knxDim)) {
                delete out[k];
            }
        }
    }
    const hk = cleanChoice(type, t.homekit);
    if (hk) {
        out.homekit = hk;
        if (ident(t.hkId, '')) {
            out.hkId = ident(t.hkId, '');
        }
    }
    for (const key of TYPES[type].options) {
        if (t[key] === undefined || t[key] === '') {
            continue;
        }
        if (key === 'invert' || key === 'record' || key === 'fixedSet' || key === 'closed100' || key === 'posInvert' || key === 'confirm' || key === 'impulse' || key === 'onlyOpen' || key === 'onlyActive' || key === 'extAlarm' || key === 'alarmNotify' || key === 'notifyMode' || key === 'notifyFault' || key === 'notify' || key === 'control' || key === 'pinArmFree' || key === 'detect' || key === 'showDetectors' || key === 'invert2' || key === 'hideClosed' || key === 'auto' || key === 'lightsOff' || key === 'blindsDown' || key === 'radioOff' || key === 'climateOff' || key === 'external' || key === 'onlyDark' || key === 'blindsUp' || key === 'autoNotify' || key === 'autoSafe' || key === 'barrierInvert' || key === 'openPlan' || key === 'pumpInvert' || key === 'ignoreExt') {
            out[key] = Boolean(t[key]);
        } else if (key === 'autoOn' || key === 'autoOff') {
            if (Number.isFinite(Number(t[key]))) {
                out[key] = clamp(Number(t[key]), 0, 100);
            }
        } else if (key === 'sensors') {
            out[key] = (Array.isArray(t.sensors) ? t.sensors : []).slice(0, 12).map(r => {
                const o = { label: str(r && r.label, 40) };
                for (const k of ['humidity', 'temp']) {
                    const v = str(r && r[k], 300).trim();
                    if (v) {
                        o[k] = v;
                    }
                }
                return o;
            }).filter(r => r.humidity || r.temp);
        } else if (key === 'windMin' || key === 'lockTime' || key === 'warnMin') {
            if (Number.isFinite(Number(t[key]))) {
                out[key] = clamp(Number(t[key]), 0, key === 'lockTime' ? 86400 : key === 'warnMin' ? 10080 : 1000);
            }
        } else if (SELECTS[key]) {
            out[key] = SELECTS[key].includes(t[key]) ? t[key] : SELECTS[key][0];
        } else if (key === 'decimals' || key === 'step') {
            out[key] = clamp(num(t[key], key === 'step' ? 0.5 : 1), 0, key === 'step' ? 100 : 6);
        } else if (key === 'min' || key === 'max') {
            if (Number.isFinite(Number(t[key]))) {
                out[key] = clamp(Number(t[key]), -100, 1000);
            }
        } else if (key === 'carSrc') {
            out[key] = str(t[key], 300).trim();
        } else if (key === 'robotSrc') {
            out[key] = str(t[key], 300).trim();
        } else if (key === 'texts' || key === 'runAt' || key === 'cal') {
            out[key] = str(t[key], 800).trim();
        } else if (key === 'mapUrl') {
            // http(s) URL or web:/path (= web adapter on the same host)
            const u = str(t[key], 500).trim();
            out[key] = /^(https?:\/\/|web:\/)[^\s"'<>]*$/.test(u) ? u : '';
        } else if (key === 'mapImg') {
            out[key] = /^[\w.-]+$/.test(String(t[key])) ? String(t[key]) : '';
        } else if (key === 'outputs') {
            out[key] = (Array.isArray(t.outputs) ? t.outputs : []).map(x => str(x, 300).trim()).filter(Boolean).slice(0, 9);
        } else if (key === 'stageMap') {
            out[key] = str(t[key], 200).replace(/[^\d,; ]/g, '').trim();
        } else if (key === 'stageNames' || key === 'aqStages') {
            out[key] = str(t[key], 300).trim();
        } else if (key === 'minTemp') {
            if (Number.isFinite(Number(String(t[key]).replace(',', '.')))) {
                out[key] = clamp(Number(String(t[key]).replace(',', '.')), -30, 30);
            }
        } else if (key === 'aqBase' || key === 'boostStage') {
            if (Number.isFinite(Number(t[key]))) {
                out[key] = clamp(Math.round(Number(t[key])), 0, 9);
            }
        } else if (key === 'aqHyst') {
            if (Number.isFinite(Number(t[key]))) {
                out[key] = clamp(Number(t[key]), 0, 100000);
            }
        } else if (key === 'boostMin') {
            if (Number.isFinite(Number(t[key])) && Number(t[key]) > 0) {
                out[key] = clamp(Math.round(Number(t[key])), 1, 720);
            }
        } else if (key === 'also') {
            out[key] = [...new Set((Array.isArray(t.also) ? t.also : []).map(x => str(x, 300).trim()).filter(Boolean))].slice(0, 20);
        } else if (key === 'pushTime') {
            if (Number.isFinite(Number(t[key])) && Number(t[key]) > 0) {
                out[key] = clamp(Number(t[key]), 0.1, 10);
            }
        } else if (key === 'onDelay' || key === 'offDelay' || key === 'autoOff') {
            if (Number.isFinite(Number(t[key])) && Number(t[key]) > 0) {
                out[key] = clamp(Number(t[key]), 0, key === 'autoOff' ? 1440 : 86400);
            }
        } else if (key === 'segRooms') {
            // robot rooms [{label, state (switch), floor}] (roborock floors.<map>.<room>, filled on saving)
            // dreame: `map` = map id, written to segMap (active map) before the start
            out[key] = (Array.isArray(t.segRooms) ? t.segRooms : []).slice(0, 60).map(r => {
                const o = { label: str(r && r.label, 40), state: str(r && r.state, 300).trim(), floor: str(r && r.floor, 40) };
                if (r && r.map !== undefined && r.map !== '') {
                    o.map = str(r.map, 20);
                }
                return o;
            }).filter(r => r.state);
        } else if (key === 'zones') {
            // robot stay-out zones [{label, state}] (switch, filled on saving)
            out[key] = (Array.isArray(t.zones) ? t.zones : []).slice(0, 20).map(z => ({ label: str(z && z.label, 40), state: str(z && z.state, 300).trim() })).filter(z => z.state);
        } else if (key === 'areas' && type === 'robot') {
            out[key] = (Array.isArray(t.areas) ? t.areas : []).slice(0, 20).map(a => ({ label: str(a && a.label, 40), id: str(a && a.id, 40) })).filter(a => a.id !== '');
        } else if (key === 'colors') {
            out[key] = str(t[key], 800).trim();
        } else if (key === 'fxTime') {
            if (Number.isFinite(Number(t[key])) && Number(t[key]) > 0) {
                out[key] = clamp(Math.round(Number(t[key])), 10, 3600);
            }
        } else if (key === 'autoClose') {
            if (Number.isFinite(Number(t[key])) && Number(t[key]) > 0) {
                out[key] = clamp(Math.round(Number(t[key])), 1, 240);
            }
        } else if (key === 'alarmDelayMin') {
            // empty = with the blinds (delayMin); 0 = at once
            if (t[key] !== '' && t[key] !== null && t[key] !== undefined && Number.isFinite(Number(t[key]))) {
                out[key] = clamp(Math.round(Number(t[key])), 0, 60);
            }
        } else if (key === 'delayMin') {
            if (Number.isFinite(Number(t[key]))) {
                out[key] = clamp(Math.round(Number(t[key])), 0, 60);
            }
        } else if (key === 'lights' || key === 'lightTiles' || key === 'blindTiles') {
            out[key] = (Array.isArray(t[key]) ? t[key] : []).map(x => ident(x, '')).filter(Boolean).slice(0, 100);
        } else if (key === 'extra') {
            out[key] = (Array.isArray(t.extra) ? t.extra : []).slice(0, 40).map(e => ({
                label: str(e && e.label, 40),
                state: str(e && e.state, 300).trim(),
                value: str(e && e.value, 40).trim(),
                group: ['light', 'blind'].includes(e && e.group) ? e.group : 'other',
            })).filter(e => e.state);
        } else if (key === 'ref') {
            out[key] = /^[\w-]{1,40}\/[\w-]{1,40}$/.test(String(t[key])) ? String(t[key]) : '';
        } else if (key === 'alarmOff' || key === 'alarmArm' || key === 'carTile') {
            out[key] = ident(t[key], '');
        } else if (key === 'sources') {
            out[key] = (Array.isArray(t.sources) ? t.sources : []).slice(0, 6).map(x => {
                // webcal:// is the same as https://
                const url = str(x && x.url, 1000).trim().replace(/^webcal:\/\//i, 'https://');
                return { label: str(x && x.label, 40), url: /^https?:\/\/[^\s"'<>]+$/i.test(url) ? url : '' };
            }).filter(x => x.url);
        } else if (key === 'hours') {
            out[key] = RANGES.includes(Number(t[key])) ? Number(t[key]) : 24;
        } else if (key === 'history') {
            if (HIST_INSTANCE.test(String(t[key]))) {
                out[key] = String(t[key]);
            }
        } else if (key === 'yMin' || key === 'yMax') {
            if (Number.isFinite(Number(t[key]))) {
                out[key] = clamp(Number(t[key]), -1e9, 1e9);
            }
        } else if (key === 'lat' || key === 'lon') {
            const v = Number(String(t[key]).replace(',', '.'));
            if (Number.isFinite(v) && Math.abs(v) <= (key === 'lat' ? 90 : 180)) {
                out[key] = Math.round(v * 10000) / 10000;
            }
        } else if (key === 'wxDays') {
            if (Number.isFinite(Number(t[key])) && Number(t[key]) > 0) {
                out[key] = clamp(Math.round(Number(t[key])), 2, 7);
            }
        } else if (key === 'place') {
            out[key] = str(t[key], 60).trim();
        } else if (key === 'wasteDays') {
            if (Number.isFinite(Number(t[key])) && Number(t[key]) > 0) {
                out[key] = clamp(Math.round(Number(t[key])), 1, 60);
            }
        } else if (key === 'hide') {
            out[key] = str(t[key], 200).trim();
        } else if (key === 'notifyTime') {
            const m = /^(\d{1,2}):(\d{2})$/.exec(String(t[key] || '').trim());
            if (m && Number(m[1]) < 24 && Number(m[2]) < 60) {
                out[key] = m[1].padStart(2, '0') + ':' + m[2];
            }
        } else if (key === 'heatMode') {
            out[key] = str(t[key], 20).trim();
        } else if (key === 'target') {
            out[key] = ident(t[key], '');
        } else if (key === 'rows') {
            out[key] = (Array.isArray(t.rows) ? t.rows : []).slice(0, 8).map(r => {
                const row = { label: str(r && r.label, 40), state: str(r && r.state, 300).trim(), unit: str(r && r.unit, 20) };
                if (r && r.decimals !== undefined && r.decimals !== '' && r.decimals !== null) {
                    row.decimals = clamp(num(r.decimals, 1), 0, 6);
                }
                return row;
            });
        } else if (key === 'devices') {
            out[key] = (Array.isArray(t.devices) ? t.devices : []).slice(0, 16).map(d => {
                const o = {
                    label: str(d && d.label, 40),
                    icon: ident(d && d.icon, ''),
                    kind: d && d.kind === 'state' ? 'state' : 'power',
                    state: str(d && d.state, 300).trim(),
                };
                const rem = str(d && d.remain, 300).trim();
                if (rem) {
                    o.remain = rem;
                }
                if (o.kind === 'power') {
                    o.onW = clamp(num(d && d.onW, 10), 1, 100000);
                    o.offMin = clamp(num(d && d.offMin, 3), 0, 120);
                } else {
                    o.runAt = str(d && d.runAt, 200).trim();
                    o.doneAt = str(d && d.doneAt, 200).trim();
                }
                return o;
            }).filter(d => d.state);
        } else if (key === 'channels') {
            // ways for this tile's messages; not set = all that are set up
            if (t[key] && typeof t[key] === 'object') {
                out[key] = { app: Boolean(t[key].app), telegram: Boolean(t[key].telegram), whatsapp: Boolean(t[key].whatsapp) };
            }
        } else if (key === 'alarmAreas') {
            // indexes of the alarm tile's areas (0 = its own fields); empty = all
            out[key] = [...new Set((Array.isArray(t[key]) ? t[key] : []).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 12))];
        } else if (key === 'doneHours') {
            if (Number.isFinite(Number(t[key]))) {
                out[key] = clamp(Number(t[key]), 0, 168);
            }
        } else if (key === 'windows') {
            out[key] = (Array.isArray(t.windows) ? t.windows : []).slice(0, 60).map(w => ({
                label: str(w && w.label, 40),
                ...(str(w && w.group, 40).trim() ? { group: str(w && w.group, 40).trim() } : {}),
                state: str(w && w.state, 300).trim(),
                tilt: str(w && w.tilt, 300).trim(),
                invert: Boolean(w && w.invert),
                invert2: Boolean(w && w.invert2),
                // tilt: contact 1 = open, contact 2 = tilted (tilt wins); both: one contact open = tilted, both = open;
                // table: own status per combination (map = 4 letters z/t/o for 1+2 closed, 1 open, 2 open, both open)
                logic: ['both', 'table'].includes(w && w.logic) ? w.logic : 'tilt',
                map: /^[zto]{4}$/.test(String((w && w.map) || '')) ? w.map : 'ztoo',
            }));
        } else if (key === 'entries') {
            // [{label, state (w), status (r, switch/blind), stop (w, blind), sendMode (switch), value (button)}]
            out[key] = (Array.isArray(t.entries) ? t.entries : []).slice(0, 30).map(e => {
                e = e && typeof e === 'object' ? e : {};
                const o = { label: str(e.label, 40), state: str(e.state, 300).trim() };
                if (type !== 'button' && str(e.status, 300).trim()) {
                    o.status = str(e.status, 300).trim();
                }
                if (type === 'blind' && str(e.stop, 300).trim()) {
                    o.stop = str(e.stop, 300).trim();
                }
                if (type === 'switch' && SELECTS.sendMode.includes(e.sendMode) && e.sendMode) {
                    o.sendMode = e.sendMode;
                }
                if (type === 'button' && e.value !== undefined && e.value !== null && String(e.value) !== '') {
                    o.value = typeof e.value === 'number' || typeof e.value === 'boolean' ? e.value : str(e.value, 200);
                }
                return o;
            }).filter(e => e.state);
        } else if (key === 'circuits') {
            out[key] = (Array.isArray(t.circuits) ? t.circuits : []).slice(0, 12).map(c => {
                const o = { label: str(c && c.label, 40) };
                if (c && str(c.modes, 300).trim()) {
                    o.modes = str(c.modes, 300).trim();
                }
                for (const k of Object.keys(TYPES.thermostat.states)) {
                    const id = str(c && c[k], 300).trim();
                    if (id) {
                        o[k] = id;
                    }
                }
                return o;
            });
        } else if (key === 'rooms') {
            out[key] = (Array.isArray(t.rooms) ? t.rooms : []).slice(0, 12).map(r => {
                const o = { label: str(r && r.label, 40) };
                for (const k of Object.keys(TYPES.radio.states)) {
                    const v = str(r && r[k], 300).trim();
                    if (v) {
                        o[k] = v;
                    }
                }
                fillRadio(o);
                return o;
            }).filter(r => r.station);
        } else if (key === 'radioSrc') {
            // sonos-radio instance: all its rooms are filled in on saving (main fillRadioRooms)
            out[key] = /^sonos-radio\.\d+$/.test(String(t[key])) ? String(t[key]) : '';
        } else if (key === 'panel') {
            out[key] = /^fc20-cerberus-bacnet\.\d+$/.test(String(t[key])) ? String(t[key]) : '';
        } else if (key === 'fireSrc') {
            // channel of one detector / sounder of the FC20
            const v = String(t[key] || '').trim();
            out[key] = /^fc20-cerberus-bacnet\.\d+\.objects\.[\w-]+\.[\w-]+$/.test(v) ? v : '';
        } else if (key === 'detectors' && type === 'fire') {
            const list = cleanFireDetectors(t.detectors);
            if (list.length) {
                out[key] = list;
            }
        } else if (key === 'detectors') {
            const list = cleanDetectors(t.detectors);
            if (list.length) {
                out[key] = list;
            }
        } else if (key === 'areas') {
            out[key] = (Array.isArray(t.areas) ? t.areas : []).slice(0, 12).map(a => {
                const o = { label: str(a && a.label, 40) };
                for (const k of [...Object.keys(TYPES.alarm.states), 'area', 'valueOff', 'valueArm', 'valueHome']) {
                    const v = str(a && a[k], 300).trim();
                    if (v) {
                        o[k] = v;
                    }
                }
                fillAlarm(o, a || {});
                if (a && Array.isArray(a.detectors) && a.detectors.length) {
                    o.detectors = cleanDetectors(a.detectors);
                }
                return o;
            }).filter(a => a.status || a.command);
        } else if (key === 'iconOpen' || key === 'iconTilt' || key === 'iconClosed') {
            if (ICONS.includes(t[key]) || WIN_ICONS.includes(t[key])) {
                out[key] = t[key];
            }
        } else if (key === 'wordOpen' || key === 'wordTilt' || key === 'wordClosed' || key === 'wordAll') {
            out[key] = str(t[key], 40).trim();
        } else if (key === 'circLabel' || key === 'entryLabel' || key === 'warnText' || key === 'areaLabel' || key === 'roomLabel') {
            out[key] = str(t[key], 40);
        } else if (key === 'charger') {
            out[key] = /^versicharge\.\d+$/.test(String(t[key])) ? String(t[key]) : '';
        } else if (key === 'instance') {
            out[key] = /^energie\.\d+$/.test(String(t[key])) ? String(t[key]) : '';
        } else if (key === 'show') {
            out[key] = ['stats', 'today', 'chart', 'bill'].includes(t[key]) ? t[key] : 'flow';
        } else if (key === 'map') {
            out[key] = /^[zto]{4}$/.test(String(t[key])) ? t[key] : 'ztoo';
        } else if (key === 'highlight') {
            out[key] = ['none', 'on', 'off'].includes(t[key]) ? t[key] : 'none';
        } else {
            out[key] = str(t[key], key === 'url' ? 1000 : 300);
        }
    }
    if (type === 'camera') {
        // livecam's AI detection: boxes of the camera (data point exists from livecam 0.5.1 on)
        if (out.detect && /^livecam\.\d+\.cameras\.[\w-]+$/.test(out.camera || '')) {
            out.detectBoxes = `${out.camera}.detect.boxes`;
        } else {
            delete out.detectBoxes;
            delete out.detectLog;
            delete out.detectWhen;
            delete out.detectAlarm;
        }
    }
    return out;
}

/**
 * Area of an alarm adapter: nox_alarmzentrale.N.areas.M / spc-edp.N.areas.M, also mirrored by ioBroker.bruecke from another
 * site (bruecke.0.<site>.spc-edp.0.areas.M). Returns {area, inst (with the mirror prefix), nr, spc, site} or null.
 */
function alarmArea(value) {
    const area = String(value || '').trim();
    const m = /^((?:[a-z][\w-]*\.\d+\.[^.]+\.)?([a-z][\w-]*)\.\d+)\.areas\.(\d+)$/.exec(area);
    if (!m) {
        return null;
    }
    const site = /^bruecke\.\d+\.([^.]+)\./.exec(area);
    return { area, inst: m[1], nr: Number(m[3]), spc: m[2] === 'spc-edp', site: site && m[2] !== 'bruecke' ? site[1] : '' };
}

/**
 * Alarm tile with an area of the NOX adapter (nox_alarmzentrale.N.areas.M) or of the SPC adapter (spc-edp.N.areas.M), also
 * mirrored from another site: its data points and values for empty fields.
 */
function fillAlarm(out, t) {
    const a = alarmArea(t.area);
    if (!a) {
        return;
    }
    const { area, spc } = a;
    out.area = area;
    // SPC: mode 0 unset, 1 part set A, 2 part set B, 3 full set; no own error state per area
    const map = spc
        ? [['status', 'mode'], ['command', 'setMode'], ['alarm', 'triggered'], ['ready', 'ready'], ['openText', 'openInputs'], ['alarmText', 'alarmInputs']]
        : [['status', 'state'], ['command', 'setState'], ['alarm', 'alarm'], ['error', 'error'], ['ready', 'ready'], ['openText', 'openInputs'], ['alarmText', 'alarmInputs']];
    for (const [key, sub] of map) {
        if (!out[key]) {
            out[key] = `${area}.${sub}`;
        }
    }
    // NOX: acknowledge all alarms (button control.ackAll of the same instance)
    if (!spc && !out.ack) {
        out.ack = `${a.inst}.control.ackAll`;
    }
    const values = spc ? { valueOff: '0', valueArm: '3', valueHome: '1' } : { valueOff: '1', valueArm: '5' };
    for (const [k, v] of Object.entries(values)) {
        if (!str(t[k], 40)) {
            out[k] = v;
        }
    }
}

/** Radio room: the station data point of a sonos-radio room gives the others (only empty fields are filled). */
function fillRadio(out) {
    const m = /^([a-z][\w-]*\.\d+\.rooms\.[^.]+)\.station$/.exec(String(out.station || ''));
    if (!m) {
        return;
    }
    for (const k of ['playing', 'volume', 'title', 'group', 'online']) {
        if (!out[k]) {
            out[k] = `${m[1]}.${k}`;
        }
    }
}

/** detectors of an alarm area: label, open (read), deact (switch off/on, written only with `control`) */
function cleanDetectors(list) {
    return (Array.isArray(list) ? list : []).slice(0, 300).map(d => ({
        label: str(d && d.label, 60),
        open: str(d && d.open, 300).trim(),
        deact: str(d && d.deact, 300).trim(),
    })).filter(d => d.open || d.deact);
}

/** FC20 detectors: name, state text, alarm / fault / switched off, mode (written to switch it off / on) */
function cleanFireDetectors(list) {
    return (Array.isArray(list) ? list : []).slice(0, 500).map(d => {
        const o = { label: str(d && d.label, 60) };
        for (const k of ['state', 'alarm', 'fault', 'off', 'mode']) {
            const v = str(d && d[k], 300).trim();
            if (v) {
                o[k] = v;
            }
        }
        return o;
    }).filter(d => d.state || d.alarm || d.mode);
}

/** `panel` = fc20-cerberus-bacnet.N fills the empty fields with its summary / panel states */
function fillFire(out, t) {
    const inst = /^fc20-cerberus-bacnet\.\d+$/.test(String(t.panel || '')) ? String(t.panel) : '';
    if (!inst) {
        return;
    }
    const map = {
        alarm: 'summary.alarm', alarmText: 'summary.alarmList', preAlarm: 'summary.preAlarm', fault: 'summary.fault', faultText: 'summary.faultList',
        disabled: 'summary.disabled', disabledText: 'summary.disabledList', lastMsg: 'summary.lastMessage', connection: 'info.connection',
        reset: 'panel.reset', silence: 'panel.silence',
    };
    for (const [k, rel] of Object.entries(map)) {
        // empty, or still from another FC20 instance
        if (!out[k] || (/^fc20-cerberus-bacnet\.\d+\./.test(out[k]) && !out[k].startsWith(`${inst}.`))) {
            out[k] = `${inst}.${rel}`;
        }
    }
}

/** writable data points of a fire tile: reset, silence, detector modes - only with `control` */
function fireWrites(t) {
    if (!t.control) {
        return [];
    }
    return [t.reset, t.silence, ...(t.detectors || []).map(d => d.mode)].filter(Boolean);
}

/** writable data point of a single detector: its mode, only with `control` */
function fireDetWrites(t) {
    return t.control && t.mode ? [t.mode] : [];
}

/** writable data points of an alarm tile: nothing without `control` (display only) */
function alarmWrites(t) {
    if (!t.control) {
        return [];
    }
    const parts = [t, ...(t.areas || [])];
    return [t.ack, ...parts.map(a => a.command), ...parts.flatMap(a => (a.detectors || []).map(d => d.deact))].filter(Boolean);
}

/**
 * Commands of a PIN protected tile that need no PIN: alarm tile with "pinArmFree" = arming (valueArm / valueHome) and switching
 * a detector on again; disarming, switching off and acknowledging keep the PIN. -> Map data point -> Set of values (as text).
 */
function pinFreeValues(t) {
    const out = new Map();
    if (t.type !== 'alarm' || !t.pinArmFree || !t.control) {
        return out;
    }
    const add = (id, v) => id && v !== undefined && v !== '' && out.set(id, new Set([...(out.get(id) || []), String(v)]));
    for (const a of [t, ...(t.areas || [])]) {
        const off = String(a.valueOff === undefined ? '' : a.valueOff);
        for (const v of [a.valueArm, a.valueHome]) {
            if (v !== undefined && String(v) !== '' && String(v) !== off) {
                add(a.command, v);
            }
        }
        for (const d of a.detectors || []) {
            add(d.deact, false);
        }
    }
    return out;
}

/** Data points a tile writes (for the PIN check). */
function tileWriteIds(t) {
    const ids = new Set();
    if (t.type === 'alarm') {
        return [...new Set(alarmWrites(t))];
    }
    if (t.type === 'fire') {
        return [...new Set(fireWrites(t))];
    }
    if (t.type === 'firedet') {
        return fireDetWrites(t);
    }
    if (t.type === 'vent') {
        // the PIN of a ventilation tile protects its contacts (commands go through the adapter)
        return [...new Set(t.outputs || [])];
    }
    for (const [key, mode] of Object.entries(TYPES[t.type].states)) {
        if (mode === 'w' && t[key] && !(t.fixedSet && key === 'state')) {
            ids.add(t[key]);
        }
    }
    for (const c of t.circuits || []) {
        for (const [key, mode] of Object.entries(TYPES.thermostat.states)) {
            if (mode === 'w' && c[key] && !(t.fixedSet && key === 'state')) {
                ids.add(c[key]);
            }
        }
    }
    for (const e of t.entries || []) {
        [e.state, e.stop].filter(Boolean).forEach(id => ids.add(id));
    }
    for (const a of t.areas || []) {
        if (a.command) {
            ids.add(a.command);
        }
    }
    for (const z of t.type === 'robot' ? [...(t.zones || []), ...(t.segRooms || [])] : []) {
        ids.add(z.state);
    }
    for (const r of t.rooms || []) {
        for (const k of ['station', 'playing', 'volume']) {
            if (r[k]) {
                ids.add(r[k]);
            }
        }
    }
    return [...ids];
}

/** Wallbox tile: data points of the chosen instances, for fields left empty (or still pointing to another instance). */
function fillWallbox(out, t) {
    const charger = /^versicharge\.\d+$/.test(String(t.charger || '')) ? t.charger : '';
    const energie = /^energie\.\d+$/.test(String(t.instance || '')) ? t.instance : '';
    const fill = (key, inst, re, sub) => {
        if (inst && (!out[key] || re.test(out[key]))) {
            out[key] = `${inst}.${sub}`;
        }
    };
    const vc = /^versicharge\.\d+\./;
    fill('state', charger, vc, 'power.total');
    fill('status', charger, vc, 'status.text');
    fill('plugged', charger, vc, 'status.plugged');
    fill('energy', charger, vc, 'energy.session');
    fill('current', charger, vc, 'control.current');
    const en = /^energie\.\d+\.wallbox\./;
    fill('mode', energie, en, 'wallbox.mode');
    fill('ctrl', energie, en, 'wallbox.status');
}

/** robot: the fields of a known adapter's device (dreame, husqvarna-automower) where empty or of the same device. */
function fillRobot(out, t) {
    const tpl = RobotLogic.template(t.robotSrc, t.robotKind);
    if (!tpl) {
        return;
    }
    const adapter = `${tpl.prefix.split('.')[0]}.`;
    for (const [k, id] of Object.entries(tpl.fields)) {
        // empty, or a data point of the same adapter (another device / instance): take the template's
        if (!out[k] || out[k].startsWith(adapter)) {
            out[k] = id;
        }
    }
    // 0.52.0 saved "keine" for every new tile (select default): a template map without an address yet was never chosen
    if (t.mapMode === 'none' && !t.mapUrl && tpl.options.mapUrl) {
        t.mapMode = '';
    }
    for (const [k, v] of Object.entries(tpl.options)) {
        if (t[k] === undefined || t[k] === '') {
            t[k] = v;
        }
    }
}

/** Where a push rule goes; older layouts had via: 'all' | 'app' | 'telegram'. */
function channels(r) {
    if (r.channels && typeof r.channels === 'object') {
        return { app: Boolean(r.channels.app), telegram: Boolean(r.channels.telegram), whatsapp: Boolean(r.channels.whatsapp) };
    }
    return { app: r.via !== 'telegram', telegram: r.via !== 'app', whatsapp: !r.via || r.via === 'all' };
}

/** Validate a layout from the editor. */
function cleanLayout(l) {
    l = l && typeof l === 'object' ? l : {};
    const pages = (Array.isArray(l.pages) ? l.pages : []).slice(0, 50).map((p, i) => {
        const type = p && ['plan', 'list'].includes(p.type) ? p.type : 'tiles';
        const seen = new Set();
        const tiles = (Array.isArray(p && p.tiles) ? p.tiles : []).slice(0, 300).map((t, j) => {
            const tile = cleanTile(t || {}, j, type === 'plan');
            while (seen.has(tile.id)) {
                tile.id += 'x';
            }
            seen.add(tile.id);
            return tile;
        });
        return {
            id: ident(p && p.id, `p${i + 1}`),
            name: str(p && p.name, 40) || `Seite ${i + 1}`,
            icon: ICONS.includes(p && p.icon) ? p.icon : 'home',
            type,
            image: type === 'plan' && /^[\w.-]+$/.test(String(p.image || '')) ? String(p.image) : '',
            // floor plan: size of the symbols (xs, s, m, l)
            ...(type === 'plan' ? { markerSize: ['xs', 's', 'l'].includes(p.markerSize) ? p.markerSize : 'm' } : {}),
            // not in the page bar (e.g. a floor plan only used in "Grundriss" tiles)
            ...(p.hidden ? { hidden: true } : {}),
            // tile page with a free grid: tiles at gx/gy, empty cells allowed
            ...(type === 'tiles' && p.free ? { free: true, cols: clamp(Math.round(num(p.cols, 6)), 3, 12) } : {}),
            // page scaled to the screen (tiles, list, plan): laid out at designW px, then zoomed (width) or fitted (screen)
            ...(['width', 'screen'].includes(p.fit) ? { fit: p.fit, designW: clamp(Math.round(num(p.designW, 1280)), 320, 4000) } : {}),
            // own tile order on the phone (tile pages): moving tiles there does not touch the big screens
            ...(type === 'tiles' && Array.isArray(p.phoneOrder) && p.phoneOrder.length
                ? { phoneOrder: [...new Set(p.phoneOrder.map(String))].filter(id => tiles.some(t => t.id === id)) }
                : {}),
            // own tile order in SmartView Lite (/lite, old iPads), every page type
            ...(Array.isArray(p.liteOrder) && p.liteOrder.length
                ? { liteOrder: [...new Set(p.liteOrder.map(String))].filter(id => tiles.some(t => t.id === id)) }
                : {}),
            tiles,
        };
    });
    const ring = l.ring || {};
    const tg = l.telegram || {};
    const wa = l.whatsapp || {};
    const side = l.side || {};
    const pageIds = new Set(pages.map(p => p.id));
    const sideList = v => (Array.isArray(v) ? v : []).map(String).filter(id => pageIds.has(id)).slice(0, 10);
    return {
        title: str(l.title, 40) || 'SmartView',
        theme: ['dark', 'light', 'auto'].includes(l.theme) ? l.theme : 'dark',
        showDate: Boolean(l.showDate),
        // tile labels above the tiles instead of inside (tile option labelPos overrides)
        labelOut: Boolean(l.labelOut),
        hideNav: Boolean(l.hideNav),
        header: (Array.isArray(l.header) ? l.header : []).slice(0, 8).map(h => {
            const o = { label: str(h && h.label, 30), state: str(h && h.state, 300).trim(), unit: str(h && h.unit, 10) };
            if (h && h.decimals !== undefined && h.decimals !== '' && h.decimals !== null && Number.isFinite(Number(h.decimals))) {
                o.decimals = clamp(Number(h.decimals), 0, 3);
            }
            return o;
        }).filter(h => h.state),
        side: { enabled: Boolean(side.enabled), top: sideList(side.top), bottom: sideList(side.bottom) },
        pages,
        ring: {
            state: str(ring.state, 300).trim(),
            camera: str(ring.camera, 300).trim(),
            door: str(ring.door, 300).trim(),
            intercom: /^livecam\.\d+$/.test(String(ring.intercom || '')) ? String(ring.intercom) : '',
            dndFrom: /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(ring.dndFrom || '')) ? String(ring.dndFrom) : '',
            dndTo: /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(ring.dndTo || '')) ? String(ring.dndTo) : '',
            // while do not disturb is on: no doorbell messages via Telegram / WhatsApp either
            dndQuiet: Boolean(ring.dndQuiet),
        },
        push: (Array.isArray(l.push) ? l.push : []).slice(0, 100).map((r, i) => ({
            id: ident(r && r.id, `r${i + 1}`),
            enabled: !r || r.enabled !== false,
            state: str(r && r.state, 300).trim(),
            cond: ['true', 'false', 'eq', 'ne', 'gt', 'lt', 'change'].includes(r && r.cond) ? r.cond : 'true',
            value: str(r && r.value, 100),
            // only when the condition holds this long (minutes, 0 = at once)
            delay: r && r.cond !== 'change' ? clamp(num(r.delay, 0), 0, 1440) : 0,
            // optional second condition ("und zusätzlich")
            and:
                r && r.and && str(r.and.state, 300).trim()
                    ? { state: str(r.and.state, 300).trim(), cond: ['true', 'false', 'eq', 'ne', 'gt', 'lt'].includes(r.and.cond) ? r.and.cond : 'true', value: str(r.and.value, 100) }
                    : null,
            title: str(r && r.title, 80),
            text: str(r && r.text, 300),
            page: str(r && r.page, 40),
            channels: channels(r || {}),
        })),
        // list "Meldungen": keep the sent messages this many days
        pushKeep: clamp(num(l.pushKeep, 7), 1, 90),
        // brightness sensor (weather station) for the time switches: "wird dunkel / hell", "nur wenn dunkel"
        twilight: (() => {
            const tw = l.twilight && typeof l.twilight === 'object' ? l.twilight : {};
            const dark = clamp(num(tw.dark, 20), 0, 100000);
            const o = { state: str(tw.state, 300).trim(), dark, bright: Math.max(dark, clamp(num(tw.bright, 50), 0, 100000)), delay: clamp(num(tw.delay, 5), 0, 60) };
            if (tw.invert) {
                o.invert = true; // on/off sensor: true = bright
            }
            return o;
        })(),
        telegram: {
            instance: /^telegram\.\d+$/.test(String(tg.instance || '')) ? String(tg.instance) : '',
            users: str(tg.users, 200).trim(),
            ring: Boolean(tg.ring),
        },
        whatsapp: {
            instance: /^whatsapp-cmb\.\d+$/.test(String(wa.instance || '')) ? String(wa.instance) : '',
            phone: str(wa.phone, 40).replace(/[^\d+]/g, ''),
            ring: Boolean(wa.ring),
        },
    };
}

/** Data points the page reads, and the ones it may write. */
function stateIds(layout) {
    const read = new Set();
    const write = new Set();
    for (const p of layout.pages) {
        for (const t of p.tiles) {
            for (const [key, mode] of Object.entries(TYPES[t.type].states)) {
                if (t[key]) {
                    read.add(t[key]);
                    // alarm / fire tile: commands only with the tick "Schalten erlauben"; heating set point "nur anzeigen"
                    if (mode === 'w' && t.type !== 'alarm' && t.type !== 'fire' && t.type !== 'firedet' && !(t.fixedSet && key === 'state')) {
                        write.add(t[key]);
                    }
                }
            }
            if (t.type === 'firedet') {
                fireDetWrites(t).forEach(id => write.add(id));
            }
            if (t.type === 'fire') {
                for (const d of t.detectors || []) {
                    for (const id of [d.state, d.alarm, d.fault, d.off, d.mode]) {
                        if (id) {
                            read.add(id);
                        }
                    }
                }
                fireWrites(t).forEach(id => write.add(id));
            }
            if (t.type === 'alarm') {
                for (const d of [t, ...(t.areas || [])].flatMap(a => a.detectors || [])) {
                    for (const id of [d.open, d.deact]) {
                        if (id) {
                            read.add(id);
                        }
                    }
                }
                alarmWrites(t).forEach(id => write.add(id));
            }
            // ventilation contacts: shown, written only by the adapter (lib/ventctl.js)
            for (const id of t.type === 'vent' ? t.outputs || [] : []) {
                read.add(id);
            }
            // more entries (central functions, scenes): state / stop written, status read
            for (const e of t.entries || []) {
                [e.state, e.stop, e.status].filter(Boolean).forEach(id => read.add(id));
                [e.state, e.stop].filter(Boolean).forEach(id => write.add(id));
            }
            // more heating circuits: same read/write rules as the tile's own fields
            for (const c of t.circuits || []) {
                for (const [key, mode] of Object.entries(TYPES.thermostat.states)) {
                    if (c[key]) {
                        read.add(c[key]);
                        if (mode === 'w' && !(t.fixedSet && key === 'state')) {
                            write.add(c[key]);
                        }
                    }
                }
            }
            // robot stay-out zones: switches
            for (const z of t.type === 'robot' ? [...(t.zones || []), ...(t.segRooms || [])] : []) {
                read.add(z.state);
                write.add(z.state);
            }
            // rooms of a dehumidifier / air conditioner: read only
            for (const r of t.sensors || []) {
                for (const id of [r.humidity, r.temp]) {
                    if (id) {
                        read.add(id);
                    }
                }
            }
            // more radio rooms: same read/write rules as the tile's own fields
            for (const r of t.rooms || []) {
                for (const [key, mode] of Object.entries(TYPES.radio.states)) {
                    if (r[key]) {
                        read.add(r[key]);
                        if (mode === 'w') {
                            write.add(r[key]);
                        }
                    }
                }
            }
            // more alarm areas: read like the tile's own fields (writes: alarmWrites above)
            for (const a of t.areas || []) {
                for (const key of Object.keys(TYPES.alarm.states)) {
                    if (a[key]) {
                        read.add(a[key]);
                    }
                }
            }
            for (const r of t.rows || []) {
                if (r.state) {
                    read.add(r.state);
                }
            }
            for (const d of t.devices || []) {
                for (const id of [d.state, d.remain]) {
                    if (id) {
                        read.add(id);
                    }
                }
            }
            for (const w of t.windows || []) {
                for (const id of [w.state, w.tilt]) {
                    if (id) {
                        read.add(id);
                    }
                }
            }
        }
    }
    if (layout.ring.state) {
        read.add(layout.ring.state);
    }
    for (const h of layout.header || []) {
        read.add(h.state);
    }
    if (layout.twilight && layout.twilight.state) {
        read.add(layout.twilight.state);
    }
    if (layout.ring.door) {
        write.add(layout.ring.door);
    }
    return { read: [...read], write: [...write] };
}

/** Cameras (livecam channel ids) used by the layout. */
function cameraIds(layout) {
    const ids = new Set();
    for (const p of layout.pages) {
        for (const t of p.tiles) {
            if (t.type === 'camera' && t.camera) {
                ids.add(t.camera);
            }
        }
    }
    if (layout.ring.camera) {
        ids.add(layout.ring.camera);
    }
    return [...ids];
}

function defaultLayout() {
    return cleanLayout({
        title: 'SmartView',
        pages: [
            {
                id: 'start',
                name: 'Start',
                icon: 'home',
                tiles: [{ id: 'hint', type: 'heading', label: 'Oben rechts ✎ antippen, um Seiten und Kacheln einzurichten' }],
            },
        ],
    });
}

class LayoutStore {
    constructor(dir) {
        this.dir = dir;
        this.file = path.join(dir, 'layout.json');
        this.filesDir = path.join(dir, 'files');
        fs.mkdirSync(this.filesDir, { recursive: true });
        try {
            this.layout = cleanLayout(JSON.parse(fs.readFileSync(this.file, 'utf8')));
        } catch {
            this.layout = defaultLayout();
        }
    }

    save(data) {
        this.layout = cleanLayout(data);
        fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.layout, null, 1));
        fs.renameSync(this.file + '.tmp', this.file);
        return this.layout;
    }

    /** Store an uploaded image (floor plan); returns the file name. */
    saveFile(name, data) {
        const ext = (path.extname(String(name)).toLowerCase().match(/^\.(png|jpe?g|svg|webp|gif)$/) || [])[0];
        if (!ext) {
            throw new Error('Nur Bilder (PNG, JPG, SVG, WebP, GIF) sind erlaubt');
        }
        const base = path.basename(String(name), path.extname(String(name))).replace(/[^\w-]+/g, '_').slice(0, 40) || 'bild';
        const file = `${base}-${Date.now().toString(36)}${ext}`;
        fs.writeFileSync(path.join(this.filesDir, file), data);
        return file;
    }

    filePath(name) {
        return /^[\w.-]+$/.test(name) ? path.join(this.filesDir, name) : null;
    }
}

module.exports = { alarmArea, TYPES, ICONS, LAYERS, cleanLayout, stateIds, tileWriteIds, pinFreeValues, cameraIds, defaultLayout, LayoutStore };
