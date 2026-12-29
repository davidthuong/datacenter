import { useEffect, useState, type FormEvent } from 'react';
import { RealNames } from '../../../shell/RealNames';
import { bmcFirmwareNote } from '../../../shell/bmc-names';
import { exhaustTemperature, serverHealth } from '../engine';
import { bmcPageNames, serverRecords, slotIds } from '../scenario';
import type { Action, BmcPage, LogLevel, Power, PowerOp, ServerId, SlotStatus, State } from '../types';

interface PageProps { state: State; server: ServerId; dispatch: (action: Action) => void }

const healthNames = { ok: 'Tốt', warning: 'Cảnh báo', critical: 'Nghiêm trọng' } as const;
const levelNames: Record<LogLevel, string> = { info: 'Thông tin', warning: 'Cảnh báo', critical: 'Nghiêm trọng' };
const powerNames: Record<Power, string> = { running: 'Đang bật', off: 'Đang tắt', halted: 'Dừng ở bước kiểm tra' };
const slotNames: Record<SlotStatus, string> = { ok: 'Tốt', disabled: 'Bị tắt do lỗi', misplaced: 'Sai vị trí', empty: 'Trống' };
const operations: { op: PowerOp; name: string; note: string; when: Power[] }[] = [
  { op: 'on', name: 'Bật nguồn', note: 'Cấp nguồn và khởi động máy.', when: ['off'] },
  { op: 'soft', name: 'Tắt mềm', note: 'Nhờ hệ điều hành tự tắt.', when: ['running'] },
  { op: 'force', name: 'Ngắt nguồn', note: 'Cắt nguồn ngay, không báo hệ điều hành.', when: ['running', 'halted'] },
  { op: 'reset', name: 'Khởi động lại cứng', note: 'Khởi động lại ngay, không báo hệ điều hành.', when: ['running', 'halted'] },
];

function OverviewPage({ state, server, dispatch }: PageProps) {
  const { power, memory, cords, locator } = state.servers[server];
  const health = serverHealth(state, server);
  return (
    <>
      <dl className="lesson-i-facts">
        <div><dt>Tình trạng</dt><dd className={`is-${health}`}>{healthNames[health]}</dd></div>
        <div><dt>Nguồn</dt><dd>{powerNames[power]}</dd></div>
        <div><dt>RAM nhận được</dt><dd>{memory.totalGb} GB{memory.speed ? ` · ${memory.speed} MT/s` : ''}</dd></div>
        <div><dt>Nhiệt độ khí ra</dt><dd>{exhaustTemperature(state, server)} °C</dd></div>
        <div><dt>PSU1</dt><dd>{cords[1] ? 'Có điện' : 'Mất điện đầu vào'}</dd></div>
        <div><dt>PSU2</dt><dd>{cords[2] ? 'Có điện' : 'Mất điện đầu vào'}</dd></div>
      </dl>
      <label className="lesson-i-switch"><input type="checkbox" checked={locator} onChange={(event) => dispatch({ type: 'set_locator', server, on: event.target.checked })} />Đèn định vị</label>
      <RealNames of="locator" />
    </>
  );
}

function LogPage({ state, server, dispatch }: PageProps) {
  const entries = [...state.servers[server].log].reverse();
  return (
    <>
      <RealNames of="log" />
      <ol className="lesson-i-log">
        {entries.map((entry, index) => (
          <li key={entries.length - index} className={`is-${entry.level}`}>
            <time>{entry.at}</time><strong>{levelNames[entry.level]}</strong><p>{entry.text}</p>{entry.open ? <em>Chờ xử lý</em> : null}
          </li>
        ))}
      </ol>
      <button className="lesson-h-page-button" type="button" disabled={!entries.some((entry) => entry.open)} onClick={() => dispatch({ type: 'handle_log' })}>Đánh dấu đã xử lý</button>
      <RealNames of="handled" />
    </>
  );
}

