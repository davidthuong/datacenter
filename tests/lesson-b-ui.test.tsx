import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';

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

afterEach(() => cleanup());
beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/bai/b';
  terminalMocks.instances.length = 0;
});

function send(...lines: string[]) {
  const terminal = terminalMocks.instances.at(-1);
  act(() => terminal?.onDataHandler?.(`${lines.join('\r')}\r`));
}

function openB() {
  render(<App />);
  expect(screen.getByText('Web nội bộ')).toBeInTheDocument();
}

function fillAndClose() {
  fireEvent.change(screen.getByLabelText('Nguyên nhân gốc'), { target: { value: 'Log không được xoay vòng' } });
  fireEvent.change(screen.getByLabelText('Ghi chú xử lý'), { target: { value: 'Đã giải phóng dung lượng và sửa logrotate.' } });
  fireEvent.click(screen.getByRole('button', { name: /Đóng ticket/ }));
}

describe('Lesson B workbench', () => {
  it('renders the ticket, terminal, quick commands, and topology placeholders', () => {
    openB();
    expect(screen.getByText('Intranet báo lỗi khi gửi đơn nghỉ phép')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ssh admin@srv-web01' })).toBeInTheDocument();
    expect(screen.getAllByText('?').length).toBeGreaterThan(0);
  });

  it('keys lesson routes so direct navigation from A to B starts fresh', () => {
    window.location.hash = '#/bai/a';
    const view = render(<App />);
    expect(screen.getByText('Ổ cứng hỏng')).toBeInTheDocument();
    act(() => { window.location.hash = '#/bai/b'; window.dispatchEvent(new HashChangeEvent('hashchange')); });
    expect(screen.getByText('Web nội bộ')).toBeInTheDocument();
    expect(screen.queryByText('Mặt trước / 2U')).not.toBeInTheDocument();
    view.unmount();
  });

  it('keeps the close-ticket button disabled until HTTP 200', () => {
    openB();
    expect(screen.getByRole('button', { name: /Đóng ticket/ })).toBeDisabled();
    send('ssh admin@srv-web01', 'sudo truncate -s 0 /var/log/intranet-app/app.log');
    expect(screen.getByRole('button', { name: /Đóng ticket/ })).toBeEnabled();
  });

  it('takes the correct safe path and passes all criteria', () => {
    openB();
    send('ssh admin@srv-web01', 'ls /var/log/intranet-app', 'sudo truncate -s 0 /var/log/intranet-app/app.log', 'sudo nano /etc/logrotate.d/intranet-app');
    expect(screen.getByRole('dialog', { name: '/etc/logrotate.d/intranet-app' })).toBeInTheDocument();
    const config = '/var/log/intranet-app/*.log {\n daily\n rotate 7\n compress\n copytruncate\n}';
    fireEvent.change(screen.getByLabelText('Nội dung /etc/logrotate.d/intranet-app'), { target: { value: config } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    send('sudo logrotate -d /etc/logrotate.d/intranet-app');
    fillAndClose();
    expect(screen.getByText('Ca xử lý hoàn tất')).toBeInTheDocument();
  });

  it('keeps HTTP 500 after rm until the app restarts', () => {
    openB();
    send('ssh admin@srv-web01', 'ls /var/log/intranet-app', 'sudo rm /var/log/intranet-app/app.log');
    expect(screen.getByRole('button', { name: /Đóng ticket/ })).toBeDisabled();
    send('sudo systemctl restart intranet-app');
    expect(screen.getByRole('button', { name: /Đóng ticket/ })).toBeEnabled();
  });

  it('shows the in-page editor and prevents saving without sudo', () => {
    openB();
    send('ssh admin@srv-web01', 'nano /etc/logrotate.d/intranet-app');
    expect(screen.getByRole('dialog', { name: '/etc/logrotate.d/intranet-app' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lưu' })).toBeDisabled();
    expect(screen.getByLabelText('Nội dung /etc/logrotate.d/intranet-app')).toHaveAttribute('readonly');
  });

  it('saves an edited file and replays the saved content after reload', () => {
    openB();
    send('ssh admin@srv-web01', 'sudo nano /etc/logrotate.d/intranet-app');
    const content = '/var/log/intranet-app/app.log {\n daily\n rotate 7\n compress\n copytruncate\n}';
    fireEvent.change(screen.getByLabelText('Nội dung /etc/logrotate.d/intranet-app'), { target: { value: content } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    expect(window.localStorage.getItem('nebula-training-progress-b')).toContain('save_file');
    cleanup();
    terminalMocks.instances.length = 0;
    render(<App />);
    send('sudo nano /etc/logrotate.d/intranet-app');
    expect(screen.getByLabelText('Nội dung /etc/logrotate.d/intranet-app')).toHaveValue(content);
  });

  it('reveals topology facts only after the learner checks them', () => {
    openB();
    // Nothing on the opening screen may give the diagnosis away.
    expect(screen.queryByText(/100%/)).not.toBeInTheDocument();
    expect(screen.getAllByText('?').length).toBeGreaterThanOrEqual(3);
    send('ssh admin@srv-web01', 'df -h', 'systemctl status nginx');
    expect(screen.getByText('/')).toBeInTheDocument();
    expect(screen.getAllByText('active').length).toBeGreaterThan(0);
  });

  it('keeps hint levels per state-dependent set and restores the earlier set', () => {
    openB();
    fireEvent.click(screen.getByRole('button', { name: 'Gợi ý (1/3)' }));
    expect(screen.getByText(/Bắt đầu bằng cách kiểm tra/)).toBeInTheDocument();

    send('ssh admin@srv-web01');
    expect(screen.getByRole('button', { name: 'Gợi ý (1/3)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Gợi ý (1/3)' }));
    send('exit');

    expect(screen.getByText(/Bắt đầu bằng cách kiểm tra/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gợi ý (2/3)' })).toBeInTheDocument();
    expect(window.localStorage.getItem('nebula-training-progress-b')).toContain('"hintsUsed":2');
  });

  it('records reboot downtime and fails the safety criterion', () => {
    openB();
    send('ssh admin@srv-web01', 'ls /var/log/intranet-app', 'sudo truncate -s 0 /var/log/intranet-app/app.log', 'sudo reboot');
    fillAndClose();
    expect(screen.getAllByText('CHƯA ĐẠT').length).toBeGreaterThan(0);
    expect(screen.getByText(/5 phút do reboot/)).toBeInTheDocument();
  });

  it('reloads in the middle of SSH and restores the server prompt', () => {
    openB();
    send('ssh admin@srv-web01');
    cleanup();
    terminalMocks.instances.length = 0;
    render(<App />);
    expect(terminalMocks.instances[0]?.write).toHaveBeenCalledWith('admin@srv-web01:/home/admin$ ');
  });
});
