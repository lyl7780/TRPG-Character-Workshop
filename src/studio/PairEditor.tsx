import { useEffect, useRef, useState } from "react";
import { Dices, X } from "lucide-react";
import { numericLabel, numericRows } from "../data";
import { maxDieSides } from "../dice";
import {
  comparisonLabel,
  dieKeys,
  pairSides,
  results,
  type DicePair,
} from "../dicePair";
import type { RollRule } from "../mechanics";
import { PairDisplay } from "../PairDisplay";
import type { Change, Project } from "./project";
import { nextLabel } from "./components";
import {
  clearPair,
  configurePair,
  newFace,
  pairLinks,
  pairPages,
  setupIssue,
} from "./pairSetup";
import "./rollSet.css";
import "./pairEditor.css";

type Props = { p: Project; rule: RollRule; change: Change; pageId?: string };
export function PairButton(props: Props) {
  const [open, show] = useState(false);
  const { p, rule } = props;
  if (!p.def.tables.collections) return null;
  const pair = rule.pair;
  return (
    <>
      <div className="pairAction">
        <button className="batchAdd" onClick={() => show(true)}>
          <Dices />
          {pair ? "编辑标签双骰" : "标签双骰"}
        </button>
        <small>
          {pair
            ? pair.first.label + " ＋ " + pair.second.label + " · 字段记录总和"
            : "区分两枚骰子，分别记录点数并比较大小"}
        </small>
      </div>
      {open && <PairEditor {...props} close={() => show(false)} />}
    </>
  );
}

