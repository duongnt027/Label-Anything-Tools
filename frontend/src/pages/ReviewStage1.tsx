import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, Box, imageUrl, Job, LaImage } from "../api";
import AnnotationCanvas, { AnnotationCanvasHandle, ShapeFilter } from "../components/AnnotationCanvas";
import { AnnoSlideshowToggle } from "../components/AnnoSlideshowToggle";
import { AnnoImageListItem } from "../components/AnnoImageListItem";
import { AnnoImageSearch } from "../components/AnnoImageSearch";
import {
  buildImageSearchEntries,
  filterImageSearchEntries,
  filteredProgress,
  stepVisibleIndex,
} from "../utils/imageSearch";
import { IconBox, IconHand, IconSegment } from "../components/icons";
import { useAuth } from "../auth";
import { useImageSlideshow } from "../hooks/useImageSlideshow";
import { BoxesCache, prefetchJobImageBoxes } from "../utils/boxesCache";
import { preloadImageId } from "../utils/imagePrefetch";
import { TASK_IMPORT_EVENT } from "../utils/taskImportSync";
import { createViewImageScheduler } from "../utils/viewImageRecord";
import {
  commitImageTagDetails,
  mergeImageDetailsMeta,
  parseTagDetails,
  splitImageDetailsMeta,
} from "../utils/tagDetails";

const IMAGE_ERROR_TAGS = ["Thiếu box", "Sai Caption"];
const ACCEPT_TAGS = new Set(["Accept S1", "Accept All"]);
const UNIFORM_STROKE = "#38bdf8";

type Props = {
  job: Job;
  jobId: string;
  images: LaImage[];
  canEdit: boolean;
  lockedByUsername?: string | null;
  onBack: () => void;
  onImagesChange: (updater: (imgs: LaImage[]) => LaImage[]) => void;
  onJobChange: (job: Job) => void;
  onContinueS2: () => void | Promise<void>;
  headerAfterProgress?: ReactNode;
  /** Initial frame after resume prompt (0-based). */
  bootIndex?: number;
  /** When false, defer loading boxes / view_image until user picks resume. */
  workspaceReady?: boolean;
  taskClasses?: string[];
};

