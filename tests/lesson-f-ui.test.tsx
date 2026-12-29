import { fireEvent, render, screen, cleanup, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import LessonFWorkbench from '../src/lessons/f/Workbench';
import { createState } from '../src/lessons/f/engine';

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 80;
    open() {}
    write() {}
    focus() {}
    onData() { return { dispose() {} }; }
    dispose() {}
  },
}));
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} dispose() {} } }));
vi.mock('../src/lessons/c/scene/RackScene', () => ({
  default: ({ state, selected, onEndpointTap, onOpenCrashCart, onRequestDisconnect, onAction, variant }: { state: any; selected: { id: string } | null; onEndpointTap: (id: string) => void; onOpenCrashCart: () => void; onRequestDisconnect: (id: string) => void; onAction: (action: unknown) => void; variant?: string }) => <section aria-label="Mô phỏng rack 3D sửa kết nối mạng">
    <output data-testid="scene-variant">{variant}</output>
    <button type="button" onClick={() => onEndpointTap('fs01-nic1-port')}>Chọn đầu FS01</button>
    <button type="button" onClick={() => onRequestDisconnect('db01-nic1')}>Rút DB01</button>
    <button type="button" onClick={onOpenCrashCart}>Crash cart</button>
    {selected && !state.cables['fs01-nic1']?.connectedTo ? <><button type="button" onClick={() => onAction({ type: 'test_cable', cableId: 'fs01-nic1' })}>Thử dây</button><button type="button" onClick={() => onAction({ type: 'replace_cable', cableId: 'fs01-nic1' })}>Thay dây mới</button></> : null}
  </section>,
}));

afterEach(() => cleanup());
beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '';
});

function navigate(hash: string) {
  act(() => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

describe('Lesson F UI', () => {
  it('registers the F route and ticket', async () => {
    navigate('#/bai/f');
    render(<App />);
    expect(await screen.findByText('Sáng nay mất mạng')).toBeInTheDocument();
    expect(screen.getByText('INC-2026-0231')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hồ sơ' })).toBeInTheDocument();
  });

  it('shows a 12-row Hồ sơ table and F-only drawer tabs', async () => {
    navigate('#/bai/f');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hồ sơ' }));
    expect(screen.getAllByRole('row')).toHaveLength(13);
    expect(screen.getByText('SW-CORE Gi1/0/10')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'BMC' })).not.toBeInTheDocument();
    expect(screen.getAllByText('VLAN')).toHaveLength(13); // the header plus a phone-only prefix on each of the 12 rows
  });

  it('exposes 12 label selects and the unplugged cable actions', async () => {
    const state = createState();
    state.cables['fs01-nic1'].connectedTo = undefined;
    state.ports['fs01-nic1-port'].connectedTo = undefined;
    state.ports['sw-core-port-10'].connectedTo = undefined;
    render(<LessonFWorkbench state={state} prompt="" feedback="" dispatch={vi.fn()} command={() => ({ state, output: '', events: [], ok: true })} notify={vi.fn()} onRequestReset={vi.fn()} fullscreen />);
    await screen.findByTestId('scene-variant');
    fireEvent.click(screen.getByRole('tab', { name: 'Nhãn dây' }));
    expect(document.querySelectorAll('select[id^="label-"]')).toHaveLength(12);
    fireEvent.click(screen.getByRole('button', { name: /SRV-FS01.*NIC1/ }));
    expect(await screen.findByRole('button', { name: 'Thử dây' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Thay dây mới' })).toBeInTheDocument();
  });

  it('keeps test/replace feedback in the rack feedback line and refuses crash cart', async () => {
    const dispatch = vi.fn();
    const state = createState();
    render(<LessonFWorkbench state={state} prompt="" feedback="" dispatch={dispatch} command={() => ({ state, output: '', events: [], ok: true })} notify={vi.fn()} onRequestReset={vi.fn()} fullscreen />);
    await screen.findByTestId('scene-variant');
    fireEvent.click(screen.getByRole('button', { name: 'Crash cart' }));
    expect(dispatch).toHaveBeenCalledWith({ type: 'open_crash_cart' });
    const unplugged = createState();
    unplugged.cables['fs01-nic1'].connectedTo = undefined;
    unplugged.ports['fs01-nic1-port'].connectedTo = undefined;
    unplugged.ports['sw-core-port-10'].connectedTo = undefined;
    cleanup();
    render(<LessonFWorkbench state={unplugged} prompt="" feedback="" dispatch={dispatch} command={() => ({ state: unplugged, output: '', events: [], ok: true })} notify={vi.fn()} onRequestReset={vi.fn()} fullscreen />);
    await screen.findByTestId('scene-variant');
    fireEvent.click(screen.getByRole('button', { name: /SRV-FS01.*NIC1/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Thử dây' }));
    expect(dispatch).toHaveBeenCalledWith({ type: 'test_cable', cableId: 'fs01-nic1' });
  });

  it('uses the F ticket note placeholder', () => {
    const state = createState();
    render(<LessonFWorkbench state={state} prompt="" feedback="" ticket={{ id: 'INC-2026-0231', title: 'Ticket', description: 'Symptoms', meta: [] }} dispatch={vi.fn()} command={() => ({ state, output: '', events: [], ok: true })} notify={vi.fn()} onRequestReset={vi.fn()} fullscreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Xem phiếu' }));
    expect(screen.getByPlaceholderText('Ghi tên từng máy bị lỗi, nguyên nhân và đã sửa gì')).toBeInTheDocument();
  });
});
