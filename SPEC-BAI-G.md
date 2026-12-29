# Bài G: Cắt điện nhánh A

Nguồn chuẩn cho phần code của bài G. Bài A–F giữ nguyên hành vi, chấm điểm và tiến độ đã lưu.

## Tình huống
Phiếu thay đổi `CHG-2026-0244`: tối nay thợ điện thay aptomat đầu nguồn của nhánh A, rack R01. Nhánh A phải cắt điện, nhánh B vẫn chạy. Việc của người chơi: bảo đảm rack chạy được hoàn toàn bằng nhánh B **trước khi** cho cắt, theo dõi trong lúc cắt, rồi đưa rack về như cũ.

Phiếu nêu đúng các điều kiện sau, không nói rack đang có vấn đề gì:
- Mỗi PDU có aptomat 16 A. Quy định: không để quá 80% (12,8 A).
- SRV-BACKUP01 được phép tắt trong lúc bảo trì (lịch backup đã tạm dừng). Sáu máy còn lại phải chạy liên tục.
- Xong việc: mọi máy đủ hai nhánh theo hồ sơ và đang chạy.

## Hồ sơ nguồn (đúng, dùng để đối chiếu)

| Máy | PSU1 | PSU2 | Trong lúc bảo trì |
|---|---|---|---|
| SRV-FS01 | PDU A ổ 1 | PDU B ổ 1 | phải chạy |
| SRV-DB01 | PDU A ổ 2 | PDU B ổ 2 | phải chạy |
| SRV-APP02 | PDU A ổ 7 | PDU B ổ 7 | phải chạy |
| SRV-BACKUP01 | PDU A ổ 9 | PDU B ổ 9 | được tắt |
| SRV-APP03 | PDU A ổ 10 | PDU B ổ 10 | phải chạy |
| SRV-WEB01 | PDU A ổ 11 | PDU B ổ 11 | phải chạy |
| SRV-WEB02 | PDU A ổ 12 | PDU B ổ 12 | phải chạy |

## Trạng thái ban đầu
Đúng trạng thái bài D làm xong (bảy server trong rack, đang chạy, không sự cố, 12 địa chỉ đều thông), rồi gài:

1. **SRV-DB01 PSU2** đang cắm PDU A ổ 3 thay vì PDU B ổ 2. Hai đèn nguồn đều xanh, nhưng cắt nhánh A là máy tắt. Nhãn trên dây vẫn ghi `PDU B:2`.
2. **SRV-WEB02 PSU2** cắm đúng PDU B ổ 12 nhưng đầu cắm phía server bị lỏng: PSU2 không có điện, đèn tắt.
3. **Tổng tải**: không phải lỗi cắm dây. Khi nhánh A mất thì nhánh B gánh hết, vượt mức cho phép. Phải tắt SRV-BACKUP01 trước khi cắt.

Dựng bằng cách chạy lại danh sách thao tác hoàn chỉnh của bài D (dùng lại hàm có sẵn của bài F), rồi rút/cắm dây DB01 qua `apply` của bài D. Đầu cắm lỏng nằm trong bảng riêng của bài G.

## Luật điện
Tải của mỗi máy khi đang chạy (mA, ở 220 V): FS01 2400 · DB01 3000 · APP02 2200 · APP03 2400 · WEB01 1200 · WEB02 1200 · BACKUP01 5000. Máy tắt: 0. Mọi phép tính dùng số nguyên mA; chỉ khi hiển thị mới đổi ra ampe một số lẻ, dấu phẩy thập phân.

