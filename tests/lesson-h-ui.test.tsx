import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { apply, prompt, runCommand } from '../src/lessons/h/engine';
import type { Action, State } from '../src/lessons/h/types';
import LessonHWorkbench from '../src/lessons/h/Workbench';
import { loggedIn, NETWORK, Run } from './lesson-h-run';

const terminal = vi.hoisted(() => ({ opened: 0, type: (_text: string) => {}, keyHandler: (_event: Partial<KeyboardEvent>) => true as boolean, selected: false }));

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 80;
    open() { terminal.opened += 1; }
    write() {}
    focus() {}
    hasSelection() { return terminal.selected; }
    attachCustomKeyEventHandler(handler: typeof terminal.keyHandler) { terminal.keyHandler = handler; }
    onData(listener: (text: string) => void) { terminal.type = listener; return { dispose() {} }; }
    dispose() {}
  },
}));
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} dispose() {} } }));

beforeEach(() => {
  window.localStorage.clear();
  terminal.opened = 0;
});
afterEach(() => {
  cleanup();
  window.location.hash = '';
});

function openLesson(run?: Run) {
  if (run) window.localStorage.setItem('nebula-training-progress-h', JSON.stringify({ version: 1, actions: run.actions, hintsUsed: 0, hintLevels: {} }));
  window.location.hash = '#/bai/h';
  render(<App />);
}
const click = (name: string | RegExp, role = 'button') => fireEvent.click(screen.getAllByRole(role, { name })[0]);
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const typeLine = (line: string) => act(() => terminal.type(`${line}\r`));
function openBmc(ip = '10.20.99.51') {
  fill('Thanh địa chỉ', ip);
  click('Mở');
}
const saved = () => (JSON.parse(window.localStorage.getItem('nebula-training-progress-h') ?? '{"actions":[]}').actions as Action[]).at(-1);

/** On screen: the installer with the 12.4 image. */
const inInstaller = () => new Run().run('wget -c http://mirror.nebula.lan/iso/nebula-linux-12.4-x86_64.iso').act(
  { type: 'open_bmc', ip: '10.20.99.51' }, { type: 'mount_media', file: 'nebula-linux-12.4-x86_64.iso' }, { type: 'set_boot', choice: 'cdrom-once' }, { type: 'console_reboot' },
);

