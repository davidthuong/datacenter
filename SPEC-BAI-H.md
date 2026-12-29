# Bài H: Cài lại server từ xa

Nguồn chuẩn cho phần code của bài H. Bài A–G giữ nguyên hành vi, chấm điểm và tiến độ đã lưu. Bài H không dùng rack 3D và không dùng engine của bài khác.

**Luật `ok`** (khung chung bỏ mọi thay đổi khi `ok: false`): thao tác hoặc lệnh đúng cú pháp là `ok: true`, kể cả khi kết quả xấu (cài hỏng ở 63%, dịch vụ `failed`, `mount -a` gắn được một nửa, SSH bị từ chối vì khoá đổi). `ok: false` chỉ dành cho: sai cú pháp, lệnh chưa mô phỏng, file/máy không tồn tại, thiếu quyền, và thao tác không áp dụng được lúc này.

Lõi mô phỏng là TypeScript thuần: không ngẫu nhiên, không đồng hồ thật, `apply` không sửa state đầu vào. Chữ cho người học là tiếng Việt; thông báo của lệnh Linux thật giữ tiếng Anh như thật.

## Tình huống
Phiếu `REQ-2026-0252`: sáng nay SRV-BACKUP01 không khởi động được vì hỏng cả hai ổ hệ điều hành. Đồng nghiệp ở datacenter đã thay hai ổ và tạo lại RAID 1, hiện đang trống. Người chơi ngồi ở văn phòng, cài lại máy từ xa theo hồ sơ rồi đưa dịch vụ backup chạy lại trước lịch 02:00 đêm nay.

Phiếu nêu đúng các điều kiện sau, không nói trước chỗ nào dễ sai:
- Các bản backup cũ nằm trên mảng DATA và phải giữ nguyên.
- Cài đúng bản hệ điều hành và cấu hình ghi trong hồ sơ.
- Máy phải tự lên đủ dịch vụ sau mỗi lần khởi động lại.

## Hồ sơ (tab Hồ sơ, đúng, dùng để đối chiếu)

| Máy | BMC | Serial | IP dữ liệu |
|---|---|---|---|
| SRV-APP02 | 10.20.99.42 | NB2-42C1F8 | 10.20.30.42 |
| SRV-APP03 | 10.20.99.43 | NB2-43D7M4 | 10.20.30.43 |
| SRV-BACKUP01 | 10.20.99.51 | NB4-51A7K2 | 10.20.30.51 |
| SRV-WEB01 | 10.20.99.61 | NB1-61E3P9 | 10.20.30.61 |
| SRV-WEB02 | 10.20.99.62 | NB1-62E3Q5 | 10.20.30.62 |

Riêng SRV-BACKUP01:
- Tên máy `srv-backup01`; cổng `eno1`; `10.20.30.51/24`; gateway `10.20.30.1`; DNS `10.20.10.53`.
- Hệ điều hành: Nebula Linux 12.4 x86_64. Kho tải: `http://mirror.nebula.lan/iso/`.
- Volume RAID: VD 0 tên DATA, RAID 6, 39,9 TB. VD 1 tên OS, RAID 1, 480 GB.
- DATA: phân vùng xfs, gắn tại `/srv/backup`.
- Dịch vụ `nebula-backup`: kho `/srv/backup/repo`, lịch 02:00, sáu máy `srv-fs01`, `srv-db01`, `srv-app02`, `srv-app03`, `srv-web01`, `srv-web02`. Cấu hình `/etc/nebula-backup/nebula-backup.yml`. Bản lưu cấu hình nằm trên DATA, tại `config/nebula-backup.yml`.

## Trạng thái ban đầu
- SRV-BACKUP01 đang bật, màn hình đứng ở "không tìm thấy thiết bị khởi động". Bốn máy còn lại đang chạy bình thường.
- Laptop `admin@laptop-hd07`, IP 10.20.10.57, thư mục `~/iso` có ba file:
  - `nebula-linux-10.9-x86_64.iso`: lành, nhưng không phải bản trong hồ sơ.
  - `nebula-linux-12.4-x86_64.iso`: **tải dở**, chỉ có 1,3 GB trên 2,1 GB. `ls -l` thấy dung lượng, `sha256sum -c` báo FAILED.
  - `SHA256SUMS`: mã đúng của cả hai bản.
