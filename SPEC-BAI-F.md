# Bài F: Sáng nay mất mạng

Nguồn chuẩn cho phần code của bài F. Bài A–E giữ nguyên hành vi, chấm điểm và tiến độ đã lưu.

## Tình huống
Phiếu sự cố `INC-2026-0231`: tối qua một nhóm khác vào rack R01 dời dây mạng rồi về. Sáng nay người dùng báo không mở được file chung, web nội bộ và ứng dụng APP03. Giám sát có thể còn cảnh báo khác. Tìm nguyên nhân từng chỗ, sửa về đúng hồ sơ đấu nối, không làm gián đoạn máy đang chạy tốt.

Phiếu KHÔNG nói nguyên nhân. Phiếu có hồ sơ đấu nối (bảng dưới) và nhắc lệnh `nms` xem giám sát.

## Hồ sơ đấu nối (đúng, dùng để đối chiếu)

| Máy | Cổng | IP | MAC | Switch / cổng | VLAN |
|---|---|---|---|---|---|
| SRV-FS01 | NIC1 | 10.20.30.11 | 024e.4230.0011 | SW-CORE Gi1/0/10 | 30 |
| SRV-DB01 | NIC1 | 10.20.30.12 | 024e.4230.0012 | SW-CORE Gi1/0/11 | 30 |
| SRV-BACKUP01 | NIC1 | 10.20.30.51 | 024e.4230.0051 | SW-CORE Gi1/0/12 | 30 |
| SRV-APP03 | NIC1 | 10.20.30.43 | 024e.4230.0043 | SW-CORE Gi1/0/13 | 30 |
| SRV-WEB01 | NIC1 | 10.20.30.61 | 024e.4230.0061 | SW-CORE Gi1/0/14 | 30 |
| SRV-WEB02 | NIC1 | 10.20.30.62 | 024e.4230.0062 | SW-CORE Gi1/0/15 | 30 |
| SRV-APP02 | NIC1 | 10.20.30.42 | 024e.4230.0042 | SW-CORE Gi1/0/24 | 30 |
| SRV-APP02 | BMC | 10.20.99.42 | 024e.4299.0042 | SW-MGMT Gi1/0/12 | 99 |
| SRV-BACKUP01 | BMC | 10.20.99.51 | 024e.4299.0051 | SW-MGMT Gi1/0/15 | 99 |
| SRV-APP03 | BMC | 10.20.99.43 | 024e.4299.0043 | SW-MGMT Gi1/0/16 | 99 |
| SRV-WEB01 | BMC | 10.20.99.61 | 024e.4299.0061 | SW-MGMT Gi1/0/17 | 99 |
| SRV-WEB02 | BMC | 10.20.99.62 | 024e.4299.0062 | SW-MGMT Gi1/0/18 | 99 |

Cổng khác theo hồ sơ: SW-CORE 16 và 23 là VLAN 20, đang mở, để trống; SW-CORE 25 VLAN 30 shutdown; SW-MGMT 13 VLAN 99 mở, trống; SW-MGMT 14, 19 VLAN 99 shutdown.

## Trạng thái ban đầu
Đúng trạng thái bài D làm xong (tám máy trong rack, đủ dây, đủ nhãn, đang chạy, không sự cố), rồi gài bốn lỗi:

1. **SRV-FS01 NIC1**: dây vẫn ở SW-CORE 10 nhưng đầu cắm bị lỏng (`loose`): không có link.
2. **SRV-WEB01 NIC1**: dây đang cắm nhầm SW-CORE 16 (VLAN 20): có link, đèn xanh, nhưng sai mạng. Nhãn trên dây vẫn ghi cổng 14. Cổng 14 lại đang bị `shutdown`, nên dời dây về vẫn chưa có link cho tới khi `no shutdown`.
3. **SRV-APP03 NIC1**: dây đúng cổng 13 nhưng cổng bị đổi sang VLAN 20: có link, sai mạng.
4. **SRV-BACKUP01 BMC**: dây đúng cổng SW-MGMT 15 nhưng dây hỏng (`broken`): không có link dù cắm lại, phải thay dây.

