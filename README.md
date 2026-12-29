# Nebula Training Systems

Web mô phỏng thao tác datacenter cho anh em IT support/helpdesk muốn lên system admin/engineer. Chạy hoàn toàn trong trình duyệt, không có backend. Thiết bị và hãng Nebula là hư cấu.

## Chơi ngay

**https://davidthuong.github.io/datacenter/** (không cần cài gì)

## Chạy trên máy

Yêu cầu Node.js 22.12 trở lên.

```bash
git clone https://github.com/davidthuong/datacenter.git
cd datacenter
npm install
npm run dev
```

Mở địa chỉ Vite hiển thị trong terminal.

## Các bài

| Bài | Nội dung | Địa chỉ |
|---|---|---|
| A | Ổ cứng hỏng trong RAID 5: thay ổ, theo dõi rebuild, đóng ticket | `#/bai/a` |
| B | Web nội bộ báo lỗi: tìm nguyên nhân trên server Linux, xử lý, không để tái diễn | `#/bai/b` |
| C | Lắp server mới vào rack 42U: cage nut, ray, nguồn, cáp, BMC, IP, nhãn | `#/bai/c` |
| D | Lắp một đợt bốn server (4U, 2U, 1U, 1U) vào rack đang chạy: chọn máy, ray, nguồn, 16 dây, ping, nhãn | `#/bai/d` |
| E | Bảo trì nóng: tìm và thay nguồn, ổ đĩa hỏng khi server đang chạy, chờ RAID 5 rebuild, đóng ticket | `#/bai/e` |
| F | Sáng nay mất mạng: lần dây sau rack 3D và gõ lệnh switch để tìm nguyên nhân, sửa về đúng hồ sơ | `#/bai/f` |
| G | Cắt điện nhánh A: đối chiếu hai nhánh nguồn, phối hợp thợ điện và theo dõi rack trong lúc bảo trì | `#/bai/g` |
| H | Cài lại server từ xa qua BMC, giữ DATA và đưa dịch vụ backup chạy lại | `#/bai/h` |
| I | Server tự khởi động lại trong đêm: đọc nhật ký BMC, rút server khỏi cụm web, mở nắp thay linh kiện hỏng | `#/bai/i` |

Mỗi bài có tiến độ riêng (lưu trong `localStorage`), gợi ý ba mức chỉ hiện khi bấm, và màn kết quả chấm theo tiêu chí. Nút **Làm lại** xóa tiến độ của bài đang mở.

## Bài C: làm việc trên rack 3D

- Mở toàn màn hình. Phiếu, gợi ý, danh sách cổng, BMC, nhãn và terminal nằm trong ngăn trượt bên phải. **Thu nhỏ** để về bố cục trang thường.
- Chọn dụng cụ ở khay rồi bấm vào đích, hoặc kéo dụng cụ vào đích: cage nut, ray trái, ray phải, tua vít, tháo.
- **Gọi đồng nghiệp**, rồi kéo server từ xe đẩy vào rack. Kéo server để đẩy vào hoặc kéo ra trên ray.
- Cắm dây bằng cách chạm hai đầu, hoặc kéo từ đầu này sang đầu kia khi nhìn từ phía sau.
- Góc nhìn xoay: kéo nền để xoay, lăn chuột hoặc hai ngón để zoom. Có sẵn các góc **Trước**, **Sau**, **Bên**, **Cận cảnh**, **Toàn rack**.
- **Góc nhìn đứng** (góc nhìn thứ nhất): đứng trước rack ở tầm mắt người thật, kéo để nhìn quanh, W A S D để đi, nút mũi tên để bước ngang, đứng lên hoặc ngồi xuống. Nhìn thấy hai bàn tay của mình và dụng cụ đang cầm.
- Server thuộc các dòng máy hư cấu Nebula, có khay ổ, đèn, tay cầm, nguồn và cổng mặt sau.
- Tháo được mọi thiết bị trong rack: server, UPS, switch, PDU. Nút **Hướng dẫn thao tác** giải thích từng bước.

## Bài D: lắp nhiều server một đợt

- Bốn máy mới nằm trên bốn bàn quanh rack. Chọn máy trong ô **Đang lắp** trước khi gắn ray.
- Máy cao khác nhau: ray bắt ở U dưới cùng, tai bắt ở U trên cùng của máy.
- Được làm dở nhiều máy cùng lúc, nhưng tay chỉ cầm một thiết bị. Máy nặng trên 18 kg cần gọi đồng nghiệp.
- Đạt khi cả bốn máy đúng vị trí, đủ dây đúng cổng, ping thông cả tám địa chỉ, đủ nhãn và không có sự cố.

## Bài E: bảo trì nóng

