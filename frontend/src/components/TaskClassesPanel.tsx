import { useMemo, useState } from "react";
import { ColoredOutlineChip } from "./ColoredOutlineChip";
import { TaskClassAddModal } from "./TaskClassAddModal";
import { TaskClassEditModal } from "./TaskClassEditModal";
import { buildClassColorIndex, classColorForName } from "../utils/classColors";
import { notifyTaskClassesUpdated } from "../utils/taskClassSync";

type Props = {
  taskId: string;
  classes: string[];
  classColors: Record<string, string>;
  onUpdated: (classes: string[], classColors: Record<string, string>) => void;
};

export function TaskClassesPanel({ taskId, classes, classColors, onUpdated }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(false);
  const classIndex = useMemo(() => buildClassColorIndex(classes), [classes]);
  const colorOf = (name: string) => classColorForName(name, classIndex, classColors);

  const applyUpdate = (nextClasses: string[], nextColors: Record<string, string>) => {
    onUpdated(nextClasses, nextColors);
    notifyTaskClassesUpdated(taskId, nextClasses, nextColors);
  };

  return (
    <section className="task-classes-panel" aria-label="Danh sách class">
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
          <h3 className="task-classes-panel-title">Classes</h3>
          <span className="task-classes-panel-count">{classes.length}</span>
        </button>
        <button
          type="button"
          className="task-classes-add-btn"
          title="Thêm class"
          aria-label="Thêm class"
          onClick={() => setAdding(true)}
        >
          +
        </button>
      </div>

      {open && (
      <div className="task-classes-panel-scroll pretty-scroll">
        {classes.length === 0 ? (
          <p className="task-classes-empty">Chưa có class trên task.</p>
        ) : (
          <div className="task-classes-chip-row">
            {classes.map((c) => (
              <ColoredOutlineChip
                key={c}
                label={c}
                color={colorOf(c)}
                onLabelClick={() => setEditing(c)}
              />
            ))}
          </div>
        )}
      </div>
      )}

      {adding && (
        <TaskClassAddModal
          taskId={taskId}
          classes={classes}
          onClose={() => setAdding(false)}
          onAdded={(r) => applyUpdate(r.classes, r.class_colors)}
        />
      )}

      {editing && (
        <TaskClassEditModal
          taskId={taskId}
          className={editing}
          classes={classes}
          classColors={classColors}
          onClose={() => setEditing(null)}
          onSaved={(r) => {
            applyUpdate(r.classes, r.class_colors);
            setEditing(null);
          }}
        />
      )}
    </section>
  );
}
