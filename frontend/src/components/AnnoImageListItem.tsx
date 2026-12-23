type Props = {
  index: number;
  name: string;
  /** Shown in the tooltip so the id used by the search box is discoverable. */
  imageId?: number;
  status?: string;
  /** Passed via Shift+Delete. */
  skipped?: boolean;
  active: boolean;
  onClick: () => void;
};

function dotClass(status?: string) {
  if (status === "Accepted") return "accepted";
  if (status === "Rejected") return "rejected";
  return "unseen";
}

export function AnnoImageListItem({ index, name, imageId, status, skipped, active, onClick }: Props) {
  const title = imageId != null ? `${name}\nID: ${imageId}` : name;
  return (
    <button
      type="button"
      data-img-idx={index}
      className={`anno-image-row ${active ? "active" : ""} ${skipped ? "skipped" : ""}`}
      onClick={onClick}
    >
      <span className="anno-image-row-idx">{index + 1}</span>
      <span className="anno-image-row-name" title={title}>
        {name}
      </span>
      {skipped && <span className="anno-image-row-pass">PASS</span>}
      <span className={`dot ${dotClass(status)}`} aria-hidden />
    </button>
  );
}
