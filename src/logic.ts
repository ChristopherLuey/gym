import {
  type State,
  type Workout,
  type Entry,
  type Program,
  type Prescription,
  uid,
  emptySetup,
  localDay,
} from "./model";
export const working = (e: Entry) =>
  e.sets.filter((s) => s.done && s.kind === "work" && s.reps > 0);
export const volume = (w: Workout) =>
  w.entries.reduce(
    (n, e) => n + working(e).reduce((n, s) => n + s.kg * s.reps, 0),
    0,
  );
export const setCount = (w: Workout) =>
  w.entries.reduce((n, e) => n + working(e).length, 0);
export const duration = (w: Workout, now = Date.now()) =>
  Math.max(0, (w.finished ?? w.pausedAt ?? now) - w.started - w.pausedMs);
// History is immutable between saves. Build the pair index once per history.
const byPair = new WeakMap<
  State["history"],
  { size: number; index: Map<string, Entry> }
>();
export function previous(state: State, exerciseId: string, machineId: string) {
  const cached = byPair.get(state.history);
  let index = cached?.index;
  if (!index || cached?.size !== state.history.length) {
    index = new Map();
    for (const w of [...state.history].sort(
      (a, b) => (a.finished ?? 0) - (b.finished ?? 0),
    )) {
      for (const e of w.entries)
        if (working(e).length)
          index.set(JSON.stringify([e.exerciseId, e.machineId]), e);
    }
    byPair.set(state.history, { size: state.history.length, index });
  }
  return index.get(JSON.stringify([exerciseId, machineId]));
}
export function progression(
  e: Entry | undefined,
  increment = 2.5,
  context: {
    fatigue?: Entry["fatigue"];
    max?: number;
    targetSets?: number;
  } = {},
): { kg: number | null; increase: boolean; reason: string } {
  if (!e)
    return {
      kg: null,
      increase: false,
      reason: "Start with a manageable load and learn the movement.",
    };
  const sets = working(e),
    last = sets.at(-1),
    base = last?.kg ?? null;
  if (e.fatigue === "high" || context.fatigue === "high")
    return {
      kg: base,
      increase: false,
      reason:
        "Fatigue is elevated. Keep the load manageable and reassess recovery.",
    };
  if (
    !sets.length ||
    sets.length < Math.max(e.targetSets, context.targetSets ?? e.targetSets)
  )
    return {
      kg: base,
      increase: false,
      reason:
        "Some working sets were incomplete. Build consistency before adding weight.",
    };
  if (sets.some((s) => s.rir !== null && s.rir < 1))
    return {
      kg: base,
      increase: false,
      reason:
        "The last session reached your limit. Keep this load and leave a little more in reserve.",
    };
  const upper = context.max ?? e.max;
  if (sets.every((s) => s.reps >= upper) && sets.every((s) => s.kg === base))
    return {
      kg: (base ?? 0) + increment,
      increase: true,
      reason: `Every working set reached ${upper} reps. A small increase is an option if you feel recovered.`,
    };
  return {
    kg: base,
    increase: false,
    reason: `Keep the load and work toward ${upper} controlled reps on each set.`,
  };
}
export function newEntry(state: State, p: Prescription): Entry {
  const ex = state.exercises.find((e) => e.id === p.exerciseId)!;
  const m = state.machines.find((m) => m.id === p.machineId && !m.archived);
  const prior = previous(state, ex.id, m?.id ?? "");
  const count = p.sets;
  const suggestion = progression(prior, m?.incrementKg, {
    max: p.max,
    targetSets: count,
  });
  const last = prior ? working(prior) : [];
  return {
    id: uid(),
    exerciseId: ex.id,
    slotId: p.id,
    exerciseName: ex.name,
    muscles: ex.muscles,
    machineId: m?.id ?? "",
    machineName: m?.name ?? "Choose equipment",
    setup: structuredClone(prior?.setup ?? m?.setup ?? emptySetup()),
    sets: Array.from({ length: count }, (_, i) => ({
      id: uid(),
      unloaded: !last.length,
      kg: last[i]?.kg ?? last.at(-1)?.kg ?? 0,
      reps: p.min === p.max ? p.min : (last[i]?.reps ?? p.min),
      rir: null,
      kind: "work" as const,
      done: false,
    })),
    min: p.min,
    max: p.max,
    rest: p.rest,
    targetSets: count,
    decision: "pending",
    suggestionKg: suggestion.kg,
    fatigue: "normal",
    notes: "",
  };
}
export function startWorkout(
  state: State,
  p: Program,
  plannedDate?: string | null,
): Workout {
  return {
    id: uid(),
    programId: p.id,
    plannedDate,
    name: p.name,
    started: Date.now(),
    finished: null,
    pausedAt: null,
    pausedMs: 0,
    restUntil: null,
    entries: p.items.map((i) => newEntry(state, i)),
    notes: "",
  };
}
export function repeatProgram(w: Workout): Program {
  // Before v4 a mid-exercise swap kept the original target on its
  // completed segment and assigned the remainder to the following entry.
  const segments = new Set<string>();
  w.entries.forEach((entry, index) => {
    if (
      entry.slotId ||
      segments.has(entry.id) ||
      entry.targetSets !== 4 ||
      !entry.sets.length
    )
      return;
    let left = entry.targetSets - entry.sets.length;
    const group: string[] = [];
    for (let j = index + 1; left > 0 && j < w.entries.length; j++) {
      const next = w.entries[j];
      if (
        next.slotId ||
        next.targetSets !== left ||
        !next.sets.length ||
        next.sets.length > left
      )
        break;
      group.push(next.id);
      left -= next.sets.length;
    }
    if (!left) group.forEach((id) => segments.add(id));
  });
  return {
    id: w.programId,
    name: w.name,
    days: [],
    archived: false,
    // A substitution can leave several machine segments for one plan item.
    // Keep the first planned movement once, including intentional duplicates.
    items: w.entries
      .filter(
        (e, i, all) =>
          !segments.has(e.id) &&
          (!e.slotId || all.findIndex((x) => x.slotId === e.slotId) === i),
      )
      .map((e) => {
        const legacyCable =
          e.exerciseId === "lateral" || e.exerciseId === "curl";
        return {
          id: e.id,
          exerciseId: legacyCable
            ? e.exerciseId === "lateral"
              ? "dblateral"
              : "dbcurl"
            : e.exerciseId,
          machineId: legacyCable
            ? "m-dumbbell"
            : e.machineId === "m-cable" && e.exerciseId !== "pushdown"
              ? ""
              : e.machineId,
          sets: 4,
          min: 10,
          max: 10,
          rest: e.rest,
        };
      }),
  };
}
export function machineStats(
  state: State,
  id: string,
  history = state.history,
) {
  const ws = history.filter((w) =>
    w.entries.some((e) => e.machineId === id && working(e).length),
  );
  const es = ws.flatMap((w) => w.entries.filter((e) => e.machineId === id));
  const sets = es.flatMap(working);
  return {
    sessions: ws.length,
    sets: sets.length,
    reps: sets.reduce((n, s) => n + s.reps, 0),
    volume: sets.reduce((n, s) => n + s.kg * s.reps, 0),
    last: ws.length
      ? Math.max(...ws.map((w) => w.finished ?? w.started))
      : null,
    exercises: [
      ...new Set(
        es.filter((e) => working(e).length).map((e) => e.exerciseName),
      ),
    ],
  };
}
export function recordTimeline(s: State) {
  const peak = new Map<string, number>();
  const sorted = [...s.history].sort((a, b) => a.finished! - b.finished!);
  const result: { date: number; records: ReturnType<typeof records> }[] = [];
  for (const workout of sorted) {
    const changes = records(s, workout, peak);
    for (const entry of workout.entries) {
      const key = JSON.stringify([entry.exerciseId, entry.machineId]);
      for (const set of working(entry))
        peak.set(key, Math.max(peak.get(key) ?? 0, set.kg));
    }
    result.push({ date: workout.finished!, records: changes });
  }
  return result
    .flatMap((r) => r.records.map((p) => ({ ...p, date: r.date })))
    .reverse();
}
export function records(state: State, w: Workout, peak?: Map<string, number>) {
  const combinations = new Map<string, Entry[]>();
  for (const entry of w.entries) {
    const key = JSON.stringify([entry.exerciseId, entry.machineId]);
    combinations.set(key, [...(combinations.get(key) ?? []), entry]);
  }
  return [...combinations.values()].flatMap((entries) => {
    const e = entries[0],
      done = entries.flatMap(working);
    if (!done.length) return [];
    const historical = peak
      ? []
      : state.history
          .filter(
            (h) =>
              h.id !== w.id && (h.finished ?? 0) < (w.finished ?? Date.now()),
          )
          .flatMap((h) =>
            h.entries.filter(
              (x) =>
                x.exerciseId === e.exerciseId && x.machineId === e.machineId,
            ),
          )
          .flatMap(working);
    const max = Math.max(...done.map((s) => s.kg));
    const best =
      peak?.get(JSON.stringify([e.exerciseId, e.machineId])) ??
      (historical.length
        ? historical.reduce((n, s) => Math.max(n, s.kg), 0)
        : null);
    return max > 0 && (best === null || max > best)
      ? [
          {
            name: e.exerciseName,
            machine: e.machineName,
            machineId: e.machineId,
            exerciseId: e.exerciseId,
            kg: max,
            previousKg: best,
            first: best === null,
          },
        ]
      : [];
  });
}
export function weekStart(now = new Date()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}
export const weekHistory = (s: State) => {
  const start = weekStart();
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return s.history.filter(
    (w) =>
      (w.finished ?? 0) >= start.getTime() && (w.finished ?? 0) < end.getTime(),
  );
};
export function scheduledDay(w: Workout) {
  return w.plannedDate === undefined
    ? localDay(new Date(w.finished ?? w.started))
    : w.plannedDate;
}
export function pendingDates(s: State, p: Program) {
  const now = new Date();
  const completed = new Set(
    s.history.filter((w) => w.programId === p.id).map(scheduledDay),
  );
  const dates: string[] = [];
  for (let i = -6; i <= 7; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() + i);
    const date = localDay(d);
    if (
      p.days.includes(d.getDay()) &&
      date >= localDay(new Date(s.profile.createdAt)) &&
      !completed.has(date)
    )
      dates.push(date);
  }
  return dates;
}
export function plannedCompletion(s: State) {
  const start = weekStart();
  const slots = s.programs
    .filter((p) => !p.archived)
    .flatMap((p) =>
      p.days.map((day) => {
        const date = new Date(start);
        date.setDate(date.getDate() + ((day + 6) % 7));
        return { programId: p.id, date: localDay(date) };
      }),
    );
  const matched = slots.filter((slot) =>
    s.history.some(
      (w) => w.programId === slot.programId && scheduledDay(w) === slot.date,
    ),
  ).length;
  return {
    planned: slots.length,
    matched,
    extra: weekHistory(s).filter((w, i, list) => {
      const day = scheduledDay(w);
      if (day === null) return true;
      if (
        w.plannedDate === undefined &&
        !slots.some(
          (slot) => slot.programId === w.programId && slot.date === day,
        )
      )
        return true;
      return list
        .slice(0, i)
        .some((x) => x.programId === w.programId && scheduledDay(x) === day);
    }).length,
  };
}
export function trainingFrequency(history: Workout[], now = new Date()) {
  const weeks = new Map<string, number>();
  for (const w of history) {
    const key = localDay(weekStart(new Date(w.finished ?? w.started)));
    weeks.set(key, (weeks.get(key) ?? 0) + 1);
  }
  if (weeks.size) {
    const earliest = [...weeks.keys()].sort()[0];
    const cursor = new Date(`${earliest}T12:00:00`),
      end = weekStart(now);
    // Keep inactive weeks visible instead of collapsing gaps in consistency.
    while (localDay(cursor) <= localDay(end)) {
      const key = localDay(cursor);
      if (!weeks.has(key)) weeks.set(key, 0);
      cursor.setDate(cursor.getDate() + 7);
    }
  }
  return [...weeks]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, value]) => ({ date, value }));
}
export function weightTrend(s: State, now = new Date()) {
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  end.setDate(end.getDate() + 1);
  const currentStart = new Date(end);
  currentStart.setDate(currentStart.getDate() - 7);
  const previousStart = new Date(currentStart);
  previousStart.setDate(previousStart.getDate() - 7);
  const recent = s.weights.filter(
    (w) => w.date >= localDay(currentStart) && w.date < localDay(end),
  );
  const prior = s.weights.filter(
    (w) => w.date >= localDay(previousStart) && w.date < localDay(currentStart),
  );
  const average = (xs: State["weights"]) =>
    xs.length ? xs.reduce((sum, w) => sum + w.kg, 0) / xs.length : null;
  const current = average(recent),
    previous = average(prior);
  const delta =
    current !== null && previous !== null ? current - previous : null;
  const target = s.profile.targetKg;
  const direction =
    current === null || previous === null || target === null
      ? "unknown"
      : Math.abs(target - current) < Math.abs(target - previous)
        ? "toward"
        : Math.abs(target - current) > Math.abs(target - previous)
          ? "away"
          : "steady";
  return {
    current,
    previous,
    delta,
    direction,
    recentCount: recent.length,
    priorCount: prior.length,
  };
}
export function nextProgram(s: State, offset = 0) {
  for (let i = offset; i < offset + 8; i++) {
    const d = new Date();
    d.setDate(d.getDate() + i);
    const programs = s.programs.filter(
      (p) => !p.archived && p.days.includes(d.getDay()),
    );
    const p = programs.find(
      (p) =>
        !s.history.some(
          (w) => w.programId === p.id && scheduledDay(w) === localDay(d),
        ),
    );
    if (p) return { program: p, date: d };
  }
  const p = s.programs.find((p) => !p.archived);
  return p ? { program: p, date: new Date(), unscheduled: true } : null;
}