function PairEditor({
  p,
  change,
  rule,
  pageId,
  close,
}: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const d = p.def,
    id = rule.target;
  const field = d.model.fields.find((f) => f.id === id)!;
  const links = pairLinks(d, id),
    pages = pairPages(d, id);
  const [page, setPage] = useState(
    pages.find((pg) => pg.id === pageId)?.id ?? pages[0]?.id ?? "",
  );
  const [pair, setPair] = useState<DicePair>(
    () =>
      rule.pair ?? {
        first: { label: "甲骰", record: newFace },
        second: { label: "乙骰", record: newFace },
      },
  );
  const [size, resize] = useState(() =>
    String(pairSides(rule.expression.trim().replace(/^1?d/i, "2d")) ?? 12),
  );
  const [compare, toggle] = useState(
    !rule.pair && !links.length && pages.length > 0,
  );
  const [name, rename] = useState(nextLabel(d, "双骰判定"));
  const [faces, setFaces] = useState(["", ""]);
  const sides = Number(size);
  const sample = faces.map((n, i) =>
    n === "" ? Math.min(i ? 3 : 5, sides) : Number(n),
  );
  const valid =
    sample.every((n) => Number.isInteger(n) && n >= 1 && n <= sides) &&
    sides >= 2 &&
    sides <= maxDieSides &&
    Number.isInteger(sides);
  const settings = {
    pair,
    sides,
    ...(compare ? { comparison: { page, name } } : {}),
  };
  const issue = setupIssue(d, id, settings);
  const rows = numericRows(d);
  const generated = dieKeys.filter((k) => pair[k].record === newFace).length;
  function update(
    key: (typeof dieKeys)[number],
    label: string,
    record?: string,
  ) {
    setPair({ ...pair, [key]: { label, ...(record ? { record } : {}) } });
  }
  function apply() {
    if (issue) return;
    change(({ def }) => {
      configurePair(def, id, settings);
    });
    close();
  }
  return (
    <dialog
      className="rollBatch rollSet pairEditor"
      ref={dialog}
      aria-labelledby="pairEditorTitle"
      onClose={close}
    >
      <header className="row">
        <Dices />
        <h2 id="pairEditorTitle">标签双骰</h2>
        <span className="space" />
        <button aria-label="关闭标签双骰" onClick={close}>
          <X />
        </button>
      </header>
      <div className="rollSetBody">
        <div className="pairSource">
          <div>
            <b>{field.label}</b>
            <small>
              公式 {rule.expression}
              {rule.expression !== "2d" + size && " → 2d" + (size || "？")} ·
              两枚一起掷，字段记录总和。
            </small>
          </div>
          <label>
            每枚面数
            <input
              type="number"
              min={2}
              max={maxDieSides}
              step={1}
              value={size}
              onChange={(e) => resize(e.target.value)}
            />
          </label>
        </div>
        <div className="pairSlots">
          {dieKeys.map((key, i) => {
            const face = pair[key],
              caption = i ? "第二枚" : "第一枚";
            const missing =
              face.record &&
              face.record !== newFace &&
              !rows.some((row) => row.id === face.record);
            return (
              <div key={key}>
                <label>
                  {caption}标签
                  <input
                    maxLength={32}
                    value={face.label}
                    onChange={(e) => update(key, e.target.value, face.record)}
                  />
                </label>
                <label>
                  点数加到
                  <select
                    aria-label={caption + "点数加到"}
                    value={face.record ?? ""}
                    onChange={(e) => update(key, face.label, e.target.value)}
                  >
                    <option value="">仅显示骰面</option>
                    <option value={newFace}>＋ 新建独立数值项</option>
                    {missing && (
                      <option value={face.record} disabled>
                        原数值项已失效
                      </option>
                    )}
                    {rows.map((row) => (
                      <option
                        key={row.id}
                        value={row.id}
                        disabled={row.id === rule.skill}
                      >
                        {numericLabel(d, row.id)}
                        {row.id === rule.skill ? "（已用作总和）" : ""}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            );
          })}
        </div>
        <small>
          {generated
            ? "将新建 " +
              generated +
              " 条基础值为 0 的记录，不参与点数分配。可在成卡、条件和 PDF 中引用。"
            : "更改标签会保留已有数据表的记录名称。绑定已有数值项时，骰面会加到原值上。"}
        </small>
        {links.length ? (
          <div className="pairLinks">
            <b>已关联比较结果</b>
            <small>
              {links.map((f) => f.label).join("、")}
              。请在相应选项列表中编辑查表，或改成手动选择后再解除双骰。
            </small>
          </div>
        ) : (
          <>
            <label className="studioCheck pairAdd">
              <input
                type="checkbox"
                checked={compare}
                disabled={!pages.length}
                onChange={(e) => toggle(e.target.checked)}
              />
              同时创建比较结果
            </label>
            {compare ? (
              <>
                <div className="formPair">
                  <label>
                    比较结果名称
                    <input
                      value={name}
                      maxLength={100}
                      onChange={(e) => rename(e.target.value)}
                    />
                  </label>
                  <label>
                    添加到页面
                    <select
                      aria-label="比较结果所在页面"
                      value={page}
                      onChange={(e) => setPage(e.target.value)}
                    >
                      {pages.map((pg) => (
                        <option key={pg.id} value={pg.id}>
                          {pg.title}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <small>
                  在双骰后添加自动查表，生成「
                  {results.map((r) => comparisonLabel(pair, r)).join("」「")}
                  」三条记录。可在规则数据里改名。
                </small>
              </>
            ) : (
              <small>
                {pages.length
                  ? "也可在选项列表的「掷骰查表」中选择「按双骰比较结果」，直接对应已有表。"
                  : "在页面布局放置此掷骰项后可以创建比较结果。"}
              </small>
            )}
          </>
        )}
        <div className="pairSample">
          <div className="row">
            <b>试掷预览</b>
            <span className="space" />
            {sample.map((n, i) => (
              <label key={i}>
                {i ? "第二枚" : "第一枚"}
                <input
                  aria-label={(i ? "第二枚" : "第一枚") + "试查点数"}
                  type="number"
                  min={1}
                  max={sides}
                  placeholder={String(n)}
                  value={faces[i]}
                  onChange={(e) =>
                    setFaces(
                      faces.map((s, j) => (i === j ? e.target.value : s)),
                    )
                  }
                />
              </label>
            ))}
          </div>
          {valid ? (
            <PairDisplay pair={pair} record={{ faces: sample }} />
          ) : (
            <small>请用 1 至有效面数之间的整数试掷。</small>
          )}
        </div>
        {rule.pair && !links.length && (
          <div className="pairAction">
            <button
              onClick={() => {
                change(({ def }) => clearPair(def, id));
                close();
              }}
            >
              改回普通掷骰
            </button>
            <small>保留公式和原数据表，解除单骰点数绑定。</small>
          </div>
        )}
      </div>
      <footer>
        {issue && <div role="alert">{issue}</div>}
        <div className="row batchActions">
          <small>重掷次数及取值沿用当前设置。</small>
          <button onClick={close}>取消</button>
          <button className="primary" disabled={!!issue} onClick={apply}>
            应用标签双骰
          </button>
        </div>
      </footer>
    </dialog>
  );
}
