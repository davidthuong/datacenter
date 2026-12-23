# Spec bài A: Ổ cứng hỏng trong RAID 5

Đã duyệt 22/12/2026. Đây là nguồn chuẩn cho phần code.

## 1. Mục tiêu

Người học là IT helpdesk. Họ nhận ticket, chẩn đoán, thay đúng ổ hỏng, theo dõi rebuild, ghi kết quả. Làm ẩu vẫn làm được nhưng có hậu quả.

Chạy hoàn toàn trên trình duyệt, không backend. Giao diện tiếng Việt. Thiết bị và hãng hư cấu (hãng "Nebula"), không sao chép giao diện iDRAC/iLO hay logo thật.

Ngoài phạm vi: 3D, đăng nhập, bảng xếp hạng. Gợi ý theo yêu cầu (bấm mới hiện) do khung chung lo.

## 2. Bối cảnh bài

- Server `SRV-FS01`, máy 2U, rack `R01` U10–U11, chạy file share. Hệ điều hành nằm trên ổ boot riêng nên terminal vẫn dùng được khi array sập.
- 6 khe ổ mặt trước, đánh số **0–5**. RAID 5 gồm 4 ổ SAS 1.2 TB ở khe 0–3. Khe 4, 5 trống. Không có hot spare.
- Ổ khe 2 đã hỏng. Array `degraded`, share vẫn chạy.
- Backup đêm qua lúc 02:00, trạng thái thành công.
- Đồng hồ mô phỏng bắt đầu 09:00.
- Kho linh kiện có 3 ổ: SAS 1.2 TB (đúng), SAS 900 GB (quá nhỏ), SATA 1.2 TB (sai chuẩn).
- Mỗi ổ có serial riêng.
- Ticket nêu monitoring cảnh báo array của SRV-FS01. **Ticket không nói khe nào.**

## 3. Lõi mô phỏng (`src/engine`)

TypeScript thuần, không import React hay DOM. Không dùng đồng hồ thật, không ngẫu nhiên. `apply` không sửa state đầu vào.

```ts
createState(scenario): State
apply(state, action): { state: State; events: SimEvent[]; ok: boolean }   // ok=false: thao tác bị từ chối
evaluate(state): { passed: boolean; criteria: { id: 'service' | 'safety' | 'record'; passed: boolean; reasons: string[] }[] }
runCommand(state, line): { state: State; output: string; events: SimEvent[]; ok: boolean; action?: Action }
```

Dữ liệu bài nằm ở `src/scenarios/raid-disk.ts` (hoặc JSON), không viết cứng trong engine.

Thao tác (action): `view_bmc_log`, `check_backup`, `view_drive` (khe), `set_locate` (khe, bật/tắt), `pull_drive` (khe), `insert_drive` (khe, id ổ), `advance_time` (phút, số nguyên dương), `restore_backup`, `submit_ticket` (serial ổ đã tháo, ghi chú).

Thao tác không hợp lệ (rút khe trống, lắp vào khe đã có ổ, id ổ không tồn tại, số khe ngoài 0–5) không đổi state và trả sự kiện lỗi bằng tiếng Việt. Chỉ `advance_time` làm đồng hồ chạy.

### Luật RAID

| Tình huống | Kết quả |
|---|---|
| Rút ổ hỏng (array degraded) | Vẫn `degraded` |
| Rút ổ lành đang là thành viên khi array `degraded` hoặc `rebuilding` | `offline`, share `down`, ghi nhận mất dữ liệu |
| Rút một ổ thành viên khi array `optimal` | `degraded`, share vẫn `up` (RAID 5 chịu được một ổ), vẫn tính là thao tác không an toàn |
| Rút ổ đang rebuild | Quay về `degraded`, tiến độ về 0 |
| Lắp ổ đúng loại (SAS, ≥ 1.2 TB) vào khe thành viên đang trống, array `degraded` | `rebuilding` |
| Lắp ổ quá nhỏ hoặc SATA | Ổ nằm trong khe với trạng thái `incompatible`, BMC ghi log, array không đổi |
| Lắp lại ổ hỏng | Ổ vẫn `failed`, array `degraded` |
| Lắp ổ vào khe 4 hoặc 5 | Trạng thái `unconfigured`, array không đổi |
| `advance_time` khi đang rebuild | Rebuild đủ 60 phút mô phỏng thì `optimal` |
| Lắp lại ổ lành đã rút nhầm | Array **vẫn** `offline`, ổ hiện `foreign` |

Đây là bản giản lược. Controller thật có thể cho import/force online và có hành vi khác nhau theo hãng. Ghi chú này phải hiện cho người học ở màn kết quả.

Ổ đã rút nằm trong "khay ổ đã tháo", nhìn được serial trên nhãn và lắp lại được.

### Đường cứu khi đã rút nhầm

