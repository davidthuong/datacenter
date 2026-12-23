import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';

const terminalMocks = vi.hoisted(() => ({
  instances: [] as Array<{ onDataHandler?: (data: string) => void; write: ReturnType<typeof vi.fn>; focus: ReturnType<typeof vi.fn> }>,
}));

vi.mock('@xterm/xterm', () => {
  class MockTerminal {
    private readonly mock = { write: vi.fn(), focus: vi.fn() };
    private readonly instance: { onDataHandler?: (data: string) => void; write: ReturnType<typeof vi.fn>; focus: ReturnType<typeof vi.fn> };
    constructor() {
      this.instance = { write: this.mock.write, focus: this.mock.focus };
      terminalMocks.instances.push(this.instance);
    }
    open() { /* no-op */ }
    write(data: string) { this.mock.write(data); }
    focus() { this.mock.focus(); }
    onData(handler: (data: string) => void) {
      this.instance.onDataHandler = handler;
      return { dispose() { /* no-op */ } };
    }
    dispose() { /* no-op */ }
  }
  return { Terminal: MockTerminal };
});

afterEach(() => cleanup());
beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/bai/a';
  terminalMocks.instances.length = 0;
});

function clickSlot(slot: number) {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Khe ${slot},`, 'i') }));
}

function confirmPull(slot: number) {
  fireEvent.click(screen.getByRole('button', { name: `Rút ổ khỏi khe ${slot}` }));
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận rút' }));
}

function insertDrive(label: RegExp) {
  fireEvent.click(screen.getAllByRole('button', { name: label })[0]);
}

describe('Nebula workbench UI', () => {
  it('renders the ticket, front panel, and explicit BMC controls without auto-checking backup', () => {
    render(<App />);
    expect(screen.getByText('Ổ cứng hỏng')).toBeInTheDocument();
    expect(screen.getByTestId('server-front')).toBeInTheDocument();
    expect(screen.getByText('Bấm để kiểm tra trạng thái backup')).toBeInTheDocument();
    expect(screen.getByText('Chọn một khe để bắt đầu')).toBeInTheDocument();
  });

  it('keeps installed drive serials out of the front panel', () => {
    render(<App />);
    expect(screen.getByTestId('server-front')).not.toHaveTextContent('NEB-SAS-26A003');
    expect(screen.getByTestId('server-front')).not.toHaveTextContent('NEB-SAS-26A001');
  });

  it('takes the careful path to a passing result through BMC and front-panel actions', () => {
    render(<App />);
    fireEvent.click(screen.getByText('Bấm để kiểm tra trạng thái backup'));
    fireEvent.click(screen.getByRole('button', { name: /^2FAILED/i }));
    clickSlot(2);
    confirmPull(2);
    insertDrive(/Lắp ổ SAS 1200 vào khe đang chọn/i);
    for (let index = 0; index < 4; index += 1) fireEvent.click(screen.getByRole('button', { name: 'Chờ 15 phút' }));
    fireEvent.change(screen.getByLabelText('Serial ổ đã tháo'), { target: { value: 'neb-sas-26a003' } });
    fireEvent.change(screen.getByLabelText('Ghi chú xử lý'), { target: { value: 'Đã thay đúng ổ và theo dõi rebuild.' } });
    fireEvent.click(screen.getByRole('button', { name: /Đóng ticket/ }));
    expect(screen.getByText('Ca xử lý hoàn tất')).toBeInTheDocument();
    expect(screen.getByText('DỊCH VỤ')).toBeInTheDocument();
  });

  it('shows an incompatible result when the wrong replacement is inserted', () => {
    render(<App />);
    clickSlot(2);
    confirmPull(2);
    insertDrive(/Lắp ổ SATA 1200 vào khe đang chọn/i);
    expect(screen.getAllByText('INCOMPATIBLE').length).toBeGreaterThan(0);
    expect(screen.getByText(/không tương thích/i)).toBeInTheDocument();
  });

  it('persists an unsafe pull and rebuilds the same mistake after a reload', () => {
    const first = render(<App />);
    clickSlot(0);
    confirmPull(0);
    expect(screen.getAllByText('OFFLINE').length).toBeGreaterThan(0);
    first.unmount();
    render(<App />);
    expect(screen.getAllByText('OFFLINE').length).toBeGreaterThan(0);
    expect(window.localStorage.getItem('nebula-training-progress')).toContain('pull_drive');
  });

  it('prints every spare serial and reveals a removed drive serial in the tray', () => {
    render(<App />);
    expect(screen.getByText(/KHO SẴN SÀNG · NEB-SP-26B101/)).toBeInTheDocument();
    expect(screen.getByText(/KHO SẴN SÀNG · NEB-SP-26B102/)).toBeInTheDocument();
    expect(screen.getByText(/KHO SẴN SÀNG · NEB-SP-26B103/)).toBeInTheDocument();
    clickSlot(2);
    confirmPull(2);
    expect(screen.getByText(/KHAY ĐÃ THÁO · NEB-SAS-26A003/)).toBeInTheDocument();
    const insertButtons = screen.getAllByRole('button', { name: /Lắp ổ/ });
    expect(new Set(insertButtons.map((button) => button.getAttribute('aria-label'))).size).toBe(insertButtons.length);
  });

  it('uses terminal data events for pasted commands, clear, and quick-command focus', () => {
    render(<App />);
    const terminal = terminalMocks.instances[0];
    expect(terminal?.onDataHandler).toBeDefined();
    act(() => terminal?.onDataHandler?.('backupctl status\rwait 15\r'));
    expect(screen.getAllByText('09:15').length).toBeGreaterThan(0);
    // Clearing must go through write(): terminal.clear() keeps the line the cursor is on.
    const clearScreen = '\x1b[2J\x1b[3J\x1b[H';
    act(() => terminal?.onDataHandler?.('clear\r'));
    expect(terminal?.write).toHaveBeenLastCalledWith(`${clearScreen}admin@srv-fs01:~$ `);
    terminal?.write.mockClear();
    act(() => terminal?.onDataHandler?.('\u000c'));
    expect(terminal?.write).toHaveBeenLastCalledWith(`${clearScreen}admin@srv-fs01:~$ `);
    fireEvent.click(screen.getByRole('button', { name: 'help' }));
    expect(terminal?.focus).toHaveBeenCalled();
  });

  it('requires an in-page confirmation before restarting an open ticket', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Làm lại từ đầu' }));
    expect(screen.getByRole('dialog', { name: 'Làm lại mô phỏng?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    expect(screen.queryByRole('dialog', { name: 'Làm lại mô phỏng?' })).not.toBeInTheDocument();
  });

  it('clears all workbench UI state after confirming a restart', () => {
    render(<App />);
    clickSlot(1);
    fireEvent.click(screen.getByRole('button', { name: /^2FAILED/i }));
    expect(screen.getByText('NEB-SAS-26A003')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Nhật ký BMC' }));
    fireEvent.change(screen.getByLabelText('Serial ổ đã tháo'), { target: { value: 'old-serial' } });
    fireEvent.change(screen.getByLabelText('Ghi chú xử lý'), { target: { value: 'old notes' } });
    fireEvent.click(screen.getByRole('button', { name: 'help' }));
    fireEvent.click(screen.getByRole('button', { name: 'Làm lại từ đầu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận làm lại' }));
    expect(screen.queryByText('NEB-SAS-26A003')).not.toBeInTheDocument();
    expect(screen.getByText('Chọn một khe để bắt đầu')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Lưu trữ' })).toHaveClass('tab-active');
    expect(screen.getByLabelText('Serial ổ đã tháo')).toHaveValue('');
    expect(screen.getByLabelText('Ghi chú xử lý')).toHaveValue('');
    expect(terminalMocks.instances).toHaveLength(2);
  });

  it('asks for a selected bay instead of silently choosing bay zero', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /NEB-SP-26B101/ }));
    expect(screen.getByText('Hãy chọn một khe trước khi lắp ổ.')).toBeInTheDocument();
    expect(screen.getByText('Chọn một khe để bắt đầu')).toBeInTheDocument();
  });

  it('labels empty bays and an empty inspector as TRỐNG', () => {
    render(<App />);
    clickSlot(4);
    expect(screen.getAllByText('TRỐNG').length).toBeGreaterThan(0);
    expect(screen.queryByText('AVAILABLE')).not.toBeInTheDocument();
  });
});