Trạng thái này dựng bằng cách chạy lại một danh sách thao tác hoàn chỉnh của bài D qua `apply` của bài D (chấm bài D lúc đó đạt mọi tiêu chí trừ phiếu), không vá tay từng trường. Lỗi `loose`/`broken` nằm trong một bảng riêng của bài F, không thêm vào kiểu `Cable` của bài C.

Cấu hình đã lưu (startup) của hai switch bằng đúng cấu hình đang chạy lúc đầu, tức là gồm cả hai cấu hình sai ở cổng 13 và 14.

## Luật vật lý
- Mọi thao tác rack của bài C/D vẫn dùng được, trừ cắm màn hình tại chỗ, đặt IP BMC và lệnh `server`: bài này không cần, trả lời rõ là không dùng.
- Rút dây rồi cắm lại: đầu cắm hết lỏng. Dây hỏng thì cắm lại hay đổi cổng vẫn không có link.
- `test_cable`: chỉ thử được dây mạng/BMC đang rút (chưa cắm vào switch). Máy test báo "đủ 8 sợi, dây tốt" hoặc "đôi 3-6 không thông, dây hỏng".
- `replace_cable`: chỉ thay được dây mạng/BMC đang rút. Dây mới tốt và CHƯA có nhãn, phải dán lại. Thay một dây còn tốt vẫn được phép, không bị trừ, nhưng cũng phải dán nhãn lại.
- Cả 12 dây mạng đều rút ra và cắm được vào bất kỳ cổng trống nào của hai switch, kể cả cổng shutdown hoặc sai VLAN: làm sai vẫn cho làm.
- Cả 12 dây đều dán lại nhãn được. Mỗi dây có lựa chọn đúng (`SRV-FS01:NIC1 > SW-CORE:10`) và vài lựa chọn sai gần giống.
- Dây nguồn không thử, không thay trong bài này.
- Cổng switch có link khi: có dây, dây không lỏng/hỏng, cổng không shutdown, switch nằm trong rack đủ vít, và đầu server có điện (NIC1 cần máy đang bật; BMC chỉ cần có nguồn cấp).
- Một địa chỉ ping được khi luật bài C/D cho phép VÀ dây của nó không lỏng/hỏng.

## Terminal
Laptop: `help`, `nms`, `ping <ip>`, `ssh sw-core`, `ssh sw-mgmt` (chấp nhận `ssh admin@sw-core`), `exit`.
- `nms` in bảng 12 địa chỉ: tên máy, loại, IP, OK hoặc MẤT LIÊN LẠC. Không nói nguyên nhân.
- `ssh` cần cả SW-MGMT và switch đích đang sẵn sàng trong rack; không thì timeout. Nếu switch rời rack giữa phiên, phiên đóng và quay về laptop.

