import { useState } from "react";

type Props = {
  boxCount: number;
  onCancel: () => void;
  onConfirm: (skipAskNext: boolean) => void;
};

export function ClearAllBoxesModal({ boxCount, onCancel, onConfirm }: Props) {
  const [skipAsk, setSkipAsk] = useState(false);

  return (
    <div
      className="modal-backdrop anno-dialog-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="clear-all-boxes-title"
      onClick={onCancel}
    >
      <div className="admin-modal anno-dialog-modal" onClick={(e) => e.stopPropagation()}>
        <h2 id="clear-all-boxes-title" className="anno-dialog-title">
          Xóa hết box trên ảnh này?
        </h2>
        <p className="anno-dialog-lead">
          Sẽ xóa <strong>{boxCount}</strong> box trên ảnh đang xem. Thao tác này không hoàn tác được.
        </p>
        <label className="anno-dialog-skip">
          <input
            type="checkbox"
            className="jobs-tick"
            checked={skipAsk}
            onChange={() => setSkipAsk((v) => !v)}
          />
          <span>Không hỏi lại</span>
        </label>
        <div className="anno-dialog-actions">
          <button type="button" className="btn secondary" onClick={onCancel}>
            Hủy
          </button>
          <button type="button" className="btn danger" onClick={() => onConfirm(skipAsk)}>
            Xóa hết
          </button>
        </div>
      </div>
    </div>
  );
}

export const CLEAR_ALL_BOXES_SKIP_KEY = "la-anno-clear-boxes-no-ask";