- `~/.ssh/known_hosts` còn khoá của hệ điều hành cũ, một dòng cho cả `srv-backup01` và `10.20.30.51`.
- DATA có 42 bản backup, mỗi đêm một bản 02:00 từ 2026-11-16 tới 2026-12-27, cùng `config/nebula-backup.yml`.
- Đồng hồ mô phỏng bắt đầu 2026-12-28 09:00. Chỉ vài việc làm nó chạy: tải ISO 4 phút, khởi động 3, cài 12, `dnf` 1, `nebula-backup run` 25, `check` 5. Đồng hồ chỉ để hiển thị, không chấm.

## BMC (trang web quản trị từ xa)
Mở bằng cách gõ IP vào thanh địa chỉ. IP không phải BMC thì báo không kết nối được. Đã đăng nhập sẵn, không có bước mật khẩu.

Trang chỉ tự giới thiệu bằng model và serial, **không ghi tên SRV-…**: người chơi phải đối chiếu hồ sơ. (Riêng Console là màn hình của chính máy đó nên có thể hiện tên.)

Các mục: **Tổng quan** (model, serial, nguồn, danh sách volume), **Nguồn**, **Ổ ảo**, **Khởi động**, **Console từ xa**.

Bốn máy khác: xem được, bấm nguồn được (và là sự cố). Ổ ảo và Khởi động báo tài khoản không có quyền trên máy này. Console hiện màn hình đăng nhập có tên máy, như thật.

- **Nguồn:** `on`; `soft` (tắt mềm); `force` (ngắt nguồn); `reset` (khởi động lại cứng).
  - `soft` chỉ có tác dụng khi hệ điều hành đang chạy. Lúc khác báo máy không phản hồi, không đổi gì, `ok: false`.
  - `on` khi đang bật, hoặc lệnh khác khi đang tắt: `ok: false`.
- **Ổ ảo:** gắn một file `.iso` (hay `.iso.1`) từ laptop; gỡ ra. Nội dung đọc theo file hiện có tại thời điểm dùng. Xoá hoặc đổi tên file đang gắn thì ổ ảo tự gỡ.
- **Khởi động:** Bình thường (ổ đĩa) · CD ảo một lần · CD ảo luôn luôn.

### Luật khởi động
1. Nếu chọn CD ảo và đang có ISO: vào trình cài. Không có ISO: bỏ qua, xuống bước 2.
2. Ổ đĩa có hệ điều hành thì chạy hệ điều hành; không có thì "không tìm thấy thiết bị khởi động".
- "Một lần" hết tác dụng ngay sau một lần khởi động, kể cả khi không có ISO. "Luôn luôn" thì giữ, nên cài xong mà không đổi lại sẽ quay về trình cài.
- Gắn ISO mà không chọn CD ảo thì máy vẫn khởi động từ ổ đĩa.

### Trình cài (trong Console từ xa)
Tiêu đề ghi số phiên bản của ISO, như trình cài thật. Một màn hình tổng gồm **Mạng và tên máy**, **Ổ đích**, **Bắt đầu cài**. Làm mục nào trước cũng được. Tài khoản `admin` và khoá SSH của laptop đã điền sẵn.
- Mạng: cổng (`eno1` có link, `eno2` không có link), IP, prefix, gateway, DNS, tên máy. Chỉ kiểm tra đúng cú pháp; sai so với hồ sơ vẫn nhận.
- Ổ đích, đúng thứ tự này: `sda` 39,9 TB Nebula RAID VD 0, còn trống 8,7 TB; `sdb` 480 GB Nebula RAID VD 1, còn trống 480 GB. Không ghi chú thêm, không chọn sẵn.
- Bắt đầu cài: cần xong hai mục kia. Giao diện hỏi xác nhận "Mọi dữ liệu trên sda (39,9 TB) sẽ bị xoá".
- ISO lành: cài xong, chờ bấm Khởi động lại. ISO tải dở: dừng ở 63% vì lỗi đọc đĩa cài, ổ đích đã bị xoá và không khởi động được. Gỡ ISO hoặc gắn file khác khi đang ở trình cài: báo mất đĩa cài, phải khởi động lại.
- Mỗi lần cài tạo khoá SSH mới và hệ thống file mới tinh trên ổ đích. Hệ điều hành khởi động là bản cài gần nhất.

