'use strict';

/*
 * Time switches for switch, dimmer and blind tiles. Stored in timers.json separate from the layout,
 * so they can be changed in the app without edit mode:
 *   { "<pageId>/<tileId>": { enabled, entries: [{ id, enabled, days: [1..7] (1 = Monday),
 *       at: 'time'|'sunrise'|'sunset', time: 'HH:MM', offset: minutes, action, value }] } }
 * action: switch / climate 'on'|'off'; dimmer 'on'|'off'|'level'; blind 'up'|'down'|'position' (value = % open); button 'press'; gate 'open'|'close'; vent 'stage' (value = stage)|'off'|'auto'|'boost'.
 * targets: tiles with several entries (switch / blind / button): which ones (0 = the tile's own data point, n = entries[n-1];
 * empty = all).
 * at 'dark' / 'bright': when the brightness sensor of the layout (`twilight` {state, dark, bright, delay, invert}; lx or an on/off
 * dusk value) stays below `dark`
 * / above `bright` lx for `delay` minutes (without a usable sensor value: like sunset / sunrise). onlyDark / onlyBright: a time / sun
 * entry only switches while it is dark / bright. season {from, to} ('DD.MM', over new year allowed): the timer only runs then.
 * The scheduler runs in the adapter (switches without any browser open). An entry fires once per
 * day when its time has come (up to 5 min late, e.g. after a busy moment); times that already
 * passed when the adapter starts are not caught up.
 */

const fs = require('node:fs');
const path = require('node:path');
const { sunTimes } = require('./sun');

const ACTIONS = { switch: ['on', 'off'], climate: ['on', 'off'], dimmer: ['on', 'off', 'level'], blind: ['up', 'down', 'position'], button: ['press'], gate: ['open', 'close'], vent: ['stage', 'off', 'auto', 'boost'] };
const LATE = 5 * 60000;

function cleanEntry(e, i, type) {
    e = e && typeof e === 'object' ? e : {};
    const days = [...new Set((Array.isArray(e.days) ? e.days : []).map(Number).filter(d => d >= 1 && d <= 7))].sort();
    const at = ['time', 'sunrise', 'sunset', 'dark', 'bright'].includes(e.at) ? e.at : 'time';
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(e.time || ''));
    const time = m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : '07:00';
    const actions = ACTIONS[type] || ACTIONS.switch;
    const action = actions.includes(e.action) ? e.action : actions[0];
    const out = {
        id: /^[\w-]{1,20}$/.test(String(e.id || '')) ? String(e.id) : `e${i + 1}`,
        enabled: e.enabled !== false,
        days: days.length ? days : [1, 2, 3, 4, 5, 6, 7],
        at,
        time,
        offset: Math.max(-240, Math.min(240, Math.round(Number(e.offset) || 0))),
        action,
    };
    if (action === 'stage') {
        out.value = Math.max(1, Math.min(9, Math.round(Number(e.value)) || 1));
    }
    if (action === 'level' || action === 'position') {
        out.value = Math.max(0, Math.min(100, Math.round(Number(e.value)))) || 0;
    }
    if (at !== 'dark' && at !== 'bright') {
        if (e.onlyDark && !e.onlyBright) {
            out.onlyDark = true;
        } else if (e.onlyBright && !e.onlyDark) {
            out.onlyBright = true;
        }
    }
    const targets = [...new Set((Array.isArray(e.targets) ? e.targets : []).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 30))].sort((a, b) => a - b);
    if (targets.length) {
        out.targets = targets;
    }
    return out;
}

function cleanTimer(t, type) {
    t = t && typeof t === 'object' ? t : {};
    const seen = new Set();
    const entries = (Array.isArray(t.entries) ? t.entries : []).slice(0, 20).map((e, i) => {
        const c = cleanEntry(e, i, type);
        while (seen.has(c.id)) {
            c.id += 'x';
        }
        seen.add(c.id);
        return c;
    });
    const out = { enabled: t.enabled !== false, entries };
    const season = t.season && typeof t.season === 'object' ? t.season : null;
    if (season && dayOfYear(season.from) && dayOfYear(season.to)) {
        out.season = { from: normDay(season.from), to: normDay(season.to) };
    }
    return out;
}

/** "1.12." / "01.12" -> "01.12" ('' when invalid) */
function normDay(text) {
    const m = /^\s*(\d{1,2})\.(\d{1,2})\.?\s*$/.exec(String(text || ''));
    if (!m || Number(m[1]) < 1 || Number(m[1]) > 31 || Number(m[2]) < 1 || Number(m[2]) > 12) {
        return '';
    }
    return `${m[1].padStart(2, '0')}.${m[2].padStart(2, '0')}`;
}

/** comparable month*100 + day, 0 when invalid */
function dayOfYear(text) {
    const n = normDay(text);
    return n ? Number(n.slice(3)) * 100 + Number(n.slice(0, 2)) : 0;
}

