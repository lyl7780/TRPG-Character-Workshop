import { useRef } from "react";
import { gridKey } from "./cardGrid";
import { CardGrid, type GridMemory } from "./GridTable";
import { useReaderProfile } from "./useReaderProfile";
import { ChevronDown, ChevronRight, Layers3, Pencil } from "lucide-react";
import type { CardLayout } from "./contracts";
import type { CardValue, VisibleSection } from "./characterSheet";
import { useSourceDialog, type SourceData } from "./ValueSources";
import "./characterCard.css";
import { styleProps } from "./cardStyles";
import "./groupStyle.css";
import { CardArrangement, type ArrangementEditor } from "./CardArrangement";

type Props = {
  sheet: CardLayout;
  sections: VisibleSection[];
  inspect?: (record: string) => void;
  sources?: SourceData;
  nameSection?: string;
  reading?: boolean;
  focusRow?: { section: string; index: number };
  editor?: ArrangementEditor;
  design?: { selected?: string; select: (id: string) => void };
};
// The renderer receives text and already resolved values. Player actions and
// the history/backup/export tools always belong to the surrounding app.
export function CharacterCard({
  sheet,
  sections: source,
  inspect,
  sources,
  design,
  reading,
  focusRow,
  editor,
  nameSection,
}: Props) {
  const gridMemory = useRef<GridMemory>(new Map());
  const { open, dialog } = useSourceDialog(sources);
  const presentation = useReaderProfile(sheet, source, reading, !!editor);
  const { sections, profile, columns } = presentation;
  function action(v?: CardValue) {
    if (!v) return;
    const { record, pool, label, value } = v;
    if (record && (inspect || open))
      return {
        "aria-label": "查看" + label + "的数值来源 · " + value,
        onClick: () =>
          inspect ? inspect(record) : open?.({ kind: "record", id: record }),
      };
    if (pool && open)
      return {
        "aria-label": "查看" + label + "的预算来源 · " + value,
        onClick: () => open({ kind: "pool", id: pool }),
      };
  }
  const appearance = sections.map((p) => styleProps(sheet, p.section));
  const groups = sections.map(({ section: s, values, table }, i) => {
    const key = s.id + ":" + i;
    const sourceKey = s.grid
      ? JSON.stringify([
          s.items[0]?.source,
          s.grid.pageSize,
          ...s.grid.columns.map(gridKey),
        ])
      : "";
    const selected = design?.selected === s.id;
    const fold = presentation.initial?.has(s.id);
    const folded = fold ? !presentation.expanded.has(s.id) : undefined;
    const heading = s.title || "未命名分组";
    const kind =
      "cardSection" +
      (s.wide ? " spanCard" : "") +
      (selected ? " selectedSection" : "");
    if (s.layout === "spotlight") {
      const v = values[0];
      const button = action(v);
      const label = v?.label || "单项特写";
      const Value = nameSection === s.id ? "h1" : "strong";
      const value = (
        <Value className={"spotlightValue" + (v?.empty ? " valueMuted" : "")}>
          {v?.value ?? "请选择一项内容"}
        </Value>
      );
      return (
        <article
          key={key}
          {...appearance[i]}
          data-group={s.id}
          className={kind + " cardSpotlight"}
          aria-label={label}
        >
          {design && (
            <button
              className="sectionPick"
              aria-label={"编辑分组" + label}
              onClick={() => design.select(s.id)}
            >
              <Pencil size={15} />
            </button>
          )}
          {button ? (
            <button className="spotlightInspect" {...button}>
              {value}
            </button>
          ) : (
            value
          )}
        </article>
      );
    }
    return (
      <article
        key={key}
        {...appearance[i]}
        className={kind}
        data-group={s.id}
        data-folded={folded}
        aria-label={heading}
      >
        <div className="cardSectionTitle">
          <Layers3 size={17} />
          <h2>
            {fold ? (
              <button
                className="crFold"
                type="button"
                aria-expanded={!folded}
                aria-label={(folded ? "展开分组" : "收起分组") + heading}
                onClick={() => presentation.toggle(s.id)}
              >
                <span>{heading}</span>
                <ChevronDown />
              </button>
            ) : (
              heading
            )}
          </h2>
          {design && (
            <button
              className="sectionPick"
              aria-label={"编辑分组" + s.title}
              onClick={() => design.select(s.id)}
            >
              编辑
            </button>
          )}
        </div>
        {!folded && (
          <>
            {s.note && <p className="cardNote">{s.note}</p>}
            {design && !s.note && !values.length && (
              <small>从数据中添加内容，或写一段说明。</small>
            )}
            {s.layout === "table" && s.grid && table ? (
              <CardGrid
                key={sourceKey}
                memory={gridMemory.current}
                section={s.id}
                sourceKey={sourceKey}
                title={heading}
                view={table}
                pageSize={s.grid.pageSize}
                values={values}
                action={action}
                focus={focusRow?.section === s.id ? focusRow.index : undefined}
              />
            ) : (
              <div
                className="cardValues"
                data-view={s.layout}
                data-count={values.length}
              >
                {values.map((v, n) => {
                  const button = action(v);
                  const body = (
                    <>
                      <span className="valueCaption">{v.label}</span>
                      <strong className={v.empty ? "valueMuted" : undefined}>
                        {v.value}
                      </strong>
                      {button && <ChevronRight size={15} />}
                      {v.meter && (
                        <progress
                          value={Math.max(0, v.meter.remaining)}
                          max={v.meter.budget || 1}
                          aria-label={v.label + "剩余点数"}
                        />
                      )}
                      {v.detail && <small>{v.detail}</small>}
                    </>
                  );
                  return button ? (
                    <button
                      key={v.key + ":" + n}
                      className="characterValue"
                      {...button}
                    >
                      {body}
                    </button>
                  ) : (
                    <div
                      className="characterValue"
                      key={v.key + ":" + n}
                      data-prose={
                        v.value.includes("\n") || v.value.length > 24
                          ? true
                          : undefined
                      }
                    >
                      {body}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </article>
    );
  });
  const canvas = sheet.canvas;
  return (
    <div className="characterCard" ref={presentation.host}>
      {dialog}
      {presentation.toolbar}
      {canvas && presentation.useBoard ? (
        <CardArrangement
          canvas={canvas}
          columns={columns}
          paperOnly={presentation.paperOnly}
          sections={sections}
          reading={reading}
          editor={editor}
          appearance={appearance}
          groups={groups}
        />
      ) : (
        <div
          className="cardSections"
          data-columns={columns}
          data-device={profile}
        >
          {groups}
        </div>
      )}
    </div>
  );
}
