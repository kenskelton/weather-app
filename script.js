/* ---------------- Weather Descriptions ---------------- */
const weatherDescriptions = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Rime fog",
  51: "Light drizzle",
  61: "Slight rain",
  63: "Moderate rain",
  65: "Heavy rain",
  80: "Slight rain showers",
  95: "Thunderstorm",
  99: "Thunderstorm with hail",
};

function weatherEmoji(code) {
  if (code === 0) return "☀️";
  if (code >= 1 && code <= 3) return "⛅";
  if (code === 45 || code === 48) return "🌫️";
  if ((code >= 51 && code <= 57) || (code >= 80 && code <= 82)) return "🌦️";
  if (code >= 61 && code <= 67) return "🌧️";
  if (code >= 71 && code <= 77) return "🌨️";
  if (code >= 95) return "⛈️";
  return "🌡️";
}

/* ---------------- Storage Keys ---------------- */
const STORAGE_KEY_UNIT = "weatherAppUnit"; // "metric" | "imperial"
const STORAGE_KEY_THEME = "weatherAppTheme"; // "light" | "dark"
const STORAGE_KEY_RECENT = "weatherAppRecent"; // JSON array
const RECENT_MAX = 8;

/* ---------------- App State ---------------- */
let currentUnit = "metric";
let selectedLocation = null; // { latitude, longitude, name, country, admin1 }

let suggestionsData = [];
let activeIndex = -1;
let debounceTimer = null;

/* ---------------- Unit Toggle ---------------- */
function applyUnitToUI() {
  const toggle = document.getElementById("unitToggle");
  const metricLabel = document.getElementById("metricLabel");
  const imperialLabel = document.getElementById("imperialLabel");

  const isImperial = currentUnit === "imperial";
  toggle.checked = isImperial;

  metricLabel.classList.toggle("active", !isImperial);
  imperialLabel.classList.toggle("active", isImperial);
}

function loadUnitPreference() {
  const saved = localStorage.getItem(STORAGE_KEY_UNIT);
  if (saved === "metric" || saved === "imperial") currentUnit = saved;
  applyUnitToUI();
}

function saveUnitPreference() {
  localStorage.setItem(STORAGE_KEY_UNIT, currentUnit);
}

/* ---------------- Theme Toggle ---------------- */
function setTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  document.getElementById("themeToggle").checked = theme === "dark";
  localStorage.setItem(STORAGE_KEY_THEME, theme);
}

function loadThemePreference() {
  const saved = localStorage.getItem(STORAGE_KEY_THEME);
  if (saved === "light" || saved === "dark") {
    setTheme(saved);
    return;
  }
  const prefersDark = window.matchMedia?.(
    "(prefers-color-scheme: dark)",
  )?.matches;
  setTheme(prefersDark ? "dark" : "light");
}

