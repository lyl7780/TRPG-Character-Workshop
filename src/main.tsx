import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState, lazy, Suspense } from "react";
import { ArrowLeft, HardDrive } from "lucide-react";
import { MemberHint } from "./MemberGrowth";
import { ReferenceButton } from "./ReferenceButton";
import { GrowthEditor } from "./GrowthEditor";
import { PlayerFlow } from "./PlayerFlow";
import { type Action, current, dispatch } from "./engine";
import { packCharacter } from "./backup";
import {
  type Workspace,
  restore,
  commit,
  leave,
  beginEdit,
  cancelEdit,
  restoreRevision,
} from "./storage";
import { LeaveWarning, useLeaveWarning } from "./leaveWarning";
import "./style.css";
import { Character, useEditLock } from "./Character";
import { Workshop, saveFile, linkedTab } from "./Workshop";

const messages: Record<string, string> = {
  SAVE_REV_CONFLICT: "另一窗口已更新角色。请刷新后继续。",
  POOL_INSUFFICIENT: "剩余点数不足，已保留原分配。",
  SAVE_PURCHASE_INVALID: "购点明细与锁定规则或投入不一致，请检查角色备份。",
  CHOICE_LIMIT: "已达选择上限，请先取消一项。",
  ALLOCATION_LIMIT: "超出此项的投入上限，已保留原分配。",
  ROLL_LOCKED: "已锁定这项掷骰，原结果不变。",
  MOD_LOCK: "规则包缺失或内容已改变，请恢复原始版本。",
};
function message(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return messages[msg.split(" ")[0]]
    ? messages[msg.split(" ")[0]] + " " + msg
    : msg;
}
function App({ initial }: { initial?: Workspace }) {
  const [ws, setWs] = useState<Workspace | undefined>(initial);
  const lock = useEditLock(ws?.editToken);

  const [busy, setBusy] = useState(!initial);
  const [error, setError] = useState("");

  const active = useRef<Workspace | undefined>(initial);
  const queue = useRef(Promise.resolve());
  const [pending, setPending] = useState(0);
  const [failed, setFailed] = useState(false);
  const returnCampaign = useRef<string | undefined>(undefined);
  const retry = useRef<Action[]>([]);
  useLeaveWarning(
    failed
      ? "仍有未保存的操作。离开将丢弃这些更改。取消后可导出应急草稿或重试保存。仍要离开吗？"
      : pending
        ? "正在保存角色。现在离开可能丢失最近的修改，仍要离开吗？"
        : "",
  );
  async function open(load: () => Promise<Workspace | undefined>) {
    setBusy(true);
    setError("");
    try {
      const next = await load();

      active.current = next;
      setWs(next);
      setFailed(false);
      retry.current = [];
    } catch (e) {
      setError("无法打开，请检查文件或浏览器存储。" + message(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (initial) return;
    if (linkedTab()) setBusy(false);
    else void open(() => restore());
  }, []);
  function send(a: Action) {
    setPending((n) => n + 1);
    queue.current = queue.current.then(async () => {
      const now = active.current!;
      try {
        if (retry.current.length) {
          retry.current.push(a);
          return;
        }
        const next = await commit(now, {
          ...a,
          draftId: now.draft.draftId,
          expectedRevision: now.draft.revision,
          actionId: crypto.randomUUID(),
        });
        active.current = next;
        setWs(active.current);
        setError("");
        setFailed(false);
      } catch (e) {
        const storage =
          e instanceof DOMException ||
          (e instanceof Error && /Error$/.test(e.name) && e.name !== "Error");
        if (
          storage ||
          a.action === "input.set" ||
          a.action === "growth.session"
        ) {
          setFailed(true);
          retry.current.push(a);
        }
        setError(
          (storage ? "未能保存，请检查存储空间并重试。" : "") + message(e),
        );
      } finally {
        setPending((n) => n - 1);
      }
    });
  }
  const locked = busy || pending > 0;
  function emergency() {
    if (!ws) return;
    let copy = ws.draft;
    // Include pending text edits. Never re-execute a failed random action while exporting.
    for (const action of retry.current) {
      if (
        action.action !== "input.set" &&
        action.action !== "growth.session" &&
        action.action !== "growth.set" &&
        action.action !== "growth.decline" &&
        action.action !== "growth.allocate" &&
        action.action !== "growth.reset"
      )
        break;
      copy = dispatch(
        ws.mod,
        copy,
        {
          ...action,
          actionId: crypto.randomUUID(),
          draftId: copy.draftId,
          expectedRevision: copy.revision,
        },
        () => {
          throw Error("ROLL_LOCKED");
        },
        !!ws.editToken,
      ).draft;
    }
    saveFile(
      packCharacter(copy, false, undefined, undefined, ws.reserved),
      "应急草稿",
    );
  }
  function home() {
    if (
      failed &&
      !window.confirm("仍有未保存的操作。返回工作区将丢弃这些更改，是否继续？")
    )
      return;
    void open(async () => {
      await leave();
      if (ws?.campaign) {
        returnCampaign.current = ws.campaign.id;
        history.replaceState(null, "", "#/campaigns");
      }
      return undefined;
    });
  }
  const header = (
    <header>
      <div>
        <img width="44" height="44" src="./logo.png" alt="" />
        TRPG 车卡工坊<span className="tag">M3</span>
        <span className="space" />
        <small>
          <HardDrive size={16} />
          {failed
            ? "未保存"
            : pending
              ? "保存中"
              : ws
                ? "已保存到本机"
                : "本机工作区"}
        </small>
      </div>
    </header>
  );
  const alert = error && (
    <div role="alert">
      {error}
      {failed && (
        <button
          disabled={locked}
          onClick={() => retry.current.splice(0).forEach((a) => send(a))}
        >
          重试保存
        </button>
      )}
      {failed && (
        <>
          <button disabled={locked} onClick={emergency}>
            导出应急草稿
          </button>
          <small>
            {ws?.draft.growthDraft
              ? "保存成长草稿和待写入的分配，不会确认成长。恢复需要相同规则包。"
              : "包含上次保存内容及待保存的文本，不含失败的骰点或规则包。"}
          </small>
        </>
      )}
    </div>
  );
  if (!ws)
    return busy ? (
      <main>
        <p>正在恢复工作区…</p>
      </main>
    ) : (
      <Workshop
        initialError={error}
        initialCampaign={returnCampaign.current}
        enter={(next) => {
          history.replaceState(null, "", location.pathname + location.search);
          active.current = next;
          setWs(next);
          setError("");
          window.scrollTo(0, 0);
        }}
      />
    );
  const { mod: m, draft: d } = ws,
    { node } = current(m, d);
  const final = node.type === "end" && !d.growthDraft;
  if (lock === "loading")
    return (
      <>
        {header}
        <main>
          <p>正在打开编辑草稿…</p>
        </main>
      </>
    );
  if (final || lock === "other") {
    const view = lock === "other" ? { ...ws, draft: ws.base! } : ws;
    return (
      <>
        {header}
        <main>
          {alert}
          <Character
            key={d.draftId + "-" + ws.version}
            ws={view}
            disabled={locked}
            readOnly={lock === "other"}
            back={home}
            edit={() => open(() => beginEdit(ws))}
            grow={(choice) => open(() => beginEdit(ws, "growth", choice))}
            migrated={(next) => {
              window.scrollTo(0, 0);
              void open(async () => next);
            }}
            restore={(number) => open(() => restoreRevision(ws, number))}
          />
        </main>
      </>
    );
  }
  if (d.growthDraft)
    return (
      <>
        {header}
        <main>
          {alert}
          <GrowthEditor
            ws={ws}
            send={send}
            disabled={locked}
            failed={failed}
            back={home}
            cancel={() => {
              if (
                window.confirm(
                  "放弃本次成长，保留正式版 V" +
                    ws.version +
                    "？" +
                    (d.growthDraft?.checks?.length
                      ? "本轮骰点已记录，再次进入会沿用相同结果和费用。"
                      : ""),
                )
              )
                void open(() => cancelEdit(ws));
            }}
          />
        </main>
      </>
    );
  return (
    <>
      {header}
      <main>
        <div className="top draftTitle">
          <button
            className="icon"
            aria-label="返回工作区"
            disabled={locked}
            onClick={home}
          >
            <ArrowLeft />
          </button>
          <h1>{m.manifest.name}</h1>
          <small>v{m.lock.version}</small>
          <span className="space" />
          <small>
            {ws.editToken ? "编辑 V" + ws.version : "草稿 · " + d.revision}
          </small>
          <ReferenceButton source={m} draft={d} disabled={locked} />
        </div>
        <MemberHint ws={ws} />
        {ws.editToken && !d.subflow && (
          <div className="editNote">
            <small>
              点击步骤可直接跳转。确认后保存为 V{ws.version + 1}，保留原骰点。
            </small>
            <button
              disabled={locked}
              onClick={() => {
                if (
                  window.confirm("放弃当前编辑草稿，返回 V" + ws.version + "？")
                )
                  void open(() => cancelEdit(ws));
              }}
            >
              取消编辑
            </button>
          </div>
        )}
        <PlayerFlow
          ws={ws}
          locked={locked}
          failed={failed}
          send={send}
          alert={alert}
        />
        <footer>
          <HardDrive />
          本地存档 · {m.lock.id} · {m.lock.digest.slice(0, 10)}
        </footer>
      </main>
    </>
  );
}
const Studio = lazy(() => import("./studio/Studio"));
const studioRoute = /^#\/studio(?:\/|$)/;
function Root() {
  const [hash, setHash] = useState(location.hash);
  const warning = useRef("");
  // Open the exact draft Studio created, even if another tab has changed "last".
  const [created, launch] = useState<Workspace>();
  useEffect(() => {
    const update = (event: HashChangeEvent) => {
      if (
        warning.current &&
        (studioRoute.test(new URL(event.oldURL).hash) ||
          studioRoute.test(location.hash)) &&
        !window.confirm(warning.current)
      ) {
        history.pushState(null, "", event.oldURL);
        return;
      }
      if (studioRoute.test(location.hash)) launch(undefined);
      setHash(location.hash);
    };
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return (
    <LeaveWarning.Provider value={warning}>
      {studioRoute.test(hash) ? (
        <Suspense fallback={<main>正在打开 Studio…</main>}>
          <Studio
            key={hash}
            id={hash.split("/")[2]}
            enter={(workspace) => {
              launch(workspace);
              location.hash = "/";
            }}
          />
        </Suspense>
      ) : (
        <App initial={created} />
      )}
    </LeaveWarning.Provider>
  );
}
createRoot(document.getElementById("root")!).render(
  window.isSecureContext &&
    crypto.subtle &&
    typeof crypto.randomUUID === "function" &&
    location.protocol !== "file:" ? (
    <Root />
  ) : (
    <main>
      <h1>请使用 HTTPS 或本机启动器</h1>
      <p>
        当前地址无法提供车卡所需的浏览器功能。请使用服务器的 HTTPS
        地址，或双击便携目录中的「车卡工坊.exe」。
      </p>
    </main>
  ),
);
