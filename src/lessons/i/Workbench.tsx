import { useState, type FormEvent, type ReactNode } from 'react';
import type { LessonTicket, LessonWorkbenchProps } from '../types';
import type { Action, State } from './types';
import MemoryScene from './scene/MemoryScene';
import { TerminalPanel } from '../../shell/TerminalPanel';
import { TicketPanel } from '../../shell/TicketPanel';
import { BmcWindow } from './ui/BmcWindow';
import { RecordsPanel } from './ui/RecordsPanel';

type Tab = 'ticket' | 'records' | 'bmc' | 'terminal' | 'hints';
const tabs: [Tab, string][] = [['ticket', 'Phiếu'], ['records', 'Hồ sơ'], ['bmc', 'BMC'], ['terminal', 'Terminal'], ['hints', 'Gợi ý']];

function TicketForm({ state, ticket, dispatch }: { state: State; ticket: LessonTicket; dispatch: (action: Action) => void }) {
  const [note, setNote] = useState(state.ticket.note);
  const submit = (event: FormEvent) => { event.preventDefault(); dispatch({ type: 'close_ticket', note }); };
  return (
    <TicketPanel ticket={ticket}>
      <form className="ticket-form" onSubmit={submit}>
        <label htmlFor="lesson-i-notes">Ghi chú xử lý<textarea id="lesson-i-notes" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Nguyên nhân, việc đã làm, tình trạng hiện tại" rows={4} /></label>
        <button className="button button-primary" type="submit">Đóng ticket <span aria-hidden="true">↗</span></button>
      </form>
    </TicketPanel>
  );
}

export default function LessonIWorkbench({ state, prompt, feedback, ticket, dispatch, command, notify, onRequestReset, fullscreen = false, onToggleFullscreen, onBackToLessons, hintContent }: LessonWorkbenchProps<State, Action>) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('ticket');
  const show = (next: Tab) => { setTab(next); setOpen(true); };

  const contents: Record<Tab, ReactNode> = {
    ticket: <TicketForm state={state} ticket={ticket!} dispatch={dispatch} />,
    records: <RecordsPanel />,
    bmc: <BmcWindow state={state} dispatch={dispatch} />,
    terminal: <div className="c-terminal-grid"><TerminalPanel prompt={prompt} onCommand={command} quickCommands={['help', 'lb status', 'wait 5']} /></div>,
    hints: <div className="c-drawer-hints">{hintContent}</div>,
  };
  // The page outside full screen shows the hints itself, below the workbench.
  const shown = tabs.filter(([id]) => fullscreen || id !== 'hints');
  const active = shown.some(([id]) => id === tab) ? tab : 'ticket';
  const panels = (
    <>
      <div className="c-drawer-tabs" role="tablist" aria-label="Giấy tờ và công cụ">
        {shown.map(([id, name]) => <button key={id} type="button" role="tab" aria-selected={active === id} className={active === id ? 'tab-active' : ''} onClick={() => show(id)}>{name}</button>)}
      </div>
      {/* The open drawer hides the message line of the scene; screen readers already get that one. */}
      <p className="lesson-i-drawer-feedback" aria-hidden="true">{feedback}</p>
      <div className="c-drawer-body">
        {shown.map(([id]) => <section key={id} className={`c-drawer-panel ${active === id ? 'is-active' : ''}`}>{contents[id]}</section>)}
      </div>
    </>
  );

  return (
    <div className={`lesson-workbench lesson-c-workbench lesson-i-workbench ${fullscreen ? 'is-fullscreen' : 'is-windowed'}`}>
      <div className="c-workbench-actions" aria-label="Điều khiển khu thao tác">
        {fullscreen ? (
          <>
            <button className="button button-quiet" type="button" onClick={onBackToLessons}>← Danh sách bài</button>
            {tabs.map(([id, name]) => <button key={id} className="button button-quiet" type="button" onClick={() => show(id)}>{name}</button>)}
            <button className="button button-quiet" type="button" onClick={onRequestReset}>Làm lại</button>
            <button className="button button-primary c-fullscreen-toggle" type="button" onClick={onToggleFullscreen}>Thu nhỏ</button>
          </>
        ) : <button className="button button-primary" type="button" onClick={onToggleFullscreen}>Toàn màn hình</button>}
      </div>
      <div className="c-workspace-layout">
        <div className="c-scene-column"><MemoryScene state={state} feedback={feedback} onAction={dispatch} onNotify={notify} /></div>
        {fullscreen ? (
          <aside className={`c-drawer lesson-i-drawer ${open ? 'is-open' : ''}`} aria-label="Giấy tờ và công cụ">
            <div className="c-drawer-head"><span className="eyebrow">GIẤY TỜ VÀ CÔNG CỤ</span><button className="button button-small button-quiet" type="button" onClick={() => setOpen(false)}>Đóng ngăn</button></div>
            {panels}
          </aside>
        ) : <div className="lesson-i-windowed panel">{panels}</div>}
      </div>
      {fullscreen ? null : <div className="c-reset-row"><button className="button button-quiet" type="button" onClick={onRequestReset}>Làm lại từ đầu</button></div>}
    </div>
  );
}
