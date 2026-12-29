import {
  apply as applyLessonD,
  devicePowerState as lessonDDevicePowerState,
  isAction as isLessonDAction,
  ping as lessonDPing,
  prompt as lessonDPrompt,
} from '../d/engine';
import type { Action as DAction, State as DState } from '../d/engine';
import type { Cable, Port, SimEvent, Transition } from '../c/types';
import { connectionRecords, createFinishedLessonDState, expectedConfig, networkCableIds, networkCableLabelOptions, sanitizePortNames } from './scenario';
import type { Action, CableFault, FCommandResult, FEvaluation, State, SwitchConfig, SwitchId } from './types';

export * from './types';
export { connectionRecords, networkCableLabelOptions } from './scenario';

export const PERSISTENCE_VERSION = 1;
const clone = <T>(value: T): T => structuredClone(value);
const SWITCHES: SwitchId[] = ['sw-core', 'sw-mgmt'];
const TICKET_ADDRESSES = ['10.20.30.11', '10.20.30.61', '10.20.30.43', '10.20.99.51'];
const ALL_ADDRESSES = connectionRecords.map((record) => record.ip);
const NO_INCIDENT_NETWORK_CODES = new Set(['production-network-unplugged', 'server-network-unplugged']);

function event(type: SimEvent['type'], code: string, message: string): SimEvent {
  return { type, code, message };
}

function fail(state: State, code: string, message: string, output = message): Transition & { state: State; output: string } {
  return { state, events: [event('error', code, message)], ok: false, output };
}

function pass(state: State, output = '', events: SimEvent[] = []): Transition & { state: State; output: string } {
  return { state, events, ok: true, output };
}

function switchForPort(portId: string): SwitchId | undefined {
  if (portId.startsWith('sw-core-port-')) return 'sw-core';
  if (portId.startsWith('sw-mgmt-port-')) return 'sw-mgmt';
  return undefined;
}

function portNumber(portId: string): number | undefined {
  const match = portId.match(/port-(\d+)$/);
  return match ? Number(match[1]) : undefined;
}

function isSwitchPort(portId: string): boolean {
  return Boolean(switchForPort(portId));
}

function ensurePort(state: DState, switchId: SwitchId, number: number): Port {
  const id = `${switchId}-port-${number}`;
  if (!state.ports[id]) {
    state.ports[id] = {
      id,
      name: `${switchId === 'sw-core' ? 'SW-CORE' : 'SW-MGMT'} · cổng ${number}`,
      deviceId: switchId,
      kind: 'network',
      vlan: switchId === 'sw-core' ? (number === 16 || number === 23 ? 20 : 30) : 99,
      ...(switchId === 'sw-core' && number === 25 ? { shutdown: true } : {}),
      ...(switchId === 'sw-mgmt' && (number === 14 || number === 19) ? { shutdown: true } : {}),
    };
  }
  return state.ports[id];
}

function configFromPort(port: Port, description?: string): SwitchConfig {
  return { vlan: port.vlan ?? 1, shutdown: Boolean(port.shutdown), ...(description ? { description } : {}) };
}

function cloneConfigMap(source: Record<string, Record<string, SwitchConfig>>): Record<string, Record<string, SwitchConfig>> {
  return clone(source);
}

function createSwitchMaps(state: DState): { running: Record<SwitchId, Record<string, SwitchConfig>>; startup: Record<SwitchId, Record<string, SwitchConfig>> } {
  const running: Record<SwitchId, Record<string, SwitchConfig>> = { 'sw-core': {}, 'sw-mgmt': {} };
  for (const switchId of SWITCHES) {
    const max = switchId === 'sw-core' ? 25 : 19;
    for (let number = 1; number <= max; number += 1) {
      const port = ensurePort(state, switchId, number);
      const row = connectionRecords.find((record) => record.portId === port.id);
      running[switchId][port.id] = configFromPort(port, row?.server);
    }
  }
  return { running, startup: cloneConfigMap(running) as Record<SwitchId, Record<string, SwitchConfig>> };
}

function applyPortConfig(state: State, switchId: SwitchId, portId: string, config: SwitchConfig): void {
  const port = state.ports[portId];
  if (!port) return;
  port.vlan = config.vlan;
  port.shutdown = config.shutdown;
  if (config.description) port.name = `${switchId === 'sw-core' ? 'SW-CORE' : 'SW-MGMT'} · cổng ${portNumber(portId)}`;
}

function addLog(state: State, switchId: SwitchId, line: string): void {
  state.logs[switchId].push(`[${state.logs[switchId].length + 1}] ${line}`);
}

function clearConnection(state: State, cableId: string): void {
  const cable = state.cables[cableId];
  if (!cable?.connectedTo) return;
  const target = cable.connectedTo;
  if (state.ports[cable.endpointId]?.connectedTo === target) state.ports[cable.endpointId].connectedTo = undefined;
  if (state.ports[target]?.connectedTo === cableId) state.ports[target].connectedTo = undefined;
  if (state.outlets[cable.endpointId]?.connectedTo === cableId) state.outlets[cable.endpointId].connectedTo = undefined;
  if (state.outlets[target]?.connectedTo === cableId) state.outlets[target].connectedTo = undefined;
  cable.connectedTo = undefined;
}

function cableForEndpoint(state: State, endpointId: string): Cable | undefined {
  if (state.cables[endpointId]) return state.cables[endpointId];
  const connected = state.ports[endpointId]?.connectedTo;
  if (connected && state.cables[connected]) return state.cables[connected];
  return Object.values(state.cables).find((cable) => cable.endpointId === endpointId || cable.connectedTo === endpointId);
}

function cableIdForEndpoint(state: State, endpointId: string): string | undefined {
  return cableForEndpoint(state, endpointId)?.id;
}

export function connectedTo(state: State, endpointId: string): string | undefined {
  if (state.cables[endpointId]) return state.cables[endpointId].connectedTo;
  return state.ports[endpointId]?.connectedTo ?? state.outlets[endpointId]?.connectedTo;
}

function switchReady(state: State, switchId: SwitchId): boolean {
  const mount = state.fixtures[switchId];
  return mount?.position === 'in' && Object.values(mount.screws).some(Boolean);
}

