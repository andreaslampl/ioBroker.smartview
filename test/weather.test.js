'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../www/weatherlogic');
const { fakeForecast } = require('./fake-weather');

test('weather: request URL, codes, compact answer, day names in the place\'s time', () => {
    const u = W.url(46.6249, 14.3050);
    assert.match(u, /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?latitude=46\.625&longitude=14\.305&/);
    assert.match(u, /timeformat=unixtime/);
    assert.match(u, /daily=weather_code,temperature_2m_max/);
    assert.deepEqual(W.code(0, 1), { text: 'Klar', icon: 'wx-clear', kind: 'clear' });
    assert.equal(W.code(0, 0).icon, 'wx-night');
    assert.equal(W.code(2, 0).icon, 'wx-partlynight');
    assert.equal(W.code(63, 0).icon, 'wx-rain', 'rain stays rain at night');
    assert.equal(W.code(96).text, 'Gewitter mit Hagel');
    assert.equal(W.code(1234).icon, 'wx-cloud', 'unknown code');

    // 2026-12-07 10:00 local (UTC+1)
    const now = Date.UTC(2026, 11, 7, 9, 0, 0);
    const d = W.compact(fakeForecast(now), now);
    assert.equal(d.offset, 3600);
    assert.equal(d.now.t, 3.4);
    assert.equal(d.now.feel, -0.6);
    assert.equal(d.now.wind, 12);
    assert.equal(d.days.length, 7);
    assert.equal(d.hours.length, 48, 'next 48 hours only');
    assert.ok(d.hours[0].ts >= now / 1000 - 3600);
    assert.equal(W.dayName(d.days[0], d, now), 'Heute');
    assert.equal(W.dayName(d.days[1], d, now), 'Morgen');
    assert.equal(W.dayName(d.days[2], d, now), 'Mi');
    assert.equal(W.dayName(d.days[2], d, now, true), 'Mittwoch');
    assert.equal(W.dateText(d.days[2].ts, d.offset), '9.12.');
    assert.equal(W.timeText(d.days[0].rise, d.offset), '07:32');
    assert.equal(W.nextHours(d, now, 24).length, 24);
    assert.equal(W.timeText(W.nextHours(d, now, 24)[0].ts, d.offset), '10:00');
    // after midnight (before the next fetch) yesterday is left out
    const tomorrow = now + 86400000;
    assert.equal(W.upcoming(d, tomorrow).length, 6);
    assert.equal(W.dayName(W.upcoming(d, tomorrow)[0], d, tomorrow), 'Heute');
    assert.equal(W.num(-0.04, 1), '0,0');
    assert.equal(W.num(3.44, 1), '3,4');
    assert.equal(W.num(-2.6), '-3');
    assert.equal(W.num(null), '–');
    assert.throws(() => W.compact({ error: true, reason: 'Latitude must be in range' }), /Open-Meteo: Latitude/);
});

test('weather: place search answer', () => {
    const p = W.places({ results: [
        { name: 'Klagenfurt am Wörthersee', latitude: 46.62472, longitude: 14.30528, admin1: 'Kärnten', admin2: 'Klagenfurt am Wörthersee', country_code: 'AT' },
        { name: 'Ohne', latitude: null, longitude: 1 },
    ] });
    assert.deepEqual(p, [{ name: 'Klagenfurt am Wörthersee', region: 'Klagenfurt am Wörthersee, Kärnten', country: 'AT', lat: 46.6247, lon: 14.3053 }]);
    assert.deepEqual(W.places({}), []);
    assert.match(W.geoUrl(' Klagenfurt '), /search\?name=Klagenfurt&count=8&language=de/);
});