/* ---------------- Recent Searches ---------------- */
function safeParseJSON(str, fallback) {
  try {
    const v = JSON.parse(str);
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

function loadRecent() {
  const raw = localStorage.getItem(STORAGE_KEY_RECENT);
  const list = raw ? safeParseJSON(raw, []) : [];
  return Array.isArray(list) ? list : [];
}

function saveRecent(list) {
  localStorage.setItem(STORAGE_KEY_RECENT, JSON.stringify(list));
}

function locationLabel(loc) {
  // Show City, Country on chip
  return loc?.country ? `${loc.name}, ${loc.country}` : `${loc.name}`;
}

function addToRecent(loc) {
  if (
    !loc ||
    typeof loc.latitude !== "number" ||
    typeof loc.longitude !== "number"
  )
    return;

  const list = loadRecent();

  // de-dupe by lat/lon
  const filtered = list.filter(
    (x) => !(x.latitude === loc.latitude && x.longitude === loc.longitude),
  );

  filtered.unshift({
    latitude: loc.latitude,
    longitude: loc.longitude,
    name: loc.name,
    country: loc.country,
    admin1: loc.admin1 || "",
  });

  const trimmed = filtered.slice(0, RECENT_MAX);
  saveRecent(trimmed);
  renderRecentChips();
}

function clearRecent() {
  localStorage.removeItem(STORAGE_KEY_RECENT);
  renderRecentChips();
}

function renderRecentChips() {
  const recentRow = document.getElementById("recentRow");
  const wrap = document.getElementById("recentChips");
  const list = loadRecent();

  wrap.innerHTML = "";

  if (!list.length) {
    recentRow.style.display = "none";
    return;
  }

  recentRow.style.display = "block";

  list.forEach((loc) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.textContent = locationLabel(loc);

    btn.addEventListener("click", () => {
      selectedLocation = { ...loc };
      closeSuggestions();
      fetchWeatherAndForecast();
    });

    wrap.appendChild(btn);
  });
}

/* ---------------- UI Helpers ---------------- */
function showError(message) {
  document.getElementById("weatherContainer").style.display = "none";
  document.getElementById("errorMessage").textContent = message;
}

function clearError() {
  document.getElementById("errorMessage").textContent = "";
}

function showLoading() {
  const wc = document.getElementById("weatherContainer");
  const sk = document.getElementById("loadingSkeleton");
  const content = document.getElementById("weatherContent");

  wc.style.display = "block";
  sk.style.display = "block";
  content.style.display = "none";
}

function hideLoading() {
  const sk = document.getElementById("loadingSkeleton");
  const content = document.getElementById("weatherContent");
  sk.style.display = "none";
  content.style.display = "block";
}

function restartFade() {
  const wc = document.getElementById("weatherContainer");
  wc.classList.remove("fade-in");
  void wc.offsetWidth;
  wc.classList.add("fade-in");
}

/* Dropdown display: City + State/Region + Country (small) */
function formatSuggestionForDropdown(item) {
  const name = item.name ?? "";
  const admin1 = item.admin1 ?? "";
  const country = item.country ?? "";
  const sub = [admin1, country].filter(Boolean).join(", ");
  return { main: name, sub };
}

/* Input value after selection: City, Country ONLY */
function formatSuggestionForInput(item) {
  const name = item.name ?? "";
  const country = item.country ?? "";
  return country ? `${name}, ${country}` : name;
}

function openSuggestions() {
  document.getElementById("suggestions").style.display = suggestionsData.length
    ? "block"
    : "none";
}

function closeSuggestions() {
  document.getElementById("suggestions").style.display = "none";
  activeIndex = -1;
}

function renderSuggestions(list) {
  const box = document.getElementById("suggestions");
  box.innerHTML = "";

  if (!list || list.length === 0) {
    closeSuggestions();
    return;
  }

  list.forEach((item, idx) => {
    const { main, sub } = formatSuggestionForDropdown(item);
    const div = document.createElement("div");
    div.className = "suggestion-item";
    div.dataset.index = String(idx);
    div.setAttribute("role", "option");
    div.innerHTML = `<div class="suggestion-main">${main}</div><div class="suggestion-sub">${sub}</div>`;

    div.addEventListener("mousedown", (e) => {
      e.preventDefault();
      chooseSuggestion(idx);
    });

    box.appendChild(div);
  });

  openSuggestions();
}

function highlightActive() {
  const items = document.querySelectorAll(".suggestion-item");
  items.forEach((el, idx) =>
    el.classList.toggle("active", idx === activeIndex),
  );
  if (activeIndex >= 0 && items[activeIndex]) {
    items[activeIndex].scrollIntoView({ block: "nearest" });
  }
}

function chooseSuggestion(idx) {
  const item = suggestionsData[idx];
  if (!item) return;

  selectedLocation = {
    latitude: item.latitude,
    longitude: item.longitude,
    name: item.name,
    country: item.country,
    admin1: item.admin1,
  };

  document.getElementById("locationField").value =
    formatSuggestionForInput(item);
  closeSuggestions();
  fetchWeatherAndForecast();
}

/* Parse "City, Country" for optional country filter */
function parseCityAndCountry(raw) {
  const parts = raw
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  return { city: parts[0] || "", country: parts.length > 1 ? parts[1] : null };
}

/* ---------------- API Calls ---------------- */
async function fetchGeocodingSuggestions(query, countryFilter = null) {
  const params = new URLSearchParams({
    name: query,
    count: "8",
    language: "en",
    format: "json",
  });
  if (countryFilter) params.set("country", countryFilter);

  const response = await fetch(
    `https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`,
  );
  if (!response.ok) throw new Error("Location lookup failed");

  const data = await response.json();
  return data.results || [];
}

async function fetchWeatherBundle(latitude, longitude) {
  const isMetric = currentUnit === "metric";
  const tempUnit = isMetric ? "celsius" : "fahrenheit";
  const windUnit = isMetric ? "kmh" : "mph";

  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${latitude}` +
    `&longitude=${longitude}` +
    `&current_weather=true` +
    `&daily=weathercode,temperature_2m_max,temperature_2m_min` +
    `&forecast_days=5` +
    `&timezone=auto` +
    `&temperature_unit=${tempUnit}` +
    `&windspeed_unit=${windUnit}`;

  const response = await fetch(url);
  if (!response.ok) throw new Error("Weather data not available");
  return response.json();
}

/* ---------------- Render ---------------- */
function formatDayLabel(isoDate) {
  const d = new Date(isoDate + "T00:00:00");
  return d.toLocaleDateString(undefined, { weekday: "short" });
}

function renderCurrent(current) {
  const cityHeader = document.getElementById("cityName");
  const temp = document.getElementById("temperature");
  const condition = document.getElementById("condition");
  const windSpeed = document.getElementById("windSpeed");

  const isMetric = currentUnit === "metric";
  const weatherCondition =
    weatherDescriptions[current.weathercode] || "Unknown condition";

  cityHeader.textContent = `${selectedLocation.name}, ${selectedLocation.country}`;
  condition.textContent = `${weatherEmoji(current.weathercode)}  ${weatherCondition}`;
  temp.textContent = `${Math.round(current.temperature)}°${isMetric ? "C" : "F"}`;
  windSpeed.textContent = `Wind: ${Math.round(current.windspeed)} ${isMetric ? "km/h" : "mph"}`;
}

function renderForecast(daily) {
  const grid = document.getElementById("forecastGrid");
  grid.innerHTML = "";

  const dates = daily.time || [];
  const codes = daily.weathercode || [];
  const maxes = daily.temperature_2m_max || [];
  const mins = daily.temperature_2m_min || [];

  for (let i = 0; i < Math.min(5, dates.length); i++) {
    const code = codes[i];
    const desc = weatherDescriptions[code] || "—";

    const card = document.createElement("div");
    card.className = "dayCard";
    card.innerHTML = `
      <div class="dayName">${formatDayLabel(dates[i])}</div>
      <div class="dayIcon" aria-hidden="true">${weatherEmoji(code)}</div>
      <p class="dayDesc">${desc}</p>
      <div class="dayTemps">
        <span class="tempHi">${Math.round(maxes[i])}°</span>
        <span class="tempLo">${Math.round(mins[i])}°</span>
      </div>
    `;
    grid.appendChild(card);
  }
}

function clearAndRefocusInput() {
  const input = document.getElementById("locationField");
  input.value = "";
  selectedLocation = null;
  closeSuggestions();
  input.focus();
}

async function fetchWeatherAndForecast() {
  if (!selectedLocation) {
    showError("Please choose a location from the dropdown.");
    return;
  }

  clearError();
  showLoading();

  try {
    const data = await fetchWeatherBundle(
      selectedLocation.latitude,
      selectedLocation.longitude,
    );

    // Store in recents (before clearing selectedLocation)
    addToRecent(selectedLocation);

    hideLoading();
    restartFade();
    renderCurrent(data.current_weather);
    renderForecast(data.daily);

    // Ready for next entry
    clearAndRefocusInput();
  } catch (err) {
    document.getElementById("weatherContainer").style.display = "none";
    showError(err.message || "Weather lookup failed");
  }
}

/* ---------------- Events ---------------- */
document.getElementById("searchBtn").addEventListener("click", async () => {
  const input = document.getElementById("locationField");
  const raw = input.value.trim();

  if (!raw) {
    showError("Please enter a city name");
    return;
  }

  // If user already selected a suggestion, use it directly
  if (selectedLocation) {
    fetchWeatherAndForecast();
    return;
  }

  const { city, country } = parseCityAndCountry(raw);

  try {
    clearError();
    const results = await fetchGeocodingSuggestions(city, country);

    if (!results.length) {
      showError("No matching locations found");
      return;
    }

    const top = results[0];
    selectedLocation = {
      latitude: top.latitude,
      longitude: top.longitude,
      name: top.name,
      country: top.country,
      admin1: top.admin1,
    };

    input.value = formatSuggestionForInput(top);
    fetchWeatherAndForecast();
  } catch (err) {
    showError(err.message || "Search failed");
  }
});

// Typing -> debounced suggestions
document.getElementById("locationField").addEventListener("input", (e) => {
  const raw = e.target.value.trim();
  selectedLocation = null;

  if (debounceTimer) clearTimeout(debounceTimer);

  if (raw.length < 2) {
    suggestionsData = [];
    renderSuggestions([]);
    return;
  }

  const { city, country } = parseCityAndCountry(raw);

  debounceTimer = setTimeout(async () => {
    try {
      const results = await fetchGeocodingSuggestions(city, country);
      suggestionsData = results;
      activeIndex = -1;
      renderSuggestions(results);
    } catch {
      suggestionsData = [];
      renderSuggestions([]);
    }
  }, 250);
});

// Keyboard navigation
document.getElementById("locationField").addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") {
    if (!suggestionsData.length) return;
    e.preventDefault();
    activeIndex = Math.min(activeIndex + 1, suggestionsData.length - 1);
    highlightActive();
  }

  if (e.key === "ArrowUp") {
    if (!suggestionsData.length) return;
    e.preventDefault();
    activeIndex = Math.max(activeIndex - 1, 0);
    highlightActive();
  }

  if (e.key === "Enter") {
    e.preventDefault();
    if (activeIndex >= 0 && suggestionsData[activeIndex]) {
      chooseSuggestion(activeIndex);
    } else {
      document.getElementById("searchBtn").click();
    }
  }

  if (e.key === "Escape") closeSuggestions();
});

// Click outside -> close dropdown
document.addEventListener("click", (e) => {
  const auto = document.querySelector(".autocomplete");
  if (auto && !auto.contains(e.target)) closeSuggestions();
});

// Units toggle
document.getElementById("unitToggle").addEventListener("change", (e) => {
  currentUnit = e.target.checked ? "imperial" : "metric";
  applyUnitToUI();
  saveUnitPreference();
});

// Theme toggle
document.getElementById("themeToggle").addEventListener("change", (e) => {
  setTheme(e.target.checked ? "dark" : "light");
});

// Clear recents
document.getElementById("clearRecentBtn").addEventListener("click", () => {
  clearRecent();
});

/* ---------------- Init ---------------- */
loadThemePreference();
loadUnitPreference();
renderRecentChips();
document.getElementById("locationField").focus();
