import { FormEvent, useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { ColoredOutlineChip } from "./ColoredOutlineChip";
import { buildClassColorIndex, classColorForName } from "../utils/classColors";

type Props = {
  taskId: string;
  className: string;
  classes: string[];
  classColors: Record<string, string>;
  onClose: () => void;
  onSaved: (result: { classes: string[]; class_colors: Record<string, string>; name: string }) => void;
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

export function TaskClassEditModal({
  taskId,
  className,
  classes,
  classColors,
  onClose,
  onSaved,
}: Props) {
  const classIndex = useMemo(() => buildClassColorIndex(classes), [classes]);
  const initialColor =
    classColors[className] ||
    classColors[className.toLowerCase()] ||
    classColorForName(className, classIndex, classColors);

  const [draftName, setDraftName] = useState(className);
  const [draftColor, setDraftColor] = useState(initialColor);
  const [pickerHex, setPickerHex] = useState(colorInputValue(initialColor));
  const [busy, setBusy] = useState(false);
  const [serverErr, setServerErr] = useState("");

  useEffect(() => {
    setDraftName(className);
    const col =
      classColors[className] ||
      classColors[className.toLowerCase()] ||
      classColorForName(className, classIndex, classColors);
    setDraftColor(col);
    setPickerHex(colorInputValue(col));
    setServerErr("");
  }, [className, classColors, classIndex]);

  const duplicate = useMemo(() => {
    const n = draftName.trim().toLowerCase();
    if (!n) return false;
    if (n === className.toLowerCase()) return false;
    return classes.some((c) => c.toLowerCase() === n);
  }, [draftName, className, classes]);

  const emptyName = draftName.trim().length === 0;
  const canSave = !busy && !duplicate && !emptyName;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    setBusy(true);
    setServerErr("");
    try {
      const payload: { new_name?: string; color?: string } = { color: draftColor };
      if (draftName.trim() !== className) payload.new_name = draftName.trim();
      const r = await api<{
        classes: string[];
        class_colors: Record<string, string>;
        name: string;
      }>(`/api/tasks/${taskId}/classes/${encodeURIComponent(className)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      onSaved({ classes: r.classes, class_colors: r.class_colors, name: r.name });
      onClose();
    } catch (ex) {
      setServerErr(ex instanceof Error ? ex.message : "Lưu thất bại");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="admin-modal task-class-edit-modal" onSubmit={submit} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Sửa class</h3>
          <button type="button" className="icon-btn-ghost" onClick={onClose} title="Đóng">
            ✕
          </button>
        </div>

        <div className="task-class-edit-preview">
          <ColoredOutlineChip label={draftName.trim() || className} color={draftColor} />
        </div>

        <div className="field">
          <label className="field-label field-label-req">Tên class</label>
          <input
            className={`field-input ${duplicate ? "field-input-error" : ""}`}
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            autoComplete="off"
          />
          {duplicate && <p className="form-error">Class trùng tên đã tồn tại</p>}
          {emptyName && !duplicate && <p className="form-error">Tên class không được trống</p>}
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

        <div className="modal-actions-split">
          <button type="button" className="topbar-btn" onClick={onClose} disabled={busy}>
            Huỷ
          </button>
          <button type="submit" className="topbar-btn primary" disabled={!canSave}>
            {busy ? "Đang lưu…" : "Lưu"}
          </button>
        </div>
      </form>
    </div>
  );
}