function endpointSwitch(state: State, endpointId: string): SwitchId | undefined {
  return switchForPort(state.ports[endpointId]?.deviceId === 'sw-core' || state.ports[endpointId]?.deviceId === 'sw-mgmt'
    ? endpointId : '');
}

function runningConfig(state: State, portId: string): SwitchConfig | undefined {
  const switchId = switchForPort(portId);
  return switchId ? state.switchRunning[switchId][portId] : undefined;
}

function cableOwnerId(cableId: string): string | undefined {
  if (cableId.startsWith('fs01-')) return 'srv-fs01';
  if (cableId.startsWith('db01-')) return 'srv-db01';
  if (cableId.startsWith('srv-app02-')) return 'srv-app02';
  if (cableId.startsWith('srv-bak01-')) return 'srv-bak01';
  if (cableId.startsWith('srv-app03-')) return 'srv-app03';
  if (cableId.startsWith('srv-web01-')) return 'srv-web01';
  if (cableId.startsWith('srv-web02-')) return 'srv-web02';
  return undefined;
}

function hasStandbyPower(state: State, deviceId: string): boolean {
  return Object.values(state.cables).some((cable) => cable.kind === 'psu' && cableOwnerId(cable.id) === deviceId && Boolean(cable.connectedTo));
}

function cablePhysicalLinkUp(state: State, cableId: string): boolean {
  const cable = state.cables[cableId];
  if (!cable?.connectedTo || state.cableFaults[cableId]) return false;
  const targetId = cable.connectedTo;
  const target = state.ports[targetId];
  const source = state.ports[cable.endpointId];
  if (!target || !source) return false;
  const targetSwitch = switchForPort(targetId);
  if (!targetSwitch || !switchReady(state, targetSwitch)) return false;
  const targetConfig = runningConfig(state, targetId);
  if (targetConfig?.shutdown || source.shutdown) return false;
  const owner = source.deviceId;
  if (owner.startsWith('srv-')) {
    const powered = source.kind === 'bmc' ? hasStandbyPower(state, owner) : lessonDDevicePowerState(state, owner);
    if (!powered) return false;
  }
  return true;
}

export function devicePowerState(state: State, deviceId: string): boolean {
  return lessonDDevicePowerState(state, deviceId);
}

export function linkStatus(state: State, endpointId: string): { up: boolean; vlan?: number; connectedTo?: string } {
  const port = state.ports[endpointId];
  const connected = connectedTo(state, endpointId);
  const cableId = state.cables[endpointId] ? endpointId : cableIdForEndpoint(state, endpointId);
  const switchId = isSwitchPort(endpointId) ? switchForPort(endpointId) : endpointSwitch(state, endpointId);
  const config = isSwitchPort(endpointId) ? runningConfig(state, endpointId) : switchId && connected ? runningConfig(state, state.cables[cableId ?? '']?.connectedTo ?? '') : undefined;
  const up = Boolean(cableId && cablePhysicalLinkUp(state, cableId));
  return {
    up,
    ...(config?.vlan !== undefined ? { vlan: config.vlan } : port?.vlan !== undefined ? { vlan: port.vlan } : {}),
    ...(connected ? { connectedTo: connected } : {}),
  };
}

function addressRecord(ip: string) {
  return connectionRecords.find((record) => record.ip === ip);
}

export function ping(state: State, ip: string, from: 'laptop' | 'server' = 'laptop'): { success: boolean; reason: string } {
  const record = addressRecord(ip);
  if (!record) return lessonDPing(state, ip, from);
  const cable = state.cables[record.cableId];
  const targetPortId = cable?.connectedTo;
  const config = targetPortId ? runningConfig(state, targetPortId) : undefined;
  const source = state.ports[cable?.endpointId ?? ''];
  const powered = source?.kind === 'bmc'
    ? hasStandbyPower(state, source.deviceId)
    : devicePowerState(state, source?.deviceId ?? '');
  const success = Boolean(cable && powered && cablePhysicalLinkUp(state, record.cableId) && config?.vlan === record.vlan);
  return success ? { success: true, reason: 'reachable' } : { success: false, reason: 'request timed out' };
}

function reachability(state: State): Record<string, boolean> {
  return Object.fromEntries(ALL_ADDRESSES.map((ip) => [ip, ping(state, ip).success]));
}

function changedConnectivity(before: Record<string, boolean>, after: Record<string, boolean>): boolean {
  return ALL_ADDRESSES.some((ip) => before[ip] !== after[ip]);
}

function markInspection(state: State, addresses: string[]): void {
  state.inspectionPerformed = true;
  for (const ip of addresses) if (TICKET_ADDRESSES.includes(ip) && ping(state, ip).success) state.verifiedTargets[ip] = true;
  state.verified = TICKET_ADDRESSES.every((ip) => state.verifiedTargets[ip]);
}

function finalizeConnectivity(state: State, before: Record<string, boolean>, wasFirstChange: boolean): void {
  const after = reachability(state);
  if (!changedConnectivity(before, after)) return;
  state.connectivityRevision += 1;
  state.verified = false;
  state.verifiedTargets = Object.fromEntries(TICKET_ADDRESSES.map((ip) => [ip, false]));
  if (wasFirstChange) {
    state.firstConnectivityChange = true;
    state.checkedBeforeChange = state.inspectionPerformed;
  }
}

const SERVER_IDS = ['srv-fs01', 'srv-db01', 'srv-app02', 'srv-bak01', 'srv-app03', 'srv-web01', 'srv-web02'];

function powerSnapshot(state: State): Record<string, boolean> {
  return Object.fromEntries(SERVER_IDS.map((id) => [id, devicePowerState(state, id)]));
}

function addPowerOffIncident(state: State, before: Record<string, boolean>, after: Record<string, boolean>, action: Action): void {
  if (action.type !== 'power_off') return;
  for (const id of SERVER_IDS) {
    if (before[id] && !after[id] && !state.incidents.some((incident) => incident.targetId === id && incident.code.includes('powered-off'))) {
      state.incidents.push({ code: 'server-powered-off', targetId: id, message: `${state.devices[id]?.name.split(' · ')[0] ?? id} đã bị tắt nguồn.` });
    }
  }
}

