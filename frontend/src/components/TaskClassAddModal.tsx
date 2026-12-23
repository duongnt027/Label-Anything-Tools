import { FormEvent, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { ColoredOutlineChip } from "./ColoredOutlineChip";
import { nextClassColor } from "../utils/classColors";

type Props = {
  taskId: string;
  classes: string[];
  onClose: () => void;
  onAdded: (result: { classes: string[]; class_colors: Record<string, string> }) => void;
};

function colorInputValue(color: string): string {
  const c = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(c)) return c;
  if (/^#[0-9a-fA-F]{3}$/.test(c)) {
    const [, r, g, b] = c.match(/^#(.)(.)(.)$/) || [];
    if (r && g && b) return `#${r}${r}${g}${g}${b}${b}`;
  }
  return "#6366f1";
}

function defaultDraftColor(classCount: number): string {
  return nextClassColor(classCount).border;
}

export function TaskClassAddModal({ taskId, classes, onClose, onAdded }: Props) {
  const [draftName, setDraftName] = useState("");
  const [draftColor, setDraftColor] = useState(() => defaultDraftColor(classes.length));
  const [pickerHex, setPickerHex] = useState(() => colorInputValue(defaultDraftColor(classes.length)));
  const [busy, setBusy] = useState(false);
  const [serverErr, setServerErr] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);

  const duplicate = useMemo(() => {
    const n = draftName.trim().toLowerCase();
    if (!n) return false;
    return classes.some((c) => c.toLowerCase() === n);
  }, [draftName, classes]);

  const emptyName = draftName.trim().length === 0;
  const canSubmit = !busy && !duplicate && !emptyName;

  const resetForm = (nextClassCount: number) => {
    const col = defaultDraftColor(nextClassCount);
    setDraftName("");
    setDraftColor(col);
    setPickerHex(colorInputValue(col));
    setServerErr("");
    window.requestAnimationFrame(() => nameRef.current?.focus());
  };

  const submit = async (closeAfter: boolean) => {
    if (!canSubmit) return;
    setBusy(true);
    setServerErr("");
    const name = draftName.trim();
    try {
      const qs = new URLSearchParams({
        class_name: name,
        color: draftColor.trim(),
      });
      const r = await api<{ classes: string[]; class_colors: Record<string, string> }>(
        `/api/tasks/${taskId}/classes?${qs.toString()}`,
        { method: "POST" },
      );
      onAdded({ classes: r.classes, class_colors: r.class_colors || {} });
      if (closeAfter) {
        onClose();
      } else {
        resetForm(r.classes.length);
      }
    } catch (ex) {
      setServerErr(ex instanceof Error ? ex.message : "Thêm class thất bại");
    } finally {
      setBusy(false);
    }
  };

  const onFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit(true);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="admin-modal task-class-edit-modal" onSubmit={onFormSubmit} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Thêm class</h3>
          <button type="button" className="icon-btn-ghost" onClick={onClose} title="Đóng">
            ✕
          </button>
        </div>

        <div className="task-class-edit-preview">
          <ColoredOutlineChip label={draftName.trim() || "class mới"} color={draftColor} />
        </div>

        <div className="field">
          <label className="field-label field-label-req">Tên class</label>
          <input
            ref={nameRef}
            className={`field-input ${duplicate ? "field-input-error" : ""}`}
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            autoComplete="off"
            autoFocus
          />
          {duplicate && <p className="form-error">Class trùng tên đã tồn tại</p>}
          {emptyName && !duplicate && draftName.length > 0 && (
            <p className="form-error">Tên class không được trống</p>
          )}
        </div>

        <div className="field">
          <label className="field-label">Màu</label>
          <div className="task-class-color-row">
            <input
              type="color"
              className="task-class-color-picker"
              value={pickerHex}
              onChange={(e) => {
                setPickerHex(e.target.value);
                setDraftColor(e.target.value);
              }}
              aria-label="Chọn màu class"
            />
            <input
              className="field-input task-class-color-text"
              value={draftColor}
              onChange={(e) => {
                setDraftColor(e.target.value);
                setPickerHex(colorInputValue(e.target.value));
              }}
              placeholder="#6366f1 hoặc hsl(...)"
              autoComplete="off"
            />
          </div>
        </div>

        {serverErr && <p className="form-error">{serverErr}</p>}

        <div className="modal-actions-split task-class-add-actions">
          <button type="button" className="topbar-btn" onClick={onClose} disabled={busy}>
            Huỷ
          </button>
          <button
            type="button"
            className="topbar-btn"
            disabled={!canSubmit}
            onClick={() => void submit(false)}
          >
            {busy ? "Đang lưu…" : "Tiếp tục"}
          </button>
          <button type="submit" className="topbar-btn primary" disabled={!canSubmit}>
            {busy ? "Đang lưu…" : "OK"}
          </button>
        </div>
      </form>
    </div>
  );
}
