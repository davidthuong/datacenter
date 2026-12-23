# Bài D: Lắp một đợt 4 server

Nguồn chuẩn cho phần code của bài D. Bài C (SPEC-BAI-C.md) giữ nguyên hành vi, chấm điểm và tiến độ đã lưu.

## Tình huống
Phiếu thay đổi `CHG-2026-0142`: lắp một đợt bốn server mới vào rack R01, nối đúng bảng, bật máy, kiểm tra thông mạng, dán nhãn, đóng phiếu.

## Trạng thái ban đầu
Đúng trạng thái bài C sau khi làm xong: SRV-APP02 đã lắp ở U14–U15, vặn tai, cắm đủ bốn dây, bật nguồn, có IP, có nhãn. Bốn server mới còn trên giá nhận hàng, tắt, chưa có dây, chưa có cage nut và ray cho chúng.

## Bốn server mới (hãng Nebula hư cấu)

| id | Tên | Cỡ | Nặng | Lắp ở | PSU1 → PDU A | PSU2 → PDU B | BMC → SW-MGMT | NIC1 → SW-CORE | IP BMC | IP dữ liệu |
|---|---|---|---|---|---|---|---|---|---|---|
| srv-bak01 | SRV-BACKUP01 · lưu trữ backup | 4U | 38 kg | U16–U19 | 9 | 9 | 15 | 12 | 10.20.99.51 | 10.20.30.51 |
| srv-app03 | SRV-APP03 · ứng dụng | 2U | 24 kg | U7–U8 | 10 | 10 | 16 | 13 | 10.20.99.43 | 10.20.30.43 |
| srv-web01 | SRV-WEB01 · web | 1U | 14 kg | U12 | 11 | 11 | 17 | 14 | 10.20.99.61 | 10.20.30.61 |
| srv-web02 | SRV-WEB02 · web | 1U | 14 kg | U13 | 12 | 12 | 18 | 15 | 10.20.99.62 | 10.20.30.62 |

IP đã đặt sẵn từ nhà máy theo phiếu; người học không phải cấu hình, chỉ kiểm tra bằng `ping`.

Cổng thêm cho bài D: SW-MGMT 15, 16, 17, 18 (VLAN 99) và 19 (VLAN 99, shutdown); SW-CORE 12, 13, 14, 15 (VLAN 30) và 16 (VLAN 20). Cổng của bài C giữ nguyên.

## Luật
- Làm theo thứ tự nào cũng được, được làm dở nhiều máy cùng lúc. Tay chỉ cầm một thiết bị một lúc.
- Ray bắt ở U dưới cùng của máy: cage nut lỗ 1 và 3 của U đó trên bốn trụ. Tai vặn vào cage nut lỗ 2 của U TRÊN CÙNG của máy (máy 1U thì chính U đó, máy 4U là U dưới + 3) trên hai trụ trước.
- Ray, máy và switch không được chồng lên nhau theo đúng số U của từng máy.
- Máy nặng trên 18 kg phải có đồng nghiệp mới nâng an toàn; nâng một mình vẫn cho làm nhưng ghi sự cố. Máy 14 kg nâng một mình được, không ghi sự cố.
- Cắm, rút dây, bật tắt nguồn, sự cố khi đụng vào thiết bị đang chạy: như bài C. Máy chỉ bật khi đã vào rack và có ít nhất một PSU cắm vào PDU đang trong rack.
- `ping <ip>` từ laptop trả lời khi: máy đúng IP đang có đường mạng đúng VLAN (BMC: cổng BMC vào cổng SW-MGMT không shutdown, chỉ cần có điện; dữ liệu: NIC1 vào cổng SW-CORE VLAN 30 không shutdown, máy đã bật) và switch đó đang trong rack. `help` liệt kê lệnh.
- Nhãn cáp đúng dạng `SRV-WEB01:PSU1 > PDU A:11`, `SRV-WEB01:BMC > SW-MGMT:17`, `SRV-WEB01:NIC1 > SW-CORE:14`; nhãn tên là tên máy, ví dụ `SRV-WEB01`. Mỗi sợi có vài lựa chọn nhãn, trong đó có lựa chọn sai.

## Chấm (đạt khi đủ cả)
1. Bốn máy đúng U, có hai ray, đẩy vào hết, vặn đủ hai tai.
2. Nguồn: PSU1 đúng ổ PDU A, PSU2 đúng ổ PDU B của từng máy.
3. Mạng: BMC và NIC1 đúng cổng.
4. Bốn máy đang bật, và đã `ping` thông cả tám địa chỉ sau khi máy tương ứng được nối đúng.
5. Nhãn cáp (16 sợi) và nhãn tên (4 máy) đúng.
6. Không có sự cố (nâng máy nặng một mình, kéo/rút/tắt thiết bị đang chạy, tính cả SRV-APP02).
7. Phiếu đã đóng kèm ghi chú.

Trượt tiêu chí nào thì màn kết quả nói máy nào, thiếu gì.

## Gợi ý
Ba mức, theo việc đang dang dở gần nhất; không đọc thẳng đáp án ở mức 1.
