import { useEffect, useState } from "react";
import { Modifiers } from "./Modifiers";
import { Plus, Trash2, Upload, ChevronRight } from "lucide-react";
import { choiceGroup, rollRules, poolRules } from "../mechanics";
import { PoolSettings, RollSettings } from "./RuleSettings";
import { choiceRow, removeSkillReferences, skillRow } from "./components";
export { Pages } from "./Pages";
import { type Project, type Change, nextVersion, requireSpec } from "./project";

import type { templateFields } from "../pdf";
type Props = { p: Project; change: Change };
function numberValue(v: string, min = 0, max = 10000) {
  return Math.min(max, Math.max(min, Math.round(Number(v) || 0)));
}
export function Info({ p, change }: Props) {
  const m = p.def.manifest;
  return (
    <div className="studioForm">
      <h2>工程信息</h2>
      <p>
        发布包只包含规则定义、数据表、页面、流程与模板。画布坐标保存在工程内。
      </p>
      <div className="formCard">
        <label>
          规则包名称
          <input
            value={m.name}
            maxLength={100}
            onChange={(e) =>
              change((p) => {
                p.def.manifest.name = e.target.value;
              })
            }
          />
        </label>
        <label>
          包标识
          <input
            value={m.id}
            maxLength={80}
            onChange={(e) =>
              change((p) => {
                p.def.manifest.id = e.target.value;
              })
            }
          />
        </label>
        <small>
          同一规则的后续版本沿用这个标识。另建独立规则时请更换标识。
        </small>
        <div className="portRow">
          <label>
            版本号
            <input
              value={m.version}
              maxLength={40}
              onChange={(e) =>
                change((p) => {
                  p.def.manifest.version = e.target.value;
                })
              }
            />
          </label>
          <button
            onClick={() =>
              change((p) => {
                p.def.manifest.version = nextVersion(m.version);
              })
            }
          >
            递增版本
          </button>
        </div>
        <label>
          规则包简介
          <textarea
            rows={3}
            value={m.description}
            maxLength={500}
            onChange={(e) =>
              change((p) => {
                p.def.manifest.description = e.target.value;
              })
            }
          />
        </label>
        <div className="formPair">
          <label>
            作者
            <input
              value={m.author ?? ""}
              maxLength={100}
              onChange={(e) =>
                change((p) => {
                  if (e.target.value) p.def.manifest.author = e.target.value;
                  else delete p.def.manifest.author;
                })
              }
            />
          </label>
          <label>
            许可
            <input
              value={m.license}
              maxLength={100}
              onChange={(e) =>
                change((p) => {
                  p.def.manifest.license = e.target.value;
                })
              }
            />
          </label>
        </div>
      </div>
    </div>
  );
}
export function Data({ p, change }: Props) {
  const [key, table] = useState<"skills" | "choices">("skills");
  const skill = key === "skills";
  const d = p.def;
  const [group, selectGroup] = useState("");
  const groups = d.model.fields.filter((f) => f.type === "choice");
  const selected = groups.find((g) => g.id === group)?.id ?? d.rules.choice;
  return (
    <div className="studioForm">
      <div className="row">
        <h2>规则数据</h2>
        <span className="space" />
        <button
          disabled={d.tables[key].length >= 120}
          onClick={() =>
            change(({ def }) => {
              if (skill) def.tables.skills.push(skillRow(def, "新技能"));
              else def.tables.choices.push(choiceRow(def, selected, "新身份"));
            })
          }
        >
          <Plus />
          {skill ? "添加技能" : "添加身份"}
        </button>
      </div>
      <div className="panelTabs">
        <button aria-pressed={skill} onClick={() => table("skills")}>
          技能表 · {d.tables.skills.length}
        </button>
        <button aria-pressed={!skill} onClick={() => table("choices")}>
          身份表 · {d.tables.choices.length}
        </button>
      </div>
      {!skill && groups.length > 1 && (
        <label>
          选择字段
          <select
            value={selected}
            onChange={(e) => selectGroup(e.target.value)}
          >
            {groups.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {d.tables[key].map((row, i) => {
        if (!skill && choiceGroup(d, row.id) !== selected) return null;
        const used =
          (skill &&
            (rollRules(d.rules).some((r) => r.skill === row.id) ||
              poolRules(d.rules).some((v) =>
                v.targets?.some((t) => t.skill === row.id),
              ))) ||
          d.rules.modifiers?.some((e) =>
            skill ? e.target === row.id : e.identity === row.id,
          ) ||
          d.rules.effects.some(
            (e) => e.source === row.id || e.target === row.id,
          ) ||
          d.pdf.bindings.some(
            (b) =>
              b.source === row.id ||
              (b.type === "checkbox" && b.equals === row.id),
          );
        return (
          <div className="formCard" key={row.id}>
            <div className="row">
              <small>{row.id}</small>
              <span className="space" />
              <button
                aria-label={"删除" + row.name}
                disabled={
                  d.tables[key].length === 1 &&
                  !["0.2.2", "0.2.3"].includes(d.manifest.specVersion)
                }
                onClick={() => {
                  if (
                    used &&
                    !window.confirm(
                      "删除此项也会移除相关的加值、组件设置和 PDF 绑定，继续吗？",
                    )
                  )
                    return;
                  change((p) => {
                    const d = p.def;
                    d.tables[key].splice(i, 1);
                    if (skill) removeSkillReferences(d, row.id);
                    if (d.rules.modifiers)
                      d.rules.modifiers = d.rules.modifiers.filter((e) =>
                        skill ? e.target !== row.id : e.identity !== row.id,
                      );
                    d.rules.effects = d.rules.effects.filter(
                      (e) => e.source !== row.id && e.target !== row.id,
                    );
                    d.pdf.bindings = d.pdf.bindings.filter(
                      (b) =>
                        b.source !== row.id &&
                        (b.type !== "checkbox" || b.equals !== row.id),
                    );
                  });
                }}
              >
                <Trash2 />
              </button>
            </div>
            <div className="formPair">
              <label>
                {skill ? "技能" : "身份"}名称
                <input
                  value={row.name}
                  maxLength={100}
                  onChange={(e) =>
                    change((p) => {
                      p.def.tables[key][i].name = e.target.value;
                    })
                  }
                />
              </label>
              {"base" in row && (
                <label>
                  基础值
                  <input
                    type="number"
                    min="0"
                    max="10000"
                    value={row.base}
                    onChange={(e) =>
                      change((p) => {
                        p.def.tables.skills[i].base = numberValue(
                          e.target.value,
                        );
                      })
                    }
                  />
                </label>
              )}
            </div>
            <label>
              {skill ? "技能" : "身份"}说明
              <textarea
                rows={2}
                value={row.description}
                maxLength={500}
                onChange={(e) =>
                  change((p) => {
                    p.def.tables[key][i].description = e.target.value;
                  })
                }
              />
            </label>
          </div>
        );
      })}
    </div>
  );
}
export function Rules({ p, change }: Props) {
  const { tables: t, rules: r } = p.def;
  return (
    <div className="studioForm">
      <h2>计算与条件</h2>
      <p>掷骰与点数池也可在页面组件中直接编辑，两处共用同一份设置。</p>
      {rollRules(r).map((rule) => (
        <div key={rule.id} className="formCard">
          <b>
            掷骰 ·{" "}
            {p.def.model.fields.find((f) => f.id === rule.target)?.label ??
              "默认设置"}
          </b>
          <RollSettings p={p} change={change} id={rule.target} />
        </div>
      ))}
      {poolRules(r).map((pool) => (
        <div key={pool.id} className="formCard">
          <b>点数分配 · {pool.label}</b>
          <PoolSettings p={p} change={change} id={pool.id} />
        </div>
      ))}
      <div className="row">
        <h3>身份加值</h3>
        <span className="space" />
        <button
          disabled={!t.skills.length || !t.choices.length}
          onClick={() =>
            change((p) => {
              p.def.rules.effects.push({
                source: t.choices[0].id,
                target: t.skills[0].id,
                add: 1,
              });
            })
          }
        >
          <Plus />
          添加加值
        </button>
      </div>
      <p>
        技能总值 = 基础值 + 各池投入 + 身份加值 + 绑定骰点 + 已触发的条件加值
      </p>
      {r.effects.map((e, i) => (
        <div key={i} className="formCard effectLine">
          <label>
            选择身份
            <select
              value={e.source}
              onChange={(ev) =>
                change((p) => {
                  p.def.rules.effects[i].source = ev.target.value;
                })
              }
            >
              {t.choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <ChevronRight />
          <label>
            影响技能
            <select
              value={e.target}
              onChange={(ev) =>
                change((p) => {
                  p.def.rules.effects[i].target = ev.target.value;
                })
              }
            >
              {t.skills.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            加值
            <input
              type="number"
              min="-10000"
              max="10000"
              value={e.add}
              onChange={(ev) =>
                change((p) => {
                  p.def.rules.effects[i].add = numberValue(
                    ev.target.value,
                    -10000,
                  );
                })
              }
            />
          </label>
          <button
            aria-label="删除加值"
            onClick={() =>
              change((p) => {
                p.def.rules.effects.splice(i, 1);
              })
            }
          >
            <Trash2 />
          </button>
        </div>
      ))}
      <Modifiers p={p} change={change} />
    </div>
  );
}
export function Mapping({ p, change }: Props) {
  const d = p.def;
  const [query, search] = useState("");
  const [page, filterPage] = useState("");
  const [fields, setFields] = useState<
    Awaited<ReturnType<typeof templateFields>>
  >([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let stale = false;
    setFields([]);
    setError("");
    search("");
    filterPage("");
    if (!p.template.length) return;
    import("../pdf")
      .then((lib) => lib.templateFields(p.template))
      .then((items) => {
        if (!stale) setFields(items);
      })
      .catch((e) => {
        if (!stale) setError("模板无法读取 · " + e.message);
      });
    return () => {
      stale = true;
    };
  }, [p.template]);
  async function replace(file: File) {
    try {
      if (file.size > 11000000) throw Error("模板超过 11 MB");
      const bytes = await (
        await import("../pdf")
      ).importTemplate(new Uint8Array(await file.arrayBuffer()));
      if (
        p.template.length &&
        !window.confirm("更换 PDF 模板并清空原绑定？可撤销此操作。")
      )
        return;
      change((p) => {
        p.template = bytes;
        p.def.pdf.mode = "editable";
        p.def.pdf.bindings = [];
      });
    } catch (e) {
      setError("无法替换模板 · " + (e as Error).message);
    }
  }
  const texts = [
    ...d.model.fields
      .filter((f) => f.type !== "choice")
      .map((f) => ({ id: f.id, name: f.label })),
    ...d.tables.skills,
  ];
  return (
    <div className="studioForm">
      <div className="row">
        <h2>PDF 字段映射</h2>
        <span className="space" />
        <label className="fileButton">
          <Upload size={17} />
          {p.template.length ? "更换模板" : "添加 PDF 模板"}
          <input
            hidden
            type="file"
            accept=".pdf"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void replace(file);
            }}
          />
        </label>
      </div>
      {p.template.length ? (
        <p>
          {d.pdf.template} · {fields.length} 个字段 · {d.pdf.bindings.length}{" "}
          个绑定
        </p>
      ) : (
        <p>
          尚未添加模板。可先试跑并导出不含 PDF 的 MOD，也可以随时添加可填 PDF。
        </p>
      )}
      {fields.length > 12 && (
        <div className="formPair mappingFilters">
          <label>
            搜索字段
            <input
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder="输入字段名"
            />
          </label>
          <label>
            筛选页码
            <select value={page} onChange={(e) => filterPage(e.target.value)}>
              <option value="">全部页面</option>
              {[...new Set(fields.flatMap((f) => f.pages))]
                .sort((a, b) => a - b)
                .map((n) => (
                  <option value={n} key={n}>
                    第 {n} 页
                  </option>
                ))}
            </select>
          </label>
        </div>
      )}
      {error && <div role="alert">{error}</div>}
      {fields
        .filter(
          (f) =>
            (!page || f.pages.includes(Number(page))) &&
            f.name.toLowerCase().includes(query.trim().toLowerCase()),
        )
        .map((f) => {
          const list = f.checkbox ? d.tables.choices : texts;
          const b = d.pdf.bindings.find((x) => x.field === f.name);
          return (
            <div className="formCard mappingLine" key={f.name}>
              <div>
                <b>{f.name}</b>
                <small>
                  {f.checkbox ? "复选框" : "文本框"}
                  {" · 第 " + f.pages.join("、") + " 页"}
                  {f.required ? " · 必填" : ""}
                </small>
              </div>
              <select
                aria-label={"绑定 " + f.name}
                value={b?.type === "checkbox" ? b.equals : (b?.source ?? "")}
                onChange={(e) =>
                  change((p) => {
                    const id = e.target.value;
                    const bindings = p.def.pdf.bindings.filter(
                      (x) => x.field !== f.name,
                    );
                    if (id) {
                      const common = {
                        field: f.name,
                        readOnly: f.readOnly || b?.readOnly || false,
                      };
                      if (f.checkbox)
                        bindings.push({
                          ...common,
                          type: "checkbox",
                          source: choiceGroup(d, id),
                          equals: id,
                        });
                      else
                        bindings.push({
                          ...common,
                          type: d.model.fields.some(
                            (x) => x.id === id && x.type === "text",
                          )
                            ? "text"
                            : "integer",
                          source: id,
                        });
                    }
                    if (bindings.length > 120) requireSpec(p.def, "0.2.2");
                    p.def.pdf.bindings = bindings;
                  })
                }
              >
                <option value="">不写入</option>
                {list.map((s) => (
                  <option key={s.id} value={s.id}>
                    {f.checkbox &&
                      d.model.fields.filter((v) => v.type === "choice").length >
                        1 &&
                      d.model.fields.find((v) => v.id === choiceGroup(d, s.id))
                        ?.label + " · "}
                    {s.name} · {s.id}
                  </option>
                ))}
              </select>
              <label className="studioCheck">
                <input
                  type="checkbox"
                  disabled={!b || f.readOnly}
                  checked={!!b?.readOnly || f.readOnly}
                  onChange={(e) =>
                    change((p) => {
                      p.def.pdf.bindings.find(
                        (x) => x.field === f.name,
                      )!.readOnly = e.target.checked;
                    })
                  }
                />
                只读
              </label>
            </div>
          );
        })}
    </div>
  );
}
