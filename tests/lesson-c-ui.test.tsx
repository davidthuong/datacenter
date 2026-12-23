import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Action, State } from '../src/lessons/c/types';

const terminalMocks = vi.hoisted(() => ({
  instances: [] as Array<{ onDataHandler?: (data: string) => void; write: ReturnType<typeof vi.fn> }>,
}));

vi.mock('@xterm/xterm', () => {
  class MockTerminal {
    private readonly writeMock = vi.fn();
    private readonly instance: { onDataHandler?: (data: string) => void; write: ReturnType<typeof vi.fn> };
    constructor() {
      this.instance = { write: this.writeMock };
      terminalMocks.instances.push(this.instance);
    }
    open() { /* no-op */ }
    write(data: string) { this.writeMock(data); }
    focus() { /* no-op */ }
    onData(handler: (data: string) => void) { this.instance.onDataHandler = handler; return { dispose() { /* no-op */ } }; }
    dispose() { /* no-op */ }
  }
  return { Terminal: MockTerminal };
});
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} dispose() {} } }));
vi.mock('../src/lessons/c/scene/RackScene', () => ({
  default: ({ feedback, onAction, onPower, onShowTicket, onEscape, state }: { feedback: string; onAction: (action: Action) => void; onPower: () => void; onShowTicket: () => void; onEscape: () => void; state: State }) => <section aria-label="Mô phỏng rack 3D SRV-APP02">
    <h2>Lắp SRV-APP02 bằng tay</h2>
    <span>{feedback}</span>
    <span data-testid="scene-state">{state.serverPosition}</span>
    {state.serverPosition === 'rails-out' ? <button type="button" onClick={() => onAction({ type: 'unseat_server' })}>Nhấc khỏi ray</button> : null}
    {state.serverPosition === 'held' ? <button type="button" onClick={() => onAction({ type: 'return_server' })}>Đặt lại lên xe đẩy</button> : null}
    <button type="button" onClick={() => onAction({ type: 'place_nut', post: 'front-left', u: 14, hole: 1 })}>Đặt cage nut</button>
    <button type="button" onClick={() => onAction({ type: 'attach_rail', side: 'left', u: 14 })}>Ray trái</button>
    <button type="button" onClick={() => onAction({ type: 'call_helper' })}>Gọi đồng nghiệp</button>
    <button type="button" onClick={onPower}>{state.poweredOn ? 'Tắt nguồn' : 'Bật nguồn'}</button>
    <button type="button" onClick={onShowTicket}>Xem phiếu</button>
    <button type="button" onClick={onEscape}>Mô phỏng Escape</button>
  </section>,
}));

import App from '../src/App';
import LessonCWorkbench from '../src/lessons/c/Workbench';
import { createState } from '../src/lessons/c/engine';

afterEach(() => cleanup());
beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/bai/c';
  terminalMocks.instances.length = 0;
});

async function openC() {
  render(<App />);
  expect(await screen.findByText('Lắp server mới')).toBeInTheDocument();
  expect(await screen.findByText('Lắp SRV-APP02 bằng tay')).toBeInTheDocument();
}
function click(name: RegExp | string) { fireEvent.click(screen.getByRole('button', { name })); }
function send(...lines: string[]) {
  const terminal = terminalMocks.instances.at(-1);
  act(() => terminal?.onDataHandler?.(`${lines.join('\r')}\r`));
}

