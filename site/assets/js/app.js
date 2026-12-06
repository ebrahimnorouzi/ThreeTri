import { byId, el, clear, startCountdown } from "./util.js";
import { initPrivate } from "./private.js";
import { initImport } from "./csv-import.js";
import { readLogs, renderAreas, renderHistory, workoutStats } from "./stats.js";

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

function storeCompleted(completed) {
  try { localStorage.setItem(KEY, JSON.stringify([...completed])); } catch {}
}

function showWorkout(workout, completed, logs, report, onChange, expanded) {
  const label = workout.minutes === null ? "42.195 km" : `${workout.minutes} min`;
  const checkbox = el("input", { type: "checkbox", "aria-label": `Mark ${workout.title} on ${dayLabel(workout.date)} complete` });
  checkbox.checked = completed.has(workout.name);
  checkbox.addEventListener("change", () => {
    if (checkbox.checked) completed.add(workout.name);
    else completed.delete(workout.name);
    storeCompleted(completed);
    onChange();
  });
  const detail = el("details", { open: expanded ? "" : null },
    el("summary", {}, workout.title, el("span", { class: "category" }, `${workout.sport} · ${label}`)),
    el("ol", {}, workout.steps.map((step) => el("li", {}, step))),
    el("p", { class: "small" }, workout.target),
    el("p", { class: "small" }, workout.notes));
  detail.append(workoutStats(workout, logs, report, () => {
    completed.add(workout.name);
    storeCompleted(completed);
    onChange(workout.name);
  }));
  return el("article", { class: "workout", id: `workout-${workout.date}` },
    el("time", { datetime: workout.date }, dayLabel(workout.date)), detail,
    el("label", { class: "complete" }, checkbox, "Done"));
}

function renderToday(today, plan, completed, logs, report, showDate) {
  const panel = byId("today-workout");
  const coach = byId("today-coach");
  const date = byId("today-date");
  const phase = byId("today-phase");
  const week = plan.weeks.findLast((week) => week.start <= today) ?? plan.weeks[0];
  const workouts = plan.weeks.flatMap((week) => week.workouts);
  const scheduled = workouts.find((workout) => workout.date === today);
  const next = workouts.find((workout) => workout.date > today);
  date.textContent = dayLabel(today);
  phase.textContent = today < plan.start ? "Before week 1" : today > plan.end ? "Marathon build complete" : `Week ${week.number} · ${week.phase}`;
  clear(panel);
  clear(coach);
  const recorded = scheduled && report?.workouts?.some((w) => w.date === today && w.sport === scheduled.sport);
  const checked = scheduled && completed.has(scheduled.name);
  let title = "Regeneration";
  let message = "A rest day or a comfortable walk fits the plan. Give the next run a good start.";
  if (scheduled) {
    title = scheduled.title;
    message = checked ? "Session checked off. Review your log and see how you feel tomorrow."
      : recorded ? "A Garmin activity is available for this date. Open the workout to review it."
      : scheduled.steps[0] + ".";
  } else if (today < plan.start) {
    title = "Get ready for week 1";
    message = "Pick a flat route for your first run-walk and set out shoes you already know.";
  } else if (today > plan.end) {
    title = "Reflect on the build";
    message = "Review the training log, make room for recovery and note what you learned.";
  }
  panel.append(el("p", { class: "eyebrow" }, scheduled ? scheduled.sport : "Today’s focus"), el("h3", {}, title), el("p", {}, message));
  const destination = scheduled || next;
  if (destination) {
    panel.append(el("button", { class: "secondary", onclick: () => showDate(destination) },
      scheduled ? "Open workout" : `Next: ${destination.title} · ${dayLabel(destination.date)}`));
  }
  const doneThisWeek = week.workouts.filter((workout) => completed.has(workout.name)).length;
  let cue = "Start at an effort where a full sentence feels easy.";
  if (scheduled?.title.startsWith("HIIT")) cue = "Use the hard repeats only if the reassessment and recovery conditions are met. Keep the reps controlled and even.";
  else if (scheduled?.title.includes("long")) cue = "Keep the first half conversational. Practice the fuel or walk break rhythm you expect to use on race day.";
  else if (scheduled?.sport === "Strength") cue = "Use a load or leverage that leaves roughly three reps in reserve. Your legs should feel ready for the next run.";
  else if (week.number >= 15) cue = "Let the taper do its work. Keep footwear and fueling familiar and shorten the effort as planned.";
  else if (doneThisWeek) cue = `You’ve checked off ${doneThisWeek} of ${week.workouts.length} sessions this week. Keep the next session at its planned effort.`;
  coach.append(el("h3", {}, "Coach’s note"), el("p", {}, cue));
  const last = [...logs.values()].filter((log) => log.date <= today).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (last?.effort) coach.append(el("p", { class: "small" }, `Last logged effort: ${last.effort}/10. Use tomorrow’s recovery to judge the load.`));
}

function renderPlan(plan) {
  const { weeks, race } = plan;
  const completed = readCompleted();
  const logs = readLogs();
  let report = null;
  let synced = null;
  let imported = null;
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
  function showDate(workout) {
    select.selectedIndex = weeks.findIndex((week) => week.workouts.includes(workout));
    draw(workout.name);
    byId(`workout-${workout.date}`).scrollIntoView({ block: "center" });
    byId(`workout-${workout.date}`).querySelector("summary").focus({ preventScroll: true });
  }
  function change(expanded) {
    showScore(completed, all);
    renderToday(today, plan, completed, logs, report, showDate);
    if (expanded) {
      draw(expanded);
      renderHistory(report, logs, dayLabel, today);
    }
  }
  function draw(expanded) {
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
      container.append(workout ? showWorkout(workout, completed, logs, report, change, workout.name === expanded) : el("article", { class: "workout" },
        el("time", { datetime: iso }, dayLabel(iso)),
        el("p", {}, "Regeneration", el("span", { class: "category" }, "Rest or an easy walk"))));
    }
  };
  select.addEventListener("change", draw);
  prev.addEventListener("click", () => { select.selectedIndex--; draw(); });
  next.addEventListener("click", () => { select.selectedIndex++; draw(); });
  change();
  draw();
  renderHistory(report, logs, dayLabel, today);
  function refreshHistory() {
    report = synced ?? imported;
    renderHistory(report, logs, dayLabel, today);
    renderAreas(synced);
    change();
    draw();
  }
  initImport((data) => {
    imported = data;
    refreshHistory();
  }, plan.start, today);
  initPrivate((data) => {
    synced = data;
    refreshHistory();
  });
  if (["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) {
    json("data/dashboard.local.json").then((local) => {
      if (report) return;
      report = local;
      renderHistory(report, logs, dayLabel, today);
    }).catch(() => {});
  }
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

json("data/plan.json").then(renderPlan).catch(() => {
  byId("workouts").textContent = "The training plan could not be loaded. Use the workout calendar download.";
});
json("data/content.json").then(renderContent).catch(() => {});
