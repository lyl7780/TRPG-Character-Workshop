import { useState } from "react";
import { ArrowLeft, RotateCcw, Download, CheckCircle2 } from "lucide-react";
import { type Action, create, current, dispatch } from "../engine";
import type { Mod } from "../contracts";
import { randomFace } from "../dice";
import { PlayerFlow, Summary } from "../PlayerFlow";
import { ExportDialog } from "../ExportDialog";

export function Playtest({ mod, close }: { mod: Mod; close: () => void }) {
  const [draft, set] = useState(() => create(mod, crypto.randomUUID()));
  const [error, setError] = useState("");
  const [exporting, show] = useState(false);
  const { node } = current(mod, draft);
  const ws = { mod, draft, version: 1 };
  function send(action: Action) {
    try {
      set(
        dispatch(
          mod,
          draft,
          {
            ...action,
            draftId: draft.draftId,
            actionId: crypto.randomUUID(),
            expectedRevision: draft.revision,
          },
          randomFace,
        ).draft,
      );
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <main className="playtest">
      <div className="top">
        <button onClick={close}>
          <ArrowLeft />
          返回编辑器
        </button>
        <h1>{mod.manifest.name}</h1>
        <span className="tag">试跑</span>
        <span className="space" />
        <button
          onClick={() => {
            set(create(mod, crypto.randomUUID()));
            setError("");
          }}
        >
          <RotateCcw />
          重新开始
        </button>
      </div>
      <small>
        仅用于测试，不写入角色仓库或骰点历史。当前节点 · {draft.node}
      </small>
      {node.type === "end" ? (
        <section>
          <div className="row">
            <CheckCircle2 />
            <h2>试跑完成</h2>
          </div>
          <Summary ws={ws} />
          {mod.pdf.mode === "editable" && (
            <button className="primary" onClick={() => show(true)}>
              <Download />
              测试导出 PDF
            </button>
          )}
          {exporting && <ExportDialog ws={ws} close={() => show(false)} />}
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
    </main>
  );
}
