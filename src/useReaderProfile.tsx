import { useLayoutEffect, useRef, useState } from "react";
import {
  PanelsTopLeft,
  Rows3,
  Smartphone,
  Tablet,
  ChevronsDown,
  ChevronsUp,
} from "lucide-react";
import type { CardLayout, ProfileKind } from "./contracts";
import type { VisibleSection } from "./characterSheet";
import { deviceName, profileAt, projectProfile } from "./cardProfiles";
import "./readerProfile.css";
type Mode = "profile" | "paper" | "flow";
type Preference = { key: ProfileKind; mode: Mode; expanded: Set<string> };
export function useReaderProfile(
  sheet: CardLayout,
  source: VisibleSection[],
  reading?: boolean,
  editor = false,
) {
  const host = useRef<HTMLDivElement>(null);
  const [width, resize] = useState(0);
  const [choice, choose] = useState<Preference>();
  const enabled = !!sheet.responsive && !editor;
  useLayoutEffect(() => {
    const root = host.current;
    if (!enabled || !root) return;
    resize(root.clientWidth);
    const observer = new ResizeObserver(([box]) =>
      resize(Math.floor(box.contentRect.width)),
    );
    observer.observe(root);
    return () => observer.disconnect();
  }, [enabled]);
  const key = enabled ? profileAt(sheet.responsive, width) : undefined;
  const profile = key && sheet.responsive?.[key];
  const hasBoard = !!sheet.canvas && !sheet.canvas.flow;
  const state = choice?.key === key ? choice : undefined;
  const expanded = state?.expanded ?? new Set<string>();
  const mode = reading
    ? "flow"
    : !hasBoard && state?.mode === "paper"
      ? "profile"
      : (state?.mode ?? "profile");
  const current =
    key && profile && mode === "profile"
      ? projectProfile(source, profile)
      : undefined;
  const sections = current?.parts ?? source;
  const initial = current?.initial;
  const closed = initial
    ? [...initial].filter((id) => !expanded.has(id)).length
    : 0;
  function setMode(mode: Mode, open = expanded) {
    if (key) choose({ key, mode, expanded: open });
  }
  function toggle(id: string) {
    const next = new Set(expanded);
    if (!next.delete(id)) next.add(id);
    setMode("profile", next);
  }
  const toolbar = key && (
    <div className="ccSwitch crSwitch" role="group" aria-label="卡片排版">
      <div>
        <button
          type="button"
          disabled={reading}
          aria-pressed={mode === "profile"}
          onClick={() => setMode("profile")}
        >
          {key === "phone" ? <Smartphone /> : <Tablet />}
          {deviceName[key]}排版
        </button>
        {hasBoard && (
          <button
            type="button"
            disabled={reading}
            aria-pressed={mode === "paper"}
            onClick={() => setMode("paper")}
          >
            <PanelsTopLeft />
            自由画布
          </button>
        )}
        <button
          type="button"
          disabled={reading}
          aria-pressed={mode === "flow"}
          onClick={() => setMode("flow")}
        >
          <Rows3 />
          顺序阅读
        </button>
      </div>
      {reading ? (
        <small>定位时按原顺序展开可见分组</small>
      ) : initial?.size ? (
        <button
          type="button"
          className="crAll"
          onClick={() =>
            setMode("profile", closed ? new Set(initial) : new Set())
          }
        >
          {closed ? (
            <>
              <ChevronsDown />
              展开全部 · {closed}
            </>
          ) : (
            <>
              <ChevronsUp />
              恢复折叠
            </>
          )}
        </button>
      ) : null}
    </div>
  );
  return {
    host,
    toolbar,
    sections,
    initial,
    expanded,
    toggle,
    profile: current ? key : undefined,
    columns: current ? profile!.columns : sheet.columns,
    paperOnly: !!key && mode === "paper",
    useBoard: editor || (hasBoard && (!key || mode === "paper")),
  };
}
