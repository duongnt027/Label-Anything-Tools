export const TASK_IMPORT_EVENT = "la:task-import";

export function notifyTaskImport(taskId: number | string) {
  window.dispatchEvent(
    new CustomEvent(TASK_IMPORT_EVENT, { detail: { taskId: Number(taskId) } }),
  );
}
