# Bài I: Server tự khởi động lại trong đêm

Nguồn chuẩn cho phần code của bài I. Hành vi, chấm điểm và tiến độ đã lưu của bài A–H giữ nguyên. Hãng Nebula, BMC "Nebula RMC" và `lb` là hư cấu.

Lỗi thật: một thanh RAM hỏng ở khe A3 của SRV-APP05. **Không để lộ**: tên bài, mô tả ngắn, phần đầu trang, README, phiếu và câu từ chối không được nói "RAM", "bộ nhớ" là nguyên nhân, cũng không nói khe nào. Dùng: "Bài I · Server tự khởi động lại trong đêm"; "Đọc nhật ký BMC, rút server khỏi cụm web, mở nắp thay đúng linh kiện hỏng."

## 1. Tình huống
Phiếu `INC-2026-0268`: 03:12 sáng nay `SRV-APP05` tự khởi động lại, đèn tình trạng đang hổ phách. Máy vẫn chạy và phục vụ web cùng `SRV-APP06`. Tìm nguyên nhân, thay linh kiện hỏng, đưa máy về lại cụm web rồi đóng phiếu. Được phép tắt SRV-APP05; dịch vụ web không được gián đoạn.

Đồng hồ mô phỏng bắt đầu 2026-12-16 09:00. Không đồng hồ thật, không ngẫu nhiên.

## 2. Hồ sơ (tab "Hồ sơ", lúc nào cũng xem được)

| Máy | Model | Serial | Rack | IP | BMC |
|---|---|---|---|---|---|
| SRV-APP05 | Nebula N2 | NBN2-7F31 | R02 U7–U8 | 10.20.30.65 | 10.20.40.65 |
| SRV-APP06 | Nebula N2 | NBN2-7F38 | R02 U5–U6 | 10.20.30.66 | 10.20.40.66 |

- RAM mỗi máy: 8 thanh `NB-M32R` (32 GB DDR4-3200 RDIMM 2Rx4), khe A1–A4 và B1–B4, tổng 256 GB.
- Quy tắc khe: mỗi CPU có 8 khe. A1–A4/B1–B4 là khe lẫy trắng; A5–A8/B5–B8 là khe lẫy đen, để trống. Cùng kênh: A1+A5, A2+A6, A3+A7, A4+A8 (B giống vậy). Khe đen chỉ dùng khi khe trắng cùng kênh đã có thanh. Không trộn RDIMM với LRDIMM.
- Thứ tự khe thật trên bo, nhìn từ trên xuống khi đứng trước rack, từ trái sang phải: `A5 A1 A6 A2 [CPU1] A3 A7 A4 A8 | B5 B1 B6 B2 [CPU2] B3 B7 B4 B8`. Sơ đồ này cũng in trên nắp máy.
- Cụm web `web-noi-bo`: SRV-APP05 và SRV-APP06, mỗi máy đủ sức gánh một mình.
- Bảng tên nút trên iDRAC / iLO (mục 9).

## 3. Trạng thái ban đầu
- Cả hai máy chạy, đủ hai dây nguồn, nằm trong rack, đậy nắp, đủ tấm dẫn gió, đèn định vị tắt. Hai máy cùng model; mặt trước có nhãn tên, mặt sau KHÔNG có nhãn.
- SRV-APP05: thanh `dimm-a3` ở A3 hỏng và đã bị tắt từ lần khởi động 03:16, nên máy còn nhận 224 GB. SRV-APP06: tốt.
- Nhật ký BMC của SRV-APP05 (lưu theo thứ tự thời gian, hiển thị mới nhất ở trên). "Chờ xử lý" là cờ `open` của mục:

| Lúc | Mức | Nội dung | Chờ xử lý |
|---|---|---|---|
| 2026-11-04 02:10 | Cảnh báo | DIMM B2: số lỗi ECC tự sửa được vượt ngưỡng. | không |
| 2026-11-04 22:05 | Thông tin | DIMM B2: tự sửa lúc khởi động thành công. | không |
| 2026-12-13 23:41 | Cảnh báo | DIMM A3: số lỗi ECC tự sửa được vượt ngưỡng. | có |
| 2026-12-16 03:12 | Nghiêm trọng | DIMM A3: lỗi nhiều bit, không sửa được. | có |
| 2026-12-16 03:12 | Nghiêm trọng | Hệ thống khởi động lại vì lỗi bộ nhớ. | có |
| 2026-12-16 03:16 | Nghiêm trọng | DIMM A3: tự sửa lúc khởi động không thành công, thanh RAM đã bị tắt. | có |
| 2026-12-16 03:17 | Thông tin | Hệ điều hành đã khởi động. | không |

