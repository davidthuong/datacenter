# Bài I: Server báo lỗi RAM, tìm đúng thanh và thay

Nguồn chuẩn cho phần code của bài I. Bài A–H giữ nguyên hành vi, chấm điểm và tiến độ đã lưu. Hãng Nebula, BMC "Nebula RMC", `lb` là hư cấu.

## 1. Tình huống
Phiếu `INC-2026-0268`: 03:12 sáng nay `SRV-APP05` tự khởi động lại, đèn tình trạng đang hổ phách. Máy vẫn chạy và phục vụ web cùng `SRV-APP06`. Tìm nguyên nhân, thay linh kiện hỏng, đưa máy về lại cụm web rồi đóng phiếu. Được phép tắt SRV-APP05; dịch vụ web không được gián đoạn. Phiếu KHÔNG nói là RAM, không nói khe nào.

Đồng hồ mô phỏng bắt đầu 2026-12-16 09:00. Không đồng hồ thật, không ngẫu nhiên.

## 2. Hồ sơ (tab "Hồ sơ", ai cũng xem được)

| Máy | Model | Serial | Rack | IP | BMC |
|---|---|---|---|---|---|
| SRV-APP05 | Nebula N2 | NBN2-7F31 | R02 U7–U8 | 10.20.30.65 | 10.20.40.65 |
| SRV-APP06 | Nebula N2 | NBN2-7F38 | R02 U5–U6 | 10.20.30.66 | 10.20.40.66 |

- RAM mỗi máy: 8 thanh `NB-M32R` (32 GB DDR4-3200 RDIMM 2Rx4), khe A1–A4 và B1–B4, tổng 256 GB.
- Quy tắc khe: mỗi CPU có 8 khe. A1–A4/B1–B4 là khe lẫy trắng, A5–A8/B5–B8 là khe lẫy đen, để trống. Cùng kênh: A1+A5, A2+A6, A3+A7, A4+A8 (B giống vậy). Khe đen chỉ dùng khi khe trắng cùng kênh đã có thanh. Không trộn RDIMM với LRDIMM.
- Thứ tự khe thật trên bo, nhìn từ trên xuống, mặt trước máy ở phía người đứng, từ trái sang phải: `A5 A1 A6 A2 [CPU1] A3 A7 A4 A8 | B5 B1 B6 B2 [CPU2] B3 B7 B4 B8`. Sơ đồ này cũng in dưới nắp máy.
- Cụm web `web-noi-bo`: SRV-APP05 và SRV-APP06, mỗi máy đủ sức gánh một mình.
- Bảng "Tên ngoài đời" iDRAC / iLO (mục 9).

## 3. Trạng thái ban đầu
- Cả hai máy chạy, đủ hai dây nguồn, nằm trong rack, đậy nắp. Hai máy cùng model, mặt trước có nhãn tên, mặt sau KHÔNG có nhãn.
- SRV-APP05: thanh ở A3 (`dimm-a3`) hỏng và đã bị BMC tắt từ lần khởi động 03:16, nên máy còn 224 GB. Đèn tình trạng hổ phách. SRV-APP06: xanh.
- Nhật ký BMC của SRV-APP05 (mới nhất ở trên khi hiển thị; lưu theo thứ tự thời gian):

| Lúc | Mức | Nội dung |
|---|---|---|
| 2026-11-04 02:10 | Cảnh báo | DIMM B2: số lỗi ECC tự sửa được vượt ngưỡng. |
| 2026-11-04 22:05 | Thông tin | DIMM B2: tự sửa lúc khởi động thành công. |
| 2026-12-13 23:41 | Cảnh báo | DIMM A3: số lỗi ECC tự sửa được vượt ngưỡng. |
| 2026-12-16 03:12 | Nghiêm trọng | DIMM A3: lỗi nhiều bit, không sửa được. |
| 2026-12-16 03:12 | Nghiêm trọng | Hệ thống khởi động lại vì lỗi bộ nhớ. |
| 2026-12-16 03:16 | Nghiêm trọng | DIMM A3: tự sửa lúc khởi động không thành công, thanh RAM đã bị tắt. |
| 2026-12-16 03:17 | Thông tin | Hệ điều hành đã khởi động. |

  Các mục Cảnh báo/Nghiêm trọng của A3 và mục "Hệ thống khởi động lại" ở trạng thái "chưa xử lý"; mục B2 "đã xử lý".
- Nhật ký SRV-APP06: chỉ `2026-10-20 22:14 | Thông tin | Hệ điều hành đã khởi động.`
- Bàn linh kiện: bốn túi chống tĩnh điện, mỗi túi một thanh:

