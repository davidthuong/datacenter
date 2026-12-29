import { useEffect, useState, type FormEvent } from 'react';
import { backupRecord, fileSize, isoFiles, serverRecords } from '../engine';
import type { ServerRecord } from '../scenario';
import type { Action, BootChoice, PowerOp, State } from '../types';
import { ConfirmDialog, type OpenFile } from './dialogs';
import { RealNames } from '../../../shell/RealNames';
import { bmcNamesNote } from '../../../shell/bmc-names';
import { RemoteConsole } from './RemoteConsole';
import { ServerFront } from './ServerFront';

type Section = 'overview' | 'power' | 'media' | 'boot' | 'console';
interface BmcProps {
  state: State;
  dispatch: (action: Action) => void;
  onOpenFile: (file: OpenFile) => void;
}

const sections: [Section, string][] = [['overview', 'Tổng quan'], ['power', 'Nguồn'], ['media', 'Ổ ảo'], ['boot', 'Khởi động'], ['console', 'Console từ xa']];
const bootLabels: Record<BootChoice, string> = { disk: 'Bình thường (ổ đĩa)', 'cdrom-once': 'CD ảo một lần', 'cdrom-always': 'CD ảo luôn luôn' };
const powerLabels: Record<PowerOp, string> = { on: 'Bật nguồn', soft: 'Tắt mềm', force: 'Ngắt nguồn', reset: 'Khởi động lại cứng' };
const powerNotes: Record<PowerOp, string> = {
  on: 'Cấp nguồn và khởi động máy.',
  soft: 'Nhờ hệ điều hành tự tắt.',
  force: 'Cắt nguồn ngay, không báo hệ điều hành.',
  reset: 'Khởi động lại ngay, không báo hệ điều hành.',
};
const generalVolumes = [{ disk: 'VD 0', name: 'OS', raid: 'RAID 1', size: '480 GB' }];

