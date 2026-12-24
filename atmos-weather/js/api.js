/* ============================================================================
   ATMOS — API LAYER
   Handles every Open-Meteo network request, response validation, error
   normalisation and the localStorage weather cache. Open-Meteo's free
   endpoints need no API key, so none is stored or defined anywhere.
   ========================================================================== */
(function () {
  "use strict";

  const cfg = window.ATMOS_CONFIG;

  const CURRENT_FIELDS = [
    "temperature_2m",
    "relative_humidity_2m",
    "apparent_temperature",
    "is_day",
    "precipitation",
    "snowfall",
    "weather_code",
    "cloud_cover",
    "pressure_msl",
    "wind_speed_10m",
    "wind_direction_10m",
    "wind_gusts_10m"
  ].join(",");

  const HOURLY_FIELDS = [
    "temperature_2m",
    "precipitation_probability",
    "precipitation",
    "snowfall",
    "weather_code",
    "visibility",
    "uv_index",
    "is_day"
  ].join(",");

  const DAILY_FIELDS = [
    "weather_code",
    "temperature_2m_max",
    "temperature_2m_min",
    "sunrise",
    "sunset",
    "daylight_duration",
    "uv_index_max",
    "precipitation_sum",
    "snowfall_sum",
    "precipitation_probability_max"
  ].join(",");

  class WeatherError extends Error {
    constructor(code, meta) {
      super(code);
      this.name = "WeatherError";
      this.code = code;
      this.meta = meta || {};
    }
  }

  /* ---------------------------------------------------------------- helpers */

  function buildUrl(endpoint, params) {
    const url = new URL(endpoint);
    Object.keys(params || {}).forEach(function (name) {
      const value = params[name];
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(name, String(value));
      }
    });
    return url.toString();
  }

  function mapHttpStatus(status) {
    if (status === 404) return "CITY_NOT_FOUND";
    if (status === 429) return "RATE_LIMITED";
    if (status >= 500) return "SERVICE_UNAVAILABLE";
    return "HTTP_ERROR";
  }

  function isFiniteNumber(value) {
    return typeof value === "number" && Number.isFinite(value);
  }

  function isValidCoordinate(lat, lon) {
    return isFiniteNumber(lat) && lat >= -90 && lat <= 90 &&
      isFiniteNumber(lon) && lon >= -180 && lon <= 180;
  }

  /**
   * Fetch JSON with a timeout, external abort support and normalised errors.
   * Raw API messages are never passed on to the interface.
   */
  async function requestJson(url, options) {
    const opts = options || {};
    const controller = new AbortController();
    let timedOut = false;

    const timer = window.setTimeout(function () {
      timedOut = true;
      controller.abort();
    }, cfg.requestTimeoutMs);

    const externalSignal = opts.signal;
    const forwardAbort = function () { controller.abort(); };

    if (externalSignal) {
      if (externalSignal.aborted) {
        window.clearTimeout(timer);
        throw new WeatherError("ABORTED");
      }
      externalSignal.addEventListener("abort", forwardAbort, { once: true });
    }

    try {
      let response;
      try {
        response = await fetch(url, {
          method: "GET",
          signal: controller.signal,
          headers: { Accept: "application/json" }
        });
      } catch (error) {
        if (externalSignal && externalSignal.aborted) throw new WeatherError("ABORTED");
        if (timedOut) throw new WeatherError("TIMEOUT");
        throw new WeatherError("NETWORK_ERROR");
      }

      if (!response.ok) {
        throw new WeatherError(mapHttpStatus(response.status), { status: response.status });
      }

      // Keep the timeout armed while the response body is read as well.
      let data;
      try {
        data = await response.json();
      } catch (error) {
        if (externalSignal && externalSignal.aborted) throw new WeatherError("ABORTED");
        if (timedOut) throw new WeatherError("TIMEOUT");
        throw new WeatherError("INVALID_RESPONSE", { status: response.status });
      }
      if (!data || typeof data !== "object" || data.error === true) {
        throw new WeatherError("INVALID_RESPONSE", { status: response.status });
      }
      return data;
    } finally {
      window.clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener("abort", forwardAbort);
    }
  }

  function normaliseGeoPlace(hit) {
    return {
      name: typeof hit.name === "string" ? hit.name.trim() : "",
      state: typeof hit.admin1 === "string" ? hit.admin1.trim() : "",
      countryCode: typeof hit.country_code === "string" ? hit.country_code.trim().toUpperCase() : "",
      lat: Number(hit.latitude),
      lon: Number(hit.longitude)
    };
  }

  function isValidGeoHit(hit) {
    return Boolean(hit) &&
      typeof hit.name === "string" && hit.name.trim().length > 0 &&
      isValidCoordinate(Number(hit.latitude), Number(hit.longitude));
  }

  function validateForecast(data) {
    const current = data && data.current;
    const hourly = data && data.hourly;
    const daily = data && data.daily;

    if (!current || !isFiniteNumber(current.temperature_2m)) {
      throw new WeatherError("INVALID_RESPONSE");
    }
    if (!hourly || !Array.isArray(hourly.time) || !Array.isArray(hourly.temperature_2m) ||
        !hourly.temperature_2m.some(isFiniteNumber)) {
      throw new WeatherError("INVALID_RESPONSE");
    }
    if (!daily || !Array.isArray(daily.time) || daily.time.length === 0) {
      throw new WeatherError("INVALID_RESPONSE");
    }
  }

  /* ----------------------------------------------------------- public API */

  /* ----------------------------------------------- place-query resolution */

  function normaliseLabel(value) {
    return String(value == null ? "" : value)
      .toLowerCase()
      .replace(/[.'\u2019]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  const COUNTRY_ALIASES = Object.freeze({
    uk: "GB", "united kingdom": "GB", "great britain": "GB", britain: "GB",
    england: "GB", scotland: "GB", wales: "GB", "northern ireland": "GB",
    usa: "US", "united states": "US", "united states of america": "US", america: "US", us: "US",
    uae: "AE", "united arab emirates": "AE",
    "south korea": "KR", "north korea": "KP", russia: "RU",
    "czech republic": "CZ", holland: "NL", "the netherlands": "NL",
    antarctica: "AQ", "south pole": "AQ"
  });

  const US_STATES = Object.freeze({
    al: "Alabama", ak: "Alaska", az: "Arizona", ar: "Arkansas", ca: "California",
    co: "Colorado", ct: "Connecticut", de: "Delaware", fl: "Florida", ga: "Georgia",
    hi: "Hawaii", id: "Idaho", il: "Illinois", in: "Indiana", ia: "Iowa",
    ks: "Kansas", ky: "Kentucky", la: "Louisiana", me: "Maine", md: "Maryland",
    ma: "Massachusetts", mi: "Michigan", mn: "Minnesota", ms: "Mississippi",
    mo: "Missouri", mt: "Montana", ne: "Nebraska", nv: "Nevada", nh: "New Hampshire",
    nj: "New Jersey", nm: "New Mexico", ny: "New York", nc: "North Carolina",
    nd: "North Dakota", oh: "Ohio", ok: "Oklahoma", or: "Oregon", pa: "Pennsylvania",
    ri: "Rhode Island", sc: "South Carolina", sd: "South Dakota", tn: "Tennessee",
    tx: "Texas", ut: "Utah", vt: "Vermont", va: "Virginia", wa: "Washington",
    wv: "West Virginia", wi: "Wisconsin", wy: "Wyoming", dc: "District of Columbia"
  });

  const CA_PROVINCES = Object.freeze({
    on: "Ontario", qc: "Quebec", bc: "British Columbia", ab: "Alberta",
    mb: "Manitoba", sk: "Saskatchewan", ns: "Nova Scotia", nb: "New Brunswick",
    nl: "Newfoundland and Labrador", pe: "Prince Edward Island",
    yt: "Yukon", nt: "Northwest Territories", nu: "Nunavut"
  });

  function hintMatchesHit(token, hit) {
    const norm = normaliseLabel(token);
    if (!norm) return false;
    const code = String(hit.country_code || "").trim().toUpperCase();
    const alias = COUNTRY_ALIASES[norm];
    if (alias) {
      if (/^[A-Z]{2}$/.test(alias) && code === alias) return true;
      const aliasLabel = normaliseLabel(alias);
      if (aliasLabel && (normaliseLabel(hit.admin1) === aliasLabel || normaliseLabel(hit.country) === aliasLabel)) return true;
    }
    if (norm.length === 2 && code === norm.toUpperCase()) return true;
    if (code === "US" && US_STATES[norm] && normaliseLabel(hit.admin1) === normaliseLabel(US_STATES[norm])) return true;
    if (code === "CA" && CA_PROVINCES[norm] && normaliseLabel(hit.admin1) === normaliseLabel(CA_PROVINCES[norm])) return true;

    const fields = [hit.name, hit.admin1, hit.country, hit.country_code]
      .map(normaliseLabel)
      .filter(Boolean);
    return fields.some(function (field) {
      if (field === norm) return true;
      if (norm.length >= 3 && field.indexOf(norm) !== -1) return true;
      if (field.length >= 3 && norm.indexOf(field) !== -1) return true;
      return false;
    });
  }

  /**
   * Resolve a place name through the Open-Meteo Geocoding API. Supports
   * "City, Region/Country" queries by geocoding the city and matching the
   * qualifier against each result's region, country or country code.
   */
  async function searchCity(query, options) {
    const clean = String(query || "").trim().replace(/\s+/g, " ");
    if (!clean) throw new WeatherError("EMPTY_QUERY");

    const segments = clean.split(",").map(function (part) { return part.trim(); }).filter(Boolean);
    const hasHint = segments.length > 1;
    const namePart = hasHint ? segments[0] : clean;
    const hintParts = hasHint ? segments.slice(1) : [];

    async function lookup(name) {
      const url = buildUrl(cfg.endpoints.geocodeCity, {
        name: name,
        count: 10,
        language: "en",
        format: "json"
      });
      const data = await requestJson(url, options);
      return Array.isArray(data.results) ? data.results.filter(isValidGeoHit) : [];
    }

    let results = namePart ? await lookup(namePart) : [];
    if (!results.length && namePart !== clean) results = await lookup(clean);

    if (hasHint && results.length) {
      results = results.filter(function (hit) {
        return hintParts.some(function (token) { return hintMatchesHit(token, hit); });
      });
    }

    const hit = results[0];
    if (!hit) throw new WeatherError("CITY_NOT_FOUND", { query: clean });
    return normaliseGeoPlace(hit);
  }

  /**
   * Fetch the Open-Meteo forecast. A single request returns current
   * conditions, hourly data and a 7-day daily forecast in metric units for
   * the location's own timezone (timezone=auto).
   */
  async function fetchForecast(lat, lon, options) {
    if (!isValidCoordinate(lat, lon)) throw new WeatherError("INVALID_RESPONSE");
    const url = buildUrl(cfg.endpoints.forecast, {
      latitude: lat,
      longitude: lon,
      current: CURRENT_FIELDS,
      hourly: HOURLY_FIELDS,
      daily: DAILY_FIELDS,
      timezone: "auto",
      forecast_days: cfg.forecastDays,
      temperature_unit: cfg.apiUnits.temperature,
      wind_speed_unit: cfg.apiUnits.windSpeed,
      precipitation_unit: cfg.apiUnits.precipitation
    });
    const data = await requestJson(url, options);
    validateForecast(data);
    return data;
  }

  /**
   * Fetch everything needed for one location as a compact cacheable bundle.
   */
  async function fetchWeather(lat, lon, options) {
    const data = await fetchForecast(lat, lon, options);
    return {
      current: data.current,
      hourly: data.hourly,
      daily: data.daily,
      timezone: typeof data.timezone === "string" ? data.timezone : "",
      timezone_abbreviation: typeof data.timezone_abbreviation === "string" ? data.timezone_abbreviation : "",
      utc_offset_seconds: isFiniteNumber(data.utc_offset_seconds) ? data.utc_offset_seconds : 0,
      latitude: isFiniteNumber(data.latitude) ? data.latitude : lat,
      longitude: isFiniteNumber(data.longitude) ? data.longitude : lon
    };
  }

  /* --------------------------------------------------------------- caching */

  function coordKey(lat, lon) {
    return Number(lat).toFixed(3) + "," + Number(lon).toFixed(3);
  }

  function cacheKeyFor(lat, lon) {
    return cfg.storage.weatherPrefix + coordKey(lat, lon);
  }

  function safeStorageGet(key) {
    try { return window.localStorage.getItem(key); } catch (error) { return null; }
  }

  function safeStorageSet(key, value) {
    try { window.localStorage.setItem(key, value); return true; } catch (error) { return false; }
  }

  function safeStorageRemove(key) {
    try { window.localStorage.removeItem(key); } catch (error) { /* storage unavailable */ }
  }

  function pruneWeatherCache(keepKey) {
    try {
      const entries = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (!key || key.indexOf(cfg.storage.weatherPrefix) !== 0) continue;
        let savedAt = 0;
        try {
          const parsed = JSON.parse(window.localStorage.getItem(key) || "null");
          savedAt = parsed && parsed.savedAt ? parsed.savedAt : 0;
        } catch (error) { savedAt = 0; }
        if (key !== keepKey && (Date.now() - savedAt > cfg.cacheMaxAgeMs || !savedAt)) {
          window.localStorage.removeItem(key);
        } else {
          entries.push({ key: key, savedAt: savedAt });
        }
      }
      entries.sort(function (a, b) { return b.savedAt - a.savedAt; });
      entries.slice(cfg.cacheMaxPlaces).forEach(function (entry) {
        window.localStorage.removeItem(entry.key);
      });
    } catch (error) { /* storage unavailable: caching is optional */ }
  }

  /**
   * A cached bundle must contain the same essentials as a live response.
   * Shallow "current/hourly/daily exist" checks are not enough: a corrupted
   * or incompatible entry would otherwise render empty values and block a
   * real refresh.
   */
  function isValidCachedBundle(bundle) {
    if (!bundle || typeof bundle !== "object") return false;
    const current = bundle.current;
    const hourly = bundle.hourly;
    const daily = bundle.daily;
    if (!current || typeof current !== "object" || !isFiniteNumber(current.temperature_2m)) return false;
    if (!hourly || typeof hourly !== "object" ||
        !Array.isArray(hourly.time) || !Array.isArray(hourly.temperature_2m) ||
        hourly.time.length === 0 || !hourly.temperature_2m.some(isFiniteNumber)) {
      return false;
    }
    if (!daily || typeof daily !== "object" ||
        !Array.isArray(daily.time) || daily.time.length === 0) {
      return false;
    }
    return true;
  }

  function getCachedWeather(lat, lon) {
    const key = cacheKeyFor(lat, lon);
    const raw = safeStorageGet(key);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || !isFiniteNumber(parsed.savedAt) || !isValidCachedBundle(parsed.bundle)) {
        safeStorageRemove(key);
        return null;
      }
      const age = Date.now() - parsed.savedAt;
      if (age < -60000 || age > cfg.cacheMaxAgeMs) {
        safeStorageRemove(key);
        return null;
      }
      return {
        bundle: parsed.bundle,
        place: parsed.place || null,
        savedAt: parsed.savedAt,
        fresh: age <= cfg.cacheTtlMs
      };
    } catch (error) {
      safeStorageRemove(key);
      return null;
    }
  }

  function saveCachedWeather(lat, lon, bundle, place, savedAt) {
    const key = cacheKeyFor(lat, lon);
    const payload = {
      savedAt: isFiniteNumber(savedAt) ? savedAt : Date.now(),
      place: place || null,
      bundle: {
        current: bundle.current,
        hourly: bundle.hourly,
        daily: bundle.daily,
        timezone: bundle.timezone || "",
        timezone_abbreviation: bundle.timezone_abbreviation || "",
        utc_offset_seconds: isFiniteNumber(bundle.utc_offset_seconds) ? bundle.utc_offset_seconds : 0
      }
    };
    let stored = safeStorageSet(key, JSON.stringify(payload));
    if (!stored) {
      pruneWeatherCache(key);
      stored = safeStorageSet(key, JSON.stringify(payload));
    } else {
      pruneWeatherCache(key);
    }
    return stored;
  }

  window.AtmosApi = Object.freeze({
    WeatherError: WeatherError,
    searchCity: searchCity,
    fetchForecast: fetchForecast,
    fetchWeather: fetchWeather,
    getCachedWeather: getCachedWeather,
    saveCachedWeather: saveCachedWeather
  });
})();