| id | Nhãn | Thật ra |
|---|---|---|
| `new-r32` | `NB-M32R · 32 GB 2Rx4 DDR4-3200 RDIMM` | đúng |
| `new-l32` | `NB-M32L · 32 GB 4DRx4 DDR4-3200 LRDIMM` | sai loại |
| `new-r16` | `NB-M16R · 16 GB 1Rx4 DDR4-2933 RDIMM` | sai dung lượng, chậm hơn |
| `new-d5` | `NB-M32D5 · 32 GB 2Rx8 DDR5-4800 RDIMM` | khác thế hệ, không vừa khe |

  Có khay linh kiện hỏng (trống) và vòng đeo tay chống tĩnh điện (nối đất vào rack).
- Terminal bắt đầu trên laptop, dấu nhắc `admin@laptop:~$ `.
- Phiên người dùng: tổng 90, APP05 42, APP06 48.

## 4. Thời gian
Mỗi thao tác làm thay đổi máy hoặc rack tốn 1 phút. Xem (mở trang, đọc nhật ký, lệnh chỉ đọc), ssh, exit: 0 phút. `wait n`: n phút (1–60). Khởi động: 4 phút; nếu cách bố trí RAM khác lần khởi động trước: 9 phút (máy dò lại bộ nhớ). Khởi động xong ngay trong cùng thao tác, chỉ đồng hồ chạy.

## 5. Cụm web (`lb`, chạy trên laptop)
- Trạng thái mỗi máy: `ACTIVE` | `DRAINING` | `DRAINED` | `DOWN`. `DOWN` khi máy không chạy hệ điều hành (bất kể đã rút hay chưa).
- `lb drain <máy>`: không nhận phiên mới. Phiên của máy đó giảm 5 mỗi phút (theo đồng hồ mô phỏng) về 0 (APP05: 42 → 0 sau 9 phút), chuyển sang máy còn lại. Hết phiên thì `DRAINED`.
- `lb enable <máy>`: nhận phiên lại; máy đang chạy thì `ACTIVE`, phiên tăng 5 mỗi phút tới phần của mình (42/48), lấy từ máy kia.
- Máy ACTIVE hoặc DRAINING mà ngừng chạy khi còn phiên → sự cố `users-cut`; các phiên đó chuyển sang máy còn lại nếu máy đó đang ACTIVE. Khởi động lại xong mà chưa bị rút thì lại ACTIVE và nhận phiên.
- Không còn máy nào vừa chạy vừa ACTIVE → sự cố `service-down` (một lần cho mỗi đợt mất dịch vụ). Phiên về 0.

## 6. Lệnh
Trên laptop: `help`, `clear`, `lb status`, `lb drain|enable <srv-app05|srv-app06>`, `ssh [admin@]<srv-app05|srv-app06|IP>`, `ping [-c n] <tên|IP>`, `wait <phút>` (chạy được ở mọi nơi), `exit`.

```
$ lb status
CỤM web-noi-bo
MÁY         TRẠNG THÁI  PHIÊN  KIỂM TRA
srv-app05   ACTIVE         42  OK
srv-app06   ACTIVE         48  OK
```
(KIỂM TRA: `OK` khi hệ điều hành chạy, không thì `LỖI`.)

Trên server (dấu nhắc `admin@srv-app05:~$ `): `help`, `clear`, `hostname`, `uptime`, `free`, `free -h`, `sudo dmidecode -t memory` (cũng nhận `-t 17`, và một lần `| grep [-i] [-E] <mẫu>`, mẫu có thể gồm nhiều lựa chọn cách nhau bằng `|`), `sudo shutdown -h now` = `sudo shutdown now` = `sudo poweroff` = `sudo systemctl poweroff`, `sudo reboot` = `sudo shutdown -r now` = `sudo systemctl reboot`, `exit`.

