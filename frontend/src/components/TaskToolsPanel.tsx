import { useState } from "react";
import { api } from "../api";
import { ANNOTATION_TOOLS, AnnotationTool } from "../utils/annotationTools";

type Props = {
  taskId: string;
  enabledTools: AnnotationTool[];
  onUpdated: (tools: AnnotationTool[]) => void;
};

/** Admin-only: choose which tools the annotation screen shows for this task. */
export function TaskToolsPanel({ taskId, enabledTools, onUpdated }: Props) {
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);

  const toggle = async (tool: AnnotationTool, on: boolean) => {
    const next = ANNOTATION_TOOLS.map((t) => t.id).filter((id) =>
      id === tool ? on : enabledTools.includes(id),
    );
    const prev = enabledTools;
    onUpdated(next);
    setSaving(true);
    try {
      const updated = await api<{ enabled_tools: AnnotationTool[] }>(`/api/tasks/${taskId}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled_tools: next }),
      });
      onUpdated(updated.enabled_tools);
    } catch (ex) {
      onUpdated(prev);
      alert(ex instanceof Error ? ex.message : "Không lưu được công cụ");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="task-classes-panel task-tools-panel" aria-label="Công cụ gán nhãn">
      <div className={`task-classes-panel-head ${open ? "" : "is-collapsed"}`}>
        <button
          type="button"
          className="task-panel-toggle"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <span className={`task-panel-chevron ${open ? "open" : ""}`} aria-hidden>
            ▸
          </span>
          <h3 className="task-classes-panel-title">Công cụ gán nhãn</h3>
          <span className="task-classes-panel-count">
            {enabledTools.length}/{ANNOTATION_TOOLS.length}
          </span>
        </button>
      </div>
      {open && (
      <>
      <div className="task-tools-row">
        {ANNOTATION_TOOLS.map((t) => (
          <label key={t.id} className="export-opt-check task-tools-check">
            <input
              type="checkbox"
              className="jobs-tick"
              checked={enabledTools.includes(t.id)}
              disabled={saving}
              onChange={(e) => void toggle(t.id, e.target.checked)}
            />
            <span>{t.label}</span>
          </label>
        ))}
      </div>
      <p className="field-hint">Màn gán nhãn chỉ hiện các công cụ được tích.</p>
      </>
      )}
    </section>
  );
}
