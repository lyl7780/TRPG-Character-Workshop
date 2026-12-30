import { numericRows, numericLabel, optionEntries, optionKey } from "../data";
export { Data } from "./RuleData";
import { LayerAuthor } from "./LayerAuthor";
import type { LayerFile } from "../extensionRules";
import { GrowthSettings } from "./GrowthSettings";
import { Requirements } from "./CharacterCondition";
import { effectKey } from "./projectIndex";
import { Modifiers } from "./Modifiers";
import { Plus, Trash2, ChevronRight, FileDown } from "lucide-react";
import { rollRules, poolRules } from "../mechanics";
import { PoolSettings, RollSettings } from "./RuleSettings";

export { Pages } from "./Pages";
import { type Project, type Change, nextVersion } from "./project";

type Props = { p: Project; change: Change };
function numberValue(v: string, min = 0, max = 10000) {
  return Math.min(max, Math.max(min, Math.round(Number(v) || 0)));
}
export function Info({
  p,
  change,
  plainCopy,
  publishLayer,
}: Props & {
  plainCopy: () => void;
  publishLayer: (file: LayerFile) => Promise<boolean>;
}) {
  const m = p.def.manifest;
  return (
    <div className="studioForm">
      <h2>工程信息</h2>
      <p>
        发布包只包含规则定义、数据表、页面、流程与模板。画布坐标保存在工程内。
      </p>
      {p.canvas && (
        <div className="formCard">
          <b>分享可编辑工程</b>
          <p>
            正常备份包含 {p.canvas.groups.length} 个流程分组、
            {p.canvas.groups.filter((g) => g.note).length} 条分组备注和{" "}
            {p.canvas.notes.length}{" "}
            条节点备注。可以导出不含这些内容的副本，原工程不变。
          </p>
          <button onClick={plainCopy}>
            <FileDown />
            导出无分组和备注的副本
          </button>
          <small>
            副本保留画布坐标、工程信息、规则数据和已添加的 PDF
            模板。分享前请核对这些内容。
          </small>
        </div>
      )}
      <div className="formCard">
        <label>
          规则包名称
          <input
            value={m.name}
            data-anchor="info:name"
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
            data-anchor="info:id"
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
              data-anchor="info:version"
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
            data-anchor="info:description"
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
              data-anchor="info:author"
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
              data-anchor="info:license"
              maxLength={100}
              onChange={(e) =>
                change((p) => {
                  p.def.manifest.license = e.target.value;
                })
              }
            />
          </label>
        </div>
        <small>
          填写本规则包实际采用的许可。保留「未指定」时，玩家导出含规则包的完整备份前会看到确认提示。
        </small>
      </div>
      <LayerAuthor project={p} publish={publishLayer} />
      <h3>角色显示</h3>
      <div className="formCard">
        <div className="formPair">
          {(["nameField", "subtitleField"] as const).map((key) => (
            <label key={key}>
              {key === "nameField" ? "角色名称来源" : "副标题来源"}
              <select
                value={p.def.model[key] ?? ""}
                data-anchor={"info:" + key}
                onChange={(e) =>
                  change(({ def }) => {
                    if (e.target.value) def.model[key] = e.target.value;
                    else delete def.model[key];
                  })
                }
              >
                <option value="">
                  {key === "nameField" ? "未命名角色" : "不显示"}
                </option>
                {p.def.model.fields
                  .filter((f) => key !== "nameField" || f.type === "text")
                  .map((f) => (
                    <option value={f.id} key={f.id}>
                      {f.label}
                    </option>
                  ))}
              </select>
            </label>
          ))}
        </div>
        <small>
          角色仓库、角色页和 PDF
          文件名共用名称字段。调整页面或字段顺序不会改变它。
        </small>
      </div>
    </div>
  );
}
export function Rules({ p, change }: Props) {
  const r = p.def.rules;
  const numbers = numericRows(p.def);
  const options = optionEntries(p.def);
  return (
    <div className="studioForm">
      <h2>计算与条件</h2>
      <Requirements p={p} change={change} />
      <GrowthSettings p={p} change={change} />
      <p>掷骰与点数池也可在页面组件中直接编辑，两处共用同一份设置。</p>
      {rollRules(r).map((rule) => (
        <div
          key={rule.id}
          className="formCard"
          data-anchor={"roll:" + rule.target}
        >
          <b>
            掷骰 ·{" "}
            {p.def.model.fields.find((f) => f.id === rule.target)?.label ??
              "默认设置"}
          </b>
          <RollSettings p={p} change={change} id={rule.target} />
        </div>
      ))}
      {!r.inactivePool &&
        poolRules(r).map((pool) => (
          <div
            key={pool.id}
            className="formCard"
            data-anchor={"pool:" + pool.id}
          >
            <b>点数分配 · {pool.label}</b>
            <PoolSettings p={p} change={change} id={pool.id} />
          </div>
        ))}
      <div className="row">
        <h3>选项加值</h3>
        <span className="space" />
        <button
          disabled={
            !numbers.length || !options.length || r.effects.length >= 240
          }
          onClick={() =>
            change((p) => {
              p.def.rules.effects.push({
                source: options[0].row,
                field: options[0].field,
                target: numbers[0].id,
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
        数值总和 = 基础值 + 各池取得的等级或点数 + 选项加值 + 绑定骰点 +
        已触发的条件加值{r.growth && " + 累计成长"}
      </p>
      {r.effects.map((e, i) => (
        <div
          key={i}
          className="formCard effectLine"
          data-anchor={effectKey(e, i)}
        >
          <label>
            触发选项
            <select
              value={optionKey(e.field!, e.source)}
              onChange={(ev) =>
                change((p) => {
                  const o = options.find((x) => x.key === ev.target.value)!;
                  Object.assign(p.def.rules.effects[i], {
                    field: o.field,
                    source: o.row,
                  });
                })
              }
            >
              {options.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <ChevronRight />
          <label>
            目标数值项
            <select
              value={e.target}
              onChange={(ev) =>
                change((p) => {
                  p.def.rules.effects[i].target = ev.target.value;
                })
              }
            >
              {numbers.map((s) => (
                <option key={s.id} value={s.id}>
                  {numericLabel(p.def, s.id)}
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
      <Modifiers p={p} change={change} numbers={numbers} options={options} />
    </div>
  );
}