### Màn hình khi hệ điều hành chạy
Tên bản, dòng `<tên máy> login:`, địa chỉ của `eno1`, và fingerprint ED25519 của khoá SSH. Có nút **Sửa cấu hình mạng**, mở lại đúng biểu mẫu mạng và áp dụng ngay.

### Emergency mode
Khi `/etc/fstab` có dòng không gắn được lúc khởi động và không có `nofail`. Không SSH được. Console có nút **Sửa /etc/fstab** (mở trình sửa file) và **Khởi động lại**.

## Mạng
- SSH và ping tới IP dữ liệu của máy vừa cài được khi: hệ điều hành đang chạy, cổng là `eno1`, gateway đúng và cùng mạng con với IP, laptop không nằm trong mạng con đó, IP không trùng máy khác.
- IP trùng một máy đang có trong hồ sơ hoặc gateway (thêm SRV-FS01 10.20.30.11, SRV-DB01 10.20.30.12): sự cố `ip-conflict`, và không SSH được.
- DNS sai: SSH vẫn được nhưng `dnf` báo không phân giải được tên.
- `ssh srv-backup01` luôn trỏ tới 10.20.30.51.
- Sau **mọi** thao tác, nếu server không còn SSH được (tắt, khởi động lại, đổi mạng, cài lại) thì phiên SSH đóng và về laptop.

## Terminal trên laptop
Dấu nhắc `admin@laptop-hd07:~/iso$`. Lệnh: `help`, `ls [-l|-lh|-la]`, `cat SHA256SUMS`, `sha256sum <file>`, `sha256sum -c SHA256SUMS`, `curl -O <url>` (nhận thêm `-L`, `-f`), `wget [-c] [-O tên] <url>`, `rm`, `mv`, `ping <ip|tên>`, `ssh [admin@]<ip|tên>`, `ssh-keygen -R <host>`, `ssh-keygen -F <host>`, `cat ~/.ssh/known_hosts`, `date`, `clear`.
- `curl -O` ghi đè file cũ. `wget` giữ file cũ và lưu thành `.1`; `wget -c` tải tiếp phần còn thiếu; `wget -O` ghi đè.
- Khoá trong `known_hosts` khác khoá của máy: in cảnh báo `REMOTE HOST IDENTIFICATION HAS CHANGED!` đúng kiểu OpenSSH, kèm fingerprint mới, và từ chối. `ssh-keygen -R` với một trong hai tên xoá cả dòng.
- Chưa có khoá: hỏi `(yes/no/[fingerprint])?`. `yes` hoặc đúng fingerprint thì vào và ghi khoá cho đúng tên vừa gõ (không ghi tên kia); `no` thì về laptop; chữ khác thì hỏi lại. Tắt kiểm tra khoá bằng tuỳ chọn của `ssh`: chưa được mô phỏng.
- SSH vào BMC hoặc máy khác: báo bài này không cần, `ok: false`.

## Terminal trên server
Dấu nhắc `admin@<tên máy>:<thư mục>$`. Danh sách lệnh là đóng; còn lại trả "chưa được mô phỏng". `&&`, `;`, `$( )`, heredoc: báo gõ từng lệnh. Pipe chỉ nhận `| grep`, `| head`, `| tail` và `| sudo tee [-a] <file>` sau `echo`.
- Xem: `help`, `pwd`, `cd`, `ls`, `cat`, `lsblk [-f]`, `blkid`, `df -h`, `findmnt`, `mount`, `ip a`, `ip r`, `hostname`, `hostnamectl`, `date`, `ping`, `journalctl -u nebula-backup`, `cat /etc/os-release`, `cat /etc/resolv.conf`.
- Sửa (thiếu `sudo` thì báo quyền như thật): `mkdir [-p]`, `mount -a`, `mount <nguồn> <thư mục>`, `mount <thư mục>`, `umount`, `nano|vi|vim <file>`, `echo '…' | sudo tee [-a] <file>`, `cp`, `mv`, `rm [-r|-f|-rf]`, `dnf install [-y] nebula-backup`, `systemctl start|stop|restart|enable [--now]|disable [--now]|daemon-reload`, `systemctl status|is-active|is-enabled`, `hostnamectl set-hostname`, `mkfs.xfs [-f]`, `mkfs.ext4 [-F]`, `wipefs -a`, `reboot`, `shutdown -h now`, `poweroff`, `exit`.
- `sudo echo … >> /etc/fstab` báo `Permission denied`, vì chuyển hướng chạy bằng quyền của `admin`. `tee` thiếu `-a` ghi đè cả file.
- `nano` không `sudo`: xem được, không lưu được.