- `free -h` theo RAM máy nhận: 256 GB → total `251Gi`; 224 → `220Gi`; 240 → `235Gi`; 288 → `283Gi`; giá trị khác n → `floor(n*0.982)Gi`.
- `uptime`: ` 09:00:00 up  5:43,  1 user,  load average: 0.42, 0.38, 0.35`; thời gian tính từ lần hệ điều hành khởi động (APP05: 03:17 sáng nay; APP06: 2026-10-20 22:14, dạng `up 56 days, 10:46`).
- `dmidecode` in từng khe (Locator A1…B8). Khe trống hoặc không nhận: `Size: No Module Installed`. Khe có thanh bị tắt: vẫn có Size và Part Number.
- Không có sudo → `shutdown`/`poweroff`/`reboot` báo `Failed to power off system via logind: Interactive authentication required.` (reboot: `Failed to reboot system via logind: …`); `dmidecode` báo `/sys/firmware/dmi/tables/smbios_entry_point: Permission denied` và `Can't read memory from /dev/mem`.
- Tắt máy xong: phiên ssh đóng, về laptop: `Connection to srv-app05 closed by remote host.` + `Connection to srv-app05 closed.`
- Máy không chạy: ssh → `ssh: connect to host srv-app05 port 22: No route to host`; ping → 100% packet loss. Lệnh lạ: `-bash: <lệnh>: command not found`. Lệnh Linux có thật nhưng ngoài bài: `<lệnh>: chưa được mô phỏng. Gõ help để xem các lệnh có trong bài.`
- Lệnh sai cú pháp hoặc bị từ chối: `ok: false`, không đổi trạng thái.

## 7. BMC (Nebula RMC)
Mở bằng địa chỉ trong hồ sơ. Không còn dây nguồn nào cắm → BMC không trả lời. Có ít nhất một dây → vào được, kể cả khi máy tắt.

- **Tổng quan**: tên trống (BMC chỉ biết model và serial), model, serial, tình trạng (Tốt / Cảnh báo / Nghiêm trọng), nguồn (Đang bật / Đang tắt / Dừng ở bước kiểm tra), tổng RAM nhận được / RAM lắp, tốc độ RAM, nhiệt độ khí ra (bình thường 34 °C, thiếu tấm dẫn gió khi đang chạy 71 °C), PSU1/PSU2 có điện hay không, công tắc **Đèn định vị**.
- **Nhật ký**: bảng mục 3, thêm mục mới theo thao tác; nút **Đánh dấu đã xử lý** (cho tất cả mục chưa xử lý). Không xóa mục nào.
- **Bộ nhớ**: 16 khe: khe, trạng thái, dung lượng, loại, tốc độ, mã. Trạng thái: `Tốt`, `Bị tắt do lỗi`, `Sai vị trí`, `Trống`. Số liệu của lần khởi động gần nhất (ghi rõ khi máy đang tắt).
- **Nguồn**: Bật nguồn; Tắt mềm; Ngắt nguồn; Khởi động lại (warm); Tắt hẳn rồi bật lại (cold). Mỗi nút kèm tên trên iDRAC và iLO. Tắt mềm chỉ được khi hệ điều hành đang chạy.

Tình trạng: Nghiêm trọng khi máy dừng ở bước kiểm tra, có khe `Bị tắt do lỗi`, thiếu tấm dẫn gió khi đang chạy, hoặc còn mục Nghiêm trọng chưa xử lý; Cảnh báo khi mất một nguồn, có khe `Sai vị trí` hoặc còn mục Cảnh báo chưa xử lý; còn lại Tốt. Đèn mặt trước: Tốt = xanh, còn lại = hổ phách; tắt hẳn khi không còn dây nguồn.

## 8. Thao tác tay trên rack
Tay cầm một thanh RAM một lúc. Tháo/lắp nắp, tấm dẫn gió cần tay trống (đồ tháo ra tự nằm trên bàn).

**Bị từ chối kèm giải thích (không phải sự cố, `ok:false`)**: điều không làm được về vật lý hoặc rõ ràng ngoài phiếu.
**Làm được nhưng sai thì vẫn xảy ra và ghi sự cố.**

| Thao tác | Điều kiện (không đủ thì từ chối) | Kết quả, sự cố |
|---|---|---|
| Nút nguồn mặt trước | | Đang chạy: tắt mềm. Đang tắt và có điện: bật. Không có điện: ok, "không phản ứng". Dừng ở bước kiểm tra: tắt ngay |
| Nút định vị mặt trước | còn điện | Bật/tắt đèn xanh dương ở cả mặt trước và mặt sau |
| Rút/cắm dây PSU1, PSU2 | | Rút dây cuối khi hệ điều hành đang chạy: `dirty-off` (và mục 5). APP06 bị rút một dây: `wrong-cord` |
| Kéo máy ra trên ray | APP05; APP06 bị từ chối: "Nhãn mặt trước ghi SRV-APP06, máy đang phục vụ. Phiếu không yêu cầu mở máy này." | Có tay đỡ cáp nên kéo ra khi đang cắm dây vẫn được |
| Đẩy máy vào | nắp đã đậy | |
| Đeo / tháo vòng chống tĩnh điện | | |
| Mở nắp | đã kéo ra | Còn dây nguồn nào cắm: `lid-live` |
| Đậy nắp | | (thiếu tấm dẫn gió vẫn đậy được, có dòng nhắc trung tính "Nắp đã đậy.") |
| Nhấc / đặt tấm dẫn gió | nắp mở; đặt lại: được cả khi còn thanh chưa ấn chặt | |
| Mở lẫy một thanh | nắp mở, tấm dẫn gió đã nhấc, khe có thanh đã khóa | chạm RAM |
| Nhấc thanh ra | như trên, lẫy đang mở, tay trống | chạm RAM |
| Đặt thanh vào khe | như trên, tay cầm thanh, khe trống; DDR5: từ chối "Khuyết trên thanh lệch với gờ trong khe. Thanh này khác thế hệ, đừng ấn mạnh." | Thanh nằm hờ trong khe, lẫy mở |
| Ấn thanh xuống | thanh nằm hờ | Hai lẫy bật vào, "tách" |
| Cầm thanh trên bàn / khay hỏng | tay trống | chạm RAM |
| Đặt xuống bàn / khay hỏng | đang cầm | |

