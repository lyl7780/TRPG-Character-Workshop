import { useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import type { TemplateField } from "../pdf";
import { fieldRoom } from "../contracts";
import { diceRange, rollRules } from "../mechanics";
import { optionKey, sourceTable } from "../data";
import { quickOption, canAdd } from "./records";
import { createControl } from "./components";
import { bindField, inputLimit } from "./mappingData";
import type { Change, Project } from "./project";

type Props = {
  p: Project;
  change: Change;
  field: TemplateField;
  pageId: string;
  choose: (page: string) => void;
  close: () => void;
};

export function BindingDialog({
  p,
  change,
  field,
  pageId,
  choose,
  close,
}: Props) {
  const d = p.def;
  const dialog = useRef<HTMLDialogElement>(null);
  const [type, setType] = useState<"input" | "roll" | "choice">(
    field.checkbox ? "choice" : "input",
  );
  const [page, setPage] = useState(
    d.pages.find((pg) => pg.id === pageId)?.id ?? d.pages[0]?.id ?? "",
  );
  const [name, edit] = useState("");
  const [formula, write] = useState("3d6");
  const groups = d.model.fields.filter((f) => f.type === "choice");
  const [group, setGroup] = useState(groups[0]?.id ?? "");
  const [groupName, rename] = useState("");
  const option = type === "choice";
  const addComponent = !option || !group;
  const target = d.pages.find((pg) => pg.id === page);
  const firstText =
    type === "input" && !d.model.fields.some((f) => f.type === "text");
  let problem = "";
  if (type === "roll") {
    try {
      diceRange(formula);
    } catch (e) {
      problem = "骰点公式有误 · " + (e as Error).message;
    }
  }
  if (addComponent) {
    if (!target) problem = "请先在车卡流程中添加展示页面。";
    else if (target.components.length >= 120)
      problem = "此页已满，请选择其他页面。";
    else if (!fieldRoom(d, type))
      problem = fieldRoom(d, "input")
        ? "掷骰与选项列表合计最多 120 个。"
        : "角色字段已达上限，请复用已有字段。";
  }
  if (option && !canAdd(d, sourceTable(d, group)))
    problem = "数据表或记录数量已达上限。";
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  function create() {
    if (problem || !name.trim() || (option && !group && !groupName.trim()))
      return;
    change(({ def }) => {
      let id = group;
      if (addComponent) {
        const component = createControl(def, type);
        if (component.type === "summary") throw Error("组件类型有误");
        def.pages.find((pg) => pg.id === page)!.components.push(component);
        id = component.bind;
        const model = def.model.fields.find((f) => f.id === id)!;
        model.label = option ? groupName.trim() : name.trim();
        if (model.type === "text") {
          model.required = firstText || field.required;
          model.limit = inputLimit(field);
        }
        if (type === "roll")
          rollRules(def.rules).find((r) => r.target === id)!.expression =
            formula;
      }
      if (option) {
        const item = quickOption(def, id, name);
        id = optionKey(id, item.id);
      }
      bindField(def, field, id);
    });
    if (addComponent) choose(page);
    close();
  }
  return (
    <dialog
      ref={dialog}
      onClose={close}
      className="rollBatch mapDialog"
      aria-labelledby="bindDialogTitle"
    >
      <div className="row">
        <h2 id="bindDialogTitle">新建并绑定</h2>
        <span className="space" />
        <button aria-label="关闭新建绑定" onClick={close}>
          <X />
        </button>
      </div>
      <small>
        {field.name} · {field.checkbox ? "复选框" : "文本框"}
        {field.required ? " · 必填" : ""}
      </small>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        {option ? (
          <label>
            所属选择组
            <select value={group} onChange={(e) => setGroup(e.target.value)}>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label} · {g.id}
                </option>
              ))}
              <option value="">新建选择组</option>
            </select>
          </label>
        ) : (
          <label>
            组件类型
            <select
              value={type}
              onChange={(e) => setType(e.target.value as "input" | "roll")}
            >
              <option value="input">文本输入</option>
              <option value="roll">掷骰</option>
            </select>
          </label>
        )}
        {option && !group && (
          <label>
            选择组名称
            <input
              value={groupName}
              maxLength={100}
              onChange={(e) => rename(e.target.value)}
              placeholder="选择字段名"
            />
          </label>
        )}
        <label>
          {option ? "选项名称" : "字段名称"}
          <input
            value={name}
            autoFocus
            maxLength={100}
            onChange={(e) => edit(e.target.value)}
            placeholder={
              option
                ? "表中显示的名称"
                : type === "roll"
                  ? "掷骰结果名"
                  : firstText
                    ? "角色名"
                    : "例如 故乡"
            }
          />
        </label>
        {type === "roll" && (
          <label>
            骰点公式
            <input
              value={formula}
              maxLength={64}
              onChange={(e) => write(e.target.value)}
            />
          </label>
        )}
        {addComponent && (
          <label>
            放置页面
            <select value={page} onChange={(e) => setPage(e.target.value)}>
              {d.pages.map((pg, i) => (
                <option key={pg.id} value={pg.id}>
                  {i + 1} · {pg.title || pg.id}
                </option>
              ))}
            </select>
          </label>
        )}
        <small>
          {option
            ? "玩家选中此项时勾选。可在页面布局切换单选或多选，共用表的其他字段也会看到新选项。"
            : firstText
              ? "首个文本字段默认用作角色名，可在工程信息中更换或取消。"
              : type === "roll"
                ? "将写入有效骰点结果，可在页面布局调整重掷设置。"
                : "可以在页面布局中调整必填和长度限制。"}
        </small>
        {problem && <small role="alert">{problem}</small>}
        <div className="row batchActions">
          <span className="space" />
          <button type="button" onClick={close}>
            取消
          </button>
          <button
            type="submit"
            className="primary"
            disabled={
              !!problem ||
              !name.trim() ||
              (option && !group && !groupName.trim())
            }
          >
            <Plus />
            创建并绑定
          </button>
        </div>
      </form>
    </dialog>
  );
}
