'use strict';

/*
 * Weather forecast from Open-Meteo (open-meteo.com, free, no key; data CC BY 4.0 - name the source). The adapter fetches
 * (main refreshWeather) and shrinks the answer with `compact()`, the page shows it. UMD like wastelogic.js.
 * Times are unix seconds; `offset` = the place's UTC offset in seconds, so day names / hours are those of the place.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.WeatherLogic = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    const API = 'https://api.open-meteo.com/v1/forecast';
    const GEO = 'https://geocoding-api.open-meteo.com/v1/search';
    const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
    const WEEKDAYS_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

    // WMO weather codes -> German text + symbol (icons.js wx-*)
    const CODES = {
        0: ['Klar', 'clear'],
        1: ['Überwiegend klar', 'clear'],
        2: ['Teilweise bewölkt', 'partly'],
        3: ['Bedeckt', 'cloud'],
        45: ['Nebel', 'fog'],
        48: ['Nebel mit Reif', 'fog'],
        51: ['Leichter Nieselregen', 'drizzle'],
        53: ['Nieselregen', 'drizzle'],
        55: ['Starker Nieselregen', 'drizzle'],
        56: ['Gefrierender Nieselregen', 'sleet'],
        57: ['Gefrierender Nieselregen', 'sleet'],
        61: ['Leichter Regen', 'rain'],
        63: ['Regen', 'rain'],
        65: ['Starker Regen', 'rain'],
        66: ['Gefrierender Regen', 'sleet'],
        67: ['Gefrierender Regen', 'sleet'],
        71: ['Leichter Schneefall', 'snow'],
        73: ['Schneefall', 'snow'],
        75: ['Starker Schneefall', 'snow'],
        77: ['Schneegriesel', 'snow'],
        80: ['Leichte Regenschauer', 'showers'],
        81: ['Regenschauer', 'showers'],
        82: ['Heftige Regenschauer', 'showers'],
        85: ['Schneeschauer', 'snow'],
        86: ['Starke Schneeschauer', 'snow'],
        95: ['Gewitter', 'thunder'],
        96: ['Gewitter mit Hagel', 'thunder'],
        99: ['Gewitter mit Hagel', 'thunder'],
    };

    /** {text, icon} of a WMO code; night turns clear / partly into the moon variants */
    function code(c, day) {
        const e = CODES[c] || ['', 'cloud'];
        let ic = e[1];
        if (day === 0 || day === false) {
            if (ic === 'clear') ic = 'night';
            else if (ic === 'partly') ic = 'partlynight';
        }
        return { text: e[0], icon: 'wx-' + ic, kind: e[1] };
    }

    function round(v, d) {
        if (typeof v !== 'number' || !Number.isFinite(v)) return null;
        const f = Math.pow(10, d || 0);
        return Math.round(v * f) / f;
    }

    /** request URL for a place */
    function url(lat, lon) {
        const q = [
            'latitude=' + Number(lat).toFixed(3),
            'longitude=' + Number(lon).toFixed(3),
            'timezone=auto',
            'timeformat=unixtime',
            'forecast_days=7',
            'wind_speed_unit=kmh',
            'current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m,wind_gusts_10m,precipitation',
            'hourly=temperature_2m,precipitation_probability,precipitation,weather_code,is_day',
            'daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,sunrise,sunset',
        ];
        return API + '?' + q.join('&');
    }

    function geoUrl(name) {
        return GEO + '?name=' + encodeURIComponent(String(name).trim()) + '&count=8&language=de&format=json';
    }

    /** geocoding answer -> [{name, region, country, lat, lon}] */
    function places(json) {
        return ((json && json.results) || []).map(r => ({
            name: String(r.name || ''),
            region: [r.admin2, r.admin1].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(', '),
            country: String(r.country_code || r.country || ''),
            lat: round(r.latitude, 4),
            lon: round(r.longitude, 4),
        })).filter(p => p.name && p.lat !== null && p.lon !== null);
    }

    /** Open-Meteo answer -> the small object the page needs (current, next 48 hours, 7 days) */
    function compact(json, now) {
        if (!json || !json.daily || !Array.isArray(json.daily.time)) {
            throw new Error(json && json.reason ? 'Open-Meteo: ' + json.reason : 'Unerwartete Antwort von Open-Meteo');
        }
        const nowS = Math.floor((now || Date.now()) / 1000);
        const c = json.current || {};
        const h = json.hourly || {};
        const d = json.daily;
        const hours = [];
        for (let i = 0; i < (h.time || []).length && hours.length < 48; i++) {
            if (h.time[i] < nowS - 3600) continue;
            hours.push({
                ts: h.time[i],
                t: round(h.temperature_2m && h.temperature_2m[i], 1),
                p: round(h.precipitation_probability && h.precipitation_probability[i], 0),
                mm: round(h.precipitation && h.precipitation[i], 1),
                code: h.weather_code ? h.weather_code[i] : null,
                day: h.is_day ? h.is_day[i] : 1,
            });
        }
        const days = d.time.map((ts, i) => ({
            ts,
            code: d.weather_code ? d.weather_code[i] : null,
            max: round(d.temperature_2m_max && d.temperature_2m_max[i], 1),
            min: round(d.temperature_2m_min && d.temperature_2m_min[i], 1),
            mm: round(d.precipitation_sum && d.precipitation_sum[i], 1),
            p: round(d.precipitation_probability_max && d.precipitation_probability_max[i], 0),
            wind: round(d.wind_speed_10m_max && d.wind_speed_10m_max[i], 0),
            gust: round(d.wind_gusts_10m_max && d.wind_gusts_10m_max[i], 0),
            rise: d.sunrise ? d.sunrise[i] : null,
            set: d.sunset ? d.sunset[i] : null,
        }));
        return {
            offset: Number(json.utc_offset_seconds) || 0,
            now: {
                ts: c.time || nowS,
                t: round(c.temperature_2m, 1),
                feel: round(c.apparent_temperature, 1),
                rh: round(c.relative_humidity_2m, 0),
                code: c.weather_code !== undefined ? c.weather_code : null,
                day: c.is_day !== undefined ? c.is_day : 1,
                wind: round(c.wind_speed_10m, 0),
                gust: round(c.wind_gusts_10m, 0),
                mm: round(c.precipitation, 1),
            },
            hours,
            days,
        };
    }

    /** Date whose getUTC* fields are the place's local time */
    function local(ts, offset) {
        return new Date((ts + (offset || 0)) * 1000);
    }

    function pad(n) {
        return String(n).padStart(2, '0');
    }

    /** "Heute", "Morgen", "Mi" (long: "Mittwoch") */
    function dayName(day, data, nowMs, long) {
        const off = data.offset || 0;
        const key = ts => Math.floor((ts + off) / 86400);
        const diff = key(day.ts) - key(Math.floor((nowMs || Date.now()) / 1000));
        if (diff === 0) return 'Heute';
        if (diff === 1) return 'Morgen';
        const wd = local(day.ts, off).getUTCDay();
        return long ? WEEKDAYS_LONG[wd] : WEEKDAYS[wd];
    }

    function dateText(ts, offset) {
        const d = local(ts, offset);
        return d.getUTCDate() + '.' + (d.getUTCMonth() + 1) + '.';
    }

    function timeText(ts, offset) {
        const d = local(ts, offset);
        return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
    }

    /** days from today on (the answer starts with today; after midnight the first one is yesterday until the next fetch) */
    function upcoming(data, nowMs) {
        if (!data || !data.days) return [];
        const off = data.offset || 0;
        const today = Math.floor((Math.floor((nowMs || Date.now()) / 1000) + off) / 86400);
        return data.days.filter(d => Math.floor((d.ts + off) / 86400) >= today);
    }

    /** hours from the current one on */
    function nextHours(data, nowMs, n) {
        if (!data || !data.hours) return [];
        const s = Math.floor((nowMs || Date.now()) / 1000);
        return data.hours.filter(h => h.ts > s - 3600).slice(0, n || 24);
    }

    /** "3,4" with a German comma; null -> "–" */
    function num(v, d) {
        if (typeof v !== 'number' || !Number.isFinite(v)) return '–';
        return (d ? v.toFixed(d) : String(Math.round(v))).replace('.', ',').replace(/^-0(,0+)?$/, '0$1');
    }

    return { API, GEO, CODES, code, url, geoUrl, places, compact, local, dayName, dateText, timeText, upcoming, nextHours, num };
});
