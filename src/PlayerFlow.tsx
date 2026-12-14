import type { ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Dices,
  Minus,
  Plus,
  BookOpen,
} from "lucide-react";
import { type Action, current, problems, editRoute } from "./engine";
import type { Workspace } from "./storage";
import { Diff } from "./Character";
export function Summary({ ws }: { ws: Workspace }) {
  const { snapshot: s } = ws.draft;
  return (
    <dl>
      {s.fields.map((x, i) => (
        <div key={i}>
          <dt>{x.label}</dt>
          <dd>{x.value ?? "—"}</dd>
        </div>
      ))}
      {s.skills.map((x) => (
        <div key={x.id}>
          <dt>{x.name}</dt>
          <dd>{x.total}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PlayerFlow({
  ws,
  locked = false,
  failed = false,
  send,
  alert,
  preview = false,
}: {
  ws: Workspace;
  locked?: boolean;
  failed?: boolean;
  send: (a: Action) => void;
  alert?: ReactNode;
  preview?: boolean;
}) {
  const { mod: m, draft: d } = ws;
  const { node, page } = current(m, d),
    s = d.snapshot;
  const steps = editRoute(m);
  const index = steps.findIndex((p) => p.id === node.id);
  const interactive = node.type === "page" || node.type === "notice";
  const exit = (port: string) => send({ action: "exit", payload: { port } });
  const pool = m.rules.pool;
  const actions = (
    <div
      className="actions row"
      data-align={page?.navigation?.align ?? "split"}
      data-placement={page?.navigation?.placement ?? "bottom"}
    >
      {interactive && (node.out.back || node.out.edit) && (
        <button
          disabled={locked}
          onClick={() => exit(node.out.back ? "back" : "edit")}
        >
          <ArrowLeft />
          {page?.navigation?.back ?? "上一步"}
        </button>
      )}
      {node.type === "repair" && (
        <>
          <button disabled={locked} onClick={() => exit("cancel")}>
            <ArrowLeft />
            返回调整
          </button>
          <button disabled={locked} onClick={() => exit("done")}>
            重新校验
          </button>
        </>
      )}

      {interactive && (
        <button
          disabled={locked || failed}
          className="primary"
          onClick={() => exit("confirm")}
        >
          {m.flows.nodes.find((n) => n.id === node.out.confirm)?.type === "end"
            ? ws.editToken
              ? "保存为 V" + (ws.version + 1)
              : preview
                ? "完成试跑"
                : "保存角色"
            : (page?.navigation?.next ?? "下一步")}
          <ArrowRight />
        </button>
      )}
    </div>
  );

  return (
    <>
      {ws.editToken ? (
        <nav className="editSteps" aria-label="跳转到编辑步骤">
          {steps.map((step, i) => (
            <button
              key={step.id}
              aria-current={step.id === node.id ? "step" : undefined}
              disabled={locked || failed || step.id === node.id}
              onClick={() =>
                send({ action: "edit.jump", payload: { target: step.id } })
              }
            >
              <b>{i + 1}</b>
              {step.title}
            </button>
          ))}
        </nav>
      ) : (
        <nav>
          {steps.map((p, i) => (
            <div
              key={p.id}
              className={i <= index ? "on" : ""}
              aria-current={index === i ? "step" : undefined}
            >
              <b>{i < index ? <Check /> : i + 1}</b>
              {p.title}
            </div>
          ))}
        </nav>
      )}
      {alert}
      <div className="grid">
        <section>
          <h2>
            {node.type === "notice"
              ? node.title
              : (page?.title ?? "分配尚未完成")}
          </h2>
          {page?.navigation?.placement === "top" && actions}
          {node.type === "notice" && <p className="stepNotice">{node.body}</p>}
          <div className={page?.columns === 2 ? "pageColumns" : "pageStack"}>
            {page?.components.map((c, i) => {
              if (c.type === "summary") return <Summary key={i} ws={ws} />;
              const target = c.bind,
                f = m.model.fields.find((v) => v.id === target);
              switch (c.type) {
                case "input": {
                  if (f?.type !== "text") return null;
                  const props = {
                    defaultValue: d.inputs[target],
                    disabled: failed,
                    maxLength: f.limit,
                    required: f.required,
                    onChange: (
                      e: React.ChangeEvent<
                        HTMLInputElement | HTMLTextAreaElement
                      >,
                    ) =>
                      send({
                        action: "input.set",
                        payload: { target, value: e.target.value },
                      }),
                  };
                  return (
                    <label key={target} className={c.wide ? "wide" : undefined}>
                      {f.label}
                      {!f.required && <small>选填</small>}
                      {f.limit > 60 ? (
                        <textarea {...props} rows={3} />
                      ) : (
                        <input {...props} />
                      )}
                    </label>
                  );
                }
                case "choice":
                  return (
                    <div key={i}>
                      {m.tables.choices.map((v) => (
                        <button
                          key={v.id}
                          disabled={locked}
                          aria-pressed={d.inputs[target] === v.id}
                          className="option"
                          onClick={() =>
                            send({
                              action: "choice.set",
                              payload: { target, value: v.id },
                            })
                          }
                        >
                          {v.name}
                          <span>{v.description}</span>
                        </button>
                      ))}
                    </div>
                  );
                case "roll":
                  return (
                    <div className="roll row" key={i}>
                      <Dices />
                      <strong>{f?.label}</strong>
                      <small>{m.rules.roll.expression}</small>
                      <span className="space" />
                      {d.rolls.length ? (
                        <strong>
                          {d.rolls[0].faces.join(" + ")} = {d.rolls[0].total}
                        </strong>
                      ) : (
                        <button
                          disabled={locked}
                          onClick={() =>
                            send({ action: "roll", payload: { target } })
                          }
                        >
                          掷骰
                        </button>
                      )}
                    </div>
                  );
                case "pool":
                  return (
                    <div key={i}>
                      <div className="roll row">
                        剩余{pool.label}
                        <span className="space" />
                        <strong>
                          {s.remaining} / {pool.budget}
                        </strong>
                      </div>
                      {s.skills.map((x) => {
                        function adjust(n: number) {
                          send({
                            action: "allocation.set",
                            payload: {
                              pool: pool.id,
                              target: x.id,
                              amount: x.spent + n,
                            },
                          });
                        }
                        return (
                          <div className="skill" key={x.id}>
                            <div className="row">
                              <strong>{x.name}</strong>
                              <span className="space" />
                              <button
                                className="icon"
                                aria-label={"减少" + x.name}
                                disabled={locked || !x.spent}
                                onClick={() => adjust(-1)}
                              >
                                <Minus />
                              </button>
                              {x.spent}
                              <button
                                className="icon"
                                aria-label={"增加" + x.name}
                                disabled={locked || !s.remaining}
                                onClick={() => adjust(1)}
                              >
                                <Plus />
                              </button>
                            </div>
                            <p>{x.description}</p>
                            <small>
                              基础 {x.base} ＋ 投入 {x.spent}
                              {x.sources.map((e, j) => (
                                <span key={j}>
                                  {" "}
                                  ＋{" "}
                                  {m.tables.choices.find(
                                    (v) => v.id === e.source,
                                  )?.name ??
                                    m.rules.modifiers?.find(
                                      (r) => r.id === e.source,
                                    )?.label}{" "}
                                  {e.add}
                                </span>
                              ))}{" "}
                              ＝ {x.total}
                            </small>
                          </div>
                        );
                      })}
                    </div>
                  );
              }
            })}
          </div>
          {node.type === "repair" &&
            problems(m, d).map((t) => <p key={t}>{t}</p>)}
          {ws.base &&
            interactive &&
            m.flows.nodes.find((n) => n.id === node.out.confirm)?.type ===
              "end" && (
              <>
                <h3>相对 V{ws.version} 的变化</h3>
                <Diff before={ws.base} after={d} />
              </>
            )}
          {page?.navigation?.placement !== "top" && actions}
        </section>
        <aside>
          <div className="row">
            <BookOpen />
            <h2>
              {page?.components.some((c) => c.type === "summary")
                ? "档案信息"
                : "角色摘要"}
            </h2>
          </div>
          {page?.components.some((c) => c.type === "summary") ? (
            <p>
              {m.manifest.name} · v{m.lock.version}
              <br />
              等待确认
              {m.pdf.mode === "editable" &&
                " · " + m.pdf.bindings.length + " 个表单字段"}
            </p>
          ) : (
            <Summary ws={ws} />
          )}
          <small>掷骰记录 · {d.rolls.length} 次</small>
        </aside>
      </div>
    </>
  );
}
