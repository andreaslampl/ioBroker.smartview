'use strict';

/*
 * Ventilation tiles (Lüftung) in the adapter, so the lock and the automatic work without an open page:
 *   - mode off | manual (stage) | auto (air quality), plus a temporary boost (Stoßlüften, `boostMin` minutes)
 *   - the lock (heating register: outside temperature >= minTemp or heating pump on) switches the contacts off and
 *     back on when allowed again; the chosen mode is kept
 *   - contacts are written only where they differ: first the ones going off, then (after `gapMs`) the ones going on
 *   - a stage switched from elsewhere (KNX button, ioBroker) is taken over as manual stage when the contacts show one
 *     (not within `echoMs` after an own write, then the actuator feedback still arrives); a pattern that fits no stage
 *     or anything on while locked is corrected
 * Changes from elsewhere are taken over only after `settleMs` (central functions switch contact by contact; the lock's reason may
 * arrive later), never within `lockQuietMs` around a lock change, never with the option `ignoreExt`.
 * Memory per tile {mode, stage, boostUntil, autoStage, autoAt} is saved by the adapter (vent.json).
 */
const V = require('../www/ventlogic');

class VentCtl {
    /**
     * @param {object} io {value(id), write(id, val) -> Promise, log, changed(status), save(mem)}
     * @param {object} [opt] {gapMs, echoMs, autoHoldMs, tickMs, now}
     */
    constructor(io, opt = {}) {
        this.io = io;
        this.gapMs = opt.gapMs === undefined ? 300 : opt.gapMs;
        this.echoMs = opt.echoMs === undefined ? 5000 : opt.echoMs;
        this.autoHoldMs = opt.autoHoldMs === undefined ? 120000 : opt.autoHoldMs;
        this.tickMs = opt.tickMs || 30000;
        this.settleMs = opt.settleMs === undefined ? 3000 : opt.settleMs;
        this.lockQuietMs = opt.lockQuietMs === undefined ? 30000 : opt.lockQuietMs;
        this.now = opt.now || (() => Date.now());
        this.tiles = new Map();
        this.mem = new Map();
        this.ids = new Map();
        this.last = '';
        this.timer = null;
    }

    /** saved memory {key: {...}} from vent.json */
    load(saved) {
        for (const [k, m] of Object.entries(saved || {})) {
            if (m && typeof m === 'object') {
                this.mem.set(k, { mode: ['off', 'manual', 'auto'].includes(m.mode) ? m.mode : 'off', stage: Number(m.stage) || 0, boostUntil: Number(m.boostUntil) || 0, autoStage: m.autoStage, autoAt: 0 });
            }
        }
    }

    /** ventilation tiles of the layout: [{key 'page/tile', tile}] */
    update(list) {
        this.tiles = new Map(list.filter(x => V.outputs(x.tile).length).map(x => [x.key, x.tile]));
        for (const key of [...this.mem.keys()]) {
            if (!this.tiles.has(key)) {
                this.mem.delete(key);
            }
        }
        this.ids = new Map();
        for (const [key, t] of this.tiles) {
            for (const id of [...V.outputs(t), t.temp, t.pump, t.aq].filter(Boolean)) {
                if (!this.ids.has(id)) {
                    this.ids.set(id, new Set());
                }
                this.ids.get(id).add(key);
            }
            if (!this.mem.has(key)) {
                // first start: take over what the contacts show
                const a = V.actual(t, id => this.io.value(id));
                this.mem.set(key, { mode: a > 0 ? 'manual' : 'off', stage: a > 0 ? a : 1, boostUntil: 0, autoStage: undefined, autoAt: 0 });
            }
            this.evaluate(key);
        }
        this._save();
        clearInterval(this.timer);
        this.timer = this.tiles.size ? setInterval(() => this.tick(), this.tickMs) : null;
        this._changed(true);
    }

    stop() {
        for (const m of this.mem.values()) {
            clearTimeout(m.settle);
        }
        clearInterval(this.timer);
        this.timer = null;
    }

    tick() {
        for (const key of this.tiles.keys()) {
            this.evaluate(key);
        }
        this._changed();
    }

