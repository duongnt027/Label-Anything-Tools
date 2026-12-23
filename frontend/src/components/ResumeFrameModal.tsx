type Props = {
  frameNumber: number;
  totalFrames: number;
  onContinue: () => void;
  onStartOver: () => void;
};

/** Ask whether to resume annotating/reviewing from the last viewed frame (DB footprint). */
export function ResumeFrameModal({ frameNumber, totalFrames, onContinue, onStartOver }: Props) {
  const pct = totalFrames > 0 ? Math.round((frameNumber / totalFrames) * 100) : 0;

  return (
    <div
      className="modal-backdrop anno-dialog-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="resume-frame-title"
    >
      <div className="admin-modal anno-dialog-modal">
        <h2 id="resume-frame-title" className="anno-dialog-title">
          Tiếp tục job?
        </h2>
        <p className="anno-dialog-lead">
          Bạn đã dừng ở <strong>ảnh {frameNumber}</strong>
          <span className="anno-dialog-muted"> / {totalFrames}</span> ({pct}%). Nhảy tới đó hay bắt đầu
          từ ảnh đầu?
        </p>
        <div className="anno-dialog-actions">
          <button type="button" className="btn secondary" onClick={onStartOver}>
            Từ đầu
          </button>
          <button type="button" className="btn primary" onClick={onContinue}>
            Tiếp tục
          </button>
        </div>
      </div>
    </div>
  );
}
