import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Monitor,
  Smartphone,
  RotateCcw,
} from "lucide-react";
import type { Definition, Page } from "../contracts";
import { visibleCalls } from "../subflows";
import { type Change, requireSpec } from "./project";

type Navigation = NonNullable<Page["navigation"]>;
const initial: Navigation = { placement: "bottom", align: "split" };
export function PageLayout({
  def,
  page,
  labels,
  change,
}: {
  def: Definition;
  page: Page;
  labels: string[];
  change: Change;
}) {
  const [phone, setPhone] = useState(false);
  const settings = page.navigation ?? initial;
  const entries = visibleCalls(def, page);
  const node = def.flows.nodes.find(
    (n) => n.type === "page" && n.page === page.id,
  );
  const back = node?.type === "page" && !!(node.out.back || node.out.edit);
  const final =
    node?.type === "page" &&
    def.flows.nodes.some((n) => n.id === node.out.confirm && n.type === "end");
  function update(patch?: Partial<Navigation>) {
    change(({ def }) => {
      const pg = def.pages.find((p) => p.id === page.id)!;
      const next = { ...settings, ...patch };
      if (!next.back?.trim()) delete next.back;
      if (!next.next?.trim()) delete next.next;
      if (
        !patch ||
        (next.placement === "bottom" &&
          next.align === "split" &&
          !next.back &&
          !next.next)
      ) {
        delete pg.navigation;
      } else {
        requireSpec(def, "0.2.1");
        pg.navigation = next;
      }
    });
  }
  const actions = (
    <div className="layoutActions" data-align={settings.align}>
      {back && (
        <span>
          <ArrowLeft />
          {settings.back || "上一步"}
        </span>
      )}
      <span>
        {final ? "保存角色" : settings.next || "下一步"}
        <ArrowRight />
      </span>
    </div>
  );
  return (
    <details className="layoutEditor">
      <summary>
        流程按钮与布局预览{" "}
        <small>
          {settings.placement === "top" ? "页首" : "页尾"} ·{" "}
          {
            { split: "两端", start: "靠左", center: "居中", end: "靠右" }[
              settings.align
            ]
          }
        </small>
      </summary>
      <div className="layoutSettings">
        <div>
          <div className="layoutSelectors">
            <label>
              按钮位置
              <select
                value={settings.placement}
                onChange={(e) =>
                  update({
                    placement: e.target.value as Navigation["placement"],
                  })
                }
              >
                <option value="bottom">内容下方</option>
                <option value="top">标题下方</option>
              </select>
            </label>
            <label>
              按钮对齐
              <select
                value={settings.align}
                onChange={(e) =>
                  update({ align: e.target.value as Navigation["align"] })
                }
              >
                <option value="split">两端分布</option>
                <option value="start">靠左</option>
                <option value="center">居中</option>
                <option value="end">靠右</option>
              </select>
            </label>
          </div>
          {back && (
            <label>
              返回按钮文字
              <input
                maxLength={20}
                placeholder="上一步"
                value={settings.back ?? ""}
                onChange={(e) => update({ back: e.target.value })}
              />
            </label>
          )}
          {final ? (
            <small>最终确认按钮由系统按保存、编辑或试跑状态命名。</small>
          ) : (
            <label>
              前进按钮文字
              <input
                maxLength={20}
                placeholder="下一步"
                value={settings.next ?? ""}
                onChange={(e) => update({ next: e.target.value })}
              />
            </label>
          )}
          <button disabled={!page.navigation} onClick={() => update()}>
            <RotateCcw />
            恢复默认按钮
          </button>
        </div>
        <div className="layoutDemo">
          <div className="row">
            <b>布局示意</b>
            <span className="space" />
            <button
              aria-pressed={!phone}
              aria-label="桌面布局"
              title="桌面布局"
              onClick={() => setPhone(false)}
            >
              <Monitor />
            </button>
            <button
              aria-pressed={phone}
              aria-label="手机布局"
              title="手机布局"
              onClick={() => setPhone(true)}
            >
              <Smartphone />
            </button>
          </div>
          <div className={phone ? "demoSheet phone" : "demoSheet"}>
            <b>{page.title || "未命名页面"}</b>
            {settings.placement === "top" && actions}
            <div
              className="demoFields"
              data-columns={phone ? 1 : (page.columns ?? 1)}
            >
              {page.components.map((c, i) =>
                entries[i] === null ? null : (
                  <span
                    className={
                      !entries[i] && c.type === "input" && !c.wide ? "" : "full"
                    }
                    key={i}
                  >
                    {entries[i] ? "子流程 · " + entries[i].title : labels[i]}
                  </span>
                ),
              )}
            </div>
            {settings.placement === "bottom" && actions}
          </div>
        </div>
      </div>
    </details>
  );
}
