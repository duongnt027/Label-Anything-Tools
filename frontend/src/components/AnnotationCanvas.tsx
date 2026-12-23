import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Box as BoxType } from "../api";
import { isSegmentAnnotation } from "../utils/boxPayload";
import { buildClassColorIndex, classColorForName } from "../utils/classColors";
import { getCachedImage, preloadImageUrl } from "../utils/imagePrefetch";

export type AnnotateTool = "box" | "segment" | "hand";
export type ShapeFilter = "all" | "box" | "segment" | "none";

const LINE_W = 1;
const MISSING_BOX_COLOR = "#facc15";
const POINT_R = 5;
const HIT_CORNER = 12;
const HIT_VERTEX = 12;
/** Minimum box width/height on screen when drawing (px). */
const MIN_BOX_PX = 4;
/** Minimum box width/height when resizing, in image pixels so zoom does not change it. */
const MIN_BOX_IMG_PX = 2;

type Pt = { x: number; y: number };

function parseBox(box_points: string) {
  const [xc, yc, w, h] = box_points.split(" ").map(Number);
  return { xc: xc || 0, yc: yc || 0, w: w || 0, h: h || 0 };
}

function parseSegment(segment_points: string): Pt[] {
  const parts = segment_points.trim().split(/\s+/).map(Number).filter((n) => !Number.isNaN(n));
  const pts: Pt[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) pts.push({ x: parts[i], y: parts[i + 1] });
  return pts;
}

function formatBox(b: { xc: number; yc: number; w: number; h: number }) {
  return `${b.xc} ${b.yc} ${b.w} ${b.h}`;
}

function formatSegment(pts: Pt[]) {
  return pts.map((p) => `${p.x} ${p.y}`).join(" ");
}

function clampNorm(v: number) {
  return Math.min(1, Math.max(0, v));
}

function clampNormPt(ix: number, iy: number) {
  return { ix: clampNorm(ix), iy: clampNorm(iy) };
}

function isInsideImage(ix: number, iy: number) {
  return ix >= 0 && ix <= 1 && iy >= 0 && iy <= 1;
}

/** Box from drag corners, clamped to the image bounds [0, 1]. */
function boxFromDragCorners(x0: number, y0: number, x1: number, y1: number) {
  const ax = clampNorm(x0);
  const ay = clampNorm(y0);
  const bx = clampNorm(x1);
  const by = clampNorm(y1);
  const left = Math.min(ax, bx);
  const right = Math.max(ax, bx);
  const top = Math.min(ay, by);
  const bottom = Math.max(ay, by);
  return {
    xc: (left + right) / 2,
    yc: (top + bottom) / 2,
    w: right - left,
    h: bottom - top,
  };
}

/** Keep a box fully inside normalized image bounds [0, 1] without changing its size. */
function clampBoxPosition(box: { xc: number; yc: number; w: number; h: number }) {
  const w = Math.min(box.w, 1);
  const h = Math.min(box.h, 1);
  const halfW = w / 2;
  const halfH = h / 2;
  return {
    xc: Math.min(1 - halfW, Math.max(halfW, box.xc)),
    yc: Math.min(1 - halfH, Math.max(halfH, box.yc)),
    w,
    h,
  };
}

/**
 * One axis of a resize: `anchor` is the edge that must not move, `moving` is the edge
 * under the cursor. The minimum size is absorbed by the moving edge so the anchored
 * side stays put instead of the whole box sliding away.
 */
function spanFromAnchor(anchor: number, moving: number, min: number): [number, number] {
  let lo = Math.min(anchor, moving);
  let hi = Math.max(anchor, moving);
  if (hi - lo < min) {
    if (moving >= anchor) hi = lo + min;
    else lo = hi - min;
  }
  if (lo < 0) {
    hi -= lo;
    lo = 0;
  }
  if (hi > 1) {
    lo -= hi - 1;
    hi = 1;
  }
  return [Math.max(0, lo), Math.min(1, hi)];
}

/** Resize a box by dragging `corner` (or edge) to (cx, cy), keeping the opposite side anchored. */
function resizeBoxFromCorner(
  orig: { xc: number; yc: number; w: number; h: number },
  corner: Corner,
  cx: number,
  cy: number,
  minW: number,
  minH: number,
) {
  const anchorX = corner.includes("w") ? orig.xc + orig.w / 2 : orig.xc - orig.w / 2;
  const anchorY = corner.includes("n") ? orig.yc + orig.h / 2 : orig.yc - orig.h / 2;
  // Edge handles (n/s/e/w) leave the other axis untouched.
  const [left, right] =
    corner.includes("w") || corner.includes("e")
      ? spanFromAnchor(clampNorm(anchorX), clampNorm(cx), minW)
      : [orig.xc - orig.w / 2, orig.xc + orig.w / 2];
  const [top, bottom] =
    corner.includes("n") || corner.includes("s")
      ? spanFromAnchor(clampNorm(anchorY), clampNorm(cy), minH)
      : [orig.yc - orig.h / 2, orig.yc + orig.h / 2];
  return {
    xc: (left + right) / 2,
    yc: (top + bottom) / 2,
    w: right - left,
    h: bottom - top,
  };
}

/** Translate segment points, clamping movement so all points stay inside [0, 1]. */
function clampSegmentTranslation(origSegs: Pt[], dx: number, dy: number): Pt[] {
  if (!origSegs.length) return [];
  let minDx = -Infinity;
  let maxDx = Infinity;
  let minDy = -Infinity;
  let maxDy = Infinity;
  for (const p of origSegs) {
    minDx = Math.max(minDx, -p.x);
    maxDx = Math.min(maxDx, 1 - p.x);
    minDy = Math.max(minDy, -p.y);
    maxDy = Math.min(maxDy, 1 - p.y);
  }
  const cdx = Math.min(maxDx, Math.max(minDx, dx));
  const cdy = Math.min(maxDy, Math.max(minDy, dy));
  return origSegs.map((p) => ({ x: p.x + cdx, y: p.y + cdy }));
}

