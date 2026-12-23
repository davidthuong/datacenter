import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { LessonTicket, LessonWorkbenchProps } from '../types';

export type RackLessonVariant = 'c' | 'd';
import { devicePowerState, fixtureOf, linkStatus } from './engine';
import { devicePowerState as dDevicePowerState, linkStatus as dLinkStatus } from '../d/engine';
import { cableLabelOptions as dCableLabelOptions, newServerLabelOptions as dServerLabelOptions, newServers as dServers } from '../d/scenario';
import { PDU_OUTLET_COUNT } from './types';
import type { Cable, Outlet, Port } from './types';
import { labelOptions, serverLabelOptions } from './scenario';
import { TerminalPanel } from '../../shell/TerminalPanel';

const RackScene = lazy(() => import('./scene/RackScene'));
import { TicketPanel } from '../../shell/TicketPanel';

type SelectedEndpoint = { id: string; label: string } | null;
type PendingDisconnect = { cableId: string; label: string } | null;
type PendingPowerOff = { deviceId: string; label: string } | null;
type DrawerTab = 'ticket' | 'hints' | 'cabling' | 'bmc' | 'labels' | 'terminal';

const appCableIds = ['srv-app02-psu1', 'srv-app02-psu2', 'srv-app02-bmc', 'srv-app02-nic1'] as const;
const newServerIds = ['srv-bak01', 'srv-app03', 'srv-web01', 'srv-web02'] as const;
const dCableIds = newServerIds.flatMap((id) => [`${id}-psu1`, `${id}-psu2`, `${id}-bmc`, `${id}-nic1`]);

function endpointName(state: any, id: string): string {
  return state.ports[id]?.name ?? state.outlets[id]?.name ?? state.cables[id]?.name ?? id;
}

function connectionForEndpoint(state: any, endpointId: string): { cable: Cable; peerId: string } | undefined {
  // Production NIC ports have a cable whose id differs from the port id.
  const directCable = state.cables[endpointId] ?? (Object.values(state.cables) as Cable[]).find((cable) => cable.endpointId === endpointId);
  if (directCable?.connectedTo) return { cable: directCable, peerId: directCable.connectedTo };
  const port = state.ports[endpointId];
  const outlet = state.outlets[endpointId];
  const cableId = port?.connectedTo ?? outlet?.connectedTo;
  if (!cableId) return undefined;
  const cable = state.cables[cableId];
  if (!cable?.connectedTo) return undefined;
  const peerId = cable.endpointId === endpointId ? cable.connectedTo : cable.endpointId;
  return peerId ? { cable, peerId } : undefined;
}

function endpointKindLabel(endpoint: Port | Outlet | Cable): string {
  if ('index' in endpoint) return 'Ổ cắm';
  if ('kind' in endpoint && endpoint.kind === 'psu') return 'PSU';
  if ('kind' in endpoint && endpoint.kind === 'bmc') return 'BMC';
  return 'Cổng mạng';
}

function isNetworkEndpoint(endpoint: Port | Outlet | Cable): boolean {
  return 'kind' in endpoint && endpoint.kind !== 'psu';
}

function endpointPowerReady(state: any, endpointId: string, variant: RackLessonVariant = 'c'): boolean {
  const port = state.ports[endpointId];
  if (!port) return true;
  if (port.deviceId === 'srv-app02' && port.kind === 'network') return state.poweredOn;
  return (variant === 'd' ? dDevicePowerState(state, port.deviceId) : devicePowerState(state, port.deviceId));
}

function endpointLinkUp(state: any, id: string, endpoint: Port | Outlet | Cable, connection: { cable: Cable; peerId: string } | undefined, variant: RackLessonVariant = 'c'): boolean {
  if (!connection || !isNetworkEndpoint(endpoint)) return false;
  const endpointPortId = state.cables[id]?.endpointId ?? id;
  const status = variant === 'd' ? dLinkStatus(state, endpointPortId) : linkStatus(state, endpointPortId);
  return status.up
    && endpointPowerReady(state, connection.cable.endpointId, variant)
    && endpointPowerReady(state, connection.cable.connectedTo ?? connection.peerId, variant);
}