function Overview({ state, record, powered }: { state: State; record: ServerRecord; powered: boolean }) {
  const own = record.id === 'srv-bak01';
  return (
    <div className="lesson-h-overview">
      <ServerFront model={record.model} powered={powered} />
      <dl className="lesson-h-facts">
        <div><dt>Model</dt><dd>{record.model}</dd></div>
        <div><dt>Serial</dt><dd>{record.serial}</dd></div>
        <div><dt>Nguồn</dt><dd>{powered ? 'Đang bật' : 'Đang tắt'}</dd></div>
        {own ? <>
          <div><dt>Khởi động</dt><dd>{bootLabels[state.boot]}</dd></div>
          <div className="is-wide"><dt>Ổ ảo</dt><dd>{state.media ?? 'Trống'}</dd></div>
        </> : null}
      </dl>
      <table className="lesson-h-volumes">
        <caption>Volume</caption>
        <thead><tr><th scope="col">Volume</th><th scope="col">Tên</th><th scope="col">RAID</th><th scope="col">Dung lượng</th></tr></thead>
        <tbody>{(own ? backupRecord.volumes : generalVolumes).map((volume) => <tr key={volume.disk}><td>{volume.disk}</td><td>{volume.name}</td><td>{volume.raid}</td><td>{volume.size}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

function PowerPage({ record, powered, onRun }: { record: ServerRecord; powered: boolean; onRun: (op: PowerOp) => void }) {
  const [asking, setAsking] = useState<PowerOp | null>(null);
  return (
    <div className="lesson-h-page">
      <p>Máy đang <strong>{powered ? 'bật' : 'tắt'}</strong>.</p>
      <ul className="lesson-h-power-list">
        {(Object.keys(powerLabels) as PowerOp[]).map((op) => (
          <li key={op}>
            <button className="lesson-h-page-button" type="button" disabled={(op === 'on') === powered} onClick={() => (op === 'on' ? onRun(op) : setAsking(op))}>{powerLabels[op]}</button>
            <span>{powerNotes[op]}<RealNames of={op} /></span>
          </li>
        ))}
      </ul>
      {asking ? <ConfirmDialog title={`${powerLabels[asking]}?`} message={`Lệnh gửi tới máy có serial ${record.serial}.`} confirmLabel={powerLabels[asking]} onCancel={() => setAsking(null)} onConfirm={() => { setAsking(null); onRun(asking); }} /> : null}
    </div>
  );
}

function MediaPage({ state, dispatch }: Pick<BmcProps, 'state' | 'dispatch'>) {
  const files = isoFiles(state);
  return (
    <div className="lesson-h-page">
      <p>Gắn một file ISO trong thư mục <code>~/iso</code> của laptop làm ổ CD của máy.</p>
      <RealNames of="media" />
      {files.length === 0 ? <p>Thư mục không có file ISO nào.</p> : null}
      <ul className="lesson-h-media-list">
        {files.map((file) => (
          <li key={file} className={state.media === file ? 'is-attached' : ''}>
            <div><strong>{file}</strong><span>{fileSize(state.laptopFiles[file].sizeBytes)}{state.media === file ? ' · đang gắn' : ''}</span></div>
            {state.media === file
              ? <button className="lesson-h-page-button" type="button" aria-label={`Gỡ ${file}`} onClick={() => dispatch({ type: 'eject_media' })}>Gỡ</button>
              : <button className="lesson-h-page-button" type="button" aria-label={`Gắn ${file}`} onClick={() => dispatch({ type: 'mount_media', file })}>Gắn</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function BootPage({ state, dispatch }: Pick<BmcProps, 'state' | 'dispatch'>) {
  return (
    <div className="lesson-h-page">
      <fieldset className="lesson-h-boot-options">
        <legend>Thiết bị khởi động từ lần tới</legend>
        {(Object.keys(bootLabels) as BootChoice[]).map((choice) => (
          <label key={choice}><input type="radio" name="lesson-h-boot" checked={state.boot === choice} onChange={() => dispatch({ type: 'set_boot', choice })} />{bootLabels[choice]}</label>
        ))}
      </fieldset>
      <RealNames of="boot" />
    </div>
  );
}

function BmcPages({ state, record, dispatch, onOpenFile }: BmcProps & { record: ServerRecord }) {
  const [section, setSection] = useState<Section>('overview');
  const own = record.id === 'srv-bak01';
  const powered = record.id === 'srv-bak01' ? state.screen !== 'off' : state.otherServersPowered[record.id];
  const denied = <p className="lesson-h-permission">Tài khoản không có quyền trên máy này.</p>;
  const runPower = (op: PowerOp) => {
    dispatch({ type: 'bmc_power', op });
    if (op === 'on' || op === 'reset') setSection('console');
  };
  return (
    <div className="lesson-h-bmc-page">
      <header>
        <div><span className="lesson-h-product-label">NEBULA RMC</span><h2>{record.model}</h2><p>Serial {record.serial}</p></div>
        <span className={`lesson-h-power-badge ${powered ? 'is-on' : ''}`}><i />{powered ? 'Đang bật' : 'Đang tắt'}</span>
      </header>
      <nav role="tablist" aria-label="Các mục của trang BMC">
        {sections.map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={section === value} className={section === value ? 'is-active' : ''} onClick={() => setSection(value)}>{label}</button>)}
      </nav>
      <div className="lesson-h-bmc-main">
        {section === 'overview' ? <Overview state={state} record={record} powered={powered} /> : null}
        {section === 'power' ? <PowerPage record={record} powered={powered} onRun={runPower} /> : null}
        {section === 'media' ? (own ? <MediaPage state={state} dispatch={dispatch} /> : denied) : null}
        {section === 'boot' ? (own ? <BootPage state={state} dispatch={dispatch} /> : denied) : null}
        {section === 'console' ? <><RemoteConsole state={state} record={record} powered={powered} dispatch={dispatch} onOpenFile={onOpenFile} /><RealNames of="console" /></> : null}
        {section === 'power' || section === 'console' || (own && section !== 'overview') ? <p className="real-names">{bmcNamesNote}</p> : null}
      </div>
    </div>
  );
}

export function BrowserWindow(props: BmcProps) {
  const record = serverRecords.find((item) => item.id === props.state.openBmc);
  const [address, setAddress] = useState(record?.bmcIp ?? '');
  const [failedAddress, setFailedAddress] = useState<string | null>(null);
  useEffect(() => { if (record) setAddress(record.bmcIp); }, [record]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const ip = address.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    setAddress(ip);
    setFailedAddress(serverRecords.some((item) => item.bmcIp === ip) ? null : ip || 'địa chỉ trống');
    props.dispatch({ type: 'open_bmc', ip });
  };
  return (
    <section className="lesson-h-browser" aria-label="Trình duyệt trên laptop">
      <form className="lesson-h-address" onSubmit={submit}>
        <label className="sr-only" htmlFor="lesson-h-address">Thanh địa chỉ</label>
        <input id="lesson-h-address" value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Nhập địa chỉ trang quản trị" inputMode="url" autoComplete="off" autoCapitalize="off" spellCheck={false} />
        <button className="lesson-h-page-button" type="submit">Mở</button>
      </form>
      <div className="lesson-h-browser-page">
        {failedAddress ? <div className="lesson-h-blank"><h2>Không kết nối được</h2><p><code>{failedAddress}</code> không trả lời.</p></div>
          : record ? <BmcPages key={record.id} {...props} record={record} />
            : <div className="lesson-h-blank"><h2>Trang trống</h2><p>Nhập địa chỉ BMC của máy cần làm vào thanh địa chỉ. Địa chỉ nằm trong hồ sơ.</p></div>}
      </div>
    </section>
  );
}
