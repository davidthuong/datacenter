import { useState, type FormEvent } from 'react';
import { TerminalPanel } from '../../shell/TerminalPanel';
import { TicketPanel } from '../../shell/TicketPanel';
import type { LessonTicket, LessonWorkbenchProps } from '../types';
import { readFile } from './engine';
import type { Action, State } from './types';
import { BrowserWindow } from './ui/BrowserWindow';
import { FileEditor, type OpenFile } from './ui/dialogs';
import { RecordsPanel } from './ui/RecordsPanel';

type SideTab = 'ticket' | 'records' | 'hints';
/** On a narrow screen every area is a tab; on a wide one only the side tabs are. */
type Area = 'bmc' | 'terminal' | SideTab;

const sideTabs: [SideTab, string][] = [['ticket', 'Phiếu'], ['records', 'Hồ sơ'], ['hints', 'Gợi ý']];
const areas: [Area, string][] = [['bmc', 'BMC'], ['terminal', 'Terminal'], ['records', 'Hồ sơ'], ['ticket', 'Phiếu'], ['hints', 'Gợi ý']];

function Tabs<T extends string>({ className, label, items, active, onSelect }: { className: string; label: string; items: [T, string][]; active: T; onSelect: (value: T) => void }) {
  return (
    <div className={className} role="tablist" aria-label={label}>
      {items.map(([value, text]) => <button key={value} type="button" role="tab" aria-selected={active === value} className={active === value ? 'is-active' : ''} onClick={() => onSelect(value)}>{text}</button>)}
    </div>
  );
}

function TicketForm({ ticket, dispatch }: { ticket: LessonTicket; dispatch: (action: Action) => void }) {
  const [notes, setNotes] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    dispatch({ type: 'close_ticket', notes });
  };
  return (
    <TicketPanel ticket={ticket}>
      <form className="lesson-h-ticket-form" onSubmit={submit}>
        <label htmlFor="lesson-h-notes">Ghi chú xử lý</label>
        <textarea id="lesson-h-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Đã làm gì, máy và dữ liệu giờ ra sao" rows={4} />
        <button className="button button-primary" type="submit">Đóng phiếu</button>
      </form>
    </TicketPanel>
  );
}

export default function LessonHWorkbench({ state, prompt, feedback, ticket, dispatch, command, onRequestReset, fullscreen = false, onToggleFullscreen, onBackToLessons, hintContent }: LessonWorkbenchProps<State, Action>) {
  const [area, setArea] = useState<Area>('bmc');
  const [side, setSide] = useState<SideTab>('ticket');
  const [file, setFile] = useState<OpenFile | null>(null);
  const selectArea = (value: Area) => {
    setArea(value);
    if (value !== 'bmc' && value !== 'terminal') setSide(value);
  };
  const runTerminal = (line: string) => {
    const result = command(line);
    const request = result.ui?.match(/^(edit|view):(.+)$/);
    if (request) {
      const path = request[2];
      const readOnly = request[1] === 'view' || !result.state.system?.editor?.canWrite;
      setFile({ path, content: readFile(result.state, 'ssh', path) ?? '', via: 'ssh', readOnly });
    }
    return result;
  };
  const panelClass = (value: Area) => `lesson-h-panel lesson-h-${value} ${area === value ? 'is-area' : ''} ${side === value ? 'is-side' : ''}`;
  return (
    <div className={`lesson-h-workbench ${fullscreen ? 'is-fullscreen' : ''}`}>
      <div className="lesson-h-bar">
        {fullscreen ? <button className="button button-quiet" type="button" onClick={onBackToLessons}>← Danh sách bài</button> : null}
        <p role="status">{feedback}</p>
        <button className="button button-quiet" type="button" onClick={onRequestReset}>Làm lại</button>
        <button className="button button-quiet" type="button" onClick={onToggleFullscreen}>{fullscreen ? 'Thu nhỏ' : 'Toàn màn hình'}</button>
      </div>
      <Tabs className="lesson-h-area-tabs" label="Khu vực" items={areas} active={area} onSelect={selectArea} />
      <div className="lesson-h-layout">
        <div className={panelClass('bmc')}><BrowserWindow state={state} dispatch={dispatch} onOpenFile={setFile} /></div>
        <div className="lesson-h-side">
          <Tabs className="lesson-h-side-tabs" label="Thông tin" items={sideTabs} active={side} onSelect={setSide} />
          <div className={panelClass('ticket')}>{ticket ? <TicketForm ticket={ticket} dispatch={dispatch} /> : null}</div>
          <div className={panelClass('records')}><RecordsPanel /></div>
          <div className={panelClass('hints')}>{hintContent}</div>
        </div>
        <div className={panelClass('terminal')}><TerminalPanel prompt={prompt} onCommand={runTerminal} phoneFontSize={11} quickCommands={['help', 'ls -lh', 'ssh ', 'sudo ']} /></div>
      </div>
      {file ? <FileEditor file={file} onChange={(content) => setFile({ ...file, content })} onClose={() => setFile(null)} onSave={() => { dispatch({ type: 'save_file', via: file.via, path: file.path, content: file.content }); setFile(null); }} /> : null}
    </div>
  );
}