function MemoryPage({ state, server }: PageProps) {
  const { memory, power } = state.servers[server];
  return (
    <>
      <p>Máy nhận <strong>{memory.totalGb} GB</strong> ở lần khởi động gần nhất.{power === 'running' ? '' : ' Máy đang không chạy, bảng dưới chưa cập nhật.'}</p>
      <RealNames of="memory" />
      <table className="lesson-i-slots">
        <thead><tr><th scope="col">Khe</th><th scope="col">Trạng thái</th><th scope="col">Dung lượng</th><th scope="col">Loại</th><th scope="col">Mã</th></tr></thead>
        <tbody>
          {slotIds.map((slot) => {
            const { status, dimm } = memory.slots[slot];
            return (
              <tr key={slot} className={`is-${status}`}>
                <th scope="row">{slot}</th><td>{slotNames[status]}</td>
                <td>{dimm ? `${dimm.sizeGb} GB` : ''}</td><td>{dimm ? `${dimm.generation}-${dimm.speed} ${dimm.kind}` : ''}</td><td>{dimm?.partNumber}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

function PowerPage({ state, server, dispatch }: PageProps) {
  const [asking, setAsking] = useState<PowerOp | null>(null);
  const { power } = state.servers[server];
  return (
    <>
      <p>Máy: <strong>{powerNames[power]}</strong>.</p>
      <ul className="lesson-h-power-list">
        {operations.map(({ op, name, note, when }) => (
          <li key={op}>
            <button className="lesson-h-page-button" type="button" disabled={!when.includes(power)} onClick={() => (op === 'on' ? dispatch({ type: 'bmc_power', op }) : setAsking(op))}>{name}</button>
            <span>{note}<RealNames of={op} /></span>
            {asking === op && when.includes(power) ? (
              <div className="lesson-i-confirm" role="alertdialog" aria-label={`${name}?`}>
                <p>Gửi lệnh tới máy có serial {serverRecords[server].serial}?</p>
                <button className="lesson-h-page-button" type="button" onClick={() => { setAsking(null); dispatch({ type: 'bmc_power', op }); }}>Gửi lệnh</button>
                <button className="lesson-h-page-button" type="button" onClick={() => setAsking(null)}>Thôi</button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

const pages: Record<BmcPage, (props: PageProps) => React.JSX.Element> = { overview: OverviewPage, log: LogPage, memory: MemoryPage, power: PowerPage };

/** The web page of the Nebula RMC. Which page is open is part of the lesson state. */
export function BmcWindow({ state, dispatch }: { state: State; dispatch: (action: Action) => void }) {
  const { bmc } = state;
  const openIp = bmc ? serverRecords[bmc.server].bmcIp : null;
  const [address, setAddress] = useState(openIp ?? '');
  useEffect(() => { if (openIp) setAddress(openIp); }, [openIp]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    dispatch({ type: 'open_bmc', ip: address.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '') });
  };
  const Page = bmc ? pages[bmc.page] : null;
  return (
    <section className="lesson-h-browser lesson-i-browser" aria-label="Trình duyệt trên laptop">
      <form className="lesson-h-address" onSubmit={submit}>
        <label className="sr-only" htmlFor="lesson-i-address">Thanh địa chỉ</label>
        <input id="lesson-i-address" value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Nhập địa chỉ trang quản trị" inputMode="url" autoComplete="off" autoCapitalize="off" spellCheck={false} />
        <button className="lesson-h-page-button" type="submit">Mở</button>
      </form>
      <div className="lesson-h-browser-page">
        {bmc && Page ? (
          <div className="lesson-h-bmc-page">
            <header>
              <div><span className="lesson-h-product-label">NEBULA RMC</span><h2>{serverRecords[bmc.server].model}</h2><p>Serial {serverRecords[bmc.server].serial}</p></div>
              <span className={`lesson-h-power-badge ${state.servers[bmc.server].power === 'running' ? 'is-on' : ''}`}><i />{powerNames[state.servers[bmc.server].power]}</span>
            </header>
            <nav role="tablist" aria-label="Các mục của trang BMC">
              {(Object.keys(bmcPageNames) as BmcPage[]).map((page) => <button key={page} type="button" role="tab" aria-selected={bmc.page === page} className={bmc.page === page ? 'is-active' : ''} onClick={() => dispatch({ type: 'view_bmc', page })}>{bmcPageNames[page]}</button>)}
            </nav>
            <div className="lesson-h-bmc-main"><div className="lesson-h-page lesson-i-page"><Page key={bmc.server} state={state} server={bmc.server} dispatch={dispatch} /><p className="real-names">{bmcFirmwareNote}</p></div></div>
          </div>
        ) : <div className="lesson-h-blank"><h2>Chưa mở trang nào</h2><p>Nhập địa chỉ BMC của máy cần xem vào thanh địa chỉ. Địa chỉ nằm trong Hồ sơ. Máy mất hết điện thì trang BMC cũng tắt.</p></div>}
      </div>
    </section>
  );
}