export default function ReviewStage1({
  job,
  jobId,
  images,
  canEdit,
  lockedByUsername,
  onBack,
  onImagesChange,
  onJobChange,
  onContinueS2,
  headerAfterProgress,
  bootIndex = 0,
  workspaceReady = true,
  taskClasses = [],
}: Props) {
  const { user } = useAuth();
  const showSlideshowToggle = user?.role === "admin" || user?.role === "reviewer";
  const [idx, setIdx] = useState(0);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [busy, setBusy] = useState(false);
  const [detailTag, setDetailTag] = useState<string | null>(null);
  const [showBox, setShowBox] = useState(true);
  const [showMissing, setShowMissing] = useState(false);
  const [focusedMissing, setFocusedMissing] = useState(false);
  const canvasRef = useRef<AnnotationCanvasHandle>(null);
  useEffect(() => {
    setFocusedMissing(false);
  }, [idx]);
  const [showSegment, setShowSegment] = useState(true);
  const [imageFilter, setImageFilter] = useState("");
  const imageListRef = useRef<HTMLDivElement>(null);
  const bootSyncedRef = useRef(false);
  const idxRef = useRef(0);
  idxRef.current = idx;
  const imagesRef = useRef(images);
  imagesRef.current = images;
  const slideshowToggleRef = useRef<() => void>(() => {});
  const boxesCacheRef = useRef<BoxesCache>(new Map());
  const boxesFetchGenRef = useRef(0);
  const viewSchedulerRef = useRef<ReturnType<typeof createViewImageScheduler> | null>(null);

  useEffect(() => {
    viewSchedulerRef.current = createViewImageScheduler(jobId, onJobChange);
    return () => {
      const cur = imagesRef.current[idxRef.current]?.id;
      viewSchedulerRef.current?.dispose(cur);
    };
  }, [jobId, onJobChange]);

  const scheduleViewImage = useCallback((imageId: number) => {
    viewSchedulerRef.current?.schedule(imageId);
  }, []);

  const applyImageIndex = useCallback(
    (next: number) => {
      if (next < 0 || next >= images.length) return;
      const im = images[next];
      if (!im) return;
      setBoxes(boxesCacheRef.current.get(im.id) ?? []);
      setIdx(next);
    },
    [images],
  );

  const prefetchAround = useCallback(
    (center: number) => {
      if (!jobId || !images.length) return;
      for (const j of [center - 3, center - 2, center - 1, center, center + 1, center + 2, center + 3]) {
        if (j < 0 || j >= images.length) continue;
        prefetchJobImageBoxes(jobId, images[j].id, boxesCacheRef.current);
        void preloadImageId(images[j].id).catch(() => {});
      }
    },
    [images, jobId],
  );

  /** Full-list indices of the filtered images (set below); navigation follows this order. */
  const visibleIndicesRef = useRef<number[]>([]);
  const stepIndex = (from: number, dir: 1 | -1) => stepVisibleIndex(visibleIndicesRef.current, from, dir);

  const getSlideshowIdx = useCallback(() => idxRef.current, []);
  const slideshowNext = useCallback(async () => {
    const next = stepVisibleIndex(visibleIndicesRef.current, idxRef.current, 1);
    if (next === idxRef.current) return;
    applyImageIndex(next);
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
  }, [applyImageIndex]);
  const slideshowHasNext = useCallback(
    () => stepVisibleIndex(visibleIndicesRef.current, idxRef.current, 1) !== idxRef.current,
    [],
  );
  const { playing: slideshowPlaying, toggle: toggleSlideshow, speed: slideshowSpeed, cycleSpeed: cycleSlideshowSpeed } =
    useImageSlideshow(images.length, getSlideshowIdx, slideshowNext, slideshowHasNext);
  slideshowToggleRef.current = toggleSlideshow;

  useEffect(() => {
    if (!workspaceReady) bootSyncedRef.current = false;
  }, [workspaceReady]);

  useEffect(() => {
    if (!workspaceReady || !images.length) return;
    if (bootSyncedRef.current) return;
    bootSyncedRef.current = true;
    const start = Math.min(Math.max(0, bootIndex), images.length - 1);
    applyImageIndex(start);
  }, [workspaceReady, images.length, bootIndex, applyImageIndex]);

  const needsStage1 = useMemo(
    () => images.some((im) => im.status === "Unseen" || im.status === "Rejected"),
    [images],
  );

  const current = images[idx];
  const onLastImage = images.length > 0 && idx >= images.length - 1;
  const viewedAll = job.review_s1_process >= job.img_num && job.img_num > 0;
  const continueLit = Boolean(canEdit && (needsStage1 ? onLastImage && viewedAll : true));

  const fileName = current
    ? current.filename || current.image_source.split("/").pop() || `image-${current.id}`
    : "";

  const shapeFilter: ShapeFilter =
    showBox && showSegment ? "all" : showBox ? "box" : showSegment ? "segment" : "none";

  const imageEntries = useMemo(() => buildImageSearchEntries(images), [images]);
  const visibleImageEntries = useMemo(
    () => filterImageSearchEntries(imageEntries, imageFilter),
    [imageEntries, imageFilter],
  );
  visibleIndicesRef.current = visibleImageEntries.map((e) => e.index);
  const progress = filteredProgress(visibleIndicesRef.current, images.length, idx, imageFilter.trim() !== "");

  const selectedTags = current?.tag || [];
  const negativeTags = useMemo(
    () => selectedTags.filter((t) => IMAGE_ERROR_TAGS.includes(t)),
    [selectedTags],
  );
  const detailsMap = useMemo(() => parseTagDetails(current?.details), [current?.details]);
  const hasAcceptLock = selectedTags.some((t) => ACCEPT_TAGS.has(t));
  const availableTags = IMAGE_ERROR_TAGS.filter((t) => !selectedTags.includes(t));

  useEffect(() => {
    setDetailTag(null);
  }, [current?.id]);

  useEffect(() => {
    if (detailTag && !negativeTags.includes(detailTag)) setDetailTag(null);
  }, [detailTag, negativeTags]);

  useEffect(() => {
    if (!workspaceReady) return;
    if (!needsStage1 && images.length) {
      applyImageIndex(Math.max(0, images.length - 1));
    }
  }, [needsStage1, images.length, workspaceReady, applyImageIndex]);

  useEffect(() => {
    if (!workspaceReady || !images.length || !jobId) return;
    prefetchAround(idx);
  }, [idx, images.length, jobId, workspaceReady, prefetchAround]);

  useEffect(() => {
    if (!workspaceReady || !current || !jobId) return;
    const gen = ++boxesFetchGenRef.current;
    const cached = boxesCacheRef.current.get(current.id);
    if (cached) {
      setBoxes(cached);
      scheduleViewImage(current.id);
      return;
    }
    setBoxes([]);
    void api<Box[]>(`/api/jobs/${jobId}/images/${current.id}/boxes`).then((b) => {
      if (gen !== boxesFetchGenRef.current) return;
      boxesCacheRef.current.set(current.id, b);
      setBoxes(b);
    });
    scheduleViewImage(current.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, jobId, workspaceReady]);

  useEffect(() => {
    const el = imageListRef.current?.querySelector<HTMLElement>(`[data-img-idx="${idx}"]`);
    el?.scrollIntoView({ block: "nearest", behavior: slideshowPlaying ? "instant" : "smooth" });
  }, [idx, slideshowPlaying, imageFilter]);

  useEffect(() => {
    const taskId = job.task_id;
    if (!taskId || !jobId) return;
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ taskId: number }>).detail;
      if (detail?.taskId !== taskId) return;
      boxesCacheRef.current.clear();
      boxesFetchGenRef.current += 1;
      const im = imagesRef.current[idxRef.current];
      if (!im) return;
      void api<Box[]>(`/api/jobs/${jobId}/images/${im.id}/boxes`).then((b) => {
        boxesCacheRef.current.set(im.id, b);
        setBoxes(b);
      });
    };
    window.addEventListener(TASK_IMPORT_EVENT, handler);
    return () => window.removeEventListener(TASK_IMPORT_EVENT, handler);
  }, [job.task_id, jobId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if (e.code === "Space" || e.key === " ") {
        e.preventDefault();
        slideshowToggleRef.current();
        return;
      }
      if (k === "m" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setShowMissing((v) => !v);
        setFocusedMissing(false);
        return;
      }
      if (e.key === "ArrowLeft" || k === "d") {
        e.preventDefault();
        applyImageIndex(stepIndex(idxRef.current, -1));
      } else if (e.key === "ArrowRight" || k === "f") {
        e.preventDefault();
        applyImageIndex(stepIndex(idxRef.current, 1));
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [images.length, applyImageIndex]);

  const patchImage = async (patch: { tag?: string[]; details?: string; caption?: string }) => {
    if (!current || !canEdit) return null;
    const updated = await api<LaImage>(`/api/images/${current.id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    onImagesChange((imgs) => imgs.map((im) => (im.id === updated.id ? updated : im)));
    return updated;
  };

  const addImageTag = async (tag: string) => {
    if (!current || !canEdit) return;
    if (hasAcceptLock) {
      alert("Xóa Accept S1 / Accept All trước khi thêm tag lỗi.");
      return;
    }
    if (current.tag.includes(tag)) return;
    const detailsMapNext = parseTagDetails(current.details);
    if (detailsMapNext[tag] == null) detailsMapNext[tag] = "";
    setDetailTag(tag);
    await patchImage({
      tag: [...current.tag, tag],
      details: commitImageTagDetails(current.details, detailsMapNext),
    });
  };

  const removeImageTag = async (tag: string) => {
    if (!current || !canEdit) return;
    const detailsMapNext = parseTagDetails(current.details);
    delete detailsMapNext[tag];
    if (detailTag === tag) setDetailTag(null);
    await patchImage({
      tag: current.tag.filter((t) => t !== tag),
      details: commitImageTagDetails(current.details, detailsMapNext),
    });
  };

  const setTagDetailLocal = (tag: string, text: string) => {
    if (!current) return;
    onImagesChange((imgs) =>
      imgs.map((im) => {
        if (im.id !== current.id) return im;
        const map = parseTagDetails(im.details);
        map[tag] = text;
        const { goldenSuffix } = splitImageDetailsMeta(im.details);
        return { ...im, details: mergeImageDetailsMeta(JSON.stringify(map), goldenSuffix) };
      }),
    );
  };

  const commitTagDetail = async (tag: string, text: string) => {
    if (!current || !canEdit) return;
    const map = parseTagDetails(current.details);
    map[tag] = text;
    const details = commitImageTagDetails(current.details, map);
    onImagesChange((imgs) => imgs.map((im) => (im.id === current.id ? { ...im, details } : im)));
    await patchImage({ details });
  };

  const continueS2 = async () => {
    if (!continueLit || busy) return;
    setBusy(true);
    try {
      await onContinueS2();
    } catch (ex) {
      alert(ex instanceof Error ? ex.message : "Không tiếp tục được Stage 2");
    } finally {
      setBusy(false);
    }
  };

  if (!current) {
    return (
      <div className="annotate-root">
        <div className="annotate-loading">Đang tải...</div>
      </div>
    );
  }

  return (
    <div className="annotate-root review-s1-root">
      <header className="anno-topbar">
        <div className="anno-topbar-left">
          <button type="button" className="topbar-btn anno-topbar-btn" onClick={onBack} title="Quay lại">
            ←
          </button>
          <span className="anno-filename" title={fileName}>
            {fileName}
          </span>
          {lockedByUsername && (
            <span className={`lock-badge ${canEdit ? "mine" : "readonly"}`}>
              {canEdit ? `Lock: ${lockedByUsername}` : `Đang khóa: ${lockedByUsername}`}
            </span>
          )}
          <span className="review-stage-badge">Stage 1</span>
        </div>
        <div className="anno-topbar-center">
          <div className="anno-progress">
            <span className="anno-progress-pos">
              {progress.pos ?? "–"}/{progress.count}
            </span>
            <div className="anno-progress-track">
              <div className="anno-progress-fill" style={{ width: `${progress.pct}%` }} />
              <input
                className="anno-progress-range"
                type="range"
                min={0}
                max={progress.max}
                value={progress.value}
                onChange={(e) => applyImageIndex(progress.toIndex(Number(e.target.value)))}
              />
            </div>
            <span className="anno-progress-pct">{progress.pct}%</span>
          </div>
          {headerAfterProgress}
        </div>
        <div className="anno-topbar-right">
          <button
            type="button"
            className="topbar-btn anno-topbar-btn"
            disabled={stepIndex(idx, -1) === idx}
            onClick={() => applyImageIndex(stepIndex(idx, -1))}
            title="Ảnh trước (D)"
          >
            D
          </button>
          <button
            type="button"
            className="topbar-btn anno-topbar-btn"
            disabled={stepIndex(idx, 1) === idx}
            onClick={() => applyImageIndex(stepIndex(idx, 1))}
            title="Ảnh sau (F)"
          >
            F
          </button>
          <button
            type="button"
            className={`topbar-btn anno-topbar-btn primary ${continueLit ? "submit-ready" : ""}`}
            disabled={!continueLit || busy}
            onClick={() => void continueS2()}
            title={
              !needsStage1
                ? "Tất cả ảnh đã qua Stage 1 — tiếp tục Stage 2"
                : !onLastImage
                  ? "Chỉ Continue ở ảnh cuối"
                  : !viewedAll
                    ? "Cần xem hết các ảnh"
                    : "Continue Stage 2"
            }
          >
            Continue S2
          </button>
        </div>
      </header>

      <div className="annotate-grid review-s1-grid">
        <aside className="annotate-panel left">
          <div className="anno-image-sidebar-head">
            {showSlideshowToggle ? (
              <AnnoSlideshowToggle
                playing={slideshowPlaying}
                speed={slideshowSpeed}
                onToggle={toggleSlideshow}
                onCycleSpeed={cycleSlideshowSpeed}
                disabled={images.length <= 1}
              />
            ) : null}
            <AnnoImageSearch
              value={imageFilter}
              onChange={setImageFilter}
              matchCount={visibleImageEntries.length}
              totalCount={images.length}
            />
          </div>
          <div className="anno-image-list pretty-scroll" ref={imageListRef}>
            {visibleImageEntries.map((entry) => (
              <AnnoImageListItem
                key={entry.im.id}
                index={entry.index}
                imageId={entry.im.id}
                name={entry.name}
                status={entry.im.status}
                active={entry.index === idx}
                onClick={() => applyImageIndex(entry.index)}
              />
            ))}
            {!visibleImageEntries.length ? (
              <p className="anno-image-list-empty">Không có ảnh nào khớp</p>
            ) : null}
          </div>
        </aside>

        <div className="annotate-main review-s1-canvas-panel">
          <div className="canvas-stage-wrap">
            <AnnotationCanvas
              ref={canvasRef}
              highlightMissing={focusedMissing}
              imageUrl={imageUrl(current.id)}
              imageId={current.id}
              boxes={boxes}
              selectedId={null}
              tool="hand"
              readOnly
              shapeFilter={shapeFilter}
              missingBoxes={showMissing ? current.missing_boxes : undefined}
              classOrder={[]}
              uniformStrokeColor={UNIFORM_STROKE}
              onSelect={() => {}}
            />
            {!!current.missing_boxes?.length && (
              <div className="missing-legend" title="Phím M để bật/tắt">
                <i /> Vàng: model có, GT thiếu ({current.missing_boxes.length}) · {showMissing ? "M để ẩn" : "M để hiện"}
              </div>
            )}
            <div className="anno-float-tools review-s1-view-tools">
              <button
                type="button"
                className={`anno-float-btn ${showBox ? "active" : ""}`}
                onClick={() => setShowBox((v) => !v)}
                title="Bật/tắt hiển thị box"
              >
                <IconBox size={14} />
              </button>
              <button
                type="button"
                className={`anno-float-btn ${showSegment ? "active" : ""}`}
                onClick={() => setShowSegment((v) => !v)}
                title="Bật/tắt hiển thị segment"
              >
                <IconSegment size={14} />
              </button>
              <button
                type="button"
                className="anno-float-btn active"
                title="Di chuyển ảnh"
                aria-label="Di chuyển ảnh"
              >
                <IconHand size={14} />
              </button>
            </div>
          </div>
          <footer className="review-s1-footer">
            <div className="anno-field">
              <label>Image caption</label>
              <textarea
                rows={2}
                className="pretty-scroll review-s1-caption"
                lang="vi"
                value={current.caption || ""}
                placeholder={canEdit ? "Nhập caption ảnh..." : "Không thể chỉnh sửa"}
                disabled={!canEdit}
                onChange={async (e) => {
                  const updated = await api<LaImage>(`/api/images/${current.id}`, {
                    method: "PATCH",
                    body: JSON.stringify({ caption: e.target.value }),
                  });
                  onImagesChange((imgs) => imgs.map((im) => (im.id === updated.id ? updated : im)));
                }}
              />
            </div>
            <div className="review-s1-tags">
              <div className="panel-section-title">Image tags</div>
              <div className="review-s1-tag-split">
                <div className="review-s1-tag-pane selected">
                  <div className="review-s1-tag-pane-title">Đã chọn</div>
                  <div className="anno-chip-row pretty-scroll">
                    {selectedTags.length === 0 && <span className="anno-muted">—</span>}
                    {selectedTags.map((t) => (
                      <span
                        key={t}
                        className={`anno-chip with-x ${
                          t === "Thiếu box" && current.missing_boxes?.length
                            ? showMissing ? "active" : ""
                            : "active"
                        }`}
                        title={t === "Thiếu box" && current.missing_boxes?.length ? "Bấm để ẩn/hiện box thiếu (phím M)" : undefined}
                        style={t === "Thiếu box" && current.missing_boxes?.length ? { cursor: "pointer" } : undefined}
                        onClick={(e) => {
                          if (t !== "Thiếu box" || !current.missing_boxes?.length) return;
                          if ((e.target as HTMLElement).closest(".anno-chip-x")) return;
                          if (showMissing && focusedMissing) {
                            setShowMissing(false);
                            setFocusedMissing(false);
                            return;
                          }
                          setShowMissing(true);
                          setFocusedMissing(true);
                          canvasRef.current?.focusRects(
                            (current.missing_boxes ?? []).map((m) => ({
                              xc: m.x_center,
                              yc: m.y_center,
                              w: m.w,
                              h: m.h,
                            })),
                          );
                        }}
                      >
                        <span className="anno-chip-label">{t}</span>
                        <button
                          type="button"
                          className="anno-chip-x"
                          title="Xóa tag"
                          disabled={!canEdit}
                          onClick={() => void removeImageTag(t)}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
                <div className={`review-s1-tag-pane available ${hasAcceptLock ? "locked" : ""}`}>
                  <div className="review-s1-tag-pane-title">
                    Khả dụng
                    {hasAcceptLock && <span className="review-s1-tag-lock-hint"> (xóa Accept trước)</span>}
                  </div>
                  <div className="anno-chip-row pretty-scroll">
                    {!canEdit && <span className="anno-muted">Chỉ xem</span>}
                    {canEdit && availableTags.length === 0 && (
                      <span className="anno-muted">{hasAcceptLock ? "Đang khóa bởi Accept" : "—"}</span>
                    )}
                    {canEdit &&
                      availableTags.map((t) => (
                        <button
                          key={t}
                          type="button"
                          className="anno-chip"
                          disabled={hasAcceptLock}
                          onClick={() => void addImageTag(t)}
                        >
                          {t}
                        </button>
                      ))}
                  </div>
                </div>
              </div>
              <div className="review-s2-field" style={{ marginTop: 8 }}>
                <span className="review-s2-label">Tag lỗi đã chọn</span>
                <div className="review-s2-selected-tags pretty-scroll">
                  {negativeTags.length === 0 && <span className="anno-muted">Chưa có tag lỗi</span>}
                  {negativeTags.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`anno-chip ${detailTag === t ? "active" : ""}`}
                      onClick={() => setDetailTag(detailTag === t ? null : t)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
              <div className="review-s2-field">
                <span className="review-s2-label">
                  Chi tiết tag{detailTag ? ` — ${detailTag}` : ""}
                </span>
                <textarea
                  rows={2}
                  className={`pretty-scroll review-s2-details ${!detailTag ? "is-idle" : ""}`}
                  lang="vi"
                  placeholder={
                    !detailTag
                      ? "Chọn một tag lỗi ở trên để ghi chi tiết"
                      : canEdit
                        ? `Mô tả cho tag ${detailTag}...`
                        : "Không thể chỉnh sửa"
                  }
                  value={detailTag ? detailsMap[detailTag] || "" : ""}
                  disabled={!canEdit || !detailTag}
                  onChange={(e) => {
                    if (!detailTag) return;
                    setTagDetailLocal(detailTag, e.target.value);
                  }}
                  onBlur={(e) => {
                    if (!detailTag) return;
                    void commitTagDetail(detailTag, e.target.value);
                  }}
                />
              </div>
            </div>
          </footer>
        </div>

        <aside className="annotate-panel right review-s1-classes-panel">
          <div className="panel-section-title">Nhãn trong job</div>
          <div className="review-s1-class-hint anno-muted">
            {taskClasses.length > 0
              ? `${taskClasses.length} nhãn cần có trong ảnh`
              : "Chưa có nhãn nào trong task"}
          </div>
          <div className="review-s1-class-list pretty-scroll">
            {taskClasses.length === 0 && <span className="anno-muted">—</span>}
            {taskClasses.map((c) => (
              <span
                key={c}
                className="review-s1-class-chip"
                style={{ borderColor: UNIFORM_STROKE, color: UNIFORM_STROKE }}
              >
                {c}
              </span>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