- Nhật ký SRV-APP06: chỉ `2026-10-20 22:14 | Thông tin | Hệ điều hành đã khởi động. | không`.
- Bàn linh kiện có bốn túi chống tĩnh điện, mỗi túi một thanh; khay linh kiện hỏng trống; vòng đeo tay chống tĩnh điện chưa đeo.

| id | Nhãn | Thật ra |
|---|---|---|
| `new-r32` | `NB-M32R · 32 GB 2Rx4 DDR4-3200 RDIMM` | đúng |
| `new-l32` | `NB-M32L · 32 GB 4DRx4 DDR4-3200 LRDIMM` | sai loại |
| `new-r16` | `NB-M16R · 16 GB 1Rx4 DDR4-2933 RDIMM` | sai dung lượng, chậm hơn |
| `new-d5` | `NB-M32D5 · 32 GB 2Rx8 DDR5-4800 RDIMM` | khác thế hệ, không vừa khe |

- Terminal ở laptop. Trình duyệt chưa mở BMC nào. Phiên người dùng: APP05 42, APP06 48 (tổng 90).

## 4. Thời gian
Thứ tự trong MỌI thao tác: tác dụng xảy ra trước (kể cả sự cố, tính theo số phiên lúc đó), rồi đồng hồ mới chạy số phút của thao tác, từng phút một qua một hàm `advance()` duy nhất (mỗi phút cập nhật phiên theo mục 5).

| Thao tác | Phút |
|---|---|
| Xem trang BMC, đánh dấu nhật ký, đèn định vị, mọi lệnh đọc, `lb`, `ssh`, `exit` | 0 |
| `wait n` (n nguyên, 1–60) | n |
| Mọi thao tác tay trên rack; tắt mềm; ngắt nguồn; `shutdown` | 1 |
| Khởi động (bật, khởi động lại, `reboot`) | 4; hoặc 9 nếu cách bố trí RAM đã khóa khác lần khởi động trước |

Khởi động chạy trọn trong một thao tác: các mục nhật ký của bước kiểm tra ghi ở phút bắt đầu, "Hệ điều hành đã khởi động." và việc vào lại cụm xảy ra ở phút cuối. Máy dừng ở bước kiểm tra cũng tốn từng ấy phút.

## 5. Cụm web (`lb`)
Mỗi máy có cờ `inPool` (ban đầu true). Trạng thái hiện ra:
- hệ điều hành không chạy → `DOWN`
- chạy, `inPool` → `ACTIVE`
- chạy, không `inPool`, còn phiên → `DRAINING`; hết phiên → `DRAINED`

Lệnh: `lb drain X` đặt `inPool=false`; `lb enable X` đặt `inPool=true`. Đặt lại giá trị đang có → từ chối ("srv-app05 đã ở ngoài cụm rồi." / "srv-app05 đang ở trong cụm rồi."). Được phép enable/drain cả khi máy DOWN; máy DOWN có `inPool` thì khởi động xong tự thành ACTIVE.

Phiên, mỗi phút trong `advance()`:
- Cả hai ACTIVE: APP05 tiến 5 về phía 42 (tăng hoặc giảm); APP06 = 90 − APP05.
- Đúng một máy ACTIVE: máy kia nếu DRAINING thì giảm 5 (tối thiểu 0); máy ACTIVE = 90 − máy kia.
- Không máy nào ACTIVE: máy DRAINING giảm 5; không ai nhận thêm.

Ngay khi trạng thái đổi (không chờ hết phút):
- Máy ngừng chạy khi còn phiên → `users-cut` (kèm số phiên), phiên của nó về 0; máy kia nếu ACTIVE thì nhận đủ 90.
- Vừa chuyển từ "có máy ACTIVE" sang "không máy nào ACTIVE" (tắt máy hoặc `lb drain`) → `service-down`.