/** inside the season (from..to inclusive, may run over new year); no season = always */
function inSeason(season, ms) {
    if (!season) {
        return true;
    }
    const d = new Date(ms);
    const v = (d.getMonth() + 1) * 100 + d.getDate();
    const a = dayOfYear(season.from);
    const b = dayOfYear(season.to);
    return a <= b ? v >= a && v <= b : v >= a || v <= b;
}

/** Weekday 1 (Monday) .. 7 (Sunday) */
function weekday(ms) {
    return ((new Date(ms).getDay() + 6) % 7) + 1;
}

class Timers {
    /**
     * @param {object} o
     * @param {string} o.dir instance data directory
     * @param {(key: string) => object|null} o.tile tile for "page/tile" (null when deleted)
     * @param {(tile: object, action: string, value: number, key: string, entry: object) => Promise} o.fire
     * @param {{latitude: number, longitude: number}|null} o.location
     */
    constructor({ dir, tile, fire, location = null, log, now = () => Date.now(), twilight = () => null, light = () => null }) {
        this.file = path.join(dir, 'timers.json');
        this.twilight = twilight; // -> layout.twilight {state, dark, bright, delay}
        this.light = light; // id -> {val, ts}
        this.dark = null; // confirmed: {dark, since}
        this.cand = null; // {dark, since} waiting for the delay
        this.tile = tile;
        this.fire = fire;
        this.location = location;
        this.log = log;
        this.now = now;
        this.fired = new Map(); // "key/entry" -> trigger time already handled
        try {
            this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {};
        } catch {
            this.data = {};
        }
        this._markPast();
    }