    /** a data point of a ventilation tile changed */
    onState(id, state, own) {
        const keys = this.ids.get(id);
        if (!keys) {
            return;
        }
        for (const key of keys) {
            const t = this.tiles.get(key);
            const m = this.mem.get(key);
            if (V.outputs(t).includes(id) && !own && this.now() - (m.writeAt || 0) > this.echoMs) {
                if (V.lock(t, x => this.io.value(x), m.locked).allowed) {
                    // switched from elsewhere: look again after a moment - a central function switches contact by
                    // contact, and the reason may still be on its way (heating pump off during defrosting)
                    clearTimeout(m.settle);
                    m.settle = setTimeout(() => {
                        m.settle = null;
                        if (this.tiles.has(key)) {
                            this._takeOver(key, state);
                            this.evaluate(key);
                            this._changed();
                        }
                    }, this.settleMs);
                    continue;
                }
                clearTimeout(m.settle);
                m.settle = null;
            }
            if (!m.settle) {
                this.evaluate(key);
            }
        }
        this._changed();
    }

    /** a stage switched from elsewhere (KNX button, ioBroker) becomes the manual stage (boost / automatic end) */
    _takeOver(key, state) {
        const t = this.tiles.get(key);
        const m = this.mem.get(key);
        const a = V.actual(t, x => this.io.value(x));
        const want = this._target(key);
        // option "nicht übernehmen", or the lock changed just now (it explains the change): SmartView's stage stays
        if (t.ignoreExt || this.now() - (m.lockAt || 0) < this.lockQuietMs) {
            if (a !== null && a !== want.eff) {
                this.io.log.info(`Lüftung ${t.label || key}: Kontakte von außen verstellt (${a === -1 ? 'keine Stufe' : V.stageLabel(t, a)}) – SmartView stellt ${V.stageLabel(t, want.eff)} wieder her`);
            }
            return;
        }
        if (!want.lock.allowed) {
            return;
        }
        if (a !== null && a >= 0 && a !== want.eff && !(a > 0 && !want.lock.allowed)) {
            m.mode = a > 0 ? 'manual' : 'off';
            if (a > 0) {
                m.stage = a;
            }
            m.boostUntil = 0;
            this.io.log.info(`Lüftung ${t.label || key}: von außen auf ${V.stageLabel(t, a)} geschaltet${state && state.from ? ` (${state.from})` : ''}`);
            this._save();
        }
    }

    /** {stage wanted, eff (after the lock), why, lock} */
    _target(key) {
        const t = this.tiles.get(key);
        const m = this.mem.get(key);
        const now = this.now();
        const lock = V.lock(t, id => this.io.value(id), m.locked);
        const w = V.wanted(t, m, t.aq ? this.io.value(t.aq) : null, now);
        if (w.why === 'auto') {
            // automatic changes the stage at most every autoHoldMs (relays, noise)
            if (m.autoStage === undefined || m.autoStage === null) {
                m.autoStage = w.stage;
                m.autoAt = now;
            } else if (w.stage !== m.autoStage && now - (m.autoAt || 0) >= this.autoHoldMs) {
                m.autoStage = w.stage;
                m.autoAt = now;
            }
            w.stage = m.autoStage;
        }
        return { ...w, eff: lock.allowed ? w.stage : 0, lock };
    }

