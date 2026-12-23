import type { ReactNode } from 'react';
import type { LessonTicket } from '../lessons/types';

export function TicketPanel({ ticket, children }: { ticket: LessonTicket; children?: ReactNode }) {
  return <section className="panel ticket-panel"><div className="ticket-kicker"><span>TICKET NỘI BỘ</span><span className="ticket-id">{ticket.id}</span></div><h2>{ticket.title}</h2><p className="ticket-copy">{ticket.description}</p><div className="ticket-meta">{ticket.meta.map((item) => <div key={item.label}><span>{item.label}</span><strong>{item.value}</strong></div>)}</div>{children}</section>;
}
