# ATMOS — Weather, refined

ATMOS is a responsive, vanilla HTML/CSS/JavaScript weather dashboard powered by
[Open-Meteo](https://open-meteo.com/). It needs **no API key** and has **no build
step** — open it through any static web server and it runs.

## Run locally

From the project root:

```bash
cd atmos-weather
python3 -m http.server 8765
```

Then open <http://localhost:8765/>.

Serving over HTTP is recommended (rather than opening `index.html` directly)
so geolocation and browser storage behave consistently. Any static server works.

## Data sources

ATMOS calls two free Open-Meteo APIs directly from the browser:

| Purpose | Endpoint |
| --- | --- |
| City search | `https://geocoding-api.open-meteo.com/v1/search` |
| Weather forecast | `https://api.open-meteo.com/v1/forecast` |

- **Search** sends `name`, `count=10`, `language=en`, `format=json` and uses the
  first valid match. Queries such as `"London, UK"` or `"Portland, Oregon"` are
  split on the comma and filtered against each result's region, country and
  country code. Each result is normalised to a place with name, region
  (`admin1`), country code and coordinates.
- **Forecast** is a single request per location with `timezone=auto` and
  `forecast_days=7`. It asks for current conditions, hourly fields and daily
  fields in metric units (`celsius`, `kmh`, `mm`). One response supplies the
  current weather, next 8 hourly slots, 7 daily rows, precipitation chance,
  sunrise/sunset, daylight duration and UV index.
- **Geolocation** reads browser coordinates and requests the forecast directly
  for those coordinates. Open-Meteo's geocoding API does not offer reverse
  geocoding, so the place label falls back to "Your location" without an extra
  third-party service.

## Features

- Current conditions with apparent temperature, condition label, high/low,
  sunrise/sunset and an animated illustrated weather icon.
- Weather details: humidity, wind speed/direction and gusts, current
  precipitation, pressure, visibility, cloud cover and UV index when reported.
- Next 8 hours, aligned to the location's local time, plus a 7-day forecast
  with daily condition icons, rain chance and relative temperature range bars.
- Rain overview for the next 24 hours, daylight length, wettest day ahead and
  an auto-generated summary written from the normalised data.
- °C / °F toggle that converts everything in the browser with no additional
  network requests.
- Responsive layout across desktop, tablet and mobile widths, with a mobile
  menu containing quick-city shortcuts and unit controls.
- Loading skeletons, friendly error screens with retry/back/recovery actions,
  toasts and accessible live announcements.
- Theme crossfades and ambient weather animations, disabled automatically for
  users with `prefers-reduced-motion`.

## Project structure

```text
atmos-weather/
├── index.html              Markup, footer attribution, script order
├── css/
│   ├── style.css           Tokens, themes, layout and components
│   ├── animations.css      Keyframes, theme activation, reduced motion
│   └── responsive.css      Breakpoint adjustments (up to 1440 → 330px)
├── js/
│   ├── config.js           Endpoints, units, cache settings and limits
│   ├── api.js              Network requests, errors and localStorage cache
│   ├── weather.js          WMO code translation and view-model builders
│   ├── ui.js               DOM rendering, icons, themes and toasts
│   └── app.js              State, events, search, geolocation and caching
└── assets/
    ├── images/atmos-mark.svg
    └── vendor/lucide.min.js
```

Scripts are classic deferred scripts exposing `ATMOS_CONFIG`, `AtmosApi`,
`AtmosWeather` and `AtmosUI` on `window`; there is no bundler or framework.

## Weather codes and time handling

`AtmosWeather.translateWmoCode(code, isDay)` is a reusable translator for the
WMO interpretation codes returned by Open-Meteo. It returns a description,
icon key and theme:

| WMO codes | Meaning | Theme / icon family |
| --- | --- | --- |
| 0–1 | Clear / mainly clear | `clear-day` / `clear-night` |
| 2 | Partly cloudy | `clouds-day` / `clouds-night` |
| 3 | Overcast | `clouds-day` / `clouds-night` |
| 45, 48 | Fog / rime fog | `mist` |
| 51–57 | Drizzle (including freezing) | `rain` / drizzle icon |
| 61–67 | Rain (including freezing) | `rain` |
| 71–77 | Snow | `snow` |
| 80–82 | Rain showers | `rain` |
| 85–86 | Snow showers | `snow` |
| 95–99 | Thunderstorm (with hail) | `thunderstorm` |

Open-Meteo returns local ISO timestamps without a timezone suffix together
with `utc_offset_seconds`. ATMOS parses these as wall-clock local values,
derives epoch seconds using the supplied offset, and displays current time,
hourly slots, sunrise/sunset and daily labels in the **location's** local time
rather than the viewer's timezone. During polar day sunrise/sunset are shown
as "All day" / "No sunset"; during polar night they show "—" with a daylight
length of `0m`. Snowfall is a fallback only when a payload omits
`weather_code`; the API's actual weather code always takes precedence.
Unknown or missing numeric fields are rendered as "—" (or the UV tile is
omitted) instead of being fabricated.

## Caching and request behaviour

- Weather bundles are cached in `localStorage` under keys prefixed
  `atmos:v2:` per coordinate pair.
- Entries younger than **10 minutes** are treated as fresh and reused without
  a request. Entries are refreshed in the background when stale, and are
  discarded after **6 hours**. At most **6 places** are kept.
- A stale cached view remains visible if a background refresh fails, with a
  toast noting that the last update is being shown.
- Malformed entries and previous-schema keys are ignored safely.
- Search geocodes once and fetches the forecast once; fresh cache hits and unit
  changes make no requests. Pending requests are aborted when a new search or
  location request starts.

## Error handling

Errors are normalised to codes in `js/api.js` and mapped to user-facing copy in
`js/ui.js`: city not found, network failure, timeout, rate limit, service
unavailable, incomplete data and geolocation denied/unavailable/timeout. Raw
API messages are never shown. Retry actions are available where appropriate,
and users can always return to a previously loaded place or the default city.

## Attribution

The footer links to Open-Meteo:

> Weather data by [Open-Meteo.com](https://open-meteo.com/)

## Testing checklist

The app has been verified against live Open-Meteo data in Chrome at desktop and
mobile widths:

- Kolkata, India (search, 7 daily rows, 8 hourly slots, local IST time).
- Mumbai, India (clear-day theme, UV index, region display).
- Tokyo via the mobile quick-city menu and persisted selection after reload.
- An unknown city (not-found error screen and recovery action).
- °C ↔ °F conversion in every display with zero extra network requests.
- Geolocation allowed (direct forecast request, "Your location" label) and
  denied (toast, previous dashboard retained).
- Responsive layouts at 1440, 1180, 1024, 900, 768, 640, 480, 375 and 320px
  with no horizontal overflow, including a balanced 7-tile details grid.
- Rain, thunderstorm/night, clear-night, snow and reduced-motion animation
  states, including freezing drizzle/rain WMO codes.
- Polar day/night labels (Antarctica, Longyearbyen), live snow conditions
  (Troll research station), and data-faithful clear sky for Antarctica.
- Stale-cache refresh and failure fallback, malformed/incomplete cache
  recovery, old cache namespace isolation, service-error screen and clean
  console output.

For quick manual checks: search "Kolkata" and "Mumbai", search a nonsense name,
toggle °C/°F, resize to phone width, open the menu and pick a quick city, test
"My location", and reload to confirm the last place and unit persist.
