import { useEffect, useState } from "react";
import { Dices, History, RotateCcw } from "lucide-react";
import { history, rollTool, type ToolRoll } from "./storage";

export function DiceTool() {
  const [input, setInput] = useState("d20");
  const [records, setRecords] = useState<ToolRoll[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    history()
      .then(setRecords)
      .catch(() => setError("无法读取骰点历史。"))
      .finally(() => setBusy(false));
  }, []);
  const [last] = records;
  async function submit() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      setRecords(await rollTool(input));
    } catch (e) {
      setError(
        e instanceof Error && e.name === "Error"
          ? e.message
          : "无法保存骰点，请检查浏览器存储后重试。",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="diceGrid">
      <section>
        <h2>独立骰点</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label htmlFor="expression">骰点表达式</label>
          <div className="row">
            <input
              id="expression"
              autoComplete="off"
              spellCheck="false"
              maxLength={128}
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <button disabled={busy} className="primary">
              <Dices />
              掷骰
            </button>
          </div>
          <div className="presets">
            {[
              "d4",
              "d6",
              "d8",
              "d10",
              "d12",
              "d20",
              "d100",
              "3d6",
              "4d6kh3",
              "(2d6+6)*5",
              "1d6!",
            ].map((x) => (
              <button
                key={x}
                type="button"
                aria-pressed={x === input}
                onClick={() => setInput(x)}
              >
                {x}
              </button>
            ))}
          </div>
        </form>
        {error && <p role="alert">{error}</p>}
        <div aria-live="polite" className="diceResult">
          {last ? (
            <>
              <small>最近一次 · {last.expression}</small>
              <output>{last.total}</output>
              {last.groups.map((g, i) => (
                <div className="faces" key={i}>
                  <span>{g.text}</span>
                  {g.dice.map((d, j) => (
                    <b
                      key={j}
                      className={d.kept ? "" : "drop"}
                      aria-label={(d.kept ? "保留" : "舍弃") + d.face}
                    >
                      {d.extra ? "＋" : ""}
                      {d.face}
                    </b>
                  ))}
                  <strong> = {g.subtotal}</strong>
                </div>
              ))}
            </>
          ) : (
            <>
              <Dices size={56} />
              <p>选择常用骰式或输入表达式，点击掷骰。</p>
            </>
          )}
        </div>
        <small>
          kh / kl 保留最高或最低的若干枚，划线表示舍弃。!
          表示最大面追加掷骰。每次最多选 100 枚。
        </small>
      </section>
      <aside>
        <h2>
          <History size={20} /> 骰点记录
        </h2>
        <p>保留最近 50 次。点击记录可复用骰式，不影响角色。</p>
        {records.length === 0 && <small>暂无记录</small>}
        {records.map((r) => (
          <details key={r.id}>
            <summary>
              <span>{r.expression}</span>
              <b>{r.total}</b>
            </summary>
            <small>{new Date(r.at).toLocaleString("zh-CN")}</small>
            {r.groups.map((g, j) => (
              <p key={j}>
                {g.text}　
                {g.dice
                  .map((d) => (d.kept ? d.face : "(" + d.face + ")"))
                  .join(" · ")}
              </p>
            ))}
            <button
              onClick={() => {
                setInput(r.expression);
                document.getElementById("expression")?.focus();
              }}
            >
              <RotateCcw />
              复用骰式
            </button>
          </details>
        ))}
      </aside>
    </div>
  );
}
