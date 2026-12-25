import { useState } from "react";
import { Plus, Utensils, Trash2 } from "lucide-react";
import { type State, localDay, fromKg, toKg, uid, formatDate } from "./model";
import { change } from "./db";
import { weightTrend } from "./logic";
import { Button, Card, Field, Heading, SectionTitle, Stat, Modal } from "./ui";
export function WeighIn({ s }: { s: State }) {
  const [value, input] = useState("");
  const kg = s.weights.find((w) => w.date === localDay())?.kg;
  return (
    <form
      className="weigh-in"
      onSubmit={async (e) => {
        e.preventDefault();
        await change((s) => {
          const date = localDay(),
            kg = toKg(Number(value), s.profile.units);
          const previous = s.weights.find((w) => w.date === date);
          if (previous) previous.kg = kg;
          else s.weights.push({ id: uid(), date, kg });
        });
        input("");
      }}
    >
      <Field label={"Weight today (" + s.profile.units + ")"}>
        <input
          type="number"
          required
          min="20"
          step="0.1"
          max={s.profile.units === "kg" ? 500 : 1100}
          placeholder={kg ? String(fromKg(kg, s.profile.units)) : "—"}
          inputMode="decimal"
          value={value}
          onChange={(e) => input(e.target.value)}
        />
      </Field>
      <Button variant="secondary" aria-label="Save weigh-in">
        {kg ? "Update" : "Save"}
      </Button>
    </form>
  );
}
export function Nutrition({ state: s }: { state: State }) {
  const [recent, setRecent] = useState(""),
    [date, setDate] = useState(localDay()),
    [name, setName] = useState(""),
    [protein, setProtein] = useState(""),
    [calories, setCalories] = useState(""),
    [meal, setMeal] = useState(false),
    [goal, setGoal] = useState(false),
    [pg, setPg] = useState(String(s.profile.proteinGoal ?? "")),
    [cg, setCg] = useState(String(s.profile.calorieGoal ?? "")),
    [target, setTarget] = useState(
      s.profile.targetKg
        ? String(fromKg(s.profile.targetKg, s.profile.units))
        : "",
    );
  const weights = [...s.weights].sort((a, b) => a.date.localeCompare(b.date));
  const current = weights.at(-1);
  const trend = weightTrend(s),
    avg = trend.current;
  const logs = s.nutrition.filter((n) => n.date === date);
  const proteinTotal = logs.reduce((n, l) => n + l.protein, 0),
    calorieTotal = logs.reduce((n, l) => n + l.calories, 0),
    goalProtein =
      s.profile.proteinGoal ?? (current ? Math.round(current.kg * 1.6) : null);

  const log = async (
    food: { name: string; protein: number; calories: number },
    save = false,
  ) => {
    const id = uid();
    await change((s) => {
      const entry = {
        name: food.name,
        protein: food.protein,
        calories: food.calories,
      };
      s.nutrition.push({ ...entry, date, id });
      if (save) s.meals.push({ ...entry, id: uid() });
    });
    setRecent(id);
  };
  const detailed = s.profile.tracking;
  const toggle = () =>
    void change((s) => {
      s.profile.tracking = !s.profile.tracking;
    });
  return (
    <>
      <Heading
        title="Nutrition"
        action={
          <Button variant="secondary" onClick={() => setGoal(true)}>
            Adjust goals
          </Button>
        }
      />
      <div className="split-grid fuel">
        <Card>
          <SectionTitle
            title="Protein"
            extra={
              <input
                className="log-date"
                type="date"
                aria-label="Logging date"
                required
                value={date}
                max={localDay()}
                onChange={(e) => {
                  if (e.target.value && e.target.value <= localDay())
                    setDate(e.target.value);
                }}
              />
            }
          />
          <div className="protein-total">
            {Number(proteinTotal.toFixed(1))}
            <span>{goalProtein ? " / " + goalProtein : ""} g</span>
          </div>
          {goalProtein && (
            <>
              <div className="bar">
                <span
                  style={{
                    width:
                      Math.min(100, (proteinTotal * 100) / goalProtein) + "%",
                  }}
                />
              </div>
              <small>
                {Number(Math.max(0, goalProtein - proteinTotal).toFixed(1))} g
                remaining
              </small>
            </>
          )}
          <div className="quick-meals">
            {s.meals.map((m) => (
              <Button
                key={m.id}
                variant="secondary"
                onClick={() => void log(m)}
              >
                + {m.name} <small>{m.protein} g</small>
              </Button>
            ))}
          </div>
          {logs.some((l) => l.id === recent) && (
            <div className="row added-meal" role="status">
              <small>Added · {logs.find((l) => l.id === recent)?.name}</small>
              <Button
                variant="ghost"
                onClick={() =>
                  void change((s) => {
                    s.nutrition = s.nutrition.filter((l) => l.id !== recent);
                  })
                }
              >
                Undo
              </Button>
            </div>
          )}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await log(
                {
                  name: (detailed && name.trim()) || "Protein entry",
                  protein: Number(protein),
                  calories: detailed ? Number(calories) : 0,
                },
                detailed && meal,
              );
              setName("");
              setProtein("");
              setMeal(false);
              setCalories("");
            }}
          >
            <div className="weigh-in">
              <Field label="Protein (g)">
                <input
                  required
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.1"
                  max="1000"
                  value={protein}
                  onChange={(e) => setProtein(e.target.value)}
                />
              </Field>
              <Button variant="primary">Add entry</Button>
            </div>
            {detailed && (
              <details>
                <summary>Meal details</summary>
                <Field label="Food or meal (optional)">
                  <input
                    maxLength={120}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </Field>
                <Field label="Calories (optional)">
                  <input
                    type="number"
                    min="0"
                    max="20000"
                    value={calories}
                    onChange={(e) => setCalories(e.target.value)}
                  />
                </Field>
                <label className="check-option">
                  <input
                    type="checkbox"
                    checked={meal}
                    onChange={(e) => setMeal(e.target.checked)}
                  />
                  Save as a frequent meal
                </label>
              </details>
            )}
          </form>
          <Button variant="ghost" onClick={toggle}>
            {detailed ? "Skip detailed food tracking" : "Enable meal details"}
          </Button>
        </Card>
        <Card>
          <SectionTitle title="Weight" />
          <WeighIn s={s} />
          {current && (
            <div className="list-line">
              <span>Latest · {formatDate(current.date)}</span>
              <strong>
                {fromKg(current.kg, s.profile.units)} {s.profile.units}
              </strong>
            </div>
          )}
          {avg && (
            <div className="list-line">
              <span>7-day average</span>
              <strong>
                {fromKg(avg, s.profile.units)} {s.profile.units}
              </strong>
            </div>
          )}
          {s.profile.targetKg && (
            <div className="list-line">
              <span>Target</span>
              <strong>
                {fromKg(s.profile.targetKg, s.profile.units)} {s.profile.units}
              </strong>
            </div>
          )}
          {trend.delta !== null && (
            <small>
              {trend.delta > 0 ? "+" : ""}
              {fromKg(trend.delta, s.profile.units)} {s.profile.units} this week{" "}
              {s.profile.targetKg &&
                " · " + trend.direction + " relative to target"}
            </small>
          )}
        </Card>
      </div>
      {logs.length > 0 && (
        <Card>
          <SectionTitle title={detailed ? "Food log" : "Protein entries"} />
          {logs.map((l) => (
            <div key={l.id} className="food-entry">
              <div>
                <strong>{l.name}</strong>
                <small>
                  {l.protein} g protein
                  {detailed && l.calories ? " · " + l.calories + " kcal" : ""}
                </small>
              </div>
              <Button
                variant="icon ghost"
                aria-label={"Delete food entry " + l.name}
                onClick={() =>
                  void change((s) => {
                    s.nutrition = s.nutrition.filter((x) => x.id !== l.id);
                  })
                }
              >
                <Trash2 size={16} />
              </Button>
            </div>
          ))}
          {detailed && (calorieTotal > 0 || s.profile.calorieGoal) && (
            <Stat
              label="Calories"
              value={calorieTotal}
              detail={
                s.profile.calorieGoal
                  ? "Goal · " + s.profile.calorieGoal + " kcal"
                  : undefined
              }
            />
          )}
        </Card>
      )}
      {s.meals.length > 0 && (
        <details>
          <summary>Frequent meals</summary>
          {s.meals.map((m) => (
            <div key={m.id} className="list-line">
              {m.name}
              <Button
                variant="icon ghost"
                aria-label={"Remove meal " + m.name}
                onClick={() =>
                  void change((s) => {
                    s.meals = s.meals.filter((x) => x.id !== m.id);
                  })
                }
              >
                <Trash2 size={16} />
              </Button>
            </div>
          ))}
        </details>
      )}
      {goal && (
        <Modal title="Your nutrition goals" onClose={() => setGoal(false)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await change((s) => {
                s.profile.proteinGoal = pg ? Number(pg) : null;
                s.profile.calorieGoal = cg ? Number(cg) : null;
                s.profile.targetKg = target
                  ? toKg(Number(target), s.profile.units)
                  : null;
              });
              setGoal(false);
            }}
          >
            <Field
              label="Protein goal (g/day)"
              hint="Leave blank to use 1.6 g/kg of your latest recorded weight."
            >
              <input
                type="number"
                min="1"
                max="1000"
                value={pg}
                onChange={(e) => setPg(e.target.value)}
              />
            </Field>
            <Field label="Calorie target (optional)">
              <input
                type="number"
                min="1"
                max="20000"
                value={cg}
                onChange={(e) => setCg(e.target.value)}
              />
            </Field>
            <Field label={`Target weight (${s.profile.units}, optional)`}>
              <input
                type="number"
                min="20"
                max={s.profile.units === "kg" ? 500 : 1100}
                step="0.1"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              />
            </Field>
            <a
              className="text-button"
              href="https://pmc.ncbi.nlm.nih.gov/articles/PMC5477153/"
              target="_blank"
              rel="noreferrer"
            >
              Protein guidance · ISSN ↗
            </a>
            <Button variant="primary">Save goals</Button>
          </form>
        </Modal>
      )}
    </>
  );
}