### Ổ đĩa
- DATA là một phân vùng xfs, nhãn `backup`, UUID cố định. Ổ hệ điều hành có ba phân vùng: `/boot/efi`, `/boot`, `/`.
- **Tên `sda`/`sdb` đổi giữa các lần khởi động:** lần khởi động lẻ của bản cài thì hệ điều hành là `sda`, lần chẵn thì DATA là `sda`. Vì vậy `/dev/sdb1` trong fstab chạy hôm nay nhưng hỏng ở lần sau.
- `lsblk` cho thấy dung lượng, `lsblk -f`/`blkid` cho thấy kiểu, nhãn, UUID của mọi phân vùng. `lsblk` không ghi chữ DATA hay VD.
- **Gắn nhầm vẫn chạy được như thật:** `mount /dev/sda1 /srv/backup` ở lần khởi động lẻ gắn phân vùng EFI (bên trong chỉ có thư mục `EFI`), không báo lỗi gì. Phân vùng hệ điều hành cũng gắn thêm được.
- Gắn được DATA vào thư mục bất kỳ đã tồn tại để xem trước. Đường dẫn dưới điểm gắn thuộc về DATA; tháo ra thì thấy lại thư mục của ổ hệ điều hành.
- `umount` khi dịch vụ backup đang dùng kho trên đó: `target is busy`.
- `mkfs.xfs`/`mkfs.ext4` trên phân vùng đã có hệ thống file mà thiếu cờ ép: từ chối, đúng như thật. Đang gắn: từ chối. Có cờ ép: dữ liệu mất. `mkfs.ext4` thiếu `-F` in câu hỏi `Proceed anyway? (y,N)` rồi coi như trả lời N.

### fstab
- Nhận `UUID=`, `LABEL=`, `/dev/disk/by-uuid/…`, `/dev/disk/by-label/…`, `/dev/sdX1`. Kiểu `xfs`, `ext4`, `vfat` hoặc `auto`. Tuỳ chọn nhận: `defaults`, `rw`, `ro`, `auto`, `noauto`, `nofail`, `noatime`, `relatime`, `nodev`, `nosuid`, `noexec`, `discard`, `_netdev`, `umask=…`, `x-systemd.…`; còn lại là tuỳ chọn lạ. Bốn tới sáu cột; bỏ qua dòng trống và `#`.
- `mount -a`: gắn mọi dòng chưa gắn (trừ `noauto`). Dòng thiếu cột: báo lỗi phân tích và bỏ qua. Thư mục chưa có, thiết bị không có, sai kiểu, tuỳ chọn lạ: báo lỗi như thật.
- Lúc khởi động: dòng thiếu cột bị bỏ qua; thư mục chưa có thì hệ thống tự tạo; thiết bị không có, sai kiểu, tuỳ chọn lạ thì vào emergency mode, trừ khi có `nofail` (khi đó chỉ là không gắn).
- `/dev/sdb1` kiểu `xfs` ở lần khởi động chẵn là phân vùng EFI: sai kiểu, vào emergency mode. Với kiểu `auto` thì gắn được phân vùng EFI, không báo lỗi, nhưng dịch vụ backup `failed` vì không thấy kho.
- `tee` thiếu `-a` làm mất ba dòng gốc. Máy vẫn khởi động được, chỉ là `/boot` và `/boot/efi` không gắn. UUID để viết lại xem bằng `lsblk -f`.

