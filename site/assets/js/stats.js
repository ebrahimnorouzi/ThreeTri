import { byId, el, clear } from "./util.js";

const LOGS_KEY = "freiburg-2027-workout-log";

export function readLogs() {
  try {
    const data = JSON.parse(localStorage.getItem(LOGS_KEY) || "{}");
    return new Map(Object.entries(data ?? {}));
  } catch {
    return new Map();
  }
}

function pace(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} /km`;
}

function statsTags(record) {
  const stats = [
    [record.minutes, "min"], [record.distance_km, "km"],
    [record.pace_seconds, "", pace], [record.avg_hr, "bpm avg"],
    [record.elevation_m, "m ascent"], [record.calories, "kcal"], [record.effort, "/10 RPE"],
  ];
  return el("div", { class: "session-stats" }, stats.filter(([n]) => n != null && Number.isFinite(n))
    .map(([n, unit, format]) => el("span", {}, format ? format(n) : `${n}${unit.startsWith("/") ? "" : " "}${unit}`)));
}

function logFeedback(record, workout) {
  if (record.effort >= 7 && !workout.title.startsWith("HIIT")) {
    return "That felt harder than planned. Keep the next run easy and see how you feel the next morning.";
  }
  if (workout.minutes && record.minutes < workout.minutes) {
    return "You recorded time on your feet. Use how you recover to decide whether to repeat or progress.";
  }
  if (workout.sport === "Strength") return "Give your legs time to recover before adding load. Leave a few reps in reserve next time.";
  return "Note how your legs feel tomorrow. Consistent, recoverable sessions build endurance.";
}

export function workoutStats(workout, logs, report, onSave) {
  const wrap = el("div", { class: "workout-meta" });
  const synced = (report?.workouts || []).filter(({ date, sport }) => date === workout.date && sport === workout.sport);
  const existing = logs.get(workout.name);
  if (synced.length) {
    wrap.append(el("p", { class: "small" }, `${report.source || "Garmin"} · ${synced.length} ${synced.length === 1 ? "activity" : "activities"} recorded on this date`),
      ...synced.map((record) => statsTags(record)));
  }
  if (existing) {
    wrap.append(el("p", { class: "small" }, "Your workout log"), statsTags(existing),
      el("p", { class: "small" }, logFeedback(existing, workout)));
  }
  const minutes = el("input", { type: "number", min: 1, max: 900, step: 0.1, required: "", value: existing?.minutes });
  const km = el("input", { type: "number", min: 0.01, max: 300, step: 0.01, value: existing?.distance_km });
  const rpe = el("input", { type: "number", min: 1, max: 10, step: 1, value: existing?.effort });
  const form = el("form", { class: "log-form" },
    el("label", {}, "Minutes", minutes),
    workout.sport === "Run" ? el("label", {}, "Distance (km)", km) : null,
    el("label", {}, "Effort (1–10)", rpe),
    el("button", { class: "secondary", type: "submit" }, "Save workout log"));
  const message = el("p", { class: "small", "aria-live": "polite" });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const distance = workout.sport === "Run" && km.value ? Number(km.value) : null;
    const record = {
      date: workout.date,
      sport: workout.sport,
      minutes: Number(minutes.value),
      distance_km: distance,
      effort: rpe.value ? Number(rpe.value) : null,
      pace_seconds: distance ? Math.round(Number(minutes.value) * 60 / distance) : null,
    };
    logs.set(workout.name, record);
    try {
      localStorage.setItem(LOGS_KEY, JSON.stringify(Object.fromEntries(logs)));
      onSave();
    } catch {
      message.textContent = "The workout was saved for this tab. Browser storage is unavailable.";
      onSave();
    }
  });
  wrap.append(form, message);
  return wrap;
}

export function renderHistory(data, logs, dayLabel, today) {
  const progress = byId("history");
  const chart = byId("weekly-chart");
  const vo2 = byId("vo2-card");
  clear(progress);
  clear(chart);
  clear(vo2);
  chart.append(el("h3", {}, "Weekly running"));
  vo2.append(el("h3", {}, "VO₂ max"));
  if (!data) {
    const runs = [...logs.values()].filter((run) => run.sport === "Run");
    const distance = runs.reduce((sum, run) => sum + (run.distance_km ?? 0), 0);
    const monday = new Date(`${today}T12:00:00Z`);
    monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
    const start = monday.toISOString().slice(0, 10);
    const measured = runs.filter((run) => run.distance_km != null);
    const thisWeek = measured.filter((run) => run.date >= start && run.date <= today);
    byId("weekly-distance").textContent = thisWeek.length ? `${thisWeek.reduce((sum, run) => sum + run.distance_km, 0).toFixed(2)} km` : "—";
    byId("longest").textContent = measured.length ? `${Math.max(...measured.map((run) => run.distance_km)).toFixed(2)} km` : "—";
    if (runs.length) chart.append(el("p", {}, `${runs.length} runs logged · ${distance.toFixed(2)} km on this device`));
    chart.append(el("p", { class: "small" }, "Unlock Garmin to see your recorded weekly totals."));
    vo2.append(el("p", { class: "small" }, "Unlock Garmin to see your available estimates and compare the trend over time."));
    return;
  }
  byId("weekly-distance").textContent = `${data.this_week.distance_km} km`;
  byId("longest").textContent = `${data.season.longest_km} km`;
  progress.append(el("p", { class: "small" },
    `Build totals: ${data.season.runs} runs · ${data.season.distance_km} km · ${data.season.minutes} min`));
  if (data.recovery) {
    const { rhr, hrv, sleep_hours, body_battery } = data.recovery;
    const readings = [[rhr, "resting bpm"], [hrv, "ms HRV"], [sleep_hours, "h sleep"], [body_battery, "Body Battery"]];
    const text = readings.filter(([value]) => value != null).map(([v, unit]) => `${v} ${unit}`).join(" · ");
    progress.append(el("p", { class: "small" }, `Recovery on ${dayLabel(data.recovery.date)} · ${text}`));
  }
  if (data.workouts?.length) {
    progress.append(el("details", { class: "card" }, el("summary", {}, data.source ? "Recent imported workouts" : "Recent Garmin workouts"),
      el("ul", { class: "history-list" }, data.workouts.slice(0, 8).map((w) =>
        el("li", {}, `${dayLabel(w.date)} · ${w.sport}`, statsTags(w))))));
  }
  const weekly = data.weekly.slice(-8);
  const max = Math.max(1, ...weekly.map((w) => w.distance_km));
  if (weekly.length) chart.append(el("div", { class: "chart" }, weekly.map((w) => el("div", { class: "chart-row" },
    el("span", {}, dayLabel(w.start)), el("span", { class: "track", "aria-hidden": "true" },
      el("i", { style: `width:${w.distance_km / max * 100}%` })), el("span", {}, `${w.distance_km} km`)))));
  else chart.append(el("p", { class: "small" }, "Weekly totals will appear after the training plan starts."));
  const estimates = data.vo2 || [];
  const latest = estimates.at(-1);
  if (latest) {
    vo2.append(el("p", {}, el("strong", {}, `${latest.value} mL/kg/min`), ` · ${dayLabel(latest.date)}`));
    const baseline = estimates.at(-8);
    if (baseline) {
      const delta = Number((latest.value - baseline.value).toFixed(1));
      vo2.append(el("p", { class: "small" }, `${delta > 0 ? "+" : ""}${delta} since ${dayLabel(baseline.date)}. Compare several weeks of similar outdoor sessions.`));
    }
  } else vo2.append(el("p", { class: "small" }, data.source ? "VO₂ max is unavailable in this Activities CSV." : "Garmin did not return a running VO₂ max estimate for this period."));
  vo2.append(el("p", { class: "small" }, el("a", { href: "#coach" }, "See your VO₂ max training guide →")));
}

function nearestCity(area) {
  const towns = [
    ["Freiburg", 47.997, 7.842], ["Karlsruhe", 49.007, 8.407], ["Ettlingen", 48.941, 8.407],
    ["Eggenstein-Leopoldshafen", 49.092, 8.392], ["Stuttgart", 48.776, 9.182], ["Baden-Baden", 48.761, 8.239],
    ["Heidelberg", 49.402, 8.676], ["Basel", 47.558, 7.589], ["Zürich", 47.377, 8.547],
  ];
  const score = ([, lat, lon]) => Math.hypot(area.lat - lat, (area.lon - lon) * .66);
  const closest = towns.reduce((a, b) => score(a) < score(b) ? a : b);
  return score(closest) < .27 ? closest[0] + " area" : `${area.lat.toFixed(2)}°, ${area.lon.toFixed(2)}°`;
}

export function renderAreas(data) {
  const container = byId("training-areas");
  clear(container);
  if (!data) {
    container.append(el("p", { class: "small" }, "Unlock Garmin to see coarse locations from recorded outdoor sessions."));
    return;
  }
  const areas = data.areas || [];
  if (!areas.length) {
    container.append(el("p", { class: "small" }, "No workouts with location data were available in this snapshot. Indoor sessions can still appear in the training log."));
    return;
  }
  const map = el("canvas", { class: "training-plot", width: "960", height: "410", role: "img", "aria-label": "Relative positions of Garmin training areas. The list below gives the same locations." });
  const c = map.getContext("2d");
  const lons = areas.map((a) => a.lon);
  const lats = areas.map((a) => a.lat);
  const left = Math.min(...lons) - .025;
  const right = Math.max(...lons) + .025;
  const bottom = Math.min(...lats) - .025;
  const top = Math.max(...lats) + .025;
  const posX = (v) => 70 + (v - left) / (right - left) * 820;
  const posY = (v) => 35 + (top - v) / (top - bottom) * 335;
  c.fillStyle = "#eaf1f4";
  c.fillRect(0, 0, 960, 410);
  c.strokeStyle = "#aabaCA";
  c.fillStyle = "#38546e";
  c.font = "16px system-ui";
  for (let i = 0; i <= 4; i++) {
    const x = 70 + 205 * i;
    const y = 35 + 335 * i / 4;
    c.beginPath(); c.moveTo(x, 35); c.lineTo(x, 370); c.moveTo(70, y); c.lineTo(890, y); c.stroke();
    c.fillText(`${(left + (right - left) * i / 4).toFixed(2)}°`, x - 22, 397);
    c.fillText(`${(top - (top - bottom) * i / 4).toFixed(2)}°`, 5, y + 5);
  }
  const ranked = areas.slice().sort((a, b) => b.count - a.count);
  ranked.slice().reverse().forEach((a) => {
    c.beginPath();
    c.arc(posX(a.lon), posY(a.lat), 9 + Math.min(a.count, 8) * 2, 0, 2 * Math.PI);
    c.fillStyle = {Run: "#185584b0", Strength: "#b76920c0"}[a.sport] ?? "#2c7d68c0";
    c.fill();
    c.strokeStyle = "#fff";
    c.lineWidth = 3;
    c.stroke();
  });
  container.append(el("p", {}, "Approximate training areas · Blue: running · Gold: strength · Green: other sports"), map,
    el("p", { class: "small" }, "Grouped into coarse cells. The map shows relative locations and session counts."),
    el("ul", { class: "training-sites" }, ranked.map((a) => el("li", {},
      el("a", { href: `https://www.openstreetmap.org/?mlat=${a.lat}&mlon=${a.lon}#map=12/${a.lat}/${a.lon}`, rel: "noreferrer" },
        `${nearestCity(a)} · ${a.count} ${a.sport === "Run" ? "run" : a.sport.toLowerCase() + " session"}${a.count === 1 ? "" : "s"}`)))));
}