function bboxFromPts(pts: Pt[]) {
  if (!pts.length) return { xc: 0.5, yc: 0.5, w: 0.01, h: 0.01 };
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    xc: (minX + maxX) / 2,
    yc: (minY + maxY) / 2,
    w: Math.max(0.005, maxX - minX),
    h: Math.max(0.005, maxY - minY),
  };
}

type Corner = "nw" | "ne" | "sw" | "se" | "n" | "s" | "e" | "w";

function cornerCursor(corner: Corner): string {
  if (corner === "n" || corner === "s") return "ns-resize";
  if (corner === "e" || corner === "w") return "ew-resize";
  return corner === "nw" || corner === "se" ? "nwse-resize" : "nesw-resize";
}

type DragState =
  | { kind: "pan"; x: number; y: number }
  | { kind: "draw"; x: number; y: number }
  | {
      kind: "move";
      id: number;
      startIx: number;
      startIy: number;
      orig: { xc: number; yc: number; w: number; h: number };
      origSegs?: Pt[];
    }
  | {
      kind: "resize";
      id: number;
      corner: Corner;
      orig: { xc: number; yc: number; w: number; h: number };
      grabDx: number;
      grabDy: number;
    }
  | {
      kind: "vertex";
      id: number;
      index: number;
      origSegs: Pt[];
    };

type GeometryPatch = { box_points?: string; segment_points?: string };

type PendingCommit = {
  id: number;
  box_points?: string;
  segment_points?: string;
  box?: { xc: number; yc: number; w: number; h: number };
  seg?: Pt[];
};

function geometryMatchesBox(box: BoxType, pending: PendingCommit): boolean {
  if (pending.box_points != null && box.box_points !== pending.box_points) {
    const cur = parseBox(box.box_points);
    const exp = parseBox(pending.box_points);
    const eps = 1e-5;
    if (
      Math.abs(cur.xc - exp.xc) > eps ||
      Math.abs(cur.yc - exp.yc) > eps ||
      Math.abs(cur.w - exp.w) > eps ||
      Math.abs(cur.h - exp.h) > eps
    ) {
      return false;
    }
  }
  if (pending.segment_points != null && (box.segment_points || "") !== pending.segment_points) {
    const cur = parseSegment(box.segment_points || "");
    const exp = parseSegment(pending.segment_points);
    if (cur.length !== exp.length) return false;
    for (let i = 0; i < cur.length; i++) {
      if (Math.abs(cur[i].x - exp[i].x) > 1e-5 || Math.abs(cur[i].y - exp[i].y) > 1e-5) {
        return false;
      }
    }
  }
  return true;
}

export type MissingBox = { class: string; x_center: number; y_center: number; w: number; h: number };

type Props = {
  imageUrl: string;
  /** When set, boxes are only drawn after this image is loaded (avoids box/image mismatch). */
  imageId?: number;
  boxes: BoxType[];
  selectedId: number | null;
  tool: AnnotateTool;
  readOnly?: boolean;
  classOrder?: string[];
  classColors?: Record<string, string>;
  defaultClass?: string;
  /** When set, all boxes/segments use this stroke color (review stage 1). */
  uniformStrokeColor?: string;
  hiddenBoxIds?: ReadonlySet<number>;
  /** Model-only boxes (GT lacks them); drawn as dashed yellow, not selectable. */
  missingBoxes?: MissingBox[];
  /** Boxes drawn with an extra thick outline (error focus). */
  highlightIds?: ReadonlySet<number>;
  /** Draw missing boxes with a thick outline (error focus). */
  highlightMissing?: boolean;
  /** When set, only matching shapes are drawn / hit-tested. */
  shapeFilter?: ShapeFilter;
  /** Hand-tool edits box rect or segment polygon when both exist. */
  interactionTarget?: "auto" | "box" | "segment";
  /** When true, pan/zoom via drag or wheel is disabled (geometry edit only). */
  disablePan?: boolean;
  /** When set, initial view zooms to this normalized viewport (xc, yc, w, h). */
  cropView?: { xc: number; yc: number; w: number; h: number };
  onSelect: (id: number | null) => void;
  onCreateBox?: (points: string) => void;
  onCreateSegment?: (points: string) => void;
  onUpdateBox?: (id: number, patch: GeometryPatch) => void;
};

export type FocusRect = { xc: number; yc: number; w: number; h: number };

export type AnnotationCanvasHandle = {
  /** Zoom/pan so all given normalized rects are visible (with padding). */
  focusRects: (rects: FocusRect[]) => void;
  /** Remove last point while drawing a segment; returns true if handled. */
  undoSegmentDraftPoint: () => boolean;
};