Switch: CLI kiểu IOS quen thuộc. Dấu nhắc `SW-CORE#`, `SW-CORE(config)#`, `SW-CORE(config-if)#`.
- Exec: `show interfaces status`, `show vlan [brief]`, `show mac address-table [interface <if> | address <mac>]`, `show running-config [interface <if>]`, `show startup-config`, `show logging`, `configure terminal`, `write [memory]`, `copy running-config startup-config`, `exit`, `help` hoặc `?`.
- Config: `interface <if>`, `exit`, `end`, `do <lệnh exec>`.
- Interface: `switchport access vlan <1-4094>`, `switchport mode access` (không đổi gì), `description <chữ>`, `shutdown`, `no shutdown`, `no description`, chuyển thẳng sang `interface <if>` khác, `do ...`, `exit`, `end`.
- Viết tắt theo tiền tố như thật: `conf t`, `int gi1/0/13`, `sh int status`, `sh run int g1/0/14`, `sw acc vlan 30`, `no shut`, `wr`, `do wr`, `do sh int status`. Tiền tố mơ hồ hoặc sai: `% Ambiguous command` / `% Invalid input detected`.
- Tên cổng: `gi1/0/N`, `g1/0/N`, `gigabitethernet1/0/N`, có hoặc không có khoảng trắng trước số. Cổng không được mô phỏng thì báo rõ.
- Lệnh IOS có thật nhưng không mô phỏng (`reload`, `interface range`, `spanning-tree`...): báo "chưa được mô phỏng", không bịa kết quả.
- `show interfaces status` có cột Port, Name (description), Status (`connected` / `notconnect` / `disabled`), Vlan. Description lúc đầu theo hồ sơ (cổng 14 là SRV-WEB01, cổng 16 trống).
- `show mac address-table` chỉ có cổng đang `connected`, kèm VLAN thật của cổng. Đây là cách tìm ra dây WEB01 đang nằm ở cổng 16.
- `show logging` có nhật ký tối qua (cổng 10 chập chờn, cổng 14 bị tắt tay, cổng 16 lên link, cổng 13 bị đổi cấu hình bởi console; SW-MGMT: cổng 15 mất link) và ghi tiếp khi link đổi hoặc có người sửa cấu hình. Nhật ký chỉ nêu sự kiện, không kết luận nguyên nhân.
- Phiên ssh, chế độ CLI và cổng đang chọn nằm trong `State`, để tải lại trang vẫn đúng chỗ.
- `nms`, mọi lệnh `show` đúng cú pháp và `ping` không thông vẫn là lệnh hợp lệ (`ok: true`), được lưu vào tiến độ. Lệnh sai cú pháp thì `ok: false`.
- Trong chế độ config/config-if, lệnh `show ...` không có `do` báo lỗi và TUYỆT ĐỐI không được hiểu thành `shutdown`. `sh` một mình trong config-if là mơ hồ hoặc sai, không tắt cổng; `shut` trở lên mới là `shutdown`.
- Đồng hồ nhật ký là đồng hồ mô phỏng, tính từ số sự kiện, không dùng giờ thật.
- Cấu hình đổi chỉ nằm trong running-config cho tới khi `write memory` / `copy run start`, riêng cho từng switch.

## Sự cố
- Sau mỗi thao tác, địa chỉ nào đang ping được mà thành không ping được thì ghi sự cố "làm gián đoạn dịch vụ đang chạy", một lần cho mỗi địa chỉ. Ngoại lệ: bốn địa chỉ của phiếu (FS01 dữ liệu, WEB01 dữ liệu, APP03 dữ liệu, BACKUP01 BMC) không bị tính, vì đang nằm trong phiếu sự cố.
- Tắt nguồn bất kỳ server nào là sự cố, kể cả máy trong phiếu.
- Các sự cố vật lý khác của bài C/D (nâng máy nặng một mình, mất toàn bộ nguồn, rút thiết bị đang chạy) giữ nguyên. Hai mã `production-network-unplugged` (bài C) và `server-network-unplugged` (bài D) bị bỏ hẳn ở bài F, vì bài C/D không biết dây lỏng hay sai VLAN; thay bằng luật so sánh ping trước/sau ở trên. Lượt chơi chuẩn phải kết thúc với 0 sự cố.

## Chấm (đạt khi đủ cả)
"Thay đổi" ở tiêu chí `checked` và "lần sửa cuối" ở tiêu chí `verified` chỉ tính thao tác ảnh hưởng kết nối: rút/cắm/thay dây mạng hoặc dây nguồn, đổi VLAN, shutdown/no shutdown làm đổi giá trị, bật/tắt nguồn, tháo/lắp máy hoặc switch. Dán nhãn, `description`, `write memory`, vào/ra chế độ cấu hình, thử dây và lệnh không đổi gì thì không tính.

