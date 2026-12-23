import { useEffect, useRef, useState } from 'react';
import type { LessonTicket, LessonWorkbenchProps } from '../types';
import type { Action, State } from './types';
import { readFile } from './engine';
import { TerminalPanel } from '../../shell/TerminalPanel';
import { TicketPanel } from '../../shell/TicketPanel';

type EditorModal = { path: string; content: string; canWrite: boolean } | null;

const causeOptions = ['Log không được xoay vòng', 'Ổ cứng hỏng', 'DNS trỏ sai', 'Mất kết nối mạng', 'Nginx cấu hình sai'];

function factLabel(state: State, fact: string, label: string, detail: string): string {
  return state.checkedFacts.includes(fact) ? detail : `${label}: ?`;
}

function Topology({ state }: { state: State }) {
  return <section className="panel topology-panel" aria-labelledby="topology-title">
    <div className="panel-title"><div><span className="eyebrow">SƠ ĐỒ ĐƯỜNG ĐI</span><h2 id="topology-title">Đường đi của yêu cầu</h2></div><span className="topology-note">Chỉ hiện điều đã kiểm tra</span></div>
    <div className="topology-flow" aria-label="Sơ đồ PC, nginx, intranet-app và đĩa">
      <div className="topology-node topology-known"><strong>PC</strong><span>helpdesk</span></div><span className="topology-arrow" aria-hidden="true">→</span>
      <div className={`topology-node ${state.checkedFacts.includes('nginx') ? 'topology-known' : 'topology-unknown'}`}><strong>{state.checkedFacts.includes('nginx') ? 'nginx' : '?'}</strong><span>{factLabel(state, 'nginx', 'nginx', 'active')}</span></div><span className="topology-arrow" aria-hidden="true">→</span>
      <div className={`topology-node ${state.checkedFacts.includes('app') ? 'topology-known' : 'topology-unknown'}`}><strong>{state.checkedFacts.includes('app') ? 'intranet-app' : '?'}</strong><span>{factLabel(state, 'app', 'intranet-app', 'active / HTTP ' + state.webStatus)}</span></div><span className="topology-arrow" aria-hidden="true">→</span>
      <div className={`topology-node ${state.checkedFacts.includes('disk') ? 'topology-known' : 'topology-unknown'}`}><strong>{state.checkedFacts.includes('disk') ? '/' : '?'}</strong><span>{factLabel(state, 'disk', 'đĩa', `${Math.round(state.disk.percent)}% dùng`)}</span></div>
    </div>
  </section>;
}

function TicketForm({ state, ticket, dispatch }: { state: State; ticket: LessonTicket; dispatch: (action: Action) => void }) {
  const [cause, setCause] = useState(state.ticket.cause);
  const [notes, setNotes] = useState(state.ticket.notes);
  useEffect(() => { setCause(state.ticket.cause); setNotes(state.ticket.notes); }, [state.ticket.cause, state.ticket.notes]);
  return <TicketPanel ticket={ticket}>
    <form className="b-ticket-form" onSubmit={(event) => { event.preventDefault(); dispatch({ type: 'close_ticket', cause, notes }); }}>
      <label htmlFor="lesson-b-cause">Nguyên nhân gốc<select id="lesson-b-cause" value={cause} onChange={(event) => setCause(event.target.value)}><option value="">Chọn một nguyên nhân</option>{causeOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
      <label htmlFor="lesson-b-notes">Ghi chú xử lý<textarea id="lesson-b-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Đã kiểm tra gì, xử lý gì, phòng tái diễn thế nào" rows={4} /></label>
      <button className="button button-primary" type="submit" disabled={state.webStatus !== 200}>Đóng ticket <span aria-hidden="true">↗</span></button>
      {state.webStatus !== 200 ? <p className="form-help" role="status">Chỉ đóng được khi web trả HTTP 200.</p> : null}
    </form>
  </TicketPanel>;
}

function EditorDialog({ editor, onChange, onSave, onCancel }: { editor: NonNullable<EditorModal>; onChange: (value: string) => void; onSave: () => void; onCancel: () => void }) {
  const textRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { textRef.current?.focus(); textRef.current?.setSelectionRange(0, 0); }, [editor.path]);
  return <div className="modal-backdrop" role="presentation"><div className="editor-dialog" role="dialog" aria-modal="true" aria-labelledby="lesson-b-editor-title">
    <div className="editor-dialog-head"><div><span className="eyebrow">TRÌNH SỬA FILE</span><h2 id="lesson-b-editor-title">{editor.path}</h2></div><button className="button button-quiet" type="button" onClick={onCancel}>Hủy</button></div>
    <textarea ref={textRef} aria-label={`Nội dung ${editor.path}`} value={editor.content} readOnly={!editor.canWrite} onChange={(event) => onChange(event.target.value)} />
    <div className="editor-dialog-foot"><span className="form-help">{editor.canWrite ? 'Có sudo · bạn có thể lưu file.' : 'Chỉ xem · mở lại bằng sudo để lưu.'}</span><button className="button button-primary" type="button" onClick={onSave} disabled={!editor.canWrite}>Lưu</button></div>
  </div></div>;
}

export default function LessonBWorkbench({ state, prompt, feedback, ticket, dispatch, command, onRequestReset }: LessonWorkbenchProps<State, Action>) {
  const [editor, setEditor] = useState<EditorModal>(null);
  const shellTicket = ticket ?? { id: 'INC-2026-0107', title: 'Intranet báo lỗi khi gửi đơn nghỉ phép', description: 'Em vào http://intranet.nebula.lan để xin nghỉ phép thì báo lỗi.', meta: [] };
  const run = (line: string) => {
    const result = command(line);
    if (result.ui?.startsWith('edit:')) {
      const path = result.ui.slice(5);
      setEditor({ path, content: readFile(result.state, path) ?? '', canWrite: result.state.editor.canWrite });
    }
    return result;
  };
  return <div className="lesson-workbench lesson-b-workbench">
    <div className="feedback-bar" role="status"><span className="feedback-mark">↳</span>{feedback}<span className="feedback-line" /></div>
    <div className="b-primary-grid"><TicketForm state={state} ticket={shellTicket} dispatch={dispatch} /><Topology state={state} /></div>
    <div className="b-secondary-grid"><TerminalPanel prompt={prompt} onCommand={run} quickCommands={['help', 'ssh admin@srv-web01', 'df -h', 'systemctl status ']} /></div>
    <div className="b-reset-row"><button className="button button-quiet" type="button" onClick={onRequestReset}>Làm lại từ đầu</button></div>
    {editor ? <EditorDialog editor={editor} onChange={(content) => setEditor((current) => current ? { ...current, content } : current)} onCancel={() => setEditor(null)} onSave={() => { dispatch({ type: 'save_file', path: editor.path, content: editor.content }); setEditor(null); }} /> : null}
  </div>;
}
