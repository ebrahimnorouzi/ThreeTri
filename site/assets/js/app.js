import { byId, el, clear, startCountdown } from "./util.js";

const KEY = "freiburg-2027-completed";
const dateLabel = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const dateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" });

function todayInFreiburg() {
  const parts = Object.fromEntries(dateFormat.formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function dayLabel(iso) {
  return dateLabel.format(new Date(`${iso}T12:00:00Z`));
}

async function json(path) {
  const response = await fetch(path, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

function readCompleted() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return new Set(Array.isArray(saved) ? saved : []);
  } catch {
    return new Set();
  }
}

function showScore(done, workouts) {
  const count = workouts.filter(({ name }) => done.has(name)).length;
  byId("completed").textContent = `${count} / ${workouts.length}`;
  byId("points").textContent = String(count * 10);
}

function showWorkout(workout, completed, all) {
  const label = workout.minutes === null ? "42.195 km" : `${workout.minutes} min`;
  const checkbox = el("input", { type: "checkbox", "aria-label": `Mark ${workout.title} on ${dayLabel(workout.date)} complete` });
  checkbox.checked = completed.has(workout.name);
  checkbox.addEventListener("change", () => {
    if (checkbox.checked) completed.add(workout.name);
    else completed.delete(workout.name);
    try {
      localStorage.setItem(KEY, JSON.stringify([...completed]));
    } catch {
      checkbox.closest(".complete").title = "Browser storage is unavailable. Progress lasts for this tab.";
    }
    showScore(completed, all);
  });
  return el("article", { class: "workout" },
    el("time", { datetime: workout.date }, dayLabel(workout.date)),
    el("details", {},
      el("summary", {}, workout.title, el("span", { class: "category" }, `${workout.sport} · ${label}`)),
      el("ol", {}, workout.steps.map((step) => el("li", {}, step))),
      el("p", { class: "small" }, workout.target),
      el("p", { class: "small" }, workout.notes)),
    el("label", { class: "complete" }, checkbox, "Done"));
}

function renderPlan(plan) {
  const { weeks, race } = plan;
  const completed = readCompleted();
  const all = weeks.flatMap(({ workouts }) => workouts);
  const select = byId("week");
  const prev = byId("week-prev");
  const next = byId("week-next");
  const today = todayInFreiburg();

  startCountdown(race.start_iso, {
    days: byId("cd-days"), hours: byId("cd-hours"), mins: byId("cd-mins"), secs: byId("cd-secs"),
  }, () => { byId("race-timing").textContent = "The first marathon wave has started."; });

  for (const [index, week] of weeks.entries()) {
    select.append(el("option", { value: index }, `Week ${week.number} · ${dayLabel(week.start)} · ${week.phase}`));
  }
  select.value = String(weeks.reduce((current, week, index) => week.start <= today ? index : current, 0));
  const draw = () => {
    const index = Number(select.value);
    prev.disabled = index === 0;
    next.disabled = index === weeks.length - 1;
    const container = byId("workouts");
    const week = weeks[index];
    const byDate = new Map(week.workouts.map((workout) => [workout.date, workout]));
    clear(container);
    for (let offset = 0; offset < 7; offset++) {
      const day = new Date(`${week.start}T12:00:00Z`);
      day.setUTCDate(day.getUTCDate() + offset);
      const iso = day.toISOString().slice(0, 10);
      const workout = byDate.get(iso);
      container.append(workout ? showWorkout(workout, completed, all) : el("article", { class: "workout" },
        el("time", { datetime: iso }, dayLabel(iso)),
        el("p", {}, "Regeneration", el("span", { class: "category" }, "Rest or an easy walk"))));
    }
  };
  select.addEventListener("change", draw);
  prev.addEventListener("click", () => { select.selectedIndex--; draw(); });
  next.addEventListener("click", () => { select.selectedIndex++; draw(); });
  showScore(completed, all);
  draw();
}

function renderContent(data) {
  const day = Math.floor(Date.parse(todayInFreiburg()) / 86400000);
  for (const [id, label, entries] of [
    ["daily-quote", "Daily quote", data.quotes],
    ["daily-video", "Video guide", data.videos],
  ]) {
    if (!entries?.length) continue;
    const entry = entries[day % entries.length];
    const target = byId(id);
    target.hidden = false;
    target.append(el("h3", {}, label));
    if (entry.url) {
      target.append(el("p", {}, el("a", { href: entry.url }, entry.title)));
      target.append(el("p", { class: "small" }, entry.note));
    } else {
      target.append(el("blockquote", {}, `“${entry.text}”`));
      target.append(el("p", { class: "small" }, entry.author));
    }
  }
}

function renderHistory(data) {
  byId("weekly-distance").textContent = `${data.this_week.distance_km} km`;
  byId("longest").textContent = `${data.season.longest_km} km`;
  const container = byId("history");
  clear(container);
  container.append(el("p", { class: "small" }, `Running history updated ${dayLabel(data.updated.slice(0, 10))}.`));
  if (data.recovery) {
    const { rhr, hrv, sleep_hours, body_battery } = data.recovery;
    const readings = [
      [rhr, "resting bpm"], [hrv, "ms HRV"], [sleep_hours, "h sleep"], [body_battery, "Body Battery"],
    ].filter(([value]) => value != null).map(([value, unit]) => `${value} ${unit}`);
    container.append(el("p", { class: "small" }, `Recent recovery: ${readings.join(" · ")}`));
  }
  if (data.weekly.length) {
    const rows = data.weekly.slice(-6).map((week) => el("li", {},
      `Week of ${dayLabel(week.start)} · ${week.runs} runs · ${week.distance_km} km · ${week.minutes} min`));
    container.append(el("details", {}, el("summary", {}, "Weekly running totals"), el("ul", { class: "history-list" }, rows)));
  }
  if (data.recent.length) {
    container.append(el("ul", { class: "history-list" }, data.recent.map((run) =>
      el("li", {}, `${dayLabel(run.date)} · ${run.name} · ${run.distance_km} km · ${run.minutes} min`,
        run.pace ? ` · ${run.pace}` : "",
        run.coach_note ? el("p", { class: "small" }, run.coach_note) : null))));
  }
  if (data.coach_summary) container.append(el("p", {}, data.coach_summary));
}

json("data/plan.json").then(renderPlan).catch(() => {
  byId("workouts").textContent = "The training plan could not be loaded. Use the workout calendar download.";
});
json("data/content.json").then(renderContent).catch(() => {});
if (["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) {
  json("data/dashboard.local.json").then(renderHistory).catch(() => {});
}
