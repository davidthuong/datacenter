# Spec bài C: Lắp server mới vào rack

Chạy trong khung chung (menu, ticket, gợi ý, kết quả, lưu tiến độ). Lõi mô phỏng là TypeScript thuần, không ngẫu nhiên, không đồng hồ thật, `apply` không sửa state đầu vào. Giao diện tiếng Việt. Thiết bị và hãng hư cấu.

## 1. Phiếu công việc

Lắp `SRV-APP02` (2U, nặng 24 kg, 2 PSU) vào rack `R01` theo phiếu thay đổi `CHG-2026-0117`:

| Mục | Giá trị |
|---|---|
| Vị trí | U14–U15 (U đánh số **từ dưới lên**) |
| Nguồn | PSU1 → PDU A ổ 7; PSU2 → PDU B ổ 7 |
| Cổng quản trị (BMC) | → `SW-MGMT` cổng 12 |
| Cổng dữ liệu NIC1 | → `SW-CORE` cổng 24 |
| IP BMC | 10.20.99.42/24, gateway 10.20.99.1 (VLAN 99) |
| IP dữ liệu | 10.20.30.42/24, gateway 10.20.30.1 (VLAN 30) |
| Nhãn cáp | `SRV-APP02:<cổng server> > <thiết bị>:<cổng>` và nhãn tên trên server |

## 2. Trạng thái ban đầu

Rack 42U: UPS ở U1–U2; `SRV-FS01` (server của bài A) ở U10–U11; `SRV-DB01` ở U5–U6; `SW-CORE` U22; `SW-MGMT` U23. PDU A và PDU B mỗi cái 12 ổ; các server đang chạy đã chiếm một số ổ (PSU của chúng chia đều A và B) và một số cổng switch, mỗi dây có nhãn đúng. Ổ 7 của hai PDU, cổng 12 của SW-MGMT và cổng 24 của SW-CORE đang trống. SW-CORE có thêm cổng trống thuộc VLAN khác (23: VLAN 20) và cổng `shutdown` (25). SW-MGMT có thêm cổng 13 (VLAN 99, trống) và cổng 14 (`shutdown`). Người học không đổi được cấu hình switch. Server mới nằm trên xe đẩy, chưa có ray.

## 3. Thao tác và luật

- **Lắp ray** ở một vị trí U, rồi **đặt server**. Vị trí chồng lên thiết bị khác hoặc ra ngoài rack thì bị từ chối. Vị trí trống nhưng sai phiếu thì cho lắp, trượt "Lắp đặt". Tháo ra lắp lại được khi đã rút hết dây.
- **Cáp:** chạm một cổng rồi chạm cổng thứ hai, không kéo thả. Chỉ nối nguồn với ổ PDU, mạng với cổng switch. Ổ/cổng đang có dây thì phải rút dây đó trước. Server chưa đặt lên ray thì không cắm được.
- **Rút dây của thiết bị khác:** được (có hộp xác nhận trung tính). Server hay switch mất hết nguồn hoặc mất dây mạng thì dịch vụ đó `down`, ghi nhận sự cố; cắm lại thì chạy, cờ vẫn giữ.
- **BMC** có nguồn chờ ngay khi có một PSU cắm vào PDU. Server chỉ chạy sau khi **bấm nút nguồn**.
- **IP BMC lần đầu** đặt bằng **màn hình cài đặt tại chỗ** (crash cart), cần server có nguồn. Không đặt qua mạng.
- **IP dữ liệu** đặt trên console của hệ điều hành (đã cài sẵn), cần server đã bật:
  `ip a`, `ip route`, `nmcli con show`, `sudo nmcli con mod eth0 ipv4.addresses 10.20.30.42/24 ipv4.gateway 10.20.30.1 ipv4.method manual`, `sudo nmcli con up eth0`, `ping <ip>`, `help`, `clear`. `ip addr add` (nếu dùng) chạy được nhưng **mất sau khi khởi động lại**, nên không đạt.
