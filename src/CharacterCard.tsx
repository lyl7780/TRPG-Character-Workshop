import { ChevronRight, Layers3, Pencil } from "lucide-react";
import type { CardLayout } from "./contracts";
import type { VisibleSection } from "./characterSheet";
import "./characterCard.css";

type Props = {
  sheet: CardLayout;
  sections: VisibleSection[];
  inspect?: (record: string) => void;
  nameSection?: string;
  design?: { selected?: string; select: (id: string) => void };
};
// The renderer receives text and already resolved values. Player actions and
// the history/backup/export tools always belong to the surrounding app.
export function CharacterCard({
  sheet,
  sections,
  inspect,
  design,
  nameSection,
}: Props) {
  return (
    <div className="characterCard">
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
                {v?.record && inspect ? (
                  <button
                    className="spotlightInspect"
                    aria-label={"查看" + label + "的数值来源 · " + v.value}
                    onClick={() => inspect(v.record!)}
                  >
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
                  const body = (
                    <>
                      <span className="valueCaption">{v.label}</span>
                      <strong className={v.empty ? "valueMuted" : undefined}>
                        {v.value}
                      </strong>
                      {v.record && inspect && <ChevronRight size={15} />}
                      {v.meter && (
                        <progress
                          value={v.meter.remaining}
                          max={v.meter.budget || 1}
                          aria-label={v.label + "剩余点数"}
                        />
                      )}
                      {v.detail && <small>{v.detail}</small>}
                    </>
                  );
                  return v.record && inspect ? (
                    <button
                      key={v.key + ":" + n}
                      className="characterValue"
                      aria-label={"查看" + v.label + "的数值来源 · " + v.value}
                      onClick={() => inspect(v.record!)}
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
