import { useState } from 'react';
import type { Action, Drive, State } from './types';
import type { LessonTicket, LessonWorkbenchProps } from '../types';
import { TerminalPanel as SharedTerminalPanel } from '../../shell/TerminalPanel';
import { TicketPanel as SharedTicketPanel } from '../../shell/TicketPanel';

type BmcTab = 'storage' | 'log';

type StatusKey = State['array']['status'] | Drive['status'];

const statusLabels: Record<StatusKey, string> = {
  degraded: 'DEGRADED',
  rebuilding: 'REBUILDING',
  optimal: 'OPTIMAL',
  offline: 'OFFLINE',
  available: 'TRỐNG',
  online: 'ONLINE',
  failed: 'FAILED',
  incompatible: 'INCOMPATIBLE',
  unconfigured: 'UNCONFIGURED',
  foreign: 'FOREIGN',
};

const statusTone: Record<StatusKey, string> = {
  degraded: 'amber',
  rebuilding: 'cyan',
  optimal: 'green',
  offline: 'red',
  available: 'slate',
  online: 'green',
  failed: 'red',
  incompatible: 'amber',
  unconfigured: 'slate',
  foreign: 'violet',
};

function formatClock(minutes: number): string {
  const normalized = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`;
}

function StatusPill({ status }: { status: StatusKey }) {
  return <span className={`status-pill status-${statusTone[status]}`}><span aria-hidden="true">●</span> {statusLabels[status]}</span>;
}

function PanelTitle({ eyebrow, title, action }: { eyebrow: string; title: string; action?: React.ReactNode }) {
  return <div className="panel-title"><div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2></div>{action}</div>;
}

function ServerFront({ state, selectedSlot, onSelect }: { state: State; selectedSlot: number | null; onSelect: (slot: number) => void }) {
  return (
    <div className="server-visual-wrap">
      <div className="server-caption"><span>MẶT TRƯỚC / 2U</span><strong>SRV-FS01</strong></div>
      <div className="server-front" data-testid="server-front">
        <svg className="server-shell" viewBox="0 0 720 210" preserveAspectRatio="none" role="img" aria-label="Mặt trước Nebula SRV-FS01 với sáu khe ổ">
          <defs>
            <linearGradient id="rackMetal" x1="0" x2="1"><stop offset="0" stopColor="#1a2530" /><stop offset="0.5" stopColor="#334553" /><stop offset="1" stopColor="#17212b" /></linearGradient>
            <pattern id="brushed" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M0 2H10M0 6H10" stroke="#b9c9d0" strokeOpacity=".05" /></pattern>
          </defs>
          <rect x="8" y="8" width="704" height="194" rx="8" fill="url(#rackMetal)" stroke="#66818a" strokeWidth="2" />
          <rect x="18" y="18" width="684" height="174" rx="5" fill="url(#brushed)" />
          <g className="shell-side-panel shell-left-panel">
            <rect x="28" y="31" width="112" height="148" rx="4" fill="#0e171e" stroke="#536771" />
            <text x="40" y="61" fill="#d9f3ea" fontSize="18" fontFamily="monospace" fontWeight="700">NEBULA</text>
            <text x="40" y="84" fill="#79949b" fontSize="11" fontFamily="monospace">FS / NÚT ARRAY</text>
            <circle cx="48" cy="112" r="5" fill="#7af0bd" /><text x="61" y="116" fill="#9bb1b6" fontSize="10" fontFamily="monospace">PWR</text>
            <circle cx="48" cy="133" r="5" fill="#5ad3ff" /><text x="61" y="137" fill="#9bb1b6" fontSize="10" fontFamily="monospace">LINK</text>
            <circle cx="48" cy="154" r="5" fill="#f1b85a" /><text x="61" y="158" fill="#9bb1b6" fontSize="10" fontFamily="monospace">ATTN</text>
          </g>
          <rect className="shell-center-panel" x="156" y="31" width="390" height="148" rx="4" fill="#0d151c" stroke="#536771" />
          <rect className="shell-mobile-bay-bg" x="28" y="31" width="664" height="148" rx="4" fill="#0d151c" stroke="#536771" />
          <text className="shell-bay-label" x="170" y="51" fill="#829ca3" fontSize="10" fontFamily="monospace">KHAY ARRAY THAY NÓNG · 0—5</text>
          <g className="shell-side-panel shell-right-panel">
            <rect x="560" y="31" width="126" height="148" rx="4" fill="#111c24" stroke="#536771" />
            <text x="578" y="58" fill="#9ab1b6" fontSize="11" fontFamily="monospace">TRẠNG THÁI</text>
            <text x="578" y="90" fill="#d9f3ea" fontSize="15" fontFamily="monospace">{state.array.status.toUpperCase()}</text>
            <text x="578" y="118" fill="#849da5" fontSize="10" fontFamily="monospace">CHIA SẺ {state.shareStatus.toUpperCase()}</text>
            <text x="578" y="145" fill="#849da5" fontSize="10" fontFamily="monospace">TỦ R01 / U10</text>
          </g>
        </svg>
        <div className="slot-grid" aria-label="Các khe ổ">
          {state.slots.map((slot) => {
            const drive = slot.driveId ? state.drives[slot.driveId] : null;
            const selected = selectedSlot === slot.index;
            return (
              <button
                className={`slot-button ${selected ? 'is-selected' : ''} ${drive ? `slot-${statusTone[drive.status]}` : 'slot-empty'}`}
                key={slot.index}
                onClick={() => onSelect(slot.index)}
                aria-label={`Khe ${slot.index}, ${drive ? statusLabels[drive.status] : 'TRỐNG'}`}
              >
                <span className="slot-number">{slot.index}</span>
                <span className="slot-led" aria-hidden="true">{drive ? '●' : '○'}</span>
                <span className="slot-state">{drive ? statusLabels[drive.status] : 'TRỐNG'}</span>
                <span className="slot-locate">{slot.locate ? 'ĐỊNH VỊ' : '—'}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="server-footnotes"><span>● LED + chữ để không phụ thuộc màu</span><span>R01 · U10–U11</span></div>
    </div>
  );
}

function ServerBack() {
  return (
    <div className="server-back" aria-label="Mặt sau máy chủ">
      <div className="back-plate"><span className="back-logo">NEBULA</span><span className="back-label">MẶT SAU / CHỈ XEM</span><div className="psu-row"><div><b>PSU A</b><span>● SẴN SÀNG</span></div><div><b>PSU B</b><span>● SẴN SÀNG</span></div></div><div className="network-row"><span>LAN 1</span><span>LAN 2</span><span>MGMT</span><span>USB</span></div></div>
      <p>Mặt sau chỉ để quan sát; không có thao tác trong bài này.</p>
    </div>
  );
}

function SlotInspector({ state, slot, dispatch, onRequestPull }: { state: State; slot: number | null; dispatch: (action: Action) => void; onRequestPull: (slot: number) => void }) {
  if (slot === null) return <div className="empty-inspector"><span className="inspector-mark">＋</span><h3>Chọn một khe để bắt đầu</h3><p>Chạm vào khe ở mặt trước. Serial xem trong BMC, terminal hoặc trên nhãn ổ.</p></div>;
  const slotState = state.slots[slot];
  const drive = slotState.driveId ? state.drives[slotState.driveId] : null;
  const inventory = state.inventoryDriveIds.map((id) => state.drives[id]);
  return (
    <div className="slot-inspector">
      <div className="inspector-head"><span className="eyebrow">KIỂM TRA KHE</span><strong>KHE {slot}</strong></div>
      <StatusPill status={drive?.status ?? 'available'} />
      <p className="inspector-copy">{drive ? 'Ổ đang lắp. Xem serial trong BMC, terminal hoặc trên nhãn; mặt trước chỉ hiển thị trạng thái.' : 'Khe đang trống. Chọn một ổ trong kho để lắp.'}</p>
      {drive ? <button className="button button-danger" onClick={() => onRequestPull(slot)}>Rút ổ khỏi khe {slot}</button> : null}
      {!drive && inventory.length > 0 ? <div className="insert-list"><span className="micro-label">KHO LINH KIỆN</span>{inventory.map((item) => <button className="inventory-mini" key={item.id} onClick={() => dispatch({ type: 'insert_drive', slot, driveId: item.id })} aria-label={`Lắp ổ ${item.interface} ${item.capacityGb} vào khe đang chọn · serial ${item.serial}`}><span><b>{item.interface} · {item.capacityGb >= 1000 ? '1.2 TB' : `${item.capacityGb} GB`}</b><small>Serial {item.serial}</small></span><span>＋</span></button>)}</div> : null}
      <button className="button button-quiet" onClick={() => dispatch({ type: 'set_locate', slot, enabled: !slotState.locate })}>{slotState.locate ? 'Tắt đèn locate' : 'Bật đèn locate'}</button>
    </div>
  );
}

function BmcPanel({ state, dispatch, tab, setTab }: { state: State; dispatch: (action: Action) => void; tab: BmcTab; setTab: (tab: BmcTab) => void }) {
  const [detailSlot, setDetailSlot] = useState<number | null>(null);
  const openLog = () => { setTab('log'); dispatch({ type: 'view_bmc_log' }); };
  const openDrive = (slot: number) => { setDetailSlot(slot); dispatch({ type: 'view_drive', slot }); };
  const detail = detailSlot === null ? null : state.slots[detailSlot].driveId ? state.drives[state.slots[detailSlot].driveId!] : null;
  return (
    <section className="panel bmc-panel">
      <PanelTitle eyebrow="BẢNG ĐIỀU KHIỂN BMC" title="Quản trị Nebula" action={<span className="live-dot"><i /> TRỰC TUYẾN</span>} />
      <div className="tab-bar" role="tablist">
        <button className={tab === 'storage' ? 'tab-active' : ''} onClick={() => setTab('storage')} role="tab">Lưu trữ</button>
        <button className={tab === 'log' ? 'tab-active' : ''} onClick={openLog} role="tab">Nhật ký BMC</button>
      </div>
      {tab === 'log' ? <div className="log-view"><div className="log-intro"><span>LUỒNG SỰ KIỆN</span><button className="button button-small" onClick={openLog}>Làm mới log</button></div>{state.bmcLog.map((item, index) => <div className="log-row" key={`${item.timeMinutes}-${index}`}><time>{formatClock(item.timeMinutes)}</time><span className={`log-bullet ${item.type}`}>●</span><p>{item.message}</p></div>)}</div> : <div className="storage-view"><button className="backup-card" onClick={() => dispatch({ type: 'check_backup' })}><span><small>BACKUP ĐÊM QUA · 02:00</small><b>{state.backupChecked ? 'Đã kiểm tra · thành công' : 'Bấm để kiểm tra trạng thái backup'}</b></span><span>↗</span></button><div className="drive-table"><div className="table-head"><span>KHE</span><span>TRẠNG THÁI</span><span>CHUẨN / DUNG LƯỢNG</span></div>{state.slots.map((slot) => { const drive = slot.driveId ? state.drives[slot.driveId] : null; return <button className={`drive-row ${detailSlot === slot.index ? 'row-selected' : ''}`} key={slot.index} onClick={() => drive && openDrive(slot.index)} disabled={!drive}><span className="drive-slot">{slot.index}</span><span>{drive ? <StatusPill status={drive.status} /> : <em>TRỐNG</em>}</span><span>{drive ? `${drive.interface} · ${drive.capacityGb >= 1000 ? '1.2 TB' : `${drive.capacityGb} GB`}` : '—'}</span></button>; })}</div>{detail && detailSlot !== null ? <div className="drive-detail"><span className="eyebrow">CHI TIẾT KHE {detailSlot}</span><strong>{detail.serial}</strong><span>{detail.interface} · {detail.capacityGb >= 1000 ? '1.2 TB' : `${detail.capacityGb} GB`} · {statusLabels[detail.status]}</span></div> : <p className="muted-note">Bấm một khe đang có ổ để xem serial và ghi nhận thao tác kiểm tra.</p>}</div>}
    </section>
  );
}

function TicketPanel({ state, ticket: shellTicket, dispatch, onRequestReset }: { state: State; ticket?: LessonTicket; dispatch: (action: Action) => void; onRequestReset: () => void }) {
  const [serial, setSerial] = useState('');
  const [notes, setNotes] = useState('');
  const submit = (event: React.FormEvent) => { event.preventDefault(); dispatch({ type: 'submit_ticket', serial, notes }); };
  const ticket = shellTicket ?? {
    id: state.scenario.ticket.id,
    title: state.scenario.ticket.title,
    description: state.scenario.ticket.description,
    meta: [
      { label: 'ĐỒNG HỒ MÔ PHỎNG', value: formatClock(state.timeMinutes) },
      { label: 'ARRAY', value: `${state.scenario.array.name} · RAID 5` },
      { label: 'TỦ', value: `${state.scenario.server.rack} / ${state.scenario.server.rackUnits}` },
    ],
  };
  return <SharedTicketPanel ticket={ticket}>{state.ticket.status === 'open' ? <form onSubmit={submit} className="ticket-form"><label>Serial ổ đã tháo<input value={serial} onChange={(event) => setSerial(event.target.value)} placeholder="Nhập từ BMC hoặc terminal" /></label><label>Ghi chú xử lý<textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Mô tả thay ổ, rebuild và kiểm tra share" rows={3} /></label><div className="form-actions"><button className="button button-primary" type="submit" disabled={state.array.status !== 'optimal' || state.shareStatus !== 'up'}>Đóng ticket <span>↗</span></button><button className="button button-quiet" type="button" onClick={() => dispatch({ type: 'advance_time', minutes: 15 })}>Chờ 15 phút</button><button className="button button-quiet reset-ticket" type="button" onClick={onRequestReset}>Làm lại từ đầu</button></div></form> : <div className="ticket-closed"><span className="closed-mark">✓</span><div><strong>Ticket đã đóng</strong><p>Đã ghi nhận serial và ghi chú xử lý.</p></div><button className="button button-quiet" onClick={onRequestReset}>Làm lại từ đầu</button></div>}</SharedTicketPanel>;
}

export default function LessonAWorkbench({ state, prompt, feedback, dispatch, command, onRequestReset, notify, ticket: shellTicket }: LessonWorkbenchProps<State, Action>) {
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [bmcTab, setBmcTab] = useState<BmcTab>('storage');
  const [pendingPull, setPendingPull] = useState<number | null>(null);
  return <div className="lesson-workbench"><div className="feedback-bar" role="status"><span className="feedback-mark">↳</span>{feedback}<span className="feedback-line" /></div><div className="primary-grid"><TicketPanel state={state} ticket={shellTicket} dispatch={dispatch} onRequestReset={onRequestReset} /><section className="panel server-panel"><PanelTitle eyebrow="SƠ ĐỒ PHẦN CỨNG" title="SRV-FS01 / 2U" action={<StatusPill status={state.array.status} />} /><ServerFront state={state} selectedSlot={selectedSlot} onSelect={setSelectedSlot} /><ServerBack /></section></div><div className="secondary-grid"><section className="panel inspector-panel"><PanelTitle eyebrow="THAO TÁC VẬN HÀNH" title="Khe đang chọn" /><SlotInspector state={state} slot={selectedSlot} dispatch={dispatch} onRequestPull={setPendingPull} /></section><BmcPanel state={state} dispatch={dispatch} tab={bmcTab} setTab={setBmcTab} /></div><div className="bottom-grid"><SharedTerminalPanel prompt={prompt} onCommand={command} quickCommands={['help', 'raidctl ', 'bmc log', 'backupctl status']} /><aside className="panel inventory-panel"><PanelTitle eyebrow="LINH KIỆN & KHAY ĐÃ THÁO" title="Kho linh kiện" /><div className="inventory-stack">{[...state.inventoryDriveIds, ...state.removedDriveIds].map((id) => { const drive = state.drives[id]; const removed = state.removedDriveIds.includes(id); const capacity = drive.capacityGb >= 1000 ? '1.2 TB' : `${drive.capacityGb} GB`; return <div className="inventory-card" key={id}><div className="drive-glyph">▣</div><div><strong>{drive.interface} · {capacity}</strong><span>{removed ? `KHAY ĐÃ THÁO · ${drive.serial}` : `KHO SẴN SÀNG · ${drive.serial}`}</span></div><button onClick={() => selectedSlot !== null ? dispatch({ type: 'insert_drive', slot: selectedSlot, driveId: id }) : notify('Hãy chọn một khe trước khi lắp ổ.')} aria-label={`Lắp ổ ${drive.interface} ${capacity} ${drive.serial}${selectedSlot !== null ? ` vào khe ${selectedSlot}` : ''}`}>＋</button></div>; })}</div><p className="muted-note">Serial ổ đang lắp xem trong BMC hoặc terminal; ổ dự phòng và ổ đã tháo có serial trên nhãn.</p></aside></div>{pendingPull !== null ? <div className="modal-backdrop" role="presentation"><div className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="pull-title"><span className="modal-mark">!</span><h2 id="pull-title">Xác nhận thao tác</h2><p>Bạn sắp rút ổ khỏi khe {pendingPull}. Thao tác này sẽ được ghi vào mô phỏng.</p><div className="modal-actions"><button className="button button-quiet" onClick={() => setPendingPull(null)}>Hủy</button><button className="button button-danger" onClick={() => { dispatch({ type: 'pull_drive', slot: pendingPull }); setPendingPull(null); }}>Xác nhận rút</button></div></div></div> : null}</div>;
}