- **PDU có điện** khi: nằm trong rack đủ vít, nhánh của nó đang được cấp, aptomat của nó đang đóng.
- **PSU có điện** khi: dây cắm vào ổ của PDU có điện và không lỏng.
- Máy đang chạy chia đều tải cho các PSU có điện. Tải PDU là tổng tải của các PSU cắm vào nó.
- Mốc kiểm tra: lúc đầu PDU A 10,8 A, PDU B 6,6 A. Sửa xong hai dây mà chưa tắt BACKUP01: mỗi bên 8,7 A. Tắt BACKUP01 rồi cắt nhánh A: PDU B 12,4 A.
- Máy đang chạy mà mất hết PSU có điện thì tắt ngay, và **không tự bật lại** khi có điện: phải bật bằng nút nguồn hoặc `ipmi`.
- PDU có tải trên 16 A thì aptomat nhảy: các ổ mất điện cho tới khi đóng lại bằng tay. Trên 12,8 A tới 16 A thì chưa nhảy nhưng vi phạm quy định 80%.
- Sau mỗi thao tác, xét lặp cho tới khi ổn định: PSU nào có điện → máy nào tắt → tải từng PDU → ghi đỉnh tải → aptomat nào nhảy → xét lại. Đỉnh tải là tải **trước** khi aptomat nhảy.
- BMC chạy bằng nguồn chờ: chỉ cần một PSU có điện, máy tắt vẫn trả lời.
- Hai switch có nguồn dự phòng riêng: cắt nhánh hay nhảy aptomat không làm switch tắt.
- Một địa chỉ ping được khi luật mạng của bài D cho phép VÀ máy đang chạy (với BMC: có ít nhất một PSU có điện).

## Thao tác
- Mọi thao tác rack của bài C/D vẫn dùng được, trừ cắm màn hình tại chỗ, đặt IP BMC, đổi nhãn dây, lệnh `server`: trả lời rõ là bài này không dùng.
- Dây nguồn: rút dây nào cũng được, cắm vào ổ trống nào của hai PDU cũng được. Rút rồi cắm lại thì hết lỏng. Làm sai vẫn cho làm.
- `{ type: 'cut_feed' }`: báo thợ điện cắt nhánh A. Lúc nào cũng cho cắt, kể cả khi rack chưa sẵn sàng. Đang cắt rồi thì báo lỗi.
- `{ type: 'restore_feed' }`: báo đóng điện lại nhánh A. Chưa cắt thì báo lỗi.
- `{ type: 'reset_breaker', pduId }`: đóng lại aptomat bằng tay tại PDU. Aptomat chưa nhảy, hoặc PDU không nằm trong rack thì báo lỗi.
- Nút nguồn từng máy (`press_power`, `power_off`): bật cần ít nhất một PSU có điện; máy đang chạy thì không bật lại được. Tắt bằng nút được coi là tắt mềm.