const AnnotationCanvas = forwardRef<AnnotationCanvasHandle, Props>(function AnnotationCanvas(
  {
  imageUrl,
  imageId,
  boxes,
  selectedId,
  tool,
  readOnly,
  classOrder = [],
  classColors,
  defaultClass,
  uniformStrokeColor,
  hiddenBoxIds,
  missingBoxes,
  highlightIds,
  highlightMissing,
  shapeFilter = "all",
  interactionTarget = "auto",
  disablePan,
  cropView,
  onSelect,
  onCreateBox,
  onCreateSegment,
  onUpdateBox,
}: Props,
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const imgElRef = useRef<HTMLImageElement | null>(getCachedImage(imageUrl));
  const loadedImageIdRef = useRef<number | null>(
    getCachedImage(imageUrl) && imageId != null ? imageId : null,
  );
  const [img, setImg] = useState<HTMLImageElement | null>(() => imgElRef.current);
  const dragRef = useRef<DragState | null>(null);
  const panRef = useRef({ x: 0, y: 0, scale: 1 });
  const segDraftRef = useRef<Pt[]>([]);
  const previewRef = useRef<{ xc: number; yc: number; w: number; h: number } | null>(null);
  const segPreviewRef = useRef<Pt[] | null>(null);
  const mouseRef = useRef<{ px: number; py: number } | null>(null);
  const [hoverMissing, setHoverMissing] = useState<{ box: MissingBox; x: number; y: number } | null>(null);
  const segMouseRef = useRef<{ px: number; py: number } | null>(null);
  const pendingMoveRef = useRef<{
    id: number;
    startIx: number;
    startIy: number;
    startPx: number;
    startPy: number;
    orig: { xc: number; yc: number; w: number; h: number };
    origSegs?: Pt[];
  } | null>(null);
  const pendingResizeRef = useRef<{
    id: number;
    corner: Corner;
    startPx: number;
    startPy: number;
    orig: { xc: number; yc: number; w: number; h: number };
    grabDx: number;
    grabDy: number;
  } | null>(null);
  const pendingCommitRef = useRef<PendingCommit | null>(null);
  const rafDrawRef = useRef<number | null>(null);
  const [stackOrder, setStackOrder] = useState<number[]>([]);

  const orderedBoxes = useMemo(() => {
    const byId = new Map(boxes.map((b) => [b.id, b]));
    const out: BoxType[] = [];
    for (const id of stackOrder) {
      const b = byId.get(id);
      if (b) {
        out.push(b);
        byId.delete(id);
      }
    }
    for (const b of byId.values()) out.push(b);
    return out;
  }, [boxes, stackOrder]);

  const boxesRef = useRef(orderedBoxes);
  boxesRef.current = orderedBoxes;
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const imageIdRef = useRef(imageId);
  imageIdRef.current = imageId;
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const shapeFilterRef = useRef(shapeFilter);
  shapeFilterRef.current = shapeFilter;
  const interactionTargetRef = useRef(interactionTarget);
  interactionTargetRef.current = interactionTarget;
  const hiddenRef = useRef(hiddenBoxIds);

  const shapeVisible = useCallback((b: BoxType) => {
    const f = shapeFilterRef.current;
    if (f === "all") return true;
    if (f === "none") return false;
    const seg = isSegmentAnnotation(b);
    return f === "segment" ? seg : !seg;
  }, []);
  hiddenRef.current = hiddenBoxIds;
  const [, bump] = useState(0);

  const isHidden = (id: number) => Boolean(hiddenRef.current?.has(id));

  const cropViewRef = useRef(cropView);
  cropViewRef.current = cropView;

  const fitView = useCallback(() => {
    panRef.current = { x: 0, y: 0, scale: 1 };
    bump((n) => n + 1);
  }, []);

  const fitCropView = useCallback(() => {
    const view = cropViewRef.current;
    const wrap = wrapRef.current;
    if (!img || !wrap || !view) {
      fitView();
      return;
    }
    const rect = wrap.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const base = Math.min(rect.width / img.width, rect.height / img.height);
    const cropScale = Math.min(
      rect.width / (view.w * img.width),
      rect.height / (view.h * img.height),
    );
    panRef.current.scale = cropScale / base;
    const s = base * panRef.current.scale;
    panRef.current.x =
      rect.width / 2 - view.xc * img.width * s - (rect.width - img.width * s) / 2;
    panRef.current.y =
      rect.height / 2 - view.yc * img.height * s - (rect.height - img.height * s) / 2;
    bump((n) => n + 1);
  }, [img, fitView]);

  const resetView = useCallback(() => {
    if (cropViewRef.current) fitCropView();
    else fitView();
  }, [fitCropView, fitView]);

  const applyLoadedImage = useCallback(
    (i: HTMLImageElement) => {
      const sameImage =
        imageId != null && loadedImageIdRef.current === imageId && imgElRef.current === i;
      if (sameImage) return;

      const imageChanged = imageId != null && loadedImageIdRef.current !== imageId;
      imgElRef.current = i;
      if (imageId != null) loadedImageIdRef.current = imageId;
      setImg(i);
      if (imageChanged) {
        segDraftRef.current = [];
        previewRef.current = null;
        segPreviewRef.current = null;
        setStackOrder([]);
      }
      bump((n) => n + 1);
    },
    [imageId],
  );

  useLayoutEffect(() => {
    let cancelled = false;
    const cached = getCachedImage(imageUrl);
    if (cached) {
      applyLoadedImage(cached);
      return;
    }
    imgElRef.current = null;
    loadedImageIdRef.current = null;
    setImg(null);
    void preloadImageUrl(imageUrl)
      .then((i) => {
        if (!cancelled) applyLoadedImage(i);
      })
      .catch(() => {
        if (!cancelled) {
          imgElRef.current = null;
          loadedImageIdRef.current = null;
          setImg(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [imageUrl, imageId, applyLoadedImage]);

  useEffect(() => {
    const ids = boxes.map((b) => b.id);
    setStackOrder((prev) => {
      const kept = prev.filter((id) => ids.includes(id));
      const missing = ids.filter((id) => !kept.includes(id));
      if (!prev.length) return ids;
      return [...kept, ...missing];
    });
  }, [boxes]);

  useLayoutEffect(() => {
    if (!img || !cropView) return;
    fitCropView();
  }, [img, cropView, fitCropView]);

  const classIndex = useMemo(() => buildClassColorIndex(classOrder), [classOrder]);
  const colorForClass = (cls: string) =>
    uniformStrokeColor || classColorForName(cls, classIndex, classColors);

  const draftStroke = () =>
    uniformStrokeColor || colorForClass(defaultClass || classOrder[0] || "default");

  const viewTransform = useCallback(() => {
    const wrap = wrapRef.current!;
    const rect = wrap.getBoundingClientRect();
    const base = Math.min(rect.width / img!.width, rect.height / img!.height);
    const scale = base * panRef.current.scale;
    const ox = (rect.width - img!.width * scale) / 2 + panRef.current.x;
    const oy = (rect.height - img!.height * scale) / 2 + panRef.current.y;
    return { rect, base, scale, ox, oy };
  }, [img]);

  const overlayBoxId = () => {
    const d = dragRef.current;
    if (d && d.kind !== "pan" && d.kind !== "draw") return d.id;
    return pendingCommitRef.current?.id ?? null;
  };

  const drawBoxShape = (
    ctx: CanvasRenderingContext2D,
    b: BoxType,
    scale: number,
    ox: number,
    oy: number,
    selected: boolean,
  ) => {
    const stroke = colorForClass(b.class);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = LINE_W;
    ctx.fillStyle = selected ? stroke : "transparent";

    const segs = parseSegment(b.segment_points || "");
    if (segs.length >= 2) {
      ctx.beginPath();
      segs.forEach((p, i) => {
        const px = p.x * img!.width * scale + ox;
        const py = p.y * img!.height * scale + oy;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.stroke();
      if (selected) {
        ctx.save();
        ctx.globalAlpha = 0.12;
        ctx.fill();
        ctx.restore();
        segs.forEach((p) => {
          const px = p.x * img!.width * scale + ox;
          const py = p.y * img!.height * scale + oy;
          drawPoint(ctx, px, py, stroke);
        });
      }
    } else if (b.box_points) {
      const { xc, yc, w, h } = parseBox(b.box_points);
      const x = (xc - w / 2) * img!.width * scale + ox;
      const y = (yc - h / 2) * img!.height * scale + oy;
      const bw = w * img!.width * scale;
      const bh = h * img!.height * scale;
      ctx.strokeRect(x, y, bw, bh);
      if (selected) {
        ctx.save();
        ctx.globalAlpha = 0.12;
        ctx.fillStyle = stroke;
        ctx.fillRect(x, y, bw, bh);
        ctx.restore();
        drawPoint(ctx, x, y, stroke);
        drawPoint(ctx, x + bw, y, stroke);
        drawPoint(ctx, x, y + bh, stroke);
        drawPoint(ctx, x + bw, y + bh, stroke);
        drawPoint(ctx, x + bw / 2, y, stroke);
        drawPoint(ctx, x + bw / 2, y + bh, stroke);
        drawPoint(ctx, x, y + bh / 2, stroke);
        drawPoint(ctx, x + bw, y + bh / 2, stroke);
      }
    }
  };

  const drawPoint = (ctx: CanvasRenderingContext2D, px: number, py: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.strokeStyle = "#0b0f17";
    ctx.lineWidth = LINE_W;
    ctx.beginPath();
    ctx.arc(px, py, POINT_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  };

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap || !img) return;
    const { rect, scale, ox, oy } = (() => {
      const r = wrap.getBoundingClientRect();
      const base = Math.min(r.width / img.width, r.height / img.height);
      const s = base * panRef.current.scale;
      return {
        rect: r,
        scale: s,
        ox: (r.width - img.width * s) / 2 + panRef.current.x,
        oy: (r.height - img.height * s) / 2 + panRef.current.y,
      };
    })();
    canvas.width = rect.width;
    canvas.height = rect.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, ox, oy, img.width * scale, img.height * scale);

    const activeImageId = imageIdRef.current;
    const imageReady = activeImageId == null || loadedImageIdRef.current === activeImageId;
    const renderBoxes = imageReady
      ? boxesRef.current.filter(
          (b) => activeImageId == null || b.img_id == null || b.img_id === activeImageId,
        )
      : [];

    const skipId = overlayBoxId();
    const selected = selectedIdRef.current;

    renderBoxes.forEach((b) => {
      if (b.id === skipId) return;
      if (hiddenBoxIds?.has(b.id)) return;
      if (!shapeVisible(b)) return;
      drawBoxShape(ctx, b, scale, ox, oy, b.id === selected);
      if (highlightIds?.has(b.id) && b.box_points) {
        const { xc, yc, w, h } = parseBox(b.box_points);
        ctx.save();
        ctx.strokeStyle = "#f97316";
        ctx.lineWidth = 3;
        ctx.strokeRect(
          (xc - w / 2) * img.width * scale + ox - 2,
          (yc - h / 2) * img.height * scale + oy - 2,
          w * img.width * scale + 4,
          h * img.height * scale + 4,
        );
        ctx.restore();
      }
    });

    if (imageReady && missingBoxes?.length) {
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = MISSING_BOX_COLOR;
      ctx.fillStyle = MISSING_BOX_COLOR;
      ctx.lineWidth = highlightMissing ? 3 : LINE_W + 1;
      ctx.font = "11px sans-serif";
      missingBoxes.forEach((m) => {
        const x = (m.x_center - m.w / 2) * img.width * scale + ox;
        const y = (m.y_center - m.h / 2) * img.height * scale + oy;
        ctx.strokeRect(x, y, m.w * img.width * scale, m.h * img.height * scale);
        ctx.setLineDash([]);
        ctx.fillText(`thiếu: ${m.class}`, x, Math.max(10, y - 3));
        ctx.setLineDash([6, 4]);
      });
      ctx.restore();
    }

    const skipBox = skipId != null ? boxesRef.current.find((x) => x.id === skipId) : null;
    const strokePreview = colorForClass(skipBox?.class || defaultClass || "");
    const pending = pendingCommitRef.current;
    let segPreview = segPreviewRef.current;
    let preview = previewRef.current;
    if (pending?.id === skipId) {
      if (pending.seg) segPreview = pending.seg;
      if (pending.box) preview = pending.box;
    }
    if (segPreview && segPreview.length >= 2 && skipId) {
      ctx.strokeStyle = strokePreview;
      ctx.lineWidth = LINE_W;
      ctx.beginPath();
      segPreview.forEach((p, i) => {
        const px = p.x * img.width * scale + ox;
        const py = p.y * img.height * scale + oy;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.stroke();
      ctx.save();
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = strokePreview;
      ctx.fill();
      ctx.restore();
      segPreview.forEach((p) => {
        drawPoint(ctx, p.x * img.width * scale + ox, p.y * img.height * scale + oy, strokePreview);
      });
    } else {
      if (preview && skipId) {
        ctx.strokeStyle = strokePreview;
        ctx.lineWidth = LINE_W;
        ctx.strokeRect(
          (preview.xc - preview.w / 2) * img.width * scale + ox,
          (preview.yc - preview.h / 2) * img.height * scale + oy,
          preview.w * img.width * scale,
          preview.h * img.height * scale,
        );
      }
    }

    const draft = segDraftRef.current;
    if (draft.length) {
      const stroke = draftStroke();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = LINE_W + 1;
      ctx.setLineDash([]);
      ctx.beginPath();
      draft.forEach((p, i) => {
        const px = p.x * img.width * scale + ox;
        const py = p.y * img.height * scale + oy;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      const segMouse = segMouseRef.current;
      if (segMouse && toolRef.current === "segment") {
        const last = draft[draft.length - 1];
        const lx = last.x * img.width * scale + ox;
        const ly = last.y * img.height * scale + oy;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(segMouse.px, segMouse.py);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      draft.forEach((p) => {
        const px = p.x * img.width * scale + ox;
        const py = p.y * img.height * scale + oy;
        drawPoint(ctx, px, py, stroke);
      });
      ctx.lineWidth = LINE_W;
    }

    if (toolRef.current === "box" && mouseRef.current && !dragRef.current && !readOnly) {
      const { px, py } = mouseRef.current;
      ctx.strokeStyle = "rgba(148, 163, 184, 0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, canvas.height);
      ctx.moveTo(0, py);
      ctx.lineTo(canvas.width, py);
      ctx.stroke();
    }

    if (dragRef.current?.kind === "draw" && previewRef.current) {
      const p = previewRef.current;
      ctx.strokeStyle = draftStroke();
      ctx.lineWidth = LINE_W + 1;
      ctx.strokeRect(
        (p.xc - p.w / 2) * img.width * scale + ox,
        (p.yc - p.h / 2) * img.height * scale + oy,
        p.w * img.width * scale,
        p.h * img.height * scale,
      );
      ctx.lineWidth = LINE_W;
    }
  }, [
    img,
    classOrder,
    defaultClass,
    uniformStrokeColor,
    readOnly,
    classIndex,
    hiddenBoxIds,
    missingBoxes,
    highlightIds,
    highlightMissing,
    shapeVisible,
  ]);

  const commitGeometry = useCallback(
    (id: number, patch: GeometryPatch, overlay: PendingCommit) => {
      pendingCommitRef.current = overlay;
      previewRef.current = null;
      segPreviewRef.current = null;
      onUpdateBox?.(id, patch);
      draw();
    },
    [draw, onUpdateBox],
  );

  useEffect(() => {
    draw();
  }, [stackOrder, draw]);

  useEffect(() => {
    draw();
  }, [selectedId, draw]);

  useEffect(() => {
    const pending = pendingCommitRef.current;
    if (!pending) return;
    const box = boxes.find((b) => b.id === pending.id);
    if (box && geometryMatchesBox(box, pending)) {
      pendingCommitRef.current = null;
      draw();
    }
  }, [boxes, draw]);

  useEffect(() => {
    pendingCommitRef.current = null;
  }, [imageId]);

  const scheduleDraw = useCallback(() => {
    if (rafDrawRef.current != null) return;
    rafDrawRef.current = requestAnimationFrame(() => {
      rafDrawRef.current = null;
      draw();
    });
  }, [draw]);

  useEffect(() => {
    draw();
  }, [draw]);

  const prevBoxCountRef = useRef(boxes.length);
  useEffect(() => {
    if (boxes.length > prevBoxCountRef.current) {
      segDraftRef.current = [];
      previewRef.current = null;
      draw();
    }
    prevBoxCountRef.current = boxes.length;
  }, [boxes.length, draw]);

  useEffect(() => {
    if (tool !== "box") mouseRef.current = null;
    if (tool !== "segment") {
      segDraftRef.current = [];
      segMouseRef.current = null;
    }
    draw();
  }, [tool, draw]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(() => {
      if (cropViewRef.current) fitCropView();
      draw();
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [draw, fitCropView]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const onWheel = (e: WheelEvent) => {
      if (!img || disablePan) return;
      e.preventDefault();
      const { rect, scale, ox, oy } = viewTransform();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const imgX = (mx - ox) / scale;
      const imgY = (my - oy) / scale;
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      const next = Math.min(20, Math.max(0.2, panRef.current.scale * factor));
      const base = Math.min(rect.width / img.width, rect.height / img.height);
      const newScale = base * next;
      panRef.current.scale = next;
      panRef.current.x = mx - imgX * newScale - (rect.width - img.width * newScale) / 2;
      panRef.current.y = my - imgY * newScale - (rect.height - img.height * newScale) / 2;
      draw();
    };
    wrap.addEventListener("wheel", onWheel, { passive: false });
    return () => wrap.removeEventListener("wheel", onWheel);
  }, [img, draw, viewTransform, disablePan]);

  const finishSegment = useCallback(() => {
    const draft = segDraftRef.current;
    if (draft.length < 3) return;
    const points = draft.map((p) => `${p.x} ${p.y}`).join(" ");
    if (onCreateSegment) onCreateSegment(points);
    bump((n) => n + 1);
    draw();
  }, [onCreateSegment, draw]);

  useImperativeHandle(
    ref,
    () => ({
      focusRects: (rects: FocusRect[]) => {
        const wrap = wrapRef.current;
        if (!img || !wrap || !rects.length) return;
        const x1 = Math.min(...rects.map((r) => r.xc - r.w / 2));
        const x2 = Math.max(...rects.map((r) => r.xc + r.w / 2));
        const y1 = Math.min(...rects.map((r) => r.yc - r.h / 2));
        const y2 = Math.max(...rects.map((r) => r.yc + r.h / 2));
        const vw = Math.max((x2 - x1) * 1.6, 0.08);
        const vh = Math.max((y2 - y1) * 1.6, 0.08);
        const xc = (x1 + x2) / 2;
        const yc = (y1 + y2) / 2;
        const rect = wrap.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const base = Math.min(rect.width / img.width, rect.height / img.height);
        const target = Math.min(rect.width / (vw * img.width), rect.height / (vh * img.height));
        const sc = Math.max(1, target / base);
        panRef.current.scale = sc;
        const s = base * sc;
        panRef.current.x = rect.width / 2 - xc * img.width * s - (rect.width - img.width * s) / 2;
        panRef.current.y = rect.height / 2 - yc * img.height * s - (rect.height - img.height * s) / 2;
        bump((n) => n + 1);
        draw();
      },
      undoSegmentDraftPoint: () => {
        if (readOnly) return false;
        if (toolRef.current !== "segment") return false;
        const draft = segDraftRef.current;
        if (draft.length === 0) return false;
        segDraftRef.current = draft.slice(0, -1);
        bump((n) => n + 1);
        draw();
        return true;
      },
    }),
    [readOnly, draw, img],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "Enter" && toolRef.current === "segment" && !readOnly) {
        e.preventDefault();
        finishSegment();
      }
      if (e.key === "Escape" && toolRef.current === "segment") {
        segDraftRef.current = [];
        bump((n) => n + 1);
        draw();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [readOnly, finishSegment, draw]);

  const normFromEvent = (e: { clientX: number; clientY: number }) => {
    const { scale, ox, oy, rect } = viewTransform();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const ix = (px - ox) / (img!.width * scale);
    const iy = (py - oy) / (img!.height * scale);
    return { ix, iy, scale, ox, oy, rect, px, py };
  };

  const boxHitsAt = (ix: number, iy: number) => {
    const hits: number[] = [];
    const list = boxesRef.current;
    for (let i = list.length - 1; i >= 0; i--) {
      const b = list[i];
      if (isHidden(b.id)) continue;
      if (!shapeVisible(b)) continue;
      const segs = parseSegment(b.segment_points || "");
      const target = interactionTargetRef.current;
      const useSegment =
        segs.length >= 3 &&
        (target === "segment" || (target === "auto" && isSegmentAnnotation(b)));
      let inside = false;
      if (useSegment) {
        inside = pointInPoly(ix, iy, segs);
      } else {
        const { xc, yc, w, h } = parseBox(b.box_points);
        inside =
          ix >= xc - w / 2 && ix <= xc + w / 2 && iy >= yc - h / 2 && iy <= yc + h / 2;
      }
      if (inside) hits.push(b.id);
    }
    return hits;
  };

  const sendBoxToBack = (boxId: number) => {
    setStackOrder((prev) => {
      const rest = prev.filter((id) => id !== boxId);
      return [boxId, ...rest];
    });
  };

  const beginHandBoxDrag = (hit: number, ix: number, iy: number, px: number, py: number) => {
    onSelect(hit);
    const box = boxesRef.current.find((b) => b.id === hit)!;
    const target = interactionTargetRef.current;
    const segs = parseSegment(box.segment_points || "");
    const useSeg =
      segs.length >= 2 &&
      (target === "segment" || (target === "auto" && isSegmentAnnotation(box)));
    pendingMoveRef.current = {
      id: hit,
      startIx: ix,
      startIy: iy,
      startPx: px,
      startPy: py,
      orig: parseBox(box.box_points),
      origSegs: useSeg ? segs.map((p) => ({ ...p })) : undefined,
    };
  };

  const hitCorner = (px: number, py: number, box: BoxType): Corner | null => {
    if (!img) return null;
    const { scale, ox, oy } = viewTransform();
    const { xc, yc, w, h } = parseBox(box.box_points);
    const x = (xc - w / 2) * img.width * scale + ox;
    const y = (yc - h / 2) * img.height * scale + oy;
    const bw = w * img.width * scale;
    const bh = h * img.height * scale;
    const corners: { c: Corner; x: number; y: number }[] = [
      { c: "nw", x, y },
      { c: "ne", x: x + bw, y },
      { c: "sw", x, y: y + bh },
      { c: "se", x: x + bw, y: y + bh },
      { c: "n", x: x + bw / 2, y },
      { c: "s", x: x + bw / 2, y: y + bh },
      { c: "w", x, y: y + bh / 2 },
      { c: "e", x: x + bw, y: y + bh / 2 },
    ];
    // Shrink the grab radius on small boxes, otherwise the four zones overlap and a
    // click near one corner can latch onto another.
    const radius = Math.max(4, Math.min(HIT_CORNER, bw / 2, bh / 2));
    let best: Corner | null = null;
    let bestDist = Infinity;
    for (const corner of corners) {
      const dist = Math.hypot(px - corner.x, py - corner.y);
      if (dist <= radius && dist < bestDist) {
        bestDist = dist;
        best = corner.c;
      }
    }
    return best;
  };

  const hitVertex = (px: number, py: number, segs: Pt[]): number | null => {
    if (!img) return null;
    const { scale, ox, oy } = viewTransform();
    for (let i = 0; i < segs.length; i++) {
      const vx = segs[i].x * img.width * scale + ox;
      const vy = segs[i].y * img.height * scale + oy;
      if (Math.hypot(px - vx, py - vy) <= HIT_VERTEX) return i;
    }
    return null;
  };

  const syncCursor = useCallback(
    (px?: number, py?: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      let cursor = "default";
      if (!readOnly) {
        const drag = dragRef.current;
        if (drag?.kind === "resize") {
          cursor = cornerCursor(drag.corner);
        } else if (drag?.kind === "vertex") {
          cursor = "move";
        } else if (toolRef.current === "segment") {
          cursor = "cell";
        } else if (toolRef.current === "box") {
          cursor = "crosshair";
        } else if (toolRef.current === "hand" && px != null && py != null) {
          const sel = selectedIdRef.current;
          if (sel != null) {
            const box = boxesRef.current.find((b) => b.id === sel);
            if (box && !isHidden(box.id)) {
              const segs = parseSegment(box.segment_points || "");
              const interaction = interactionTargetRef.current;
              const useSegment =
                segs.length >= 2 &&
                (interaction === "segment" ||
                  (interaction === "auto" && isSegmentAnnotation(box)));
              if (useSegment) {
                if (hitVertex(px, py, segs) != null) cursor = "move";
              } else {
                const corner = hitCorner(px, py, box);
                if (corner) cursor = cornerCursor(corner);
              }
            }
          }
        }
      }
      canvas.style.cursor = cursor;
    },
    [readOnly, img],
  );

  useEffect(() => {
    syncCursor();
  }, [selectedId, tool, readOnly, syncCursor]);

  const tryBeginHandleDrag = (px: number, py: number, box: BoxType): boolean => {
    if (isHidden(box.id)) return false;
    const interaction = interactionTargetRef.current;
    const segs = parseSegment(box.segment_points || "");
    const useSegmentVerts =
      segs.length >= 2 &&
      (interaction === "segment" || (interaction === "auto" && isSegmentAnnotation(box)));
    if (useSegmentVerts) {
      const vi = hitVertex(px, py, segs);
      if (vi != null) {
        dragRef.current = {
          kind: "vertex",
          id: box.id,
          index: vi,
          origSegs: segs.map((p) => ({ ...p })),
        };
        segPreviewRef.current = segs.map((p) => ({ ...p }));
        return true;
      }
    } else {
      const corner = hitCorner(px, py, box);
      if (corner) {
        const orig = parseBox(box.box_points);
        const { scale, ox, oy } = viewTransform();
        const ix = (px - ox) / (img!.width * scale);
        const iy = (py - oy) / (img!.height * scale);
        const cornerX = corner.includes("w") ? orig.xc - orig.w / 2 : orig.xc + orig.w / 2;
        const cornerY = corner.includes("n") ? orig.yc - orig.h / 2 : orig.yc + orig.h / 2;
        pendingResizeRef.current = {
          id: box.id,
          corner,
          startPx: px,
          startPy: py,
          orig,
          // Keep the gap between cursor and corner so grabbing off-center does not
          // teleport the corner onto the cursor.
          grabDx: cornerX - ix,
          grabDy: cornerY - iy,
        };
        return true;
      }
    }
    return false;
  };

  const onMouseDown = (e: React.MouseEvent) => {
    if (!img) return;
    e.preventDefault();

    // Right-drag pans the image in every tool / read-only mode.
    if (e.button === 2) {
      if (!disablePan) dragRef.current = { kind: "pan", x: e.clientX, y: e.clientY };
      return;
    }
    if (e.button !== 0) return;

    if (e.detail >= 2) {
      e.preventDefault();
      resetView();
      draw();
      return;
    }

    if (readOnly) {
      if (!disablePan && (e.ctrlKey || tool === "hand")) {
        dragRef.current = { kind: "pan", x: e.clientX, y: e.clientY };
      }
      return;
    }

    if (!disablePan && e.ctrlKey) {
      dragRef.current = { kind: "pan", x: e.clientX, y: e.clientY };
      return;
    }

    const { ix, iy, px, py } = normFromEvent(e);

    if (tool === "box") {
      if (!isInsideImage(ix, iy)) return;
      dragRef.current = { kind: "draw", x: ix, y: iy };
      draw();
      return;
    }

    if (tool === "segment") {
      if (segDraftRef.current.length === 0 && !isInsideImage(ix, iy)) return;
      const { ix: cx, iy: cy } = clampNormPt(ix, iy);
      segDraftRef.current = [...segDraftRef.current, { x: cx, y: cy }];
      bump((n) => n + 1);
      draw();
      return;
    }

    if (tool === "hand") {
      const selected = selectedId ? boxesRef.current.find((b) => b.id === selectedId) : null;
      if (selected && tryBeginHandleDrag(px, py, selected)) return;

      const hits = boxHitsAt(ix, iy);

      if (e.shiftKey && hits.length >= 2) {
        const topId = hits[0];
        const nextId = hits[1];
        sendBoxToBack(topId);
        beginHandBoxDrag(nextId, ix, iy, px, py);
        scheduleDraw();
        return;
      }

      let targetId = hits[0] ?? null;
      if (targetId != null && hits.length > 1 && selectedId != null) {
        const other = hits.find((id) => id !== selectedId);
        if (other != null) targetId = other;
      }

      if (targetId != null) {
        beginHandBoxDrag(targetId, ix, iy, px, py);
        return;
      }

      onSelect(null);
    }
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (!img) return;
    const { ix, iy, px, py, scale, ox, oy } = normFromEvent(e);
    if (missingBoxes?.length) {
      const hit = missingBoxes.find(
        (m) =>
          Math.abs(ix - m.x_center) <= m.w / 2 && Math.abs(iy - m.y_center) <= m.h / 2,
      );
      setHoverMissing((prev) => {
        if (!hit) return prev ? null : prev;
        return { box: hit, x: px, y: py };
      });
    } else if (hoverMissing) {
      setHoverMissing(null);
    }
    if (toolRef.current === "box" && !readOnly) {
      mouseRef.current = { px, py };
    }
    if (toolRef.current === "segment" && !readOnly) {
      const { ix: cx, iy: cy } = clampNormPt(ix, iy);
      segMouseRef.current = {
        px: cx * img.width * scale + ox,
        py: cy * img.height * scale + oy,
      };
    }

    const pending = pendingMoveRef.current;
    if (pending && !dragRef.current && toolRef.current === "hand") {
      if (Math.hypot(px - pending.startPx, py - pending.startPy) >= 4) {
        dragRef.current = {
          kind: "move",
          id: pending.id,
          startIx: pending.startIx,
          startIy: pending.startIy,
          orig: pending.orig,
          origSegs: pending.origSegs,
        };
        if (pending.origSegs?.length) {
          segPreviewRef.current = pending.origSegs.map((p) => ({ ...p }));
        } else {
          previewRef.current = { ...pending.orig };
        }
        pendingMoveRef.current = null;
      }
    }

    const pendingResize = pendingResizeRef.current;
    if (pendingResize && !dragRef.current && toolRef.current === "hand") {
      if (Math.hypot(px - pendingResize.startPx, py - pendingResize.startPy) >= 4) {
        dragRef.current = {
          kind: "resize",
          id: pendingResize.id,
          corner: pendingResize.corner,
          orig: pendingResize.orig,
          grabDx: pendingResize.grabDx,
          grabDy: pendingResize.grabDy,
        };
        previewRef.current = { ...pendingResize.orig };
        pendingResizeRef.current = null;
      }
    }

    if (!dragRef.current) {
      syncCursor(px, py);
      if (toolRef.current === "box" || toolRef.current === "segment") scheduleDraw();
      return;
    }

    const drag = dragRef.current;

    if (drag.kind === "pan") {
      panRef.current.x += e.clientX - drag.x;
      panRef.current.y += e.clientY - drag.y;
      dragRef.current = { kind: "pan", x: e.clientX, y: e.clientY };
      scheduleDraw();
      return;
    }

    if (drag.kind === "draw") {
      const { ix: cx, iy: cy } = clampNormPt(ix, iy);
      previewRef.current = boxFromDragCorners(drag.x, drag.y, cx, cy);
      scheduleDraw();
      return;
    }

    if (drag.kind === "move") {
      const dx = ix - drag.startIx;
      const dy = iy - drag.startIy;
      if (drag.origSegs?.length) {
        segPreviewRef.current = clampSegmentTranslation(drag.origSegs, dx, dy);
      } else {
        previewRef.current = clampBoxPosition({
          xc: drag.orig.xc + dx,
          yc: drag.orig.yc + dy,
          w: drag.orig.w,
          h: drag.orig.h,
        });
      }
      scheduleDraw();
      return;
    }

    if (drag.kind === "vertex") {
      const next = drag.origSegs.map((p, i) =>
        i === drag.index
          ? { x: Math.min(1, Math.max(0, ix)), y: Math.min(1, Math.max(0, iy)) }
          : { ...p },
      );
      segPreviewRef.current = next;
      scheduleDraw();
      return;
    }

    if (drag.kind === "resize") {
      previewRef.current = resizeBoxFromCorner(
        drag.orig,
        drag.corner,
        ix + drag.grabDx,
        iy + drag.grabDy,
        MIN_BOX_IMG_PX / img.width,
        MIN_BOX_IMG_PX / img.height,
      );
      syncCursor(px, py);
      scheduleDraw();
    }
  };

  const onMouseUp = (e: React.MouseEvent) => {
    pendingMoveRef.current = null;
    pendingResizeRef.current = null;
    if (!dragRef.current || !img) {
      dragRef.current = null;
      previewRef.current = null;
      segPreviewRef.current = null;
      return;
    }
    const drag = dragRef.current;
    dragRef.current = null;

    if (drag.kind === "pan") {
      previewRef.current = null;
      segPreviewRef.current = null;
      return;
    }

    if (drag.kind === "draw" && onCreateBox) {
      const { ix, iy, scale } = normFromEvent(e);
      const { ix: cx, iy: cy } = clampNormPt(ix, iy);
      const { xc, yc, w, h } = boxFromDragCorners(drag.x, drag.y, cx, cy);
      const wPx = w * img.width * scale;
      const hPx = h * img.height * scale;
      if (wPx >= MIN_BOX_PX && hPx >= MIN_BOX_PX) {
        previewRef.current = null;
        onCreateBox(`${xc} ${yc} ${w} ${h}`);
      } else {
        previewRef.current = null;
      }
      draw();
      return;
    }

    if (drag.kind === "vertex" && onUpdateBox && segPreviewRef.current) {
      const pts = segPreviewRef.current;
      const patch = {
        segment_points: formatSegment(pts),
        box_points: formatBox(bboxFromPts(pts)),
      };
      dragRef.current = null;
      commitGeometry(drag.id, patch, {
        id: drag.id,
        ...patch,
        seg: pts.map((p) => ({ ...p })),
      });
      return;
    }

    if (drag.kind === "move" && onUpdateBox) {
      const { ix, iy } = normFromEvent(e);
      const dx = ix - drag.startIx;
      const dy = iy - drag.startIy;
      dragRef.current = null;
      if (Math.abs(dx) >= 0.0005 || Math.abs(dy) >= 0.0005) {
        if (drag.origSegs?.length) {
          const pts = clampSegmentTranslation(drag.origSegs, dx, dy);
          const patch = {
            segment_points: formatSegment(pts),
            box_points: formatBox(bboxFromPts(pts)),
          };
          commitGeometry(drag.id, patch, {
            id: drag.id,
            ...patch,
            seg: pts.map((p) => ({ ...p })),
          });
        } else {
          const box = clampBoxPosition({
            xc: drag.orig.xc + dx,
            yc: drag.orig.yc + dy,
            w: drag.orig.w,
            h: drag.orig.h,
          });
          const patch = { box_points: formatBox(box) };
          commitGeometry(drag.id, patch, { id: drag.id, ...patch, box });
        }
      } else {
        previewRef.current = null;
        segPreviewRef.current = null;
        draw();
      }
      return;
    }

    if (drag.kind === "resize" && onUpdateBox && previewRef.current) {
      const box = previewRef.current;
      const patch = { box_points: formatBox(box) };
      dragRef.current = null;
      commitGeometry(drag.id, patch, { id: drag.id, ...patch, box: { ...box } });
      return;
    }

    previewRef.current = null;
    segPreviewRef.current = null;
    draw();
  };

  return (
    <div className="canvas-area" ref={wrapRef}>
      {!img && <div className="canvas-loading">Đang tải ảnh...</div>}
      {hoverMissing && (
        <div
          className="missing-box-tip"
          style={{ left: hoverMissing.x + 12, top: hoverMissing.y + 12 }}
        >
          <strong>{hoverMissing.box.class}</strong>
          <span>Lỗi: thiếu box — model có, GT không</span>
          <span>Nếu GT đúng thì model thiếu thật; nếu GT sai thì GT dư.</span>
        </div>
      )}
      <canvas
        ref={canvasRef}
        onMouseEnter={(e) => {
          if (!img || readOnly) return;
          const { px, py } = normFromEvent(e);
          if (toolRef.current === "box") {
            mouseRef.current = { px, py };
            draw();
          }
          syncCursor(px, py);
        }}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onContextMenu={(e) => {
          // Right button is reserved for panning; keep the browser menu away.
          if (disablePan) return;
          e.preventDefault();
          e.stopPropagation();
        }}
        onMouseLeave={() => {
          setHoverMissing(null);
          dragRef.current = null;
          previewRef.current = null;
          segPreviewRef.current = null;
          mouseRef.current = null;
          pendingMoveRef.current = null;
          pendingResizeRef.current = null;
          syncCursor();
          draw();
        }}
        onDoubleClick={(e) => {
          e.preventDefault();
          resetView();
          draw();
        }}
      />
    </div>
  );
});

export default AnnotationCanvas;

function pointInPoly(x: number, y: number, pts: { x: number; y: number }[]) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