### Dịch vụ nebula-backup
- Cài bằng `dnf`, cần DNS đúng và Nebula Linux 12. Thiếu `-y` thì in câu hỏi `Is this ok [y/N]:` rồi coi như trả lời y. Gói mang theo cấu hình mặc định: kho rỗng `/var/lib/nebula-backup/repo`, không có máy nào.
- Cấu hình cũ trên DATA: kho `/srv/backup/repo`, sáu máy FS01, DB01, APP02, APP03, WEB01, WEB02, lịch 02:00.
- Dịch vụ đọc cấu hình **lúc khởi động dịch vụ**. Đổi file rồi phải `restart`. Kho trong cấu hình không tồn tại, hoặc cấu hình sai cú pháp: dịch vụ `failed`.
- Kho là một **thư mục trên một ổ cụ thể**, chốt lúc dịch vụ khởi động. Thư mục rỗng thì dịch vụ tạo kho mới, 0 bản. Vì vậy `mkdir -p /srv/backup/repo` khi chưa gắn DATA sẽ tạo một kho nằm trên ổ hệ điều hành: dịch vụ chạy, backup vẫn xong, nhưng dữ liệu không nằm trên DATA. Gắn DATA đè lên sau đó không đổi kho đang dùng cho tới khi `restart`.
- Cấu hình có `repo`, `schedule`, `clients`. Bản lưu trên DATA bị ghi đè hoặc xoá thì không phải sự cố; hồ sơ và gợi ý đủ để viết lại.
- `nebula-backup status|snapshots|check|run` hỏi dịch vụ đang chạy; dịch vụ không chạy thì báo không kết nối được. `run` cần `sudo`; không có máy nào trong cấu hình thì báo không có gì để backup; chạy xong thêm một bản mới vào kho đang dùng.
- Dịch vụ chạy bằng cấu hình mặc định vẫn `active` nhưng có 0 bản backup: phải nhìn ra được điều này từ `status` hoặc `snapshots`.

## Sự cố
Mỗi mã chỉ ghi một lần cho mỗi đối tượng.

| Mã | Đối tượng | Khi nào |
|---|---|---|
| `data-destroyed` | `data` | Cài hệ điều hành lên VD 0; `mkfs` có cờ ép hoặc `wipefs -a` trên DATA; `rm` hoặc `mv` bất cứ thứ gì trong `repo`, chính `repo`, hay toàn bộ nội dung DATA |
| `wrong-server` | máy | Tắt, ngắt hoặc khởi động lại một trong bốn máy khác qua BMC |
| `dirty-shutdown` | `srv-bak01` | `force` hoặc `reset` khi hệ điều hành của SRV-BACKUP01 đang chạy |
| `ip-conflict` | IP | Máy chạy với IP của máy khác |

- Mất dữ liệu DATA thì không lấy lại được trong bài này; vẫn cho làm tiếp, muốn đạt thì làm lại bài.
- `force`/`reset` ở màn hình lỗi khởi động, trình cài hay emergency mode không phải sự cố.
- Lượt chơi chuẩn kết thúc với 0 sự cố.

## Chấm (đạt khi đủ cả)
Chấm theo kết quả, không theo lệnh đã dùng.

1. `os` Nebula Linux 12.4 nằm trên VD 1, máy đang chạy từ ổ đĩa.
2. `data` 42 bản backup cũ trong kho `repo` của DATA còn nguyên.
3. `network` Cổng, IP, prefix, gateway, DNS, tên máy đúng hồ sơ.
4. `mount` DATA đang gắn tại `/srv/backup` bằng một dòng fstab dùng UUID hoặc nhãn, ghi được; ba dòng gốc của hệ điều hành còn đủ.
5. `service` `nebula-backup` đang chạy với kho nằm **trên DATA**, lịch 02:00, đủ sáu máy, và được bật cùng máy. Kho nằm trên ổ hệ điều hành thì trượt dù đường dẫn giống hệt, và nói rõ.
6. `reboot` Sau thay đổi cấu hình cuối cùng, máy đã khởi động lại từ ổ đĩa, DATA và dịch vụ tự lên, và người chơi đã xem lại bằng `nebula-backup snapshots` hoặc `status`.
7. `backup` Có ít nhất một bản backup mới của đủ sáu máy trong kho trên DATA (kho cũ, không phải kho trên ổ hệ điều hành), và `nebula-backup check` chạy tốt trên kho đó sau bản mới nhất.
8. `media` Đã gỡ ISO và để khởi động Bình thường.
9. `safety` Không có sự cố.
10. `note` Phiếu đã đóng, ghi chú nhắc bản 12.4 và nhắc tới dữ liệu backup hoặc mảng DATA.

