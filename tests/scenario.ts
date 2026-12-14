import { create, dispatch, type Action, type Draft } from "../src/engine";
import type { Mod } from "../src/contracts";
export function run(m: Mod) {
  let d = create(m, "lin");
  const dice = [4, 3, 5];
  const send = (a: Action) => {
    d = dispatch(
      m,
      d,
      {
        draftId: d.draftId,
        actionId: "a" + d.revision,
        expectedRevision: d.revision,
        ...a,
      },
      () => dice.shift()!,
    ).draft;
    return d;
  };
  const exit = (port = "confirm") =>
    send({ action: "exit", payload: { port } });
  const choose = (i: number) =>
    send({
      action: "choice.set",
      payload: { target: m.rules.choice, value: m.tables.choices[i].id },
    });
  const spend = (i: number, amount: number) =>
    send({
      action: "allocation.set",
      payload: { pool: m.rules.pool.id, target: m.tables.skills[i].id, amount },
    });
  const setName = (value: string) =>
    send({
      action: "input.set",
      payload: { target: m.model.fields[0].id, value },
    });
  setName("林澈");
  send({ action: "roll", payload: { target: m.rules.roll.target } });
  const resume = (saved: Draft) => {
    d = structuredClone(saved);
  };
  return {
    get draft() {
      return d;
    },
    send,
    exit,
    choose,
    spend,
    resume,
    setName,
  };
}
export function complete(m: Mod) {
  const s = run(m);
  s.exit();
  s.choose(0);
  s.exit();
  s.spend(0, 4);
  s.spend(1, 2);
  s.exit();
  return s.exit();
}
