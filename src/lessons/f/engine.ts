import {
  apply as applyLessonD,
  devicePowerState as lessonDDevicePowerState,
  isAction as isLessonDAction,
  ping as lessonDPing,
  prompt as lessonDPrompt,
} from '../d/engine';
import type { Action as DAction, State as DState } from '../d/engine';
import type { Cable, Port, SimEvent, Transition } from '../c/types';
import {
  helpFor,
  interfaceName,
  invalidCaret,
  isExecOnly,
  mergeInterfaceTokens,
  parseCliCommand,
  parseSwitchInterface,
  resolveKeyword,
  resolveTopLevel,
  switchName,
} from './cli';
import { connectionRecords, createFinishedLessonDState, expectedConfig, modeledPorts, networkCableIds, networkCableLabelOptions, sanitizePortNames } from './scenario';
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
    for (const number of modeledPorts[switchId]) {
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
  const base = `${switchId === 'sw-core' ? 'SW-CORE' : 'SW-MGMT'} · cổng ${portNumber(portId)}`;
  port.name = config.description ? `${base} · ${config.description}` : base;
}

function addLog(state: State, switchId: SwitchId, line: string): void {
  const minutes = state.logMinutes[switchId] ?? 8 * 60;
  const hours = Math.floor(minutes / 60) % 24;
  const minute = minutes % 60;
  const timestamp = `${String(hours).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  state.logs[switchId].push(`${timestamp} ${line}`);
  state.logMinutes[switchId] = minutes + 1;
}

function logLinkTransition(state: State, switchId: SwitchId, portId: string, up: boolean): void {
  addLog(state, switchId, `%LINK-3-UPDOWN: Interface ${interfaceName(portId)}, changed state to ${up ? 'up' : 'down'}`);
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

function fixtureReady(state: State, fixtureId: 'sw-core' | 'sw-mgmt' | 'pdu-a' | 'pdu-b'): boolean {
  const mount = state.fixtures[fixtureId];
  const required = fixtureId === 'sw-core' || fixtureId === 'sw-mgmt' ? ['left', 'right'] : ['top', 'bottom'];
  return Boolean(mount && mount.position === 'in' && required.every((side) => mount.screws[side as keyof typeof mount.screws] === true));
}

function switchReady(state: State, switchId: SwitchId): boolean {
  return fixtureReady(state, switchId);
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
  return Object.values(state.cables).some((cable) => {
    if (cable.kind !== 'psu' || cableOwnerId(cable.id) !== deviceId || !cable.connectedTo) return false;
    const outlet = state.outlets[cable.connectedTo];
    const pduId = outlet?.deviceId;
    return pduId === 'pdu-a' || pduId === 'pdu-b' ? fixtureReady(state, pduId) : false;
  });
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
    const powered = source.kind === 'bmc' ? hasStandbyPower(state, owner) : devicePowerState(state, owner);
    if (!powered) return false;
  }
  return true;
}

export function devicePowerState(state: State, deviceId: string): boolean {
  // Lesson C only answers "has a feed" for SRV-APP02; its power button lives in poweredOn.
  if (deviceId === 'srv-app02' && !state.poweredOn) return false;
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

function markInspection(state: State, addresses: string[]): void {
  state.inspectionPerformed = true;
  if (!state.firstConnectivityChange) return;
  for (const ip of addresses) if (TICKET_ADDRESSES.includes(ip) && ping(state, ip).success) state.verifiedTargets[ip] = true;
  state.verified = TICKET_ADDRESSES.every((ip) => state.verifiedTargets[ip]);
}

function finalizeConnectivity(state: State, changed: boolean): void {
  if (!changed) return;
  state.connectivityRevision += 1;
  state.verified = false;
  state.verifiedTargets = Object.fromEntries(TICKET_ADDRESSES.map((ip) => [ip, false]));
  if (!state.firstConnectivityChange) {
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
      const name = state.devices[id]?.name.split(' · ')[0] ?? id;
      const ports = connectionRecords.filter((record) => cableOwnerId(record.cableId) === id).map((record) => `${record.port} ${record.ip}`).join(', ');
      state.incidents.push({ code: 'server-powered-off', targetId: id, message: `${name} đã bị tắt nguồn; các cổng ${ports} bị gián đoạn.` });
    }
  }
}

function outageCause(record: typeof connectionRecords[number], action?: Action): string {
  if (!action) return '';
  if (action.type === 'disconnect_cable' && action.cableId === record.cableId) return ' do rút dây';
  if (action.type === 'power_off' && cableOwnerId(record.cableId) === (action.deviceId ?? 'srv-app02')) return ' do tắt nguồn máy';
  if (action.type === 'command') {
    const line = action.line.toLocaleLowerCase();
    if (line.includes('shutdown') || line === 'shut' || line === 'shutd' || line.includes('no shut')) return ` do đổi trạng thái cổng ${record.portId ? interfaceName(record.portId) : record.port}`;
    if (line.includes('vlan')) return ` do đổi VLAN cổng ${interfaceName(record.portId)}`;
  }
  return '';
}

function addOutageIncidents(state: State, before: Record<string, boolean>, after: Record<string, boolean>, action?: Action): void {
  for (const record of connectionRecords) {
    if (before[record.ip] && !after[record.ip] && !TICKET_ADDRESSES.includes(record.ip)) {
      const targetId = record.ip;
      if (!state.incidents.some((incident) => incident.code === 'connectivity-outage' && incident.targetId === targetId)) {
        state.incidents.push({ code: 'connectivity-outage', targetId, message: `${record.server} (${record.ip}) mất liên lạc tại ${record.port}${outageCause(record, action)}.` });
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
      ? `${cable.name}: đôi 3-6 không thông, dây hỏng.`
      : `${cable.name}: đủ 8 sợi, dây tốt.`;
    return pass(state, output, [event('info', 'cable-tested', output)]);
  }
  delete state.cableFaults[action.cableId];
  delete state.cables[action.cableId].label;
  return pass(state, 'Đã thay dây mới. Dây chưa có nhãn; hãy dán nhãn theo hồ sơ.', [event('info', 'cable-replaced', 'Đã thay dây mới, dây chưa có nhãn.')]);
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
  if (!switchReady(state, targetSwitch)) return fail(state, 'not-mounted', `${switchName(targetSwitch)} chưa ở trong rack với đủ vít.`);
  if (cable.connectedTo || connectedTo(state, target)) return fail(state, 'occupied', 'Ổ hoặc cổng đang có dây; hãy rút dây đó trước.');
  const owner = state.ports[cable.endpointId]?.deviceId;
  if (owner && owner.startsWith('srv-') && !serverMounted(state, owner)) return fail(state, 'not-mounted', 'Thiết bị chưa được lắp đúng vị trí.');
  cable.connectedTo = target;
  state.ports[cable.endpointId].connectedTo = target;
  targetPort.connectedTo = cable.id;
  if (state.cableFaults[cable.id] === 'loose') delete state.cableFaults[cable.id];
  const targetName = targetPort.name;
  return pass(state, `Đã nối ${cable.name} → ${targetName}.`, [event('info', 'cable-connected', `Đã nối ${cable.name}.`)]);
}

function disconnectCableF(state: State, cableId: string): Transition & { state: State; output: string } {
  const cable = state.cables[cableId];
  if (!cable) return fail(state, 'unknown-cable', 'Không tìm thấy dây cáp.');
  if (!cable.connectedTo) return fail(state, 'not-connected', 'Dây này chưa được cắm.');
  clearConnection(state, cableId);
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

function actualPortText(portId: string | undefined): string {
  if (!portId) return 'đang rút';
  const switchId = switchForPort(portId);
  return switchId ? `${switchName(switchId)} cổng ${portNumber(portId)}` : portId;
}

function serviceReasons(state: State): string[] {
  return connectionRecords.filter((record) => !ping(state, record.ip).success)
    .map((record) => `${record.server} ${record.port} (${record.ip}) chưa ping được.`);
}

function cablingReasons(state: State): string[] {
  return connectionRecords.filter((record) => state.cables[record.cableId]?.connectedTo !== record.portId)
    .map((record) => `${record.server} ${record.port}: đang ở ${actualPortText(state.cables[record.cableId]?.connectedTo)}, hồ sơ là ${actualPortText(record.portId)}.`);
}

function configReasons(state: State, startup: boolean): string[] {
  const source = startup ? state.switchStartup : state.switchRunning;
  const wanted = expectedConfig();
  return SWITCHES.flatMap((switchId) => Object.entries(wanted[switchId]).flatMap(([portId, expected]) => {
    const actual = source[switchId][portId];
    if (actual && actual.vlan === expected.vlan && actual.shutdown === expected.shutdown) return [];
    return [`${switchName(switchId)} ${interfaceName(portId)}: ${startup ? 'startup' : 'running'} VLAN/shutdown không khớp hồ sơ (cần VLAN ${expected.vlan}${expected.shutdown ? ', shutdown' : ', no shutdown'}).`];
  }));
}

function labelReasons(state: State): string[] {
  return connectionRecords.filter((record) => state.cables[record.cableId]?.label !== record.expectedLabel)
    .map((record) => `${record.server} ${record.port}: nhãn thiếu hoặc sai (cần ${record.expectedLabel}).`);
}

export function evaluate(state: State): FEvaluation {
  const serviceIssues = serviceReasons(state);
  const cableIssues = cablingReasons(state);
  const runningConfigIssues = configReasons(state, false);
  const startupConfigIssues = configReasons(state, true);
  const labelIssues = labelReasons(state);
  const missingVerified = TICKET_ADDRESSES.filter((ip) => !state.verifiedTargets[ip]);
  const noteServerPatterns: Record<string, RegExp> = {
    FS01: /(?:^|[^a-z0-9])(?:srv[- ]?fs[- ]?01|fs[- ]?01)(?![a-z0-9])/i,
    WEB01: /(?:^|[^a-z0-9])(?:srv[- ]?web[- ]?01|web[- ]?01)(?![a-z0-9])/i,
    APP03: /(?:^|[^a-z0-9])(?:srv[- ]?app[- ]?03|app[- ]?03)(?![a-z0-9])/i,
    BACKUP01: /(?:^|[^a-z0-9])(?:srv[- ]?backup[- ]?01|backup[- ]?01|bak[- ]?01)(?![a-z0-9])/i,
  };
  const missingNoteServers = Object.entries(noteServerPatterns).filter(([, pattern]) => !pattern.test(state.ticket.notes)).map(([name]) => name);
  const checked = state.firstConnectivityChange && state.checkedBeforeChange;
  const services = serviceIssues.length === 0;
  const cabling = cableIssues.length === 0;
  const config = runningConfigIssues.length === 0;
  const saved = startupConfigIssues.length === 0 && config;
  const labels = labelIssues.length === 0;
  const verified = state.verified;
  const safety = state.incidents.length === 0;
  const note = state.ticket.status === 'closed' && noteMatches(state.ticket.notes);
  const criteria = [
    { id: 'checked', label: 'Kiểm tra trước khi sửa', passed: checked, reasons: checked ? ['Đã kiểm tra trước thay đổi kết nối đầu tiên.'] : [state.firstConnectivityChange ? 'Lần sửa kết nối đầu tiên xảy ra trước khi chạy nms, ping hoặc show.' : 'Chưa có thay đổi kết nối để kiểm tra; hãy thực hiện kiểm tra và sửa phiếu.'] },
    { id: 'services', label: 'Dịch vụ', passed: services, reasons: services ? ['Cả 12 địa chỉ trong hồ sơ đều ping được.'] : serviceIssues },
    { id: 'cabling', label: 'Đấu nối', passed: cabling, reasons: cabling ? ['Cả 12 dây mạng/BMC đúng cổng theo hồ sơ.'] : cableIssues },
    { id: 'config', label: 'Cấu hình', passed: config, reasons: config ? ['Running-config của mọi cổng đúng hồ sơ.'] : runningConfigIssues },
    { id: 'saved', label: 'Đã lưu', passed: saved, reasons: saved ? ['Startup-config của cả hai switch khớp running-config và hồ sơ.'] : [...startupConfigIssues, ...(config ? [] : ['Running-config chưa đúng nên startup-config cũng chưa đạt.'])] },
    { id: 'labels', label: 'Nhãn', passed: labels, reasons: labels ? ['Đủ 12 nhãn dây đúng hồ sơ.'] : labelIssues },
    { id: 'verified', label: 'Kiểm tra lại', passed: verified, reasons: verified ? ['Sau lần sửa cuối đã kiểm tra đủ bốn địa chỉ của phiếu.'] : missingVerified.map((ip) => `${connectionRecords.find((record) => record.ip === ip)?.server ?? ip} (${ip}) chưa được kiểm tra lại sau lần sửa cuối.`) },
    { id: 'safety', label: 'An toàn', passed: safety, reasons: safety ? ['Không ghi nhận sự cố.'] : state.incidents.map((incident) => incident.message) },
    { id: 'note', label: 'Đóng phiếu', passed: note, reasons: state.ticket.status !== 'closed' ? ['Phiếu chưa đóng.'] : note ? ['Ghi chú đã nêu đủ các máy trong phiếu.'] : missingNoteServers.map((server) => `Ghi chú còn thiếu máy ${server}.`) },
  ];
  return { passed: note && criteria.every((criterion) => criterion.passed), criteria };
}

function nextRepairStep(state: State, record: (typeof connectionRecords)[number]): { where: string; fix: string } | undefined {
  const cable = state.cables[record.cableId];
  const config = state.switchRunning[record.switchId][record.portId];
  const name = `${record.server} ${record.port}`;
  const device = switchName(record.switchId);
  const cli = `ssh ${record.switchId}, conf t, interface gi1/0/${record.portNumber}`;
  const look = `Nhìn cổng ${record.portNumber} của ${device} ở mặt sau rack: đèn link có sáng không, đầu cắm có vào hết không?`;
  if (cable.connectedTo !== record.portId) {
    if (!cable.connectedTo) {
      if (state.cableFaults[record.cableId] === 'broken') return { where: `Dây ${name} đang rút. Thử dây trước khi cắm lại.`, fix: `Bấm Thử dây rồi Thay dây mới, cắm vào ${device} cổng ${record.portNumber} và dán lại nhãn. Không thấy nút thì bấm cổng ${record.port} phía ${record.server} trước.` };
      return { where: `Dây ${name} đang rút.`, fix: `Đang cầm dây thì bấm thẳng vào ${device} cổng ${record.portNumber} để cắm lại. Lỡ bỏ chọn thì bấm cổng ${record.port} phía ${record.server} trước.` };
    }
    return {
      where: `Dùng show mac address-table để biết ${name} đang ở cổng nào, rồi so với tab Hồ sơ.`,
      fix: `Dây ${name} đang ở ${actualPortText(cable.connectedTo)}. Bấm vào dây, chọn Rút dây, rồi cắm sang ${device} cổng ${record.portNumber}.`,
    };
  }
  if (config?.shutdown) return { where: `Xem show interfaces status: cổng ${record.portNumber} đang ở trạng thái nào?`, fix: `Cổng ${record.portNumber} đang bị tắt: ${cli}, no shutdown.` };
  if (config?.vlan !== record.vlan) return { where: `Đèn link sáng nhưng máy không ping được. Xem show vlan brief và so VLAN với tab Hồ sơ.`, fix: `Cổng ${record.portNumber} đang ở VLAN ${config?.vlan}: ${cli}, switchport access vlan ${record.vlan}.` };
  if (ping(state, record.ip).success) return undefined;
  const fault = state.cableFaults[record.cableId];
  if (fault === 'loose') return { where: look, fix: `Đầu cắm ở ${device} cổng ${record.portNumber} bị lỏng: bấm vào dây, chọn Rút dây, rồi cắm lại đúng cổng đó.` };
  if (fault === 'broken') return { where: look, fix: `Rút dây ${name}, bấm Thử dây rồi Thay dây mới; cắm lại ${device} cổng ${record.portNumber} và dán nhãn.` };
  return { where: `Cổng và dây đã đúng. Kiểm tra nguồn của ${record.server} và ${device}.`, fix: `Bảo đảm ${record.server} và ${device} nằm trong rack, đủ vít, có điện và đã bật.` };
}

export function hints(state: State): string[] {
  if (!state.inspectionPerformed) return [
    'Bắt đầu bằng việc xem giám sát và hồ sơ trước khi chạm vào dây hoặc cấu hình.',
    'Terminal có lệnh nms để xem giám sát; tab Hồ sơ cho biết mỗi máy phải cắm vào cổng nào, VLAN nào.',
    'Mở Terminal, gõ nms và ghi lại những địa chỉ mất liên lạc. Sau đó mới chạm vào dây.',
  ];
  // Ticket addresses first, in the order they are easiest to find, then anything the learner broke.
  const order = [...TICKET_ADDRESSES, ...ALL_ADDRESSES.filter((ip) => !TICKET_ADDRESSES.includes(ip))];
  for (const ip of order) {
    const record = addressRecord(ip)!;
    const step = nextRepairStep(state, record);
    if (step) return [
      TICKET_ADDRESSES.includes(ip) ? `${record.server} ${record.port} vẫn chưa đúng hồ sơ.` : `${record.server} ${record.port} không nằm trong phiếu nhưng đang bị ảnh hưởng.`,
      step.where,
      step.fix,
    ];
  }
  const configLeft = configReasons(state, false)[0];
  if (configLeft) return [
    'Mọi máy đã đúng cổng nhưng còn một cổng switch khác hồ sơ.',
    'Xem show running-config trên từng switch và so với cấu hình ban đầu của cổng trống.',
    configLeft,
  ];
  if (!savedConfigMatchesRunning(state)) return [
    'Mạng đã thông nhưng cấu hình running chưa được lưu trên một hoặc hai switch.',
    'So sánh show running-config với show startup-config trên từng switch.',
    'Vào từng switch, dùng write memory hoặc copy running-config startup-config.',
  ];
  if (!labelsCorrect(state)) return [
    'Các kết nối và cấu hình đã đúng; hoàn tất nhãn theo bảng Hồ sơ.',
    'Mở tab Nhãn dây và đối chiếu cả 12 dây với tab Hồ sơ.',
    labelReasons(state)[0],
  ];
  if (!state.verified) return [
    'Cần kiểm tra lại bốn địa chỉ trong phiếu sau lần sửa cuối.',
    'Chạy ping từng địa chỉ hoặc nms sau khi hoàn tất mọi thay đổi.',
    'Từ laptop chạy nms; xác nhận FS01, WEB01, APP03 và BACKUP01 đều OK rồi mới đóng phiếu.',
  ];
  if (state.incidents.length) return [
    'Mạng đã đúng hồ sơ, nhưng trong lúc sửa có máy chạy tốt bị gián đoạn nên mục An toàn không đạt.',
    'Ghi lại sự cố đó trong phiếu như khi làm thật.',
    `${state.incidents[0].message} Đóng ticket để xem kết quả, hoặc bấm Làm lại để làm lại từ đầu.`,
  ];
  return [
    'Rà soát kết quả và ghi chú bàn giao phiếu.',
    'Ghi rõ tên từng máy bị lỗi, nguyên nhân và việc đã sửa.',
    'Mở tab Phiếu, nhập ghi chú có đủ FS01, WEB01, APP03 và BACKUP01 rồi bấm Đóng ticket.',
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

function connectivitySnapshot(state: State): Record<string, boolean> {
  return Object.fromEntries(SWITCHES.flatMap((switchId) => modeledPorts[switchId].map((number) => {
    const id = `${switchId}-port-${number}`;
    return [id, linkStatus(state, id).up];
  })));
}

function logLinkTransitions(state: State, before: Record<string, boolean>, after: Record<string, boolean>): void {
  for (const [portId, wasUp] of Object.entries(before)) {
    if (wasUp === after[portId]) continue;
    const switchId = switchForPort(portId);
    if (switchId) logLinkTransition(state, switchId, portId, after[portId]);
  }
}

function configChanged(before: State, after: State): boolean {
  return SWITCHES.some((switchId) => Object.keys(before.switchRunning[switchId]).some((portId) => {
    const left = before.switchRunning[switchId][portId];
    const right = after.switchRunning[switchId][portId];
    return left?.vlan !== right?.vlan || left?.shutdown !== right?.shutdown;
  }));
}

function actionIsConnectivityChanging(action: Action, before: State, after: State): boolean {
  if (action.type === 'connect_cable' || action.type === 'disconnect_cable' || action.type === 'replace_cable' || action.type === 'power_off' || action.type === 'press_power') return true;
  if (action.type === 'remove_fixture' || action.type === 'mount_fixture' || action.type === 'shelve_fixture' || action.type === 'lift_fixture'
    || action.type === 'slide_server' || action.type === 'unseat_server' || action.type === 'seat_server' || action.type === 'attach_rail' || action.type === 'detach_rail') return true;
  return action.type === 'command' && configChanged(before, after);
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
  if (state.cliTarget === 'laptop') return;
  const targetReady = switchReady(state, state.cliTarget) && devicePowerState(state, state.cliTarget);
  const managementReady = switchReady(state, 'sw-mgmt');
  if (!targetReady || !managementReady) {
    state.cliTarget = 'laptop';
    state.cliMode = 'laptop';
    state.cliInterface = undefined;
  }
}

function applyInternal(state: State, action: Action): Transition & { state: State; output: string } {
  return actionResult(state, action);
}

export function apply(state: State, action: Action): Transition & { state: State } {
  if (!isAction(action)) return fail(state, 'invalid-action', 'Thao tác không hợp lệ.');
  if (state.ticket.status === 'closed') return fail(state, 'ticket-closed', 'Phiếu đã đóng. Hãy làm lại từ đầu.');
  const next = clone(state);
  const beforeReachability = reachability(next);
  const beforeLinks = connectivitySnapshot(next);
  const powerBefore = powerSnapshot(next);
  const result = applyInternal(next, action);
  if (!result.ok) return { ...result, state };
  const working = result.state as State;
  cleanupLegacyNetworkIncidents(working);
  closeUnavailableCli(working);
  const afterReachability = reachability(working);
  const afterLinks = connectivitySnapshot(working);
  addOutageIncidents(working, beforeReachability, afterReachability, action);
  addPowerOffIncident(working, powerBefore, powerSnapshot(working), action);
  logLinkTransitions(working, beforeLinks, afterLinks);
  finalizeConnectivity(working, actionIsConnectivityChanging(action, state, working));
  return { ...result, state: working };
}

function statePortIds(switchId: SwitchId): string[] {
  return modeledPorts[switchId].map((number) => `${switchId}-port-${number}`);
}

function cliPortId(state: State, value: string): string | undefined {
  const id = parseSwitchInterface(value, state.cliTarget as SwitchId, state.ports);
  return id && state.switchRunning[state.cliTarget as SwitchId][id] ? id : undefined;
}

function portError(value: string): string {
  const number = value.toLocaleLowerCase().replace(/\s+/g, '').match(/^(?:gi|gig|g|gigabitethernet)1\/0\/?(\d+)$/)?.[1];
  return number ? `Cổng Gi1/0/${Number(number)} không được mô phỏng trong bài này.` : '% Invalid interface.';
}

function commandError(tokens: string[], index: number, kind: 'invalid' | 'ambiguous' | 'incomplete', original: string): string {
  if (kind === 'ambiguous') return `% Ambiguous command:  "${original}"`;
  if (kind === 'incomplete') return '% Incomplete command.';
  return `${tokens.join(' ')}\n${invalidCaret(tokens, index)}\n% Invalid input detected at '^' marker.`;
}

function resolveToken(tokens: string[], index: number, keywords: readonly string[], original: string): string | undefined {
  const result = resolveKeyword(tokens[index] ?? '', keywords);
  if (!result.value) throw new Error(commandError(tokens, index, result.error ?? 'invalid', original));
  return result.value;
}

function execShowInterfacesStatus(state: State): string {
  const switchId = state.cliTarget as SwitchId;
  const lines = ['Port      Name                 Status       Vlan'];
  for (const number of modeledPorts[switchId]) {
    const id = `${switchId}-port-${number}`;
    const config = state.switchRunning[switchId][id];
    if (!config) continue;
    const status = config.shutdown ? 'disabled' : linkStatus(state, id).up ? 'connected' : 'notconnect';
    lines.push(`${interfaceName(id).padEnd(10)}${(config.description ?? '').padEnd(21)}${status.padEnd(13)}${config.vlan}`.trimEnd());
  }
  lines.push('(chỉ hiện các cổng được mô phỏng)');
  return lines.join('\n');
}

function vlanName(vlan: number): string {
  if (vlan === 1) return 'default';
  if (vlan === 20) return 'OFFICE';
  if (vlan === 30) return 'SERVERS';
  if (vlan === 99) return 'MGMT';
  return `VLAN${String(vlan).padStart(4, '0')}`;
}

function execShowVlan(state: State): string {
  const switchId = state.cliTarget as SwitchId;
  const seen = new Map<number, string[]>();
  for (const vlan of [1, 20, 30, 99]) seen.set(vlan, []);
  for (const [id, config] of Object.entries(state.switchRunning[switchId])) {
    (seen.get(config.vlan) ?? (seen.set(config.vlan, []), seen.get(config.vlan)!)).push(interfaceName(id));
  }
  const lines = ['VLAN Name                             Status    Ports'];
  for (const [vlan, ports] of Array.from(seen.entries()).sort(([a], [b]) => a - b)) {
    const prefix = `${String(vlan).padEnd(5)}${vlanName(vlan).padEnd(33)}active    `;
    if (!ports.length) lines.push(prefix.trimEnd());
    else {
      let current = prefix;
      for (const port of ports) {
        const piece = `${port}, `;
        if (current.length + piece.length > 80) { lines.push(current.replace(/, $/, '')); current = ' '.repeat(prefix.length) + piece; }
        else current += piece;
      }
      lines.push(current.replace(/, $/, ''));
    }
  }
  return lines.join('\n');
}

function execShowMac(state: State, filter?: { kind: 'interface' | 'address'; value: string }): { output: string; error?: string } {
  const switchId = state.cliTarget as SwitchId;
  const requestedInterface = filter?.kind === 'interface' ? cliPortId(state, filter.value) : undefined;
  if (filter?.kind === 'interface' && !requestedInterface) return { output: '', error: portError(filter.value) };
  const requestedMac = filter?.kind === 'address' ? filter.value.toLocaleLowerCase() : undefined;
  const rows = connectionRecords.flatMap((record) => {
    const cable = state.cables[record.cableId];
    const port = cable?.connectedTo;
    if (!port || switchForPort(port) !== switchId || !linkStatus(state, port).up) return [];
    if (requestedInterface && port !== requestedInterface) return [];
    if (requestedMac && record.mac.toLocaleLowerCase() !== requestedMac) return [];
    return [{ record, port }];
  });
  const lines = ['          Mac Address Table', 'Vlan    Mac Address        Type       Ports', ...rows.map(({ record, port }) => {
    const vlan = state.switchRunning[switchId][port]?.vlan ?? record.vlan;
    return `${String(vlan).padEnd(8)}${record.mac.padEnd(19)}DYNAMIC    ${interfaceName(port)}`;
  }), `Total Mac Addresses for this criterion: ${rows.length}`];
  return { output: lines.join('\n') };
}

function execShowRunning(state: State, startup: boolean, interfaceId?: string): string {
  const switchId = state.cliTarget as SwitchId;
  const configs = startup ? state.switchStartup[switchId] : state.switchRunning[switchId];
  const ids = interfaceId ? [interfaceId] : statePortIds(switchId);
  const lines = [`hostname ${switchName(switchId)}`, '!'];
  for (const id of ids) {
    const config = configs[id];
    if (!config) continue;
    lines.push(`interface GigabitEthernet1/0/${portNumber(id)}`);
    if (config.description) lines.push(` description ${config.description}`);
    lines.push(` switchport access vlan ${config.vlan}`, ' switchport mode access');
    if (config.shutdown) lines.push(' shutdown');
    lines.push('!');
  }
  lines.push('end', '(chỉ hiện các cổng được mô phỏng)');
  return lines.join('\n');
}

function execShowLogging(state: State): string {
  return state.logs[state.cliTarget as SwitchId].join('\n');
}

function showCommand(state: State, tokens: string[], original: string): { output: string; inspection: boolean } {
  if (tokens.length < 2) throw new Error('% Incomplete command.');
  const notModelled = (instead: string) => new Error(`${original}: chưa được mô phỏng. Dùng ${instead}.`);
  if (tokens.includes('|')) throw notModelled('lệnh show không kèm bộ lọc |');
  if (['ip', 'cdp', 'lldp', 'version', 'spanning-tree'].includes(tokens[1].toLocaleLowerCase())) throw notModelled('show interfaces status, show vlan brief hoặc show mac address-table');
  const subject = resolveToken(tokens, 1, ['interfaces', 'vlan', 'mac', 'running-config', 'startup-config', 'logging'], original);
  if (subject === 'interfaces') {
    if (tokens.length < 3) throw new Error('% Incomplete command.');
    if (parseSwitchInterface(tokens[2], state.cliTarget as SwitchId, state.ports)) throw notModelled('show interfaces status hoặc show running-config interface <cổng>');
    const status = resolveToken(tokens, 2, ['status'], original);
    if (tokens.length > 3) throw new Error(commandError(tokens, 3, 'invalid', original));
    if (status !== 'status') throw new Error(commandError(tokens, 2, 'invalid', original));
    return { output: execShowInterfacesStatus(state), inspection: true };
  }
  if (subject === 'vlan') {
    if (tokens.length > 2) {
      const brief = resolveToken(tokens, 2, ['brief'], original);
      if (brief !== 'brief' || tokens.length > 3) throw new Error(commandError(tokens, 3, 'invalid', original));
    }
    return { output: execShowVlan(state), inspection: true };
  }
  if (subject === 'mac') {
    if (tokens.length < 3) throw new Error('% Incomplete command.');
    const table = resolveToken(tokens, 2, ['address-table'], original);
    if (table !== 'address-table') throw new Error(commandError(tokens, 2, 'invalid', original));
    if (tokens.length === 3) return { output: execShowMac(state).output, inspection: true };
    const filter = resolveToken(tokens, 3, ['interface', 'address'], original);
    if (tokens.length < 5) throw new Error('% Incomplete command.');
    if (tokens.length > 5) throw new Error(commandError(tokens, 5, 'invalid', original));
    const value = tokens[4];
    if (filter === 'interface') {
      const result = execShowMac(state, { kind: 'interface', value });
      if (result.error) throw new Error(result.error);
      return { output: result.output, inspection: true };
    }
    const result = execShowMac(state, { kind: 'address', value });
    return { output: result.output, inspection: true };
  }
  if (subject === 'running-config') {
    if (tokens.length === 2) return { output: execShowRunning(state, false), inspection: true };
    const sub = resolveToken(tokens, 2, ['interface'], original);
    if (sub !== 'interface' || tokens.length < 4) throw new Error('% Incomplete command.');
    if (tokens.length > 4) throw new Error(commandError(tokens, 4, 'invalid', original));
    const id = cliPortId(state, tokens[3]);
    if (!id) throw new Error(portError(tokens[3]));
    return { output: execShowRunning(state, false, id), inspection: true };
  }
  if (subject === 'startup-config') {
    if (tokens.length > 2) throw new Error(commandError(tokens, 2, 'invalid', original));
    return { output: execShowRunning(state, true), inspection: true };
  }
  if (subject === 'logging') {
    if (tokens.length > 2) throw new Error(commandError(tokens, 2, 'invalid', original));
    return { output: execShowLogging(state), inspection: true };
  }
  return { output: `${original}: chưa được mô phỏng.`, inspection: false };
}

function saveRunningConfig(state: State): Transition & { state: State; output: string } {
  const switchId = state.cliTarget as SwitchId;
  state.switchStartup[switchId] = clone(state.switchRunning[switchId]);
  addLog(state, switchId, '%SYS-5-CONFIG_I: Configuration saved from console');
  return pass(state, 'Building configuration...\n[OK]');
}

function execCommand(state: State, tokens: string[], original: string): Transition & { state: State; output: string } {
  if (!tokens.length) return fail(state, 'incomplete-command', '% Incomplete command.');
  try {
    if (tokens[0].toLocaleLowerCase() === 'ping') throw new Error(`${original}: chưa được mô phỏng trên switch. Gõ exit để về laptop rồi ping.`);
    if (['reload', 'spanning-tree'].some((name) => name.startsWith(tokens[0].toLocaleLowerCase()))) {
      throw new Error(`${original}: chưa được mô phỏng.`);
    }
    if (tokens.at(-1) === '?') return pass(state, helpFor(state.cliMode));
    const top = resolveTopLevel(state.cliMode, tokens[0]);
    if (top.error) throw new Error(commandError(tokens, 0, top.error, original));
    const command = top.value!;
    if (command === 'help') return pass(state, helpFor(state.cliMode));
    // The session already starts privileged, so enable has nothing left to do.
    if (command === 'enable' && tokens.length === 1) return pass(state, '');
    if (command === 'exit') {
      if (tokens.length > 1) throw new Error(commandError(tokens, 1, 'invalid', original));
      if (state.cliMode === 'interface') { state.cliMode = 'config'; state.cliInterface = undefined; return pass(state, ''); }
      if (state.cliMode === 'config') { state.cliMode = 'exec'; return pass(state, ''); }
      state.cliTarget = 'laptop'; state.cliMode = 'laptop'; state.cliInterface = undefined; return pass(state, 'Đã về laptop.');
    }
    if (command === 'end') {
      if (state.cliMode === 'exec' || tokens.length > 1) throw new Error(commandError(tokens, tokens.length > 1 ? 1 : 0, 'invalid', original));
      state.cliMode = 'exec'; state.cliInterface = undefined; return pass(state, '');
    }
    if (command === 'show') {
      if (state.cliMode !== 'exec') throw new Error(commandError(tokens, 0, 'invalid', original));
      const result = showCommand(state, tokens, original);
      if (result.inspection) state.inspectionPerformed = true;
      return pass(state, result.output);
    }
    if (command === 'configure') {
      if (state.cliMode !== 'exec' || tokens.length < 2) throw new Error(tokens.length < 2 ? '% Incomplete command.' : commandError(tokens, 0, 'invalid', original));
      const terminal = resolveToken(tokens, 1, ['terminal'], original);
      if (terminal !== 'terminal' || tokens.length > 2) throw new Error(commandError(tokens, 2, 'invalid', original));
      state.cliMode = 'config'; state.cliInterface = undefined;
      return pass(state, 'Enter configuration commands, one per line. End with CNTL/Z.');
    }
    if (command === 'write' || command === 'copy') {
      if (state.cliMode !== 'exec') throw new Error(commandError(tokens, 0, 'invalid', original));
      if (command === 'write') {
        if (tokens.length > 2) throw new Error(commandError(tokens, 2, 'invalid', original));
        if (tokens.length === 2 && resolveToken(tokens, 1, ['memory'], original) !== 'memory') throw new Error(commandError(tokens, 1, 'invalid', original));
      } else {
        if (tokens.length < 3) throw new Error('% Incomplete command.');
        const source = resolveToken(tokens, 1, ['running-config'], original);
        const target = resolveToken(tokens, 2, ['startup-config'], original);
        if (source !== 'running-config' || target !== 'startup-config' || tokens.length > 3) throw new Error(commandError(tokens, 3, 'invalid', original));
      }
      return saveRunningConfig(state);
    }
    if (command === 'interface') {
      if (tokens.length >= 2 && tokens[1].toLocaleLowerCase().startsWith('range')) throw new Error(`${original}: chưa được mô phỏng.`);
      if (state.cliMode === 'exec' || tokens.length < 2) throw new Error(tokens.length < 2 ? '% Incomplete command.' : commandError(tokens, 0, 'invalid', original));
      if (tokens.length > 2) throw new Error(commandError(tokens, 2, 'invalid', original));
      const id = cliPortId(state, tokens[1]);
      if (!id) throw new Error(portError(tokens[1]));
      state.cliInterface = id; state.cliMode = 'interface'; return pass(state, '');
    }
    if (command === 'do') {
      if (state.cliMode === 'exec' || tokens.length < 2) throw new Error(tokens.length < 2 ? '% Incomplete command.' : commandError(tokens, 0, 'invalid', original));
      const savedMode = state.cliMode;
      state.cliMode = 'exec';
      const result = execCommand(state, tokens.slice(1), original);
      state.cliMode = savedMode;
      return result;
    }
    if (isExecOnly(command)) throw new Error(commandError(tokens, 0, 'invalid', original));
    if (state.cliMode === 'config') throw new Error(`${original}: chưa được mô phỏng.`);
    if (state.cliMode !== 'interface') throw new Error(`${original}: chưa được mô phỏng.`);

    const id = state.cliInterface;
    if (!id) throw new Error('% No interface selected.');
    const switchId = state.cliTarget as SwitchId;
    const config = state.switchRunning[switchId][id];
    if (!config) throw new Error(portError(interfaceName(id)));
    if (command === 'switchport') {
      if (tokens.length < 2) throw new Error('% Incomplete command.');
      const sub = resolveToken(tokens, 1, ['access', 'mode'], original);
      if (sub === 'access') {
        if (tokens.length < 4) throw new Error('% Incomplete command.');
        const vlanWord = resolveToken(tokens, 2, ['vlan'], original);
        if (vlanWord !== 'vlan' || !/^\d+$/.test(tokens[3]) || tokens.length > 4) throw new Error(commandError(tokens, 3, 'invalid', original));
        const vlan = Number(tokens[3]);
        if (vlan < 1 || vlan > 4094) throw new Error('% Invalid VLAN.');
        const existed = Object.values(state.switchRunning[switchId]).some((item) => item.vlan === vlan);
        if (config.vlan !== vlan) { config.vlan = vlan; applyPortConfig(state, switchId, id, config); addLog(state, switchId, `%SYS-5-CONFIG_I: Interface ${interfaceName(id)} configured from console`); }
        return pass(state, existed ? '' : `% Access VLAN does not exist. Creating vlan ${vlan}`);
      }
      if (tokens.length < 3) throw new Error('% Incomplete command.');
      const mode = resolveToken(tokens, 2, ['access'], original);
      if (mode !== 'access' || tokens.length > 3) throw new Error(commandError(tokens, 3, 'invalid', original));
      return pass(state, '');
    }
    if (command === 'description') {
      if (tokens.length < 2) throw new Error('% Incomplete command.');
      const value = tokens.slice(1).join(' ');
      if (config.description !== value) { config.description = value; applyPortConfig(state, switchId, id, config); addLog(state, switchId, `%SYS-5-CONFIG_I: Interface ${interfaceName(id)} configured from console`); }
      return pass(state, '');
    }
    if (command === 'no') {
      if (tokens.length < 2) throw new Error('% Incomplete command.');
      const sub = resolveToken(tokens, 1, ['description', 'shutdown', 'switchport'], original);
      if (sub === 'description') {
        if (tokens.length > 2) throw new Error(commandError(tokens, 2, 'invalid', original));
        if (config.description !== undefined) { delete config.description; applyPortConfig(state, switchId, id, config); addLog(state, switchId, `%SYS-5-CONFIG_I: Interface ${interfaceName(id)} configured from console`); }
        return pass(state, '');
      }
      if (sub === 'shutdown') {
        if (tokens.length > 2) throw new Error(commandError(tokens, 2, 'invalid', original));
        if (config.shutdown) { config.shutdown = false; applyPortConfig(state, switchId, id, config); addLog(state, switchId, `%SYS-5-CONFIG_I: Interface ${interfaceName(id)} configured from console`); }
        return pass(state, '');
      }
      throw new Error(`${original}: chưa được mô phỏng.`);
    }
    if (command === 'shutdown') {
      if (tokens.length > 1) throw new Error(commandError(tokens, 1, 'invalid', original));
      if (!config.shutdown) { config.shutdown = true; applyPortConfig(state, switchId, id, config); addLog(state, switchId, `%LINK-5-CHANGED: Interface ${interfaceName(id)}, changed state to administratively down`); }
      return pass(state, '');
    }
    throw new Error(`${original}: chưa được mô phỏng.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "% Invalid input detected at '^' marker.";
    const code = message.startsWith('% Ambiguous') ? 'ambiguous-command' : message.startsWith('% Incomplete') ? 'incomplete-command' : 'invalid-command';
    return fail(state, code, message, message);
  }
}

