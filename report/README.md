# Báo cáo dataset — Job #1, Task #43 (`easies_v1`)

Số liệu trích từ database ngày 2026-11-03 (sau khi bỏ skip 2 ảnh). Job #1 của task #43 tương ứng `jobs.id = 737`.

## 1. Tổng quan

| Mục | Giá trị |
|---|---|
| Task / Job | #43 `easies_v1` / job #1 (DB id 737), trạng thái `in_progress` |
| Công cụ annotate | chỉ `box` (không segment, OCR, caption) |
| Nguồn ảnh | `mapping_data/easies_sub/v1/images/` |
| Độ phân giải | 2880×1620 (một vài ảnh 2880×1616) |
| Nguồn | 76 camera, ~14 ảnh/camera, chụp ngày 2026-09-25 (từ sáng đến đêm) |
| Định dạng box | `cx cy w h` chuẩn hóa 0–1 |
| Trạng thái box | 100% `Unseen`, chưa review (review S1/S2 = 0) |

## 2. Số lượng ảnh và số lượng box

![Tổng quan](images/overview.png)

| Chỉ số | Giá trị |
|---|---|
| Tổng số ảnh | **1000** (không còn ảnh skip, không có ảnh golden) |
| Ảnh có ≥ 1 box | 866 (86,6%) |
| Ảnh không có box | 134 (13,4%) |
| Tổng số box | **7 959** |
| Tổng số lớp của task | 14 lớp, trong đó 12 lớp có box (`smoke`, `fire` chưa có box) |

Số lớp khác nhau trên mỗi ảnh (0 → 8 lớp):

| Số lớp / ảnh | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Số ảnh | 134 | 121 | 177 | 173 | 152 | 123 | 81 | 29 | 10 |

## 3. Số lượng box theo từng lớp

![Phân bố lớp](images/class_distribution.png)

| Lớp | Số box | Tỉ lệ box | Số ảnh chứa lớp | Tỉ lệ ảnh |
|---|---:|---:|---:|---:|
| person | 1 866 | 23,4% | 484 | 48,4% |
| ad sign | 1 641 | 20,6% | 375 | 37,5% |
| motorcycle | 1 622 | 20,4% | 550 | 55,0% |
| car | 884 | 11,1% | 486 | 48,6% |
| no helmet | 676 | 8,5% | 218 | 21,8% |
| license plate | 441 | 5,5% | 340 | 34,0% |
| helmet | 433 | 5,4% | 190 | 19,0% |
| truck | 267 | 3,4% | 226 | 22,6% |
| bus | 49 | 0,6% | 48 | 4,8% |
| bicycle | 49 | 0,6% | 38 | 3,8% |
| construction | 30 | 0,4% | 30 | 3,0% |
| weapon | 1 | 0,01% | 1 | 0,1% |
| smoke, fire | 0 | 0% | 0 | 0% |

- `person`, `ad sign`, `motorcycle` chiếm khoảng 64% số box.
- Mất cân bằng mạnh: `bus`, `bicycle`, `construction` rất ít, `weapon` chỉ 1 box, `smoke` và `fire` không có.
- `no helmet` (676) nhiều hơn `helmet` (433). Chỉ 87 ảnh có cả hai lớp.

## 4. Số box min / median / max trên mỗi ảnh

| Min | Median | Trung bình | P90 | P95 | Max |
|---:|---:|---:|---:|---:|---:|
| 0 | **5** | 7,96 | 17 | 24 | **118** |

![Box trên mỗi ảnh](images/boxes_per_image.png)

Phân bố lệch phải: một nửa số ảnh có từ 5 box trở xuống, nhưng đuôi dài tới 118 box. Ảnh đông nhất là `0354_cam-a5977392_20260925-103717.jpg`.

## 5. Phân nhóm ảnh

Danh sách từng ảnh kèm các chỉ số và nhóm được gán nằm trong [image_groups.csv](image_groups.csv) (1000 dòng), dùng để lọc ảnh theo nhóm.

### 5.1. Nhóm theo mật độ: ảnh đông / thưa (ưu tiên 1)

**Các chỉ số dùng để phân nhóm** (đều tính từ box, không dựa vào cảm nhận):

