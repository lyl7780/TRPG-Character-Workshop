import { useMemo, useRef, useState, useEffect } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  ListPlus,
  ScanLine,
  Search,
  X,
  SquareCheck,
  TextCursorInput,
  Undo2,
} from "lucide-react";
import type { TemplateField, TemplateInfo } from "../pdf";
import {
  bindingLabels,
  bindingLimit,
  inputLimit,
  type Spot,
} from "./mappingData";
import {
  availableName,
  formSettings,
  formControlCount,
  itemFor,
  prepareFormBatch,
  type FormItem,
  type FormPlan,
} from "./formBatch";
import type { Project, Change } from "./project";
import { MappingPaper } from "./MappingPaper";
import { FormOptions } from "./FormOptions";
import "./formBuilder.css";

type Props = {
  p: Project;
  info: TemplateInfo;
  pageId: string;
  choose: (id: string) => void;
  change: Change;
  close: () => void;
};
const size = 24;
export function FormBuilder({ p, info, pageId, choose, change, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const original = useRef(p);
  const [review, step] = useState(false);
  const [paper, showPaper] = useState(false);
  const [spot, point] = useState<Spot>();
  const [page, turn] = useState(1);
  const [query, search] = useState("");
  const [type, filter] = useState("");
  const [onlyPage, onPage] = useState("");
  const [onlyPicked, restrict] = useState(false);
  const [block, go] = useState(0);
  const [items, setItems] = useState<FormItem[]>([]);
  const history = useRef<FormItem[][]>([]);
  const editing = useRef("");
  const [config, configure] = useState(() => formSettings(p.def, pageId));
  const [message, report] = useState("");
  const [paste, write] = useState<string>();
  const role = availableName(p.def);
  const fields = useMemo(
    () => new Map(info.fields.map((f) => [f.name, f])),
    [info],
  );
  const bound = useMemo(() => bindingLabels(p.def), [p]);
  const available = useMemo(
    () =>
      info.fields.filter((f) => !bound.has(f.name) && !bindingLimit(p.def, f)),
    [p, bound, info],
  );
  const order = new Map(items.map((r, i) => [r.field, i]));
  const pending = new Set(order.keys());
  const reused = items.find((r) => r.kind === "name");
  const pointed = spot && order.get(spot.field.name);
  const checks = items.filter((r) => r.kind === "option").length;
  const text = items.length - checks;
  const term = query.trim().toLowerCase();
  const viewing = review || onlyPicked;
  const matched = (
    viewing ? items.map((row) => fields.get(row.field)!) : available
  ).filter((f) => {
    if (onlyPage && !f.pages.includes(Number(onlyPage))) return false;
    if (
      (type === "text" && f.checkbox) ||
      (type === "check" && !f.checkbox) ||
      (type === "required" && !f.required) ||
      (type === "locked" && !f.readOnly)
    )
      return false;
    // Matching only the stable PDF key keeps the active row in place while renaming.
    return !term || f.name.toLowerCase().includes(term);
  });
  const unpicked = matched.filter((f) => !pending.has(f.name));
  const shown = Math.max(
    0,
    Math.min(block, Math.ceil(matched.length / size) - 1),
  );
  const start = shown * size,
    visible = matched.slice(start, start + size);
  const matchedSet = new Set(matched.map((f) => f.name));
  const editable = items.filter(
    (row) => matchedSet.has(row.field) && row.kind !== "name",
  );
  const inputCount = editable.filter((row) => row.kind === "input").length;
  const rollCount = editable.filter((row) => row.kind === "roll").length;
  const lines =
    paste
      ?.trim()
      .split(/\r?\n/)
      .map((s) => s.trim()) ?? [];
  const badLines =
    lines.length !== editable.length || lines.some((s) => !s || s.length > 500);
  const preview = useMemo((): { plan?: FormPlan; error?: string } => {
    if (!review) return {};
    try {
      return { plan: prepareFormBatch(p, info, items, config) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [review, p, info, items, config]);
  const stale = p !== original.current;
  const error = stale
    ? "工程已经更改，请关闭后重新选择字段。"
    : preview.error || message;
  const plan = preview.plan;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    list.current?.scrollTo(0, 0);
  }, [shown, query, onlyPage, type, onlyPicked, review]);
  useEffect(() => {
    if (spot?.from === "paper")
      list.current
        ?.querySelector('[data-current="true"]')
        ?.scrollIntoView({ block: "nearest" });
  }, [spot]);
  function reset() {
    search("");
    onPage("");
    filter("");
    restrict(false);
    go(0);
    report("");
    write(undefined);
  }
  function set(next: FormItem[], editingField = "") {
    // Coalesce typing in a name into one edit. The draft history belongs to
    // this dialog only and is discarded with it on cancel or commit.
    if (!editingField || editing.current !== editingField) {
      history.current.push(items);
      if (history.current.length > 40) history.current.shift();
    }
    editing.current = editingField;
    setItems(next);
  }
  function undoFields() {
    const last = history.current.pop();
    if (!last) return;
    editing.current = "";
    setItems(last);
    reset();
    point(undefined);
  }
  function toggle(f: TemplateField) {
    report("");
    if (bound.has(f.name) || bindingLimit(p.def, f)) {
      report(
        bound.has(f.name)
          ? "「" + f.name + "」已绑定，保留原有来源。"
          : bindingLimit(p.def, f),
      );
      return;
    }
    set(
      pending.has(f.name)
        ? items.filter((r) => r.field !== f.name)
        : [...items, itemFor(f)],
    );
  }
  function pick(f: TemplateField, index: number) {
    point({ field: f, index, from: "paper" });
    if (
      !bound.has(f.name) &&
      !bindingLimit(p.def, f) &&
      !(onlyPicked && pending.has(f.name))
    ) {
      const i = matched.indexOf(f);
      if (i < 0) reset();
      go(Math.floor((i < 0 ? available.indexOf(f) : i) / size));
    }
    toggle(f);
  }
  function locate(f: TemplateField) {
    const from =
      spot?.field === f
        ? (spot.index + 1) % f.locations.length
        : Math.max(
            0,
            f.locations.findIndex((l) => l.page === (Number(onlyPage) || page)),
          );
    point({ field: f, index: from, from: "list" });
    turn(f.locations[from].page);
    showPaper(true);
    report("");
  }
  function patch(i: number, change: Partial<FormItem>) {
    set(
      items.map((r, j) =>
        j === i
          ? { ...r, ...change }
          : change.kind === "name" && r.kind === "name"
            ? { ...r, kind: "input" }
            : r,
      ),
      change.label !== undefined ? items[i].field : "",
    );
  }
  function chooseName(field: string) {
    // The selector always works across the entire batch, including filtered
    // rows. A reassignment and the restoration of the old input undo together.
    const index = order.get(field || reused?.field || "");
    if (index === undefined || !role || paste !== undefined) return;
    if (items[index].kind === "input" || items[index].kind === "name") {
      patch(index, { kind: field ? "name" : "input" });
      report("");
    }
  }
  function setTypes(kind: "input" | "roll") {
    set(
      items.map((r) =>
        matchedSet.has(r.field) && (r.kind === "roll" || r.kind === "input")
          ? { ...r, kind }
          : r,
      ),
    );
  }
  function rename() {
    if (badLines) return;
    const labels = new Map(editable.map((r, i) => [r.field, lines[i]]));
    set(
      items.map((r) =>
        labels.has(r.field) ? { ...r, label: labels.get(r.field)! } : r,
      ),
    );
    write(undefined);
  }
  function next() {
    const target = p.def.pages.find((pg) => pg.id === config.page);
    if (
      target &&
      target.components.length + formControlCount(items, fields, config.mode) >
        120
    )
      configure({ ...config, page: "" });
    reset();
    step(true);
    showPaper(false);
  }
  function commit() {
    if (!plan || stale || paste !== undefined) return;
    change((draft) => {
      draft.def = plan.next.def;
      draft.layout = plan.next.layout;
    });
    if (plan.pages[0]) choose(plan.pages[0].page.id);
    close();
  }
  return (
    <dialog
      ref={dialog}
      onClose={close}
      className="rollBatch formBuilder"
      aria-labelledby="formBuildTitle"
    >
      <div className="fbHead">
        <ListPlus />
        <h2 id="formBuildTitle">从 PDF 批量新建</h2>
        <div className="fbSteps">
          <span data-active={!review}>1　选字段</span>
          <ChevronRight />
          <span data-active={review}>2　核对与放置</span>
        </div>
        <span className="space" />
        <button
          title="撤回上次字段修改"
          aria-label="撤回上次字段修改"
          disabled={paste !== undefined || !history.current.length}
          onClick={undoFields}
        >
          <Undo2 />
        </button>
        {!review && (
          <button className="fbSwitch" onClick={() => showPaper(!paper)}>
            {paper ? "看列表" : "看纸面"}
          </button>
        )}
        <button aria-label="关闭批量新建" onClick={close}>
          <X />
        </button>
      </div>
      <div className={"fbBody" + (review ? " review" : paper ? " paper" : "")}>
        {review ? (
          <FormOptions
            d={p.def}
            items={items}
            config={config}
            edit={configure}
            plan={plan}
            role={role?.label}
            chooseName={paste === undefined ? chooseName : undefined}
          />
        ) : (
          <MappingPaper
            bytes={p.template}
            info={info}
            page={page}
            turn={(n) => {
              turn(n);
              point(undefined);
            }}
            pick={pick}
            selected={spot}
            labels={bound}
            pending={pending}
          />
        )}
        <div className="fbFields">
          <div className="fbSearch">
            <div className="mapSearch">
              <Search />
              <input
                type="search"
                disabled={paste !== undefined}
                aria-label="查找本批 PDF 字段"
                placeholder="搜索 PDF 字段名"
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  go(0);
                }}
              />
            </div>
            <select
              disabled={paste !== undefined}
              aria-label="批量筛选页码"
              value={onlyPage}
              onChange={(e) => {
                const v = e.target.value;
                onPage(v);
                go(0);
                if (v) {
                  turn(Number(v));
                  point(undefined);
                }
              }}
            >
              <option value="">全部页面</option>
              {Array.from({ length: info.pageCount }, (_, i) => (
                <option key={i} value={i + 1}>
                  第 {i + 1} 页
                </option>
              ))}
            </select>
            <select
              disabled={paste !== undefined}
              aria-label="批量筛选类型"
              value={type}
              onChange={(e) => {
                filter(e.target.value);
                go(0);
              }}
            >
              <option value="">全部类型</option>
              <option value="text">文本框</option>
              <option value="check">复选框</option>
              <option value="required">必填</option>
              <option value="locked">只读</option>
            </select>
          </div>
          <div className="fbStrip">
            {review ? (
              <>
                {inputCount > 0 && (
                  <button
                    disabled={paste !== undefined}
                    onClick={() => setTypes("roll")}
                  >
                    {inputCount} 项输入改为掷骰
                  </button>
                )}
                {rollCount > 0 && (
                  <button
                    disabled={paste !== undefined}
                    onClick={() => setTypes("input")}
                  >
                    {rollCount} 项掷骰改为输入
                  </button>
                )}
                <button
                  disabled={!editable.length && paste === undefined}
                  aria-expanded={paste !== undefined}
                  onClick={() =>
                    write(
                      paste === undefined
                        ? editable.map((r) => r.label).join("\n")
                        : undefined,
                    )
                  }
                >
                  批量改名
                </button>
              </>
            ) : (
              <>
                {!onlyPicked && (
                  <button
                    disabled={!matched.length}
                    onClick={() => {
                      report("");
                      set(
                        unpicked.length
                          ? [...items, ...unpicked.map(itemFor)]
                          : items.filter((row) => !matchedSet.has(row.field)),
                      );
                    }}
                  >
                    {!unpicked.length && matched.length
                      ? "取消匹配"
                      : "全选匹配"}{" "}
                    {matched.length} 项
                  </button>
                )}
                <label className="studioCheck">
                  <input
                    type="checkbox"
                    checked={onlyPicked}
                    onChange={(e) => {
                      restrict(e.target.checked);
                      go(0);
                    }}
                  />
                  只看已选
                </label>
                <span className="space" />
                <button
                  disabled={!items.length}
                  onClick={() => {
                    set([]);
                    restrict(false);
                    report("");
                    go(0);
                  }}
                >
                  清空已选
                </button>
              </>
            )}
          </div>
          {paste !== undefined && (
            <div className="fbPaste">
              <label>
                每行一个名称，按匹配顺序填写，已跳过复用角色名
                <textarea
                  aria-label="粘贴名称"
                  value={paste}
                  rows={4}
                  onChange={(e) => write(e.target.value)}
                />
              </label>
              <div>
                <small>
                  {badLines
                    ? "需要 " + editable.length + " 行非空名称，每行最多 500 字"
                    : "共 " + lines.length + " 行"}
                </small>
                <button onClick={() => write(undefined)}>放弃改名</button>
                <button
                  onClick={rename}
                  disabled={badLines || !editable.length}
                >
                  采用名称
                </button>
              </div>
            </div>
          )}
          {!review && role && (
            <small className="fbRoleHint">
              {pointed !== undefined && items[pointed].kind === "input" ? (
                <button onClick={() => chooseName(items[pointed].field)}>
                  {reused ? "改用此格写入角色名" : "用此格写入角色名"}
                  <b>{items[pointed].field}</b>
                </button>
              ) : reused ? (
                <b>已复用角色名 · {reused.field}</b>
              ) : (
                <>
                  选中姓名格可<b>复用角色名</b>，也可在下一步指定。
                </>
              )}
            </small>
          )}
          <div className="fbList" ref={list}>
            {visible.map((f) => {
              const i = order.get(f.name) ?? -1;
              const row = items[i],
                target = plan?.created.get(f.name);
              return (
                <div
                  key={f.name}
                  className="fbLine"
                  data-chosen={!!row}
                  data-current={spot?.field === f && !review}
                >
                  <div className="fbLineName">
                    {review ? (
                      <span className="fbIndex">{i + 1}</span>
                    ) : (
                      <input
                        type="checkbox"
                        checked={!!row}
                        aria-label={"选取 " + f.name}
                        onChange={() => toggle(f)}
                      />
                    )}
                    {f.checkbox ? <SquareCheck /> : <TextCursorInput />}
                    <button
                      className="fbLocate"
                      title={review ? f.name : "在纸面上定位 " + f.name}
                      disabled={review}
                      onClick={() => locate(f)}
                    >
                      <b>{f.name}</b>
                      {!review && <ScanLine />}
                    </button>
                    <small>
                      第{" "}
                      {f.pages.length > 2
                        ? f.pages[0] + " 等"
                        : f.pages.join("、")}{" "}
                      页
                      {f.locations.length > 1
                        ? " · " + f.locations.length + " 处"
                        : ""}
                      {f.required ? " · 必填" : ""}
                      {f.readOnly ? " · 只读" : ""}
                    </small>
                    {review && (
                      <button
                        className="fbRemove"
                        disabled={paste !== undefined}
                        aria-label={"移除 " + f.name}
                        onClick={() => toggle(f)}
                      >
                        <X />
                      </button>
                    )}
                  </div>
                  {row && (
                    <>
                      <div className="fbEdit">
                        {row.kind === "option" ? (
                          <small>选项</small>
                        ) : (
                          <select
                            aria-label={"生成类型 " + f.name}
                            value={row.kind}
                            disabled={paste !== undefined}
                            onChange={(e) =>
                              patch(i, {
                                kind: e.target.value as FormItem["kind"],
                              })
                            }
                          >
                            <option value="input">文本输入</option>
                            <option value="roll">掷骰</option>
                            {role && <option value="name">复用角色名</option>}
                          </select>
                        )}
                        <input
                          aria-label={"显示名称 " + f.name}
                          value={row.kind === "name" ? role?.label : row.label}
                          placeholder="填写显示名称"
                          maxLength={500}
                          disabled={row.kind === "name" || paste !== undefined}
                          onBlur={() => {
                            editing.current = "";
                          }}
                          onChange={(e) => patch(i, { label: e.target.value })}
                        />
                      </div>
                      {target && (
                        <div className="fbPlacement">
                          {target.page
                            ? target.page + " → " + target.label
                            : "沿用现有角色名 · " + target.label}
                          {row.kind === "name" &&
                            !!f.maxLength &&
                            " · PDF 限 " + f.maxLength + " 字"}
                          {row.kind === "input" &&
                            " · " +
                              inputLimit(f) +
                              " 字" +
                              (f.multiline ? " · 整行" : "")}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
            {!visible.length && (
              <div className="fbEmpty">
                {available.length ? "没有匹配的字段" : "没有可用的未绑定字段"}
                <button onClick={reset}>清除筛选</button>
              </div>
            )}
          </div>
          <div className="fbPages">
            <span>
              {matched.length
                ? start +
                  1 +
                  "–" +
                  (start + visible.length) +
                  " / " +
                  matched.length
                : "0 项"}
            </span>
            {!review && info.fields.length > available.length && (
              <small>
                隐藏 {info.fields.length - available.length}{" "}
                项已绑定或不可用字段
              </small>
            )}
            <span className="space" />
            <button
              aria-label="上一批字段"
              disabled={!shown}
              onClick={() => go(shown - 1)}
            >
              <ChevronLeft />
            </button>
            <button
              aria-label="下一批字段"
              disabled={start + size >= matched.length}
              onClick={() => go(shown + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        </div>
      </div>
      {error && (
        <div className="fbError" role="alert">
          {error}
        </div>
      )}
      <div className="fbFoot">
        <div role="status">
          <b>已选 {items.length} 项</b>
          <small>
            {review && plan
              ? (plan.controls
                  ? "新增 " +
                    plan.controls +
                    " 个组件" +
                    (plan.newPages ? " · 新建 " + plan.newPages + " 页" : "")
                  : "复用角色名") + " · 可整批撤销"
              : text + " 个文本框 · " + checks + " 个复选框"}
          </small>
        </div>
        <span className="space" />
        {review ? (
          <>
            <button
              onClick={() => {
                step(false);
                reset();
              }}
            >
              <ArrowLeft />
              上一步
            </button>
            <button
              className="primary"
              disabled={stale || !plan || paste !== undefined}
              onClick={commit}
            >
              <Check />
              应用 {items.length} 个绑定
            </button>
          </>
        ) : (
          <>
            <button onClick={close}>取消</button>
            <button
              className="primary"
              disabled={!items.length || stale}
              onClick={next}
            >
              核对与放置
              <ArrowRight />
            </button>
          </>
        )}
      </div>
    </dialog>
  );
}
