'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../www/ventlogic');
const { VentCtl } = require('../lib/ventctl');
const { cleanLayout, stateIds, tileWriteIds } = require('../lib/layout');
const { cleanTimer } = require('../lib/timers');

const wait = ms => new Promise(r => setTimeout(r, ms));
const OUT = ['knx.0.lft.k1', 'knx.0.lft.k2', 'knx.0.lft.k3'];

test('vent logic: stages -> contacts (cumulative default, own map), actual stage, names', () => {
    const t = { outputs: OUT };
    assert.deepEqual(V.stages(t).map(s => s.on), [[0], [0, 1], [0, 1, 2]]);
    assert.deepEqual(V.pattern(t, 2), [true, true, false]);
    assert.deepEqual(V.pattern(t, 0), [false, false, false]);
    const vals = { [OUT[0]]: true, [OUT[1]]: 1, [OUT[2]]: false };
    assert.equal(V.actual(t, id => vals[id]), 2);
    vals[OUT[0]] = false;
    assert.equal(V.actual(t, id => vals[id]), -1, 'contact 2 alone fits no stage');
    vals[OUT[1]] = false;
    assert.equal(V.actual(t, id => vals[id]), 0);
    assert.equal(V.actual(t, () => undefined), null);
    // one contact per stage, names
    const own = { outputs: OUT, stageMap: '1;2;3', stageNames: 'Klein;Normal' };
    assert.deepEqual(V.pattern(own, 2), [false, true, false]);
    assert.equal(V.stageLabel(own, 2), 'Normal');
    assert.equal(V.stageLabel(own, 3), 'Stufe 3');
    assert.equal(V.stageLabel(own, 0), 'Aus');
    // contacts that do not exist are dropped
    assert.deepEqual(V.stages({ outputs: OUT.slice(0, 2), stageMap: '1;1,2;1,2,3,4' }).map(s => s.on), [[0], [0, 1], [0, 1]]);
});

test('vent logic: heating register lock (outside temperature OR pump), safe without readings, hysteresis', () => {
    const t = { outputs: OUT, temp: 'w.temp', pump: 'h.pump', minTemp: 5 };
    const v = { 'w.temp': 3, 'h.pump': false };
    const get = id => v[id];
    assert.equal(V.lock(t, get).allowed, false);
    assert.match(V.lock(t, get).reason, /zu kalt \(3 °C, ab 5 °C\), Heizungspumpe aus/);
    v['h.pump'] = true;
    assert.equal(V.lock(t, get).allowed, true, 'pump runs');
    v['h.pump'] = 0;
    v['w.temp'] = 5.2;
    assert.equal(V.lock(t, get).allowed, true);
    assert.equal(V.lock(t, get, true).allowed, false, 'once locked: free again at 5.5 °C');
    v['w.temp'] = 5.5;
    assert.equal(V.lock(t, get, true).allowed, true);
    // no readings at all: off
    assert.equal(V.lock(t, () => undefined).allowed, false);
    assert.match(V.lock(t, () => undefined).reason, /keine Außentemperatur, Heizungspumpe unbekannt/);
    // pump as power / inverted
    assert.equal(V.lock({ pump: 'p' }, () => '12,5').allowed, true);
    assert.equal(V.lock({ pump: 'p', pumpInvert: true }, () => true).allowed, false);
    // no sensor = no lock; default minTemp 5
    assert.equal(V.lock({ outputs: OUT }, get).allowed, true);
    assert.equal(V.lock({ temp: 'x' }, () => 4.9).allowed, false);
});

test('vent logic: air quality automatic with base and hysteresis', () => {
    const t = { outputs: OUT, aq: 'co2', aqStages: '800=2;1200=3' };
    assert.equal(V.autoStage(t, 600), 1);
    assert.equal(V.autoStage(t, 850), 2);
    assert.equal(V.autoStage(t, 1300), 3);
    assert.equal(V.autoStage(t, 1180, 3), 3, 'stays until below 1150');
    assert.equal(V.autoStage(t, 1140, 3), 2);
    assert.equal(V.autoStage(t, 760, 2), 2);
    assert.equal(V.autoStage(t, 740, 2), 1);
    assert.equal(V.autoStage({ ...t, aqBase: 0 }, 500), 0);
    assert.equal(V.autoStage(t, 'kaputt'), 1);
    assert.deepEqual(V.wanted(t, { mode: 'auto' }, 900, 0), { stage: 2, why: 'auto' });
    assert.deepEqual(V.wanted(t, { mode: 'manual', stage: 1, boostUntil: 10 }, 900, 5), { stage: 3, why: 'boost' });
    assert.deepEqual(V.wanted({ ...t, boostStage: 2 }, { mode: 'off', boostUntil: 10 }, 0, 5), { stage: 2, why: 'boost' });
    assert.deepEqual(V.wanted(t, { mode: 'manual', stage: 2, boostUntil: 10 }, 0, 20), { stage: 2, why: 'manual' });
});

