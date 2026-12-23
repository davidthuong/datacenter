# Bài E: Bảo trì nóng, thay nguồn và ổ đĩa

Nguồn chuẩn cho phần code của bài E. Bài E đứng riêng: bài A, B, C, D giữ nguyên hành vi, chấm điểm và tiến độ đã lưu. Bài A dạy chẩn đoán RAID trên giao diện phẳng; bài E dạy thao tác tay trên rack 3D, nên dùng cùng bộ lệnh hư cấu và cùng luật RAID 5 với bài A (trừ những chỗ ghi ở đây).

## Tình huống
Phiếu `INC-2026-0217`: giám sát báo `SRV-DB01` (Nebula N2, 2U, rack R01 U5–U6, đang phục vụ người dùng) mất dự phòng nguồn và mảng đĩa bị degraded. Thay linh kiện hỏng khi máy vẫn chạy, rồi đóng phiếu. Phiếu không nói khay nào.

## Trạng thái ban đầu
- Server bật. PSU1 tốt (dây vào PDU A ổ 2). PSU2 hỏng, dây vẫn cắm PDU B ổ 2, đèn PSU2 hổ phách.
- 12 khay ổ (0–11), 2 hàng × 6. Khay 0–7 có ổ SAS 1.2 TB trong một volume RAID 5. Khay 8–11 có nắp che, không thao tác được.
- Ổ khay 5 hỏng (đèn hổ phách). Volume `degraded`, dữ liệu còn đọc được.
- Bàn linh kiện cạnh rack: nguồn `NB-PS750` (750 W, đúng), nguồn `NB-PS500` (500 W, sai), ổ SAS 1.2 TB trong caddy (đúng), ổ SAS 900 GB trong caddy (sai, quá nhỏ). Có khay đựng linh kiện hỏng (đang trống).
- Mỗi linh kiện có id riêng, tách khỏi vị trí: `psu-a` (đang ở khoang PSU1), `psu-old` (PSU hỏng), `psu-750`, `psu-500`, `drive-0` … `drive-7` (`drive-5` là ổ hỏng), `drive-new`, `drive-small`. Vị trí một linh kiện: khoang PSU, khay ổ, trên tay, trên bàn, trong khay hỏng.

## Lệnh trên terminal
Phiên SSH vào server, dấu nhắc `admin@srv-db01:~$`. Công cụ là hư cấu (giống bài A), `help` phải nói rõ công cụ thật (perccli, storcli, ssacli, ipmitool…) khác theo hãng.

| Lệnh | Kết quả |
|---|---|
| `help`, `clear` | |
| `bmc psu` | Trạng thái PSU1, PSU2, dự phòng |
| `bmc log` | Nhật ký phần cứng: PSU2 hỏng, ổ khay 5 hỏng, thêm các sự kiện do thao tác |
| `raidctl array show` | Volume RAID 5, trạng thái, % rebuild |
| `raidctl pd list` | Từng khay: trạng thái, dung lượng |
| `raidctl pd show <khe>` | Một ổ |
| `raidctl pd locate <khe> on\|off` | Đèn định vị khay 0–7 |
| `wait <phút>` | Thời gian mô phỏng trôi; rebuild đủ 60 phút thì xong |

Giao diện có nút "Chờ 15 phút" làm cùng việc với `wait 15`. Không dùng đồng hồ thật, không ngẫu nhiên.

Khi server mất điện: mọi lệnh trả "mất kết nối", nút chờ bị từ chối, tiến độ rebuild giữ nguyên và tạm dừng.

## Thao tác tay
Tay chỉ cầm một linh kiện một lúc. Dây nguồn không tính: rút ra thì dây treo ngay cạnh khoang PSU của nó.

- Tay trống: bấm linh kiện trên bàn hoặc trong khay hỏng để cầm lên.
- Đang cầm: bấm bàn hoặc khay hỏng để đặt xuống; bấm khoang/khay trống đúng loại để lắp.

### PSU
Tháo theo thứ tự: rút dây → gạt lẫy → kéo PSU ra. Lắp: đẩy PSU vào khoang trống (lẫy tự khóa) → cắm dây. Sai thứ tự thì bị từ chối kèm lời giải thích, không phải sự cố.