| Chỉ số | Cách tính |
|---|---|
| `n_box` | Tổng số box của ảnh |
| `n_overlap` | Số box của vật thể chính bị chồng lấn: trong các box thuộc `person`, `motorcycle`, `car`, `truck`, `bus`, `bicycle`, đếm box có IoU > 0,3 với ít nhất một box **cùng lớp** khác trong ảnh |

`n_overlap` đo mức che khuất giữa các vật thể cùng loại (người đứng sát nhau, xe máy xếp hàng). Một cặp box chồng nhau được tính là 2 box, nên `n_overlap` = 2 nghĩa là ảnh có ít nhất một cặp chồng lấn. Các lớp bộ phận (`helmet`, `no helmet`, `license plate`) và `ad sign` không tính vào `n_overlap`. Chúng nằm lồng trong `person`, `car` theo cấu trúc, nên không phản ánh mức đông. Chồng lấn khác lớp (ví dụ người ngồi trên xe máy) cũng bị loại vì đó là quan hệ bình thường.

**Về ngưỡng IoU:** với IoU > 0,5 chỉ 20 ảnh trên 1000 có box chồng lấn, quá ít để dùng làm tiêu chí. Với IoU > 0,3 có 81 ảnh, nên báo cáo dùng ngưỡng 0,3.

**Quy tắc** (áp dụng từ trên xuống, khớp quy tắc đầu tiên):

| Nhóm | Điều kiện |
|---|---|
| Rất đông | `n_box` ≥ 41 |
| Đông | `n_box` ≥ 16, hoặc (`n_box` ≥ 10 và `n_overlap` ≥ 2) |
| Vừa | `n_box` ≥ 6 |
| Thưa | `n_box` ≥ 1 |
| Trống | `n_box` = 0 |

Cơ sở của các ngưỡng:
- `n_box` = 16 gần P90 (P90 = 17) và 41 gần P98 (P95 = 24, P99 = 70). Riêng theo `n_box`, nhóm "đông" trở lên gồm khoảng 11,5% ảnh nhiều box nhất. Các ngưỡng 6, 10, 16 và 41 chọn theo phân bố của dữ liệu này, không có căn cứ nào ngoài đó.
- `n_overlap` ≥ 2 (có ít nhất một cặp chồng lấn) xảy ra ở 81 ảnh, tức P95 của chỉ số này là 2 và P99 là 4. Điều kiện kèm `n_box` ≥ 10 để ảnh ít box nhưng có một cặp chồng nhau không bị xếp là đông.
- Không có ảnh nào chỉ nhờ chồng lấn mà lên "Rất đông", vì mọi ảnh có `n_overlap` ≥ 5 đều đã có `n_box` ≥ 41. Nên quy tắc "Rất đông" chỉ dựa vào `n_box`.
- Vì ngưỡng chọn theo phân bố, khi thêm job mới có thể cần chỉnh lại.

![Quy tắc mật độ](images/density_rule.png)

| Nhóm | Số ảnh | Tỉ lệ ảnh | Số box | Tỉ lệ box | `n_box` trung vị | Độ phủ box trung vị |
|---|---:|---:|---:|---:|---:|---:|
| Trống | 134 | 13,4% | 0 | 0% | 0 | 0% |
| Thưa | 428 | 42,8% | 1 202 | 15,1% | 3 | 7,2% |
| Vừa | 309 | 30,9% | 2 912 | 36,6% | 9 | 10,7% |
| Đông | 106 | 10,6% | 2 223 | 27,9% | 19 | 15,9% |
| Rất đông | 23 | 2,3% | 1 622 | 20,4% | 69 | 32,6% |

"Độ phủ box" là phần diện tích ảnh bị ít nhất một box phủ lên (tính trên lưới 64×36), chỉ để tham khảo, không dùng để phân nhóm. Độ phủ tăng theo nhóm, nhưng thấp hơn nhiều so với `n_box` vì box thường nhỏ.

Điều kiện chồng lấn chuyển 14 ảnh từ "Vừa" sang "Đông" (nếu chỉ đếm `n_box` thì nhóm Đông có 92 ảnh). Ảnh "Đông" và "Rất đông" cộng lại là 129 ảnh (12,9%), chứa 48,3% số box.

![Nhóm mật độ](images/crowd_groups.png)

Ví dụ từng nhóm:

| Trống (0 box) | Thưa (4 box) |
|---|---|
| ![](images/crowd_empty.jpg) | ![](images/crowd_sparse.jpg) |

