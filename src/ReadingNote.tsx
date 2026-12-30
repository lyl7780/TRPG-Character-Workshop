import { NotebookPen } from "lucide-react";
import type { Mark } from "./compendium";

export type NoteEdit = {
  key: string;
  original: string;
  text: string;
  conflict?: string;
};
type Props = {
  mark: Mark;
  edit?: NoteEdit;
  change: (edit?: NoteEdit) => void;
  begin: () => void;
  discard: () => void;
  save: (text: string, previous: string) => void;
  available: boolean;
  busy: boolean;
  notice: string;
};
export function ReadingNote({
  mark,
  edit,
  change,
  begin,
  discard,
  save,
  available,
  busy,
  notice,
}: Props) {
  function resolve(keepMine: boolean) {
    if (!edit || edit.conflict === undefined) return;
    if (
      !window.confirm(
        keepMine
          ? "保留上方输入的文字？下一次保存时会替换另一窗口的版本。"
          : "放弃上方输入的文字，载入另一窗口保存的笔记？",
      )
    )
      return;
    change(
      keepMine
        ? { ...edit, original: edit.conflict, conflict: undefined }
        : undefined,
    );
  }
  return (
    <section className="rrNote">
      <div className="rrRow">
        <h3>
          <NotebookPen size={16} />
          个人笔记
        </h3>
        {!edit && (
          <button disabled={!available} onClick={begin}>
            {mark.note ? "编辑笔记" : "写笔记"}
          </button>
        )}
      </div>
      {edit ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(edit.text, edit.original);
          }}
        >
          <textarea
            aria-label="本条个人笔记"
            rows={5}
            maxLength={2000}
            autoFocus
            value={edit.text}
            disabled={busy}
            onChange={(e) => change({ ...edit, text: e.target.value })}
          />
          {edit.conflict !== undefined && (
            <div className="rrConflict" role="alert">
              <b>另一窗口已修改这条笔记，你输入的内容仍在上方。</b>
              <p>{edit.conflict || "另一窗口已清空笔记。"}</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => resolve(true)}
              >
                核对后继续编辑
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => resolve(false)}
              >
                载入另一版
              </button>
            </div>
          )}
          <div className="rrEnd">
            <small>{edit.text.length} / 2000</small>
            <button type="button" disabled={busy} onClick={discard}>
              取消
            </button>
            <button
              className="primary"
              type="submit"
              disabled={
                !available ||
                edit.conflict !== undefined ||
                edit.text === edit.original ||
                (!edit.text.trim() && !edit.original)
              }
            >
              {edit.text.trim() || !edit.original ? "保存笔记" : "清空笔记"}
            </button>
          </div>
        </form>
      ) : mark.note ? (
        <p>{mark.note}</p>
      ) : null}
      {notice && (
        <small className="rrSuccess" role="status">
          {notice}
        </small>
      )}
      <small>
        仅保存在当前浏览器，按规则版本和组合分别记录。不会写入角色备份、PDF 或
        MOD。
      </small>
    </section>
  );
}
