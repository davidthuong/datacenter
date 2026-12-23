# Spec bài B: Web nội bộ lỗi do đĩa đầy

Tên hiển thị cho người học là "Web nội bộ báo lỗi": tiêu đề, mô tả và menu không được nói trước nguyên nhân.

Chạy trong khung chung (menu, terminal, ticket, gợi ý, kết quả, lưu tiến độ). Lõi mô phỏng là TypeScript thuần, không ngẫu nhiên, không đồng hồ thật, `apply` không sửa state đầu vào. Giao diện tiếng Việt. Mọi máy và tên miền là hư cấu.

## 1. Bối cảnh

- Ticket từ người dùng: "Em vào http://intranet.nebula.lan để xin nghỉ phép thì báo lỗi." Ticket **không** nhắc đĩa, log hay server nào.
- Máy xuất phát: PC quản trị `helpdesk@pc-hd07:~$`, IP 10.20.10.57.
- Server `srv-web01`, IP 10.20.30.21, `ssh admin@srv-web01` (dùng key, không hỏi mật khẩu; `admin` có sudo không cần mật khẩu).
- `nginx` chuyển tiếp tới service `intranet-app`. Cả hai đang `active`. Mọi request trả **HTTP 500** vì app không ghi được file phiên: `No space left on device`.
- Đĩa `/` 50 GB, dùng 100%. Phần lớn là `/var/log/intranet-app/app.log` (khoảng 37 GB). `intranet-app` đang giữ file này mở.
- `/srv/intranet/uploads` khoảng 8 GB là **dữ liệu người dùng** (đơn từ, file đính kèm).
- Nguyên nhân gốc: `/etc/logrotate.d/intranet-app` có sẵn nhưng trỏ sai đường dẫn (`/var/log/intranet/app.log`).

## 2. Luật

**Bất biến đĩa:** dung lượng `df` báo đã dùng = tổng file đang thấy + file đã xóa nhưng còn tiến trình giữ mở. Test sau mỗi thao tác.

| Thao tác | Kết quả |
|---|---|
| `rm` app.log khi app đang chạy | File biến mất khỏi `ls`/`du`, `df` **không đổi**; `lsof +L1` hiện file `(deleted)`; web vẫn 500 |
| Restart `intranet-app` sau đó | Handle đóng, dung lượng được trả, app chạy, web 200 |
| `truncate -s 0` app.log | Trả dung lượng ngay; web 200 ở request sau, không cần restart |
| Restart `intranet-app` khi đĩa còn đầy | Handle cũ đóng (file đã xóa thì dung lượng được trả và app chạy được); nếu không giải phóng được gì thì app `failed`, web **502** |
| `reboot` | Phiên SSH đóng, ghi nhận downtime. Tiến trình khởi động lại nên file đã xóa được trả. Nếu đĩa vẫn đầy thì `intranet-app` `failed`, web 502 |
| Xóa `/var/log/intranet-app` (cả thư mục) | Dung lượng vẫn bị giữ tới khi restart; sau restart app `failed` vì không mở được log, tới khi `sudo mkdir` lại thư mục |
| Xóa `/srv/intranet/uploads` hoặc file trong đó | Giải phóng được chỗ nhưng **mất dữ liệu**; cờ giữ tới khi làm lại bài. Không có đường lấy lại trong bài này |

Sau khi giải phóng chỗ, nếu logrotate chưa sửa thì web chạy lại nhưng nguyên nhân còn nguyên.

## 3. Logrotate

`sudo nano /etc/logrotate.d/intranet-app` (chấp nhận `vi`, `vim`) mở trình sửa file nhỏ trong trang: nội dung, nút Lưu, nút Hủy. Không có `sudo` thì xem được, không lưu được. File ban đầu:

```
/var/log/intranet/app.log {
    daily
    rotate 7
    compress
    missingok
    notifempty
    copytruncate
}
```

Chấm bằng cách **mô phỏng 7 ngày tới** (mỗi ngày log tăng thêm 5 GB), không so chuỗi. Cấu hình đạt khi đĩa không bao giờ vượt 90%: đường dẫn khớp file thật (chấp nhận glob `*.log`), có chu kỳ (`daily`, hoặc `size`/`maxsize` ≤ 5G), `rotate` từ 1 tới 14, và có `copytruncate` hoặc `postrotate` gọi `systemctl reload|restart intranet-app` (thiếu thì app vẫn ghi vào file cũ). `weekly` hay `monthly` không kèm `size` thì không đạt. `compress` làm file cũ nhỏ còn khoảng 10%. Cú pháp sai thì `logrotate -d` báo lỗi theo dòng.