| Vừa (12 box, không chồng lấn) | Đông do `n_box` (19 box) |
|---|---|
| ![](images/crowd_medium.jpg) | ![](images/crowd_dense.jpg) |

Đông do chồng lấn: ảnh có 15 box (chưa tới 16) nhưng `n_box` ≥ 10 và `n_overlap` = 4, vì có hai cặp `person` chồng nhau (hai người ngồi chung một xe máy, hai lần). Các box đỏ là box bị chồng lấn, box xám là box còn lại.

![](images/crowd_dense_overlap.jpg)

Rất đông (118 box):

![](images/crowd_vdense.jpg)

### 5.2. Nhóm theo độ nét: mờ / nét (ưu tiên 1)

**Chỉ số:** phương sai của ảnh lọc Laplacian (`laplacian_var`), tính như sau:
1. Chuyển ảnh sang xám và thu nhỏ về 1440×810.
2. Áp bộ lọc Laplacian 4 hướng (4·tâm − 4 điểm lân cận) lên toàn ảnh.
3. Lấy phương sai của kết quả. Ảnh nhiều cạnh sắc cho giá trị cao, ảnh mờ cho giá trị thấp.

| Nhóm | Điều kiện | Số ảnh | Tỉ lệ |
|---|---|---:|---:|
| Mờ / thiếu chi tiết | `laplacian_var` < 140 | 110 | 11,0% |
| Trung bình | 140 ≤ `laplacian_var` < 700 | 380 | 38,0% |
| Nét | `laplacian_var` ≥ 700 | 510 | 51,0% |

Ngưỡng 140 xấp xỉ P11 và 700 xấp xỉ trung vị của 1000 ảnh. Hai ngưỡng này chọn theo phân bố và sau khi xem thử ảnh ở các mức, chưa kiểm chứng bằng nhãn "mờ" do người gán. Phần này mang tính cảm nhận nhiều hơn mật độ.

![Độ nét](images/sharpness.png)

**Hạn chế của chỉ số:** phương sai Laplacian đo lượng cạnh sắc trong ảnh, nên không phân biệt được mờ thật với cảnh vốn ít chi tiết. Xem 12 ảnh ngẫu nhiên trong nhóm mờ, có ba nguyên nhân lẫn nhau:
- Mờ do chuyển động: xe chạy nhanh bị nhòe, đèn xe làm chói.
- Ảnh tối (độ sáng trung bình < 60/255): 52 trên 110 ảnh trong nhóm mờ. Toàn bộ 1000 ảnh có 105 ảnh tối.
- Cảnh ít chi tiết: đường trống, ảnh hồng ngoại đen trắng. 58 trên 110 ảnh mờ không tối, gồm cả loại này.

Vì vậy nên coi nhóm "mờ" là ảnh nên được xem lại, không phải kết luận ảnh hỏng.

Ví dụ ảnh mờ / tối, có box:

| | |
|---|---|
| ![](images/blur_1.jpg) | ![](images/blur_2.jpg) |
| ![](images/blur_3.jpg) | |

Ví dụ ảnh độ nét trung bình (`laplacian_var` 342 và 364):

| | |
|---|---|
| ![](images/medium_sharp_1.jpg) | ![](images/medium_sharp_2.jpg) |

Ví dụ ảnh nét:

| | |
|---|---|
| ![](images/sharp_1.jpg) | ![](images/sharp_2.jpg) |

### 5.3. Kết hợp mật độ × độ nét

![Mật độ × độ nét](images/crowd_x_sharpness.png)

| | Trống | Thưa | Vừa | Đông | Rất đông | Tổng |
|---|---:|---:|---:|---:|---:|---:|
| Mờ (< 140) | 38 | 51 | 18 | 3 | 0 | 110 |
| Trung bình | 48 | 191 | 104 | 30 | 7 | 380 |
| Nét (≥ 700) | 48 | 186 | 187 | 73 | 16 | 510 |

- Ảnh mờ gần như không có ảnh đông (3 ảnh). 38 trên 110 ảnh mờ không có box, cần kiểm tra thủ công xem có sót không.
- Nhóm khó nhất để annotate và để mô hình nhận diện là ảnh đông / rất đông và nét (89 ảnh), vì vật thể nhỏ và chồng lấn.

## 6. Đặc điểm của các box

### 6.1. Kích thước