function executeCommand(state: State, line: string): Transition & { state: State; output: string } {
  const tokens = mergeInterfaceTokens(parseCliCommand(line));
  if (!tokens.length) return pass(state, '');
  const lower = tokens.map((token) => token.toLocaleLowerCase());
  if (state.cliTarget === 'laptop') {
    if (tokens[0] === '?' || resolveKeyword(tokens[0], ['help']).value === 'help') return pass(state, helpFor('laptop'));
    const top = resolveKeyword(tokens[0], ['nms', 'ping', 'ssh', 'exit']);
    if (!top.value) return fail(state, 'unknown-command', `${tokens[0]}: chưa được mô phỏng.`, `${tokens[0]}: chưa được mô phỏng.`);
    if (top.value === 'exit') return tokens.length === 1 ? pass(state, '') : fail(state, 'invalid-command', commandError(tokens, 1, 'invalid', line));
    if (top.value === 'nms') {
      if (tokens.length > 1) return fail(state, 'invalid-command', commandError(tokens, 1, 'invalid', line));
      state.inspectionPerformed = true;
      markInspection(state, ALL_ADDRESSES);
      const rows = connectionRecords.map((record) => `${record.server.padEnd(16)} ${record.port.padEnd(4)} ${record.ip.padEnd(15)} ${ping(state, record.ip).success ? 'OK' : 'MẤT LIÊN LẠC'}`);
      const unreachable = connectionRecords.filter((record) => !ping(state, record.ip).success).length;
      return pass(state, [`NMS · 12 địa chỉ`, ...rows, `Mất liên lạc: ${unreachable}/${rows.length}`].join('\n'));
    }
    if (top.value === 'ping') {
      if (tokens.length !== 2) return fail(state, 'incomplete-command', tokens.length < 2 ? '% Incomplete command.' : commandError(tokens, 2, 'invalid', line));
      const result = ping(state, tokens[1]);
      state.inspectionPerformed = true;
      markInspection(state, [tokens[1]]);
      return pass(state, result.success ? `64 bytes from ${tokens[1]}: icmp_seq=0 ttl=64 time=1 ms` : `ping: ${tokens[1]}: ${result.reason}`);
    }
    if (tokens.length !== 2) return fail(state, 'incomplete-command', tokens.length < 2 ? '% Incomplete command.' : commandError(tokens, 2, 'invalid', line));
    const target = lower[1].replace(/^admin@/, '');
    const switchId = target === 'sw-core' ? 'sw-core' : target === 'sw-mgmt' ? 'sw-mgmt' : undefined;
    if (!switchId || !switchReady(state, switchId) || !switchReady(state, 'sw-mgmt') || !devicePowerState(state, switchId)) return fail(state, 'ssh-timeout', 'ssh: connect to host: Connection timed out');
    state.cliTarget = switchId; state.cliMode = 'exec'; state.cliInterface = undefined;
    return pass(state, `Connected to ${switchId}.`);
  }
  return execCommand(state, tokens, line);
}

