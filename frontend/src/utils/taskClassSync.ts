export const TASK_CLASSES_EVENT = "la:task-classes";

export type TaskClassesDetail = {
  taskId: number;
  classes: string[];
  class_colors: Record<string, string>;
};

export function notifyTaskClassesUpdated(
  taskId: number | string,
  classes: string[],
  class_colors: Record<string, string>,
) {
  window.dispatchEvent(
    new CustomEvent(TASK_CLASSES_EVENT, {
      detail: { taskId: Number(taskId), classes, class_colors },
    }),
  );
}
