import { useEffect, useState } from "react";
import { Modifiers } from "./Modifiers";
import {
  ArrowUp,
  ArrowDown,
  Plus,
  Trash2,
  GripVertical,
  Upload,
  ChevronRight,
} from "lucide-react";
import type { Page, Definition } from "../contracts";
import {
  type Project,
  type Change,
  uid,
  nextVersion,
  requireSpec,
} from "./project";
import { PageLayout } from "./PageLayout";
import type { templateFields } from "../pdf";
type Props = { p: Project; change: Change };
type Def = Definition;
type Component = Page["components"][number];
const controlNames = {
  input: "文本输入",
  choice: "身份选择",
  pool: "点数分配",
  summary: "角色摘要",
  roll: "掷骰",
};
const label = (d: Def, c: Component) =>
  c.type === "summary"
    ? controlNames.summary
    : c.type === "pool"
      ? d.rules.pool.label
      : d.model.fields.find((f) => f.id === c.bind)?.label || c.bind;
const binding = (c: Component) => (c.type === "summary" ? "summary" : c.bind);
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
  return (
    <div className="studioForm">
      <div className="row">
        <h2>规则数据</h2>
        <span className="space" />
        <button
          onClick={() =>
            change((p) => {
              const id = uid(skill ? "skill" : "choice");
              if (skill)
                p.def.tables.skills.push({
                  id,
                  name: "新技能",
                  base: 0,
                  description: "技能说明",
                });
              else
                p.def.tables.choices.push({
                  id,
                  name: "新身份",
                  description: "身份说明",
                });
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
      {d.tables[key].map((row, i) => {
        const used =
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
                  d.manifest.specVersion !== "0.2.2"
                }
                onClick={() => {
                  if (
                    used &&
                    !window.confirm(
                      "删除此项也会删除对应的加值和 PDF 绑定，继续吗？",
                    )
                  )
                    return;
                  change((p) => {
                    const d = p.def;
                    d.tables[key].splice(i, 1);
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
      <div className="formCard">
        <label>
          骰点公式
          <input
            value={r.roll.expression}
            maxLength={32}
            onChange={(e) =>
              change((p) => {
                p.def.rules.roll.expression = e.target.value;
              })
            }
          />
        </label>
        <small>使用 NdM 格式，例如 3d6 表示投掷三枚六面骰并求和。</small>
        <div className="formPair">
          <label>
            点数池名称
            <input
              value={r.pool.label}
              maxLength={100}
              onChange={(e) =>
                change((p) => {
                  p.def.rules.pool.label = e.target.value;
                })
              }
            />
          </label>
          <label>
            可分配点数
            <input
              type="number"
              min="0"
              max="10000"
              value={r.pool.budget}
              onChange={(e) =>
                change((p) => {
                  p.def.rules.pool.budget = numberValue(e.target.value);
                })
              }
            />
          </label>
        </div>
        <label className="studioCheck">
          <input
            type="checkbox"
            checked={r.validation.spendAll}
            onChange={(e) =>
              change((p) => {
                p.def.rules.validation.spendAll = e.target.checked;
              })
            }
          />
          必须用完全部点数
        </label>
      </div>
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
      <p>技能总值 = 基础值 + 投入点数 + 身份加值 + 已触发的条件加值</p>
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
export function Pages({
  p,
  change,
  id,
  choose,
}: Props & { id: string; choose: (id: string) => void }) {
  const d = p.def;
  const i = Math.max(
    0,
    d.pages.findIndex((x) => x.id === id),
  );
  const page = d.pages[i];
  const [dragged, drag] = useState<number>();
  const [available, setAvailable] = useState("");
  const controls: Component[] = [
    ...d.model.fields.map((f) => ({
      type: f.type === "text" ? ("input" as const) : f.type,
      bind: f.id,
    })),
    { type: "pool", bind: d.rules.pool.id },
    { type: "summary" },
  ];
  if (!d.model.fields.some((f) => f.type === "roll"))
    controls.push({ type: "roll", bind: d.rules.roll.target });
  if (!d.model.fields.some((f) => f.type === "choice"))
    controls.push({ type: "choice", bind: d.rules.choice });
  const options = controls.filter(
    (c) =>
      !page.components.some(
        (other) => other.type === c.type && binding(other) === binding(c),
      ),
  );
  function accepts(pg: Page, index: number) {
    const c = page.components[index];
    return (
      c &&
      pg.id !== page.id &&
      !pg.components.some(
        (other) => other.type === c.type && binding(other) === binding(c),
      )
    );
  }
  function transfer(index: number, target: string) {
    const pg = d.pages.find((pg) => pg.id === target);
    if (!pg || !accepts(pg, index)) return;
    change((next) => {
      const [entry] = next.def.pages[i].components.splice(index, 1);
      next.def.pages.find((v) => v.id === target)!.components.push(entry);
    });
    drag(undefined);
    choose(target);
  }
  function move(from: number, to: number) {
    if (from === to || !page.components[from] || !page.components[to]) return;
    change((p) => {
      const list = p.def.pages[i].components;
      list.splice(to, 0, list.splice(from, 1)[0]);
    });
  }
  return (
    <div className="studioForm">
      <h2>页面布局</h2>
      <div className="panelTabs pageTabs">
        {d.pages.map((pg) => (
          <button
            key={pg.id}
            aria-pressed={pg.id === page.id}
            className={
              dragged !== undefined && accepts(pg, dragged) ? "dropPage" : ""
            }
            onDragOver={(e) => {
              if (dragged !== undefined && accepts(pg, dragged))
                e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragged !== undefined) transfer(dragged, pg.id);
            }}
            onClick={() => choose(pg.id)}
          >
            {pg.title || pg.id}
          </button>
        ))}
      </div>
      <label>
        页面标题
        <input
          value={page.title}
          maxLength={120}
          onChange={(e) =>
            change((p) => {
              p.def.pages[i].title = e.target.value;
            })
          }
        />
      </label>
      <label className="studioCheck">
        <input
          type="checkbox"
          checked={page.columns === 2}
          onChange={(e) =>
            change((next) => {
              const pg = next.def.pages[i];
              if (e.target.checked) {
                requireSpec(next.def, "0.2.0");
                pg.columns = 2;
              } else delete pg.columns;
            })
          }
        />
        相邻文本字段分两栏显示
      </label>
      <PageLayout
        key={page.id}
        page={page}
        change={change}
        def={d}
        labels={page.components.map((c) => label(d, c))}
      />
      <small>
        窄屏自动改为单栏。拖动手柄可排序，拖到上方页面名称可跨页移动。字段定义与
        PDF 绑定会保留。
      </small>
      {page.components.map((c, j) => {
        const f = d.model.fields.findIndex((x) => x.id === binding(c)),
          field = d.model.fields[f];
        return (
          <div
            className="formCard"
            key={c.type + binding(c)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (dragged !== undefined) move(dragged, j);
              drag(undefined);
            }}
          >
            <div className="row">
              <span
                className="grip"
                draggable
                onDragEnd={() => drag(undefined)}
                onDragStart={(e) => {
                  drag(j);
                  e.dataTransfer.setData(
                    "application/x-tcw-component",
                    String(j),
                  );
                }}
              >
                <GripVertical />
              </span>
              <b>{controlNames[c.type]}</b>
              <small>{binding(c)}</small>
              <span className="space" />
              <select
                className="movePage"
                aria-label={"移动" + label(d, c) + "到页面"}
                value=""
                onChange={(e) => transfer(j, e.target.value)}
              >
                <option value="" disabled>
                  移至页面…
                </option>
                {d.pages
                  .filter((pg) => accepts(pg, j))
                  .map((pg) => (
                    <option key={pg.id} value={pg.id}>
                      {pg.title || pg.id}
                    </option>
                  ))}
              </select>
              <button
                aria-label={"上移" + label(d, c)}
                disabled={!j}
                onClick={() => move(j, j - 1)}
              >
                <ArrowUp />
              </button>
              <button
                aria-label={"下移" + label(d, c)}
                disabled={j === page.components.length - 1}
                onClick={() => move(j, j + 1)}
              >
                <ArrowDown />
              </button>
              <button
                aria-label={"移除" + label(d, c)}
                onClick={() =>
                  change((p) => {
                    p.def.pages[i].components.splice(j, 1);
                  })
                }
              >
                <Trash2 />
              </button>
            </div>
            {field && c.type !== "summary" && c.type !== "pool" && (
              <>
                <div className="formPair">
                  <label>
                    字段名称
                    <input
                      maxLength={100}
                      value={field.label}
                      onChange={(e) =>
                        change((p) => {
                          p.def.model.fields[f].label = e.target.value;
                        })
                      }
                    />
                  </label>
                  {field.type === "text" && (
                    <label>
                      字符上限
                      <input
                        type="number"
                        value={field.limit}
                        min="1"
                        max="500"
                        onChange={(e) =>
                          change((p) => {
                            const a = p.def.model.fields[f];
                            if (a.type === "text")
                              a.limit = numberValue(e.target.value, 1, 500);
                          })
                        }
                      />
                    </label>
                  )}
                </div>
                {page.columns === 2 && c.type === "input" && (
                  <label className="studioCheck">
                    <input
                      type="checkbox"
                      aria-label={label(d, c) + "独占一行"}
                      checked={!!c.wide}
                      onChange={(e) =>
                        change((next) => {
                          const item = next.def.pages[i].components[j];
                          if (item.type !== "input") return;
                          if (e.target.checked) {
                            requireSpec(next.def, "0.2.1");
                            item.wide = true;
                          } else delete item.wide;
                        })
                      }
                    />
                    独占一行
                  </label>
                )}
                <label className="studioCheck">
                  <input
                    type="checkbox"
                    checked={field.required}
                    onChange={(e) =>
                      change((p) => {
                        p.def.model.fields[f].required = e.target.checked;
                      })
                    }
                  />
                  必填
                </label>
              </>
            )}
          </div>
        );
      })}
      <div className="portRow">
        <label>
          可用组件
          <select
            value={available}
            onChange={(e) => setAvailable(e.target.value)}
          >
            <option value="">选择组件或字段</option>
            {options.map((c) => (
              <option key={c.type + binding(c)} value={c.type + binding(c)}>
                {controlNames[c.type]}
                {d.model.fields.some((f) => f.id === binding(c)) ||
                c.type === "pool"
                  ? " · " + label(d, c)
                  : ""}
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={!options.some((c) => c.type + binding(c) === available)}
          onClick={() => {
            const item = options.find(
              (c) => c.type + binding(c) === available,
            )!;
            change((p) => {
              if (
                (item.type === "choice" || item.type === "roll") &&
                !p.def.model.fields.some((f) => f.id === item.bind)
              )
                p.def.model.fields.push({
                  id: item.bind,
                  type: item.type,
                  required: true,
                  label: item.type === "choice" ? "身份" : "属性",
                });
              p.def.pages[i].components.push(item);
            });
            setAvailable("");
          }}
        >
          <Plus />
          添加组件
        </button>
      </div>
      <button
        onClick={() =>
          change((p) => {
            const id = uid("field");
            const firstText = !p.def.model.fields.some(
              (f) => f.type === "text",
            );
            p.def.model.fields.splice(
              firstText ? 0 : p.def.model.fields.length,
              0,
              {
                id,
                type: "text",
                label: firstText ? "角色名" : "新字段",
                required: firstText,
                limit: 50,
              },
            );
            p.def.pages[i].components.push({ type: "input", bind: id });
          })
        }
      >
        <Plus />
        新建文本字段
      </button>
      {d.model.fields
        .filter(
          (f) =>
            !d.pages.some((pg) =>
              pg.components.some(
                (c) => c.type !== "summary" && c.bind === f.id,
              ),
            ),
        )
        .map((f) => (
          <div className="row" key={f.id}>
            未放置 · {f.label}
            {(f.type === "text" || d.manifest.specVersion === "0.2.2") && (
              <button
                onClick={() =>
                  change((p) => {
                    p.def.model.fields = p.def.model.fields.filter(
                      (x) => x.id !== f.id,
                    );
                    p.def.pdf.bindings = p.def.pdf.bindings.filter(
                      (x) => x.source !== f.id,
                    );
                  })
                }
              >
                删除字段及映射
              </button>
            )}
          </div>
        ))}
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
                          source: d.rules.choice,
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
                    if (bindings.length > 120)
                      p.def.manifest.specVersion = "0.2.2";
                    p.def.pdf.bindings = bindings;
                  })
                }
              >
                <option value="">不写入</option>
                {list.map((s) => (
                  <option key={s.id} value={s.id}>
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