function addOutageIncidents(state: State, before: Record<string, boolean>, after: Record<string, boolean>): void {
  for (const record of connectionRecords) {
    if (before[record.ip] && !after[record.ip] && !TICKET_ADDRESSES.includes(record.ip)) {
      const targetId = record.ip;
      if (!state.incidents.some((incident) => incident.code === 'connectivity-outage' && incident.targetId === targetId)) {
        state.incidents.push({ code: 'connectivity-outage', targetId, message: `${record.server} mất liên lạc tại ${record.port}.` });
      }
    }
  }
}

function cleanupLegacyNetworkIncidents(state: State): void {
  state.incidents = state.incidents.filter((incident) => !NO_INCIDENT_NETWORK_CODES.has(incident.code));
}

function applyCableSpecial(state: State, action: { type: 'test_cable' | 'replace_cable'; cableId: string }): Transition & { state: State; output: string } {
  const cable = state.cables[action.cableId];
  if (!cable || !networkCableIds.includes(action.cableId)) return fail(state, 'unknown-cable', 'Không tìm thấy dây mạng/BMC trong bài này.');
  if (cable.connectedTo) return fail(state, 'cable-still-connected', 'Phải rút dây khỏi switch trước khi thử hoặc thay dây.');
  if (action.type === 'test_cable') {
    const output = state.cableFaults[action.cableId] === 'broken'
      ? 'Máy test: đôi 3-6 không thông, dây hỏng.'
      : 'Máy test: đủ 8 sợi, dây tốt.';
    return pass(state, output, [event('info', 'cable-tested', output)]);
  }
  delete state.cableFaults[action.cableId];
  delete state.cables[action.cableId].label;
  return pass(state, 'Đã thay dây mới. Dây chưa có nhãn; hãy dán nhãn theo hồ sơ.', [event('info', 'cable-replaced', 'Đã thay dây mới.')]);
}

function resolveCableAndTarget(state: State, first: string, second: string): { cable?: Cable; target?: string } {
  const firstCable = state.cables[first];
  const secondCable = state.cables[second];
  if (firstCable) return { cable: firstCable, target: secondCable?.endpointId ?? second };
  if (secondCable) return { cable: secondCable, target: first };
  const firstEndpointCable = cableForEndpoint(state, first);
  const secondEndpointCable = cableForEndpoint(state, second);
  if (firstEndpointCable) return { cable: firstEndpointCable, target: second };
  if (secondEndpointCable) return { cable: secondEndpointCable, target: first };
  return {};
}

function serverMounted(state: State, deviceId: string): boolean {
  if (deviceId === 'srv-app02') return state.serverPosition === 'rails-in';
  return state.mounts[deviceId]?.position === 'rails-in';
}

function connectCableF(state: State, first: string, second: string): Transition & { state: State; output: string } {
  const { cable, target } = resolveCableAndTarget(state, first, second);
  if (!cable || !target) return fail(state, 'unknown-cable', 'Không tìm thấy dây cáp.');
  const targetPort = state.ports[target];
  const targetSwitch = switchForPort(target);
  if (!targetPort || !targetSwitch || !isSwitchPort(target)) return fail(state, 'wrong-endpoint', 'Dây mạng/BMC phải cắm vào một cổng switch được mô phỏng.');
  if (!switchReady(state, targetSwitch)) return fail(state, 'not-mounted', `${targetSwitch} chưa ở trong rack với đủ vít.`);
  if (cable.connectedTo || connectedTo(state, target)) return fail(state, 'occupied', 'Ổ hoặc cổng đang có dây; hãy rút dây đó trước.');
  const owner = state.ports[cable.endpointId]?.deviceId;
  if (owner && owner.startsWith('srv-') && !serverMounted(state, owner)) return fail(state, 'not-mounted', 'Thiết bị chưa được lắp đúng vị trí.');
  cable.connectedTo = target;
  state.ports[cable.endpointId].connectedTo = target;
  targetPort.connectedTo = cable.id;
  if (state.cableFaults[cable.id] === 'loose') delete state.cableFaults[cable.id];
  addLog(state, targetSwitch, `LINK-3-UPDOWN: Interface ${target}, changed state to ${cablePhysicalLinkUp(state, cable.id) ? 'up' : 'down'}`);
  const targetName = targetPort.name;
  return pass(state, `Đã nối ${cable.name} → ${targetName}.`, [event('info', 'cable-connected', `Đã nối ${cable.name}.`)]);
}

function disconnectCableF(state: State, cableId: string): Transition & { state: State; output: string } {
  const cable = state.cables[cableId];
  if (!cable) return fail(state, 'unknown-cable', 'Không tìm thấy dây cáp.');
  if (!cable.connectedTo) return fail(state, 'not-connected', 'Dây này chưa được cắm.');
  const target = cable.connectedTo;
  clearConnection(state, cableId);
  const switchId = switchForPort(target);
  if (switchId) addLog(state, switchId, `LINK-3-UPDOWN: Interface ${target}, changed state to down`);
  return pass(state, `Đã rút ${cable.name}.`, [event('warning', 'cable-disconnected', `Đã rút ${cable.name}.`)]);
}

function selectCableLabel(state: State, cableId: string, label: string): Transition & { state: State; output: string } {
  if (!state.cables[cableId] || !networkCableIds.includes(cableId)) return fail(state, 'unknown-cable', 'Không tìm thấy dây mạng/BMC.');
  state.cables[cableId].label = label;
  return pass(state, 'Đã dán nhãn dây.');
}

function closeTicket(state: State, notes: string): Transition & { state: State; output: string } {
  if (!notes.trim()) return fail(state, 'notes-required', 'Ghi chú không được để trống.');
  state.ticket = { status: 'closed', notes: notes.trim() };
  return pass(state, 'Đã đóng phiếu.', [event('info', 'ticket-closed', 'Đã đóng phiếu.')]);
}

