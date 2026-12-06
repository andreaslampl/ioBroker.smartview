'use strict';

/** Open-Meteo answer in the shape of /v1/forecast with timeformat=unixtime (7 days, hourly) - for tests */
function fakeForecast(nowMs = Date.now(), offset = 3600) {
    const nowS = Math.floor(nowMs / 1000);
    // local midnight of today at the place
    const mid = Math.floor((nowS + offset) / 86400) * 86400 - offset;
    const hours = Array.from({ length: 168 }, (_, i) => mid + i * 3600);
    const days = Array.from({ length: 7 }, (_, i) => mid + i * 86400);
    const codes = [3, 61, 0, 2, 71, 95, 45];
    return {
        latitude: 46.62,
        longitude: 14.31,
        utc_offset_seconds: offset,
        timezone: 'Europe/Vienna',
        current: { time: nowS - (nowS % 900), interval: 900, temperature_2m: 3.4, apparent_temperature: -0.6, relative_humidity_2m: 81, weather_code: 3, is_day: 1, wind_speed_10m: 12.4, wind_gusts_10m: 30.2, precipitation: 0 },
        hourly: {
            time: hours,
            temperature_2m: hours.map((_, i) => Math.round((2 + 4 * Math.sin(i / 4)) * 10) / 10),
            precipitation_probability: hours.map((_, i) => (i % 24 > 12 ? 60 : 5)),
            precipitation: hours.map((_, i) => (i % 24 > 12 ? 0.4 : 0)),
            weather_code: hours.map((_, i) => codes[Math.floor(i / 24)]),
            is_day: hours.map((_, i) => (i % 24 >= 7 && i % 24 < 17 ? 1 : 0)),
        },
        daily: {
            time: days,
            weather_code: codes,
            temperature_2m_max: [6.1, 4.2, 8.9, 7.5, 1.2, 12.3, 3.3],
            temperature_2m_min: [-1.2, 0.4, -3.8, -2.1, -4.4, 2.2, -0.5],
            precipitation_sum: [0, 6.4, 0, 0.2, 8.1, 12, 0],
            precipitation_probability_max: [5, 85, 0, 15, 90, 70, 10],
            wind_speed_10m_max: [14, 22, 8, 10, 18, 35, 6],
            wind_gusts_10m_max: [32, 48, 20, 25, 40, 75, 15],
            sunrise: days.map(d => d + 7 * 3600 + 32 * 60),
            sunset: days.map(d => d + 16 * 3600 + 21 * 60),
        },
    };
}

module.exports = { fakeForecast };