Ghi nhận cho điểm 7: mỗi lần SRV-APP05 chuyển từ không ACTIVE sang ACTIVE, lưu `joined05Checked = đã xem RAM kể từ lần khởi động gần nhất VÀ lần khởi động đó nhận 256 GB`. Rút ra, xem lại rồi enable lại là sửa được.

## 6. Lệnh
Laptop, dấu nhắc `admin@laptop:~$ `; server, dấu nhắc `admin@srv-app05:~$ ` (hoặc `srv-app06`). Tên máy và IP trong hồ sơ dùng được như nhau; tên không phân biệt hoa thường. Lệnh sai cú pháp hoặc bị từ chối: `ok:false`, không đổi trạng thái.

`help` ở laptop:
```
Lệnh trên laptop:
  lb status                 xem cụm web
  lb drain <máy>            rút máy khỏi cụm, chờ hết phiên
  lb enable <máy>           đưa máy vào cụm
  ssh <máy>                 đăng nhập server
  ping <máy hoặc IP>        kiểm tra mạng
  wait <phút>               chờ thời gian trôi
  clear                     xóa màn hình
<máy> là srv-app05 hoặc srv-app06. lb là công cụ hư cấu; ngoài đời là HAProxy, NGINX, F5…
```
`help` ở server:
```
Lệnh trên server:
  hostname, uptime, free -h
  sudo dmidecode -t memory  (lọc được bằng | grep -E "mẫu")
  sudo shutdown -h now      tắt máy
  sudo reboot               khởi động lại
  wait <phút>               chờ thời gian trôi
  exit                      về laptop
```
`lb status`:
```
CỤM web-noi-bo
MÁY         TRẠNG THÁI  PHIÊN  KIỂM TRA
srv-app05   ACTIVE         42  OK
srv-app06   ACTIVE         48  OK
```
KIỂM TRA: `OK` khi hệ điều hành chạy, không thì `LỖI`. Độ rộng cột: 12, 12, 5 (canh phải), 2 dấu cách.

`lb drain srv-app05` → `srv-app05: không nhận phiên mới, còn 42 phiên.` `lb enable srv-app05` → `srv-app05: đã vào cụm.` (máy DOWN: thêm ` Máy chưa chạy nên chưa nhận phiên.`)

`ssh [admin@]X` → `Last login: Tue Dec 15 17:20:08 2026 from 10.20.30.10`. Máy không chạy: `ssh: connect to host srv-app05 port 22: No route to host` (in đúng tên/IP đã gõ). Tên lạ: `ssh: Could not resolve hostname abc: Name or service not known`. Địa chỉ BMC: `ssh: connect to host 10.20.40.65 port 22: Connection refused`.

`ping [-c n] X` (n 1–10, mặc định 4), máy trả lời:
```
PING srv-app05 (10.20.30.65) 56(84) bytes of data.
64 bytes from 10.20.30.65: icmp_seq=1 ttl=64 time=0.41 ms
…

--- srv-app05 ping statistics ---
4 packets transmitted, 4 received, 0% packet loss, time 3004ms
rtt min/avg/max/mdev = 0.410/0.410/0.410/0.000 ms
```
không trả lời: mỗi gói `From 10.20.30.10 icmp_seq=1 Destination Host Unreachable`, rồi `4 packets transmitted, 0 received, +4 errors, 100% packet loss, time 3004ms`. (`time` = (n−1)×1001+1.) BMC trả lời khi còn ít nhất một dây nguồn. Ping không trả lời vẫn là `ok:true`.

`uptime` (09:00, APP05): ` 09:00:00 up  5:43,  1 user,  load average: 0.42, 0.38, 0.35`. APP06: ` 09:00:00 up 56 days, 10:46,  1 user,  load average: 0.47, 0.44, 0.41`. Dưới 60 phút: `up 7 min`. Dưới 24 giờ: `up %2d:%02d`.

`free -h`, 224 GB:
```
               total        used        free      shared  buff/cache   available
Mem:           220Gi        30Gi       149Gi       1.1Gi        41Gi       188Gi
Swap:          8.0Gi          0B       8.0Gi
```
T = floor(GB×0.9825) (256 → 251, 224 → 220, 240 → 235); used = floor(T×0.14); buff/cache = floor(T×0.19); free = T−used−buff; available = T−used−2. Cột đầu kết thúc ở cột 20, mỗi cột sau rộng 12, canh phải. `free` không `-h`: cùng số nhân 1048576 (shared 1153434, swap 8388604).