function portConfigMatches(state: State, record: ReturnType<typeof expectedConfig>): boolean {
  for (const switchId of SWITCHES) {
    for (const [portId, wanted] of Object.entries(record[switchId])) {
      const actual = state.switchRunning[switchId][portId];
      if (!actual || actual.vlan !== wanted.vlan || actual.shutdown !== wanted.shutdown) return false;
    }
  }
  return true;
}

function cableConnectedCorrectly(state: State): boolean {
  return connectionRecords.every((record) => state.cables[record.cableId]?.connectedTo === record.portId);
}

function savedConfigMatchesRunning(state: State): boolean {
  return SWITCHES.every((switchId) => Object.keys(state.switchRunning[switchId]).every((portId) => {
    const running = state.switchRunning[switchId][portId];
    const startup = state.switchStartup[switchId][portId];
    return Boolean(startup && running && startup.vlan === running.vlan && startup.shutdown === running.shutdown);
  }));
}

function labelsCorrect(state: State): boolean {
  return connectionRecords.every((record) => state.cables[record.cableId]?.label === record.expectedLabel);
}

function noteMatches(notes: string): boolean {
  const normalized = notes.normalize('NFC').toLocaleLowerCase();
  const boundary = '(?:^|[^a-z0-9])';
  const has = (pattern: RegExp): boolean => pattern.test(normalized);
  return has(new RegExp(`${boundary}(?:srv[- ]?fs[- ]?01|fs[- ]?01)(?![a-z0-9])`))
    && has(new RegExp(`${boundary}(?:srv[- ]?web[- ]?01|web[- ]?01)(?![a-z0-9])`))
    && has(new RegExp(`${boundary}(?:srv[- ]?app[- ]?03|app[- ]?03)(?![a-z0-9])`))
    && has(new RegExp(`${boundary}(?:srv[- ]?backup[- ]?01|backup[- ]?01|bak[- ]?01)(?![a-z0-9])`));
}

function reasonList(passed: boolean, good: string, bad: string): string[] {
  return [passed ? good : bad];
}

export function evaluate(state: State): FEvaluation {
  const services = ALL_ADDRESSES.every((ip) => ping(state, ip).success);
  const config = portConfigMatches(state, expectedConfig());
  const saved = savedConfigMatchesRunning(state) && config;
  const checked = state.firstConnectivityChange && state.checkedBeforeChange;
  const verified = state.verified;
  const safety = state.incidents.length === 0;
  const criteria = [
    { id: 'checked', label: 'Kiểm tra trước khi sửa', passed: checked, reasons: reasonList(checked, 'Đã xem nms/ping/show trước thay đổi kết nối đầu tiên.', 'Hãy chạy nms, ping hoặc show trước khi sửa kết nối đầu tiên.') },
    { id: 'services', label: 'Dịch vụ', passed: services, reasons: reasonList(services, 'Cả 12 địa chỉ trong hồ sơ đều ping được.', 'Chưa ping được đủ 12 địa chỉ; kiểm tra từng dòng trong hồ sơ.') },
    { id: 'cabling', label: 'Đấu nối', passed: cableConnectedCorrectly(state), reasons: reasonList(cableConnectedCorrectly(state), 'Cả 12 dây mạng/BMC đúng cổng theo hồ sơ.', `Cổng sai hoặc chưa cắm: ${connectionRecords.filter((row) => state.cables[row.cableId]?.connectedTo !== row.portId).map((row) => `${row.server} ${row.port} → ${state.cables[row.cableId]?.connectedTo ?? 'rút'}`).join('; ')}`) },
    { id: 'config', label: 'Cấu hình', passed: config, reasons: reasonList(config, 'VLAN và trạng thái shutdown của các cổng đúng hồ sơ.', 'Cấu hình đang chạy còn sai VLAN hoặc shutdown; dùng show rồi sửa đúng cổng.') },
    { id: 'saved', label: 'Đã lưu', passed: saved, reasons: reasonList(saved, 'Startup-config của cả hai switch khớp running-config và hồ sơ.', 'Hãy sửa đúng cấu hình rồi write memory trên từng switch.') },
    { id: 'labels', label: 'Nhãn', passed: labelsCorrect(state), reasons: reasonList(labelsCorrect(state), 'Đủ 12 nhãn dây đúng hồ sơ.', 'Có dây chưa được dán nhãn đúng; thay dây cũng làm mất nhãn.') },
    { id: 'verified', label: 'Kiểm tra lại', passed: verified, reasons: reasonList(verified, 'Sau lần sửa cuối đã kiểm tra đủ bốn địa chỉ của phiếu.', 'Sau lần sửa cuối hãy ping hoặc chạy nms để xác nhận FS01, WEB01, APP03 và BACKUP01.') },
    { id: 'safety', label: 'An toàn', passed: safety, reasons: safety ? ['Không ghi nhận sự cố.'] : state.incidents.map((incident) => incident.message) },
    { id: 'note', label: 'Đóng phiếu', passed: state.ticket.status === 'closed' && noteMatches(state.ticket.notes), reasons: state.ticket.status !== 'closed' ? ['Phiếu chưa đóng.'] : reasonList(noteMatches(state.ticket.notes), 'Ghi chú đã nêu đủ bốn máy, nguyên nhân và việc sửa.', 'Ghi chú phải nêu FS01, WEB01, APP03, BACKUP01; nguyên nhân và đã sửa gì.') },
  ];
  return { passed: state.ticket.status === 'closed' && criteria.every((criterion) => criterion.passed), criteria };
}