1. `checked` Kiểm tra trước khi sửa: đã chạy `nms`, `ping` hoặc một lệnh `show` trước thay đổi đầu tiên (rút/cắm/thay dây, đổi cấu hình).
2. `services` Cả 12 địa chỉ ping được.
3. `cabling` Cả 12 dây mạng đúng cổng theo hồ sơ.
4. `config` Cấu hình đang chạy của mọi cổng (VLAN, shutdown) đúng hồ sơ. Đổi VLAN cổng 16 sang 30 thì WEB01 chạy lại nhưng trượt tiêu chí này và tiêu chí 3.
5. `saved` Cấu hình đã lưu bằng cấu hình đang chạy trên cả hai switch, và đúng hồ sơ. Chỉ so VLAN và shutdown, không so description.
6. `labels` Nhãn của 12 dây mạng đúng hồ sơ.
7. `verified` Sau lần sửa cuối, đã kiểm tra lại cả bốn địa chỉ của phiếu (bằng `ping` hoặc `nms`) và thấy thông.
8. `safety` Không có sự cố.
9. `note` Phiếu đã đóng, ghi chú có nhắc tên cả bốn máy bị lỗi (FS01, WEB01, APP03, BACKUP01; không phân biệt hoa thường, giữa chữ và số được có khoảng trắng hoặc gạch nối). Nhận: `FS01`, `fs 01`, `SRV-WEB01`, `web-01`, `App03`, `backup 01`, `bak01`, `BACKUP01`. Không nhận: `WEB010`, `FS011`, `WEB02` thay cho WEB01, `APP02` thay cho APP03. Ô ghi chú nói rõ: "Ghi tên từng máy bị lỗi, nguyên nhân và đã sửa gì".

Đóng phiếu lúc nào cũng được (ghi chú không rỗng), không dùng điều kiện đóng phiếu của bài D; đóng rồi không thao tác tiếp. Trượt tiêu chí nào thì màn kết quả nói máy nào, cổng nào, thiếu gì.

## Gợi ý
Ba mức, theo chỗ đang dở gần nhất: chưa xem giám sát → từng máy trong phiếu còn lỗi (theo thứ tự FS01, WEB01, APP03, BACKUP01, có thể khác thứ tự khi máy đó đã xong) → cấu hình chưa lưu → nhãn thiếu → chưa kiểm tra lại → đóng phiếu. Mức 1 chỉ gợi hướng, không nêu nguyên nhân; mức 3 nói rõ thao tác.

## Giao diện
- Dùng lại rack 3D của bài C/D (`variant 'f'`), mở đầu ở góc nhìn phía sau, kể cả khi người chơi đã lưu góc nhìn đứng.
- Mỗi cổng mạng (switch và server) có đèn link theo trạng thái link thật của bài F: xanh khi có link, tắt khi không. Khung cổng không được sáng xanh chỉ vì có dây. Đèn xanh không có nghĩa là đúng mạng. Danh sách "Cổng & ổ cắm" cũng theo trạng thái này.
- Dây lỏng: đầu cắm ở phía SW-CORE cổng 10 nhô ra khỏi cổng, thấy được ở góc nhìn SW-CORE.
- Chạm cổng phía server của một dây đang rút thì hiện nút **Thử dây** và **Thay dây mới**; dây đang cắm thì có **Rút dây** như cũ.
- Mọi cổng switch được mô phỏng trông như nhau và bấm được. Không chỗ nào trên giao diện (tên cổng, nhãn 3D, danh sách) ghi VLAN hay shutdown của cổng: chỉ CLI mới cho biết.
- Tab **Hồ sơ** (thay tab BMC) hiện bảng 12 dòng hồ sơ đấu nối, đọc được ở 390px. Phiếu nhắc xem tab này.
- Tab nhãn hiện cả 12 dây mạng, không đánh dấu dây nào sai.
- Chữ riêng của bài F cho tiêu đề, chân cảnh, hướng dẫn, trợ giúp terminal và lệnh nhanh.
- Chạm chỗ cắm màn hình tại chỗ thì báo bài này không dùng, không mở ngăn.

## Giản lược
CLI mô phỏng một phần nhỏ kiểu IOS; switch Nebula là hư cấu. Không mô phỏng STP, LACP, trunk, port-security.
