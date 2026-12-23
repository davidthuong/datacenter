import { useState } from 'react';
import type { LessonTicket, LessonWorkbenchProps } from '../types';
import type { Action, State } from './types';
import MaintenanceScene from './scene/MaintenanceScene';
import { TerminalPanel } from '../../shell/TerminalPanel';
import { TicketPanel } from '../../shell/TicketPanel';

type DrawerTab = 'ticket' | 'hints' | 'terminal';

function TicketForm({ state, ticket, dispatch }: { state: State; ticket: LessonTicket; dispatch: (action: Action) => void }) {
  const [note, setNote] = useState(state.ticket.note);
  return <TicketPanel ticket={ticket}>
    <form className="ticket-form" onSubmit={(event) => { event.preventDefault(); dispatch({ type: 'close_ticket', note }); }}>
      <label htmlFor="lesson-e-notes">Ghi chú xử lý<textarea id="lesson-e-notes" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Nêu linh kiện đã thay: nguồn ở khoang nào, ổ ở khay số mấy" rows={4} /></label>
      <button className="button button-primary" type="submit">Đóng ticket <span aria-hidden="true">↗</span></button>
    </form>
  </TicketPanel>;
}

export default function LessonEWorkbench({ state, feedback, ticket, dispatch, command, notify, onRequestReset, fullscreen = false, onToggleFullscreen, onBackToLessons, hintContent }: LessonWorkbenchProps<State, Action>) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('ticket');
  const shellTicket = ticket ?? { id: 'INC-2026-0217', title: 'SRV-DB01 mất dự phòng nguồn và array degraded', description: 'Thay linh kiện hỏng khi máy vẫn chạy, rồi đóng phiếu.', meta: [] };
  const openDrawer = (tab: DrawerTab) => { setDrawerTab(tab); setDrawerOpen(true); };
  const panel = (tab: DrawerTab, content: React.ReactNode) => <section className={`c-drawer-panel ${drawerTab === tab ? 'is-active' : ''}`}>{content}</section>;
  const drawer = <aside className={`c-drawer ${drawerOpen ? 'is-open' : ''}`} aria-label="Bảng thao tác bổ sung">
    <div className="c-drawer-head"><span className="eyebrow">KHU VỰC HỖ TRỢ</span><button className="button button-small button-quiet" type="button" onClick={() => setDrawerOpen(false)}>Đóng ngăn</button></div>
    <div className="c-drawer-tabs" role="tablist" aria-label="Nội dung khu vực hỗ trợ">
      {([['ticket', 'Phiếu'], ['hints', 'Gợi ý'], ['terminal', 'Terminal']] as const).map(([tab, label]) => <button key={tab} type="button" role="tab" aria-selected={drawerTab === tab} className={drawerTab === tab ? 'tab-active' : ''} onClick={() => openDrawer(tab)}>{label}</button>)}
    </div>
    <div className="c-drawer-body">
      {panel('ticket', <TicketForm state={state} ticket={shellTicket} dispatch={dispatch} />)}
      {panel('hints', <div className="c-drawer-hints">{hintContent ?? <p className="muted-note">Không có gợi ý.</p>}</div>)}
      {panel('terminal', <div className="c-terminal-grid"><TerminalPanel prompt="admin@srv-db01:~$ " onCommand={command} quickCommands={['help', 'bmc psu', 'raidctl pd list', 'raidctl array show', 'wait 15']} helpText={<><code>help</code> giải thích rằng perccli, storcli, ssacli và ipmitool thật khác theo hãng.</>} /></div>)}
    </div>
    <div className="c-drawer-footer"><button className="button button-quiet" type="button" onClick={onRequestReset}>Làm lại từ đầu</button></div>
  </aside>;

  return <div className={`lesson-workbench lesson-c-workbench ${fullscreen ? 'is-fullscreen' : 'is-windowed'}`}>
    <div className="c-workbench-actions" aria-label="Điều khiển khu thao tác">
      {fullscreen ? <><button className="button button-quiet" type="button" onClick={onBackToLessons}>← Danh sách bài</button><button className="button button-quiet" type="button" onClick={() => openDrawer('ticket')}>Xem phiếu</button><button className="button button-quiet" type="button" onClick={() => openDrawer('hints')}>Gợi ý</button><button className="button button-quiet" type="button" onClick={() => openDrawer('terminal')}>Terminal</button><button className="button button-quiet" type="button" onClick={onRequestReset}>Làm lại</button><button className="button button-primary c-fullscreen-toggle" type="button" onClick={onToggleFullscreen}>Thu nhỏ</button></> : <button className="button button-primary" type="button" onClick={onToggleFullscreen}>Toàn màn hình</button>}
    </div>
    <div className="c-workspace-layout"><div className="c-scene-column"><MaintenanceScene state={state} feedback={feedback} onAction={dispatch} onNotify={notify} onWait={() => dispatch({ type: 'wait', minutes: 15 })} /></div>{!fullscreen ? <div className="e-windowed-panels"><TicketForm state={state} ticket={shellTicket} dispatch={dispatch} /><div className="c-terminal-grid"><TerminalPanel prompt="admin@srv-db01:~$ " onCommand={command} quickCommands={['help', 'bmc psu', 'raidctl pd list', 'raidctl array show', 'wait 15']} /></div></div> : null}{fullscreen ? drawer : null}</div>
    {!fullscreen ? <div className="c-reset-row"><button className="button button-quiet" type="button" onClick={onRequestReset}>Làm lại từ đầu</button></div> : null}
  </div>;
}