test('layout: vent tile - contacts read only for the page, PIN covers them, timer entries', () => {
    const l = cleanLayout({ pages: [{ id: 'h', name: 'Haus', tiles: [{ id: 'v', type: 'vent', label: 'Lüftung', outputs: [...OUT, ''], temp: 'w.temp', pump: 'h.pump', aq: 'co2', minTemp: '-2,5', stageMap: '1;1,2;1,2,3x', aqStages: '800=2', boostMin: 20, pumpInvert: 1 }] }] });
    const t = l.pages[0].tiles[0];
    assert.deepEqual(t.outputs, OUT);
    assert.equal(t.minTemp, -2.5);
    assert.equal(t.stageMap, '1;1,2;1,2,3');
    assert.equal(t.pumpInvert, true);
    const { read, write } = stateIds(l);
    for (const id of [...OUT, 'w.temp', 'h.pump', 'co2']) {
        assert.ok(read.includes(id), id);
    }
    assert.ok(!OUT.some(id => write.includes(id)), 'the page never writes the contacts itself');
    assert.deepEqual(tileWriteIds(t), OUT);
    const tm = cleanTimer({ entries: [{ action: 'stage', value: 2, time: '07:00' }, { action: 'auto' }, { action: 'level', value: 5 }] }, 'vent');
    assert.deepEqual(tm.entries.map(e => [e.action, e.value]), [['stage', 2], ['auto', undefined], ['stage', 5]]);
});

function rig(tile, values = {}, opt = {}) {
    const vals = { ...values };
    const writes = [];
    const logs = [];
    let status = null;
    const ctl = new VentCtl(
        {
            value: id => vals[id],
            write: async (id, v) => {
                writes.push([id, v]);
                vals[id] = v;
            },
            log: { info: m => logs.push(m), warn: m => logs.push(m), debug() {} },
            changed: s => (status = s),
            save() {},
        },
        { gapMs: 5, echoMs: 50, autoHoldMs: 100, tickMs: 1000, settleMs: 40, lockQuietMs: 150, ...opt },
    );
    ctl.update([{ key: 'h/v', tile }]);
    return { ctl, vals, writes, logs, status: () => status, set: (id, v, own) => { vals[id] = v; ctl.onState(id, { val: v, from: own ? 'me' : 'knx' }, own); } };
}

test('ventilation control: stages, off before on, lock switches off and back, mode kept', async t => {
    const tile = { id: 'v', type: 'vent', label: 'Lüftung', outputs: OUT, temp: 'w.temp', pump: 'h.pump', minTemp: 5 };
    const r = rig(tile, { [OUT[0]]: false, [OUT[1]]: false, [OUT[2]]: false, 'w.temp': 10, 'h.pump': false });
    t.after(() => r.ctl.stop());
    assert.equal(r.status()['h/v'].mode, 'off');
    r.ctl.command('h/v', 'stage', 3);
    await wait(30);
    assert.deepEqual(r.writes, [[OUT[0], true], [OUT[1], true], [OUT[2], true]]);
    r.writes.length = 0;
    r.ctl.command('h/v', 'stage', 1);
    await wait(30);
    assert.deepEqual(r.writes, [[OUT[1], false], [OUT[2], false]]);
    // cold and pump off: everything off, stage 1 is kept
    r.writes.length = 0;
    await wait(60);
    r.set('w.temp', 2);
    await wait(30);
    assert.deepEqual(r.writes, [[OUT[0], false]]);
    assert.equal(r.status()['h/v'].stage, 1);
    assert.match(r.status()['h/v'].reason, /zu kalt/);
    // pump starts: back to stage 1
    r.writes.length = 0;
    r.set('h.pump', true);
    await wait(30);
    assert.deepEqual(r.writes, [[OUT[0], true]]);
    assert.equal(r.status()['h/v'].reason, '');
    // a stage command while locked is remembered, nothing switches
    r.set('h.pump', false);
    await wait(30);
    r.writes.length = 0;
    r.ctl.command('h/v', 'stage', 2);
    await wait(30);
    assert.deepEqual(r.writes, []);
    assert.equal(r.status()['h/v'].stage, 2);
    // switched on by hand (KNX) while locked: off again
    await wait(60);
    r.set(OUT[0], true);
    await wait(30);
    assert.deepEqual(r.writes, [[OUT[0], false]]);
});