describe('Lesson H workbench', () => {
  it('is in the menu and opens on the full screen with its ticket', async () => {
    render(<App />);
    click(/Bài H/);
    expect(await screen.findByText('REQ-2026-0252')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thu nhỏ' })).toBeInTheDocument();
  });

  it('gives nothing away before the learner looks things up', () => {
    openLesson();
    expect(screen.getByLabelText('Thanh địa chỉ')).toHaveAttribute('placeholder', 'Nhập địa chỉ trang quản trị');
    expect(screen.getByLabelText('Ghi chú xử lý').getAttribute('placeholder')).not.toMatch(/12\.4|DATA|Nebula Linux/);
  });

  it('shows what the BMC really has: power, boot choice and attached image', () => {
    openLesson();
    openBmc('https://10.20.99.51/');
    expect(screen.getByText('Trống')).toBeInTheDocument();
    click('Ổ ảo', 'tab');
    click('Gắn nebula-linux-10.9-x86_64.iso');
    click('Khởi động', 'tab');
    fireEvent.click(screen.getByLabelText('CD ảo luôn luôn'));
    click('Tổng quan', 'tab');
    expect(screen.getByText('nebula-linux-10.9-x86_64.iso')).toBeInTheDocument();
    expect(screen.getByText('CD ảo luôn luôn')).toBeInTheDocument();
  });

  it('names a server by model and serial only, and refuses media on the others', () => {
    openLesson();
    openBmc('10.20.99.61');
    const browser = screen.getByRole('region', { name: 'Trình duyệt trên laptop' });
    expect(browser).toHaveTextContent('NB1-61E3P9');
    expect(browser).not.toHaveTextContent(/WEB01/i);
    click('Ổ ảo', 'tab');
    expect(browser).toHaveTextContent('Tài khoản không có quyền trên máy này.');
  });

  it('tells when no page answers and keeps the typed address', () => {
    openLesson();
    openBmc('10.20.30.51');
    expect(screen.getByText('Không kết nối được')).toBeInTheDocument();
    expect(screen.getByLabelText('Thanh địa chỉ')).toHaveValue('10.20.30.51');
  });

  it('asks before cutting power, naming only the serial, then shows the console', () => {
    openLesson();
    openBmc();
    click('Nguồn', 'tab');
    click('Khởi động lại cứng');
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('NB4-51A7K2');
    expect(within(dialog).getByRole('button', { name: 'Hủy' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(saved()).toEqual({ type: 'open_bmc', ip: '10.20.99.51' });
    click('Khởi động lại cứng');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Khởi động lại cứng' }));
    expect(screen.getByText(/No bootable device found/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Khởi động lại' })).toBeInTheDocument();
  });

  it('installs through the forms on the console', () => {
    openLesson(inInstaller());
    click('Console từ xa', 'tab');
    click('Bắt đầu cài');
    expect(screen.getByRole('status')).toHaveTextContent('Còn thiếu mục Mạng và tên máy và Ổ đích.');
    click(/^Mạng và tên máy/);
    for (const label of ['Địa chỉ IP', 'Prefix', 'Gateway', 'DNS', 'Tên máy']) expect(screen.getByLabelText(label)).toHaveValue('');
    fill('Địa chỉ IP', '10.20.30.510');
    fill('Prefix', '33');
    fill('Tên máy', 'srv_backup01');
    click('Lưu');
    expect(screen.getByLabelText('Địa chỉ IP')).toHaveAccessibleDescription('Không phải địa chỉ IPv4.');
    expect(screen.getByLabelText('Prefix')).toHaveAccessibleDescription('Prefix là số từ 1 tới 32.');
    expect(screen.getByLabelText('Gateway')).toHaveAccessibleDescription('Chưa nhập.');
    expect(screen.getByLabelText('Tên máy')).toHaveAccessibleDescription(/chữ cái/);
    fill('Địa chỉ IP', NETWORK.ip);
    fill('Prefix', '24');
    fill('Gateway', NETWORK.gateway);
    fill('DNS', NETWORK.dns);
    fill('Tên máy', NETWORK.hostname);
    click('Lưu');
    expect(saved()).toEqual({ type: 'installer_network', network: NETWORK });
    click(/^Ổ đích/);
    expect(screen.getAllByRole('radio').every((radio) => !(radio as HTMLInputElement).checked)).toBe(true);
    fireEvent.click(screen.getByLabelText(/sdb/));
    click('Xong');
    click('Bắt đầu cài');
    expect(screen.getByRole('dialog')).toHaveTextContent('Mọi dữ liệu trên sdb (480 GB) sẽ bị xoá.');
    click('Xoá ổ và cài');
    click('Khởi động lại');
    expect(screen.getByText(/srv-backup01 login:/)).toBeInTheDocument();
  });

  it('lists everything the learner needs in the records, without pointing at the open server', () => {
    openLesson(loggedIn());
    const records = screen.getByRole('heading', { name: 'Hồ sơ máy chủ' }).parentElement!;
    for (const text of ['srv-backup01', '10.20.30.51/24', '10.20.10.53', 'http://mirror.nebula.lan/iso/', 'RAID 6', '/srv/backup/repo', '/etc/nebula-backup/nebula-backup.yml', 'config/nebula-backup.yml trên DATA', 'srv-fs01, srv-db01, srv-app02, srv-app03, srv-web01, srv-web02']) expect(records).toHaveTextContent(text);
    expect(records.querySelectorAll('tbody tr[class]')).toHaveLength(0);
  });

  it('keeps one terminal while tabs change', () => {
    openLesson();
    for (const name of ['Terminal', 'Hồ sơ', 'Gợi ý', 'BMC']) click(name, 'tab');
    expect(terminal.opened).toBe(1);
  });

  it('edits a file opened with sudo nano and only shows it without sudo', () => {
    openLesson(loggedIn());
    typeLine('nano /etc/fstab');
    expect(screen.getByLabelText('Nội dung /etc/fstab')).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Lưu file' })).toBeNull();
    click('Đóng');
    typeLine('sudo nano /etc/fstab');
    fill('Nội dung /etc/fstab', '# trống\n');
    click('Lưu file');
    expect(saved()).toEqual({ type: 'save_file', via: 'ssh', path: '/etc/fstab', content: '# trống\n' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('repairs fstab from the console in emergency mode', () => {
    openLesson(loggedIn().run("echo '/dev/sdc1 /srv/backup xfs defaults 0 0' | sudo tee -a /etc/fstab", 'sudo reboot'));
    click('Console từ xa', 'tab');
    click('Sửa /etc/fstab');
    expect((screen.getByLabelText('Nội dung /etc/fstab') as HTMLTextAreaElement).value).toMatch(/\/dev\/sdc1/);
    fill('Nội dung /etc/fstab', '');
    click('Lưu file');
    click('Khởi động lại');
    expect(screen.getByText(/srv-backup01 login:/)).toBeInTheDocument();
  });

  it('closes the ticket and shows ten criteria', () => {
    openLesson();
    fill('Ghi chú xử lý', 'Chưa làm gì.');
    click(/Đóng phiếu/);
    expect(screen.getAllByText(/^(CHƯA ĐẠT|ĐẠT)$/)).toHaveLength(10);
  });
});

describe('Lesson H editor and saved rights', () => {
  it('asks the engine for rights, not the command text', () => {
    let state: State = loggedIn().state;
    const command = (line: string) => { const result = runCommand(state, line); state = result.state; return { ...result, prompt: prompt(state) }; };
    const dispatch = vi.fn((action: Action) => { state = apply(state, action).state; });
    render(<LessonHWorkbench state={state} prompt={prompt(state)} feedback="" dispatch={dispatch} command={command} notify={vi.fn()} onRequestReset={vi.fn()} />);
    act(() => terminal.type('sudo nano /etc/hostname\r'));
    expect(screen.getByLabelText('Nội dung /etc/hostname')).toHaveAttribute('readonly');
  });
});

describe('Terminal clipboard keys', () => {
  it('leaves Ctrl+V and Ctrl+C with a selection to the browser', () => {
    openLesson();
    const press = (key: string, extra = {}) => terminal.keyHandler({ key, ctrlKey: true, altKey: false, shiftKey: false, metaKey: false, ...extra });
    terminal.selected = false;
    expect(press('v')).toBe(false);
    expect(press('c')).toBe(true);
    terminal.selected = true;
    expect(press('c')).toBe(false);
    expect(press('l')).toBe(true);
    expect(press('v', { ctrlKey: false })).toBe(true);
  });
});