export function hints(state: State): string[] {
  if (!state.inspectionPerformed) return [
    'Bắt đầu bằng việc xem giám sát và hồ sơ trước khi chạm vào dây hoặc cấu hình.',
    'Dùng nms, ping và các lệnh show để đối chiếu trạng thái với bảng hồ sơ.',
    'Đừng đoán nguyên nhân từ phiếu; hãy quan sát từng địa chỉ, cổng và trạng thái link.',
  ];
  const unresolved = connectionRecords.find((record) => !ping(state, record.ip).success);
  if (unresolved) return [
    'Xử lý từng địa chỉ còn mất liên lạc theo thứ tự trong hồ sơ.',
    `${unresolved.server} ${unresolved.port} chưa thông; đối chiếu dây, cổng switch, VLAN và trạng thái port.`,
    `Kiểm tra ${unresolved.cableId}; nếu dây đang rút thì dùng test_cable/thay dây khi cần, sau đó cắm vào ${unresolved.switchId === 'sw-core' ? 'SW-CORE' : 'SW-MGMT'} cổng ${unresolved.portNumber}.`,
  ];
  if (!savedConfigMatchesRunning(state)) return [
    'Mạng đã thông nhưng cấu hình running chưa được lưu.',
    'So sánh running-config với startup-config trên từng switch.',
    'Vào từng switch và dùng write memory hoặc copy running-config startup-config.',
  ];
  if (!labelsCorrect(state)) return [
    'Các kết nối đã đúng; hoàn tất nhãn theo bảng hồ sơ.',
    'Mỗi dây có lựa chọn gần giống nhau, không đánh dấu sẵn dây sai.',
    'Chọn đúng nhãn dạng SRV-...:<cổng> > SW-...:<số cổng> cho đủ 12 dây.',
  ];
  if (!state.verified) return [
    'Rà soát bốn địa chỉ được nêu trong phiếu sau lần sửa cuối.',
    'Chạy ping hoặc nms sau khi đã hoàn tất mọi thay đổi ảnh hưởng kết nối.',
    'Chỉ đóng phiếu khi FS01, WEB01, APP03 và BACKUP01 đều trả lời.',
  ];
  return [
    'Rà soát kết quả và ghi chú bàn giao phiếu.',
    'Ghi rõ tên từng máy bị lỗi, nguyên nhân và đã sửa gì.',
    'Đóng phiếu bằng ghi chú có FS01, WEB01, APP03 và BACKUP01.',
  ];
}

export function prompt(state: State): string {
  if (state.cliTarget === 'sw-core') {
    if (state.cliMode === 'config') return 'SW-CORE(config)# ';
    if (state.cliMode === 'interface') return 'SW-CORE(config-if)# ';
    return 'SW-CORE# ';
  }
  if (state.cliTarget === 'sw-mgmt') {
    if (state.cliMode === 'config') return 'SW-MGMT(config)# ';
    if (state.cliMode === 'interface') return 'SW-MGMT(config-if)# ';
    return 'SW-MGMT# ';
  }
  return lessonDPrompt(state);
}

export function isClosed(state: State): boolean {
  return state.ticket.status === 'closed';
}

function exactObject(item: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(item).length === keys.length && keys.every((key) => key in item);
}

export function isAction(value: unknown): value is Action {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  if (item.type === 'test_cable' || item.type === 'replace_cable') return exactObject(item, ['type', 'cableId']) && typeof item.cableId === 'string';
  return isLessonDAction(value);
}

function actionIsConnectivityChanging(action: Action): boolean {
  return action.type === 'connect_cable' || action.type === 'disconnect_cable' || action.type === 'power_off' || action.type === 'press_power'
    || action.type === 'remove_fixture' || action.type === 'mount_fixture' || action.type === 'slide_server' || action.type === 'unseat_server'
    || action.type === 'seat_server' || action.type === 'attach_rail' || action.type === 'detach_rail' || action.type === 'screw_fixture'
    || action.type === 'unscrew_fixture' || action.type === 'command';
}

function delegatedDAction(state: State, action: DAction): Transition & { state: State; output: string } {
  const result = applyLessonD(state, action);
  return { ...result, state: result.state as State, output: result.output ?? '' };
}

function actionResult(state: State, action: Action): Transition & { state: State; output: string } {
  if (action.type === 'test_cable' || action.type === 'replace_cable') return applyCableSpecial(state, action);
  if (action.type === 'connect_cable') {
    const resolved = resolveCableAndTarget(state, action.first, action.second);
    if (resolved.cable?.kind === 'psu') return delegatedDAction(state, action);
    return connectCableF(state, action.first, action.second);
  }
  if (action.type === 'disconnect_cable') {
    if (state.cables[action.cableId]?.kind === 'psu') return delegatedDAction(state, action);
    return disconnectCableF(state, action.cableId);
  }
  if (action.type === 'select_cable_label') {
    return networkCableIds.includes(action.cableId)
      ? selectCableLabel(state, action.cableId, action.label)
      : delegatedDAction(state, action);
  }
  if (action.type === 'close_ticket') return closeTicket(state, action.notes);
  if (action.type === 'open_crash_cart' || action.type === 'set_bmc_ip') return fail(state, 'not-used-in-lesson-f', 'Bài F không dùng màn hình tại chỗ hoặc cấu hình IP BMC.');
  if (action.type === 'command') return executeCommand(state, action.line);
  return delegatedDAction(state, action as DAction);
}

function closeUnavailableCli(state: State): void {
  if (state.cliTarget !== 'laptop' && (!switchReady(state, state.cliTarget) || !devicePowerState(state, state.cliTarget))) {
    state.cliTarget = 'laptop';
    state.cliMode = 'laptop';
    state.cliInterface = undefined;
  }
}

export function apply(state: State, action: Action): Transition & { state: State } {
  if (!isAction(action)) return fail(state, 'invalid-action', 'Thao tác không hợp lệ.');
  if (state.ticket.status === 'closed') return fail(state, 'ticket-closed', 'Phiếu đã đóng. Hãy làm lại từ đầu.');
  const next = clone(state);
  const before = reachability(next);
  const powerBefore = powerSnapshot(next);
  const first = !next.firstConnectivityChange;
  const result = actionResult(next, action);
  if (!result.ok) return { ...result, state };
  const working = result.state as State;
  cleanupLegacyNetworkIncidents(working);
  closeUnavailableCli(working);
  const after = reachability(working);
  addOutageIncidents(working, before, after);
  addPowerOffIncident(working, powerBefore, powerSnapshot(working), action);
  if (actionIsConnectivityChanging(action)) finalizeConnectivity(working, before, first);
  return { ...result, state: working };
}

function interfaceIdForInput(switchId: SwitchId, value: string): string | undefined {
  const normalized = value.toLocaleLowerCase().replace(/\s+/g, '');
  const match = normalized.match(/^(?:gi|g|gigabitethernet)1\/0\/?(\d+)$/);
  if (!match) return undefined;
  const number = Number(match[1]);
  const id = `${switchId}-port-${number}`;
  return id in ({} as Record<string, unknown>) ? id : id;
}