`sudo dmidecode -t memory` (hoặc `-t 17`): đầu ra
```
# dmidecode 3.6
Getting SMBIOS data from sysfs.
SMBIOS 3.3.0 present.

```
rồi 16 khối theo thứ tự A1…A8, B1…B8, handle `0x1100`…`0x110F`, cách nhau một dòng trống, thụt bằng TAB. Khe có thanh máy nhận được:
```
Handle 0x1102, DMI type 17, 92 bytes
Memory Device
	Total Width: 72 bits
	Data Width: 64 bits
	Size: 32 GB
	Form Factor: DIMM
	Locator: A3
	Type: DDR4
	Type Detail: Synchronous Registered (Buffered)
	Speed: 3200 MT/s
	Manufacturer: Nebula
	Part Number: NB-M32R
	Rank: 2
	Configured Memory Speed: 3200 MT/s
```
Khe có thanh bị tắt hoặc sai vị trí: như trên nhưng `Configured Memory Speed: Unknown`. Khe trống, hoặc thanh nằm hờ lúc khởi động:
```
Handle 0x1104, DMI type 17, 92 bytes
Memory Device
	Total Width: Unknown
	Data Width: Unknown
	Size: No Module Installed
	Form Factor: DIMM
	Locator: A5
	Type: Unknown
	Speed: Unknown
	Part Number: Not Specified
	Configured Memory Speed: Unknown
```
Số liệu lấy từ lần khởi động gần nhất. LRDIMM: `Type Detail: Synchronous LRDIMM`, Rank 8; `new-r16`: Size 16 GB, Speed 2933, Rank 1, Configured theo tốc độ chung. Nhận một lần `| grep [-i] [-E] <mẫu>`: mẫu có hoặc không nháy, `|` hoặc `\|` tách các lựa chọn, so chuỗi thường. Không khớp dòng nào: đầu ra rỗng, `ok:true`.

Tắt: `sudo shutdown -h now`, `sudo shutdown now`, `sudo poweroff`, `sudo systemctl poweroff`. Khởi động lại: `sudo reboot`, `sudo shutdown -r now`, `sudo systemctl reboot`. Cả hai: phiên ssh đóng, in
```
Connection to srv-app05 closed by remote host.
Connection to srv-app05 closed.
```
Thiếu sudo: `Failed to power off system via logind: Interactive authentication required.` / `Failed to reboot system via logind: Interactive authentication required.`; dmidecode: `/sys/firmware/dmi/tables/smbios_entry_point: Permission denied` xuống dòng `Can't read memory from /dev/mem`.

Lệnh lạ: `-bash: abc: command not found`. Lệnh Linux có thật nhưng ngoài bài (ls, cat, cd, journalctl, systemctl khác, top, ip, dmesg, lshw, sudo khác…): `journalctl: chưa được mô phỏng. Gõ help để xem các lệnh có trong bài.` `lb` trên server: `-bash: lb: command not found`.

MỌI kiểu máy ngừng chạy (rút dây, BMC, nút nguồn, sập) đều đóng phiên ssh đang mở vào máy đó.

## 7. BMC (Nebula RMC)
Trang đang mở là trạng thái của engine: `bmc: { server, page } | null`; `open_bmc { ip }` mở trang Tổng quan, `view_bmc { page }` đổi trang. Các trang: `overview`, `log`, `memory`, `power`. Mở trang nào thì coi như đã đọc trang đó của máy đó.
- Địa chỉ sai: từ chối "Không kết nối được tới <ip>.".
- Máy không còn dây nguồn nào → BMC tắt; đang mở thì `bmc = null`; mở lại bị từ chối.
- Mỗi lần khởi động một máy, nếu BMC đang mở máy đó thì chuyển về trang `power`: muốn xem số liệu mới phải bấm mở trang.

