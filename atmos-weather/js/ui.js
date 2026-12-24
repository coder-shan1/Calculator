/* ============================================================================
   ATMOS — UI LAYER
   Owns DOM rendering, the illustrated weather icon set, theme switching,
   skeleton/error/toast views, unit updates and small interface behaviours.
   It never fetches data and never invents a weather value.
   ========================================================================== */
(function () {
  "use strict";

  const cfg = window.ATMOS_CONFIG;
  const W = window.AtmosWeather;

  const $ = function (id) { return document.getElementById(id); };
  const reduceMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const activeAnimations = new WeakMap();
  let activeView = null;
  let currentUnit = cfg.defaultUnit === "f" ? "f" : "c";
  let clockTimer = null;
  let currentTheme = "base";
  let activeBg = null;
  let inactiveBg = null;
  let lastRenderedPlaceName = "";

  const refs = {};

  const THEME_META_COLORS = {
    "base": "#061020",
    "clear-day": "#0a2a4e",
    "clear-night": "#050b1c",
    "clouds-day": "#1b2a3e",
    "clouds-night": "#0b1322",
    "rain": "#071c32",
    "snow": "#17334b",
    "thunderstorm": "#110e28",
    "mist": "#12242e"
  };

  /* ================================================================ ICONS ===
     Custom two-tone weather illustrations (not emoji, not icon fonts).
     Decorative: accompanying text always states the condition.
     ======================================================================== */

  function wrapTransform(transform, inner) {
    return transform ? '<g transform="' + transform + '">' + inner + "</g>" : inner;
  }

  function cloud(transform, extraClass, palette) {
    const colors = palette || ["#dce8f7", "#f3f8fe", "#c7d9ee", "#b7cde5"];
    const mark =
      '<g class="wx-cloud-float">' +
        '<g class="wx-cloud ' + (extraClass || "") + '">' +
          '<rect x="42" y="92" width="126" height="40" rx="20" fill="' + colors[0] + '"/>' +
          '<circle cx="72" cy="96" r="29" fill="' + colors[0] + '"/>' +
          '<circle cx="108" cy="80" r="37" fill="' + colors[1] + '"/>' +
          '<circle cx="146" cy="102" r="28" fill="' + colors[2] + '"/>' +
          '<rect x="44" y="106" width="124" height="22" rx="11" fill="' + colors[3] + '" opacity=".55"/>' +
        "</g>" +
      "</g>";
    return wrapTransform(transform, mark);
  }

  const sunRays =
    '<g class="wx-rays" stroke="#ffd185" stroke-width="7" stroke-linecap="round">' +
      '<line x1="100" y1="22" x2="100" y2="35"/><line x1="100" y1="137" x2="100" y2="150"/>' +
      '<line x1="36" y1="86" x2="49" y2="86"/><line x1="151" y1="86" x2="164" y2="86"/>' +
      '<line x1="146" y1="40" x2="137" y2="49"/><line x1="63" y1="123" x2="54" y2="132"/>' +
      '<line x1="146" y1="132" x2="137" y2="123"/><line x1="63" y1="49" x2="54" y2="40"/>' +
    "</g>";

  const sunCore =
    '<g class="wx-sun">' +
      '<circle cx="100" cy="86" r="56" fill="#ffcf7d" opacity=".12"/>' +
      '<circle cx="100" cy="86" r="42" fill="#ffd185" opacity=".2"/>' +
      '<circle cx="100" cy="86" r="34" fill="#ffd185"/>' +
      '<circle cx="89" cy="75" r="11" fill="#fff2d6" opacity=".62"/>' +
    "</g>";

  const sunScene = '<g class="wx-sun-float">' + sunRays + sunCore + "</g>";

  function moonScene(transform) {
    const scene =
      '<g class="wx-moon-float">' +
        '<circle cx="100" cy="86" r="53" fill="#e5e7ff" opacity=".1"/>' +
        '<g class="wx-moon">' +
          '<circle cx="100" cy="86" r="34" fill="#f4ecd8"/>' +
          '<circle cx="88" cy="76" r="8" fill="#d8cdb4" opacity=".55"/>' +
          '<circle cx="111" cy="98" r="5" fill="#d8cdb4" opacity=".45"/>' +
          '<circle cx="110" cy="72" r="3.5" fill="#d8cdb4" opacity=".45"/>' +
        "</g>" +
      "</g>" +
      '<path class="wx-star" d="M154 34l3.4 8.6 8.6 3.4-8.6 3.4-3.4 8.6-3.4-8.6-8.6-3.4 8.6-3.4z" fill="#e8ebff"/>' +
      '<path class="wx-star wx-star--sm" d="M40 52l2.3 5.7 5.7 2.3-5.7 2.3-2.3 5.7-2.3-5.7-5.7-2.3 5.7-2.3z" fill="#cdd4ff"/>' +
      '<circle class="wx-star wx-star--sm" cx="166" cy="70" r="2.4" fill="#dfe4ff"/>';
    return wrapTransform(transform, scene);
  }

  function drops(list) {
    return list.map(function (d) {
      return '<line class="wx-drop ' + (d[4] || "") + '" x1="' + d[0] + '" y1="' + d[1] + '" x2="' + (d[0] - 4) + '" y2="' + d[2] + '" stroke="' + (d[3] || "#8fd0ff") + '" stroke-width="' + (d[5] || 6) + '" stroke-linecap="round"/>';
    }).join("");
  }

  function flakes(list) {
    return list.map(function (f) {
      const x = f[0], y = f[1], r = f[2] || 6;
      return '<g class="wx-flake" stroke="#e7f5ff" stroke-width="2.6" stroke-linecap="round">' +
        '<line x1="' + (x - r) + '" y1="' + y + '" x2="' + (x + r) + '" y2="' + y + '"/>' +
        '<line x1="' + x + '" y1="' + (y - r) + '" x2="' + x + '" y2="' + (y + r) + '"/>' +
        '<line x1="' + (x - r * 0.72) + '" y1="' + (y - r * 0.72) + '" x2="' + (x + r * 0.72) + '" y2="' + (y + r * 0.72) + '"/>' +
        '<line x1="' + (x + r * 0.72) + '" y1="' + (y - r * 0.72) + '" x2="' + (x - r * 0.72) + '" y2="' + (y + r * 0.72) + '"/>' +
      "</g>";
    }).join("");
  }

  const ICON_BUILDERS = {
    "clear-day": function () { return sunScene; },
    "clear-night": function () { return moonScene(""); },
    "partly-day": function () {
      return wrapTransform("translate(28 -22) scale(.82)", sunScene) + cloud("translate(-10 24) scale(.88)");
    },
    "partly-night": function () {
      return moonScene("translate(26 -22) scale(.82)") + cloud("translate(-10 24) scale(.88)", "", ["#cdd7ec", "#e5ebf9", "#b8c6df", "#a8b9d4"]);
    },
    "overcast": function () {
      return cloud("translate(20 -10) scale(.82)", "wx-cloud--back", ["#91a4c1", "#aabdd8", "#8297b5", "#7388a7"]) +
        cloud("translate(-8 20) scale(.9)", "", ["#cdd9eb", "#e7eef8", "#b8c8df", "#a6bad4"]);
    },
    "rain": function () {
      return cloud("translate(0 -16)") +
        drops([[76, 134, 158, "#8fd0ff"], [101, 132, 160, "#a9dcff"], [126, 134, 158, "#8fd0ff"]]);
    },
    "drizzle": function () {
      return cloud("translate(0 -18)") +
        drops([[80, 138, 150, "#a9dcff", "", 5], [103, 136, 148, "#8fd0ff", "", 5], [126, 140, 154, "#a9dcff", "", 5]]);
    },
    "snow": function () {
      return cloud("translate(0 -16)", "", ["#d4e4f3", "#f0f7fd", "#bfd4e8", "#aec7df"]) +
        flakes([[78, 142, 7], [123, 140, 6], [148, 153, 5], [99, 157, 6]]);
    },
    "thunderstorm": function () {
      return cloud("translate(0 -16)", "wx-cloud--storm", ["#8e97bd", "#b8c0e3", "#7b84ac", "#69729a"]) +
        drops([[64, 134, 154, "#9bc7f5", "", 5], [142, 134, 154, "#9bc7f5", "", 5]]) +
        '<path class="wx-bolt" d="M108 116l-23 31h16l-8 23 29-35h-17l12-19z" fill="#ffd56e"/>';
    },
    "mist": function () {
      return cloud("translate(0 -26) scale(.9)", "wx-cloud--mist", ["#c6d5e2", "#e5edf4", "#b5c7d8", "#a6bbce"]) +
        '<g class="wx-fog" stroke="#e3eef6" stroke-linecap="round" fill="none">' +
          '<line x1="46" y1="136" x2="154" y2="136" stroke-width="6" opacity=".62"/>' +
          '<line x1="64" y1="150" x2="136" y2="150" stroke-width="6" opacity=".4"/>' +
          '<line x1="52" y1="163" x2="148" y2="163" stroke-width="5" opacity=".5"/>' +
        "</g>";
    }
  };

  function getWeatherIcon(iconKey, extraClass) {
    const builder = ICON_BUILDERS[iconKey] || ICON_BUILDERS.overcast;
    return '<svg class="wx-icon wx-icon--' + iconKey + " " + (extraClass || "") + '" viewBox="0 0 200 170" aria-hidden="true" focusable="false">' +
      builder() + "</svg>";
  }

  /* ============================================================== HELPERS === */

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === "function") {
      window.lucide.createIcons({
        attrs: { "aria-hidden": "true", "stroke-width": "1.8", focusable: "false" }
      });
    }
  }

  function prefersReducedMotion() {
    return reduceMotionQuery.matches;
  }

  function setScreen(name) {
    refs.skeleton.hidden = name !== "skeleton";
    refs.dashboard.hidden = name !== "dashboard";
    refs.errorState.hidden = name !== "error";
    refs.main.setAttribute("aria-busy", name === "skeleton" ? "true" : "false");
    if (name !== "dashboard") activeView = null;
  }

  function setTheme(theme) {
    if (!theme || theme === currentTheme) return;
    const nextActive = inactiveBg;
    const nextInactive = activeBg;
    if (nextActive && nextInactive) {
      // Cross-fade the old gradient (pinned inline) with the new theme.
      const computed = window.getComputedStyle(nextInactive);
      nextInactive.style.backgroundImage = computed.backgroundImage;
      nextInactive.style.backgroundColor = computed.backgroundColor;
      nextActive.style.backgroundImage = "";
      nextActive.style.backgroundColor = "";
      currentTheme = theme;
      document.body.dataset.theme = theme;
      nextActive.classList.add("is-active");
      nextInactive.classList.remove("is-active");
      activeBg = nextActive;
      inactiveBg = nextInactive;
    } else {
      currentTheme = theme;
      document.body.dataset.theme = theme;
    }
    const meta = $("meta-theme-color");
    if (meta) meta.setAttribute("content", THEME_META_COLORS[theme] || THEME_META_COLORS.base);
  }

  function resetTheme() {
    setTheme("base");
    document.body.dataset.group = "none";
    document.body.dataset.daytime = "day";
  }

  /* ============================================================ UNIT LOGIC === */

  function syncUnitButtons() {
    document.querySelectorAll(".unit-btn").forEach(function (button) {
      const isActive = button.dataset.unit === currentUnit;
      button.classList.toggle("is-active", isActive);
      button.setAttribute("aria-pressed", String(isActive));
    });
  }

  function setUnit(unit) {
    currentUnit = unit === "f" ? "f" : "c";
    syncUnitButtons();
  }

  function stopAnimation(el) {
    const running = activeAnimations.get(el);
    if (running) {
      window.cancelAnimationFrame(running.frame);
      activeAnimations.delete(el);
    }
  }

  function animateNumber(el, from, to, format, duration, rawToStore) {
    stopAnimation(el);
    const store = rawToStore || function (value) { return String(Math.round(value)); };
    if (prefersReducedMotion() || !Number.isFinite(from) || from === to || duration <= 0) {
      el.textContent = format(to);
      el.dataset.display = store(to);
      return;
    }
    const start = performance.now();
    const delta = to - from;
    const entry = { frame: 0 };
    activeAnimations.set(el, entry);

    function tick(now) {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const value = from + delta * eased;
      el.textContent = format(value);
      el.dataset.display = store(value);
      if (progress < 1) {
        entry.frame = window.requestAnimationFrame(tick);
      } else {
        el.textContent = format(to);
        el.dataset.display = store(to);
        activeAnimations.delete(el);
      }
    }
    entry.frame = window.requestAnimationFrame(tick);
  }

  function setStaticTemp(el, celsius, key, bare) {
    if (!el) return;
    el.dataset.tempC = String(celsius);
    el.dataset.tempKey = key;
    el.dataset.tempFormat = bare ? "bare" : "degree";
    el.dataset.display = String(W.roundTemp(celsius, currentUnit));
    el.textContent = W.formatTemp(celsius, currentUnit, bare);
  }

  function tempFormatFor(el) {
    const bare = el.dataset.tempFormat === "bare";
    return bare
      ? function (value) { return String(Math.round(value)); }
      : function (value) { return Math.round(value) + "°"; };
  }

  function updateDocumentTitle(view) {
    const c = view.current;
    const temp = W.roundTemp(c.temp, currentUnit) + (currentUnit === "f" ? "°F" : "°C");
    const condition = W.capitalise(c.description);
    document.title = (condition ? condition + ", " : "") + temp + " — " + c.place.name + " | ATMOS";
  }

  /**
   * Update every unit-dependent value in place (no refetch, no full re-render).
   */
  function updateUnits(view, unit, options) {
    if (unit) setUnit(unit);
    const opts = options || {};
    const animate = opts.animate !== false;
    const duration = animate ? 460 : 0;

    document.querySelectorAll("[data-temp-c]").forEach(function (el) {
      const celsius = parseFloat(el.dataset.tempC);
      if (!Number.isFinite(celsius)) return;
      const target = W.roundTemp(celsius, currentUnit);
      const previous = parseFloat(el.dataset.display);
      animateNumber(el, Number.isFinite(previous) ? previous : target, target, tempFormatFor(el), duration);
    });

    document.querySelectorAll("[data-speed-kmh]").forEach(function (el) {
      const kmh = parseFloat(el.dataset.speedKmh);
      if (!Number.isFinite(kmh)) return;
      const target = W.speedValue(kmh, currentUnit);
      const previous = parseFloat(el.dataset.display);
      animateNumber(el, Number.isFinite(previous) ? previous : target, target, function (v) { return String(Math.round(v)); }, duration);
    });

    document.querySelectorAll("[data-distance-km]").forEach(function (el) {
      const km = parseFloat(el.dataset.distanceKm);
      if (!Number.isFinite(km)) return;
      const target = W.distanceValue(km, currentUnit);
      const previous = parseFloat(el.dataset.display);
      const format = function (v) { return String(Number(v.toFixed(1))); };
      animateNumber(el, Number.isFinite(previous) ? previous : target, target, format, duration, format);
    });

    document.querySelectorAll("[data-speed-unit]").forEach(function (el) {
      el.textContent = currentUnit === "f" ? "mph" : "km/h";
    });
    document.querySelectorAll("[data-distance-unit]").forEach(function (el) {
      el.textContent = currentUnit === "f" ? "mi" : "km";
    });

    if (refs.currentUnit) refs.currentUnit.textContent = currentUnit === "f" ? "°F" : "°C";
    if (view) {
      if (refs.weatherSummary) refs.weatherSummary.textContent = W.buildWeatherSummary(view, currentUnit);
      updateDocumentTitle(view);
    }
  }

  /* ============================================================== CLOCK ==== */

  function formatUpdated(savedAt) {
    const seconds = Math.max(0, Math.floor((Date.now() - savedAt) / 1000));
    if (seconds < 45) return "Updated just now";
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return "Updated " + Math.max(1, minutes) + " min ago";
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return "Updated " + hours + " hr ago";
    const days = Math.floor(hours / 24);
    return "Updated " + days + " d ago";
  }

  function refreshClock() {
    if (!activeView) return;
    const c = activeView.current;
    const local = W.localNow(c);
    if (refs.localTime) refs.localTime.textContent = W.clockLabel(local);
    if (refs.localDate) refs.localDate.textContent = c.dateLabel;
    if (refs.updatedLabel) refs.updatedLabel.textContent = formatUpdated(c.clientFetchedAt);
  }

  function startClock() {
    refreshClock();
    if (!clockTimer) clockTimer = window.setInterval(refreshClock, 15000);
  }

  /* ============================================================== DETAILS === */

  function detailTile(config) {
    return '<article class="detail-card">' +
      '<div class="detail-top">' +
        '<span class="detail-label">' + escapeHtml(config.label) + "</span>" +
        '<span class="detail-icon"><i data-lucide="' + config.icon + '"></i></span>' +
      "</div>" +
      '<div class="detail-value">' + config.value + "</div>" +
      '<p class="detail-helper">' + config.helper + "</p>" +
      '<div class="detail-meter-slot' + (config.meter ? "" : " is-empty") + '" aria-hidden="true">' +
        (config.meter ? '<div class="detail-meter"><span style="width:' + config.meter + '%"></span></div>' : "") +
      "</div>" +
    "</article>";
  }

  function renderDetails(view) {
    const c = view.current;
    const tiles = [];

    if (Number.isFinite(c.humidity)) {
      const value = Math.max(0, Math.min(100, Math.round(c.humidity)));
      tiles.push(detailTile({
        label: "Humidity", icon: "droplet",
        value: value + "<span class=\"unit\">%</span>",
        helper: W.describeHumidity(c.humidity),
        meter: value
      }));
    } else {
      tiles.push(detailTile({ label: "Humidity", icon: "droplet", value: "—", helper: "Not reported", meter: null }));
    }

    if (Number.isFinite(c.windKmh)) {
      const speed = W.speedValue(c.windKmh, currentUnit);
      const direction = c.windDirection ? " from " + c.windDirection : "";
      tiles.push(detailTile({
        label: "Wind", icon: "wind",
        value: '<span data-speed-kmh="' + c.windKmh + '" data-display="' + speed + '">' + speed + '</span><span class="unit" data-speed-unit>' + (currentUnit === "f" ? "mph" : "km/h") + "</span>",
        helper: escapeHtml(c.windLabel + direction),
        meter: null
      }));
    } else {
      tiles.push(detailTile({ label: "Wind", icon: "wind", value: "—", helper: "Not reported", meter: null }));
    }

    if (Number.isFinite(c.precipMm)) {
      tiles.push(detailTile({
        label: "Precipitation", icon: "cloud-rain",
        value: W.formatPrecipitation(c.precipMm) + '<span class="unit">mm</span>',
        helper: W.describePrecipitation(c.precipMm),
        meter: null
      }));
    } else {
      tiles.push(detailTile({ label: "Precipitation", icon: "cloud-rain", value: "—", helper: "Not reported", meter: null }));
    }

    if (Number.isFinite(c.pressure)) {
      tiles.push(detailTile({
        label: "Pressure", icon: "gauge",
        value: Math.round(c.pressure) + '<span class="unit">hPa</span>',
        helper: W.describePressure(c.pressure),
        meter: null
      }));
    } else {
      tiles.push(detailTile({ label: "Pressure", icon: "gauge", value: "—", helper: "Not reported", meter: null }));
    }

    if (Number.isFinite(c.visibilityKm)) {
      const distance = W.distanceValue(c.visibilityKm, currentUnit);
      tiles.push(detailTile({
        label: "Visibility", icon: "eye",
        value: '<span data-distance-km="' + c.visibilityKm + '" data-display="' + distance + '">' + distance + '</span><span class="unit" data-distance-unit>' + (currentUnit === "f" ? "mi" : "km") + "</span>",
        helper: W.describeVisibility(c.visibilityKm),
        meter: Math.max(4, Math.min(100, (c.visibilityKm / 10) * 100))
      }));
    } else {
      tiles.push(detailTile({ label: "Visibility", icon: "eye", value: "—", helper: "Not reported", meter: null }));
    }

    if (Number.isFinite(c.clouds)) {
      const clouds = Math.max(0, Math.min(100, Math.round(c.clouds)));
      tiles.push(detailTile({
        label: "Cloud cover", icon: "cloud",
        value: clouds + '<span class="unit">%</span>',
        helper: W.describeClouds(c.clouds),
        meter: clouds
      }));
    } else {
      tiles.push(detailTile({ label: "Cloud cover", icon: "cloud", value: "—", helper: "Not reported", meter: null }));
    }

    // UV comes from the same Open-Meteo forecast; omit the tile if unavailable.
    if (Number.isFinite(c.uvIndex)) {
      const uv = Math.max(0, Math.min(20, c.uvIndex));
      tiles.push(detailTile({
        label: "UV index", icon: "sun",
        value: '<span data-uv-value>' + escapeHtml(uv) + "</span>",
        helper: W.describeUv(uv),
        meter: Math.max(4, Math.min(100, (uv / 11) * 100))
      }));
    }

    refs.detailGrid.dataset.count = String(tiles.length);
    refs.detailGrid.innerHTML = tiles.join("");
  }

  /* =============================================================== HOURLY === */

  function renderHourly(view) {
    const items = view.hourly;
    refs.hourlyTrack.innerHTML = items.map(function (hour) {
      const pop = hour.popPercent;
      const popClass = pop && pop > 0 ? "" : " is-quiet";
      const desc = hour.description ? '<span class="sr-only">, ' + escapeHtml(hour.description) + "</span>" : "";
      const precipWord = hour.group === "snow" ? "snow"
        : (hour.group === "rain" || hour.group === "thunderstorm" ? "rain" : "precipitation");
      const rainLabel = pop === null ? "Chance of " + precipWord + " unavailable" : pop + "% chance of " + precipWord;
      return '<li class="hour-item' + (hour.isNext ? " is-next" : "") + '">' +
        '<div class="hour-head">' +
          '<span class="hour-flag' + (hour.isNext ? "" : " is-ghost") + '"' + (hour.isNext ? "" : ' aria-hidden="true"') + ">Next</span>" +
          '<time class="hour-time" datetime="' + escapeHtml(hour.dateKey) + 'T' + escapeHtml(hour.timeLabel) + '">' + escapeHtml(hour.timeLabel) + "</time>" +
          '<span class="hour-day">' + escapeHtml(hour.dayLabel) + "</span>" +
        "</div>" +
        '<div class="hour-icon">' + getWeatherIcon(hour.iconKey, "wx-icon--hour") + desc + "</div>" +
        '<span class="hour-temp" data-temp-c="' + hour.temp + '" data-temp-key="hour-' + hour.dt + '" data-temp-format="degree" data-display="' + W.roundTemp(hour.temp, currentUnit) + '">' + W.formatTemp(hour.temp, currentUnit) + "</span>" +
        '<span class="hour-rain' + popClass + '" title="' + rainLabel + '" aria-label="' + rainLabel + '"><i data-lucide="droplet"></i>' + (pop === null ? "—" : pop + "%") + "</span>" +
      "</li>";
    }).join("");

    refs.hourlyScroller.scrollLeft = 0;
    window.requestAnimationFrame(updateHourlyScrollButtons);
  }

  function updateHourlyScrollButtons() {
    if (!refs.hourlyScroller || !refs.hourlyPrev || !refs.hourlyNext) return;
    const scroller = refs.hourlyScroller;
    const maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    refs.hourlyPrev.disabled = scroller.scrollLeft <= 2;
    refs.hourlyNext.disabled = scroller.scrollLeft >= maxScroll - 2;
  }

  function scrollHourly(direction) {
    if (!refs.hourlyScroller) return;
    const amount = Math.max(240, Math.round(refs.hourlyScroller.clientWidth * 0.7));
    refs.hourlyScroller.scrollBy({
      left: direction * amount,
      behavior: prefersReducedMotion() ? "auto" : "smooth"
    });
  }

  /* ================================================================ DAILY === */

  function renderDaily(view) {
    refs.dailyList.innerHTML = view.daily.map(function (day) {
      const lowText = W.formatTemp(day.low, currentUnit);
      const highText = W.formatTemp(day.high, currentUnit);
      const pop = day.popPercent;
      const popClass = pop && pop > 0 ? "" : " is-quiet";
      const popText = pop === null ? "—" : pop + "%";
      const precipWord = day.group === "snow" ? "snow"
        : (day.group === "rain" || day.group === "thunderstorm" ? "rain" : "precipitation");
      return '<li class="day-row' + (day.isToday ? " is-today" : "") + '">' +
        '<div class="day-date">' +
          '<span class="day-name"><span class="day-name-long">' + escapeHtml(day.dayName) + '</span><span class="day-name-short">' + escapeHtml(day.shortDay) + "</span></span>" +
          '<span class="day-sub">' + escapeHtml(day.dateLabel) + "</span>" +
        "</div>" +
        '<div class="day-condition">' +
          '<span class="day-icon">' + getWeatherIcon(day.iconKey, "wx-icon--day") + "</span>" +
          '<span class="day-desc">' + (day.description ? escapeHtml(W.capitalise(day.description)) : "Not reported") + "</span>" +
        "</div>" +
        '<div class="day-rain' + popClass + '" title="Chance of ' + precipWord + '" aria-label="' + (pop === null ? "Chance of " + precipWord + " unavailable" : pop + "% chance of " + precipWord) + '"><i data-lucide="droplet"></i><span>' + popText + "</span></div>" +
        '<div class="day-range" role="img" aria-label="Low ' + lowText + ", high " + highText + '">' +
          '<span class="range-low" data-temp-c="' + day.low + '" data-temp-key="day-' + escapeHtml(day.dateKey) + '-low" data-temp-format="degree" data-display="' + W.roundTemp(day.low, currentUnit) + '">' + lowText + "</span>" +
          '<span class="range-track" aria-hidden="true"><span class="range-fill" style="left:' + day.rangeLeft + "%;width:" + day.rangeWidth + '%"></span></span>' +
          '<span class="range-high" data-temp-c="' + day.high + '" data-temp-key="day-' + escapeHtml(day.dateKey) + '-high" data-temp-format="degree" data-display="' + W.roundTemp(day.high, currentUnit) + '">' + highText + "</span>" +
        "</div>" +
      "</li>";
    }).join("");
  }

  /* ============================================================== INSIGHTS === */

  function renderInsights(view) {
    const insights = view.insights;
    const chance = insights.rainChance;
    const noun = insights.precipNoun === "snow" || insights.precipNoun === "precipitation"
      ? insights.precipNoun
      : "rain";
    const heading = noun === "snow" ? "Chance of snow"
      : (noun === "precipitation" ? "Chance of precipitation" : "Chance of rain");
    const gaugeValue = Number.isFinite(chance) ? Math.max(0, Math.min(100, chance)) : 0;
    if (refs.rainTitle) refs.rainTitle.textContent = heading;
    refs.rainGauge.style.setProperty("--rain", gaugeValue);
    refs.rainGauge.setAttribute("aria-label", Number.isFinite(chance)
      ? chance + "% chance of " + noun + " in the next 24 hours"
      : "Chance of " + noun + " unavailable");
    refs.rainChance.textContent = Number.isFinite(chance) ? chance + "%" : "—";
    refs.rainWindow.textContent = insights.rainWindowLabel;
    refs.daylightDuration.textContent = insights.daylightLabel;

    if (insights.wettestDay) {
      refs.wettestDay.innerHTML = escapeHtml(insights.wettestDay.label) + ' <span class="pop-chip">' + insights.wettestDay.popPercent + "%</span>";
    } else {
      refs.wettestDay.textContent = insights.wettestDayText || "—";
    }

    refs.weatherSummary.textContent = W.buildWeatherSummary(view, currentUnit);
  }

  /* ============================================================== DASHBOARD === */

  function applyThemeForCurrent(current) {
    const theme = current.theme || "clouds-day";
    setTheme(theme);
    document.body.dataset.group = current.group || "clouds";
    document.body.dataset.daytime = current.isDay ? "day" : "night";
  }

  function renderDashboard(view, options) {
    const opts = options || {};
    const subtle = opts.subtle === true;
    const c = view.current;
    const previousPlace = lastRenderedPlaceName;
    const previousHourlyScroll = subtle && refs.hourlyScroller ? refs.hourlyScroller.scrollLeft : 0;

    applyThemeForCurrent(c);

    refs.placeName.textContent = c.place.name;
    refs.placeRegion.textContent = c.place.regionLine || "";
    refs.placeRegion.hidden = !c.place.regionLine;
    refs.conditionText.textContent = c.description ? W.capitalise(c.description) : "Conditions unavailable";
    refs.localDate.textContent = c.dateLabel;
    refs.heroArt.innerHTML = getWeatherIcon(c.iconKey, "hero-art-svg");

    // Hero temperature: number + separate unit, counts up on each fresh render.
    const heroTemp = W.roundTemp(c.temp, currentUnit);
    refs.currentTemp.dataset.tempC = String(c.temp);
    refs.currentTemp.dataset.tempFormat = "bare";
    refs.currentTemp.dataset.tempKey = "hero";
    refs.currentTemp.dataset.display = String(heroTemp);
    refs.currentTemp.textContent = String(heroTemp);
    if (!subtle && !prefersReducedMotion()) {
      refs.currentTemp.dataset.display = "0";
      animateNumber(refs.currentTemp, 0, heroTemp, function (v) { return String(Math.round(v)); }, previousPlace && previousPlace !== c.place.name ? 760 : 620);
    }

    if (c.feelsLike !== null) {
      setStaticTemp(refs.feelsLike, c.feelsLike, "feels", false);
    } else {
      refs.feelsLike.dataset.tempKey = "feels";
      refs.feelsLike.dataset.tempFormat = "degree";
      delete refs.feelsLike.dataset.tempC;
      refs.feelsLike.dataset.display = "";
      refs.feelsLike.textContent = "—";
    }
    setStaticTemp(refs.todayHigh, view.today.high, "today-high", false);
    setStaticTemp(refs.todayLow, view.today.low, "today-low", false);
    refs.sunriseTime.textContent = c.sunriseLabel;
    refs.sunsetTime.textContent = c.sunsetLabel;
    refs.currentUnit.textContent = currentUnit === "f" ? "°F" : "°C";

    renderDetails(view);
    renderHourly(view);
    if (subtle && previousHourlyScroll > 0) refs.hourlyScroller.scrollLeft = previousHourlyScroll;
    renderDaily(view);
    renderInsights(view);

    activeView = view;
    lastRenderedPlaceName = c.place.name;

    if (!subtle) refs.dashboard.classList.remove("is-revealed");
    setScreen("dashboard");
    if (!subtle) {
      // Force a style flush so the entrance animation restarts for a new city.
      void refs.dashboard.offsetWidth;
      refs.dashboard.classList.add("is-revealed");
    }

    refreshIcons();
    syncUnitButtons();
    updateDocumentTitle(view);
    startClock();
    updateHourlyScrollButtons();

    if (opts.announce !== false) {
      announce(W.capitalise(c.description || "Weather") + " in " + c.place.name + ", " + W.formatTempWithUnit(c.temp, currentUnit) + ".");
    }
  }

  /* ================================================================= VIEWS === */

  function showSkeleton(message) {
    setScreen("skeleton");
    refs.skeleton.hidden = false;
    if (message) announce(message);
  }

  function getErrorCopy(code, meta) {
    const info = meta || {};
    const query = info.query ? "&ldquo;" + escapeHtml(info.query) + "&rdquo;" : "that place";
    switch (code) {
      case "CITY_NOT_FOUND":
        return {
          icon: "map-pin-off", eyebrow: "No match", title: "We couldn't find that place",
          message: "We couldn't find " + query + ". Check the spelling, or try a nearby larger town.",
          hint: "", retryable: false
        };
      case "NETWORK_ERROR":
        return {
          icon: "wifi-off", eyebrow: "Connection interrupted", title: "We can't reach the weather service",
          message: "Check your internet connection and try again. If you're offline, reconnect and retry.",
          hint: "", retryable: true
        };
      case "TIMEOUT":
        return {
          icon: "clock", eyebrow: "Request timed out", title: "This is taking longer than it should",
          message: "The weather service didn't respond in time. Check your connection and try again.",
          hint: "", retryable: true
        };
      case "RATE_LIMITED":
        return {
          icon: "hourglass", eyebrow: "Too many requests", title: "We need to pause for a moment",
          message: "The weather service is receiving too many requests right now. Wait a minute, then try again.",
          hint: "", retryable: true
        };
      case "SERVICE_UNAVAILABLE":
      case "HTTP_ERROR":
        return {
          icon: "cloud-off", eyebrow: "Service hiccup", title: "The weather service is temporarily unavailable",
          message: "Open-Meteo isn't responding properly right now. Please try again in a moment.",
          hint: "", retryable: true
        };
      case "INVALID_RESPONSE":
        return {
          icon: "cloud-off", eyebrow: "Data unavailable", title: "The weather data came back incomplete",
          message: "We couldn't read the latest conditions for this location. Please try again in a moment.",
          hint: "", retryable: true
        };
      case "GEOLOCATION_DENIED":
        return {
          icon: "locate-off", eyebrow: "Location unavailable", title: "Location access is turned off",
          message: "Your browser blocked location access. Allow it for this site in your browser settings, or search for a city above.",
          hint: "", retryable: true
        };
      case "GEOLOCATION_UNAVAILABLE":
        return {
          icon: "map-pin-off", eyebrow: "Location unavailable", title: "We couldn't pinpoint your location",
          message: "Your device couldn't determine a location right now. Try again, or search for a city above.",
          hint: "", retryable: true
        };
      case "GEOLOCATION_TIMEOUT":
        return {
          icon: "compass", eyebrow: "Location unavailable", title: "Finding your location took too long",
          message: "Try again, or simply search for a city in the bar above.",
          hint: "", retryable: true
        };
      default:
        return {
          icon: "cloud-off", eyebrow: "Something went wrong", title: "We couldn't load the weather",
          message: "An unexpected problem got in the way. Please try again — it usually works on the second attempt.",
          hint: "", retryable: true
        };
    }
  }

  function showError(info) {
    const data = info || {};
    const copy = getErrorCopy(data.code || "UNKNOWN", data.meta || {});
    const buttons = [];

    if (copy.retryable) {
      buttons.push('<button class="btn btn--primary" type="button" data-error-action="retry"><i data-lucide="refresh-cw"></i><span>' + escapeHtml(copy.retryLabel || "Try again") + "</span></button>");
    }
    if (data.backName) {
      buttons.push('<button class="btn btn--soft" type="button" data-error-action="back"><i data-lucide="arrow-left"></i><span>Back to ' + escapeHtml(data.backName) + "</span></button>");
    } else if (data.defaultName) {
      buttons.push('<button class="btn btn--soft" type="button" data-error-action="default"><i data-lucide="map-pin"></i><span>View ' + escapeHtml(data.defaultName) + "</span></button>");
    }

    refs.errorState.innerHTML =
      '<div class="error-visual" aria-hidden="true"><span class="error-orbit"></span><span class="error-icon"><i data-lucide="' + copy.icon + '"></i></span></div>' +
      '<p class="eyebrow">' + escapeHtml(copy.eyebrow) + "</p>" +
      '<h1 id="error-title">' + escapeHtml(copy.title) + "</h1>" +
      '<p class="error-message">' + copy.message + "</p>" +
      (buttons.length ? '<div class="error-actions">' + buttons.join("") + "</div>" : "") +
      (copy.hint ? '<p class="error-hint"><i data-lucide="info"></i><span>' + escapeHtml(copy.hint) + "</span></p>" : "");

    resetTheme();
    refs.dashboard.classList.remove("is-revealed");
    setScreen("error");
    document.title = "Weather unavailable | ATMOS";
    refreshIcons();
    announce(copy.title + ". " + refs.errorState.querySelector(".error-message").textContent);
    window.requestAnimationFrame(function () {
      refs.errorState.classList.remove("is-visible");
      void refs.errorState.offsetWidth;
      refs.errorState.classList.add("is-visible");
    });
  }

  /* ================================================================ TOASTS === */

  function dismissToast(toast) {
    if (!toast || !toast.parentNode) return;
    toast.classList.add("is-leaving");
    window.setTimeout(function () {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 280);
  }

  function showToast(message, type) {
    const region = refs.toastRegion;
    if (!region) return;
    const kind = type === "error" ? "error" : "info";
    const toast = document.createElement("div");
    toast.className = "toast toast--" + kind;
    toast.setAttribute("role", kind === "error" ? "alert" : "status");
    toast.innerHTML =
      '<span class="toast-icon"><i data-lucide="' + (kind === "error" ? "triangle-alert" : "info") + '"></i></span>' +
      '<p class="toast-text"></p>' +
      '<button class="toast-close" type="button" aria-label="Dismiss notification"><i data-lucide="x"></i></button>';
    toast.querySelector(".toast-text").textContent = message;

    while (region.children.length >= 3) region.removeChild(region.firstElementChild);
    region.appendChild(toast);
    refreshIcons();

    const timer = window.setTimeout(function () { dismissToast(toast); }, 6500);
    toast.querySelector(".toast-close").addEventListener("click", function () {
      window.clearTimeout(timer);
      dismissToast(toast);
    });
    toast.addEventListener("mouseenter", function () { window.clearTimeout(timer); }, { once: true });
  }

  /* ========================================================== SMALL UI STATES === */

  function setSearchError(message) {
    const errorEl = refs.searchError;
    const input = refs.cityInput;
    if (!errorEl || !input) return;
    if (message) {
      errorEl.textContent = message;
      errorEl.hidden = false;
      input.setAttribute("aria-invalid", "true");
      refs.searchForm.classList.add("has-error");
    } else {
      errorEl.textContent = "";
      errorEl.hidden = true;
      input.removeAttribute("aria-invalid");
      refs.searchForm.classList.remove("has-error");
    }
  }

  function setSearchValue(value) {
    if (refs.cityInput) refs.cityInput.value = value || "";
  }

  function setSearchBusy(isBusy) {
    if (!refs.searchForm) return;
    refs.searchForm.classList.toggle("is-busy", Boolean(isBusy));
    refs.searchForm.setAttribute("aria-busy", String(Boolean(isBusy)));
  }

  function setLocating(isLocating) {
    document.querySelectorAll(".js-location").forEach(function (button) {
      const label = button.querySelector(".btn-label");
      if (label && !button.dataset.idleLabel) button.dataset.idleLabel = label.textContent;
      button.disabled = Boolean(isLocating);
      button.classList.toggle("is-locating", Boolean(isLocating));
      button.setAttribute("aria-busy", String(Boolean(isLocating)));
      if (label) label.textContent = isLocating ? "Locating…" : (button.dataset.idleLabel || "My location");
    });
  }

  function setMenuOpen(isOpen) {
    const toggle = $("menu-toggle");
    const menu = $("mobile-menu");
    if (!toggle || !menu) return;
    toggle.setAttribute("aria-expanded", String(isOpen));
    toggle.setAttribute("aria-label", isOpen ? "Close menu" : "Open menu");
    menu.classList.toggle("is-open", isOpen);
    menu.setAttribute("aria-hidden", String(!isOpen));
    if (isOpen) menu.removeAttribute("inert");
    else menu.setAttribute("inert", "");
    document.body.classList.toggle("menu-open", isOpen);
  }

  function announce(message) {
    const region = refs.liveRegion;
    if (!region) return;
    region.textContent = "";
    window.setTimeout(function () { region.textContent = message; }, 30);
  }

  function populateQuickCities() {
    const container = $("quick-cities");
    if (!container) return;
    container.innerHTML = (cfg.quickCities || []).map(function (city) {
      return '<button class="quick-city" type="button" data-city="' + escapeHtml(city) + '">' + escapeHtml(city) + "</button>";
    }).join("");
  }

  /* ================================================================== INIT === */

  function cacheRefs() {
    refs.main = $("main-content");
    refs.skeleton = $("skeleton");
    refs.dashboard = $("dashboard");
    refs.errorState = $("error-state");
    refs.liveRegion = $("live-region");
    refs.searchForm = $("search-form");
    refs.cityInput = $("city-input");
    refs.searchError = $("search-error");
    refs.searchButton = $("search-button");
    refs.detailGrid = $("detail-grid");
    refs.placeName = $("place-name");
    refs.placeRegion = $("place-region");
    refs.localDate = $("local-date");
    refs.localTime = $("local-time");
    refs.updatedLabel = $("updated-label");
    refs.conditionText = $("condition-text");
    refs.currentTemp = $("current-temp");
    refs.currentUnit = $("current-unit");
    refs.feelsLike = $("feels-like");
    refs.heroArt = $("hero-art");
    refs.todayHigh = $("today-high");
    refs.todayLow = $("today-low");
    refs.sunriseTime = $("sunrise-time");
    refs.sunsetTime = $("sunset-time");
    refs.hourlyScroller = $("hourly-scroller");
    refs.hourlyTrack = $("hourly-track");
    refs.hourlyPrev = $("hourly-prev");
    refs.hourlyNext = $("hourly-next");
    refs.dailyList = $("daily-list");
    refs.rainGauge = $("rain-gauge");
    refs.rainTitle = $("rain-title");
    refs.rainChance = $("rain-chance");
    refs.rainWindow = $("rain-window");
    refs.daylightDuration = $("daylight-duration");
    refs.wettestDay = $("wettest-day");
    refs.weatherSummary = $("weather-summary");
    refs.toastRegion = $("toast-region");
    refs.footerYear = $("footer-year");
    refs.bgA = document.querySelector(".atmosphere-bg--a");
    refs.bgB = document.querySelector(".atmosphere-bg--b");
  }

  function init() {
    cacheRefs();
    activeBg = refs.bgA;
    inactiveBg = refs.bgB;
    currentTheme = document.body.dataset.theme || "base";
    currentUnit = cfg.defaultUnit === "f" ? "f" : "c";

    if (refs.footerYear) refs.footerYear.textContent = String(new Date().getFullYear());
    populateQuickCities();
    syncUnitButtons();
    refreshIcons();

    if (refs.hourlyScroller) {
      refs.hourlyScroller.addEventListener("scroll", updateHourlyScrollButtons, { passive: true });
    }
    if (refs.hourlyPrev) refs.hourlyPrev.addEventListener("click", function () { scrollHourly(-1); });
    if (refs.hourlyNext) refs.hourlyNext.addEventListener("click", function () { scrollHourly(1); });
    window.addEventListener("resize", updateHourlyScrollButtons, { passive: true });
  }

  window.AtmosUI = Object.freeze({
    init: init,
    setUnit: setUnit,
    updateUnits: updateUnits,
    showSkeleton: showSkeleton,
    renderDashboard: renderDashboard,
    showError: showError,
    getErrorCopy: getErrorCopy,
    showToast: showToast,
    setSearchError: setSearchError,
    setSearchValue: setSearchValue,
    setSearchBusy: setSearchBusy,
    setLocating: setLocating,
    setMenuOpen: setMenuOpen,
    announce: announce,
    getWeatherIcon: getWeatherIcon
  });
})();