function PanelTitle({ eyebrow, title, action }: { eyebrow: string; title: string; action?: React.ReactNode }) {
  return <div className="panel-title"><div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2></div>{action}</div>;
}

function TicketForm({ state, ticket, dispatch }: { state: any; ticket: LessonTicket; dispatch: (action: any) => void }) {
  const [notes, setNotes] = useState(state.ticket.notes);
  useEffect(() => setNotes(state.ticket.notes), [state.ticket.notes]);
  return <TicketPanel ticket={ticket}>
    <form className="ticket-form" onSubmit={(event) => { event.preventDefault(); dispatch({ type: 'close_ticket', notes }); }}>
      <label htmlFor="lesson-c-notes">Ghi chú xử lý<textarea id="lesson-c-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Mô tả lắp đặt, cấp nguồn, nối mạng và kiểm tra" rows={4} /></label>
      <button className="button button-primary" type="submit">Đóng ticket <span aria-hidden="true">↗</span></button>
    </form>
  </TicketPanel>;
}


function EndpointButton({ state, id, onTap, selectedId, variant = 'c' }: { state: any; id: string; onTap: (id: string) => void; selectedId?: string; variant?: RackLessonVariant }) {
  const endpoint = state.ports[id] ?? state.outlets[id] ?? state.cables[id];
  if (!endpoint) return null;
  const connection = connectionForEndpoint(state, id);
  const connectionLabel = connection ? `→ ${endpointName(state, connection.peerId)}` : undefined;
  const detail = connection?.cable.label ?? state.cables[id]?.label ?? connectionLabel;
  const connected = Boolean(connection);
  const network = isNetworkEndpoint(endpoint);
  const linkUp = network ? endpointLinkUp(state, id, endpoint, connection, variant) : undefined;
  const linkLabel = network ? `, ${linkUp ? 'có link' : 'không link'}` : '';
  const ledOn = linkUp ?? connected;
  return <button className={`endpoint-button ${connected ? 'endpoint-connected' : ''} ${network ? 'endpoint-network' : ''} ${selectedId === id ? 'endpoint-selected' : ''}`} type="button" onClick={() => onTap(id)} aria-label={`${endpoint.name}${connection ? `, đang nối ${connection.peerId ? endpointName(state, connection.peerId) : ''}` : ', đang trống'}${linkLabel}`}>
    <span className={`endpoint-led ${ledOn ? 'led-on' : ''}`} aria-hidden="true">{ledOn ? '●' : '○'}</span><span className="endpoint-copy"><strong>{endpoint.name}</strong><small>{endpointKindLabel(endpoint)}{detail ? ` ${detail}` : ' · trống'}{network ? ` · ${linkUp ? 'có link' : 'không link'}` : ''}</small></span>
  </button>;
}