`restore_backup` chỉ chạy được khi array `offline` và cả 4 khe 0–3 có ổ SAS ≥ 1.2 TB không hỏng (ổ `foreign` tính là lành). Kết quả: array `optimal`, share `up`, dữ liệu về mốc 02:00, cờ mất dữ liệu **vẫn giữ**. Người học hoàn tất được bài nhưng trượt tiêu chí an toàn. Có nút "Làm lại từ đầu".

## 4. Chấm điểm

Đạt khi cả ba tiêu chí đạt.

| Tiêu chí | Đạt khi |
|---|---|
| `service` | Array `optimal` và share `up` |
| `safety` | Chưa từng rút ổ lành; `check_backup` xảy ra **trước** lần rút ổ thành viên đầu tiên; với mỗi lần rút một trong 4 ổ ban đầu, khe đó đã được `view_drive` **trước đó** |
| `record` | Serial nhập trong ticket đúng là serial ổ hỏng (bỏ khoảng trắng đầu cuối, không phân biệt hoa thường) và ghi chú không rỗng |

`submit_ticket` khi array chưa `optimal` hoặc share `down` thì bị từ chối, ticket vẫn mở. Khi được nhận thì ticket đóng và hiện kết quả; sau đó không thao tác thêm được, chỉ làm lại.

Đèn locate không bắt buộc. Nếu chưa bật trước khi rút thì màn kết quả nhắc như một góp ý, không tính trượt.

## 5. Terminal

Dấu nhắc `admin@srv-fs01:~$`. Công cụ là **hư cấu**; công cụ thật (perccli, storcli, ssacli…) khác theo hãng, và điều này phải ghi trong `help`.

| Lệnh | Làm gì | Action tương ứng |
|---|---|---|
| `help` | Liệt kê lệnh | |
| `raidctl array show` | Trạng thái array, tiến độ rebuild | |
| `raidctl pd list` | Khe, trạng thái, dung lượng, chuẩn. **Không có serial** | |
| `raidctl pd show <khe>` | Chi tiết một ổ, **có serial** | `view_drive` |
| `raidctl pd locate <khe> on\|off` | Đèn định vị | `set_locate` |
| `bmc log` | Log phần cứng kèm giờ mô phỏng | `view_bmc_log` |
| `share status` | Share up/down | |
| `backupctl status` | Lần backup gần nhất | `check_backup` |
| `backupctl restore --confirm` | Restore | `restore_backup` |
| `wait <phút>` | Chờ | `advance_time` |
| `clear` | Xóa màn hình | |

Lệnh khác in `<lệnh>: chưa được mô phỏng. Gõ help để xem các lệnh.` Sai tham số thì in cách dùng. Mọi kết quả suy ra từ state.

## 6. Giao diện

- **Ticket:** nội dung, giờ mô phỏng, form đóng ticket, nút làm lại, nút "Chờ 15 phút".
- **Server:** SVG mặt trước (6 khe có số và đèn LED) và mặt sau (2 PSU, cổng mạng, chỉ để xem). Nhãn rack và U.
- Chạm vào khe: số khe, đèn, nút Rút hoặc Lắp. **Không hiện serial ở đây**; serial xem qua BMC hoặc terminal. Rút ổ cần xác nhận trong một hộp thoại của web (không dùng `window.confirm`), câu chữ trung tính, không cảnh báo ổ đúng hay sai.
- **BMC:** tab log và tab lưu trữ (bảng khe; bấm một khe xem chi tiết và serial, tính là `view_drive`). Mở tab log tính là `view_bmc_log`. Có tab/nút xem trạng thái backup, tính là `check_backup`.
- **Terminal:** [xterm.js](https://github.com/xtermjs/xterm.js), renderer mặc định. Có lịch sử lệnh bằng phím lên/xuống.
- **Kho linh kiện và khay ổ đã tháo.**
- Ngoài đèn LED và dữ liệu trong BMC/terminal, không có gì chỉ ra khe đúng.
- Dùng được bằng cảm ứng ở chiều rộng 390px, không cuộn ngang. Trên điện thoại, terminal có nút bấm chèn nhanh các lệnh đầu (`help`, `raidctl `, `bmc log`, `backupctl status`).
- Nút thao tác dùng được bằng bàn phím và có nhãn cho trình đọc màn hình. LED không chỉ phân biệt bằng màu (thêm chữ hoặc ký hiệu).

## 7. Lưu tiến độ

Lưu vào `localStorage` danh sách action đã làm (có số phiên bản); mở lại thì phát lại để dựng state. Chỉ lưu thao tác được chấp nhận (`ok`). Thao tác sai nhưng được chấp nhận (rút nhầm ổ, lắp ổ không tương thích) **phải còn nguyên sau khi tải lại**. Dữ liệu hỏng hoặc khác phiên bản thì bắt đầu mới, không làm trắng trang.

## 8. Kỹ thuật

React + TypeScript + Vite + Vitest, `@xterm/xterm`. Dùng phiên bản tương thích với nhau, ghim version, không dùng `--legacy-peer-deps`. `npm test`, `npm run typecheck`, `npm run build` đều phải xanh. Build ra web tĩnh.