"Chạm RAM": chưa đeo vòng → `no-esd`. Chạm RAM trong máy khi còn dây nguồn cắm → `dimm-live`; nếu máy đang chạy thì máy sập ngay (`dirty-off`, mục 5).

Mỗi mã sự cố ghi tối đa một lần cho mỗi mã; riêng `users-cut` và `service-down` ghi mỗi lần. Mọi sự cố đều có câu giải thích hậu quả và nên làm thế nào.

### Bật máy (nút nguồn, BMC bật/khởi động lại, `sudo reboot`)
Cần ít nhất một dây nguồn. Bước kiểm tra bộ nhớ xét các thanh đã ấn chặt; thanh nằm hờ không được nhận (khe `Trống`):
1. Nắp đang mở → `open-run`. Thiếu tấm dẫn gió → `no-shroud`, thêm mục nhật ký Nghiêm trọng "Nhiệt độ khí ra vượt ngưỡng." (Bị phát hiện lại được: tổng quan hiện 71 °C.)
2. Không có thanh nào dùng được → dừng ở bước kiểm tra, nhật ký Nghiêm trọng "Không tìm thấy bộ nhớ dùng được. Máy dừng ở bước kiểm tra."
3. Có cả RDIMM và LRDIMM → dừng, "Cấu hình bộ nhớ không hợp lệ: trộn RDIMM và LRDIMM. Máy dừng ở bước kiểm tra."
4. Thanh hỏng → `Bị tắt do lỗi`, nhật ký Nghiêm trọng "DIMM <khe>: tự sửa lúc khởi động không thành công, thanh RAM đã bị tắt."
5. Thanh ở khe đen mà khe trắng cùng kênh không có thanh đã khóa → `Sai vị trí`, nhật ký Cảnh báo "DIMM <khe>: sai thứ tự lắp, thanh RAM không được dùng."
6. Còn lại `Tốt`. Tổng RAM = tổng các thanh Tốt; tốc độ = thấp nhất trong các thanh Tốt.
7. Tổng khác lần trước → Thông tin "Bộ nhớ thay đổi: 224 GB → 256 GB." Cuối cùng "Hệ điều hành đã khởi động."

Khởi động lại bằng BMC (warm, cold) hoặc Ngắt nguồn khi hệ điều hành đang chạy → `dirty-off`. `sudo reboot`, tắt mềm: không. Mọi lần máy ngừng khi còn phiên → `users-cut`.
APP06: tắt mềm/ngắt/khởi động lại theo đúng luật chung (thường ra `users-cut` hoặc `service-down`).

## 9. Tên ngoài đời (dùng chung cho bài H và I)
Hiện ngay dưới nút/mục tương ứng, chữ nhỏ: `iDRAC: … · iLO: …`.

| Trong bài | iDRAC9 | iLO 5/6 |
|---|---|---|
| Bật nguồn | Power On System | Momentary Press |
| Tắt mềm | Graceful Shutdown | Momentary Press |
| Ngắt nguồn | Power Off System | Press and Hold |
| Khởi động lại cứng / warm | Reset System (warm boot) | Reset |
| Tắt hẳn rồi bật lại / cold | Power Cycle System (cold boot) | Cold Boot |
| Nhật ký | System Event Log, Lifecycle Log | Integrated Management Log (IML) |
| Đánh dấu đã xử lý | Clear Log (chỉ xóa System Event Log) | Mark as Repaired |
| Bộ nhớ | System → Memory | System Information → Memory |
| Đèn định vị | System ID LED | UID |
| Console từ xa | Virtual Console | Integrated Remote Console |
| Ổ ảo | Virtual Media → Map CD/DVD | Virtual Media |
| Khởi động CD một lần | Boot Once / Next Boot | One-Time Boot |