function AccessibleCablingList({ state, selected, onTap, forceOpen = false, variant = 'c' }: { state: any; selected: SelectedEndpoint; onTap: (id: string) => void; forceOpen?: boolean; variant?: RackLessonVariant }) {
  const isFixtureAvailable = (deviceId: 'sw-core' | 'sw-mgmt' | 'pdu-a' | 'pdu-b') => fixtureOf(state, deviceId).position === 'in';
  const groups: Array<[string, string[]]> = [
    ['SRV-APP02', appCableIds as unknown as string[]],
    ['PDU A', Array.from({ length: PDU_OUTLET_COUNT }, (_, index) => `pdu-a-outlet-${index + 1}`)],
    ['PDU B', Array.from({ length: PDU_OUTLET_COUNT }, (_, index) => `pdu-b-outlet-${index + 1}`)],
    ['SW-MGMT', ['sw-mgmt-port-12', 'sw-mgmt-port-13', 'sw-mgmt-port-14', ...(variant === 'd' ? ['sw-mgmt-port-15', 'sw-mgmt-port-16', 'sw-mgmt-port-17', 'sw-mgmt-port-18', 'sw-mgmt-port-19'] : [])]],
    ['SW-CORE', ['sw-core-port-24', 'sw-core-port-23', 'sw-core-port-25', 'sw-core-port-10', 'sw-core-port-11', ...(variant === 'd' ? ['sw-core-port-12', 'sw-core-port-13', 'sw-core-port-14', 'sw-core-port-15', 'sw-core-port-16'] : [])]],
    ['SRV-FS01', ['fs01-psu1', 'fs01-psu2', 'fs01-nic1-port']],
    ['SRV-DB01', ['db01-psu1', 'db01-psu2', 'db01-nic1-port']],
    ...(variant === 'd' ? newServerIds.map((id) => [dServers[id].name.split(' · ')[0], dCableIds.filter((cableId) => cableId.startsWith(`${id}-`))] as [string, string[]]) : []),
  ];
  return <details className="panel accessible-cabling-list" open={forceOpen || undefined}>
    <summary className="button button-quiet" role="button" aria-label="Mở cổng và ổ cắm">Mở cổng và ổ cắm</summary>
    <div className="device-groups">
      {groups.map(([title, ids]) => {
        const fixtureId = title === 'SW-CORE' ? 'sw-core' : title === 'SW-MGMT' ? 'sw-mgmt' : title === 'PDU A' ? 'pdu-a' : title === 'PDU B' ? 'pdu-b' : null;
        const visibleIds = fixtureId && !isFixtureAvailable(fixtureId) ? [] : ids;
        return <section key={title} className="device-group"><h3>{title}</h3><div className="endpoint-list">{visibleIds.map((id) => <EndpointButton key={id} state={state} id={id} onTap={onTap} selectedId={selected?.id} variant={variant} />)}</div></section>;
      })}
    </div>
  </details>;
}

