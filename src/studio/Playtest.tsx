import { useState } from "react";
import {
  ArrowLeft,
  RotateCcw,
  Download,
  HardDriveDownload,
  CheckCircle2,
  Monitor,
  Smartphone,
  LocateFixed,
  Dices,
  ListRestart,
  X,
  PanelsTopLeft,
} from "lucide-react";
import { type Action, current } from "../engine";
import type { Mod } from "../contracts";
import { rollRules } from "../mechanics";
import { deckFields } from "../deck";
import { ReferenceButton } from "../ReferenceButton";
import { PlayerFlow, Summary } from "../PlayerFlow";
import { visibleSections } from "../characterSheet";
import { CharacterCard } from "../CharacterCard";
import { CardReader } from "../CardReader";
import { GrowthTrial } from "../GrowthEditor";
import { ExportDialog } from "../ExportDialog";
import { title } from "./project";
import type { Entry } from "./store";
import { CaseBook } from "./CaseBook";
import type { CanvasReview } from "./caseCoverage";
import {
  act,
  fixedFaces,
  newTrial,
  remember,
  replay,
  restartTrial,
  trialError,
  type Difference,
  type Sample,
  type Replay,
  type TestMode,
} from "./trial";
import "./trial.css";

type Props = {
  entry: Entry;
  paused: boolean;
  mod: Mod;
  previous?: Sample;
  save: (sample?: Sample) => void;
  publish?: (action: "download" | "install", sample: Sample) => void;
  publishIssue?: string;
  published: string;
  suggestion: string;
  changeVersion: (version: string, sample: Sample) => void;
  busy: boolean;
  close: (location?: {
    node: string;
    page?: string;
    sheet?: boolean;
    review?: CanvasReview;
  }) => void;
};
export function Playtest({
  entry,
  paused,
  mod,
  previous,
  save,
  close,
  publish,
  publishIssue,
  published,
  suggestion,
  changeVersion,
  busy,
}: Props) {
  const [trial, set] = useState(() => newTrial(mod));
  const [error, setError] = useState("");
  const [review, report] = useState<Difference[]>();
  const [partial, setPartial] = useState(false);
  const [phone, narrow] = useState(false);
  const [exporting, show] = useState(false);
  const { draft, steps, mode, pending } = trial;
  const { node, page } = current(mod, draft);
  const ws = { mod, draft, version: 1 };
  const rolls = rollRules(mod.rules);
  const deckItems = deckFields(mod);
  const decks = deckItems.length > 0;
  const weighted = deckItems.some((f) => f.deck.weightColumn);
  const generators = mod.model.fields.some(
    (f) => f.type === "choice" && f.generator,
  );
  const positions = decks || generators;
  const random = !!rolls.length || positions;
  const used = fixedFaces(steps);
  const sheet = node.type === "end" ? mod.model.sheet : undefined;
  const sections = sheet ? visibleSections(mod, sheet, draft) : [];
  function leave(target?: "node" | "page" | "sheet") {
    if (steps.length && !partial) save(remember(mod, trial));
    close(
      target
        ? {
            node: node.id,
            page: target === "page" ? page?.id : undefined,
            sheet: target === "sheet",
          }
        : undefined,
    );
  }
  function send(action: Action) {
    try {
      set(act(mod, trial, action));
      setError("");
      setPartial(false);
      report(undefined);
    } catch (e) {
      setError(trialError(e));
    }
  }
  function repeat() {
    if (!previous) return;
    load(replay(mod, previous));
  }
  function load(result: Replay) {
    set(result.trial);
    setPartial(!!result.issue);
    setError(result.issue);
    report(result.issue ? undefined : result.differences);
  }
  function restart() {
    set(restartTrial(mod, trial));
    setError("");
    setPartial(false);
    report(undefined);
  }
  return (
    <main className="playtest" inert={busy}>
      <div className="trialHead">
        <div className="top">
          <button onClick={() => leave()}>
            <ArrowLeft />
            返回编辑器
          </button>
          <h1>{mod.manifest.name}</h1>
          <span className="tag">试跑</span>
          <ReferenceButton source={mod} draft={draft} preview />
          <span className="space" />
          <div className="trialDevices" role="group" aria-label="试跑预览宽度">
            <button aria-pressed={!phone} onClick={() => narrow(false)}>
              <Monitor />
              桌面
            </button>
            <button aria-pressed={phone} onClick={() => narrow(true)}>
              <Smartphone />
              手机
            </button>
          </div>
          <button onClick={restart}>
            <RotateCcw />
            重新开始
          </button>
        </div>
        <div className="trialTools">
          <div className="row">
            {random && (
              <label className="trialMode">
                <Dices />
                {generators
                  ? "随机方式"
                  : decks
                    ? rolls.length
                      ? "骰点和抽牌"
                      : "试跑抽牌"
                    : "试跑骰点"}
                <select
                  value={mode}
                  onChange={(e) => {
                    set({ ...trial, mode: e.target.value as TestMode });
                    if (!partial) setError("");
                  }}
                >
                  <option value="random">随机</option>
                  <option value="fixed">固定序列</option>
                  <option value="low">
                    {positions ? "取最小位置或点数" : "每颗取最低"}
                  </option>
                  <option value="high">
                    {positions ? "取最大位置或点数" : "每颗取最高"}
                  </option>
                </select>
              </label>
            )}
            <small>
              {steps.length} 步
              {phone && (
                <span className="trialWidth"> · 手机宽度 390 px 以内</span>
              )}
            </small>
            <span className="space" />
            <CaseBook
              entry={entry}
              paused={paused}
              mod={mod}
              trial={trial}
              partial={partial}
              apply={load}
              locate={(node, review) => {
                if (steps.length && !partial) save(remember(mod, trial));
                close({ node, review });
              }}
            />
            <button title={title(mod, node)} onClick={() => leave("node")}>
              <LocateFixed />
              定位节点
            </button>
            {page && (
              <button onClick={() => leave("page")}>
                <PanelsTopLeft />
                编辑本页
              </button>
            )}
          </div>
          {mode === "fixed" && random && (
            <div className="trialFixed">
              <label>
                {generators
                  ? rolls.length
                    ? "待用骰面和位置"
                    : "待用随机位置"
                  : decks
                    ? rolls.length
                      ? "待用骰面和位置"
                      : "待用抽牌位置"
                    : "待用骰面"}
                <textarea
                  rows={1}
                  value={pending}
                  maxLength={100000}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={
                    positions
                      ? "按操作顺序输入，例如 1 2 1"
                      : "逐颗输入，例如 6 4 2 3"
                  }
                  onChange={(e) => {
                    set({ ...trial, pending: e.target.value });
                    if (!partial) setError("");
                  }}
                />
              </label>
              <small>
                {generators ? (
                  <>
                    按操作顺序输入。随机表每层从 1
                    开始，按权重占用位置。重试排除已抽过的分支，只有一项时不消耗序列。已用{" "}
                    {used.length} 个数。
                  </>
                ) : decks ? (
                  <>
                    {rolls.length ? "骰点与抽牌按操作顺序共用序列。" : ""}
                    {weighted
                      ? "按表内顺序从 1 开始。加权抽牌时，每条记录占用等同于权重的连续位置，抽走后重新排列。"
                      : "每次按剩余记录的表内顺序从 1 开始计数。"}
                    只剩一张时自动抽取，不消耗序列。已用 {used.length} 个数。
                  </>
                ) : (
                  <>
                    用空格、逗号或换行分隔。已用骰面会在重新开始时放回。已用{" "}
                    {used.length} 颗。
                  </>
                )}
              </small>
              {used.length > 0 && (
                <details>
                  <summary>
                    {positions ? "查看已用序列" : "查看已用骰面"}
                  </summary>
                  <p>{used.join(" · ")}</p>
                </details>
              )}
            </div>
          )}
          {previous && !steps.length && !partial && !review && (
            <div className="trialRemember row">
              <small>
                上次试跑 · {previous.trial.steps.length} 步 ·{" "}
                {previous.trial.draft.rolls.length} 次掷骰
                {!!previous.trial.draft.generated?.length &&
                  " · " + previous.trial.draft.generated.length + " 项随机填写"}
                {!!previous.trial.draft.draws?.length &&
                  " · " + previous.trial.draft.draws.length + " 次抽牌记录"}
              </small>
              <span className="space" />
              <button onClick={repeat}>
                <ListRestart />
                复测上次试跑
              </button>
              <button
                className="icon"
                aria-label="清除上次试跑"
                title="清除上次试跑"
                onClick={() => save(undefined)}
              >
                <X />
              </button>
            </div>
          )}
          {review && (
            <div className="trialResult" role="status">
              <b>复测完成 · {steps.length} 步</b>
              {review.length === 0 ? (
                <span>字段值与数值项保持一致</span>
              ) : (
                <details open>
                  <summary>{review.length} 项结果变化</summary>
                  <dl>
                    {review.map((v, i) => (
                      <div key={i}>
                        <dt>{v.label}</dt>
                        <dd>
                          {v.before ?? "未填写"} → {v.after ?? "未填写"}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </details>
              )}
            </div>
          )}
        </div>
        <small className="trialNote">
          返回编辑器会暂存有效操作和{positions ? "随机结果" : "骰面"}
          。刷新后仅保留主动保存的试跑案例。测试内容不会写入角色仓库和 MOD。
        </small>
      </div>
      <div className={"trialViewport" + (phone ? " phone" : "")}>
        <div className="trialInner">
          {node.type === "end" ? (
            <section>
              {error && <div role="alert">{error}</div>}
              <div className="row trialDone">
                <CheckCircle2 />
                <h2>试跑完成</h2>
                <span className="space" />
                <button onClick={() => leave("sheet")}>
                  <PanelsTopLeft />
                  编辑成卡展示
                </button>
                <button
                  disabled={!publish}
                  onClick={() => publish?.("install", remember(mod, trial))}
                >
                  <HardDriveDownload />
                  安装到本机
                </button>
                <button
                  className="primary"
                  disabled={!publish}
                  onClick={() => publish?.("download", remember(mod, trial))}
                >
                  <Download />
                  导出 MOD
                </button>
              </div>
              {publishIssue ? (
                <div className="trialRelease" role="alert">
                  {publishIssue}
                  {suggestion && (
                    <button
                      onClick={() =>
                        changeVersion(suggestion, remember(mod, trial))
                      }
                    >
                      改用 v{suggestion}
                    </button>
                  )}
                </div>
              ) : (
                <div className="trialRelease" role="status">
                  {published ? (
                    <>
                      <b>{published}</b>
                      <span>
                        在另一浏览器的「规则库」中选择「导入规则包」，打开刚生成的
                        .trpgmod 文件。
                      </span>
                    </>
                  ) : (
                    <span>
                      安装到本机可以正式车卡。导出 MOD
                      可交给其他玩家，包内不含本次试跑的角色。
                    </span>
                  )}
                </div>
              )}
              {sheet && sections.length > 0 ? (
                <div className="trialCard">
                  <CardReader
                    sheet={sheet}
                    sections={sections}
                    sources={{ def: mod, draft }}
                  />
                  <CharacterCard
                    sheet={sheet}
                    sections={sections}
                    sources={{ def: mod, draft }}
                  />
                  <details>
                    <summary>查看完整摘要</summary>
                    <Summary ws={ws} />
                  </details>
                </div>
              ) : (
                <>
                  {sheet && <p>当前没有符合显示条件的分组，使用通用总览。</p>}
                  <Summary ws={ws} />
                </>
              )}
              {mod.rules.growth && <GrowthTrial ws={ws} />}
              {mod.pdf.mode === "editable" && (
                <button className="primary" onClick={() => show(true)}>
                  <Download />
                  测试导出 PDF
                </button>
              )}
            </section>
          ) : (
            <PlayerFlow
              key={draft.draftId}
              ws={ws}
              preview
              send={send}
              alert={error ? <div role="alert">{error}</div> : null}
            />
          )}
        </div>
      </div>
      {exporting && <ExportDialog ws={ws} close={() => show(false)} />}
    </main>
  );
}
