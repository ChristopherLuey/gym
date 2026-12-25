import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { type Entry, type State } from "./model";
import { MachineVisual } from "./MachineVisual";
import { compatible, defaultMachine, swapRemaining } from "./equipment";
import { doLater, pending } from "./guide";
import { changeActive } from "./db";
import { Button, Field, Modal } from "./ui";
export function Swap({
  s,
  entry,
  onClose,
}: {
  s: State;
  entry: Entry;
  onClose: () => void;
}) {
  const w = s.active!;
  const next = w.entries.find((e) => e.id !== entry.id && pending(e));
  const [exercise, pick] = useState(entry.exerciseId);
  const machines = s.machines.filter(
    (m) =>
      compatible(m, exercise) &&
      !(exercise === entry.exerciseId && entry.machineId === m.id),
  );
  const alt =
    s.exercises.find((e) => e.id === entry.exerciseId)?.alternatives ?? [];
  const alternatives = entry.exerciseId === "bench" ? ["dbpress", ...alt] : alt;
  const swap = async (exerciseId: string, machineId: string) => {
    try {
      await changeActive(w.id, (session) =>
        swapRemaining(s, session, entry.id, exerciseId, machineId),
      );
    } catch {
      onClose();
      return;
    }
    onClose();
  };
  return (
    <Modal title={entry.exerciseName} onClose={onClose}>
      {next && (
        <div className="later">
          <Button
            variant="primary full large"
            onClick={async () => {
              await changeActive(w.id, (w) => doLater(w, entry.id));
              onClose();
            }}
          >
            Do {next.exerciseName} next <ArrowRight size={17} />
          </Button>
          <small>Move {entry.exerciseName} to the end for today</small>
        </div>
      )}
      <Field label="Exercise">
        <select value={exercise} onChange={(e) => pick(e.target.value)}>
          {s.exercises
            .filter((e) => !e.archived || e.id === entry.exerciseId)
            .map((e) => (
              <option value={e.id} key={e.id}>
                {e.name}
              </option>
            ))}
        </select>
      </Field>
      <div className="guide-plan-list">
        {machines.map((m) => (
          <button
            className="guide-plan-item"
            key={m.id}
            onClick={() => void swap(exercise, m.id)}
          >
            <MachineVisual compact machine={m} />
            <span>{m.name}</span>
            <ArrowRight size={16} />
          </button>
        ))}
        {exercise === entry.exerciseId &&
          alternatives.map((id) => {
            const ex = s.exercises.find((e) => e.id === id && !e.archived);
            const m = s.machines.find((m) => m.id === defaultMachine(s, id));
            if (!ex || !m || m.id === entry.machineId) return null;
            return (
              <button
                className="guide-plan-item"
                key={id}
                onClick={() => void swap(id, m.id)}
              >
                <MachineVisual compact machine={m} />
                <span>
                  {ex.name}
                  <small>{m.name}</small>
                </span>
                <ArrowRight size={16} />
              </button>
            );
          })}
        {!machines.length && !alternatives.length && (
          <small>No other matching machine</small>
        )}
        {(exercise !== entry.exerciseId || entry.machineId) && (
          <Button variant="ghost" onClick={() => void swap(exercise, "")}>
            Use without equipment
          </Button>
        )}
      </div>
    </Modal>
  );
}
