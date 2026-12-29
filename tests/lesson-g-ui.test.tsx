import { fireEvent, render, screen, cleanup, act } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import LessonGWorkbench from '../src/lessons/g/Workbench';
import { apply, createState } from '../src/lessons/g/engine';
import type { Action, State } from '../src/lessons/g/types';
import { featuresFor, staysInHand, type RackLessonVariant } from '../src/lessons/c/variant';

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
  default: ({ state, selected, onEndpointTap, onRequestDisconnect, onOpenCrashCart }: any) => <section aria-label="Mô phỏng rack 3D cắt điện nhánh A">
    <output data-testid="scene-selected">{selected?.id ?? ''}</output>
    <output data-testid="strip-status">{selected ? `Đang cầm: ${selected.id}` : ''}</output>
    <button type="button" onClick={() => onRequestDisconnect('db01-psu2')}>Rút DB01 PSU2</button>
    <button type="button" onClick={() => onRequestDisconnect('srv-web02-psu2')}>Rút WEB02 PSU2</button>
    <button type="button" onClick={() => onEndpointTap('pdu-b-outlet-2')}>PDU B ổ 2</button>
    <button type="button" onClick={onOpenCrashCart}>Crash cart</button>
    <output data-testid="feed-state">{state.feedCut ? 'cut' : 'live'}</output>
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