- **Kiểm tra từ laptop quản trị:** `ping` IP BMC và IP dữ liệu (nút hoặc console).
- **Ping thành công** khi đủ: thiết bị có nguồn (dữ liệu cần máy đã bật), dây nối đúng loại cổng, cổng không shutdown, VLAN của cổng khớp mạng của IP, IP đúng subnet, gateway đúng khi đi khác subnet, không trùng IP. IP của `SRV-FS01` là 10.20.30.11, `SRV-DB01` 10.20.30.12; đặt trùng thì báo xung đột và cả hai chập chờn (ghi nhận sự cố).
- **Nhãn:** với mỗi dây của server mới chọn một nhãn trong danh sách (có nhãn sai gần giống), và chọn nhãn tên server.

### Luật chi tiết (bổ sung 22/12/2026)

Nguyên tắc: chỉ từ chối thao tác **không làm được về vật lý** hoặc **sai cú pháp**. Sai so với phiếu thì vẫn cho làm; hậu quả lộ qua ping, sự cố hoặc màn kết quả. Thông báo lỗi không được chỉ ra đáp án.

- Dây mạng (NIC1 và BMC) cắm được vào **mọi** cổng switch đang trống (cả VLAN khác và `shutdown`); dây nguồn chỉ cắm ổ PDU. Chạm đầu nào trước cũng được.
- BMC và dữ liệu nhận mọi giá trị IP/prefix/gateway đúng định dạng. VLAN do cổng switch quyết định, không nhập trên máy.
- IP trùng: cấu hình vẫn được áp, ghi sự cố, ping tới IP đó hỏng cho tới khi sửa. Đặt lại đúng IP của chính mình không phải là trùng.
- `nmcli con mod` chỉ lưu vào profile (nhận thuộc tính theo thứ tự bất kỳ, gõ nhiều lần được); `nmcli con up` hoặc khởi động lại mới áp dụng. `ip addr add` áp ngay nhưng tạm thời.
- Sự cố nguồn chỉ khi thiết bị đang chạy mất **hết** nguồn (rút một trong hai PSU không tính).
- Server mới mất cả hai PSU thì tắt, IP tạm mất; phải bấm nút nguồn lại.
- Không dời ray khi server đang nằm trên ray. "Lắp đặt" xét theo vị trí server thật.

### Lắp cơ khí trong không gian 3D (bổ sung 22/12/2026, thay cho các mục trái ngược ở trên)

Người học muốn **tự tay lắp**, không điền form. Rack hiện bằng 3D, xoay được; kéo vật vào chỗ, hoặc chạm vật rồi chạm đích. Ô chọn U và nút "Lắp ray" bị bỏ. Câu "không kéo thả" ở mục 3 và mô tả rack 2D ở mục 5 không còn áp dụng cho phần lắp.

**Hình học:** mỗi trụ có 3 lỗ vuông mỗi U, cách đáy U 0,25"; 0,875"; 1,5" (EIA-310), đánh số 1 (dưới), 2 (giữa), 3 (trên). Số U in trên trụ. Có 4 trụ: trước trái, trước phải, sau trái, sau phải.

**Tờ hướng dẫn ray (hiện trong phiếu):** ray bắt ở **U dưới cùng** của thiết bị, cần cage nut ở **lỗ 1 và lỗ 3** của U đó, trên cả trụ trước và trụ sau. Tai server bắt vít vào cage nut ở **lỗ 2 của U trên**, trên hai trụ trước.

| Bước | Luật |
|---|---|
| Cage nut | Gắn/tháo theo trụ, U, lỗ. Gắn lỗ nào cũng được. Không tháo được nut đang có vít |
| Ray | Ray trái và phải gắn riêng, ở một U. Thiếu cage nut đúng lỗ thì vít không bắt được (từ chối). Vị trí đè thiết bị khác thì từ chối. Hai ray khác U vẫn gắn được |
| Nâng | Server 24 kg trên xe đẩy. Gọi đồng nghiệp rồi nâng. Nâng một mình vẫn được nhưng ghi sự cố, trượt "An toàn" |
| Đặt lên ray | Cần đủ hai ray cùng một U; lệch thì server không nằm được |
| Trượt | Đẩy vào hết thì server mới cắm dây và bật được |
| Vặn khóa | Vít tai trái và phải, cần cage nut ở lỗ 2 của U trên. Thiếu một bên thì trượt "Lắp đặt" |