Kèm một dòng: tên có thể khác theo phiên bản firmware; console và ổ ảo từ xa thường cần bản quyền (iDRAC Enterprise/Datacenter, iLO Advanced).

## 10. Đóng phiếu và chấm điểm
Ghi chú tự do. Đóng lúc nào cũng được, sau đó không thao tác thêm. Tiêu chí:

1. `diagnose`: đã đọc nhật ký BMC và trang Bộ nhớ của SRV-APP05 trước lần đầu máy này ngừng chạy.
2. `drain`: không có `users-cut`, `service-down`; SRV-APP05 hết phiên trước khi tắt.
3. `shutdown`: không có `dirty-off`, `lid-live`, `dimm-live`.
4. `esd`: không có `no-esd`.
5. `memory`: A1–A4, B1–B4 đều có thanh `NB-M32R` lành, đã khóa; khe đen trống; lần khởi động gần nhất nhận 256 GB, 16 khe chỉ có `Tốt`/`Trống`.
6. `closed-up`: tấm dẫn gió đặt lại, nắp đậy, máy nằm trong rack, đủ hai dây; không có `no-shroud`, `open-run`.
7. `verified`: sau lần khởi động gần nhất đã xem trang Bộ nhớ (hoặc Tổng quan, hoặc `free`/`dmidecode`) và thấy đủ 256 GB TRƯỚC khi `lb enable`; máy đang chạy, `ACTIVE`.
8. `log`: các mục nhật ký đã đánh dấu xử lý sau khi thay; tình trạng Tốt; đèn định vị cả hai máy đã tắt.
9. `faulty-part`: thanh hỏng nằm trong khay linh kiện hỏng, và chỉ thanh đó.
10. `other-server`: SRV-APP06 chạy suốt, đủ hai dây, không có `wrong-cord`.
11. `note`: ghi chú có khe `A3` và chữ RAM/DIMM/bộ nhớ (không phân biệt hoa thường, NFC; `A30` không tính là `A3`).

Không trừ điểm khi hoán đổi thanh giữa các khe để thử: lỗi đi theo thanh. Màn kết quả nhắc: bản giản lược, quy tắc khe và cách tự sửa khác nhau theo hãng, thế hệ; ngoài đời nên hỏi hãng (bảo hành) và cập nhật firmware.

## 11. Gợi ý
Ba mức theo trạng thái hiện tại, mỗi gợi ý một bước (như bài H): chẩn đoán → rút khỏi cụm, chờ hết phiên → bật đèn định vị → tắt → rút dây → kéo ra → mở nắp → vòng → tấm dẫn gió → thay thanh → đậy lại → cắm dây → bật → kiểm tra → đánh dấu → đưa về cụm → tắt đèn → đóng phiếu. Làm sai ở đâu thì gợi ý đường sửa ở đó.

## 12. Giao diện
Toàn màn hình như bài E: cảnh 3D chính, ngăn trượt với tab Phiếu, Hồ sơ, BMC, Terminal, Gợi ý; nút Thu nhỏ; nút "Chờ 5 phút" (= `wait 5`); đồng hồ mô phỏng luôn thấy.

Cảnh 3D: đoạn rack có hai máy N2 giống nhau; mặt trước (khay ổ, nhãn tên, nút nguồn có đèn, đèn tình trạng, nút định vị, tay kéo); mặt sau (hai PSU, dây nguồn vào PDU A/B, đèn định vị, số U trên cột rack, không có nhãn tên); máy kéo ra trên ray; nắp có sơ đồ khe in mặt trên; bên trong: hàng quạt, tấm dẫn gió, hai CPU có tản nhiệt, 16 khe RAM có nhãn, lẫy trắng/đen; bàn linh kiện (túi RAM có nhãn, nắp và tấm dẫn gió khi đã tháo, vòng tay), khay linh kiện hỏng.

Góc nhìn: Mặt trước, Mặt sau, Bên trong, CPU1, CPU2, Bàn linh kiện, Toàn cảnh. Kéo để xoay, lăn/chụm để zoom. Bấm vào thanh đang nằm hờ trong khe → hiện hai nút "Nhấc ra" / "Ấn xuống". Mọi đích đang dùng được phải nằm trong khung và không bị che ở góc nhìn của nó, trên màn 1366×768 và 390×844.
