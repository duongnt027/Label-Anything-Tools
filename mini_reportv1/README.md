# Báo cáo tăng cường dữ liệu — 5 lớp phương tiện cho `easies_v1`

Báo cáo này nối tiếp [báo cáo dataset `easies_v1`](../report/README.md) (job #1, task #43). Bộ đó có 1 000 ảnh và 7 959 box. Trong đó các lớp phương tiện `bus`, `bicycle`, `truck` rất ít mẫu. Bộ nhãn mới bổ sung box cho 5 lớp phương tiện, lấy từ dataset công khai BMD-45 sau khi gộp nhãn.

## 1. Tóm tắt

![Tổng quan dữ liệu tăng cường](images/overview_augmented.png)

| Mục | Giá trị |
|---|---|
| Lớp được tăng cường | `car`, `motorcycle`, `bus`, `truck`, `bicycle` |
| Số box thêm vào | **367 091** |
| Box của 5 lớp | 2 871 → **369 962** (×129) |
| Số ảnh thêm vào | **31 684** (ảnh BMD-45, 1920×1080) |
| Ảnh toàn bộ dataset | 1 000 → **32 684** |
| Box toàn bộ dataset | 7 959 → **375 050** |
| Box / ảnh của phần thêm (trung bình) | 11,6 (`easies_v1`: 7,96) |
| Lớp tăng nhiều nhất | `bus` ×510 (49 → 25 010) |
| Lớp tăng ít nhất | `truck` ×49 (267 → 13 068) |
| Các lớp khác | Không đổi: `person`, `ad sign`, `helmet`, `no helmet`, `license plate`, `construction`, `weapon` |

Kết luận chính:
- **Mỗi lớp hiếm giờ đều có hàng nghìn box.** Lớp ít nhất là `bicycle` với 6 106 box, trước đây chỉ có 49.
- **Mất cân bằng giữa 5 lớp gần như giữ nguyên.** Trước đây lớp lớn nhất gấp 33 lần lớp nhỏ nhất (`motorcycle` so với `bus`/`bicycle`), giờ là 27 lần (`car` so với `bicycle`). Tỉ lệ `truck` còn giảm từ 9,3% xuống 3,5%.
- **Các lớp khác trở nên rất hiếm so với toàn bộ dataset.** Ví dụ `person` giảm từ 23,4% xuống 0,5% tổng số box. Ảnh BMD-45 không có nhãn người, mũ bảo hiểm hay biển số, nên những vật này trong ảnh mới sẽ bị coi là nền (xem mục 6).

## 2. Nguồn và cách gộp nhãn

**Nguồn:** BMD-45 (Bengaluru Mobility Dataset, IISc, giấy phép CC BY 4.0). Ảnh lấy từ camera giao thông ở Bengaluru, Ấn Độ, độ phân giải 1920×1080, có 13 lớp xe chi tiết.

**Bảng gộp nhãn** BMD-45 → 5 lớp:

| Lớp mới | Lớp gốc BMD-45 |
|---|---|
| `car` | Hatchback, Sedan, SUV, MUV, Van, LCV (xe tải nhẹ, pickup), Three-wheeler (xe 3 bánh, tuk-tuk) |
| `bus` | Bus, Mini-bus, Tempo-traveller (xe khách 12–17 chỗ) |
| `truck` | Truck |
| `motorcycle` | Two-wheeler |
| `bicycle` | Bicycle |

Id lớp theo `gts_classes.txt`: `car` = 1, `bus` = 2, `truck` = 3, `motorcycle` = 4, `bicycle` = 11.

**Phạm vi:** số box của `bus`, `truck`, `bicycle` trong bộ mới bằng khoảng 1,285 lần số đếm trên bản BMD-45 có ở máy local (`_annotations.coco.json`, 35 792 ảnh). Hệ số này đúng bằng 45 986 / 35 792. Nghĩa là bộ mới lấy từ toàn bộ 45 986 ảnh của BMD-45 và giữ đủ box của ba lớp này.

Bộ mới có **31 684 ảnh**, tức khoảng 14 300 ảnh BMD-45 (31%) đã bị bỏ. `car` và `motorcycle` cũng thấp hơn mức của toàn bộ BMD-45 (khoảng 216 nghìn và 220 nghìn box). Vì `bus`, `truck`, `bicycle` không mất box nào, ảnh bị bỏ có lẽ là ảnh chỉ chứa `car` và `motorcycle`. **Cách chọn ảnh này là suy luận từ số liệu, cần xác nhận với script tạo dữ liệu.**

## 3. Số box trước và sau tăng cường

![Số box theo lớp](images/class_counts.png)

| Lớp | Trước (`easies_v1`) | Thêm (BMD-45) | Sau | Hệ số |
|---|---:|---:|---:|---:|
| `car` | 884 | 163 782 | 164 666 | ×186 |
| `motorcycle` | 1 622 | 159 490 | 161 112 | ×99 |
| `bus` | 49 | 24 961 | 25 010 | ×510 |
| `truck` | 267 | 12 801 | 13 068 | ×49 |
| `bicycle` | 49 | 6 057 | 6 106 | ×125 |
| **Tổng 5 lớp** | **2 871** | **367 091** | **369 962** | ×129 |

Bộ mới chiếm 99,2% box của 5 lớp. Dữ liệu gốc `easies_v1` gần như không còn ảnh hưởng tới phân bố.

### Bảng phân bố đầy đủ 14 lớp sau tăng cường

Bảng này thay cho bảng ở mục 3 của báo cáo cũ, nhưng không có cột số ảnh chứa từng lớp, vì mới có tổng số ảnh của bộ mới (31 684).

![Phân bố lớp sau tăng cường](images/class_distribution_after.png)

| Lớp | Box trước | Tỉ lệ trước | Box thêm | Box sau | Tỉ lệ sau |
|---|---:|---:|---:|---:|---:|
| `car` | 884 | 11,1% | 163 782 | **164 666** | 43,9% |
| `motorcycle` | 1 622 | 20,4% | 159 490 | **161 112** | 43,0% |
| `bus` | 49 | 0,6% | 24 961 | **25 010** | 6,7% |
| `truck` | 267 | 3,4% | 12 801 | **13 068** | 3,5% |
| `bicycle` | 49 | 0,6% | 6 057 | **6 106** | 1,6% |
| `person` | 1 866 | 23,4% | 0 | 1 866 | 0,50% |
| `ad sign` | 1 641 | 20,6% | 0 | 1 641 | 0,44% |
| `no helmet` | 676 | 8,5% | 0 | 676 | 0,18% |
| `license plate` | 441 | 5,5% | 0 | 441 | 0,12% |
| `helmet` | 433 | 5,4% | 0 | 433 | 0,12% |
| `construction` | 30 | 0,4% | 0 | 30 | 0,008% |
| `weapon` | 1 | 0,01% | 0 | 1 | 0,0003% |
| `smoke`, `fire` | 0 | 0% | 0 | 0 | 0% |
| **Tổng** | **7 959** | 100% | **367 091** | **375 050** | 100% |

- Trước khi tăng cường, `person` là lớp đông nhất. Giờ nó đứng thứ 6, sau cả 5 lớp phương tiện.
- `car` và `motorcycle` chiếm 86,9% toàn bộ box.
- 7 lớp không được tăng cường cộng lại chỉ còn 1,4% số box.

## 4. Cơ cấu lớp sau tăng cường

![Cơ cấu 5 lớp](images/class_share.png)

| Lớp | Tỉ lệ trước | Tỉ lệ sau | Thay đổi |
|---|---:|---:|---:|
| `car` | 30,8% | 44,5% | +13,7 điểm |
| `motorcycle` | 56,5% | 43,5% | −13,0 điểm |
| `bus` | 1,7% | 6,8% | +5,1 điểm |
| `truck` | 9,3% | 3,5% | −5,8 điểm |
| `bicycle` | 1,7% | 1,7% | 0 |

- Chỉ `bus` được cải thiện rõ về tỉ lệ.
- `truck` được thêm ít nhất, nên tỉ lệ giảm còn khoảng 1/3. Trước đây nó là lớp xe lớn đông thứ ba, giờ đứng sau `bus`.
- `bicycle` tăng về số lượng nhưng tỉ lệ không đổi. Nếu cần cân bằng hơn, phải oversample hoặc dùng trọng số lớp.

## 5. Khác biệt giữa hai nguồn

### 5.1. Định nghĩa lớp `car` rộng hơn

Trên bản BMD-45 local, thành phần của lớp `car` sau khi gộp là:

| Lớp gốc | Tỉ lệ trong `car` |
|---|---:|
| Three-wheeler (tuk-tuk) | 39,3% |
| Hatchback | 20,9% |
| Sedan | 11,9% |
| LCV | 10,8% |
| SUV | 9,3% |
| MUV | 5,4% |
| Van | 2,4% |

Gần 40% box `car` mới là xe 3 bánh, và khoảng 11% là xe tải nhẹ. Hai loại này trông khác xe con trong `easies_v1`. Tương tự, khoảng 28% box `bus` là Mini-bus hoặc Tempo-traveller.

### 5.2. Kích thước và vị trí box

Kích thước dưới đây là trung vị, tính theo tỉ lệ so với chiều rộng / chiều cao ảnh (vì hai nguồn khác độ phân giải). Cột BMD-45 tính trên bản local 35 792 ảnh.

| Lớp | `easies_v1` w × h | BMD-45 w × h | `easies_v1` chạm mép | BMD-45 chạm mép |
|---|---|---|---:|---:|
| `car` | 0,100 × 0,148 | 0,078 × 0,129 | 25,0% | 12,3% |
| `motorcycle` | 0,039 × 0,088 | 0,045 × 0,115 | 14,1% | 7,6% |
| `bus` | 0,274 × 0,390 | 0,122 × 0,173 | 46,9% | 27,2% |
| `truck` | 0,178 × 0,251 | 0,131 × 0,202 | 40,1% | 27,3% |
| `bicycle` | 0,036 × 0,080 | 0,054 × 0,162 | 4,1% | 8,9% |

- Trong BMD-45, `bus` và `truck` nhỏ hơn nhiều (chiều rộng chỉ khoảng 1/2 với `bus`) và ít bị cắt ở mép. Trong `easies_v1`, `bus` và `truck` thường to và sát camera.
- `motorcycle` và `bicycle` trong BMD-45 cao hơn, có thể vì box gồm cả người lái. Cần kiểm tra quy ước này có giống `easies_v1` không.
- Tâm box ở BMD-45 cũng tập trung ở nửa trên khung hình (trung vị y từ 0,24 đến 0,37), giống `easies_v1`.
- Mật độ: ảnh BMD-45 có trung vị 9 box phương tiện mỗi ảnh (P90 = 20, tối đa 65). `easies_v1` có trung vị 5 box mỗi ảnh, tính trên mọi lớp.

### 5.3. Bối cảnh

| | `easies_v1` | BMD-45 |
|---|---|---|
| Độ phân giải | 2880×1620 | 1920×1080 (cùng tỉ lệ 16:9) |
| Địa điểm | 76 camera nội bộ | Camera giao thông Bengaluru, Ấn Độ |
| Thời gian | Một ngày (2026-09-25) | Nhiều camera và thời điểm |
| Lớp có nhãn | 14 lớp, gồm người, mũ, biển số | Chỉ phương tiện |

## 6. Rủi ro và đề xuất

1. **Nhãn bị thiếu ở các lớp không tăng cường (rủi ro lớn nhất).** Ảnh BMD-45 có nhiều người lái xe máy, mũ bảo hiểm, biển số và biển quảng cáo, nhưng không có box cho chúng. Nếu train chung 14 lớp, mô hình sẽ học rằng những vật này là nền. Lỗi này sẽ làm giảm recall của `person`, `helmet`, `no helmet`, `license plate`, `ad sign`. Đề xuất, chọn một trong ba:
   - Bỏ qua loss của các lớp này trên ảnh BMD-45.
   - Chạy autolabel để bổ sung các lớp này cho ảnh BMD-45 trước khi train.
   - Train riêng một mô hình 5 lớp phương tiện.
2. **Lệch miền.** Tuk-tuk chiếm 39% `car`, và bối cảnh giao thông Ấn Độ khác dữ liệu nội bộ. Nên đánh giá trên một tập test chỉ gồm ảnh `easies_v1`. Có thể cân nhắc tách xe 3 bánh ra khỏi `car`, hoặc giảm tỉ lệ của nó.
3. **Vẫn mất cân bằng.** `bicycle` chỉ chiếm 1,7% và `truck` 3,5% của 5 lớp. Nên dùng oversample theo ảnh hoặc trọng số lớp.
4. **Dữ liệu cũ bị lấn át.** `easies_v1` chỉ còn 0,8% box của 5 lớp. Khi train nên lấy mẫu sao cho ảnh nội bộ xuất hiện đủ thường xuyên.
5. **Cần xác nhận lại.** Cách chọn 31 684 ảnh từ BMD-45 (xem mục 2) và số ảnh chứa từng lớp chưa có trong báo cáo này.

## 7. Nguồn số liệu

- Số box sau tăng cường theo từng lớp: số do người tạo bộ dữ liệu cung cấp (`{1: 163782, 2: 24961, 3: 12801, 4: 159490, 11: 6057}`).
- Số liệu `easies_v1`: từ [báo cáo cũ](../report/README.md), mục 3 và 6.1. Kích thước được đổi từ pixel sang tỉ lệ bằng cách chia cho 2880 và 1620.
- Thành phần lớp, kích thước và mật độ của BMD-45: tính từ `autolabel/benchmark/_annotations.coco.json` (35 792 ảnh, 373 132 box) theo bảng gộp nhãn ở mục 2.
- Biểu đồ vẽ bằng matplotlib.
