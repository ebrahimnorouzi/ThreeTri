import { byId } from "./util.js";

const STORAGE = "freiburg-garmin-csv-v1";
const DAY = 864e5;
const MILE = 1.609344;

function rowsFromCsv(text, separator) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '"') {
      if (quoted && source[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (char === separator || char === "\n" || char === "\r")) {
      row.push(cell.trim());
      cell = "";
      if (char !== separator) {
        if (row.some(Boolean)) rows.push(row);
        row = [];
        if (char === "\r" && source[i + 1] === "\n") i++;
      }
    } else cell += char;
  }
  if (quoted) throw new Error("Unclosed quotation mark in CSV.");
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function clean(value) {
  return value.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/ø/g, "o").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

function parsedDate(value) {
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})(?=\s|T|$)/);
  const local = value.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?=\s|T|$)/);
  const us = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?=\s|T|$)/);
  const pad = (text) => text.padStart(2, "0");
  const day = iso ? iso[0]
    : local ? `${local[3]}-${pad(local[2])}-${pad(local[1])}`
    : us ? `${us[3]}-${pad(us[1])}-${pad(us[2])}` : null;
  const time = day && new Date(`${day}T00:00:00Z`);
  return time && Number.isFinite(time.getTime()) && time.toISOString().startsWith(day) ? day : null;
}

function measurement(value, german, min = 0, max = 1e5) {
  const raw = value.trim().replace(/\s/g, "");
  const numeric = german ? raw.replace(/\.(?=\d{3}(?:[.,]|$))/g, "").replace(",", ".") : raw.replaceAll(",", "");
  if (!/^\d+(?:\.\d+)?$/.test(numeric)) return null;
  const n = Number(numeric);
  return n >= min && n <= max ? n : null;
}

function elapsed(value) {
  if (value.includes(":")) {
    const parts = value.split(":");
    if (parts.length < 2 || parts.length > 3 || parts.some(p => !/^\d+(?:[.,]\d+)?$/.test(p))) return null;
    const seconds = parts.reduce((seconds, p) => seconds * 60 + Number(p.replace(",", ".")), 0);
    return seconds > 0 && seconds <= 100000 ? seconds : null;
  }
  return null;
}

export function parseGarminCsv(text, units) {
  const firstLine = text.split(/\r?\n/, 1)[0];
  const separator = firstLine.includes(";") ? ";" : ",";
  const [header, ...rows] = rowsFromCsv(text, separator);
  if (!header) throw new Error("This CSV is empty.");
  const columns = header.map(clean);
  const index = (...aliases) => columns.findIndex(column => aliases.includes(column));
  const type = index("activity type", "aktivitatstyp", "aktivitat");
  const date = index("date", "activity date", "datum");
  const duration = index("moving time", "bewegungszeit");
  const totalTime = index("time", "zeit", "duration", "dauer");
  const distance = index("distance", "distance km", "distance mi", "distanz", "distanz km", "distanz mi");
  const avgHr = index("avg hr", "average heart rate", "durchschnittliche herzfrequenz", "o herzfrequenz", "o hf");
  const elevation = index("total ascent", "total ascent m", "total ascent ft", "anstieg gesamt", "an hohemeter", "hohenmeter");
  const calories = index("calories", "kalorien");
  if (type < 0 || date < 0 || (duration < 0 && totalTime < 0)) {
    throw new Error("Choose the Activities CSV from Garmin Connect. It needs the activity type, date and time columns.");
  }
  const german = columns[date] === "datum";
  const distanceFactor = columns[distance]?.endsWith(" mi") || (units === "imperial" && !columns[distance]?.endsWith(" km")) ? MILE : 1;
  const elevationFactor = columns[elevation]?.endsWith(" ft") || (units === "imperial" && !columns[elevation]?.endsWith(" m")) ? 0.3048 : 1;
  const workouts = [];
  for (const row of rows) {
    const field = (column) => row[column] ?? "";
    const activity = clean(field(type));
    const sport = /\b(running|run|laufen|lauf|laufband|lauft)\w*\b/.test(activity) ? "Run"
      : /strength|kraft|calisthenics/.test(activity) ? "Strength" : "";
    const day = parsedDate(field(date));
    const moving = elapsed(field(duration)) ?? elapsed(field(totalTime));
    if (!sport || !day || !moving) continue;
    const rawDistance = sport === "Run" ? measurement(field(distance), german, 0.001, 310) : null;
    const km = rawDistance != null ? rawDistance * distanceFactor : null;
    const ascent = sport === "Run" ? measurement(field(elevation), german, 0, 100000) : null;
    workouts.push({
      sport, date: day, minutes: Math.round(moving / 6) / 10,
      distance_km: km == null ? null : Math.round(km * 100) / 100,
      pace_seconds: km == null ? null : Math.round(moving / km),
      avg_hr: measurement(field(avgHr), german, 25, 250),
      elevation_m: ascent == null ? null : Math.round(ascent * elevationFactor),
      calories: measurement(field(calories), german, 1, 20000),
    });
  }
  if (!workouts.length) throw new Error("No timed runs or strength sessions were found in this CSV.");
  return workouts.sort((a, b) => b.date.localeCompare(a.date));
}

