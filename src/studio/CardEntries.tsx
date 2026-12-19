import { useState } from "react";
import {
  Plus,
  ArrowDown,
  ArrowUp,
  GripVertical,
  X,
  Layers3,
  Ellipsis,
} from "lucide-react";
import { type CardSection } from "../contracts";
import { itemKey, type SourceIndex } from "../characterSheet";
import { CardPicker } from "./CardPicker";

export function CardEntries({
  section,
  idx,
  edit,
}: {
  section: CardSection;
  idx: SourceIndex;
  edit: (fn: (s: CardSection) => void) => void;
}) {
  const [picker, open] = useState(false);
  const [focus, expand] = useState<string>();
  const [dragged, drag] = useState<number>();
  const list = section.items;
  function move(from: number, to: number) {
    if (!list[from] || !list[to] || from === to) return;
    edit((s) => s.items.splice(to, 0, s.items.splice(from, 1)[0]));
  }
  return (
    <div className="cardEntries">
      <div className="row">
        <b>展示内容 · {list.length}</b>
        <span className="space" />
        <button
          disabled={list.length >= 500 || !idx.sources.size}
          onClick={() => open(true)}
        >
          <Plus />
          添加内容
        </button>
      </div>
      {picker && (
        <CardPicker
          idx={idx}
          section={section}
          close={() => open(false)}
          add={(items) => {
            edit((s) => s.items.push(...items));
            open(false);
          }}
        />
      )}
      {!idx.sources.size ? (
        <small>先在页面布局或规则数据中建立字段、点数池或数值表。</small>
      ) : !list.length ? (
        <small>可以选择角色字段、骰点、数值项或点数池。</small>
      ) : (
        <small>拖动排序，点「···」设置显示名称和数值格式。</small>
      )}
      {list.map((item, i) => {
        const key = itemKey(item);
        const src = idx.sources.get(key);
        const name = src?.name ?? item.source;
        const opened = focus === key;
        const title = ("label" in item && item.label) || name;
        return (
          <div
            className="cardItem"
            key={key + ":" + i}
            data-drag={dragged === i || undefined}
            onDragOver={(e) => {
              if (dragged !== undefined) e.preventDefault();
            }}
            onDrop={(e) => {
              if (dragged !== undefined) {
                e.preventDefault();
                move(dragged, i);
                drag(undefined);
              }
            }}
          >
            <div className="cardItemLine">
              <span
                className="cardItemName"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/plain", key);
                  drag(i);
                }}
                onDragEnd={() => drag(undefined)}
              >
                <GripVertical size={15} />
                <span>
                  <b>{title}</b>
                  <small>
                    {src?.group ?? "来源失效"}
                    {name !== title && " · " + name}
                    {item.kind === "table" && (
                      <>
                        <Layers3 size={13} />
                        {idx.members.get(item.source)?.length ?? 0} 项
                      </>
                    )}
                  </small>
                </span>
              </span>
              <button
                aria-label={"上移内容" + title}
                title="上移"
                disabled={!i}
                onClick={() => move(i, i - 1)}
              >
                <ArrowUp />
              </button>
              <button
                aria-label={"下移内容" + title}
                title="下移"
                disabled={i === list.length - 1}
                onClick={() => move(i, i + 1)}
              >
                <ArrowDown />
              </button>
              <button
                aria-label={"设置内容" + title}
                title="显示设置"
                aria-expanded={opened}
                onClick={() => expand(opened ? undefined : key)}
              >
                <Ellipsis />
              </button>
              <button
                aria-label={"移除内容" + title}
                title="移除"
                onClick={() => edit((s) => s.items.splice(i, 1))}
              >
                <X />
              </button>
            </div>
            {opened && (
              <div className="cardItemProps">
                {item.kind !== "table" && (
                  <label>
                    显示名称
                    <input
                      value={item.label ?? ""}
                      maxLength={100}
                      placeholder={name}
                      onChange={(e) =>
                        edit((s) => {
                          const v = s.items[i];
                          if (v.kind === "table") return;
                          if (e.target.value) v.label = e.target.value;
                          else delete v.label;
                        })
                      }
                    />
                  </label>
                )}
                {(item.kind === "record" || item.kind === "table") && (
                  <label className="studioCheck">
                    <input
                      type="checkbox"
                      checked={!!item.signed}
                      onChange={(e) =>
                        edit((s) => {
                          const v = s.items[i];
                          if (v.kind !== "table" && v.kind !== "record") return;
                          if (e.target.checked) v.signed = true;
                          else delete v.signed;
                        })
                      }
                    />
                    正数前显示加号
                  </label>
                )}
                {item.kind === "table" && (
                  <small>
                    整表显示所有未归档记录。单独选择记录后可以分别设置名称。
                  </small>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
