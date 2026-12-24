/* ============================================================================
   ATMOS — API CONFIGURATION
   ----------------------------------------------------------------------------
   Weather data and place search are provided by Open-Meteo:
     https://open-meteo.com/

   The free non-commercial Open-Meteo endpoints require no API key, so there
   is no secret to paste here and no key exposed in front-end code.
   ========================================================================== */

const ATMOS_CONFIG = Object.freeze({
  endpoints: Object.freeze({
    geocodeCity: "https://geocoding-api.open-meteo.com/v1/search",
    forecast: "https://api.open-meteo.com/v1/forecast"
  }),

  // Open-Meteo is queried in metric units. Temperatures, wind and visibility
  // are converted in the browser, so unit switching makes no network request.
  apiUnits: Object.freeze({
    temperature: "celsius",
    windSpeed: "kmh",
    precipitation: "mm"
  }),

  defaultUnit: "c",
  forecastDays: 7,

  // Shown on first visit, or when the "London" recovery action is used.
  defaultPlace: Object.freeze({
    name: "London",
    state: "England",
    countryCode: "GB",
    lat: 51.5072,
    lon: -0.1276
  }),

  // Quick city shortcuts in the mobile navigation.
  quickCities: Object.freeze(["London", "New York", "Tokyo", "Paris", "Sydney"]),

  // Networking
  requestTimeoutMs: 12000,
  geolocationTimeoutMs: 10000,

  // Caching (raw Open-Meteo payloads are cached in localStorage)
  cacheTtlMs: 10 * 60 * 1000,       // 10 minutes: treat cached weather as fresh
  cacheMaxAgeMs: 6 * 60 * 60 * 1000, // 6 hours: older cache entries are discarded
  cacheMaxPlaces: 6,

  // Forecast display limits
  maxHourlyItems: 8,
  maxDailyItems: 7,

  storage: Object.freeze({
    prefix: "atmos:v2:",
    stateKey: "atmos:v2:state",
    weatherPrefix: "atmos:v2:weather:"
  })
});

// Expose the configuration to the other scripts (classic scripts, no bundler).
window.ATMOS_CONFIG = ATMOS_CONFIG;