Tháo ngược lại: rút hết dây, tháo vít tai, kéo ra, nhấc xuống, tháo ray, tháo nut.

"Lắp đặt" đạt khi: hai ray ở U14, server đẩy hết vào, hai tai đã vặn vít, đang bật.

**Chia chặng:** chặng 1 là phần cơ khí mặt trước ở trên; đi dây và dán nhãn tạm giữ giao diện cũ. Chặng 2 chuyển đi dây và dán nhãn sang 3D, làm sau khi anh xem chặng 1.

## 4. Chấm điểm

Đóng ticket được khi server đã bật và có ít nhất một đường mạng ping được. Khi đóng, hệ thống mô phỏng **bảo trì lần lượt PDU A rồi PDU B**.

| Tiêu chí | Đạt khi |
|---|---|
| Lắp đặt | Đúng U14–U15, server đang bật |
| Mạng | Ping được cả BMC và IP dữ liệu từ laptop quản trị; cấu hình bền (nmcli) |
| Dự phòng nguồn | Server vẫn chạy khi mất PDU A **và** khi mất PDU B (xét riêng từng lần) |
| Đúng phiếu | Đúng ổ PDU, cổng switch, IP và gateway (BMC và dữ liệu) ghi trong phiếu |
| An toàn | Không làm thiết bị đang chạy mất nguồn hay mạng, không trùng IP |
| Hồ sơ | Bốn nhãn dây và nhãn server đúng, ghi chú không rỗng |

Cắm cả hai PSU vào cùng một PDU không bị cảnh báo lúc cắm; hậu quả chỉ lộ ở màn kết quả.

## 5. Giao diện

- Rack nhìn **mặt trước** (vị trí U, có số U) và **mặt sau** (cổng server, PDU A, PDU B, hai switch) chuyển qua lại được.
- Dây đã cắm hiện ở cả hai đầu bằng chữ (ví dụ "→ PDU A:7"), không chỉ bằng đường màu.
- Ở 390px: không cuộn ngang, cổng và ổ cắm ≥ 44px (chia theo thiết bị, không nhồi cả rack vào một hình).
- Tên nút cho trình đọc màn hình là duy nhất.
- Console server và laptop dùng chung terminal của khung.

## 6. Gợi ý

Ba mức theo bước đang kẹt (chưa lắp ray, chưa cấp nguồn, BMC không ping, dữ liệu không ping, chưa dán nhãn). Không gợi ý trước về dự phòng nguồn ở mức 1.

### Chặng 2: đi dây và dán nhãn trong 3D (bổ sung 23/12/2026, thay cho giao diện tạm)

Luật của lõi mô phỏng (mục 3 và "Luật chi tiết") giữ nguyên. Chỉ đổi cách thao tác.

**Đợt 1: mặt sau, cắm và rút dây**

- Xem rack từ phía sau mới thao tác được với cổng và ổ. Server mới có PSU1, PSU2, BMC, NIC1 ở mặt sau, đi theo server dù lắp ở U nào. `SRV-FS01`, `SRV-DB01` có cổng sau và sáu dây đang cắm, có nhãn đọc được. Hai switch bắt ở trụ sau, cổng quay ra sau. Ổ PDU và cổng switch có đánh số.
- Cắm dây: kéo đầu dây thả vào đích, hoặc chạm một đầu rồi chạm đầu kia; bắt đầu từ đầu nào cũng được. Đang cầm dây thì vẫn xoay được góc nhìn và hủy được. Rê vào cổng thấy tên cổng trước khi cắm.
- Rút dây: chọn đầu đang cắm rồi "Rút dây". Dây của thiết bị khác phải xác nhận (hộp trung tính).
- Đèn link và đèn nguồn hiện trên thiết bị. Nút nguồn và cổng cắm màn hình tại chỗ nằm trên server. Màn hình nhập IP và terminal giữ dạng 2D.
- Có góc nhìn gần từng thiết bị để trên điện thoại 390px chạm trúng từng cổng (vùng chạm khoảng 44px).
- Không tô đúng/sai, không gợi ý đáp án khi thao tác.

