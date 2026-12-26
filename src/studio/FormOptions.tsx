import { FilePlus2, SquareCheck, Dices, Layers, UserRound } from "lucide-react";
import type { Definition } from "../contracts";
import {
  insertionPoints,
  type FormPlan,
  type FormSettings,
  type FormItem,
} from "./formBatch";
import { title } from "./project";

type Props = {
  d: Definition;
  items: FormItem[];
  config: FormSettings;
  edit: (settings: FormSettings) => void;
  plan?: FormPlan;
  role?: string;
  chooseName?: (field: string) => void;
};
export function FormOptions({
  d,
  items,
  config,
  edit,
  plan,
  role,
  chooseName,
}: Props) {
  const patch = (value: Partial<FormSettings>) => edit({ ...config, ...value });
  const checks = items.filter((i) => i.kind === "option").length;
  const rolls = items.filter((i) => i.kind === "roll").length;
  const needsPage = items.some((i) => i.kind !== "name");
  const points = insertionPoints(d);
  const inputs = items.filter((i) => i.kind === "input" || i.kind === "name");
  const name = inputs.find((i) => i.kind === "name");
  return (
    <div className="fbSetup" role="region" aria-label="新组件设置">
      {role && inputs.length > 0 && (
        <div className="fbSet fbName">
          <h3>
            <UserRound />
            角色名
          </h3>
          <select
            aria-label="角色名写入的 PDF 字段"
            disabled={!chooseName}
            value={name?.field ?? ""}
            onChange={(e) => chooseName?.(e.target.value)}
          >
            <option value="">本批不写入角色名</option>
            {inputs.map((i) => (
              <option key={i.field} value={i.field}>
                {i.field}
              </option>
            ))}
          </select>
          <small>
            {name
              ? "沿用已有的「" + role + "」，玩家只需填一次。"
              : "表单里有姓名格吗？在这里选中它，避免让玩家重复填写。"}
          </small>
        </div>
      )}
      {needsPage && (
        <div className="fbSet">
          <h3>
            <FilePlus2 />
            组件放置
          </h3>
          <label>
            放置页面
            <select
              value={config.page}
              onChange={(e) => patch({ page: e.target.value })}
            >
              {d.pages.map((pg, i) => (
                <option key={pg.id} value={pg.id}>
                  {i + 1} · {pg.title || pg.id} · 余{" "}
                  {120 - pg.components.length} 位
                </option>
              ))}
              <option value="">新建页面并自动分页</option>
            </select>
          </label>
          {!config.page && (
            <>
              <div className="fbSide">
                <label>
                  新页面标题
                  <input
                    maxLength={100}
                    value={config.title}
                    onChange={(e) => patch({ title: e.target.value })}
                  />
                </label>
                <label>
                  每页组件数
                  <input
                    type="number"
                    min="1"
                    max="120"
                    value={config.pageSize || ""}
                    onChange={(e) =>
                      patch({ pageSize: Number(e.target.value) })
                    }
                  />
                </label>
              </div>
              {!!points.length && (
                <label>
                  插入到此节点之后
                  <select
                    value={config.after}
                    onChange={(e) => patch({ after: e.target.value })}
                  >
                    {points.map((n, i) => (
                      <option key={n.id} value={n.id}>
                        {i + 1} · {title(d, n)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <small>
                {points.length
                  ? "按顺序接入所选节点的确认出口，保留后续流程。"
                  : "新建页面会连接到结束节点。"}
              </small>
            </>
          )}
          {plan?.name && <small>首个文本「{plan.name}」将作为角色名。</small>}
        </div>
      )}
      {!!checks && (
        <div className="fbSet">
          <h3>
            <SquareCheck />
            复选框 <b>{checks} 项</b>
          </h3>
          <label>
            选项列表名称
            <input
              value={config.group}
              maxLength={100}
              onChange={(e) => patch({ group: e.target.value })}
            />
          </label>
          <label>
            勾选方式
            <select
              value={config.mode}
              onChange={(e) =>
                patch({ mode: e.target.value as FormSettings["mode"] })
              }
            >
              <option value="free">独立勾选</option>
              <option value="single">整组单选</option>
              <option value="limit">限制选择数量</option>
            </select>
          </label>
          {config.mode === "limit" && (
            <label>
              最多选几项
              <input
                type="number"
                min="1"
                max={Math.min(checks, 120)}
                value={config.max || ""}
                onChange={(e) => patch({ max: Number(e.target.value) })}
              />
            </label>
          )}
          <label className="studioCheck">
            <input
              type="checkbox"
              checked={config.required}
              onChange={(e) => patch({ required: e.target.checked })}
            />
            每组至少选一项
          </label>
          <small>
            {config.mode === "free"
              ? "按 PDF 页分组，每组至多 120 项，每组生成一张可编辑数据表。"
              : "本次勾选的所有复选框放在同一张新表中。"}
            含必填格的组始终至少选一项。
          </small>
        </div>
      )}
      {!!rolls && (
        <div className="fbSet">
          <h3>
            <Dices />
            掷骰 <b>{rolls} 项</b>
          </h3>
          <div className="fbSide">
            <label>
              骰点公式
              <input
                maxLength={64}
                value={config.expression}
                onChange={(e) => patch({ expression: e.target.value })}
              />
            </label>
            <label>
              重掷次数
              <input
                type="number"
                min="0"
                max="20"
                value={Number.isNaN(config.rerolls) ? "" : config.rerolls}
                onChange={(e) => patch({ rerolls: e.target.valueAsNumber })}
              />
            </label>
          </div>
          {config.rerolls > 0 && (
            <label className="studioCheck">
              <input
                type="checkbox"
                checked={config.highest}
                onChange={(e) => patch({ highest: e.target.checked })}
              />
              保留最高结果
            </label>
          )}
          <small>
            每个格子生成一项必掷的骰点，之后可在「页面布局」单独调整。
          </small>
        </div>
      )}
      {plan && (
        <div className="fbSet fbResult">
          <h3>
            <Layers />
            应用预览
          </h3>
          <p>
            {plan.inputs} 个文本输入 · {plan.rolls} 个掷骰 · {plan.groups} 张表
          </p>
          {plan.pages.map(({ page, added }) => (
            <div key={page.id}>
              <span>{page.title || page.id}</span>
              <b>+{added}</b>
            </div>
          ))}
          {plan.versionChanged && (
            <small>
              适用规约将从 {d.manifest.specVersion} 升至{" "}
              {plan.next.def.manifest.specVersion}。
            </small>
          )}
          <small>操作会应用全部已选项。筛选只影响清单和批量编辑。</small>
        </div>
      )}
    </div>
  );
}
