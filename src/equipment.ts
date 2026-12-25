import { type State, type Machine, type Workout } from "./model";
import { newEntry } from "./logic";
import { pending } from "./guide";
import { visualKind } from "./MachineVisual";

const supported: Record<string, string[]> = {
  bench: ["bench", "press"],
  press: ["press", "bench"],
  pulldown: ["pulldown"],
  row: ["row"],
  legpress: ["legpress"],
  legcurl: ["legcurl"],
  dblateral: ["dumbbell"],
  dbcurl: ["dumbbell"],
  dbpress: ["dumbbell"],
  dbrow: ["dumbbell"],
  goblet: ["dumbbell"],
  abs: ["abs"],
  chestfly: ["chestfly"],
  rearfly: ["rearfly"],
  pushdown: ["triceps", "cable"],
};
export function compatible(m: Machine, exercise: string) {
  if (m.archived) return false;
  const visual = visualKind(m);
  if (
    m.type === "Cable" ||
    visual === "triceps" ||
    visual === "cable" ||
    m.id === "m-cable"
  )
    return exercise === "pushdown";
  return (
    !visual || !supported[exercise] || supported[exercise].includes(visual)
  );
}
export function defaultMachine(s: State, exercise: string) {
  const choices = s.machines.filter((m) => compatible(m, exercise));
  const known = s.programs
    .filter((p) => !p.archived)
    .flatMap((p) => p.items)
    .find(
      (i) =>
        i.exerciseId === exercise && choices.some((m) => m.id === i.machineId),
    );
  return (
    known?.machineId ??
    choices.find((m) => supported[exercise]?.includes(visualKind(m) ?? ""))
      ?.id ??
    ""
  );
}
export function swapRemaining(
  s: State,
  w: Workout,
  entryId: string,
  exerciseId: string,
  machineId: string,
) {
  const old = w.entries.find((e) => e.id === entryId);
  if (
    !old ||
    !pending(old) ||
    (exerciseId === old.exerciseId && machineId === old.machineId)
  )
    return;
  if (
    machineId &&
    !s.machines.some((m) => m.id === machineId && compatible(m, exerciseId))
  )
    throw Error("Choose available equipment.");
  const left = old.sets.filter((x) => !x.done);
  const next = newEntry(s, {
    id: old.slotId ?? old.id,
    exerciseId,
    machineId,
    sets: left.length,
    min: old.min,
    max: old.max,
    rest: old.rest,
  });
  old.slotId = next.slotId;
  next.sets.forEach((set, i) => {
    set.kind = left[i].kind;
  });
  next.targetSets = left.filter((x) => x.kind === "work").length;
  old.sets = old.sets.filter((x) => x.done);
  w.entries.splice(
    w.entries.indexOf(old),
    1,
    ...(old.sets.length ? [old, next] : [next]),
  );
  w.guide = { entryId: next.id, stage: "train" };
  w.restUntil = null;
  delete w.pausedRest;
  delete w.undo;
}