## Terminal
Laptop `admin@laptop-hd07`: `help`/`?`, `nms`, `ping <ip>`, `pdu <a|b>`, `ipmi <máy>`, `ipmi <máy> power <status|on|soft>`, `ssh <máy>`, `exit`.
- Tên máy không phân biệt hoa thường, có hay không có `srv-`; `backup01` và `bak01` là một. `ssh` nhận thêm IP dữ liệu và dạng `admin@máy`. Tên sai thì báo không có máy đó.
- `nms`: 12 địa chỉ như bài F, OK hoặc MẤT LIÊN LẠC, không nói nguyên nhân.
- `pdu a`: aptomat 16 A và ngưỡng 80% 12,8 A; aptomat đang đóng hay đã nhảy; tổng tải và phần trăm so với 16 A; rồi bảng ổ: số ổ, tên, dòng điện. Chỉ hiện ổ **đã đặt tên hoặc đang có dòng điện**. Tên ổ là tên đặt sẵn trong PDU theo hồ sơ, không phải dây đang cắm thật: lúc đầu PDU A ổ 3 hiện `(chưa đặt tên)` 1,5 A, PDU B ổ 2 hiện `SRV-DB01:PSU2` 0,0 A. PDU không biết có dây cắm mà không có dòng, và không kết luận nguyên nhân.
- `pdu` đọc qua mạng quản trị, cần SW-MGMT sẵn sàng và PDU nằm trong rack. Nhánh bị cắt thì cả PDU mất điện: báo không trả lời. Aptomat nhảy thì mạch đo vẫn sống: đọc được, báo aptomat đã nhảy, tải 0,0 A. Lần đọc không trả lời không tính là đã xem.
- `ipmi web02`: nguồn máy đang bật/tắt, từng PSU `OK` hoặc `không có điện vào`. Cần ping được BMC. SRV-FS01 và SRV-DB01 không có BMC: báo rõ phải ra rack xem đèn. `ipmi` không biết điện đến từ nhánh nào.
- `ipmi <máy> power on` bật, `power soft` tắt mềm. `power off`, `cycle`, `reset`: chưa được mô phỏng, dùng `power soft`.
- `ssh <máy>`: cần ping được địa chỉ dữ liệu. Dấu nhắc `admin@srv-backup01:~$`. Trong đó: `hostname`, `sudo shutdown -h now`, `sudo poweroff`, `exit`, `help`. Không có `sudo` thì báo phải có quyền root. Tắt xong hoặc máy mất liên lạc thì phiên đóng, về laptop.
- `sudo shutdown -h now` tắt đúng máy đang ssh, không hỏi lại. Nhầm máy là sự cố.
- Lệnh đúng cú pháp là `ok: true` kể cả khi kết quả xấu; sai cú pháp, tên máy không có, hoặc lệnh có thật nhưng không mô phỏng (trả lời "chưa được mô phỏng") là `ok: false`.
- Phiên ssh nằm trong `State`.

## Sự cố
Mỗi mã chỉ ghi một lần cho mỗi đối tượng.

| Mã | Đối tượng | Khi nào |
|---|---|---|
| `power-lost` | máy | Máy đang chạy mà mất hết PSU có điện, kể cả BACKUP01 (tắt ngang) |
| `server-powered-off` | máy | Tắt mềm một máy "phải chạy" (nút nguồn, `ipmi`, `shutdown`) |
| `breaker-tripped` | PDU | Aptomat nhảy |
| `connectivity-outage` | địa chỉ | Địa chỉ đang thông thành mất liên lạc trong khi máy của nó vẫn còn điện (rút dây mạng, tháo switch) |

- Máy mất điện chỉ tính một `power-lost`, không tính thêm từng địa chỉ.
- Tắt mềm BACKUP01 không phải sự cố, lúc nào cũng vậy.
- Các mã sự cố nguồn/mạng của bài C/D bị thay bằng bảng trên để không ghi hai lần. Sự cố vật lý khác (nâng máy nặng một mình, tháo PDU/switch) giữ nguyên.
- Lượt chơi chuẩn kết thúc với 0 sự cố.

## Chấm (đạt khi đủ cả)
"Thay đổi" là: rút/cắm dây, bật/tắt máy, cắt/đóng nhánh, đóng aptomat, tháo/lắp thiết bị. Lệnh đọc và thao tác bị từ chối không tính.

1. `checked` Đọc tải trước khi cắt: đã đọc được cả `pdu a` và `pdu b` trước lần cắt đầu tiên.
2. `ready` Sẵn sàng khi cắt: ở **mọi** lần cắt, ngay trước khi cắt, sáu máy phải chạy đang chạy, mỗi máy đang chạy có PSU có điện trên PDU B, và tổng tải các máy đang chạy không quá 12,8 A. Trượt thì nói máy nào, hoặc bao nhiêu ampe.
3. `load` Trong mọi lúc nhánh A bị cắt, đỉnh tải PDU B không quá 12,8 A.
4. `during` Đã kiểm tra trong lúc cắt: xét lần cắt **cuối cùng**; khi nhánh A đang cắt, sau thay đổi cuối trong lúc đó, đã thấy đủ sáu địa chỉ dữ liệu của máy phải chạy đều thông (`nms` hoặc `ping`). Đóng điện lại thì kết quả của lần đó được giữ.
5. `done` Thợ điện đã làm xong: nhánh A đã được cắt và đã đóng lại.
6. `records` Đủ hai nhánh: 14 dây nguồn đúng ổ theo hồ sơ và cả 14 PSU có điện.
7. `running` Cả bảy máy đang chạy, 12 địa chỉ đều thông.
8. `final` Kiểm tra lần cuối: nhánh A đã cắt và đã đóng lại, rồi sau thay đổi cuối cùng đã thấy cả 12 địa chỉ thông và đã đọc được `pdu a`, `pdu b`.
9. `safety` Không có sự cố.
10. `note` Phiếu đã đóng, ghi chú nhắc DB01, WEB02 và BACKUP01 (cách nhận tên như bài F).