describe('Lesson G UI', () => {
  it('registers the G route and neutral ticket conditions', async () => {
    navigate('#/bai/g');
    render(<App />);
    expect(await screen.findByText('Cắt điện nhánh A')).toBeInTheDocument();
    expect(screen.getByText('CHG-2026-0244')).toBeInTheDocument();
    expect(screen.getAllByText(/Mỗi PDU có aptomat 16 A/).length).toBeGreaterThan(0);
    const ticketDescription = screen.getByText(/Tối nay thợ điện thay aptomat/).textContent ?? '';
    expect(ticketDescription).not.toMatch(/lỗi|sự cố|DB01|WEB02/i);
  });

  it('shows G tabs, seven power records, and twelve network records', async () => {
    navigate('#/bai/g');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hồ sơ' }));
    expect(screen.getAllByRole('row')).toHaveLength(21); // 7 power rows + 12 network rows + their headers
    expect(screen.getAllByText('SRV-BACKUP01').length).toBeGreaterThan(0);
    expect(screen.getByText('10.20.30.62')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thợ điện' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nhãn dây' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'BMC' })).not.toBeInTheDocument();
  });

  it('confirms feed cut, can cancel, and restores through the electrician panel', async () => {
    const actions: unknown[] = [];
    function Harness() {
      const [state, setState] = useState(createState());
      return <LessonGWorkbench state={state} prompt="admin@laptop-hd07:~$ " feedback="" ticket={{ id: 'CHG-2026-0244', title: 'Ticket', description: 'Conditions', meta: [] }} dispatch={(action: any) => { actions.push(action); setState((current) => apply(current, action).state); }} command={() => ({ state, output: '', events: [], ok: true })} notify={vi.fn()} onRequestReset={vi.fn()} fullscreen />;
    }
    render(<Harness />);
    fireEvent.click(await screen.findByRole('button', { name: 'Thợ điện' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cho cắt nhánh A' }));
    expect(screen.getByRole('dialog', { name: 'Xác nhận cắt nhánh A' })).toHaveTextContent('Từ lúc đó rack chỉ còn nhánh B');
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    expect(screen.queryByRole('dialog', { name: 'Xác nhận cắt nhánh A' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cho cắt nhánh A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận cắt' }));
    expect(actions).toContainEqual({ type: 'cut_feed' });
    fireEvent.click(screen.getByRole('button', { name: 'Cho đóng lại nhánh A' }));
    expect(actions).toContainEqual({ type: 'restore_feed' });
  });

  it('asks only for a live PSU, then keeps the pulled power cable ready to plug', async () => {
    const actions: unknown[] = [];
    function Harness() {
      const [state, setState] = useState(createState());
      return <LessonGWorkbench state={state} prompt="" feedback="" ticket={{ id: 'CHG-2026-0244', title: 'Ticket', description: 'Conditions', meta: [] }} dispatch={(action: any) => { actions.push(action); setState((current) => apply(current, action).state); }} command={() => ({ state, output: '', events: [], ok: true })} notify={vi.fn()} onRequestReset={vi.fn()} fullscreen />;
    }
    render(<Harness />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rút DB01 PSU2' }));
    expect(screen.getByRole('dialog', { name: 'Xác nhận rút dây' })).toHaveTextContent('PSU này đang có điện');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận rút' }));
    expect(screen.getByTestId('scene-selected')).toHaveTextContent('db01-psu2');
    expect(screen.getByTestId('strip-status')).toHaveTextContent('Đang cầm: db01-psu2');
    fireEvent.click(screen.getByRole('button', { name: 'PDU B ổ 2' }));
    expect(actions).toEqual([{ type: 'disconnect_cable', cableId: 'db01-psu2' }, { type: 'connect_cable', first: 'db01-psu2', second: 'pdu-b-outlet-2' }]);
  });

  it('shows live-power wording, phone power buttons, and no records control column', async () => {
    navigate('#/bai/g');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hồ sơ' }));
    expect(screen.queryByText('Điều khiển')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Mở cổng và ổ cắm'));
    expect(screen.getByRole('button', { name: /SRV-WEB02:PSU2.*không có điện/i })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Nút nguồn SRV-/ })).toHaveLength(7);
    expect(screen.getByPlaceholderText('Ghi từng máy đã sửa gì và máy nào đã tắt trong lúc bảo trì')).toBeInTheDocument();
  });

  it('confirms only a live PSU disconnect', async () => {
    const actions: unknown[] = [];
    function Harness() {
      const [state, setState] = useState(createState());
      return <LessonGWorkbench state={state} prompt="" feedback="" ticket={{ id: 'CHG-2026-0244', title: 'Ticket', description: 'Conditions', meta: [] }} dispatch={(action: any) => { actions.push(action); setState((current) => apply(current, action).state); }} command={() => ({ state, output: '', events: [], ok: true })} notify={vi.fn()} onRequestReset={vi.fn()} fullscreen />;
    }
    render(<Harness />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rút WEB02 PSU2' }));
    expect(screen.queryByRole('dialog', { name: 'Xác nhận rút dây' })).not.toBeInTheDocument();
    expect(actions).toContainEqual({ type: 'disconnect_cable', cableId: 'srv-web02-psu2' });
  });

  function harness(start: State, actions: unknown[] = []) {
    return function Harness() {
      const [state, setState] = useState(start);
      return <LessonGWorkbench state={state} prompt="" feedback="" ticket={{ id: 'CHG-2026-0244', title: 'Ticket', description: 'Conditions', meta: [] }} dispatch={(action: any) => { actions.push(action); setState((current) => apply(current, action).state); }} command={() => ({ state, output: '', events: [], ok: true })} notify={vi.fn()} onRequestReset={vi.fn()} fullscreen />;
    };
  }
  const after = (...actions: Action[]): State => actions.reduce((state, action) => apply(state, action).state, createState());

  it('keeps the BMC link of a server that is off but still has power', async () => {
    const Harness = harness(after({ type: 'power_off', deviceId: 'srv-app02' }));
    render(<Harness />);
    expect(await screen.findByRole('button', { name: /^SRV-APP02 · cổng BMC.*có link/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^SRV-APP02 · NIC1.*không link/ })).toBeInTheDocument();
  });

  it('shows where a power cable really goes and never lights an outlet just because it is used', async () => {
    const Harness = harness(createState());
    render(<Harness />);
    const strayOutlet = await screen.findByRole('button', { name: 'PDU A · ổ 3, đang nối SRV-DB01:PSU2' });
    expect(strayOutlet.querySelector('.led-on')).toBeNull();
    const psu = screen.getByRole('button', { name: /^SRV-DB01:PSU2, đang nối PDU A · ổ 3, có điện/ });
    expect(psu).toHaveTextContent('→ PDU A · ổ 3 · có điện');
    expect(psu.querySelector('.led-on')).not.toBeNull();
  });

  it('offers the tripped breaker in the drawer and resets it', async () => {
    const actions: unknown[] = [];
    const Harness = harness(after(
      { type: 'disconnect_cable', cableId: 'db01-psu2' }, { type: 'connect_cable', first: 'db01-psu2', second: 'pdu-b-outlet-2' },
      { type: 'disconnect_cable', cableId: 'srv-web02-psu2' }, { type: 'connect_cable', first: 'srv-web02-psu2', second: 'pdu-b-outlet-12' },
      { type: 'cut_feed' },
    ), actions);
    render(<Harness />);
    fireEvent.click(await screen.findByRole('button', { name: 'Đóng lại aptomat PDU B' }));
    expect(actions).toEqual([{ type: 'reset_breaker', pduId: 'pdu-b' }]);
    expect(screen.queryByRole('button', { name: /Đóng lại aptomat/ })).not.toBeInTheDocument();
  });
});

describe('Rack lesson features', () => {
  it('keeps pulled network and BMC plugs in hand in F, every plug in G, none while mounting servers', () => {
    const kinds = ['psu', 'network', 'bmc'] as const;
    const held = (variant: RackLessonVariant) => kinds.filter((kind) => staysInHand(featuresFor(variant), kind));
    expect(held('c')).toEqual([]);
    expect(held('d')).toEqual([]);
    expect(held('f')).toEqual(['network', 'bmc']);
    expect(held('g')).toEqual(['psu', 'network', 'bmc']);
  });

  it('explains how to take equipment out in both mounting lessons', () => {
    for (const variant of ['c', 'd'] as const) {
      const titles = featuresFor(variant).guide.map(([title]) => title);
      expect(titles).toContain('Tháo thiết bị xuống');
      expect(titles).toContain('Switch và PDU');
    }
  });
});