| Chỉ số | Giá trị |
|---|---|
| Chiều rộng / cao trung vị | 88 px / 124 px (trên ảnh 2880×1620) |
| Diện tích trung vị | 0,24% diện tích ảnh |
| Box có diện tích < 1% ảnh | 77,7% |
| Cạnh lớn nhất < 32 px | 2,9% |
| Cạnh lớn nhất < 64 px | 19,7% |
| Theo kiểu COCO: small / medium / large (tính trên ảnh gốc) | 5,0% / 40,9% / 54,2% |
| Box chạm mép ảnh (bị cắt) | 13,3% |

Kích thước theo lớp:

![Kích thước theo lớp](images/box_size_by_class.png)

| Lớp | w × h trung vị (px) | Tỉ lệ w/h | Cạnh lớn nhất < 32 px | Chạm mép ảnh |
|---|---|---:|---:|---:|
| person | 86 × 173 | 0,50 | 0,4% | 10,6% |
| ad sign | 78 × 132 | 0,61 | 0,8% | 12,9% |
| motorcycle | 113 × 142 | 0,80 | 0,6% | 14,1% |
| car | 289 × 239 | 1,36 | 0,6% | 25,0% |
| no helmet | 47 × 54 | 0,88 | 18,8% | 2,5% |
| license plate | 65 × 41 | 1,37 | 6,6% | 3,9% |
| helmet | 58 × 60 | 0,95 | 8,8% | 4,2% |
| truck | 514 × 407 | 1,15 | 0% | 40,1% |
| bus | 790 × 632 | 1,25 | 2,0% | 46,9% |
| bicycle | 104 × 130 | 0,83 | 0% | 4,1% |
| construction | 580 × 424 | 1,12 | 0% | 46,7% |
| weapon | 14 × 25 | 0,56 | 100% | 0% |

- Hai nhóm kích thước rõ rệt: vật thể lớn (`truck`, `bus`, `construction`, `car`) và vật thể nhỏ (`helmet`, `no helmet`, `license plate`).
- `no helmet` nhỏ nhất trong các lớp có nhiều mẫu (trung vị 47×54 px) và có 18,8% box dưới 32 px, nên đây là lớp dễ sai nhất.
- `truck`, `bus`, `construction` bị cắt ở mép ảnh trong 40–47% số box.

### 6.2. Vị trí trong khung hình

![Heatmap tâm box](images/center_heatmap.png)

Tâm box tập trung ở nửa trên khung hình (y < 0,5, nhiều nhất khoảng 0,05–0,4), tức vùng xa của cảnh. Nửa dưới gần như không có box.

### 6.3. Quan hệ giữa các box

- Box lồng nhau theo cấu trúc: `no helmet` nằm trong `person` (728 cặp), `helmet` trong `person` (436 cặp), `license plate` trong `car` (255 cặp), `license plate` trong `motorcycle` (117 cặp), `motorcycle` và `person` chồng lên nhau (176 cặp). Mô hình và phép tăng cường dữ liệu cần xử lý trường hợp chồng lấn này.
- Cặp lớp hay xuất hiện cùng nhau trong một ảnh: `motorcycle`–`person` (420 ảnh), `car`–`motorcycle` (315), `car`–`person` (254), `ad sign`–`motorcycle` (252), `car`–`license plate` (252).
- Box trùng lặp cùng lớp (IoU > 0,7): chỉ 1 cặp, thuộc lớp `ad sign`.

## 7. Lưu ý chất lượng

- Toàn bộ 7 959 box chưa được review.
- 134 ảnh trống (13,4%). 38 trong số đó cũng thuộc nhóm mờ, cần kiểm tra thủ công xem có sót đối tượng không.
- Nhiều lớp thiếu mẫu (`weapon`, `construction`, `bicycle`, `bus`) và `smoke`, `fire` chưa có mẫu nào.
- Lớp `ad sign` chiếm 20,6% số box, nên kiểm tra có đúng quy ước gán nhãn của task không.
- Tất cả ảnh chụp trong một ngày (2026-09-25), nên dữ liệu không đa dạng về thời gian.

## 8. Cách tái tạo

Số liệu lấy từ bảng `task`, `jobs`, `images`, `boxes` (PostgreSQL, `job_id = 737`). Hình vẽ bằng matplotlib và Pillow từ `box_points`. Độ nét tính từ ảnh gốc như mô tả ở mục 5.2.
