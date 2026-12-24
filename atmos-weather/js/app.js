/* ============================================================================
   ATMOS — APPLICATION LAYER
   Wires events, state, caching and the API together. All network activity is
   routed through AtmosApi; all rendering goes through AtmosUI.
   ========================================================================== */
(function () {
  "use strict";

  const cfg = window.ATMOS_CONFIG;
  const api = window.AtmosApi;
  const W = window.AtmosWeather;
  const ui = window.AtmosUI;

  const state = {
    unit: cfg.defaultUnit === "f" ? "f" : "c",
    record: null,        // last successfully rendered { bundle, place, savedAt }
    view: null,          // normalised view model for that record
    screen: "skeleton",  // "skeleton" | "dashboard" | "error"
    loadingQuery: null,
    locating: false,
    menuOpen: false
  };

  let requestSeq = 0;
  let foregroundController = null;
  let backgroundController = null;
  let errorActions = { retry: null, backRecord: null, defaultPlace: null };

  const LOCATION_TOASTS = {
    GEOLOCATION_DENIED: "Location access is off. Allow it in your browser settings, or search for a city.",
    GEOLOCATION_UNAVAILABLE: "We couldn't pinpoint your location. Try again or search for a city.",
    GEOLOCATION_TIMEOUT: "Finding your location took too long. Try again or search for a city."
  };

  const GEO_TO_ERROR = {
    GEOLOCATION_DENIED: "GEOLOCATION_DENIED",
    GEOLOCATION_UNAVAILABLE: "GEOLOCATION_UNAVAILABLE",
    GEOLOCATION_TIMEOUT: "GEOLOCATION_TIMEOUT"
  };

  /* --------------------------------------------------------------- storage */

  function canonicalPlace(place) {
    return {
      name: typeof place.name === "string" ? place.name : "",
      state: typeof place.state === "string" ? place.state : "",
      countryCode: typeof place.countryCode === "string" ? place.countryCode : "",
      lat: Number(place.lat),
      lon: Number(place.lon)
    };
  }

  function isValidPlace(place) {
    return Boolean(place) &&
      typeof place.name === "string" && place.name.trim().length > 0 &&
      Number.isFinite(Number(place.lat)) && Number(place.lat) >= -90 && Number(place.lat) <= 90 &&
      Number.isFinite(Number(place.lon)) && Number(place.lon) >= -180 && Number(place.lon) <= 180;
  }

  function defaultPlace() {
    return canonicalPlace(cfg.defaultPlace);
  }

  function sameCoords(a, b) {
    if (!a || !b) return false;
    return Math.abs(Number(a.lat) - Number(b.lat)) < 0.001 &&
      Math.abs(Number(a.lon) - Number(b.lon)) < 0.001;
  }

  function isFresh(savedAt) {
    return Number.isFinite(savedAt) && (Date.now() - savedAt) <= cfg.cacheTtlMs;
  }

  function readSavedState() {
    try {
      const raw = window.localStorage.getItem(cfg.storage.stateKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return null;
      const unit = parsed.unit === "f" ? "f" : (parsed.unit === "c" ? "c" : null);
      const place = isValidPlace(parsed.place) ? canonicalPlace(parsed.place) : null;
      return { unit: unit, place: place };
    } catch (error) {
      return null;
    }
  }

  function saveState() {
    try {
      const payload = { unit: state.unit };
      if (state.record && isValidPlace(state.record.place)) payload.place = canonicalPlace(state.record.place);
      window.localStorage.setItem(cfg.storage.stateKey, JSON.stringify(payload));
    } catch (error) { /* storage is optional */ }
  }

  /* ---------------------------------------------------------- request control */

  function cancelPending() {
    if (foregroundController) {
      foregroundController.abort();
      foregroundController = null;
    }
    if (backgroundController) {
      backgroundController.abort();
      backgroundController = null;
    }
    requestSeq += 1;
    state.loadingQuery = null;
    return requestSeq;
  }

  function isCurrentToken(token) {
    return token === requestSeq;
  }

  function buildRecord(bundle, place, savedAt) {
    return { bundle: bundle, place: canonicalPlace(place), savedAt: savedAt };
  }

  /**
   * Render a validated record. Builds the view model first so a malformed
   * cached bundle throws before any state is changed.
   */
  function applyRecord(record, options) {
    const opts = options || {};
    const view = W.buildWeatherView(record.bundle, record.place, record.savedAt);
    state.record = record;
    state.view = view;
    state.screen = "dashboard";
    errorActions = { retry: null, backRecord: null, defaultPlace: null };

    const input = document.getElementById("city-input");
    if (input && (document.activeElement !== input || opts.source === "search")) {
      ui.setSearchValue(view.current.place.name);
    }
    ui.setUnit(state.unit);
    ui.renderDashboard(view, { announce: opts.announce !== false, subtle: opts.subtle === true });
    saveState();
  }

  function showFlowError(error, options) {
    const opts = options || {};
    const code = error && error.code ? error.code : "UNKNOWN";
    if (code === "ABORTED") return;

    const meta = (error && error.meta) || {};
    const backRecord = state.record;
    const backName = backRecord ? backRecord.place.name : "";
    const allowDefault = opts.allowDefault !== false && !backName;

    state.screen = "error";
    errorActions = {
      retry: typeof opts.retry === "function" ? opts.retry : null,
      backRecord: backRecord || null,
      defaultPlace: allowDefault ? defaultPlace() : null
    };

    ui.showError({
      code: code,
      meta: { query: opts.query || meta.query || "" },
      backName: backName,
      defaultName: allowDefault ? cfg.defaultPlace.name : ""
    });
  }

  /* ----------------------------------------------------------- initial load */

  function loadInitial(place, options) {
    const opts = options || {};
    const target = isValidPlace(place) ? canonicalPlace(place) : defaultPlace();
    const cached = api.getCachedWeather(target.lat, target.lon);

    if (cached && !opts.skipCache) {
      const cachedPlace = cached.place && isValidPlace(cached.place) ? cached.place : target;
      const record = buildRecord(cached.bundle, cachedPlace, cached.savedAt);
      try {
        applyRecord(record, { announce: false });
        if (!cached.fresh) refreshInBackground(record);
        return;
      } catch (error) {
        // Ignore a malformed cache entry and fetch fresh data instead.
      }
    }

    const token = cancelPending();
    const controller = new AbortController();
    foregroundController = controller;
    state.screen = "skeleton";
    state.locating = false;
    ui.setLocating(false);
    ui.setSearchBusy(true);
    ui.showSkeleton("Loading weather for " + target.name + "…");

    (async function () {
      try {
        const bundle = await api.fetchWeather(target.lat, target.lon, { signal: controller.signal });
        if (!isCurrentToken(token)) return;
        const savedAt = Date.now();
        const record = buildRecord(bundle, target, savedAt);
        api.saveCachedWeather(target.lat, target.lon, bundle, record.place, savedAt);
        applyRecord(record, {});
      } catch (error) {
        if (!isCurrentToken(token)) return;
        showFlowError(error, {
          retry: function () { loadInitial(target, { skipCache: true }); },
          allowDefault: !sameCoords(target, defaultPlace()),
          context: "initial"
        });
      } finally {
        if (isCurrentToken(token)) {
          ui.setSearchBusy(false);
          foregroundController = null;
        }
      }
    })();
  }

  async function refreshInBackground(record) {
    if (backgroundController) backgroundController.abort();
    const token = requestSeq;
    const controller = new AbortController();
    backgroundController = controller;

    try {
      const bundle = await api.fetchWeather(record.place.lat, record.place.lon, { signal: controller.signal });
      if (token !== requestSeq) return;
      if (state.screen !== "dashboard" || !state.record) return;
      if (!sameCoords(state.record.place, record.place)) return;

      const savedAt = Date.now();
      api.saveCachedWeather(record.place.lat, record.place.lon, bundle, record.place, savedAt);
      applyRecord(buildRecord(bundle, record.place, savedAt), { announce: false, subtle: true });
    } catch (error) {
      if (!error || error.code === "ABORTED") return;
      if (token !== requestSeq) return;
      if (state.screen === "dashboard" && state.record && sameCoords(state.record.place, record.place)) {
        ui.showToast("We couldn't refresh the weather just now. Showing your last update.", "error");
      }
    } finally {
      if (backgroundController === controller) backgroundController = null;
    }
  }

  /* ----------------------------------------------------------------- search */

  function normaliseQuery(value) {
    return String(value || "").trim().replace(/\s+/g, " ");
  }

  function queryMatchesCurrent(query) {
    if (!state.record) return false;
    const place = state.record.place;
    const q = query.toLowerCase();
    const city = place.name.toLowerCase();
    const code = (place.countryCode || "").toLowerCase();
    const region = (place.state || "").toLowerCase();
    if (q === city) return true;
    if (code && (q === city + ", " + code || q === city + " " + code)) return true;
    if (region && q === city + ", " + region) return true;
    return false;
  }

  /**
   * Fresh cache wins without a network call. Stale cache is refreshed, but is
   * used as a graceful fallback when the network fails.
   */
  async function requestPlaceWeather(place, signal) {
    const cached = api.getCachedWeather(place.lat, place.lon);
    if (cached && cached.fresh) {
      return { record: buildRecord(cached.bundle, place, cached.savedAt), fromCache: true };
    }

    try {
      const bundle = await api.fetchWeather(place.lat, place.lon, { signal: signal });
      const savedAt = Date.now();
      const record = buildRecord(bundle, place, savedAt);
      api.saveCachedWeather(place.lat, place.lon, bundle, record.place, savedAt);
      return { record: record, fromCache: false };
    } catch (error) {
      if (error && error.code === "ABORTED") throw error;
      if (cached) {
        return {
          record: buildRecord(cached.bundle, place, cached.savedAt),
          fromCache: true,
          staleFallback: true
        };
      }
      throw error;
    }
  }

  async function handleSearch(rawQuery) {
    const query = normaliseQuery(rawQuery);
    ui.setSearchError("");

    if (!query) {
      ui.setSearchError("Enter a city name to search.");
      ui.announce("Enter a city name to search.");
      const input = document.getElementById("city-input");
      if (input) input.focus();
      return;
    }

    const key = query.toLowerCase();
    if (state.loadingQuery === key) return; // identical request already in flight

    if (state.screen === "dashboard" && state.record && isFresh(state.record.savedAt) && queryMatchesCurrent(query)) {
      closeMenu();
      ui.setSearchValue(state.record.place.name);
      ui.announce("Already showing weather for " + state.record.place.name + ".");
      return;
    }

    closeMenu();
    const token = cancelPending();
    const controller = new AbortController();
    foregroundController = controller;
    state.loadingQuery = key;
    state.locating = false;
    state.screen = "skeleton";
    ui.setLocating(false);
    ui.setSearchBusy(true);
    ui.showSkeleton("Searching for " + query + "…");

    try {
      const place = await api.searchCity(query, { signal: controller.signal });
      if (!isCurrentToken(token)) return;
      ui.announce("Loading weather for " + place.name + "…");

      const result = await requestPlaceWeather(place, controller.signal);
      if (!isCurrentToken(token)) return;

      applyRecord(result.record, { source: "search" });
      if (result.staleFallback) {
        ui.showToast("Showing saved weather for " + result.record.place.name + ". We couldn't refresh it just now.", "error");
      }
    } catch (error) {
      if (!isCurrentToken(token)) return;
      showFlowError(error, {
        retry: function () { handleSearch(query); },
        allowDefault: true,
        query: query,
        context: "search"
      });
    } finally {
      if (isCurrentToken(token)) {
        state.loadingQuery = null;
        ui.setSearchBusy(false);
        foregroundController = null;
      }
    }
  }

  /* ------------------------------------------------------------- geolocation */

  function getBrowserPosition() {
    return new Promise(function (resolve, reject) {
      if (!("geolocation" in navigator) || !navigator.geolocation) {
        reject({ code: "GEOLOCATION_UNAVAILABLE" });
        return;
      }
      try {
        navigator.geolocation.getCurrentPosition(
          function (position) { resolve(position); },
          function (error) {
            let code = "GEOLOCATION_UNAVAILABLE";
            if (error && error.code === 1) code = "GEOLOCATION_DENIED";
            else if (error && error.code === 3) code = "GEOLOCATION_TIMEOUT";
            reject({ code: code });
          },
          {
            enableHighAccuracy: false,
            timeout: cfg.geolocationTimeoutMs,
            maximumAge: 5 * 60 * 1000
          }
        );
      } catch (error) {
        reject({ code: "GEOLOCATION_UNAVAILABLE" });
      }
    });
  }

  function showLocationFailure(code) {
    const safeCode = GEO_TO_ERROR[code] || "GEOLOCATION_UNAVAILABLE";
    if (state.screen === "dashboard" && state.record) {
      // Keep valid weather on screen; explain the location problem in a toast.
      ui.showToast(LOCATION_TOASTS[safeCode], "error");
      return;
    }
    const fakeError = { code: safeCode, meta: {} };
    showFlowError(fakeError, { retry: handleLocationClick, allowDefault: true, context: "location" });
  }

  function locationPlaceFallback(latitude, longitude) {
    return {
      name: "Your location",
      state: "",
      countryCode: "",
      lat: latitude,
      lon: longitude
    };
  }

  async function handleLocationClick() {
    if (state.locating) return;
    closeMenu();
    ui.setSearchError("");
    const token = cancelPending();

    state.loadingQuery = null;
    state.locating = true;
    ui.setSearchBusy(false);
    ui.setLocating(true);
    ui.announce("Finding your location…");

    let position;
    try {
      position = await getBrowserPosition();
    } catch (error) {
      if (!isCurrentToken(token)) return;
      state.locating = false;
      ui.setLocating(false);
      showLocationFailure(error && error.code);
      return;
    }

    if (!isCurrentToken(token)) return;

    const latitude = Number(position.coords.latitude);
    const longitude = Number(position.coords.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      state.locating = false;
      ui.setLocating(false);
      showLocationFailure("GEOLOCATION_UNAVAILABLE");
      return;
    }

    const cached = api.getCachedWeather(latitude, longitude);

    // Fresh cache: no network call at all.
    if (cached && cached.fresh) {
      state.locating = false;
      ui.setLocating(false);
      const place = cached.place && isValidPlace(cached.place)
        ? cached.place
        : locationPlaceFallback(latitude, longitude);
      const record = buildRecord(cached.bundle, place, cached.savedAt);
      try {
        applyRecord(record, { source: "location" });
        return;
      } catch (error) {
        // Malformed cache: fall through and request fresh data.
      }
    }

    // Already showing this location with recently fetched data.
    if (state.screen === "dashboard" && state.record && isFresh(state.record.savedAt) &&
        sameCoords(state.record.place, { lat: latitude, lon: longitude })) {
      state.locating = false;
      ui.setLocating(false);
      ui.announce("Already showing weather for your current location.");
      return;
    }

    state.locating = false;
    ui.setLocating(false);
    const controller = new AbortController();
    foregroundController = controller;
    state.screen = "skeleton";
    ui.setSearchBusy(true);
    ui.showSkeleton("Finding weather for your location…");

    try {
      const bundle = await api.fetchWeather(latitude, longitude, { signal: controller.signal });
      if (!isCurrentToken(token)) return;

      const place = locationPlaceFallback(latitude, longitude);
      const savedAt = Date.now();
      const record = buildRecord(bundle, place, savedAt);
      api.saveCachedWeather(latitude, longitude, bundle, record.place, savedAt);
      applyRecord(record, { source: "location" });
    } catch (error) {
      if (!isCurrentToken(token)) return;
      if (error && error.code === "ABORTED") return;

      // Stale cache fallback, when available, beats showing an error screen.
      if (cached) {
        try {
          const place = cached.place && isValidPlace(cached.place)
            ? cached.place
            : locationPlaceFallback(latitude, longitude);
          applyRecord(buildRecord(cached.bundle, place, cached.savedAt), { source: "location" });
          ui.showToast("Showing saved weather for your location. We couldn't refresh it just now.", "error");
          return;
        } catch (ignored) { /* fall through to error view */ }
      }

      showFlowError(error, {
        retry: handleLocationClick,
        allowDefault: true,
        context: "location"
      });
    } finally {
      if (isCurrentToken(token)) {
        state.locating = false;
        ui.setSearchBusy(false);
        ui.setLocating(false);
        foregroundController = null;
      }
    }
  }

  /* ------------------------------------------------------------------ units */

  function handleUnitChange(unit) {
    if (state.menuOpen) closeMenu();
    const next = unit === "f" ? "f" : "c";
    if (next === state.unit) return;
    state.unit = next;
    saveState();
    ui.setUnit(next);
    if (state.screen === "dashboard" && state.view) {
      ui.updateUnits(state.view, next, { animate: true });
    }
    ui.announce(next === "f" ? "Temperatures now shown in Fahrenheit." : "Temperatures now shown in Celsius.");
  }

  /* --------------------------------------------------------------- controls */

  function closeMenu() {
    if (!state.menuOpen) {
      ui.setMenuOpen(false);
      return;
    }
    state.menuOpen = false;
    ui.setMenuOpen(false);
  }

  function toggleMenu() {
    state.menuOpen = !state.menuOpen;
    ui.setMenuOpen(state.menuOpen);
    if (state.menuOpen) {
      const menu = document.getElementById("mobile-menu");
      const first = menu ? menu.querySelector("button:not([disabled])") : null;
      if (first && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        // Let the expand animation start before moving focus.
        window.setTimeout(function () { first.focus({ preventScroll: true }); }, 60);
      } else if (first) {
        first.focus({ preventScroll: true });
      }
    }
  }

  function handleErrorAction(action) {
    if (action === "retry") {
      const retry = errorActions.retry;
      if (typeof retry === "function") retry();
    } else if (action === "back") {
      const backRecord = errorActions.backRecord;
      if (backRecord) {
        cancelPending();
        state.locating = false;
        foregroundController = null;
        ui.setLocating(false);
        ui.setSearchBusy(false);
        applyRecord(backRecord, {});
      }
    } else if (action === "default") {
      const place = errorActions.defaultPlace || defaultPlace();
      loadInitial(place, { skipCache: false });
    }
  }

  function bindEvents() {
    const form = document.getElementById("search-form");
    const input = document.getElementById("city-input");
    const header = document.getElementById("site-header");
    const menuToggle = document.getElementById("menu-toggle");
    const quickCities = document.getElementById("quick-cities");
    const errorState = document.getElementById("error-state");

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      handleSearch(input.value);
    });

    input.addEventListener("input", function () {
      ui.setSearchError("");
    });

    // Unit toggles exist in the desktop bar and the mobile menu.
    document.querySelectorAll(".unit-btn").forEach(function (button) {
      button.addEventListener("click", function () {
        handleUnitChange(button.dataset.unit);
      });
    });

    // Location buttons exist in the desktop bar and the mobile menu.
    document.querySelectorAll(".js-location").forEach(function (button) {
      button.addEventListener("click", function () {
        handleLocationClick();
      });
    });

    if (menuToggle) {
      menuToggle.addEventListener("click", function (event) {
        event.stopPropagation();
        toggleMenu();
      });
    }

    if (quickCities) {
      quickCities.addEventListener("click", function (event) {
        const button = event.target.closest("[data-city]");
        if (!button) return;
        const city = button.dataset.city;
        ui.setSearchValue(city);
        closeMenu();
        handleSearch(city);
      });
    }

    if (errorState) {
      errorState.addEventListener("click", function (event) {
        const button = event.target.closest("[data-error-action]");
        if (!button) return;
        handleErrorAction(button.dataset.errorAction);
      });
    }

    document.addEventListener("click", function (event) {
      if (!state.menuOpen) return;
      if (header && header.contains(event.target)) return;
      closeMenu();
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && state.menuOpen) {
        closeMenu();
        if (menuToggle) menuToggle.focus();
      }
    });

    const desktopQuery = window.matchMedia("(min-width: 901px)");
    const onBreakpointChange = function (event) {
      if (event.matches) closeMenu();
    };
    if (typeof desktopQuery.addEventListener === "function") {
      desktopQuery.addEventListener("change", onBreakpointChange);
    } else if (typeof desktopQuery.addListener === "function") {
      desktopQuery.addListener(onBreakpointChange);
    }
  }

  /* ------------------------------------------------------------------- init */

  function init() {
    ui.init();
    bindEvents();

    const saved = readSavedState();
    if (saved && saved.unit) state.unit = saved.unit;
    ui.setUnit(state.unit);

    const startPlace = saved && saved.place ? saved.place : defaultPlace();
    loadInitial(startPlace, {});
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