- Nguồn cấp được điện khi: nằm trong khoang, loại 750 W, không hỏng, dây đang cắm. Nguồn 500 W báo `Configuration error` và KHÔNG gánh tải. PSU hỏng không gánh tải.
- Không còn nguồn nào cấp được điện → server mất điện: sự cố nghiêm trọng. Có lại nguồn thì server chạy lại, sự cố vẫn ghi.
- Lắp 500 W hoặc lắp lại PSU hỏng: kéo ra thay được, không tính sự cố.

### Ổ đĩa
Tháo theo thứ tự: bấm nút mở tay kéo → kéo caddy. Lắp: đẩy caddy vào khay trống (tay kéo tự đóng).

| Tình huống | Kết quả |
|---|---|
| Rút ổ hỏng | Vẫn `degraded` |
| Rút ổ lành thành viên khi `degraded`, hoặc rút thành viên KHÁC khi đang `rebuilding` | `offline`, mất dữ liệu: sự cố nghiêm trọng, cắm lại không cứu được (người học làm lại bài) |
| Rút một thành viên lành khi `optimal` | `degraded`; ghi thao tác không an toàn |
| Rút chính ổ đang được rebuild | Về `degraded`, tiến độ 0; không mất dữ liệu |
| Lắp ổ SAS ≥ 1.2 TB không hỏng (kể cả ổ lành vừa rút khi `optimal`) vào khay thành viên trống, `degraded` | `rebuilding` từ 0% |
| Lắp ổ 900 GB | Ổ nằm trong khay, trạng thái `incompatible`, array không đổi |
| Lắp lại ổ hỏng | Vẫn `failed`, `degraded` |
| Array đã `offline` | Mọi ổ lắp lại đều hiện `foreign`, array vẫn `offline` |

Rút ổ hỏng khi chưa bật đèn định vị khay đó: được, ghi cảnh báo, trượt tiêu chí 3.

## Đóng phiếu
Ghi chú phải nêu linh kiện đã thay: PSU2 và khay 5. So không phân biệt hoa thường, chuẩn hóa Unicode NFC. Chấp nhận `PSU2`, `PSU 2`; khay: `khay`, `ổ`, `bay`, `slot` hoặc `s` rồi số 5 (`ổ 50` không được tính là `ổ 5`). Đóng phiếu lúc nào cũng được, sau đó không thao tác thêm. Màn kết quả chấm:

1. Đã chạy `bmc psu` và `raidctl pd list` (hoặc `pd show 5`) trước khi rút linh kiện đầu tiên.
2. Khoang PSU2 có nguồn 750 W, dây đã cắm, BMC báo dự phòng đầy đủ.
3. Đèn định vị khay 5 đang bật lúc rút ổ hỏng.
4. Khay 5 có ổ SAS 1.2 TB lành, volume `optimal`.
5. Mọi đèn định vị đã tắt.
6. PSU hỏng và ổ hỏng nằm trong khay linh kiện hỏng.
7. Không có sự cố (mất điện, mất dữ liệu) và không rút thành viên lành.
8. Ghi chú phiếu đúng.

Màn kết quả nhắc đây là bản giản lược: controller và server thật có hành vi khác nhau theo hãng.

## Gợi ý
Ba mức, theo trạng thái hiện tại (việc nguồn, việc ổ, chờ rebuild, đóng phiếu), như các bài trước.

## Giao diện
- Toàn màn hình như bài C, có nút Thu nhỏ, ngăn trượt (phiếu, gợi ý, terminal, đóng phiếu).
- Cảnh 3D riêng: một đoạn rack có `SRV-DB01` nhìn rõ mặt trước (12 khay, đèn từng khay, đèn nguồn máy) và mặt sau (2 PSU có tay cầm, lẫy, đèn, dây nguồn), bàn linh kiện có nhãn chữ trên từng món, khay linh kiện hỏng.
- Nút góc nhìn: Mặt trước, Mặt sau, Bàn linh kiện, Toàn cảnh; kéo để xoay, lăn/chụm để zoom.
- Món đang cầm hiện trong tay trước camera và ghi ở thanh trạng thái.
- Đèn định vị nhấp nháy nhìn thấy rõ từ mặt trước.