Các trang:
- **Tổng quan**: model, serial (không có tên máy), tình trạng, nguồn (Đang bật / Đang tắt / Dừng ở bước kiểm tra), RAM nhận được (GB) và tốc độ, nhiệt độ khí ra (chạy 34 °C; chạy thiếu tấm dẫn gió 71 °C; không chạy 24 °C), PSU1/PSU2 có điện hay không, công tắc **Đèn định vị**.
- **Nhật ký**: bảng mục 3; nút **Đánh dấu đã xử lý** đặt `open=false` cho mọi mục (không có mục nào chờ: từ chối). Không xóa mục nào.
- **Bộ nhớ**: 16 khe theo thứ tự A1…B8: trạng thái, dung lượng, loại, tốc độ, mã. Trạng thái `Tốt`, `Bị tắt do lỗi`, `Sai vị trí`, `Trống`. Là số liệu của lần khởi động gần nhất; máy không chạy thì ghi rõ điều đó.
- **Nguồn**: `Bật nguồn`, `Tắt mềm`, `Ngắt nguồn`, `Khởi động lại cứng` (đúng tên như bài H). Bật: chỉ khi đang tắt. Tắt mềm: chỉ khi hệ điều hành chạy. Ngắt, khởi động lại cứng: khi đang chạy hoặc dừng ở bước kiểm tra. Hỏi lại trước khi chạy (trừ Bật), nêu serial.

Tình trạng (tính từ trạng thái hiện tại):
1. `Nghiêm trọng`: dừng ở bước kiểm tra; có khe `Bị tắt do lỗi`; đang chạy mà thiếu tấm dẫn gió; hoặc còn mục Nghiêm trọng chờ xử lý.
2. `Cảnh báo`: chỉ một dây nguồn; có khe `Sai vị trí`; hoặc còn mục Cảnh báo chờ xử lý.
3. `Tốt`.
Đèn mặt trước: Tốt = xanh, còn lại = hổ phách, không còn dây nguồn = tắt.

Mục nhật ký do thao tác sinh ra (ngoài bảng này không thêm mục nào):

| Khi | Mức | Nội dung | Chờ xử lý |
|---|---|---|---|
| Rút một dây, còn dây kia | Cảnh báo | PSU1: mất điện đầu vào. | không |
| Cắm một dây khi dây kia đang có | Thông tin | PSU1: có điện trở lại. | không |
| Cắm dây đầu tiên khi chưa có dây nào | Thông tin | BMC khởi động lại sau khi mất điện. | không |
| Rút dây cuối | (BMC mất điện, không ghi) | | |
| Tắt mềm, `shutdown`, `reboot` | Thông tin | Hệ điều hành đã tắt. | không |
| Ngắt nguồn / khởi động lại cứng khi hệ điều hành chạy | Cảnh báo | Nguồn bị ngắt khi hệ điều hành đang chạy. | không |
| Sập vì chạm RAM khi đang chạy | Nghiêm trọng | Máy sập đột ngột khi đang chạy. | có |
| Mở nắp khi còn điện | Cảnh báo | Nắp máy mở khi còn điện. | không |
| Bước kiểm tra bộ nhớ và khởi động | xem mục 8 | | |

## 8. Thao tác tay trên rack
Tay cầm một thanh RAM một lúc. Tháo/lắp nắp, tấm dẫn gió, kéo/đẩy máy cần tay trống. Nắp và tấm dẫn gió tháo ra nằm trên bàn.

Từ chối (`ok:false`, kèm giải thích, không phải sự cố): điều không làm được về vật lý hoặc rõ ràng ngoài phiếu. Làm được nhưng sai thì vẫn xảy ra và ghi sự cố.

