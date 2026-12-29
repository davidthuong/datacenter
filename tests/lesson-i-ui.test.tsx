import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import LessonIWorkbench from '../src/lessons/i/Workbench';
import { lessonI } from '../src/lessons/i';
import { createState } from '../src/lessons/i/scenario';
import type { BmcPage, State } from '../src/lessons/i/types';
import { BmcWindow } from '../src/lessons/i/ui/BmcWindow';
import { RecordsPanel } from '../src/lessons/i/ui/RecordsPanel';

vi.mock('../src/lessons/i/scene/MemoryScene', () => ({ default: () => null }));
vi.mock('@xterm/xterm', () => ({ Terminal: class { cols = 80; open() {} write() {} focus() {} onData() { return { dispose() {} }; } dispose() {} attachCustomKeyEventHandler() { return true; } hasSelection() { return false; } } }));
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} dispose() {} } }));

afterEach(cleanup);

function bench(fullscreen = true) {
  const dispatch = vi.fn();
  const state = createState();
  render(<LessonIWorkbench state={state} ticket={lessonI.ticket!(state)} prompt="$ " feedback="Trang không trả lời." dispatch={dispatch} command={vi.fn()} notify={vi.fn()} onRequestReset={vi.fn()} fullscreen={fullscreen} hintContent={<p>Một gợi ý.</p>} />);
  return dispatch;
}
function bmc(page: BmcPage, edit: (state: State) => void = () => {}) {
  const dispatch = vi.fn();
  const state = createState();
  state.bmc = { server: 'app05', page };
  edit(state);
  render(<BmcWindow state={state} dispatch={dispatch} />);
  return dispatch;
}

describe('Lesson I drawer', () => {
  it('opens on the tab whose button was pressed and shows the latest message there', () => {
    bench();
    const drawer = document.querySelector('.lesson-i-drawer')!;
    expect(drawer).not.toHaveClass('is-open');
    fireEvent.click(screen.getByRole('button', { name: 'BMC' }));
    expect(drawer).toHaveClass('is-open');
    expect(screen.getByRole('tab', { name: 'BMC' })).toHaveAttribute('aria-selected', 'true');
    expect(drawer).toHaveTextContent('Trang không trả lời.');
  });

  it('offers the hints in the drawer only in full screen', () => {
    bench();
    expect(screen.getByRole('tab', { name: 'Gợi ý' })).toBeInTheDocument();
    cleanup();
    bench(false);
    expect(screen.queryByRole('tab', { name: 'Gợi ý' })).toBeNull();
  });

  it('closes the ticket with the written note', () => {
    const dispatch = bench();
    fireEvent.change(screen.getByLabelText('Ghi chú xử lý'), { target: { value: 'Đã xong.' } });
    fireEvent.click(screen.getByRole('button', { name: /Đóng ticket/ }));
    expect(dispatch).toHaveBeenCalledWith({ type: 'close_ticket', note: 'Đã xong.' });
  });

  it('does not name the part or the slot in the menu, the ticket or the records', () => {
    const ticket = lessonI.ticket!(createState());
    const words = [lessonI.title, lessonI.shortSummary, lessonI.heroSummary, ticket.title, ticket.description, ...ticket.meta.map((row) => row.value)].join(' ');
    expect(words).not.toMatch(/\bA3\b|RAM|DIMM|bộ nhớ/i);
    render(<RecordsPanel />);
    expect(document.body).not.toHaveTextContent('224');
  });
});

describe('Lesson I BMC pages', () => {
  it('opens a typed address, with or without https', () => {
    const dispatch = vi.fn();
    render(<BmcWindow state={createState()} dispatch={dispatch} />);
    fireEvent.change(screen.getByLabelText('Thanh địa chỉ'), { target: { value: 'https://10.20.40.65/' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mở' }));
    expect(dispatch).toHaveBeenCalledWith({ type: 'open_bmc', ip: '10.20.40.65' });
  });

  it('identifies the machine by serial, not by server name', () => {
    bmc('overview');
    expect(document.body).toHaveTextContent('NBN2-7F31');
    expect(document.body).toHaveTextContent('224 GB');
    expect(document.body).not.toHaveTextContent('SRV-APP05');
  });

  it('lists the newest log entry first', () => {
    bmc('log');
    const times = screen.getAllByRole('listitem').map((item) => item.querySelector('time')!.textContent!);
    expect(times).toEqual([...times].sort().reverse());
  });

  it('allows marking the log only while an entry is open', () => {
    const dispatch = bmc('log');
    fireEvent.click(screen.getByRole('button', { name: 'Đánh dấu đã xử lý' }));
    expect(dispatch).toHaveBeenCalledWith({ type: 'handle_log' });
    cleanup();
    bmc('log', (state) => { for (const entry of state.servers.app05.log) entry.open = false; });
    expect(screen.getByRole('button', { name: 'Đánh dấu đã xử lý' })).toBeDisabled();
  });

  it('shows all sixteen slots', () => {
    bmc('memory');
    expect(screen.getAllByRole('row')).toHaveLength(17);
    expect(screen.getByRole('row', { name: /^A3/ })).toHaveTextContent('Bị tắt do lỗi');
    expect(screen.getByRole('row', { name: /^B8/ })).toHaveTextContent('Trống');
  });

  it('sends a power command only after the learner confirms the serial', () => {
    const dispatch = bmc('power');
    expect(screen.getByRole('button', { name: 'Bật nguồn' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Ngắt nguồn' }));
    expect(dispatch).not.toHaveBeenCalled();
    const question = screen.getByRole('alertdialog');
    expect(question).toHaveTextContent('NBN2-7F31');
    fireEvent.click(within(question).getByRole('button', { name: 'Thôi' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tắt mềm' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi lệnh' }));
    expect(dispatch.mock.calls).toEqual([[{ type: 'bmc_power', op: 'soft' }]]);
  });

  it('names the matching iDRAC and iLO buttons', () => {
    bmc('power');
    expect(document.body).toHaveTextContent('Graceful Shutdown');
    expect(document.body).toHaveTextContent('Momentary Press');
  });
});