**Đợt 2: dán nhãn và đi dây**

- Nhãn: lấy nhãn đã in từ khay rồi chạm vào dây; nhãn hiện ở cả hai đầu. Nhãn tên dán lên server. Vẫn có nhãn sai gần giống.
- Đi dây: kéo phần dây chùng vào máng trái hoặc máng phải. Chưa chấm điểm; rút dây thì mất đường đi.

### Thao tác tự do, tháo server và bảng hướng dẫn (bổ sung 23/12/2026)
- Mọi thao tác làm được trên SRV-APP02 đều phải làm ngược được bằng giao diện: tắt nguồn, rút dây, tháo vít tai, kéo ra, nhấc khỏi ray, đặt lên xe đẩy, tháo ray, tháo cage nut; sau đó lắp lại được, kể cả ở U khác.
- Engine vẫn từ chối thao tác trái vật lý, và lời từ chối phải nói bước cần làm trước.
- Dụng cụ đang chọn không được chặn thao tác khác (kéo server, cổng, nút trên server) ở chỗ dụng cụ đó không dùng được.
- "Hướng dẫn thao tác": mở lúc nào cũng được, không tính là gợi ý, không tính điểm, không nêu đáp án của phiếu.
- Người học tháo được **mọi thiết bị** trong rack (chỉ khung rack đứng yên). Làm ba đợt: đợt 1 SRV-APP02 (xong), đợt 2 SRV-FS01, SRV-DB01 và UPS, đợt 3 hai switch và hai PDU. Tháo máy đang chạy vẫn được, nhưng tính là sự cố (mục "An toàn" không đạt); "Làm lại từ đầu" đưa rack về ban đầu.

#### Tháo thiết bị, bước 2: SRV-FS01, SRV-DB01, UPS (bổ sung 23/12/2026)

Mã thiết bị tháo được: `srv-app02`, `srv-fs01`, `srv-db01`, `ups-01`.

- **Lúc bắt đầu**, FS01 (U10), DB01 (U5) và UPS (U1) đã lắp hoàn chỉnh: hai ray ở U dưới cùng của máy, hai tai đã vặn, mỗi máy 10 cage nut (lỗ 1 và 3 của U dưới trên bốn trụ, lỗ 2 của U trên trên hai trụ trước).
- **Cùng một bộ thao tác và cùng luật như SRV-APP02**: cage nut, ray, tai, kéo ra, nhấc (có hoặc không có đồng nghiệp), đặt lên ray, đẩy vào; lắp lại được ở U khác.
- Mỗi máy có bộ ray riêng. Hai máy không được bắt ray chồng U lên nhau, kể cả khi máy của bộ ray đó đang ở ngoài rack.
- Ra khỏi rack, SRV-APP02 về xe đẩy; FS01, DB01, UPS về tầng riêng của mình trên giá để thiết bị (bên trái rack, chỉ hiện khi có máy rời rack).
- Mỗi lúc chỉ giữ được một máy.
- Muốn kéo một máy ra phải tháo vít tai và rút hết dây của máy đó. Máy chưa đẩy vào hết thì không cắm được dây của nó.
- Địa chỉ IP của FS01 và DB01 đi theo máy. Lắp lại, có nguồn, NIC cắm vào cổng SW-CORE đang bật thuộc VLAN 30 thì ping được.
- **Nguồn**: FS01 và DB01 có nút nguồn, lúc đầu đang bật. Tắt bằng nút phải xác nhận và ghi sự cố. Rút cả hai dây nguồn thì mất điện (sự cố như hiện có); cắm lại một dây là máy chạy lại, trừ khi đã bấm tắt.
- **UPS** không có dây và không có nút nguồn trong mô phỏng. Kéo UPS ra khỏi rack ghi sự cố; điện ở hai PDU không đổi.
- Sự cố của thiết bị đang chạy làm mục "An toàn" không đạt. Cách chấm mục "Lắp đặt" không đổi (chỉ xét SRV-APP02 ở U14).
- Bản lưu cũ phải mở lại được với kết quả như trước.