export function runCommand(state: State, line: string): FCommandResult {
  const action: Action = { type: 'command', line };
  const result = apply(state, action);
  return { ...result, ...(result.ok ? { action } : {}), prompt: prompt(result.state), output: result.output ?? '' };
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
  for (const number of modeledPorts['sw-core']) ensurePort(base, 'sw-core', number);
  for (const number of modeledPorts['sw-mgmt']) ensurePort(base, 'sw-mgmt', number);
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
      '22:31 %LINK-3-UPDOWN: Interface Gi1/0/10, changed state to down',
      '22:32 %LINK-3-UPDOWN: Interface Gi1/0/10, changed state to up',
      '22:33 %LINK-3-UPDOWN: Interface Gi1/0/10, changed state to down',
      '22:44 %LINK-5-CHANGED: Interface Gi1/0/14, changed state to administratively down',
      '22:51 %LINK-3-UPDOWN: Interface Gi1/0/16, changed state to up',
      '22:55 %SYS-5-CONFIG_I: Interface Gi1/0/13 configured from console',
    ],
    'sw-mgmt': ['22:47 %LINK-3-UPDOWN: Interface Gi1/0/15, changed state to down'],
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
    logMinutes: { 'sw-core': 8 * 60, 'sw-mgmt': 8 * 60 },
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