test('ventilation control: stage switched elsewhere is taken over, own echo is not, wrong pattern corrected', async t => {
    const tile = { id: 'v', type: 'vent', label: 'Lüftung', outputs: OUT };
    const r = rig(tile, { [OUT[0]]: true, [OUT[1]]: true, [OUT[2]]: false });
    t.after(() => r.ctl.stop());
    // first start: takes the stage the contacts show
    assert.equal(r.status()['h/v'].mode, 'manual');
    assert.equal(r.status()['h/v'].stage, 2);
    assert.deepEqual(r.writes, []);
    r.ctl.command('h/v', 'stage', 3);
    await wait(10);
    // actuator feedback right after our write (not "own"): no takeover
    r.set(OUT[2], true);
    assert.equal(r.status()['h/v'].stage, 3);
    await wait(80);
    // KNX button switches contact 3 off -> stage 2 by hand
    r.writes.length = 0;
    r.set(OUT[2], false);
    await wait(70);
    assert.equal(r.status()['h/v'].stage, 2);
    assert.deepEqual(r.writes, []);
    // contact 1 off alone: no stage -> after a moment back to stage 2
    r.set(OUT[0], false);
    await wait(10);
    assert.deepEqual(r.writes, []);
    await wait(60);
    assert.deepEqual(r.writes, [[OUT[0], true]]);
    await wait(80);
    // central off, contact by contact: first an in-between pattern, then all off -> mode off, nothing written
    r.writes.length = 0;
    r.set(OUT[0], false);
    await wait(10);
    r.set(OUT[1], false);
    await wait(60);
    assert.equal(r.status()['h/v'].mode, 'off');
    assert.deepEqual(r.writes, []);
});

test('ventilation control: automatic by air quality (hold time), boost ends by itself', async t => {
    const tile = { id: 'v', type: 'vent', label: 'Lüftung', outputs: OUT, aq: 'co2', aqStages: '800=2;1200=3', boostMin: 0.002 };
    const r = rig(tile, { [OUT[0]]: false, [OUT[1]]: false, [OUT[2]]: false, co2: 600 });
    t.after(() => r.ctl.stop());
    r.ctl.command('h/v', 'auto');
    await wait(20);
    assert.deepEqual(r.writes, [[OUT[0], true]]);
    r.writes.length = 0;
    await wait(120);
    r.set('co2', 1300);
    await wait(20);
    assert.deepEqual(r.writes, [[OUT[1], true], [OUT[2], true]]);
    // falls at once: held for autoHoldMs
    r.writes.length = 0;
    r.set('co2', 700);
    await wait(20);
    assert.deepEqual(r.writes, []);
    await wait(120);
    r.ctl.tick();
    await wait(20);
    assert.deepEqual(r.writes, [[OUT[1], false], [OUT[2], false]]);
    // boost: highest stage, after it the automatic again
    r.writes.length = 0;
    r.ctl.command('h/v', 'boost');
    await wait(20);
    assert.equal(r.status()['h/v'].boostUntil > 0, true);
    assert.deepEqual(r.writes, [[OUT[1], true], [OUT[2], true]]);
    await wait(150);
    r.writes.length = 0;
    r.ctl.tick();
    await wait(20);
    assert.equal(r.status()['h/v'].boostUntil, 0);
    assert.equal(r.status()['h/v'].mode, 'auto');
    assert.deepEqual(r.writes, [[OUT[1], false], [OUT[2], false]]);
    assert.throws(() => r.ctl.command('h/v', 'stage', 7), /Unbekannte Stufe/);
});

test('ventilation control: defrosting - contacts switched off from elsewhere just before "pump off" do not end the schedule', async t => {
    const tile = { id: 'v', type: 'vent', label: 'Lüftung', outputs: OUT, temp: 'w.temp', pump: 'h.pump', minTemp: 5 };
    const r = rig(tile, { [OUT[0]]: false, [OUT[1]]: false, [OUT[2]]: false, 'w.temp': -2, 'h.pump': true });
    t.after(() => r.ctl.stop());
    r.ctl.command('h/v', 'stage', 2);
    await wait(80);
    // an old KNX logic / the unit switches the contacts off, the pump-off message comes 20 ms later
    r.writes.length = 0;
    r.set(OUT[1], false);
    r.set(OUT[0], false);
    await wait(20);
    r.set('h.pump', false);
    await wait(100);
    assert.equal(r.status()['h/v'].mode, 'manual');
    assert.equal(r.status()['h/v'].stage, 2);
    // pump on again: stage 2 comes back
    r.set('h.pump', true);
    await wait(30);
    assert.deepEqual(r.writes, [[OUT[0], true], [OUT[1], true]]);
    // the KNX side switches off again right after the release (old logic still running): restored, not taken over
    r.writes.length = 0;
    await wait(60);
    r.set(OUT[0], false);
    r.set(OUT[1], false);
    await wait(70);
    assert.equal(r.status()['h/v'].stage, 2);
    assert.deepEqual(r.writes, [[OUT[0], true], [OUT[1], true]]);
});

test('ventilation control: option "nicht übernehmen" always restores its own stage', async t => {
    const r = rig({ id: 'v', type: 'vent', outputs: OUT, ignoreExt: true }, { [OUT[0]]: true, [OUT[1]]: false, [OUT[2]]: false });
    t.after(() => r.ctl.stop());
    await wait(80);
    r.set(OUT[0], false);
    await wait(70);
    assert.equal(r.status()['h/v'].stage, 1);
    assert.deepEqual(r.writes, [[OUT[0], true]]);
});