#### Tháo thiết bị, bước 3: hai switch và hai PDU (bổ sung 23/12/2026)

Bốn thiết bị cố định: `sw-core`, `sw-mgmt`, `pdu-a`, `pdu-b`. Đây là **nhóm riêng**, không có ray, không kéo trượt, không có nút nguồn trong mô phỏng; các thao tác về ray, trượt, nguồn không áp dụng cho chúng.

- **Trạng thái**: `in` (trong rack), `held` (đang cầm), `shelf` (trên giá để thiết bị). Mỗi thiết bị có hai vít: switch là vít tai `left`/`right` ở hai trụ sau; PDU là vít kẹp `top`/`bottom`. Lúc đầu cả bốn đã lắp và vặn đủ vít.
- **Thao tác** (mã trong engine): `unscrew_fixture`, `screw_fixture` (kèm `deviceId`, `side`); `remove_fixture` (rack → cầm), `shelve_fixture` (cầm → giá), `lift_fixture` (giá → cầm), `mount_fixture` (cầm → rack; switch kèm `u`, PDU không).
- **Một lúc chỉ cầm một thiết bị**, tính chung với server và UPS. Không cần đồng nghiệp cho switch và PDU.
- **Dây**: còn một dây cắm vào thiết bị thì không tháo được vít. Chỉ cắm được dây khi thiết bị ở trong rack và đã vặn đủ hai vít.
- **Nhấc ra** khi đã tháo cả hai vít. Nhấc bất kỳ thiết bị nào trong bốn cái đều ghi sự cố (mục "An toàn" không đạt).
- **Cage nut của switch**: lỗ 2 của U đó trên hai trụ sau, có sẵn ở U22 và U23. Cage nut đang giữ vít thì không tháo được. Switch còn trong rack mà vít bên đó đã tháo thì vẫn đặt lại cage nut bên đó được. PDU không dùng cage nut.
- **Lắp lại switch**: được ở mọi U còn trống, có đủ hai cage nut lỗ 2 trụ sau. U đã có thiết bị hoặc ray của máy khác (kể cả máy đó đang ở ngoài rack) thì từ chối. Lắp vào thì vít đang tháo.
- **Lắp lại PDU**: chỉ về đúng bên của nó. Lắp vào thì vít đang tháo.
- **Mạng**: ping `10.20.30.1` cần SW-CORE đang trong rack, ping `10.20.99.1` cần SW-MGMT đang trong rack. Thiết bị đã ra khỏi rack thì tắt đèn, cổng và ổ của nó không dùng được.
- Lời từ chối phải nói bước cần làm trước. Bản lưu cũ phải mở lại được với kết quả như trước.

Giao diện: mọi thao tác trên làm được trong 3D, có nút "Rút … ra" khi đã tháo đủ vít; khi lắp lại switch, chỗ sẽ đặt hiện trước khi thả và chỉ bám vào U hợp lệ. Thiết bị đã tháo để trên giá bên trái rack. Ở màn 390px, góc nhìn mặc định không được để xe đẩy che mất tai của máy trong rack; đang chọn dụng cụ mà kéo từ thân máy thì vẫn là kéo máy.

#### Rack 42U (bổ sung 23/12/2026)