    _write() {
        fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.data, null, 1));
        fs.renameSync(`${this.file}.tmp`, this.file);
    }

    /** Save the timer of one tile (from the app); pinSig: saved with the PIN of a protected tile (lib/pin.js pinSig) */
    set(key, timer, pinSig = '') {
        const tile = this.tile(key);
        if (!tile || !ACTIONS[tile.type]) {
            throw new Error('Zeitschaltuhr nur für Schalter, Dimmer, Rollläden, Tasten und Tore');
        }
        const clean = cleanTimer(timer, tile.type);
        if (pinSig) {
            clean.pinSig = pinSig;
        }
        if (clean.entries.length) {
            this.data[key] = clean;
        } else {
            delete this.data[key];
        }
        this._write();
        this._markPast(key);
        return clean;
    }

    /** Trigger time of an entry on the day of `dayMs` (null without location for sun times). */
    timeOn(entry, dayMs) {
        const d = new Date(dayMs);
        if (entry.at === 'time') {
            const [h, m] = entry.time.split(':').map(Number);
            d.setHours(h, m, 0, 0);
            return d.getTime();
        }
        if ((entry.at === 'dark' || entry.at === 'bright') && this.luxNow() !== null) {
            return null; // switched by the brightness sensor (events), no fixed time
        }
        if (!this.location) {
            return null;
        }
        const sun = sunTimes(dayMs, this.location.latitude, this.location.longitude);
        const base = entry.at === 'sunrise' || entry.at === 'bright' ? sun.rise : sun.set;
        // whole minutes, so the app shows the same time that is switched
        return Math.round((base + entry.offset * 60000) / 60000) * 60000;
    }

    /** Next trigger time of an entry (within 8 days) or null. */
    next(entry, from = this.now(), season = null) {
        for (let i = 0; i < 400; i++) {
            if (i > 8 && !season) {
                break;
            }
            const day = new Date(from);
            day.setHours(12, 0, 0, 0);
            day.setDate(day.getDate() + i);
            const t = this.timeOn(entry, day.getTime());
            if (t !== null && t > from && entry.days.includes(weekday(t)) && inSeason(season, t)) {
                return t;
            }
        }
        return null;
    }

    /** Times that are already over today count as done (no catching up after a restart or a change). */
    _markPast(onlyKey) {
        const now = this.now();
        for (const [key, timer] of Object.entries(this.data)) {
            if (onlyKey && key !== onlyKey) {
                continue;
            }
            for (const e of timer.entries) {
                const t = this.timeOn(e, now);
                if (t !== null && t <= now) {
                    this.fired.set(`${key}/${e.id}`, t);
                }
            }
        }
    }

    /**
     * brightness in lx from the sensor, null when not set up / no number / older than 2 h.
     * Weather stations with an on/off dusk value (true = dusk; `invert`: true = bright) give -1 (dark) or 1e9 (bright),
     * so the same thresholds work; such a value is never "too old" (it is only written when it changes).
     */
    luxNow() {
        const tw = this.twilight();
        const st = tw && tw.state ? this.light(tw.state) : null;
        if (!st || st.val === null || st.val === undefined || st.val === '') {
            return null;
        }
        const flag = typeof st.val === 'boolean' ? st.val : /^(true|false|on|off|ein|aus)$/i.test(String(st.val)) ? /^(true|on|ein)$/i.test(String(st.val)) : null;
        if (flag !== null) {
            return flag !== Boolean(tw.invert) ? -1 : 1e9;
        }
        const v = Number(st.val);
        if (!Number.isFinite(v) || (st.ts && this.now() - st.ts > 2 * 3600000)) {
            return null;
        }
        return v;
    }

    /** the sensor is an on/off value (not lx) */
    sensorIsFlag() {
        const tw = this.twilight();
        const st = tw && tw.state ? this.light(tw.state) : null;
        return Boolean(st) && (typeof st.val === 'boolean' || /^(true|false|on|off|ein|aus)$/i.test(String(st.val)));
    }

    /** dark now? brightness sensor (hysteresis + delay) or, without it, the sun; null = unknown */
    _darkState(now) {
        const tw = this.twilight();
        const lux = this.luxNow();
        if (lux === null) {
            if (!this.location) {
                return null;
            }
            const sun = sunTimes(now, this.location.latitude, this.location.longitude);
            return now < sun.rise || now >= sun.set;
        }
        const want = lux < tw.dark ? true : lux > tw.bright ? false : this.dark ? this.dark.dark : lux < (tw.dark + tw.bright) / 2;
        if (!this.dark) {
            this.dark = { dark: want, since: now }; // at start: as it is, no switching
            return want;
        }
        if (want === this.dark.dark) {
            this.cand = null;
        } else if (!this.cand || this.cand.dark !== want) {
            this.cand = { dark: want, since: now };
        }
        if (this.cand && now - this.cand.since >= (tw.delay || 0) * 60000) {
            this.dark = { dark: want, since: now };
            this.cand = null;
            this.log.info(`Zeitschaltuhr: es wird ${want ? 'dunkel' : 'hell'}${this.sensorIsFlag() ? ' (Dämmerungs-Signal)' : ` (${lux} lx)`}`);
            return { flip: want };
        }
        return this.dark.dark;
    }

    /** for the app: {dark, lux, source} */
    twilightNow() {
        const lux = this.luxNow();
        const tw = this.twilight();
        let d;
        if (lux === null) {
            d = this._darkStateQuiet();
        } else if (this.dark) {
            d = this.dark.dark;
        } else {
            d = lux < tw.dark ? true : lux > tw.bright ? false : lux < (tw.dark + tw.bright) / 2;
        }
        return { dark: d, lux, source: lux === null ? (this.location ? 'sun' : '') : this.sensorIsFlag() ? 'flag' : 'lux' };
    }

    _darkStateQuiet() {
        if (!this.location) {
            return null;
        }
        const now = this.now();
        const sun = sunTimes(now, this.location.latitude, this.location.longitude);
        return now < sun.rise || now >= sun.set;
    }

    _fire(tile, key, e) {
        Promise.resolve(this.fire(tile, e.action, e.value, key, e)).catch(err => this.log.warn(`Timer ${key}: ${err.message}`));
    }

    /** Called every few seconds: fire what is due. */
    tick() {
        const now = this.now();
        const ds = this._darkState(now);
        const flip = ds && typeof ds === 'object' ? ds.flip : undefined;
        const darkNow = flip !== undefined ? flip : ds;
        if (flip !== undefined) {
            const today = new Date(now).toDateString();
            for (const [key, timer] of Object.entries(this.data)) {
                const tile = timer.enabled && inSeason(timer.season, now) ? this.tile(key) : null;
                if (!tile) {
                    continue;
                }
                for (const e of timer.entries) {
                    const id = `${key}/${e.id}`;
                    if (e.enabled && e.at === (flip ? 'dark' : 'bright') && e.days.includes(weekday(now)) && this.fired.get(id) !== today) {
                        this.fired.set(id, today); // once per day, even if clouds come and go
                        this._fire(tile, key, e);
                    }
                }
            }
        }
        for (const [key, timer] of Object.entries(this.data)) {
            if (!timer.enabled) {
                continue;
            }
            const tile = this.tile(key);
            if (!tile || !inSeason(timer.season, now)) {
                continue;
            }
            for (const e of timer.entries) {
                if (!e.enabled) {
                    continue;
                }
                const t = this.timeOn(e, now);
                const id = `${key}/${e.id}`;
                if (t === null || t > now || now - t > LATE || this.fired.get(id) === t || !e.days.includes(weekday(t))) {
                    continue;
                }
                this.fired.set(id, t);
                if ((e.onlyDark && darkNow === false) || (e.onlyBright && darkNow === true)) {
                    this.log.debug(`Timer ${key}: ${e.time || e.at} übersprungen - es ist ${darkNow ? 'dunkel' : 'hell'}`);
                    continue;
                }
                this._fire(tile, key, e);
            }
        }
    }

    /** All timers with the next trigger time per entry, for the app. */
    list() {
        const out = {};
        for (const [key, timer] of Object.entries(this.data)) {
            out[key] = { ...timer, entries: timer.entries.map(e => ({ ...e, next: this.next(e, this.now(), timer.season) })) };
        }
        return out;
    }

    sunToday() {
        if (!this.location) {
            return null;
        }
        return sunTimes(this.now(), this.location.latitude, this.location.longitude);
    }

    start(intervalMs = 15000) {
        this.timer = setInterval(() => this.tick(), intervalMs);
    }

    stop() {
        clearInterval(this.timer);
    }
}

module.exports = { Timers, cleanTimer, weekday, inSeason, normDay, ACTIONS };