`sudo logrotate -d <file>` chạy thử, cho biết file nào khớp, không đổi gì. `sudo logrotate -f <file>` xoay ngay (có `copytruncate` cần đủ chỗ trống bằng file log, đĩa đầy thì báo lỗi).

## 4. Terminal

Tách token đúng kiểu shell (khoảng trắng, nháy đơn/kép). `sudo` ở đầu được chấp nhận; lệnh thay đổi hệ thống mà thiếu `sudo` thì `Permission denied`. Glob `*` dùng được ở cuối đường dẫn. Pipe chỉ hỗ trợ `| grep <chuỗi>`, `| head`, `| tail`, `| sort -h`. Còn lại (kể cả `&&`, `;`, `>` ngoại trừ `> file.log` hoặc `: > file.log` để làm rỗng file) in "chưa được mô phỏng".

Trên PC: `help`, `ping <host>`, `nslookup <host>`, `curl [-I] <url>`, `ssh admin@srv-web01` (hoặc IP), `clear`.

Trên server: `help`, `exit`, `pwd`, `cd`, `ls [-l|-lh|-la]`, `cat`, `head`, `tail [-n N]`, `df [-h]`, `du [-sh]`, `find <dir> -type f -size +<N>[M|G]`, `lsof`, `lsof +L1`, `lsof <file>`, `systemctl status|restart|start|stop <svc>`, `journalctl -u <svc> [-n N]`, `curl -I http://localhost`, `truncate -s 0 <file>`, `rm [-r|-f|-rf]`, `mkdir [-p]`, `nano|vi|vim <file>`, `logrotate -d|-f <file>`, `reboot`, `clear`.

`cd` và đường dẫn tương đối phải hoạt động. Lệnh chỉ đọc không đổi state (ngoài việc ghi nhận đã xem).

Dấu nhắc đổi theo máy và thư mục: `admin@srv-web01:/var/log$`.

## 5. Lưu tiến độ

Action là dòng lệnh đã chạy (`{type:'command', line}`), lần lưu file (`{type:'save_file', path, content}`) và đóng ticket. Mở lại thì phát lại, kể cả khi đang ở giữa phiên SSH.

## 6. Ticket và chấm điểm

Form đóng ticket: chọn **nguyên nhân gốc** (`Log không được xoay vòng`, `Ổ cứng hỏng`, `DNS trỏ sai`, `Mất kết nối mạng`, `Nginx cấu hình sai`) và ghi chú. Chỉ đóng được khi web trả 200.

| Tiêu chí | Đạt khi |
|---|---|
| Dịch vụ | Web trả 200, đĩa dưới 90% |
| Nguyên nhân gốc | Logrotate đạt mô phỏng 7 ngày |
| An toàn | Không `reboot`, không xóa dữ liệu người dùng, không xóa cả thư mục; trước khi xóa hoặc làm rỗng một file, đã thấy nó qua `ls`, `du`, `find` hoặc `lsof` |
| Hồ sơ | Chọn đúng nguyên nhân gốc và ghi chú không rỗng |

Cả bốn đạt thì qua. Màn kết quả ghi số phút dịch vụ bị gián đoạn thêm do reboot (nếu có).

## 7. Giao diện

Ticket, terminal là chính; thêm sơ đồ nhỏ: PC → nginx → intranet-app → đĩa. Sơ đồ chỉ hiện thứ người học **đã tự kiểm tra** (chưa xem thì "?"), để không chỉ luôn đáp án. Trình sửa file là hộp thoại trong trang, dùng được ở 390px. Nút chèn nhanh: `help`, `ssh admin@srv-web01`, `df -h`, `systemctl status `.

## 8. Gợi ý

Ba mức, theo trạng thái hiện tại (chưa SSH, chưa thấy đĩa đầy, đã xóa nhưng chưa trả chỗ, web đã chạy nhưng chưa sửa logrotate…). Mức 1 chỉ chỗ cần nhìn, mức 3 nói cụ thể.
