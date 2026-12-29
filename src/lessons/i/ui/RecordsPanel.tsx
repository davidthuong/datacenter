import { boardOrder, RECORDED_GB, RECORDED_PART, serverIds, serverRecords, whiteSlots } from '../scenario';

function SlotMap() {
  return (
    <figure className="lesson-i-slot-map">
      <div>
        {(['A', 'B'] as const).map((cpu) => (
          <div key={cpu} className="lesson-i-slot-group">
            {boardOrder[cpu].map((slot, index) => [
              index === 4 ? <b key="cpu">CPU{cpu === 'A' ? 1 : 2}</b> : null,
              <span key={slot} className={whiteSlots.includes(slot) ? 'is-white' : 'is-black'}>{slot}</span>,
            ])}
          </div>
        ))}
      </div>
      <figcaption>Nhìn từ trên xuống, mặt trước máy ở phía dưới. Ô sáng là khe lẫy trắng, ô tối là khe lẫy đen.</figcaption>
    </figure>
  );
}

/** What the paperwork says; it never shows the current state of the machines. */
export function RecordsPanel() {
  return (
    <div className="lesson-i-records">
      <h2>Hai server của cụm web</h2>
      {serverIds.map((id) => {
        const record = serverRecords[id];
        return (
          <section key={id}>
            <h3>{record.name}</h3>
            <dl>
              <div><dt>Model</dt><dd>{record.model}</dd></div>
              <div><dt>Serial</dt><dd>{record.serial}</dd></div>
              <div><dt>Vị trí</dt><dd>{record.units}</dd></div>
              <div><dt>IP</dt><dd>{record.ip}</dd></div>
              <div><dt>BMC</dt><dd>{record.bmcIp}</dd></div>
            </dl>
          </section>
        );
      })}
      <h2>Cụm web web-noi-bo</h2>
      <p>Hai máy cùng phục vụ. Mỗi máy đủ sức gánh một mình khi máy kia ra khỏi cụm. Điều khiển bằng lệnh <code>lb</code> trên laptop.</p>
      <h2>RAM của mỗi máy</h2>
      <p>8 thanh <code>{RECORDED_PART}</code> (32 GB, DDR4-3200, RDIMM, 2Rx4), tổng {RECORDED_GB} GB, nằm ở khe {whiteSlots.slice(0, 4).join(', ')} và {whiteSlots.slice(4).join(', ')}.</p>
      <SlotMap />
      <ul>
        <li>Cùng kênh: A1 với A5, A2 với A6, A3 với A7, A4 với A8. Các khe B giống vậy.</li>
        <li>Khe lẫy đen chỉ dùng khi khe lẫy trắng cùng kênh đã có thanh.</li>
        <li>Không lắp chung RDIMM với LRDIMM.</li>
      </ul>
    </div>
  );
}