| Thao tác | Điều kiện (không đủ thì từ chối) | Kết quả, sự cố |
|---|---|---|
| Nút nguồn mặt trước | | Đang chạy: tắt mềm. Đang tắt, có điện: khởi động. Không có điện: `ok:true`, "Nhấn nút không có phản ứng.". Dừng ở bước kiểm tra: tắt |
| Nút định vị mặt trước | còn điện | Bật/tắt đèn xanh dương ở cả mặt trước và mặt sau (giống công tắc trên BMC). Mất hết điện: đèn tắt và giữ trạng thái tắt |
| Rút/cắm dây PSU1, PSU2 | máy nằm trong rack: "Máy đang kéo ra, đầu dây PSU nằm sâu trong rack nên không với tới. Đẩy máy vào rồi làm." | Rút dây cuối khi hệ điều hành chạy: `dirty-off`. Rút dây nào của APP06 cũng là `wrong-cord` |
| Kéo máy ra trên ray | chỉ APP05. APP06: "Nhãn mặt trước ghi SRV-APP06, máy đang phục vụ. Phiếu không yêu cầu mở máy này." | Có tay đỡ cáp nên kéo ra khi còn cắm dây vẫn được |
| Đẩy máy vào | nắp đã đậy | |
| Đeo / tháo vòng chống tĩnh điện | | |
| Mở nắp | đã kéo ra | Còn dây nào cắm: `lid-live` |
| Đậy nắp | nắp đang mở | Luôn trả lời "Nắp đã đậy." kể cả khi thiếu tấm dẫn gió |
| Nhấc / đặt tấm dẫn gió | nắp mở | Đặt lại được kể cả khi còn thanh nằm hờ |
| Mở lẫy một thanh | nắp mở, tấm dẫn gió đã nhấc, khe có thanh đã khóa, tay trống | chạm RAM; thanh thành nằm hờ |
| Nhấc thanh ra | như trên, thanh nằm hờ, tay trống | chạm RAM |
| Đặt thanh vào khe | nắp mở, tấm dẫn gió đã nhấc, đang cầm thanh, khe trống. `new-d5`: từ chối "Khuyết trên thanh lệch với gờ trong khe. Thanh này khác thế hệ, đừng ấn mạnh." | chạm RAM; thanh nằm hờ |
| Ấn thanh xuống | nắp mở, tấm dẫn gió đã nhấc, thanh nằm hờ | chạm RAM; khóa, "Hai lẫy bật vào khớp." |
| Cầm thanh trên bàn / trong khay hỏng | tay trống | chạm RAM |
| Đặt thanh xuống bàn / khay hỏng | đang cầm | |

"Chạm RAM": chưa đeo vòng → `no-esd`. Bốn thao tác chạm RAM trong máy khi còn dây nguồn cắm → `dimm-live`; nếu hệ điều hành đang chạy thì máy sập ngay (thêm `dirty-off`, hậu quả theo mục 5) rồi thao tác vẫn hoàn thành.

Sự cố ghi `{code, message, minute}`. `users-cut` và `service-down` ghi mỗi lần xảy ra; các mã khác ghi một lần. Mã: `users-cut`, `service-down`, `dirty-off`, `wrong-cord`, `lid-live`, `dimm-live`, `no-esd`, `no-shroud`, `open-run`. Message nói hậu quả và lẽ ra nên làm gì.

### Khởi động
Cần ít nhất một dây nguồn. Theo thứ tự:
1. Nắp đang mở → `open-run`. Thiếu tấm dẫn gió → `no-shroud` và mục Nghiêm trọng, chờ xử lý: "Nhiệt độ khí ra vượt ngưỡng."
2. Xếp loại từng khe theo các thanh ĐÃ KHÓA (thanh nằm hờ không tính, khe báo `Trống`):
   - Khe đen mà khe trắng cùng kênh không có thanh đã khóa → `Sai vị trí`; Cảnh báo, chờ xử lý: "DIMM A7: sai thứ tự lắp, thanh RAM không được dùng."
   - Còn lại, thanh hỏng → `Bị tắt do lỗi`; Nghiêm trọng, chờ xử lý: "DIMM A3: tự sửa lúc khởi động không thành công, thanh RAM đã bị tắt."
   - Còn lại → `Tốt`. Khe trắng có thanh bị tắt vẫn tính là "có thanh" cho khe đen cùng kênh.
3. Trong các thanh `Tốt` có cả RDIMM và LRDIMM → dừng ở bước kiểm tra; Nghiêm trọng, chờ xử lý: "Cấu hình bộ nhớ không hợp lệ: trộn RDIMM và LRDIMM. Máy dừng ở bước kiểm tra."
4. Không có thanh `Tốt` nào → dừng; Nghiêm trọng, chờ xử lý: "Không có bộ nhớ dùng được. Máy dừng ở bước kiểm tra."
5. Tổng GB = tổng các thanh `Tốt`; tốc độ = thấp nhất trong đó (dừng ở bước kiểm tra: 0 GB, tốc độ "không rõ"). Tổng khác lần khởi động trước → Thông tin: "Bộ nhớ thay đổi: 224 GB → 256 GB."
6. Không dừng → hệ điều hành chạy, Thông tin "Hệ điều hành đã khởi động."