Rack R01 cao 42U (73,5 in), đánh số U1–U42 từ dưới lên. Mọi thiết bị giữ nguyên U như trước (UPS U1–U2, DB01 U5–U6, FS01 U10–U11, SRV-APP02 lắp ở U14–U15, SW-CORE U22, SW-MGMT U23); PDU cao suốt rack (xem mục "PDU cao suốt rack"). Cage nut đặt được ở U1–U42, ray 2U có U dưới từ 1 đến 41, switch lắp được ở mọi U trống từ 1 đến 42. Tiến độ đã lưu từ bản 24U phải chạy lại ra đúng trạng thái cũ (giữ nguyên khóa lưu).

Giao diện: "Trước", "Sau", "Bên", "Toàn rack" thấy trọn rack; "Cận cảnh" vẫn ở tầm làm việc (thấy U14) và nút ↑/↓ đi được tới U1 và U42; đồng nghiệp cao cỡ người thật so với rack.

#### PDU cao suốt rack (bổ sung 24/12/2026)

Hai PDU chạy gần hết chiều cao 42U, mỗi thanh **24 ổ** đánh số 1–24 từ dưới lên. Ổ 1–12 giữ nguyên vị trí cũ (bước ổ 2,85 in), ổ 13–24 nối tiếp lên trên. Phiếu vẫn là ổ 7; bản lưu cũ mở lại đúng như trước. Ổ 13–24 dùng được như ổ 1–12 (cắm, rút, đổi trạng thái nguồn). PDU tháo ra đặt đứng trên sàn cạnh giá, không đè giá, rack, xe đẩy hay đồng nghiệp.

#### Hai góc nhìn (bổ sung 24/12/2026)

Khung 3D có hai góc nhìn, chuyển bằng nút "Góc nhìn đứng" / "Góc nhìn xoay". Mặc định là góc xoay (như cũ); lựa chọn được nhớ riêng, không nằm trong tiến độ bài.

**Góc nhìn đứng** (góc nhìn thứ nhất): người học đứng trên sàn trước rack, tầm mắt người thật, ngồi thấp được tới các U dưới và nhón được. Kéo chỗ trống để nhìn quanh; phím W A S D để đi, lăn chuột hoặc chụm hai ngón để tiến lùi; nút mũi tên để bước ngang, đứng lên, ngồi xuống. Các nút "Trước", "Sau", tên thiết bị đưa người học tới đứng trước chỗ đó mà không giấu thiết bị khác. Không đi xuyên rack, xe đẩy, giá. Mọi thao tác của góc xoay (dụng cụ, kéo server, trượt ray, cắm dây, tháo thiết bị) làm được ở góc đứng, ở mặt trước lẫn mặt sau. Chuyển góc khi đang cầm server, thiết bị hay dây không làm mất.

**Tay:** ở góc đứng thấy hai bàn tay của mình (có cẳng tay, ngón), cầm đúng dụng cụ hoặc đầu dây đang chọn, đỡ hai bên thiết bị đang bê. Tay không che chỗ đang trỏ và không chặn thao tác bấm.

#### Khu thao tác toàn màn hình (bổ sung 23/12/2026)

Vào bài C, khu 3D chiếm trọn cửa sổ (rộng hết, cao 100dvh) theo mặc định, làm bằng CSS, không dùng Fullscreen API. Có nút thu nhỏ để về bố cục trang, và nút mở lại toàn màn hình; lựa chọn được nhớ. Dụng cụ và góc nhìn gọn lại để khung 3D chiếm ít nhất 70% chiều cao ở 1366×768 và 55% ở 390×844. Mọi thứ khác vẫn dùng được khi đang toàn màn hình: phiếu (kèm ghi chú và "Đóng ticket"), gợi ý, về danh sách bài, làm lại, nhãn dây, danh sách cổng, màn hình BMC, terminal. Chúng nằm trong ngăn kéo mở đóng được; ẩn đi không được làm mất chữ đang gõ hay lịch sử terminal. "Xem phiếu" mở ngăn phiếu. Mở màn hình BMC từ 3D thì ngăn BMC hiện ra.