function cliPortId(state: State, value: string): string | undefined {
  const id = interfaceIdForInput(state.cliTarget as SwitchId, value);
  if (!id || !state.ports[id]) return undefined;
  return id;
}

function normalizeCommand(line: string): string[] {
  return line.trim().replace(/\s+/g, ' ').split(' ').filter(Boolean);
}

function execShowInterfacesStatus(state: State): string {
  const switchId = state.cliTarget as SwitchId;
  const max = switchId === 'sw-core' ? 25 : 19;
  const lines = ['Port      Name                 Status       Vlan'];
  for (let number = 1; number <= max; number += 1) {
    const id = `${switchId}-port-${number}`;
    const port = state.ports[id];
    const config = state.switchRunning[switchId][id];
    if (!port || !config) continue;
    const link = linkStatus(state, id).up;
    const status = config.shutdown ? 'disabled' : link ? 'connected' : 'notconnect';
    const name = config.description ?? '';
    lines.push(`${`Gi1/0/${number}`.padEnd(10)}${name.padEnd(21)}${status.padEnd(13)}${config.vlan}`);
  }
  return lines.join('\n');
}

function execShowVlan(state: State): string {
  const switchId = state.cliTarget as SwitchId;
  const seen = new Map<number, string[]>();
  for (const config of Object.values(state.switchRunning[switchId])) (seen.get(config.vlan) ?? (seen.set(config.vlan, []), seen.get(config.vlan)!));
  for (const [id, config] of Object.entries(state.switchRunning[switchId])) {
    const list = seen.get(config.vlan)!;
    if (linkStatus(state, id).up) list.push(`Gi1/0/${portNumber(id)}`);
  }
  return ['VLAN Name                             Status    Ports', ...Array.from(seen.entries()).sort(([a], [b]) => a - b).map(([vlan, ports]) => `${String(vlan).padEnd(5)}${(vlan === 30 ? 'DATA' : vlan === 99 ? 'MGMT' : 'NATIVE').padEnd(35)}active    ${ports.join(', ')}`)].join('\n');
}

function execShowMac(state: State, args: string[]): string {
  const switchId = state.cliTarget as SwitchId;
  const requestedInterface = args[0] === 'interface' ? cliPortId(state, args[1] ?? '') : undefined;
  const requestedMac = args[0] === 'address' ? args[1]?.toLocaleLowerCase() : undefined;
  const rows = connectionRecords.filter((record) => record.switchId === switchId).filter((record) => {
    const cable = state.cables[record.cableId];
    const port = cable?.connectedTo;
    return port && linkStatus(state, port).up && (!requestedInterface || port === requestedInterface) && (!requestedMac || record.mac.toLocaleLowerCase() === requestedMac);
  });
  return ['          Mac Address Table', 'Vlan    Mac Address       Type       Ports', ...rows.map((record) => {
    const actualPort = state.cables[record.cableId]?.connectedTo ?? record.portId;
    const actualVlan = state.switchRunning[switchId][actualPort]?.vlan ?? record.vlan;
    return `${String(actualVlan).padEnd(8)}${record.mac.padEnd(19)}DYNAMIC    Gi1/0/${portNumber(actualPort)}`;
  })].join('\n');
}

function execShowRunning(state: State, startup: boolean, interfaceId?: string): string {
  const switchId = state.cliTarget as SwitchId;
  const configs = startup ? state.switchStartup[switchId] : state.switchRunning[switchId];
  const ids = interfaceId ? [interfaceId] : Object.keys(configs);
  return ids.filter((id) => configs[id]).flatMap((id) => {
    const config = configs[id];
    const number = portNumber(id);
    return [`interface GigabitEthernet1/0/${number}`, ...(config.description ? [` description ${config.description}`] : []), ` switchport access vlan ${config.vlan}`, ...(config.shutdown ? [' shutdown'] : []), '!'];
  }).join('\n');
}

function execShowLogging(state: State): string {
  return state.logs[state.cliTarget as SwitchId].join('\n');
}

function showCommand(state: State, tokens: string[]): { ok: boolean; output: string } {
  const command = tokens.join(' ').toLocaleLowerCase();
  if (command === 'show interfaces status' || command === 'sh int status') return { ok: true, output: execShowInterfacesStatus(state) };
  if (command === 'show vlan' || command === 'show vlan brief' || command === 'sh vlan' || command === 'sh vlan brief') return { ok: true, output: execShowVlan(state) };
  if (command === 'show mac address-table' || command === 'sh mac address-table') return { ok: true, output: execShowMac(state, []) };
  const macInterface = command.match(/^(?:show|sh) mac address-table interface (\S+)$/);
  if (macInterface) return { ok: true, output: execShowMac(state, ['interface', macInterface[1]]) };
  const macAddress = command.match(/^(?:show|sh) mac address-table address (\S+)$/);
  if (macAddress) return { ok: true, output: execShowMac(state, ['address', macAddress[1]]) };
  if (command === 'show running-config' || command === 'sh run') return { ok: true, output: execShowRunning(state, false) };
  const runInterface = command.match(/^(?:show running-config|sh run) (?:interface|int) (\S+)$/);
  if (runInterface) {
    const id = cliPortId(state, runInterface[1]);
    return id ? { ok: true, output: execShowRunning(state, false, id) } : { ok: false, output: '% Invalid interface.' };
  }
  if (command === 'show startup-config' || command === 'sh start') return { ok: true, output: execShowRunning(state, true) };
  if (command === 'show logging' || command === 'sh log') return { ok: true, output: execShowLogging(state) };
  return { ok: false, output: '% Invalid input detected at \'^\' marker.' };
}