`reboot`/khởi động lại cứng: máy ngừng chạy trước (mục 5, mục nhật ký ở mục 7), rồi khởi động. Khởi động lại cứng hoặc Ngắt nguồn khi hệ điều hành chạy → `dirty-off`. APP06 theo cùng luật (RAM của nó không đổi).

## 9. Tên nút ngoài đời (dữ liệu dùng chung cho bài H và I: `src/shell/bmc-names.ts`)
Hiện chữ nhỏ dưới nút/mục: `iDRAC: … · iLO: …`. Tên nút của Nebula RMC giữ nguyên. Phần sửa bài H do lead làm, chỉ thêm chữ phụ, không đổi hành vi.

| Trong bài | iDRAC9 | iLO 5 |
|---|---|---|
| Bật nguồn | Power On System | Momentary Press |
| Tắt mềm | Graceful Shutdown | Momentary Press |
| Ngắt nguồn | Power Off System | Press and Hold |
| Khởi động lại cứng | Reset System (warm boot) | Reset |
| Nhật ký | System Event Log, Lifecycle Log | Integrated Management Log |
| Đánh dấu đã xử lý | không có nút tương đương; Clear Log xóa hẳn System Event Log | Mark as Repaired |
| Bộ nhớ | trang Memory | trang Memory |
| Đèn định vị | System ID LED | UID |
| Console từ xa | Virtual Console | Integrated Remote Console |
| Ổ ảo | Virtual Media | Virtual Media |
| CD ảo một lần | Boot Once | One-Time Boot |

## 10. Đóng phiếu và chấm điểm
Ghi chú tự do (không rỗng). Đóng lúc nào cũng được, sau đó không thao tác thêm. Tiêu chí:

1. `diagnose`: trước lần đầu SRV-APP05 ngừng chạy, đã đọc nhật ký BMC của nó và tình trạng từng khe (trang Bộ nhớ, hoặc `dmidecode` trên máy đó).
2. `drain`: không có `users-cut`, `service-down`.
3. `shutdown`: không có `dirty-off`, `lid-live`, `dimm-live`.
4. `esd`: không có `no-esd`.
5. `memory`: A1–A4, B1–B4 đều có thanh `NB-M32R` không hỏng, đã khóa; khe đen trống; lần khởi động gần nhất nhận đúng cách bố trí này, 256 GB.
6. `closed-up`: tấm dẫn gió đã đặt, nắp đậy, máy nằm trong rack, đủ hai dây; không có `no-shroud`, `open-run`.
7. `verified`: SRV-APP05 đang ACTIVE và `joined05Checked`.
8. `log`: không còn mục nào chờ xử lý trên SRV-APP05, tình trạng Tốt; đèn định vị cả hai máy tắt.
9. `faulty-part`: khay linh kiện hỏng có đúng một thanh, là `dimm-a3`.
10. `other-server`: SRV-APP06 đang ACTIVE, đủ hai dây, chưa từng ngừng chạy; không có `wrong-cord`.
11. `note`: có khe `A3` và một trong các chữ RAM, DIMM, "bộ nhớ" (không phân biệt hoa thường, NFC; `A30`, `BA3` không tính là `A3`).

Không trừ điểm khi hoán đổi thanh giữa các khe để thử: lỗi đi theo thanh. Màn kết quả nhắc: bản giản lược; quy tắc khe, cách tự sửa và tên thông báo khác nhau theo hãng, thế hệ; ngoài đời hỏi hãng về bảo hành và cập nhật firmware theo khuyến cáo.

## 11. Gợi ý
Ba mức theo trạng thái hiện tại, mỗi gợi ý một bước: chẩn đoán → rút khỏi cụm, chờ hết phiên → bật đèn định vị → tắt → rút dây → kéo ra → mở nắp → vòng → tấm dẫn gió → thay thanh → đậy lại → đẩy vào → cắm dây → bật → kiểm tra → đánh dấu → đưa về cụm → tắt đèn → đóng phiếu. Làm sai ở đâu thì gợi ý đường sửa ở đó. Làm theo gợi ý từ trạng thái nào cũng phải đi tới đóng phiếu.