- Cảnh 3D riêng: mặt trước (khay ổ), mặt sau (hai nguồn và dây), bàn linh kiện và khay linh kiện hỏng. Bấm vào linh kiện để thao tác; kéo nền để xoay, lăn hoặc chụm để zoom.
- Tay chỉ cầm một món. Muốn đặt xuống thì bấm vào bàn hoặc khay hỏng.
- Xem trạng thái trên terminal trước khi rút bất cứ thứ gì. Rebuild chỉ tiến khi bạn chờ (`wait 15` hoặc nút **Chờ 15 phút**).
- Đây là bản giản lược: controller, firmware, BMC và server thật có hành vi khác nhau theo hãng; terminal cũng chỉ mô phỏng perccli/storcli/ssacli/ipmitool.

## Bài F: sáng nay mất mạng

- Mở đầu ở phía sau rack. Mỗi cổng mạng có đèn link: hai vạch hai bên cổng, xanh khi có link.
- Tab **Hồ sơ** có bảng đấu nối đúng của 12 dây. Terminal: `nms` xem giám sát, `ssh sw-core` / `ssh sw-mgmt` vào switch, CLI kiểu IOS (`show interfaces status`, `show mac address-table`, `conf t`...), gõ tắt được như thật.
- Bấm vào cổng để xem dây đi đâu hoặc rút dây. Dây vừa rút nằm trên tay: bấm cổng khác để cắm, hoặc chọn **Thử dây** / **Thay dây mới**.
- Đây là bản giản lược: không có trunk, STP, LACP; switch Nebula là hư cấu.

## Bài G: cắt điện nhánh A

- Mở đầu ở phía sau rack để đối chiếu đèn PSU, đường dây và hai thanh PDU.
- Hồ sơ cho biết từng PSU đi về ổ nào; tab **Thợ điện** dùng để báo cắt hoặc đóng lại nhánh A.
- Dùng terminal để đọc tải PDU, kiểm tra IPMI/NMS và ghi chú bàn giao trước khi đóng phiếu.

## Bài H: cài lại server từ xa

- Mở trang BMC bằng địa chỉ trong tab **Hồ sơ**, đối chiếu serial, rồi cài hệ điều hành từ file ISO qua ổ ảo và console từ xa.
- Terminal bắt đầu trên laptop (tải ISO, kiểm tra mã, khoá SSH) và chuyển sang server khi SSH vào được. Gõ `help` ở mỗi bên để xem lệnh có trong bài.
- Bôi đen rồi `Ctrl+C` để chép từ Terminal, `Ctrl+V` để dán.
- BMC, trình cài và `nebula-backup` là sản phẩm hư cấu. Cài đặt, tải và khởi động xong ngay, chỉ đồng hồ mô phỏng chạy.

## Bài I: server tự khởi động lại trong đêm

- Cảnh 3D: hai server giống nhau trong rack, mặt sau không có nhãn tên. Kéo máy ra trên ray, mở nắp, nhấc tấm dẫn gió rồi mới tới linh kiện bên trong. Đồ tháo ra nằm ở góc nhìn **Bàn linh kiện**.
- Địa chỉ BMC và cấu hình chuẩn của server nằm trong tab **Hồ sơ**. Dưới mỗi nút BMC có tên tương ứng trên iDRAC và iLO.
- Terminal trên laptop: `lb` rút hoặc đưa server vào cụm web, `ssh` vào server. Gõ `help` ở mỗi bên để xem lệnh.
- Thời gian chỉ trôi khi bạn thao tác hoặc chờ (`wait 5`, nút **Chờ 5 phút**).

## Kiểm thử

```bash
npm test
npm run typecheck
npm run build
```

`npm run build` tạo trang tĩnh trong `dist/`. Vite cảnh báo một gói JavaScript lớn hơn 500 kB (do terminal và thư viện 3D; phần 3D chỉ tải khi mở bài cần nó).

## Cấu trúc

- `src/shell/`: menu, định tuyến, ticket, terminal, gợi ý, kết quả, lưu tiến độ
- `src/lessons/a|b|c/`: lõi mô phỏng (TypeScript thuần), dữ liệu kịch bản, giao diện từng bài
- `SPEC-BAI-*.md`: luật mô phỏng và tiêu chí chấm của từng bài

## Giới hạn hiện tại

- Nội dung chưa được người làm datacenter thực tế rà soát. Gặp chỗ sai với thực tế, hãy mở issue.
- Kéo thả 3D mới thử bằng chuột; chưa thử bằng tay trên màn hình cảm ứng.
- Màn hình điện thoại mới thử bằng khung rộng 390px trên máy tính, chưa thử trên điện thoại thật và bàn phím ảo.
- Terminal chỉ hiểu các lệnh được mô phỏng (gõ `help`). Các lệnh `raidctl`, `bmc`, `backupctl` (bài A) và `server`, `laptop`, `crash-cart` (bài C) là lệnh hư cấu; công cụ thật khác theo hãng.

## Giấy phép

[MIT](LICENSE)