function execCommand(state: State, tokens: string[], original: string): Transition & { state: State; output: string } {
  const lower = tokens.map((token) => token.toLocaleLowerCase());
  if (lower[0] === 'help' || lower[0] === '?') return pass(state, 'show interfaces status\nshow vlan brief\nshow mac address-table\nshow running-config\nshow startup-config\nshow logging\nconfigure terminal\nwrite memory\nexit', []);
  if (lower[0] === 'exit') {
    if (state.cliMode === 'interface') { state.cliMode = 'config'; state.cliInterface = undefined; return pass(state, ''); }
    if (state.cliMode === 'config') { state.cliMode = 'exec'; return pass(state, ''); }
    state.cliTarget = 'laptop'; state.cliMode = 'laptop'; state.cliInterface = undefined; return pass(state, 'Đã về laptop.');
  }
  if (lower[0] === 'show' || lower[0] === 'sh') {
    if (state.cliMode !== 'exec') return fail(state, 'invalid-mode', '% Invalid input detected at \'^\' marker.');
    const result = showCommand(state, tokens);
    if (!result.ok) return fail(state, 'invalid-command', result.output, result.output);
    state.inspectionPerformed = true;
    return pass(state, result.output);
  }
  if (lower[0] === 'configure' && lower[1] === 'terminal' || lower[0] === 'conf' && lower[1] === 't') { state.cliMode = 'config'; state.cliInterface = undefined; return pass(state, 'Enter configuration commands, one per line. End with CNTL/Z.'); }
  if (lower[0] === 'write' && (!lower[1] || lower[1] === 'memory') || lower[0] === 'wr' || lower.join(' ') === 'copy running-config startup-config' || lower.join(' ') === 'copy run start') {
    const switchId = state.cliTarget as SwitchId;
    state.switchStartup[switchId] = clone(state.switchRunning[switchId]);
    addLog(state, switchId, 'CONFIG_I: Configuration saved to startup-config');
    return pass(state, 'Building configuration...\n[OK]');
  }
  if (lower[0] === 'end') { state.cliMode = 'exec'; state.cliInterface = undefined; return pass(state, ''); }
  if (lower[0] === 'interface' || lower[0] === 'int') {
    if (state.cliMode === 'exec') return fail(state, 'invalid-mode', '% Invalid input detected at \'^\' marker.');
    const id = cliPortId(state, tokens[1] ?? '');
    if (!id) return fail(state, 'unknown-interface', '% Interface not simulated.');
    state.cliInterface = id; state.cliMode = 'interface'; return pass(state, '');
  }
  if (lower[0] === 'do') {
    if (state.cliMode === 'exec') return fail(state, 'invalid-command', '% Invalid input detected at \'^\' marker.');
    const result = showCommand(state, tokens.slice(1));
    if (tokens[1]?.toLocaleLowerCase() === 'wr' || tokens.slice(1).join(' ').toLocaleLowerCase() === 'write memory') return execCommand(state, tokens.slice(1), original);
    if (!result.ok) return fail(state, 'invalid-command', result.output, result.output);
    state.inspectionPerformed = true;
    return pass(state, result.output);
  }
  if (state.cliMode === 'config' && lower[0] === 'exit') { state.cliMode = 'exec'; return pass(state, ''); }
  if (state.cliMode === 'interface') {
    if (lower[0] === 'exit') { state.cliMode = 'config'; state.cliInterface = undefined; return pass(state, ''); }
    const id = state.cliInterface;
    if (!id) return fail(state, 'invalid-mode', '% No interface selected.');
    const switchId = state.cliTarget as SwitchId;
    const config = state.switchRunning[switchId][id];
    if (!config) return fail(state, 'unknown-interface', '% Interface not simulated.');
    if ((lower[0] === 'switchport' || lower[0] === 'sw') && (lower[1] === 'access' || lower[1] === 'acc') && lower[2] === 'vlan' && /^\d+$/.test(tokens[3] ?? '')) {
      const vlan = Number(tokens[3]);
      if (vlan < 1 || vlan > 4094) return fail(state, 'invalid-vlan', '% Invalid VLAN.');
      if (config.vlan !== vlan) { config.vlan = vlan; applyPortConfig(state, switchId, id, config); addLog(state, switchId, `CONFIG_I: Interface ${id} access VLAN changed`); }
      return pass(state, '');
    }
    if (lower.join(' ') === 'switchport mode access') return pass(state, '');
    if (lower[0] === 'description') { config.description = tokens.slice(1).join(' '); applyPortConfig(state, switchId, id, config); addLog(state, switchId, `CONFIG_I: Interface ${id} description changed`); return pass(state, ''); }
    if (lower[0] === 'no' && lower[1] === 'description') { delete config.description; applyPortConfig(state, switchId, id, config); return pass(state, ''); }
    if (lower[0] === 'shutdown' || lower[0] === 'shut') { if (!config.shutdown) { config.shutdown = true; applyPortConfig(state, switchId, id, config); addLog(state, switchId, `CONFIG_I: Interface ${id} administratively down`); } return pass(state, ''); }
    if (lower[0] === 'no' && (lower[1] === 'shutdown' || lower[1] === 'shut')) { if (config.shutdown) { config.shutdown = false; applyPortConfig(state, switchId, id, config); addLog(state, switchId, `CONFIG_I: Interface ${id} administratively up`); } return pass(state, ''); }
    if (lower[0] === 'sh' || lower[0] === 'show') return fail(state, 'invalid-mode', '% Invalid input detected at \'^\' marker.');
  }
  if (state.cliMode === 'config' && lower[0] === 'sh') return fail(state, 'ambiguous-command', '% Ambiguous command:  "sh"');
  return fail(state, 'unsupported-command', `${original}: chưa được mô phỏng.`, `${original}: chưa được mô phỏng.`);
}

