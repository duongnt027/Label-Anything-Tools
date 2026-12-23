import { IconSearch } from "./icons";

type Props = {
  value: string;
  onChange: (value: string) => void;
  /** Images currently passing the filter. */
  matchCount: number;
  totalCount: number;
};

export function AnnoImageSearch({ value, onChange, matchCount, totalCount }: Props) {
  const active = value.trim().length > 0;

  return (
    <div className={`anno-image-search ${active ? "active" : ""}`}>
      <span className="anno-image-search-icon" aria-hidden>
        <IconSearch size={13} />
      </span>
      <input
        type="text"
        className="anno-image-search-input"
        lang="vi"
        value={value}
        placeholder="Tìm ảnh theo tên hoặc ID…"
        autoComplete="off"
        spellCheck={false}
        aria-label="Tìm ảnh theo tên hoặc ID"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && active) {
            e.stopPropagation();
            onChange("");
          }
        }}
      />
      {active ? (
        <>
          <span className="anno-image-search-count" title={`${matchCount}/${totalCount} ảnh khớp`}>
            {matchCount}/{totalCount}
          </span>
          <button
            type="button"
            className="anno-image-search-clear"
            title="Xóa tìm kiếm (Esc)"
            aria-label="Xóa tìm kiếm"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onChange("")}
          >
            ×
          </button>
        </>
      ) : (
        <span className="anno-image-search-count muted">{totalCount}</span>
      )}
    </div>
  );
}
