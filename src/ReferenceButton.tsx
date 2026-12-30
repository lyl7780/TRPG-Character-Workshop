import { useRef, useState } from "react";
import { BookOpenText } from "lucide-react";
import type { Mod } from "./contracts";
import type { Draft } from "./engine";
import { installed } from "./storage";

type ReaderModule = typeof import("./RuleReader");
type Props = {
  source: Mod | string;
  draft?: Draft;
  preview?: boolean;
  disabled?: boolean;
  className?: string;
};
export function ReferenceButton({
  source,
  draft,
  disabled,
  preview,
  className = "",
}: Props) {
  const [loaded, open] = useState<{
    mod: Mod;
    Reader: ReaderModule["RuleReader"];
  }>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  async function show() {
    if (busy) return;
    wait(true);
    fail("");
    try {
      const [mod, { RuleReader }] = await Promise.all([
        typeof source === "string" ? installed(source) : source,
        import("./RuleReader"),
      ]);
      open({ mod, Reader: RuleReader });
    } catch {
      fail("无法载入这份规则资料。请检查原规则是否仍已安装，再重新打开。");
    } finally {
      wait(false);
    }
  }
  function close() {
    open(undefined);
    trigger.current?.focus({ preventScroll: true });
  }
  const name = preview ? "预览资料" : "查阅资料";
  return (
    <>
      <button
        type="button"
        ref={trigger}
        className={"referenceOpen " + className}
        onClick={() => void show()}
        aria-label={name}
        aria-haspopup="dialog"
        disabled={disabled || busy}
        title={name}
      >
        <BookOpenText size={17} />
        <span>{busy ? "载入中" : name}</span>
      </button>
      {error && <small role="alert">{error}</small>}
      {loaded && (
        <loaded.Reader
          mod={loaded.mod}
          draft={draft}
          preview={preview}
          close={close}
        />
      )}
    </>
  );
}