function executeCommand(state: State, line: string): Transition & { state: State; output: string } {
  const tokens = normalizeCommand(line);
  if (tokens.length === 0) return pass(state, '');
  const lower = tokens.map((token) => token.toLocaleLowerCase());
  if (state.cliTarget === 'laptop') {
    if (lower[0] === 'help' || lower[0] === '?') return pass(state, 'help\nnms\nping <ip>\nssh sw-core\nssh sw-mgmt\nexit');
    if (lower[0] === 'exit') return pass(state, '');
    if (lower[0] === 'server' || lower[0] === 'crash-cart') return fail(state, 'not-used-in-lesson-f', 'Bài F không dùng console server hoặc crash cart.', 'Bài F không dùng console server hoặc crash cart.');
    if (lower[0] === 'nms' && tokens.length === 1) {
      state.inspectionPerformed = true;
      markInspection(state, ALL_ADDRESSES);
      const lines = connectionRecords.map((record) => `${record.server.padEnd(16)} ${record.port.padEnd(4)} ${record.ip.padEnd(15)} ${ping(state, record.ip).success ? 'OK' : 'MẤT LIÊN LẠC'}`);
      return pass(state, lines.join('\n'));
    }
    if (lower[0] === 'ping' && tokens.length === 2) {
      const result = ping(state, tokens[1]);
      state.inspectionPerformed = true;
      markInspection(state, [tokens[1]]);
      return pass(state, result.success ? `64 bytes from ${tokens[1]}: icmp_seq=0 ttl=64 time=1 ms` : `ping: ${tokens[1]}: ${result.reason}`);
    }
    if (lower[0] === 'ssh' && tokens.length === 2) {
      const target = lower[1].replace(/^admin@/, '');
      const switchId = target === 'sw-core' ? 'sw-core' : target === 'sw-mgmt' ? 'sw-mgmt' : undefined;
      if (!switchId || !switchReady(state, 'sw-core') || !switchReady(state, 'sw-mgmt') || !devicePowerState(state, switchId)) return fail(state, 'ssh-timeout', 'ssh: connect to host: Connection timed out', 'ssh: connect to host: Connection timed out');
      state.cliTarget = switchId; state.cliMode = 'exec'; state.cliInterface = undefined;
      return pass(state, `Connected to ${switchId}.`);
    }
    return fail(state, 'unknown-command', `${tokens[0]}: chưa được mô phỏng.`, `${tokens[0]}: chưa được mô phỏng.`);
  }
  return execCommand(state, tokens, line);
}

export function runCommand(state: State, line: string): FCommandResult {
  if (state.ticket.status === 'closed') return { ...fail(state, 'ticket-closed', 'Phiếu đã đóng. Hãy làm lại từ đầu.'), output: 'Phiếu đã đóng. Hãy làm lại từ đầu.', prompt: prompt(state) };
  const next = clone(state);
  const before = reachability(next);
  const result = executeCommand(next, line);
  if (!result.ok) return { ...result, state, prompt: prompt(state), output: result.output };
  cleanupLegacyNetworkIncidents(next);
  const after = reachability(next);
  addOutageIncidents(next, before, after);
  const action: Action = { type: 'command', line };
  if (actionIsConnectivityChanging(action)) finalizeConnectivity(next, before, !next.firstConnectivityChange);
  return { ...result, state: next, action, prompt: prompt(next), output: result.output };
}

export function cableFault(state: State, cableId: string): CableFault | undefined {
  // Only the UI may use the loose fault for drawing the connector visibly out of the port.
  return state.cableFaults[cableId];
}

export function cableActionsFor(state: State, cableId: string): { canTest: boolean; canReplace: boolean } {
  const cable = state.cables[cableId];
  const available = Boolean(cable && networkCableIds.includes(cableId) && !cable.connectedTo);
  return { canTest: available, canReplace: available };
}

export function createState(): State {
  const base = createFinishedLessonDState() as State;
  sanitizePortNames(base);
  for (let number = 1; number <= 25; number += 1) ensurePort(base, 'sw-core', number);
  for (let number = 1; number <= 19; number += 1) ensurePort(base, 'sw-mgmt', number);
  const maps = createSwitchMaps(base);
  // The initial scene is the completed Lesson D state, with four deliberate network faults.
  clearConnection(base, 'srv-web01-nic1');
  base.cables['srv-web01-nic1'].connectedTo = 'sw-core-port-16';
  base.ports['srv-web01-nic1'].connectedTo = 'sw-core-port-16';
  base.ports['sw-core-port-16'].connectedTo = 'srv-web01-nic1';
  base.ports['sw-core-port-14'].connectedTo = undefined;
  maps.running['sw-core']['sw-core-port-13'].vlan = 20;
  maps.running['sw-core']['sw-core-port-14'].shutdown = true;
  for (const switchId of SWITCHES) for (const [id, config] of Object.entries(maps.running[switchId])) applyPortConfig(base, switchId, id, config);
  base.ticket = { status: 'open', notes: '' };
  base.incidents = [];
  const initialLogs: Record<SwitchId, string[]> = {
    'sw-core': [
      '[1] LINK-3-UPDOWN: Interface Gi1/0/10, changed state to down',
      '[2] CONFIG_I: Interface Gi1/0/14 administratively down',
      '[3] LINK-3-UPDOWN: Interface Gi1/0/16, changed state to up',
      '[4] CONFIG_I: Interface Gi1/0/13 access VLAN changed by console',
    ],
    'sw-mgmt': ['[1] LINK-3-UPDOWN: Interface Gi1/0/15, changed state to down'],
  };
  return {
    ...base,
    switchRunning: maps.running,
    switchStartup: clone(maps.running),
    cableFaults: { 'fs01-nic1': 'loose', 'srv-bak01-bmc': 'broken' },
    checkedBeforeChange: false,
    inspectionPerformed: false,
    firstConnectivityChange: false,
    connectivityRevision: 0,
    verified: false,
    verifiedTargets: Object.fromEntries(TICKET_ADDRESSES.map((ip) => [ip, false])),
    cliTarget: 'laptop',
    cliMode: 'laptop',
    cliInterface: undefined,
    logs: initialLogs,
  };
}

export function replayProgress(input: unknown): { state: State; valid: boolean } {
  const initial = createState();
  if (!input || typeof input !== 'object') return { state: initial, valid: false };
  const candidate = input as { version?: unknown; actions?: unknown };
  if (candidate.version !== PERSISTENCE_VERSION || !Array.isArray(candidate.actions) || !candidate.actions.every(isAction)) return { state: initial, valid: false };
  let state = initial;
  for (const action of candidate.actions as Action[]) {
    const result = apply(state, action);
    if (!result.ok) return { state: createState(), valid: false };
    state = result.state;
  }
  return { state, valid: true };
}

export const scenarioData = { connectionRecords, networkCableLabelOptions };
