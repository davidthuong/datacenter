import { fireEvent, render, screen, cleanup, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import LessonEWorkbench from '../src/lessons/e/Workbench';
import { actionForClickTarget } from '../src/lessons/e/interaction';
import { apply, createState } from '../src/lessons/e/engine';
import type { State } from '../src/lessons/e/types';

const terminalState = vi.hoisted(() => ({ instance: null as { emit: (data: string) => void } | null }));

vi.mock('@xterm/xterm', () => {
  class MockTerminal {
    cols = 80;
    private handler: ((data: string) => void) | null = null;
    constructor() { terminalState.instance = { emit: (data: string) => this.handler?.(data) }; }
    open() {}
    write() {}
    focus() {}
    onData(handler: (data: string) => void) { this.handler = handler; return { dispose() { /* no-op */ } }; }
    dispose() {}
  }
  return { Terminal: MockTerminal };
});
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} dispose() {} } }));
vi.mock('../src/lessons/e/scene/MaintenanceScene', () => ({
  default: ({ feedback, onWait }: { feedback: string; onWait: () => void }) => <section aria-label="Mô phỏng bảo trì nóng SRV-DB01"><output>{feedback}</output><button type="button" onClick={onWait}>Chờ 15 phút</button></section>,
}));

afterEach(() => cleanup());
beforeEach(() => { window.localStorage.clear(); window.location.hash = ''; terminalState.instance = null; });

function navigate(hash: string) {
  act(() => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

function actState(state: State, action: Parameters<typeof apply>[1]): State {
  const result = apply(state, action);
  expect(result.ok).toBe(true);
  return result.state;
}

describe('Lesson E route and workbench', () => {
  it('registers the E route, menu card, ticket, and full-screen workbench', async () => {
    render(<App />);
    expect(screen.getByRole('button', { name: /Bài E/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Bài E/ }));
    expect(await screen.findByText('Bảo trì nóng')).toBeInTheDocument();
    expect(screen.getByText('INC-2026-0217')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thu nhỏ' })).toBeInTheDocument();
  });

  it('runs a terminal command through the UI and changes the lesson feedback state', () => {
    navigate('#/bai/e');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Terminal' }));
    expect(terminalState.instance).not.toBeNull();
    act(() => terminalState.instance?.emit('bmc psu\r'));
    expect(screen.getByText(/dự phòng thiếu/i)).toBeInTheDocument();
  });

  it('closes the ticket and reaches the result screen', () => {
    navigate('#/bai/e');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Xem phiếu' }));
    fireEvent.change(screen.getByLabelText('Ghi chú xử lý'), { target: { value: 'Đã thay PSU2 và ổ ở khay 5.' } });
    fireEvent.click(screen.getByRole('button', { name: /Đóng ticket/ }));
    expect(screen.getByText('BÀI E · KẾT QUẢ')).toBeInTheDocument();
    expect(screen.getByText('Ca xử lý đã kết thúc')).toBeInTheDocument();
  });

  it('uses the scene wait button to dispatch a state-changing wait action', () => {
    const dispatch = vi.fn();
    const state = createState();
    render(<LessonEWorkbench state={state} prompt="admin@srv-db01:~$ " feedback="" dispatch={dispatch} command={() => ({ state, events: [], ok: true, output: '' })} notify={vi.fn()} onRequestReset={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Chờ 15 phút' }));
    expect(dispatch).toHaveBeenCalledWith({ type: 'wait', minutes: 15 });
  });
});

describe('Lesson E click target mapping', () => {
  it('covers PSU, drive bay, part, and storage target kinds', () => {
    const state = createState();
    expect(actionForClickTarget('psu1-cord', state).action).toEqual({ type: 'unplug_cord', slot: 1 });
    expect(actionForClickTarget('psu1-latch', state).action).toEqual({ type: 'release_latch', slot: 1 });
    expect(actionForClickTarget('psu1-handle', state).action).toEqual({ type: 'pull_psu', slot: 1 });
    expect(actionForClickTarget('psu1-slot', state).action).toEqual({ type: 'insert_psu', slot: 1 });
    expect(actionForClickTarget('psu2-cord', state).action).toEqual({ type: 'unplug_cord', slot: 2 });
    expect(actionForClickTarget('bay-5-release', state).action).toEqual({ type: 'open_handle', bay: 5 });
    expect(actionForClickTarget('bay-5-handle', state).action).toEqual({ type: 'pull_drive', bay: 5 });
    expect(actionForClickTarget('bay-5-slot', state).action).toEqual({ type: 'insert_drive', bay: 5 });
    expect(actionForClickTarget('part-psu-750', state).action).toEqual({ type: 'take_part', part: 'psu-750' });
    expect(actionForClickTarget('parts-table', state).action).toBeNull();
    let held = actState(state, { type: 'take_part', part: 'psu-750' });
    expect(actionForClickTarget('parts-table', held).action).toEqual({ type: 'put_part', place: 'table' });
    expect(actionForClickTarget('faulty-bin', held).action).toEqual({ type: 'put_part', place: 'faulty-bin' });
  });
});
