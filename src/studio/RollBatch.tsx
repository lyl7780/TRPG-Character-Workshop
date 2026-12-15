import { numericRows, numericLabel } from "../data";
import { useState, useRef, useEffect } from "react";
import { Dices, X } from "lucide-react";
import type { Page } from "../contracts";
import { diceRange, rollRules } from "../mechanics";
import { createRollSet } from "./components";
import { type Change, type Project } from "./project";

export function RollBatch({
  p,
  page,
  change,
  reveal,
}: {
  p: Project;
  page: Page;
  change: Change;
  reveal: (i: number) => void;
}) {
  const { def: d } = p;
  const dialog = useRef<HTMLDialogElement>(null);
  const [opened, open] = useState(false);
  const [source, select] = useState<"skill" | "field">("skill");
  const [picked, pick] = useState<string[]>([]);
  const [names, write] = useState("");
  const [formula, edit] = useState("3d6");
  const [rerolls, allow] = useState(1);
  const [highest, keep] = useState(false);
  const available = numericRows(d).filter(
    (s) => !rollRules(d.rules).some((r) => r.skill === s.id),
  );
  const room = 120 - Math.max(d.model.fields.length, page.components.length);
  const fields = names
    .split(/[，,、\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
  const rows =
    source === "skill"
      ? available
          .filter((s) => picked.includes(s.id))
          .map((s) => ({ name: s.name.slice(0, 98) + "骰点", skill: s.id }))
      : fields.map((name) => ({ name }));
  let range = "",
    error = "";
  try {
    const { min, max } = diceRange(formula);
    range = "每项结果范围 " + min + " – " + max;
  } catch (e) {
    error = "骰点公式有误 · " + (e as Error).message;
  }
  if (rows.length > room)
    error = "还可放置 " + room + " 项，请减少本次添加的数量。";
  if (source === "field" && fields.some((v) => v.length > 100))
    error = "每个字段名称最多 100 个字符。";
  if (source === "field" && new Set(fields).size !== fields.length)
    error = "请检查重复的字段名称。";
  useEffect(() => {
    if (opened) dialog.current?.showModal();
  }, [opened]);
  return (
    <>
      <button
        className="batchAdd"
        disabled={room <= 0}
        onClick={() => {
          select(available.length ? "skill" : "field");
          pick([]);
          write("");
          edit("3d6");
          allow(1);
          keep(false);
          open(true);
        }}
      >
        <Dices />
        批量添加掷骰
      </button>
      {opened && (
        <dialog
          ref={dialog}
          className="rollBatch"
          aria-labelledby="batchTitle"
          onClose={() => open(false)}
        >
          <div className="row">
            <h2 id="batchTitle">批量添加掷骰</h2>
            <span className="space" />
            <button
              aria-label="关闭批量添加"
              onClick={() => dialog.current?.close()}
            >
              <X />
            </button>
          </div>
          <div className="panelTabs">
            <button
              aria-pressed={source === "skill"}
              onClick={() => select("skill")}
            >
              从数值表选择
            </button>
            <button
              aria-pressed={source === "field"}
              onClick={() => select("field")}
            >
              输入掷骰名称
            </button>
          </div>
          {source === "skill" ? (
            <>
              <div className="row">
                <b>
                  已选 {picked.length} / {available.length}
                </b>
                <span className="space" />
                <button
                  disabled={!available.length}
                  onClick={() =>
                    pick(
                      picked.length === available.length
                        ? []
                        : available.map((s) => s.id),
                    )
                  }
                >
                  {picked.length === available.length && picked.length
                    ? "取消全选"
                    : "全选数值项"}
                </button>
              </div>
              <small>
                每项结果独立加到对应数值项。已绑定掷骰的数值项不再列出。
              </small>
              {!available.length ? (
                <p>
                  没有可添加的数值项。可先到“规则数据”添加数值项，或改用“输入掷骰名称”。
                </p>
              ) : (
                <div className="batchSkills">
                  {available.map((s) => (
                    <label className="studioCheck" key={s.id}>
                      <input
                        type="checkbox"
                        checked={picked.includes(s.id)}
                        onChange={(e) =>
                          pick(
                            e.target.checked
                              ? [...picked, s.id]
                              : picked.filter((id) => s.id !== id),
                          )
                        }
                      />
                      <span>{numericLabel(d, s.id)}</span>
                    </label>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <label>
                掷骰名称
                <textarea
                  rows={3}
                  maxLength={12120}
                  value={names}
                  onChange={(e) => write(e.target.value)}
                  placeholder="每行一个名称，或用顿号分隔"
                />
              </label>
              <small>
                用顿号、逗号或换行分隔。每项生成一个独立字段，之后可单独绑定数值项或
                PDF。
              </small>
            </>
          )}
          <div className="formPair">
            <label>
              骰点公式
              <input
                maxLength={64}
                value={formula}
                spellCheck={false}
                onChange={(e) => edit(e.target.value)}
              />
            </label>
            <label>
              允许重掷次数
              <input
                type="number"
                min="0"
                max="20"
                value={rerolls}
                onChange={(e) =>
                  allow(
                    Math.min(
                      20,
                      Math.max(0, Math.round(Number(e.target.value))),
                    ),
                  )
                }
              />
            </label>
          </div>
          <small>{range}</small>
          {!!rerolls && (
            <label className="studioCheck">
              <input
                type="checkbox"
                checked={highest}
                onChange={(e) => keep(e.target.checked)}
              />
              重掷时保留最高结果
            </label>
          )}
          {error && <small role="alert">{error}</small>}
          <div className="row batchActions">
            <small>添加到「{page.title}」</small>
            <span className="space" />
            <button onClick={() => dialog.current?.close()}>取消</button>
            <button
              className="primary"
              disabled={!rows.length || !!error}
              onClick={() => {
                change(({ def }) =>
                  createRollSet(def, page.id, rows, formula, rerolls, highest),
                );
                dialog.current?.close();
                reveal(page.components.length);
              }}
            >
              添加 {rows.length} 项掷骰
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}