Chưa cắt lần nào thì `ready`, `load`, `during`, `done`, `final` đều chưa đạt.
Đóng phiếu lúc nào cũng được khi ghi chú không rỗng; đóng rồi không thao tác tiếp. Trượt mục nào thì nói rõ máy nào, ổ nào, thiếu gì.

## Gợi ý
Ba mức theo chỗ đang dở gần nhất; mức 1 chỉ gợi hướng, mức 3 nói rõ thao tác và nút/lệnh cần dùng, đổi theo trạng thái thật:
chưa đọc tải → DB01 → WEB02 → máy khác sai dây → tổng tải (tắt BACKUP01) → cho cắt → kiểm tra trong lúc cắt → đóng lại → bật BACKUP01 → kiểm tra lần cuối → đóng phiếu.
- Aptomat đã nhảy hoặc máy phải chạy đang tắt: gợi cách khôi phục trước mọi việc khác.
- Nhánh A đang cắt mà BACKUP01 tắt: không bao giờ gợi bật BACKUP01, vì bật lên là nhánh B quá tải và nhảy.
- Mỗi bước ở mức 3 làm theo được đến nút cuối cùng.

## Giao diện
- Dùng lại rack 3D (`variant 'g'`), mở đầu ở phía sau như bài F.
- Mỗi PSU phía sau server có đèn theo trạng thái thật: xanh khi có điện, tắt khi không. Ổ PDU và đầu dây không được sáng xanh chỉ vì có dây. Thanh PDU có đèn báo, tắt khi nhánh bị cắt hoặc aptomat nhảy.
- Đèn PSU xanh không nói lên điện đến từ nhánh nào: phải nhìn dây đi về thanh nào, hoặc đọc `pdu`. Hai dây nguồn của DB01 cùng về PDU A phải nhìn ra là hai dây riêng.
- Dây lỏng của WEB02: đầu cắm phía server nhô ra, thấy được ở góc nhìn mặt sau máy đó. Không tô màu khác, không ghi chữ "lỏng" trước khi rút.
- Dây nguồn vừa rút nằm trên tay, bấm ổ khác để cắm.
- Chọn một PDU (thân hoặc ổ) thì khay công cụ có nút **Đóng lại aptomat** khi aptomat đã nhảy.
- Tab **Hồ sơ** hiện bảng hồ sơ nguồn. Tab **Thợ điện** (thay tab nhãn dây) cho biết nhánh A đang có điện hay đã cắt, và có nút **Cho cắt nhánh A** / **Cho đóng lại nhánh A**, có hỏi xác nhận trước khi cắt. Tab này không đọc hộ tải và không cảnh báo rack chưa sẵn sàng.
- Đọc và bấm được ở 390px, cả toàn màn hình lẫn cửa sổ.

## Giản lược
- Hai switch coi như có nguồn dự phòng riêng, không tính vào tải PDU. UPS trong rack không tham gia bài này.
- Ngoài đời quá tải nhẹ có thể rất lâu mới nhảy aptomat; bài này cho nhảy ngay để thấy hậu quả.
- Tải coi như không đổi theo thời gian; bỏ qua dòng khởi động, hệ số công suất và nguồn chờ của máy đã tắt.