function LabelPanel({ state, dispatch, variant = 'c' }: { state: any; dispatch: (action: any) => void; variant?: RackLessonVariant }) {
  const ids = variant === 'd' ? dCableIds : [...appCableIds];
  const labelSets: Record<string, string[]> = variant === 'd' ? dCableLabelOptions : Object.fromEntries(ids.map((id) => [id, labelOptions]));
  const serverIds = variant === 'd' ? newServerIds : [];
  return <section className="panel labels-panel"><PanelTitle eyebrow="HỒ SƠ CÁP" title="Nhãn sau khi lắp" /><div className="label-form">
    {ids.map((id) => <label key={id} htmlFor={`label-${id}`}>{state.cables[id]?.name}<select id={`label-${id}`} value={state.cables[id]?.label ?? ''} onChange={(event) => dispatch({ type: 'select_cable_label', cableId: id, label: event.target.value })}><option value="">Chọn nhãn…</option>{labelSets[id]?.map((option: string) => <option key={option} value={option}>{option}</option>)}</select></label>)}
    {variant === 'd' ? serverIds.map((id) => <label key={id} htmlFor={`server-label-${id}`}>{dServers[id].name.split(' · ')[0]}<select id={`server-label-${id}`} value={state.labels[id] ?? ''} onChange={(event) => dispatch({ type: 'select_server_label', deviceId: id, label: event.target.value })}><option value="">Chọn nhãn…</option>{dServerLabelOptions[id].map((option) => <option key={option} value={option}>{option}</option>)}</select></label>) : <label htmlFor="server-label">Nhãn tên trên server<select id="server-label" value={state.labels.server ?? ''} onChange={(event) => dispatch({ type: 'select_server_label', label: event.target.value })}><option value="">Chọn nhãn…</option>{serverLabelOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>}
  </div></section>;
}

function CrashCart({ state, dispatch, panelRef, focusToken, onClose }: { state: any; dispatch: (action: any) => void; panelRef: React.RefObject<HTMLElement | null>; focusToken: number; onClose?: () => void }) {
  const [ip, setIp] = useState('');
  const [gateway, setGateway] = useState('');
  const ipRef = useRef<HTMLInputElement>(null);
  const lastFocusToken = useRef(focusToken);
  const open = state.console === 'crash-cart' && state.crashCartOpen;
  useEffect(() => {
    if (!open || lastFocusToken.current === focusToken) return;
    lastFocusToken.current = focusToken;
    const panel = panelRef.current;
    if (typeof panel?.scrollIntoView === 'function') panel.scrollIntoView({ block: 'nearest' });
    ipRef.current?.focus();
  }, [focusToken, open, panelRef]);
  return <section ref={panelRef} hidden={!open} className="panel crash-cart-panel"><PanelTitle eyebrow="MÀN HÌNH TẠI CHỖ" title="Cài đặt BMC" action={<span className="status-pill status-cyan">ĐANG CẮM</span>} /><form className="crash-cart-form" onSubmit={(event) => { event.preventDefault(); dispatch({ type: 'set_bmc_ip', ip, gateway }); }}><label htmlFor="bmc-ip">IP/prefix<input ref={ipRef} id="bmc-ip" value={ip} onChange={(event) => setIp(event.target.value)} placeholder="Nhập địa chỉ IPv4/prefix" /></label><label htmlFor="bmc-gateway">Gateway<input id="bmc-gateway" value={gateway} onChange={(event) => setGateway(event.target.value)} placeholder="Nhập gateway IPv4" /></label><div className="form-actions"><button className="button button-primary" type="submit">Lưu cấu hình BMC</button><button className="button button-quiet" type="button" onClick={() => { dispatch({ type: 'close_crash_cart' }); onClose?.(); }}>Rút màn hình</button></div></form><div className="saved-config"><span>Giá trị đã lưu</span><strong>{state.bmcIp.ip ? `${state.bmcIp.ip}/${state.bmcIp.prefix} · gateway ${state.bmcIp.gateway}` : 'Chưa cấu hình'}</strong></div></section>;
}

function DisconnectDialog({ pending, onCancel, onConfirm }: { pending: PendingDisconnect; onCancel: () => void; onConfirm: () => void }) {
  if (!pending) return null;
  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Xác nhận rút dây"><div className="confirm-modal"><span className="modal-mark">!</span><h2 id="disconnect-title">Xác nhận rút dây</h2><p>Bạn sắp rút {pending.label}. Thao tác này sẽ được ghi nhận trong mô phỏng.</p><div className="modal-actions"><button className="button button-quiet" type="button" onClick={onCancel}>Hủy</button><button className="button button-danger" type="button" onClick={onConfirm}>Xác nhận rút</button></div></div></div>;
}

function PowerOffDialog({ pending, onCancel, onConfirm }: { pending: PendingPowerOff; onCancel: () => void; onConfirm: () => void }) {
  if (!pending) return null;
  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Xác nhận tắt nguồn"><div className="confirm-modal"><span className="modal-mark">!</span><h2>Xác nhận tắt nguồn</h2><p>Bạn sắp tắt {pending.label}. Thao tác này sẽ được ghi nhận trong mô phỏng.</p><div className="modal-actions"><button className="button button-quiet" type="button" onClick={onCancel}>Hủy</button><button className="button button-danger" type="button" onClick={onConfirm}>Xác nhận tắt</button></div></div></div>;
}

export default function LessonCWorkbench({ state, prompt, feedback, ticket, dispatch, command, onRequestReset, fullscreen = false, onToggleFullscreen, onBackToLessons, hintContent, variant = 'c' }: LessonWorkbenchProps<any, any> & { variant?: RackLessonVariant }) {
  const [selected, setSelected] = useState<SelectedEndpoint>(null);
  const [connectedFocus, setConnectedFocus] = useState<{ cableId: string; label: string } | null>(null);
  const [pendingDisconnect, setPendingDisconnect] = useState<PendingDisconnect>(null);
  const [pendingPowerOff, setPendingPowerOff] = useState<PendingPowerOff>(null);
  const [crashCartFocusToken, setCrashCartFocusToken] = useState(0);
  const crashCartPanelRef = useRef<HTMLElement>(null);
  const ticketRef = useRef<HTMLElement>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('ticket');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const shellTicket = ticket ?? { id: 'CHG-2026-0117', title: 'Lắp SRV-APP02 vào rack R01', description: 'Thực hiện thay đổi phần cứng theo phiếu.', meta: [] };
  const openDrawer = (tab: DrawerTab) => { setDrawerTab(tab); setDrawerOpen(true); };
  const handleEndpointTap = (id: string) => {
    if (!id) { setSelected(null); setConnectedFocus(null); return; }
    const connection = connectionForEndpoint(state, id);
    if (connection) {
      setSelected(null);
      setConnectedFocus({ cableId: connection.cable.id, label: `${endpointName(state, connection.cable.endpointId)} ${connection.cable.connectedTo ? `→ ${endpointName(state, connection.cable.connectedTo)}` : ''}` });
      return;
    }
    setConnectedFocus(null);
    if (!selected) { setSelected({ id, label: endpointName(state, id) }); return; }
    if (selected.id === id) { setSelected(null); return; }
    dispatch({ type: 'connect_cable', first: selected.id, second: id });
    setSelected(null);
  };

  const requestDisconnect = (cableId: string) => {
    const cable = state.cables[cableId];
    if (!cable) return;
    const label = `${endpointName(state, cable.endpointId)} → ${cable.connectedTo ? endpointName(state, cable.connectedTo) : 'chưa cắm'}`;
    if (cable.endpointId.startsWith('fs01-') || cable.endpointId.startsWith('db01-')) setPendingDisconnect({ cableId, label });
    else { dispatch({ type: 'disconnect_cable', cableId }); setConnectedFocus(null); }
  };

  const closeDrawer = () => setDrawerOpen(false);
  const handleEscape = () => {
    if (pendingDisconnect) { setPendingDisconnect(null); return; }
    if (pendingPowerOff) { setPendingPowerOff(null); return; }
    // Another dialog (the reset confirmation) is on top; leave the layout behind it alone.
    if (document.querySelector('.modal-backdrop')) return;
    if (fullscreen && drawerOpen) { closeDrawer(); return; }
    if (fullscreen) onToggleFullscreen?.();
  };
  const drawerPanel = (tab: DrawerTab, content: React.ReactNode) => <section className={`c-drawer-panel c-panel-${tab} ${drawerTab === tab ? 'is-active' : ''}`}>{content}</section>;
  const scene = <Suspense fallback={<section className="rack-scene panel rack-scene-loading" role="status">Đang dựng rack 3D…</section>}>
    <RackScene
      state={state}
      feedback={feedback}
      selected={selected}
      connectedFocus={connectedFocus ? { cableId: connectedFocus.cableId, label: connectedFocus.label } : null}
      onEndpointTap={handleEndpointTap}
      onPower={(deviceId) => {
        if (deviceId && (deviceId === 'srv-fs01' || deviceId === 'srv-db01' || (variant === 'd' && deviceId.startsWith('srv-')))) {
          const powered = variant === 'd' ? dDevicePowerState(state, deviceId) : devicePowerState(state, deviceId);
          if (powered) setPendingPowerOff({ deviceId, label: state.devices[deviceId]?.name?.split(' · ')[0] ?? deviceId });
          else dispatch({ type: 'press_power', deviceId });
        } else {
          dispatch({ type: state.poweredOn ? 'power_off' : 'press_power' });
        }
      }}
      onOpenCrashCart={() => { setCrashCartFocusToken((value) => value + 1); dispatch({ type: 'open_crash_cart' }); if (fullscreen) openDrawer('bmc'); }}
      onRequestDisconnect={(cableId) => requestDisconnect(cableId)}
      onClearEndpointSelection={() => { setSelected(null); setConnectedFocus(null); }}
      onAction={dispatch}
      variant={variant}
      onShowTicket={() => fullscreen ? openDrawer('ticket') : ticketRef.current?.scrollIntoView({ block: 'nearest' })}
      onEscape={handleEscape}
      fullscreen={fullscreen}
    />
  </Suspense>;
  const dialogs = <>
    <DisconnectDialog pending={pendingDisconnect} onCancel={() => setPendingDisconnect(null)} onConfirm={() => { if (pendingDisconnect) dispatch({ type: 'disconnect_cable', cableId: pendingDisconnect.cableId }); setPendingDisconnect(null); setConnectedFocus(null); }} />
    <PowerOffDialog pending={pendingPowerOff} onCancel={() => setPendingPowerOff(null)} onConfirm={() => { if (pendingPowerOff) dispatch({ type: 'power_off', deviceId: pendingPowerOff.deviceId }); setPendingPowerOff(null); }} />
  </>;
  const crashCartPlugged = state.console === 'crash-cart' && state.crashCartOpen;
  const drawer = <aside className={`c-drawer ${drawerOpen ? 'is-open' : ''}`} aria-label="Bảng thao tác bổ sung">
    <div className="c-drawer-head"><span className="eyebrow">KHU VỰC HỖ TRỢ</span><button className="button button-small button-quiet" type="button" onClick={closeDrawer}>Đóng ngăn</button></div>
    <div className="c-drawer-tabs" role="tablist" aria-label="Nội dung khu vực hỗ trợ">
      {([['ticket', 'Phiếu'], ['hints', 'Gợi ý'], ['cabling', 'Cổng & ổ cắm'], ['bmc', 'BMC'], ['labels', 'Nhãn dây'], ['terminal', 'Terminal']] as const).map(([tab, label]) => <button key={tab} type="button" role="tab" aria-selected={drawerTab === tab} className={drawerTab === tab ? 'tab-active' : ''} onClick={() => { setDrawerTab(tab); setDrawerOpen(true); }}>{label}</button>)}
    </div>
    <div className="c-drawer-body">
      {drawerPanel('ticket', <section ref={ticketRef}><TicketForm state={state} ticket={shellTicket} dispatch={dispatch} /></section>)}
      {fullscreen ? drawerPanel('hints', <div className="c-drawer-hints">{hintContent ?? <p className="muted-note">Không có gợi ý.</p>}</div>) : null}
      {drawerPanel('cabling', <><div className="c-below-scene-heading"><div><span className="eyebrow">CHẶNG 2 · MẶT SAU 3D</span><h2>Đi dây và cấu hình</h2></div></div><AccessibleCablingList state={state} selected={selected} onTap={handleEndpointTap} forceOpen variant={variant} /></>)}
      {drawerPanel('bmc', <>{fullscreen && !crashCartPlugged ? <p className="c-drawer-note">Chưa cắm màn hình tại chỗ vào server.</p> : null}<CrashCart state={state} dispatch={dispatch} panelRef={crashCartPanelRef} focusToken={crashCartFocusToken} onClose={closeDrawer} /></>)}
      {drawerPanel('labels', <div className="c-secondary-grid"><LabelPanel state={state} dispatch={dispatch} variant={variant} /></div>)}
      {drawerPanel('terminal', <div className="c-terminal-grid"><TerminalPanel helpText={<><code>server</code> chuyển sang console SRV-APP02; <code>laptop</code> chuyển về laptop quản trị.</>} prompt={prompt} onCommand={command} quickCommands={['help', 'server', 'laptop', 'ping ']} /></div>)}
    </div>
    {fullscreen ? <div className="c-drawer-footer"><button className="button button-quiet" type="button" onClick={onRequestReset}>Làm lại từ đầu</button></div> : null}
  </aside>;

  // One tree for both modes: CSS rearranges it, so typed notes, the terminal and the 3D view survive the toggle.
  return <div className={`lesson-workbench lesson-c-workbench ${fullscreen ? 'is-fullscreen' : 'is-windowed'}`}>
    <div className="c-workbench-actions" aria-label="Điều khiển khu thao tác">
      {fullscreen ? <>
        <button className="button button-quiet" type="button" onClick={onBackToLessons}>← Danh sách bài</button>
        <button className="button button-quiet" type="button" onClick={() => openDrawer('ticket')}>Xem phiếu</button>
        <button className="button button-quiet" type="button" onClick={() => openDrawer('hints')}>Gợi ý</button>
        <button className="button button-quiet" type="button" onClick={() => openDrawer('terminal')}>Terminal</button>
        <button className="button button-quiet" type="button" onClick={onRequestReset}>Làm lại</button>
        <button className="button button-primary c-fullscreen-toggle" type="button" onClick={onToggleFullscreen}>Thu nhỏ</button>
      </> : <button className="button button-primary" type="button" onClick={onToggleFullscreen}>Toàn màn hình</button>}
    </div>
    <div className="c-workspace-layout"><div className="c-scene-column">{scene}</div>{drawer}</div>
    {!fullscreen ? <div className="c-reset-row"><button className="button button-quiet" type="button" onClick={onRequestReset}>Làm lại từ đầu</button></div> : null}
    {dialogs}
  </div>;
}
