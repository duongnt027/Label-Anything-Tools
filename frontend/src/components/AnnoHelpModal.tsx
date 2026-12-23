import { ReactNode, useEffect, useMemo, useState } from "react";
import { AnnotationTool } from "../utils/annotationTools";
import {
  IconBook,
  IconBox,
  IconBoxCaption,
  IconImageCaption,
  IconOcr,
  IconSegment,
} from "./icons";

type TabId = "overview" | AnnotationTool;

type Tab = { id: TabId; label: string; icon: ReactNode; body: ReactNode };

type Props = {
  /** Tools enabled on the task/job; undefined = all. */
  enabledTools?: AnnotationTool[];
  isAdmin?: boolean;
  onClose: () => void;
};

function Keys({ k }: { k: string[] }) {
  return (
    <span className="anno-help-keys">
      {k.map((x, i) => (
        <kbd key={i}>{x}</kbd>
      ))}
    </span>
  );
}

function KeyTable({ rows }: { rows: [string[], ReactNode][] }) {
  return (
    <table className="anno-help-table">
      <tbody>
        {rows.map(([k, desc], i) => (
          <tr key={i}>
            <td>
              {k.map((combo, j) => (
                <span key={j}>
                  {j > 0 && <span className="anno-help-or">/</span>}
                  <Keys k={combo.split("+")} />
                </span>
              ))}
            </td>
            <td>{desc}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="anno-help-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

const TRACK_NOTE = (key: string) => (
  <Section title="Chế độ track (copy sang frame sau)">
    <p>
      Bật bằng <Keys k={["Alt", key]} /> hoặc <b>chuột phải</b> vào icon tool. Khi bật, icon có viền
      nổi bật và mỗi shape vẽ mới sẽ được copy sang các frame phía sau (theo danh sách ảnh đang
      lọc). Xóa một shape có track cũng xóa luôn shape cùng track ở các frame sau.
    </p>
  </Section>
);

function buildTabs(has: (t: AnnotationTool) => boolean, isAdmin: boolean): Tab[] {
  const tabs: Tab[] = [
    {
      id: "overview",
      label: "Tổng quan",
      icon: <IconBook size={16} />,
      body: (
        <>
          <Section title="Bố cục màn hình">
            <ul>
              <li>
                <b>Trái</b>: danh sách ảnh, ô tìm kiếm/lọc ảnh. Click một ảnh để nhảy tới.
              </li>
              <li>
                <b>Giữa</b>: canvas ảnh, thanh tool nổi ({has("box") && "Box, "}
                {has("segment") && "Segment, "}Hand) và các ô nhập ở dưới.
              </li>
              <li>
                <b>Phải</b>: danh sách shape trên ảnh, class của task, tag lỗi (khi review).
              </li>
              <li>
                <b>Topbar</b>: tên file (click để copy), thanh tiến trình (kéo để nhảy ảnh),
                Previous/Next, Submit job ở ảnh cuối.
              </li>
            </ul>
          </Section>
          <Section title="Điều hướng & xem ảnh">
            <KeyTable
              rows={[
                [["D", "←"], "Ảnh trước"],
                [["F", "→"], "Ảnh sau"],
                [["Space"], "Chạy / dừng slideshow (nếu có)"],
                [["Lăn chuột"], "Zoom quanh con trỏ"],
                [["Chuột phải kéo", "Ctrl+kéo"], "Di chuyển (pan) ảnh"],
                [["Double-click"], "Fit lại ảnh về 100%"],
                [["M"], "Bật/tắt hiển thị box bị thiếu (khi có)"],
              ]}
            />
          </Section>
          <Section title="Chỉnh sửa chung">
            <KeyTable
              rows={[
                [["H"], "Tool Hand — chọn, kéo, resize shape"],
                ...(has("box") ? ([[["B"], "Tool Box"]] as [string[], ReactNode][]) : []),
                ...(has("segment") ? ([[["S"], "Tool Segment"]] as [string[], ReactNode][]) : []),
                [["X", "Delete"], "Xóa shape đang chọn"],
                [["Ctrl+Z"], "Hoàn tác"],
                [["Ctrl+Shift+Z", "Ctrl+Y"], "Làm lại"],
                [["Ctrl+S"], "Lưu ngay (bình thường tự lưu)"],
                [["Shift+Delete"], "Đánh dấu / bỏ đánh dấu ảnh pass (không export)"],
                [["Esc"], "Đóng popup / hủy thao tác đang vẽ"],
                ...(isAdmin
                  ? ([[["A"], "Xóa hết box trên ảnh (admin)"]] as [string[], ReactNode][])
                  : []),
              ]}
            />
          </Section>
          <Section title="Lưu ý">
            <ul>
              <li>Dữ liệu tự lưu khi chuyển ảnh hoặc rời ô nhập; thấy chữ <b>Saved</b> là đã lưu.</li>
              <li>Phím tắt không chạy khi con trỏ đang nằm trong ô nhập — bấm <Keys k={["Esc"]} /> hoặc click ra ngoài.</li>
              <li>Badge <b>Chỉ xem</b> / <b>Lock by …</b> nghĩa là job đang bị khóa, không sửa được.</li>
              <li>Bấm các icon ở hàng tab phía trên để xem hướng dẫn từng tool của job này.</li>
            </ul>
          </Section>
        </>
      ),
    },
  ];

  if (has("box")) {
    tabs.push({
      id: "box",
      label: "Box",
      icon: <IconBox size={16} />,
      body: (
        <>
          <Section title="Vẽ box">
            <ol>
              <li>Bấm <Keys k={["B"]} /> hoặc icon Box trên thanh tool.</li>
              <li>Nhấn giữ chuột trái và kéo trên ảnh để tạo hình chữ nhật, thả chuột để hoàn tất.</li>
              <li>Box mới lấy class mặc định (class dùng gần nhất); đổi class ở ô <b>Class</b> phía dưới.</li>
            </ol>
          </Section>
          <Section title="Chỉnh sửa">
            <ul>
              <li>Chuyển sang Hand <Keys k={["H"]} />, kéo thân box để di chuyển, kéo góc/cạnh để resize.</li>
              <li>Box chồng nhau: <Keys k={["Shift", "Click"]} /> để chọn box nằm phía dưới.</li>
              <li>Chọn box ở danh sách shape bên phải để focus nhanh tới box đó.</li>
              <li>Xóa box đang chọn bằng <Keys k={["X"]} /> hoặc <Keys k={["Delete"]} />.</li>
            </ul>
          </Section>
          {TRACK_NOTE("B")}
        </>
      ),
    });
  }

  if (has("segment")) {
    tabs.push({
      id: "segment",
      label: "Segment",
      icon: <IconSegment size={16} />,
      body: (
        <>
          <Section title="Vẽ polygon">
            <ol>
              <li>Bấm <Keys k={["S"]} /> hoặc icon Segment.</li>
              <li>Click chuột trái lần lượt theo viền đối tượng để thêm từng điểm.</li>
              <li>Nhấn <Keys k={["Enter"]} /> để đóng polygon (cần ít nhất 3 điểm).</li>
            </ol>
            <KeyTable
              rows={[
                [["Ctrl+Z"], "Bỏ điểm vừa thêm (khi đang vẽ)"],
                [["Esc"], "Hủy polygon đang vẽ"],
                [["Lăn chuột"], "Zoom để đặt điểm chính xác"],
              ]}
            />
          </Section>
          <Section title="Chỉnh sửa">
            <ul>
              <li>Dùng Hand <Keys k={["H"]} />, kéo đỉnh để sửa điểm, kéo thân polygon để di chuyển.</li>
              <li>Đổi class ở ô <b>Class</b>; xóa bằng <Keys k={["X"]} /> / <Keys k={["Delete"]} />.</li>
            </ul>
          </Section>
          {TRACK_NOTE("S")}
        </>
      ),
    });
  }

  if (has("image_caption")) {
    tabs.push({
      id: "image_caption",
      label: "Image caption",
      icon: <IconImageCaption size={16} />,
      body: (
        <>
          <Section title="Mô tả cả ảnh">
            <ul>
              <li>Ô <b>Image caption</b> nằm ở hàng ô nhập dưới canvas.</li>
              <li>Bấm <Keys k={["N"]} /> để nhảy vào ô, hoặc khi chưa chọn box chỉ cần <b>gõ chữ bất kỳ</b> — ký tự sẽ được đưa thẳng vào caption.</li>
              <li>Nội dung tự lưu khi rời ô hoặc chuyển ảnh; <Keys k={["Ctrl", "S"]} /> để lưu ngay.</li>
              <li>Bấm <Keys k={["Esc"]} /> hoặc click ra ngoài để quay lại dùng phím tắt.</li>
            </ul>
          </Section>
          <Section title="Mẹo">
            <p>
              Các phím D, F, B, S, H, X, N, A là phím tắt nên không tự gõ vào caption — hãy bấm{" "}
              <Keys k={["N"]} /> trước nếu câu bắt đầu bằng các chữ này.
            </p>
          </Section>
        </>
      ),
    });
  }

  if (has("box_caption")) {
    tabs.push({
      id: "box_caption",
      label: "Box caption",
      icon: <IconBoxCaption size={16} />,
      body: (
        <Section title="Mô tả từng box">
          <ol>
            <li>Chọn box (Hand <Keys k={["H"]} /> rồi click vào box). Click nhẹ không kéo sẽ mở popup nhập ngay cạnh con trỏ.</li>
            <li>Trong popup bấm <Keys k={["C"]} /> để focus ô Box caption.</li>
            <li><Keys k={["Enter"]} /> lưu và đóng · <Keys k={["Shift", "Enter"]} /> xuống dòng · <Keys k={["Esc"]} /> đóng.</li>
          </ol>
          <p>Cũng có thể nhập ở ô <b>Box caption</b> dưới canvas khi đang chọn box.</p>
        </Section>
      ),
    });
  }

  if (has("ocr")) {
    tabs.push({
      id: "ocr",
      label: "OCR text",
      icon: <IconOcr size={16} />,
      body: (
        <Section title="Nhập chữ trong box">
          <ol>
            <li>Vẽ box bao quanh vùng chữ, chọn box đó bằng Hand rồi click nhẹ để mở popup.</li>
            <li>Bấm <Keys k={["O"]} /> để focus ô OCR text, gõ đúng nguyên văn chữ trong ảnh.</li>
            <li><Keys k={["Enter"]} /> lưu và đóng · <Keys k={["Shift", "Enter"]} /> xuống dòng · <Keys k={["Esc"]} /> đóng.</li>
          </ol>
          <p>Ô <b>OCR text</b> dưới canvas cũng chỉnh được cho box đang chọn.</p>
        </Section>
      ),
    });
  }

  return tabs;
}

export function AnnoHelpModal({ enabledTools, isAdmin = false, onClose }: Props) {
  const tabs = useMemo(() => {
    const has = (t: AnnotationTool) => !enabledTools || enabledTools.includes(t);
    return buildTabs(has, isAdmin);
  }, [enabledTools, isAdmin]);
  const [active, setActive] = useState<TabId>("overview");
  const tab = tabs.find((t) => t.id === active) ?? tabs[0];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop anno-dialog-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="anno-help-title"
      onClick={onClose}
    >
      <div className="admin-modal anno-help-modal" onClick={(e) => e.stopPropagation()}>
        <div className="anno-help-head">
          <h2 id="anno-help-title">Hướng dẫn sử dụng</h2>
          <button type="button" className="anno-help-close" onClick={onClose} title="Đóng (Esc)">
            ×
          </button>
        </div>
        <div className="anno-help-tabs" role="tablist">
          {tabs.map((t) => {
            const on = t.id === tab.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={on}
                className={`anno-help-tab ${on ? "active" : ""}`}
                onClick={() => setActive(t.id)}
                title={t.label}
              >
                {t.icon}
                {on && <span>{t.label}</span>}
              </button>
            );
          })}
        </div>
        <div className="anno-help-body pretty-scroll" role="tabpanel">
          {tab.body}
        </div>
      </div>
    </div>
  );
}