export function importedReport(workouts, start, today) {
  const monday = new Date(`${today}T00:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  const season = workouts.filter(row => row.sport === "Run" && row.date >= start && row.date <= today);
  const totals = (runs) => ({
    runs: runs.length,
    minutes: Math.round(runs.reduce((sum, row) => sum + row.minutes, 0)),
    distance_km: Math.round(runs.reduce((sum, row) => sum + (row.distance_km ?? 0), 0) * 100) / 100,
    longest_km: Math.max(0, ...runs.map(row => row.distance_km ?? 0)),
  });
  const weekly = [];
  for (let offset = 7; offset >= 0; offset--) {
    const first = new Date(monday - offset * 7 * DAY).toISOString().slice(0, 10);
    if (first < start) continue;
    const last = new Date(monday.getTime() + (7 - offset * 7) * DAY).toISOString().slice(0, 10);
    weekly.push({ start: first, ...totals(season.filter(row => row.date >= first && row.date < last)) });
  }
  return {
    source: "Garmin CSV", workouts, weekly,
    season: totals(season),
    this_week: totals(season.filter(row => row.date >= monday.toISOString().slice(0, 10))),
  };
}

export function initImport(onChange, start, today) {
  const field = byId("garmin-csv");
  const status = byId("csv-status");
  const clear = byId("clear-csv");
  const statusFor = (count) => `${count} timed ${count === 1 ? "session" : "sessions"} imported on this device. Choose a newer export to replace this copy.`;

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE) || "null");
    if (Array.isArray(saved) && saved.length) {
      onChange(importedReport(saved, start, today));
      status.textContent = statusFor(saved.length);
      clear.hidden = false;
    }
  } catch {}

  field.addEventListener("change", async () => {
    const file = field.files[0];
    field.value = "";
    if (!file) return;
    if (file.size > 5_000_000) {
      status.textContent = "Choose an Activities CSV smaller than 5 MB.";
      return;
    }
    try {
      const workouts = parseGarminCsv(await file.text(), byId("csv-units").value);
      onChange(importedReport(workouts, start, today));
      clear.hidden = false;
      try {
        localStorage.setItem(STORAGE, JSON.stringify(workouts));
        status.textContent = statusFor(workouts.length);
      } catch {
        status.textContent = "Activities are visible in this tab. The browser could not save the import.";
      }
    } catch (error) {
      status.textContent = error.message || "Could not read the file.";
    }
  });
  clear.addEventListener("click", () => {
    try { localStorage.removeItem(STORAGE); } catch {}
    onChange(null);
    clear.hidden = true;
    status.textContent = "Imported activities cleared on this device.";
  });
}
