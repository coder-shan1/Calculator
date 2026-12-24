/* ============================================================================
   ATMOS — WEATHER DATA LAYER
   Pure functions that turn Open-Meteo forecast payloads into the view model
   used by the interface. Includes the reusable WMO weather-code translator,
   local-time handling, formatting and derived insights so no weather value
   is invented in the UI.
   ========================================================================== */
(function () {
  "use strict";

  const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
    "August", "September", "October", "November", "December"];
  const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

  /**
   * WMO weather interpretation codes used by Open-Meteo.
   * Each entry supplies a lowercase description, an icon family and a theme
   * group. Day/night variants are resolved by translateWmoCode().
   */
  const WMO_CODES = Object.freeze({
    0: { description: "clear sky", group: "clear", icon: "clear" },
    1: { description: "mainly clear", group: "clear", icon: "clear" },
    2: { description: "partly cloudy", group: "clouds", icon: "partly" },
    3: { description: "overcast", group: "clouds", icon: "overcast" },
    45: { description: "fog", group: "mist", icon: "mist" },
    48: { description: "depositing rime fog", group: "mist", icon: "mist" },
    51: { description: "light drizzle", group: "rain", icon: "drizzle" },
    53: { description: "moderate drizzle", group: "rain", icon: "drizzle" },
    55: { description: "dense drizzle", group: "rain", icon: "drizzle" },
    56: { description: "light freezing drizzle", group: "rain", icon: "drizzle" },
    57: { description: "dense freezing drizzle", group: "rain", icon: "drizzle" },
    61: { description: "slight rain", group: "rain", icon: "rain" },
    63: { description: "moderate rain", group: "rain", icon: "rain" },
    65: { description: "heavy rain", group: "rain", icon: "rain" },
    66: { description: "light freezing rain", group: "rain", icon: "rain" },
    67: { description: "heavy freezing rain", group: "rain", icon: "rain" },
    71: { description: "slight snow", group: "snow", icon: "snow" },
    73: { description: "moderate snow", group: "snow", icon: "snow" },
    75: { description: "heavy snow", group: "snow", icon: "snow" },
    77: { description: "snow grains", group: "snow", icon: "snow" },
    80: { description: "slight rain showers", group: "rain", icon: "rain" },
    81: { description: "moderate rain showers", group: "rain", icon: "rain" },
    82: { description: "violent rain showers", group: "rain", icon: "rain" },
    85: { description: "slight snow showers", group: "snow", icon: "snow" },
    86: { description: "heavy snow showers", group: "snow", icon: "snow" },
    95: { description: "thunderstorm", group: "thunderstorm", icon: "thunderstorm" },
    96: { description: "thunderstorm with slight hail", group: "thunderstorm", icon: "thunderstorm" },
    99: { description: "thunderstorm with heavy hail", group: "thunderstorm", icon: "thunderstorm" }
  });

  let regionNames = null;
  try {
    if (typeof Intl !== "undefined" && typeof Intl.DisplayNames === "function") {
      regionNames = new Intl.DisplayNames(["en"], { type: "region" });
    }
  } catch (error) { regionNames = null; }

  /* --------------------------------------------------------------- utilities */

  function isNum(value) {
    return typeof value === "number" && Number.isFinite(value);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function round1(value) {
    return Math.round(value * 10) / 10;
  }

  function round2(value) {
    return Math.round(value * 100) / 100;
  }

  function pad2(value) {
    return String(value).padStart(2, "0");
  }

  function capitalise(value) {
    const text = String(value || "").trim();
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
  }

  function countryName(code) {
    if (!code) return "";
    const upper = String(code).toUpperCase();
    if (regionNames) {
      try {
        const name = regionNames.of(upper);
        if (name) return name;
      } catch (error) { /* fall through */ }
    }
    return upper;
  }

  function cToF(celsius) {
    return (celsius * 9) / 5 + 32;
  }

  function kmhToMph(kmh) {
    return kmh * 0.621371;
  }

  function kmToMiles(km) {
    return km * 0.621371;
  }

  function convertTemp(celsius, unit) {
    return unit === "f" ? cToF(celsius) : celsius;
  }

  function roundTemp(celsius, unit) {
    const value = Math.round(convertTemp(celsius, unit));
    return value === 0 ? 0 : value; // avoid "-0"
  }

  function formatTemp(celsius, unit, bare) {
    if (!isNum(celsius)) return "—";
    const value = roundTemp(celsius, unit);
    return bare ? String(value) : value + "°";
  }

  function formatTempWithUnit(celsius, unit) {
    if (!isNum(celsius)) return "—";
    return roundTemp(celsius, unit) + (unit === "f" ? "°F" : "°C");
  }

  function speedValue(kmh, unit) {
    if (!isNum(kmh)) return null;
    const value = unit === "f" ? kmhToMph(kmh) : kmh;
    return Math.round(value);
  }

  function distanceValue(km, unit) {
    if (!isNum(km)) return null;
    if (unit === "f") {
      const miles = kmToMiles(km);
      return miles >= 10 ? Math.round(miles) : Math.round(miles * 10) / 10;
    }
    return Math.round(km * 10) / 10;
  }

  function formatPrecipitation(mm) {
    if (!isNum(mm)) return "—";
    if (mm === 0) return "0";
    if (mm < 10) return String(round2(mm));
    return String(Math.round(mm));
  }

  function invalidResponseError() {
    const error = new Error("INVALID_RESPONSE");
    error.code = "INVALID_RESPONSE";
    return error;
  }

  /* ------------------------------------------- WMO weather-code translation */

  /**
   * Reusable WMO code translator. Returns the weather description, the icon
   * key used by the UI and the animation theme for day or night.
   */
  function translateWmoCode(code, isDay) {
    const day = typeof isDay === "boolean" ? isDay : true;
    const key = isNum(code) ? Math.round(code) : null;
    const entry = key !== null ? WMO_CODES[key] : null;

    if (!entry) {
      return {
        code: key,
        description: "",
        group: "clouds",
        theme: day ? "clouds-day" : "clouds-night",
        iconKey: "overcast",
        isDay: day
      };
    }

    let theme;
    let iconKey;
    if (entry.group === "clear") {
      theme = day ? "clear-day" : "clear-night";
      iconKey = day ? "clear-day" : "clear-night";
    } else if (entry.group === "clouds") {
      theme = day ? "clouds-day" : "clouds-night";
      iconKey = entry.icon === "overcast" ? "overcast" : (day ? "partly-day" : "partly-night");
    } else if (entry.group === "thunderstorm") {
      theme = "thunderstorm";
      iconKey = "thunderstorm";
    } else if (entry.group === "snow") {
      theme = "snow";
      iconKey = "snow";
    } else if (entry.group === "rain") {
      theme = "rain";
      iconKey = entry.icon === "drizzle" ? "drizzle" : "rain";
    } else {
      theme = "mist";
      iconKey = "mist";
    }

    return {
      code: key,
      description: entry.description,
      group: entry.group,
      theme: theme,
      iconKey: iconKey,
      isDay: day
    };
  }

  /**
   * Conservative snow fallback for payloads that omit weather_code but still
   * report snowfall. Values are Open-Meteo snowfall units (cm per hour).
   */
  function snowCodeFromAmount(snowfall) {
    if (!isNum(snowfall) || snowfall <= 0) return null;
    if (snowfall < 0.5) return 71;
    if (snowfall < 2) return 73;
    return 75;
  }

  /* ------------------------------------------------------- local time helpers */

  /**
   * Parse an Open-Meteo local ISO timestamp ("2026-12-24T14:15" or
   * "2026-12-24") into explicit local parts and a pseudo-UTC timestamp.
   * Pseudo-UTC keeps wall-clock arithmetic independent of the viewer's zone.
   */
  function parseLocalDateTime(value) {
    if (typeof value !== "string") return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(value.trim());
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = match[4] !== undefined ? Number(match[4]) : 0;
    const minute = match[5] !== undefined ? Number(match[5]) : 0;
    const second = match[6] !== undefined ? Number(match[6]) : 0;
    if (month < 1 || month > 12 || day < 1 || day > 31 ||
        hour > 23 || minute > 59 || second > 59) {
      return null;
    }
    const check = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 ||
        check.getUTCDate() !== day) {
      return null;
    }
    return {
      year: year,
      month: month,
      day: day,
      hour: hour,
      minute: minute,
      second: second,
      weekday: check.getUTCDay(),
      dateKey: year + "-" + pad2(month) + "-" + pad2(day),
      pseudoMs: check.getTime(),
      pseudoSec: Math.floor(check.getTime() / 1000)
    };
  }

  function shiftedDate(utcSec, offsetSec) {
    return new Date((utcSec + (isNum(offsetSec) ? offsetSec : 0)) * 1000);
  }

  function dateKeyFromDate(date) {
    return date.getUTCFullYear() + "-" + pad2(date.getUTCMonth() + 1) + "-" + pad2(date.getUTCDate());
  }

  function timeLabel(utcSec, offsetSec) {
    if (!isNum(utcSec)) return "—";
    const date = shiftedDate(utcSec, offsetSec);
    return pad2(date.getUTCHours()) + ":" + pad2(date.getUTCMinutes());
  }

  function partsTimeLabel(parts) {
    return parts ? pad2(parts.hour) + ":" + pad2(parts.minute) : "—";
  }

  function formatDayMonth(parts) {
    return parts.day + " " + MONTHS_SHORT[parts.month - 1];
  }

  function formatDuration(totalSeconds) {
    if (!isNum(totalSeconds) || totalSeconds < 0) return "—";
    if (totalSeconds === 0) return "0m";
    let minutes = Math.round(totalSeconds / 60);
    const hours = Math.floor(minutes / 60);
    minutes %= 60;
    if (hours === 0) return minutes + "m";
    return hours + "h " + pad2(minutes) + "m";
  }

  function localNow(current) {
    const elapsed = Math.max(0, Date.now() - current.clientFetchedAt);
    return new Date(current.observedAtMs + elapsed + current.timezoneOffset * 1000);
  }

  function clockLabel(date) {
    return pad2(date.getUTCHours()) + ":" + pad2(date.getUTCMinutes());
  }

  /* ------------------------------------------------------- descriptive helpers */

  function describeHumidity(value) {
    if (!isNum(value)) return "Not reported";
    if (value < 30) return "Dry air";
    if (value <= 60) return "Comfortable";
    if (value <= 75) return "A little humid";
    return "Very humid";
  }

  function describePressure(value) {
    if (!isNum(value)) return "Not reported";
    if (value < 1000) return "Below average";
    if (value <= 1025) return "Near average";
    return "Above average";
  }

  function describeVisibility(km) {
    if (!isNum(km)) return "Not reported";
    if (km >= 10) return "Clear view";
    if (km >= 5) return "Good visibility";
    if (km >= 2) return "Moderate visibility";
    return "Low visibility";
  }

  function describeClouds(value) {
    if (!isNum(value)) return "Not reported";
    if (value === 0) return "Clear skies";
    if (value < 25) return "Mostly clear";
    if (value < 50) return "Partly cloudy";
    if (value < 85) return "Mostly cloudy";
    return "Overcast";
  }

  function describeUv(value) {
    if (!isNum(value)) return "Not reported";
    if (value <= 2) return "Low";
    if (value <= 5) return "Moderate";
    if (value <= 7) return "High";
    if (value <= 10) return "Very high";
    return "Extreme";
  }

  function describeWind(kmh) {
    if (!isNum(kmh)) return "Not reported";
    if (kmh < 1) return "Calm";
    if (kmh < 6) return "Light air";
    if (kmh < 12) return "Light breeze";
    if (kmh < 20) return "Gentle breeze";
    if (kmh < 29) return "Moderate breeze";
    if (kmh < 39) return "Fresh breeze";
    if (kmh < 50) return "Strong breeze";
    if (kmh < 62) return "Near gale";
    return "Gale";
  }

  function describePrecipitation(mm) {
    if (!isNum(mm)) return "Not reported";
    if (mm <= 0.05) return "None in the last hour";
    if (mm < 0.5) return "Light precipitation";
    if (mm < 2) return "Steady precipitation";
    return "Heavy precipitation";
  }

  function compassDirection(deg) {
    if (!isNum(deg)) return "";
    return COMPASS[Math.round(deg / 45) % 8];
  }

  /* --------------------------------------------------------- place and current */

  function buildPlace(place) {
    const source = place || {};
    const name = (typeof source.name === "string" && source.name.trim()) || "Your location";
    const countryCode = typeof source.countryCode === "string" ? source.countryCode : "";
    const country = countryName(countryCode);
    const state = typeof source.state === "string" ? source.state.trim() : "";
    const regionParts = [];
    if (state && state.toLowerCase() !== name.toLowerCase()) regionParts.push(state);
    if (country && country.toLowerCase() !== name.toLowerCase()) regionParts.push(country);
    if (state && country && state.toLowerCase() === country.toLowerCase()) regionParts.pop();
    return {
      name: name,
      state: state,
      countryCode: countryCode,
      country: country,
      regionLine: regionParts.join(", ")
    };
  }

  function findDailyIndex(dailyTime, dateKey) {
    if (!Array.isArray(dailyTime) || !dailyTime.length) return -1;
    for (let i = 0; i < dailyTime.length; i += 1) {
      const parts = parseLocalDateTime(dailyTime[i]);
      if (parts && parts.dateKey === dateKey) return i;
    }
    return 0;
  }

  function findHourlySlot(hourly, observedPseudoMs) {
    const times = hourly && Array.isArray(hourly.time) ? hourly.time : [];
    let bestIdx = -1;
    let bestMs = -Infinity;
    let firstIdx = -1;
    for (let i = 0; i < times.length; i += 1) {
      const parts = parseLocalDateTime(times[i]);
      if (!parts) continue;
      if (firstIdx === -1) firstIdx = i;
      if (parts.pseudoMs > observedPseudoMs) continue;
      if (parts.pseudoMs >= bestMs) {
        bestMs = parts.pseudoMs;
        bestIdx = i;
      }
    }
    return bestIdx !== -1 ? bestIdx : firstIdx;
  }

  function arrayAt(source, field, index) {
    if (!source || index === null || index === undefined || index < 0) return null;
    const arr = source[field];
    if (!Array.isArray(arr) || index >= arr.length) return null;
    return arr[index];
  }

  function normaliseCurrent(bundle, place, savedAt) {
    const raw = bundle.current || {};
    const hourly = bundle.hourly || {};
    const daily = bundle.daily || {};
    if (!isNum(raw.temperature_2m)) throw invalidResponseError();

    const timezoneOffset = isNum(bundle.utc_offset_seconds) ? bundle.utc_offset_seconds : 0;
    const timeParts = parseLocalDateTime(raw.time);
    const nowPseudoMs = Math.floor((Date.now() + timezoneOffset * 1000) / 1000) * 1000;
    const observedPseudoMs = timeParts ? timeParts.pseudoMs : nowPseudoMs;
    const observedAtSec = Math.floor(observedPseudoMs / 1000) - timezoneOffset;
    const localDate = new Date(observedPseudoMs);
    const dateKey = timeParts ? timeParts.dateKey : dateKeyFromDate(localDate);

    const dailyIndex = findDailyIndex(daily.time, dateKey);
    const sunriseParts = parseLocalDateTime(arrayAt(daily, "sunrise", dailyIndex));
    const sunsetParts = parseLocalDateTime(arrayAt(daily, "sunset", dailyIndex));
    const sunriseSec = sunriseParts ? sunriseParts.pseudoSec - timezoneOffset : null;
    const sunsetSec = sunsetParts ? sunsetParts.pseudoSec - timezoneOffset : null;

    const dailyDaylightRaw = arrayAt(daily, "daylight_duration", dailyIndex);
    const dailyDaylight = isNum(dailyDaylightRaw) && dailyDaylightRaw >= 0 ? dailyDaylightRaw : null;
    const polarDay = dailyDaylight !== null
      ? dailyDaylight >= 86399
      : (sunriseSec !== null && sunsetSec !== null && sunsetSec - sunriseSec >= 86399);
    const polarNight = dailyDaylight !== null && dailyDaylight <= 0;

    let isDay;
    if (raw.is_day === 1 || raw.is_day === true) isDay = true;
    else if (raw.is_day === 0 || raw.is_day === false) isDay = false;
    else if (polarDay) isDay = true;
    else if (polarNight) isDay = false;
    else if (sunriseSec !== null && sunsetSec !== null) {
      isDay = observedAtSec >= sunriseSec && observedAtSec < sunsetSec;
    } else isDay = true;

    const hourlySlot = findHourlySlot(hourly, observedPseudoMs);

    let weatherCode = isNum(raw.weather_code) ? raw.weather_code : null;
    if (weatherCode === null) {
      const hourlyCode = arrayAt(hourly, "weather_code", hourlySlot);
      if (isNum(hourlyCode)) weatherCode = hourlyCode;
    }
    if (weatherCode === null) {
      const snowAmount = isNum(raw.snowfall) && raw.snowfall > 0
        ? raw.snowfall
        : arrayAt(hourly, "snowfall", hourlySlot);
      weatherCode = snowCodeFromAmount(snowAmount);
    }
    const wmo = translateWmoCode(weatherCode, isDay);

    const visibilityM = arrayAt(hourly, "visibility", hourlySlot);
    let uvValue = arrayAt(hourly, "uv_index", hourlySlot);
    if (!isNum(uvValue)) uvValue = arrayAt(daily, "uv_index_max", dailyIndex);

    let daylightSeconds = null;
    if (sunriseSec !== null && sunsetSec !== null && sunsetSec > sunriseSec) {
      daylightSeconds = sunsetSec - sunriseSec;
    } else if (dailyDaylight !== null) {
      daylightSeconds = dailyDaylight;
    }

    let sunriseLabel = partsTimeLabel(sunriseParts);
    let sunsetLabel = partsTimeLabel(sunsetParts);
    if (polarDay) {
      sunriseLabel = "All day";
      sunsetLabel = "No sunset";
    } else if (polarNight) {
      sunriseLabel = "—";
      sunsetLabel = "—";
    }

    const current = {
      place: buildPlace(place),
      dateKey: dateKey,
      dateLabel: WEEKDAYS[localDate.getUTCDay()] + ", " + localDate.getUTCDate() + " " + MONTHS[localDate.getUTCMonth()],
      observedAtSec: observedAtSec,
      observedAtMs: observedAtSec * 1000,
      timezoneOffset: timezoneOffset,
      timezone: typeof bundle.timezone === "string" ? bundle.timezone : "",
      clientFetchedAt: savedAt,
      temp: raw.temperature_2m,
      feelsLike: isNum(raw.apparent_temperature) ? raw.apparent_temperature : null,
      tempMin: (function () {
        const v = arrayAt(daily, "temperature_2m_min", dailyIndex);
        return isNum(v) ? v : null;
      })(),
      tempMax: (function () {
        const v = arrayAt(daily, "temperature_2m_max", dailyIndex);
        return isNum(v) ? v : null;
      })(),
      humidity: isNum(raw.relative_humidity_2m) ? raw.relative_humidity_2m : null,
      pressure: isNum(raw.pressure_msl) ? raw.pressure_msl : null,
      precipMm: isNum(raw.precipitation) ? round2(raw.precipitation) : null,
      windKmh: isNum(raw.wind_speed_10m) ? round1(raw.wind_speed_10m) : null,
      windDeg: isNum(raw.wind_direction_10m) ? raw.wind_direction_10m : null,
      windGustKmh: isNum(raw.wind_gusts_10m) ? round1(raw.wind_gusts_10m) : null,
      clouds: isNum(raw.cloud_cover) ? raw.cloud_cover : null,
      visibilityKm: isNum(visibilityM) ? round1(visibilityM / 1000) : null,
      snowfallCm: isNum(raw.snowfall) ? round2(raw.snowfall) : null,
      weatherCode: weatherCode,
      description: wmo.description,
      isDay: isDay,
      isPolarDay: polarDay,
      isPolarNight: polarNight,
      group: wmo.group,
      theme: wmo.theme,
      iconKey: wmo.iconKey,
      uvIndex: isNum(uvValue) && uvValue >= 0 ? round1(uvValue) : null,
      sunriseSec: sunriseSec,
      sunsetSec: sunsetSec,
      sunriseLabel: sunriseLabel,
      sunsetLabel: sunsetLabel,
      daylightSeconds: daylightSeconds
    };

    current.windLabel = describeWind(current.windKmh);
    current.windDirection = compassDirection(current.windDeg);
    return current;
  }

  /* -------------------------------------------------------------- hourly */

  function normaliseHourlyEntries(hourly, current) {
    const entries = [];
    if (!hourly || !Array.isArray(hourly.time)) return entries;
    const times = hourly.time;
    const temps = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : [];
    const codes = Array.isArray(hourly.weather_code) ? hourly.weather_code : [];
    const pops = Array.isArray(hourly.precipitation_probability) ? hourly.precipitation_probability : [];
    const precs = Array.isArray(hourly.precipitation) ? hourly.precipitation : [];
    const snows = Array.isArray(hourly.snowfall) ? hourly.snowfall : [];
    const dayFlags = Array.isArray(hourly.is_day) ? hourly.is_day : [];
    const offset = current.timezoneOffset;

    for (let i = 0; i < times.length; i += 1) {
      const parts = parseLocalDateTime(times[i]);
      const temp = temps[i];
      if (!parts || !isNum(temp)) continue;

      const dt = parts.pseudoSec - offset;
      let code = isNum(codes[i]) ? codes[i] : null;
      if (code === null) code = snowCodeFromAmount(snows[i]);
      let isDay;
      if (isNum(dayFlags[i])) isDay = dayFlags[i] !== 0;
      else if (current.sunriseSec !== null && current.sunsetSec !== null) {
        isDay = dt >= current.sunriseSec && dt < current.sunsetSec;
      } else isDay = current.isDay;
      const wmo = translateWmoCode(code, isDay);

      entries.push({
        dt: dt,
        localDate: new Date(parts.pseudoMs),
        dateKey: parts.dateKey,
        hour: parts.hour,
        minute: parts.minute,
        timeLabel: partsTimeLabel(parts),
        temp: temp,
        popPercent: isNum(pops[i]) ? clamp(Math.round(pops[i]), 0, 100) : null,
        precipMm: isNum(precs[i]) ? round2(precs[i]) : null,
        snowfallCm: isNum(snows[i]) ? round2(snows[i]) : null,
        weatherCode: code,
        description: wmo.description,
        iconKey: wmo.iconKey,
        group: wmo.group,
        theme: wmo.theme,
        isDay: isDay
      });
    }

    entries.sort(function (a, b) { return a.dt - b.dt; });
    return entries;
  }

  function buildHourly(entries, current, limit) {
    const upcoming = entries.filter(function (entry) { return entry.dt > current.observedAtSec; });
    const atOrAfter = entries.filter(function (entry) { return entry.dt >= current.observedAtSec; });
    const source = upcoming.length ? upcoming : (atOrAfter.length ? atOrAfter : entries);
    return source.slice(0, limit).map(function (entry, index) {
      return {
        dt: entry.dt,
        timeLabel: entry.timeLabel,
        dayLabel: entry.dateKey === current.dateKey ? "Today" : WEEKDAYS_SHORT[entry.localDate.getUTCDay()],
        dateKey: entry.dateKey,
        temp: entry.temp,
        popPercent: entry.popPercent,
        description: entry.description,
        iconKey: entry.iconKey,
        group: entry.group,
        isNext: index === 0
      };
    });
  }

  /* -------------------------------------------------------------- daily */

  function buildDaily(dailyRaw, current, limit) {
    const days = [];
    if (!dailyRaw || !Array.isArray(dailyRaw.time)) return days;
    const times = dailyRaw.time;
    const codes = Array.isArray(dailyRaw.weather_code) ? dailyRaw.weather_code : [];
    const maxs = Array.isArray(dailyRaw.temperature_2m_max) ? dailyRaw.temperature_2m_max : [];
    const mins = Array.isArray(dailyRaw.temperature_2m_min) ? dailyRaw.temperature_2m_min : [];
    const pops = Array.isArray(dailyRaw.precipitation_probability_max) ? dailyRaw.precipitation_probability_max : [];
    const precs = Array.isArray(dailyRaw.precipitation_sum) ? dailyRaw.precipitation_sum : [];
    const snows = Array.isArray(dailyRaw.snowfall_sum) ? dailyRaw.snowfall_sum : [];

    for (let i = 0; i < times.length; i += 1) {
      const parts = parseLocalDateTime(times[i]);
      if (!parts) continue;

      let low = isNum(mins[i]) ? mins[i] : null;
      let high = isNum(maxs[i]) ? maxs[i] : null;
      const isToday = parts.dateKey === current.dateKey;

      if (isToday) {
        if (high === null) high = isNum(current.tempMax) ? current.tempMax : current.temp;
        if (low === null) low = isNum(current.tempMin) ? current.tempMin : current.temp;
      }
      if (low === null && high === null) continue;
      if (low === null) low = high;
      if (high === null) high = low;
      if (low > high) {
        const swap = low;
        low = high;
        high = swap;
      }

      let code = isNum(codes[i]) ? codes[i] : null;
      if (code === null) code = snowCodeFromAmount(snows[i]);
      const wmo = translateWmoCode(code, true);

      days.push({
        dateKey: parts.dateKey,
        isToday: isToday,
        dayName: isToday ? "Today" : WEEKDAYS[parts.weekday],
        shortDay: isToday ? "Today" : WEEKDAYS_SHORT[parts.weekday],
        dateLabel: formatDayMonth(parts),
        description: wmo.description,
        iconKey: wmo.iconKey,
        group: wmo.group,
        popPercent: isNum(pops[i]) ? clamp(Math.round(pops[i]), 0, 100) : null,
        precipMm: isNum(precs[i]) ? round2(precs[i]) : null,
        snowfallCm: isNum(snows[i]) ? round2(snows[i]) : null,
        low: low,
        high: high,
        rangeLeft: 0,
        rangeWidth: 5
      });
    }

    days.sort(function (a, b) { return a.dateKey < b.dateKey ? -1 : (a.dateKey > b.dateKey ? 1 : 0); });
    const limited = days.slice(0, limit);

    if (limited.length) {
      const lows = limited.map(function (day) { return day.low; });
      const highs = limited.map(function (day) { return day.high; });
      const weekMin = Math.min.apply(null, lows);
      const weekMax = Math.max.apply(null, highs);
      const span = Math.max(weekMax - weekMin, 0.1);
      limited.forEach(function (day) {
        const left = clamp(((day.low - weekMin) / span) * 100, 0, 100);
        const width = clamp(((day.high - day.low) / span) * 100, 5, 100);
        day.rangeLeft = Math.round(left * 10) / 10;
        day.rangeWidth = Math.round(Math.min(width, 100 - left) * 10) / 10;
      });
    }

    return limited;
  }

  /* --------------------------------------------------------------- insights */

  function precipitationKind(current, windowEntries) {
    let snow = current.group === "snow" || (isNum(current.snowfallCm) && current.snowfallCm > 0);
    let rain = current.group === "rain" || current.group === "thunderstorm";
    windowEntries.forEach(function (entry) {
      if (entry.group === "snow" || (isNum(entry.snowfallCm) && entry.snowfallCm > 0)) snow = true;
      if (entry.group === "rain" || entry.group === "thunderstorm") rain = true;
    });
    if (snow && !rain) return "snow";
    if (rain && !snow) return "rain";
    if (snow && rain) return "precipitation";
    return isNum(current.temp) && current.temp <= 0 ? "snow" : "rain";
  }

  function buildInsights(entries, daily, current) {
    // Precipitation chance and accumulation: next 24 hours of hourly slots.
    const windowEnd = current.observedAtSec + 24 * 60 * 60;
    let windowEntries = entries.filter(function (entry) {
      return entry.dt >= current.observedAtSec && entry.dt <= windowEnd;
    });
    if (!windowEntries.length) windowEntries = entries.slice(0, Math.min(24, entries.length));

    const withPop = windowEntries.filter(function (entry) { return isNum(entry.popPercent); });
    let rainChance = null;
    let peakTime = null;
    if (withPop.length) {
      let peak = withPop[0];
      withPop.forEach(function (entry) {
        if (entry.popPercent > peak.popPercent) peak = entry;
      });
      rainChance = peak.popPercent;
      peakTime = peak.timeLabel;
    }

    let precipTotal = null;
    windowEntries.forEach(function (entry) {
      if (!isNum(entry.precipMm)) return;
      precipTotal = (precipTotal === null ? 0 : precipTotal) + entry.precipMm;
    });
    if (precipTotal !== null) precipTotal = round1(precipTotal);

    const precipNoun = precipitationKind(current, windowEntries);

    let rainWindowLabel;
    if (rainChance === null) {
      rainWindowLabel = "Forecast probability unavailable";
    } else if (rainChance === 0) {
      rainWindowLabel = "No " + precipNoun + " expected in the next 24 hours";
    } else if (peakTime) {
      rainWindowLabel = "Most likely around " + peakTime;
    } else {
      rainWindowLabel = capitalise(precipNoun) + " possible in the next 24 hours";
    }

    let wettestDay = null;
    let maxPop = -1;
    let bestDay = null;
    let popDays = 0;
    daily.forEach(function (day) {
      if (!isNum(day.popPercent)) return;
      popDays += 1;
      if (day.popPercent > maxPop) {
        maxPop = day.popPercent;
        bestDay = day;
      }
    });
    if (bestDay && maxPop > 0) {
      wettestDay = { label: bestDay.shortDay, popPercent: maxPop, isToday: bestDay.isToday };
    }
    let wettestDayText = "";
    if (!wettestDay) {
      if (!popDays) wettestDayText = "—";
      else if (precipNoun === "snow") wettestDayText = "No snow ahead";
      else if (precipNoun === "precipitation") wettestDayText = "No precipitation ahead";
      else wettestDayText = "Dry ahead";
    }

    return {
      rainChance: rainChance,
      precipNoun: precipNoun,
      rainWindowLabel: rainWindowLabel,
      rainPeakTimeLabel: peakTime,
      precipNext24hMm: precipTotal,
      wettestDay: wettestDay,
      wettestDayText: wettestDayText,
      daylightSeconds: current.daylightSeconds,
      daylightLabel: formatDuration(current.daylightSeconds)
    };
  }

  /* ------------------------------------------------------------ view model */

  function buildWeatherView(bundle, place, savedAt) {
    if (!bundle || !bundle.current || !bundle.hourly || !bundle.daily) {
      throw invalidResponseError();
    }

    const fetchStamp = isNum(savedAt) ? savedAt : Date.now();
    const current = normaliseCurrent(bundle, place, fetchStamp);
    const entries = normaliseHourlyEntries(bundle.hourly, current);
    if (!entries.length) throw invalidResponseError();

    const cfg = window.ATMOS_CONFIG || {};
    const hourly = buildHourly(entries, current, cfg.maxHourlyItems || 8);
    const daily = buildDaily(bundle.daily, current, cfg.maxDailyItems || 7);
    if (!daily.length) throw invalidResponseError();
    const insights = buildInsights(entries, daily, current);

    const todayEntry = daily.find(function (day) { return day.dateKey === current.dateKey; });
    let low = todayEntry ? todayEntry.low : current.tempMin;
    let high = todayEntry ? todayEntry.high : current.tempMax;
    if (!isNum(low)) low = current.temp;
    if (!isNum(high)) high = current.temp;
    if (low > high) { const swap = low; low = high; high = swap; }

    return {
      current: current,
      today: { low: low, high: high },
      hourly: hourly,
      daily: daily,
      insights: insights,
      generatedAt: fetchStamp
    };
  }

  /* -------------------------------------------------------------- summaries */

  function buildWeatherSummary(view, unit) {
    const current = view.current;
    const insights = view.insights;
    const city = current.place.name;
    const sentenceTemp = formatTempWithUnit(current.temp, unit);
    const sentences = [];

    if (current.description) {
      sentences.push("Right now in " + city + ", it's " + sentenceTemp + " with " + current.description + ".");
    } else {
      sentences.push("Right now in " + city + ", it's " + sentenceTemp + ".");
    }

    const lowText = formatTempWithUnit(view.today.low, unit);
    const highText = formatTempWithUnit(view.today.high, unit);
    if (roundTemp(view.today.low, unit) === roundTemp(view.today.high, unit)) {
      sentences.push("Temperatures hold near " + lowText + " today.");
    } else {
      sentences.push("Today's range runs from " + lowText + " to " + highText + ".");
    }

    let sky;
    const chance = insights.rainChance;
    const noun = insights.precipNoun === "snow" || insights.precipNoun === "precipitation"
      ? insights.precipNoun
      : "rain";
    const nounTitle = capitalise(noun);
    if (chance === null) {
      sky = noun === "rain"
        ? "Rain probability isn't available for the next 24 hours"
        : nounTitle + " probability isn't available for the next 24 hours";
    } else if (chance === 0) {
      sky = "No " + noun + " is expected over the next 24 hours";
    } else if (chance < 20) {
      sky = nounTitle + " looks unlikely, with just a " + chance + "% chance" +
        (insights.rainPeakTimeLabel ? " around " + insights.rainPeakTimeLabel : "");
    } else if (chance < 50) {
      const tip = noun === "snow"
        ? ", so plan for snowy conditions"
        : (noun === "rain" ? ", so an umbrella may come in handy" : ", so keep rain gear handy");
      sky = "There's a " + chance + "% chance of " + noun +
        (insights.rainPeakTimeLabel ? " around " + insights.rainPeakTimeLabel : "") + tip;
    } else {
      const tip = noun === "snow"
        ? ", so plan for snowy conditions"
        : (noun === "rain" ? ", so keep an umbrella close" : ", so keep rain gear close");
      sky = nounTitle + " is likely, peaking at " + chance + "%" +
        (insights.rainPeakTimeLabel ? " around " + insights.rainPeakTimeLabel : "") + tip;
    }

    const windValue = speedValue(current.windKmh, unit);
    const windUnit = unit === "f" ? "mph" : "km/h";
    if (windValue === null) {
      sentences.push(sky + ".");
    } else if (current.windKmh < 1) {
      sentences.push(sky + ", with calm winds.");
    } else {
      const label = current.windLabel.toLowerCase();
      const article = /^[aeiou]/.test(label) ? "an" : "a";
      sentences.push(sky + ", with " + article + " " + label + " near " + windValue + " " + windUnit + ".");
    }

    if (isNum(insights.precipNext24hMm) && insights.precipNext24hMm > 0.05) {
      sentences.push("About " + formatPrecipitation(insights.precipNext24hMm) + " mm of precipitation is expected over the next 24 hours.");
    }

    return sentences.join(" ");
  }

  window.AtmosWeather = Object.freeze({
    translateWmoCode: translateWmoCode,
    buildWeatherView: buildWeatherView,
    buildWeatherSummary: buildWeatherSummary,
    countryName: countryName,
    capitalise: capitalise,
    formatTemp: formatTemp,
    formatTempWithUnit: formatTempWithUnit,
    formatPrecipitation: formatPrecipitation,
    roundTemp: roundTemp,
    speedValue: speedValue,
    distanceValue: distanceValue,
    convertTemp: convertTemp,
    kmhToMph: kmhToMph,
    kmToMiles: kmToMiles,
    localNow: localNow,
    clockLabel: clockLabel,
    describeHumidity: describeHumidity,
    describePressure: describePressure,
    describeVisibility: describeVisibility,
    describeClouds: describeClouds,
    describeUv: describeUv,
    describeWind: describeWind,
    describePrecipitation: describePrecipitation,
    compassDirection: compassDirection
  });
})();
