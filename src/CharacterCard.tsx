import { ChevronRight, Layers3, Pencil } from "lucide-react";
import type { CardLayout } from "./contracts";
import type { CardValue, VisibleSection } from "./characterSheet";
import { useSourceDialog, type SourceData } from "./ValueSources";
import "./characterCard.css";

type Props = {
  sheet: CardLayout;
  sections: VisibleSection[];
  inspect?: (record: string) => void;
  sources?: SourceData;
  nameSection?: string;
  design?: { selected?: string; select: (id: string) => void };
};
// The renderer receives text and already resolved values. Player actions and
// the history/backup/export tools always belong to the surrounding app.
export function CharacterCard({
  sheet,
  sections,
  inspect,
  sources,
  design,
  nameSection,
}: Props) {
  const { open, dialog } = useSourceDialog(sources);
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
  return (
    <div className="characterCard">
      {dialog}
      <div className="cardSections" data-columns={sheet.columns}>
        {sections.map(({ section: s, values }, i) => {
          const key = s.id + ":" + i;
          const selected = design?.selected === s.id;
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
              <Value
                className={"spotlightValue" + (v?.empty ? " valueMuted" : "")}
              >
                {v?.value ?? "请选择一项内容"}
              </Value>
            );
            return (
              <article
                key={key}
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
              className={kind}
              aria-label={s.title || "未命名分组"}
            >
              <div className="cardSectionTitle">
                <Layers3 size={17} />
                <h2>{s.title || "未命名分组"}</h2>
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
              {s.note && <p className="cardNote">{s.note}</p>}
              {design && !s.note && !values.length && (
                <small>从数据中添加内容，或写一段说明。</small>
              )}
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
                    <div className="characterValue" key={v.key + ":" + n}>
                      {body}
                    </div>
                  );
                })}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