describe('Lesson C workbench', () => {
  it('renders the ticket and the physical 3D rack stage without the old U form', async () => {
    await openC();
    expect(screen.getByText('CHG-2026-0117')).toBeInTheDocument();
    expect(screen.getByText('U14–U15 (đánh số từ dưới lên)')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Mô phỏng rack 3D SRV-APP02' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Trụ cage nut')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('U cage nut')).not.toBeInTheDocument();
    expect(screen.getByText('Đi dây và cấu hình')).toBeInTheDocument();
  });

  it('routes physical scene callbacks through the lesson engine', async () => {
    await openC();
    click('Đặt cage nut');
    expect(screen.getByText(/Đã đặt cage nut/)).toBeInTheDocument();
    click('Gọi đồng nghiệp');
    expect(screen.getByText(/Đã gọi đồng nghiệp/)).toBeInTheDocument();
    expect(screen.getByTestId('scene-state')).toHaveTextContent('cart');
  });

  it('keeps the rear cabling UI and terminal available below the scene', async () => {
    await openC();
    click('Mở cổng và ổ cắm');
    expect(screen.getByRole('button', { name: /SW-CORE · cổng 24/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /PDU A · ổ 24/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /PDU B · ổ 24/ })).toBeInTheDocument();
    send('help');
    expect(screen.getByText('Đi dây và cấu hình')).toBeInTheDocument();
  });

  it('uses a separate power-off action when the server is already on', () => {
    const state = createState();
    state.poweredOn = true;
    const dispatch = vi.fn();
    render(<LessonCWorkbench
      state={state}
      prompt=""
      feedback=""
      ticket={{ id: 'ticket', title: 'Ticket', description: '', meta: [] }}
      dispatch={dispatch}
      command={() => ({ state, output: '', events: [], ok: true })}
      notify={vi.fn()}
      onRequestReset={vi.fn()}
    />);
    click('Tắt nguồn');
    expect(dispatch).toHaveBeenCalledWith({ type: 'power_off' });
  });

  it('keeps the lift and cart-return actions separate from the remove tool', async () => {
    await openC();
    expect(screen.queryByRole('button', { name: 'Nhấc khỏi ray' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Đặt lại lên xe đẩy' })).not.toBeInTheDocument();
  });

  it('shows the physical lift button only for a server pulled out on the rails', () => {
    const state = createState();
    state.serverPosition = 'rails-out';
    render(<LessonCWorkbench
      state={state}
      prompt=""
      feedback=""
      ticket={{ id: 'ticket', title: 'Ticket', description: '', meta: [] }}
      dispatch={vi.fn()}
      command={() => ({ state, output: '', events: [], ok: true })}
      notify={vi.fn()}
      onRequestReset={vi.fn()}
    />);
    expect(screen.getByRole('button', { name: 'Nhấc khỏi ray' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Đặt lại lên xe đẩy' })).not.toBeInTheDocument();
  });

  it('shows the rail instruction sheet in the ticket', async () => {
    await openC();
    expect(screen.getByText(/Ray bắt ở U dưới cùng/)).toBeInTheDocument();
    expect(screen.getByText(/cage nut ở lỗ 1 và lỗ 3/)).toBeInTheDocument();
  });

  it('starts Lesson C full screen and persists the mode toggle', async () => {
    await openC();
    expect(screen.getByRole('button', { name: 'Thu nhỏ' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thu nhỏ' }));
    expect(screen.getByRole('button', { name: 'Toàn màn hình' })).toBeInTheDocument();
    expect(window.localStorage.getItem('nebula-lesson-c-fullscreen')).toBe('false');
    cleanup();
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Toàn màn hình' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Toàn màn hình' }));
    expect(screen.getByRole('button', { name: 'Thu nhỏ' })).toBeInTheDocument();
    expect(window.localStorage.getItem('nebula-lesson-c-fullscreen')).toBe('true');
  });

  it('keeps drawer panels mounted while switching the supporting tabs', async () => {
    await openC();
    expect(screen.getByRole('tab', { name: 'Phiếu' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Terminal' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Terminal' }));
    expect(screen.getByRole('heading', { name: 'Terminal' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Phiếu' }));
    expect(screen.getByText('CHG-2026-0117')).toBeInTheDocument();
  });

  it('gives Escape priority to closing the drawer before leaving full screen', async () => {
    await openC();
    const drawer = screen.getByRole('complementary', { name: 'Bảng thao tác bổ sung' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Xem phiếu' })[0]);
    expect(drawer).toHaveClass('is-open');
    fireEvent.click(screen.getByRole('button', { name: 'Mô phỏng Escape' }));
    expect(drawer).not.toHaveClass('is-open');
    expect(screen.getByRole('button', { name: 'Thu nhỏ' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mô phỏng Escape' }));
    expect(screen.getByRole('button', { name: 'Toàn màn hình' })).toBeInTheDocument();
  });
});