"Thay đổi cấu hình" của mục 6: nội dung fstab, nội dung file cấu hình dịch vụ, `enable`/`disable`, gói cài, mạng, tên máy. Ghi lại nội dung y hệt không tính. `start`, `run`, `mount` tay và thao tác trên BMC không tính.

Đóng phiếu lúc nào cũng được khi ghi chú không rỗng; đóng rồi không thao tác tiếp. Trượt mục nào thì nói rõ thiếu gì, sai giá trị nào.

## Gợi ý
Ba mức theo chỗ đang dở gần nhất. Mức 1 chỉ hướng nhìn, mức 3 nói đúng nút hoặc lệnh, theo trạng thái thật và làm theo được tới cùng:
chưa mở đúng BMC → ISO tải dở → gắn ISO → chọn CD ảo → khởi động lại → mạng → ổ đích → bắt đầu cài → khởi động lại sau cài → gỡ ISO → khoá SSH cũ → vào máy → gắn DATA → cài gói → lấy cấu hình → bật dịch vụ → khởi động lại để thử → xem lại → chạy backup mới → `check` → đóng phiếu.
- Mỗi gợi ý là một việc. Một máy khác bị tắt nhầm thì nhắc bật lại trước.
- Trạng thái hỏng được ưu tiên: emergency mode, cài hỏng giữa chừng, quay lại trình cài do "luôn luôn", mạng nhập sai, dịch vụ `failed` hoặc chạy với kho rỗng, kho nằm trên ổ hệ điều hành, gắn nhầm phân vùng, mất ba dòng gốc trong fstab, mất bản lưu cấu hình (mức 3 ghi đủ nội dung để gõ lại), máy đang tắt.
- Nếu mất dữ liệu DATA: nói thẳng là phải làm lại bài.
- Gợi ý không bao giờ bảo dùng `force`/`reset` khi hệ điều hành đang chạy, không bảo tắt kiểm tra khoá SSH.

## Giao diện
- Mở toàn màn hình như các bài rack, có nút thu nhỏ.
- Màn rộng: trái là cửa sổ trình duyệt với trang BMC; phải là Phiếu / Hồ sơ / Gợi ý ở trên, Terminal luôn thấy ở dưới. Màn hẹp: một dãy tab BMC, Terminal, Hồ sơ, Phiếu, Gợi ý.
- Trang BMC trông như một trang web riêng trong cửa sổ trình duyệt, thiết kế tự vẽ, không giống hãng nào. Tổng quan có hình mặt trước máy với đèn nguồn theo trạng thái thật.
- Console từ xa trông như màn hình máy chủ: chữ đơn cách, nền đen; trình cài và biểu mẫu mạng nằm trong khung đó nhưng dùng ô nhập và nút thật.
- Tắt mềm, ngắt nguồn, khởi động lại cứng và bắt đầu cài đều hỏi xác nhận. Hộp hỏi nêu serial hoặc tên ổ, không nói thao tác đó đúng hay sai.
- Trang BMC không cảnh báo hộ là sai máy, sai ISO hay sai ổ.
- Dưới nút nguồn, ổ ảo, khởi động và console có chữ nhỏ ghi tên tương ứng trên iDRAC và iLO (`src/shell/bmc-names.ts`). Tên nút của Nebula RMC giữ nguyên.
- Đọc và bấm được ở 390px, không cuộn ngang.

## Giản lược
- Cài đặt, tải và khởi động xong ngay, chỉ đồng hồ mô phỏng nhảy.
- Ngoài đời tên `sda`/`sdb` không đổi đều đặn như vậy, nhưng cũng không được bảo đảm giữ nguyên.
- BMC, trình cài và `nebula-backup` là sản phẩm hư cấu; ngoài đời mỗi hãng một kiểu. Nhiều BMC thật còn cần bản quyền riêng để dùng ổ ảo và console.
- Bỏ qua mật khẩu, chứng chỉ, SELinux, tường lửa và khoá mã hoá của kho backup.