    /** compute and write the contacts that differ */
    evaluate(key) {
        const t = this.tiles.get(key);
        const m = this.mem.get(key);
        if (!t || !m) {
            return;
        }
        if (m.boostUntil && m.boostUntil <= this.now()) {
            m.boostUntil = 0;
            this.io.log.info(`Lüftung ${t.label || key}: Stoßlüften beendet`);
            this._save();
        }
        const tg = this._target(key);
        if (Boolean(m.locked) !== !tg.lock.allowed) {
            m.locked = !tg.lock.allowed;
            m.lockAt = this.now();
            this.io.log.info(`Lüftung ${t.label || key}: ${m.locked ? `gesperrt – ${tg.lock.reason}` : 'freigegeben'}`);
        }
        m.eff = tg.eff;
        m.why = tg.why;
        m.reason = tg.lock.allowed ? '' : tg.lock.reason;
        const outs = V.outputs(t);
        const want = V.pattern(t, tg.eff);
        const off = [];
        const on = [];
        outs.forEach((id, i) => {
            const cur = this.io.value(id);
            const isOn = cur === null || cur === undefined ? null : V.truthy(cur);
            // pending own write: do not send the same again
            if (m.sent && m.sent[id] === want[i] && this.now() - (m.writeAt || 0) < this.echoMs) {
                return;
            }
            if (isOn !== want[i]) {
                (want[i] ? on : off).push(id);
            }
        });
        if (!off.length && !on.length) {
            return;
        }
        m.writeAt = this.now();
        m.sent = Object.fromEntries(outs.map((id, i) => [id, want[i]]));
        const write = list => Promise.all(list.map(id => this.io.write(id, on.includes(id)).catch(err => this.io.log.warn(`Lüftung ${t.label || key}: ${id}: ${err.message}`))));
        this.io.log.info(`Lüftung ${t.label || key}: ${V.stageLabel(t, tg.eff)} – aus ${off.join(', ') || '-'}, ein ${on.join(', ') || '-'}`);
        write(off).then(() => {
            if (!on.length) {
                return;
            }
            return new Promise(r => setTimeout(r, off.length ? this.gapMs : 0)).then(() => {
                m.writeAt = this.now();
                return write(on);
            });
        });
    }

    /** command from the page or a time switch: off | stage n | auto | boost | boostoff */
    command(key, action, arg, source) {
        const t = this.tiles.get(key);
        const m = this.mem.get(key);
        if (!t || !m) {
            throw new Error('Unbekannte Lüftung');
        }
        const max = V.stages(t).length;
        if (action === 'off') {
            m.mode = 'off';
            m.boostUntil = 0;
        } else if (action === 'stage') {
            const n = Math.round(Number(arg));
            if (!(n >= 1 && n <= max)) {
                throw new Error('Unbekannte Stufe');
            }
            m.mode = 'manual';
            m.stage = n;
            m.boostUntil = 0;
        } else if (action === 'auto') {
            if (!t.aq) {
                throw new Error('Kein Luftqualitäts-Fühler eingestellt');
            }
            m.mode = 'auto';
            m.boostUntil = 0;
            m.autoStage = undefined;
        } else if (action === 'boost') {
            const min = Number(t.boostMin) > 0 ? Number(t.boostMin) : 30;
            m.boostUntil = this.now() + min * 60000;
        } else if (action === 'boostoff') {
            m.boostUntil = 0;
        } else {
            throw new Error('Unbekannter Befehl');
        }
        this.io.log.info(`Lüftung ${t.label || key}: ${action === 'stage' ? V.stageLabel(t, m.stage) : { off: 'Aus', auto: 'Automatik', boost: 'Stoßlüften', boostoff: 'Stoßlüften beendet' }[action]}${source ? ` (${source})` : ''}`);
        this._save();
        this.evaluate(key);
        this._changed(true);
    }

    /** for the page: {key: {mode, stage, eff, why, reason, boostUntil, auto}} */
    status() {
        const out = {};
        for (const [key, m] of this.mem) {
            if (this.tiles.has(key)) {
                out[key] = { mode: m.mode, stage: m.stage, eff: m.eff || 0, why: m.why || 'off', reason: m.reason || '', boostUntil: m.boostUntil || 0, auto: m.mode === 'auto' ? (m.autoStage ?? null) : null };
            }
        }
        return out;
    }

    _changed(force) {
        const s = this.status();
        const text = JSON.stringify(s);
        if (force || text !== this.last) {
            this.last = text;
            this.io.changed(s);
        }
    }

    _save() {
        if (this.io.save) {
            const out = {};
            for (const [k, m] of this.mem) {
                out[k] = { mode: m.mode, stage: m.stage, boostUntil: m.boostUntil || 0 };
            }
            this.io.save(out);
        }
    }
}

module.exports = { VentCtl };
