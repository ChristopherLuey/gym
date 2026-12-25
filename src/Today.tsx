import { useState } from "react";
import { Check, Play, RotateCcw, ArrowRight } from "lucide-react";
import {
  type Program,
  type State,
  formatDate,
  localDay,
  repTarget,
} from "./model";
import {
  nextProgram,
  repeatProgram,
  machineStats,
  pendingDates,
} from "./logic";
import { guidePosition } from "./guide";
import { MachineVisual } from "./MachineVisual";
import { Button, Modal } from "./ui";

export function Today({
  state: s,
  start,
  resume,
  navigate,
  showWorkout,
}: {
  state: State;
  resume: () => Promise<void>;
  start: (p: Program, date: string | null) => void;
  navigate: (page: string) => void;
  showWorkout: (id: string) => void;
}) {
  const [peek, setPeek] = useState("");
  const w = s.active;
  const next = nextProgram(s);
  const program = next?.program;
  const date = next && !next.unscheduled ? localDay(next.date) : null;
  const current = w ? guidePosition(w) : null;
  const last = s.history.at(-1);
  const planned =
    w?.entries.map((e) => ({
      id: e.id,
      name: e.exerciseName,
      machineId: e.machineId,
      min: e.min,
      max: e.max,
      sets: e.sets.length,
      done: e.sets.length > 0 && e.sets.every((x) => x.done),
    })) ??
    program?.items.map((x) => ({
      ...x,
      name: s.exercises.find((e) => e.id === x.exerciseId)?.name,
      done: false,
    })) ??
    [];
  const uniform =
    planned.length > 0 &&
    planned.every(
      (x) =>
        x.sets === planned[0].sets &&
        x.min === planned[0].min &&
        x.max === planned[0].max,
    );
  const selected = s.machines.find((m) => m.id === peek);
  const stats = selected && machineStats(s, selected.id);
  const missed = s.programs
    .filter((p) => !p.archived)
    .flatMap((p) =>
      pendingDates(s, p)
        .filter((day) => day < localDay())
        .map((day) => ({ p, day })),
    )
    .sort((a, b) => b.day.localeCompare(a.day))[0];
  return (
    <div className="day">
      <h1>Today</h1>
      <div className="day-card">
        <div className="day-heading">
          <h2>{w?.name ?? program?.name ?? "Choose a plan"}</h2>
          {w ? (
            <span className="accent">
              {w.pausedAt !== null ? "Paused · " : ""}
              {current?.entry && current.set
                ? current.entry.exerciseName +
                  " · Set " +
                  (current.entry.sets.indexOf(current.set) + 1) +
                  " of " +
                  current.entry.sets.length
                : "Ready to save"}
            </span>
          ) : (
            program && (
              <span>
                {date && date !== localDay() ? formatDate(date) + " · " : ""}
                {planned.length} exercises
                {uniform
                  ? " · " +
                    planned[0].sets +
                    " × " +
                    repTarget(planned[0].min, planned[0].max) +
                    " each"
                  : ""}
              </span>
            )
          )}
        </div>
        <div className="day-plan">
          {planned.map((x, i) => {
            const machine = s.machines.find((m) => m.id === x.machineId);
            const active = x.id === current?.entry?.id;
            return (
              <button
                key={x.id}
                className={
                  "exercise-preview plan-link" + (active ? " here" : "")
                }
                onClick={() =>
                  w
                    ? void resume()
                    : machine
                      ? setPeek(machine.id)
                      : navigate("Programs")
                }
              >
                <MachineVisual machine={machine} compact />
                <span>
                  <strong>{x.name}</strong>
                  {machine?.name !== x.name && (
                    <small>{machine?.name ?? "Choose equipment"}</small>
                  )}
                  {!uniform && (
                    <small>
                      {x.sets} × {repTarget(x.min, x.max)}
                    </small>
                  )}
                </span>
                {x.done ? (
                  <Check size={17} className="accent" />
                ) : active ? (
                  <ArrowRight size={18} />
                ) : (
                  <small>{String(i + 1).padStart(2, "0")}</small>
                )}
              </button>
            );
          })}
        </div>
        <div className="start-dock">
          <Button
            variant="large full primary"
            onClick={() =>
              w
                ? void resume()
                : program
                  ? start(program, date)
                  : navigate("Programs")
            }
          >
            <Play size={18} fill="currentColor" />
            {w
              ? "Resume workout"
              : program
                ? date && date !== localDay()
                  ? "Start early"
                  : "Start workout"
                : "Create a program"}
          </Button>
        </div>
      </div>
      {!w && missed && (
        <Button
          variant="ghost full"
          onClick={() => start(missed.p, missed.day)}
        >
          Do missed {missed.p.name} · {formatDate(missed.day)}
        </Button>
      )}
      {!w && last && (
        <div className="row last-action">
          <Button variant="ghost" onClick={() => showWorkout(last.id)}>
            Last · {last.name}
          </Button>
          <Button
            variant="ghost"
            aria-label="Repeat last workout"
            onClick={() => start(repeatProgram(last), null)}
          >
            <RotateCcw size={15} /> Repeat
          </Button>
        </div>
      )}
      {selected && stats && (
        <Modal title={selected.name} onClose={() => setPeek("")}>
          <div className="equipment-hero">
            <MachineVisual machine={selected} />
          </div>
          <div className="row">
            <strong>{selected.area}</strong>
            <span>
              {stats.last
                ? "Last used " + formatDate(stats.last)
                : selected.type}
            </span>
          </div>
          {!!stats.sessions && (
            <p>
              {stats.sessions} workouts · {stats.sets} sets
            </p>
          )}
          <Button
            variant="secondary full space-top"
            onClick={() => setPeek("")}
          >
            Back to Today
          </Button>
        </Modal>
      )}
    </div>
  );
}
