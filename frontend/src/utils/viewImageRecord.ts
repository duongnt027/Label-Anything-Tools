import { api, getToken, Job } from "../api";

/** Persist view footprint on leave (works during page unload). */
export function recordViewImageKeepalive(jobId: string, imageId: number) {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    fetch(`/api/jobs/${jobId}/view-image/${imageId}`, {
      method: "POST",
      headers,
      credentials: "same-origin",
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* ignore */
  }
}

export type ViewImageScheduler = {
  schedule: (imageId: number) => void;
  flush: (fallbackImageId?: number) => void;
  dispose: (fallbackImageId?: number) => void;
};

export function createViewImageScheduler(
  jobId: string | undefined,
  onJob?: (job: Job) => void,
): ViewImageScheduler {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pendingId: number | null = null;

  const flush = (fallbackImageId?: number) => {
    if (timer != null) {
      clearTimeout(timer);
      timer = null;
    }
    const id = pendingId ?? fallbackImageId;
    pendingId = null;
    if (id != null && jobId) recordViewImageKeepalive(jobId, id);
  };

  const schedule = (imageId: number) => {
    if (!jobId) return;
    pendingId = imageId;
    if (timer != null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      pendingId = null;
      void api<{ job: Job }>(`/api/jobs/${jobId}/view-image/${imageId}`, { method: "POST" }).then((r) =>
        onJob?.(r.job),
      );
    }, 450);
  };

  return { schedule, flush, dispose: flush };
}