## 12. Giao diện
Toàn màn hình như bài E: cảnh 3D chính, ngăn trượt với tab Phiếu, Hồ sơ, BMC, Terminal, Gợi ý; nút Thu nhỏ; nút "Chờ 5 phút" (= `wait 5`); giờ mô phỏng luôn thấy.

Cảnh 3D: đoạn rack có hai máy N2 giống nhau. Mặt trước: khay ổ, nhãn tên, nút nguồn có đèn, đèn tình trạng, nút định vị, hai tay kéo. Mặt sau: hai PSU mỗi máy, dây vào PDU A/B, đèn định vị, số U trên cột rack, không có nhãn tên. Máy kéo ra trên ray. Nắp có sơ đồ khe. Bên trong: hàng quạt, tấm dẫn gió, hai CPU có tản nhiệt, 16 khe RAM có nhãn, lẫy trắng/đen. Bàn linh kiện: túi RAM có nhãn, nắp và tấm dẫn gió khi đã tháo, vòng tay. Khay linh kiện hỏng.

### Góc nhìn
| id | Nút | Dùng được khi | Thấy gì |
|---|---|---|---|
| `front` | Mặt trước | luôn | Mặt trước hai máy; khi APP05 kéo ra vẫn thấy và bấm được mặt trước cả hai |
| `rear` | Mặt sau | luôn | PSU, dây, đèn định vị |
| `inside` | Bên trong | APP05 đã kéo ra | Nhìn từ trên xuống toàn máy APP05 (nắp, hoặc bên trong) |
| `cpu1`, `cpu2` | CPU1, CPU2 | APP05 đã kéo ra và nắp mở | Cận cảnh 8 khe của CPU đó, đọc được nhãn khe |
| `table` | Bàn linh kiện | luôn | Bàn và khay hỏng |
| `all` | Toàn cảnh | luôn | Rack và bàn, không có đích thao tác |

Nút chưa dùng được thì mờ đi, có lời giải thích. Trạng thái đổi làm góc nhìn hiện tại hết dùng được: nắp đậy → `inside`; máy đẩy vào → `front`.

### Đích thao tác
| Đích | Góc nhìn | Có khi | Thao tác |
|---|---|---|---|
| `rail-app05` | front, inside | luôn (inside: máy đã kéo ra) | `slide_out` / `slide_in` |
| `rail-app06` | front | luôn | `slide_out` (engine từ chối) |
| `power-app05`, `power-app06` | front | luôn | `press_power` |
| `locator-app05`, `locator-app06` | front | luôn | `set_locator` (đảo) |
| `cord-app05-1`, `-2`, `cord-app06-1`, `-2` | rear | luôn | `unplug_cord` / `plug_cord` |
| `lid` | inside | nắp đậy | `remove_lid` |
| `shroud` | inside, cpu1, cpu2 | nắp mở, còn tấm dẫn gió | `remove_shroud` |
| `slot-A1`…`slot-B8` | inside, cpu1 (A), cpu2 (B) | nắp mở, tấm dẫn gió đã nhấc | đang cầm thanh → `insert_dimm`; tay trống: thanh đã khóa → `release_dimm`; nằm hờ → hiện hai nút "Nhấc ra" (`pull_dimm`) / "Ấn xuống" (`press_dimm`); trống → thông báo "Khe A5 đang trống." |
| `dimm-<id>` | table | thanh nằm trên bàn hoặc trong khay | `take_dimm` |
| `parts-table`, `faulty-bin` | table | đang cầm thanh | `put_dimm` |
| `strap` | table | luôn | `set_strap` (đảo) |
| `lid-stored` | table | nắp đang tháo | `replace_lid` |
| `shroud-stored` | table | tấm dẫn gió đang tháo | `replace_shroud` |

Mọi đích đang có phải nằm trong khung và không bị vật khác che ở góc nhìn của nó, trên canvas của màn 1366×768 và 390×844, ở mọi trạng thái (kéo ra/đẩy vào, nắp, tấm dẫn gió). Trên 390 px, khe trong `cpu1`/`cpu2` rộng ít nhất 22 px. Khi đang cầm thanh, tay và thanh không che đích.
