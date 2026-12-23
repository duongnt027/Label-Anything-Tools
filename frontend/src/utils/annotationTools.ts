export type AnnotationTool = "segment" | "image_caption" | "box" | "box_caption" | "ocr";

/** Same order as backend `ANNOTATION_TOOLS`. */
export const ANNOTATION_TOOLS: { id: AnnotationTool; label: string }[] = [
  { id: "segment", label: "Segment" },
  { id: "image_caption", label: "Image caption" },
  { id: "box", label: "Box" },
  { id: "box_caption", label: "Box caption" },
  { id: "ocr", label: "OCR text" },
];

export const ALL_ANNOTATION_TOOLS: AnnotationTool[] = ANNOTATION_TOOLS.map((t) => t.id);
