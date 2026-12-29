import {
  apply as applyLessonD,
  devicePowerState as lessonDDevicePowerState,
  isAction as isLessonDAction,
  linkStatus as lessonDLinkStatus,
  ping as lessonDPing,
  prompt as lessonDPrompt,
} from '../d/engine';
import type { Action as DAction, State as DState } from '../d/engine';
import type { Criterion, Incident, SimEvent, Transition } from '../c/types';
import { parseTerminalCommand, terminalHelp } from './cli';
import { connectionRecords, createFinishedDState, mustRunServers, powerRecords, serverIpAddresses, serverLoadMa } from './scenario';
import { BREAKER_MA, LIMIT_MA, feedLive, installed, isRunning, livePsuCount, livePsuIds, pduLoadMa, pduStatus, psuStatus, setRunning } from './power';
import type { Action, GCommandResult, GEvaluation, PduId, ServerId, State } from './types';

export * from './types';
export { connectionRecords, powerRecords, serverIpAddresses, serverLoadMa } from './scenario';
export { BREAKER_MA, LIMIT_MA, isRunning, pduStatus, psuStatus } from './power';

const clone = <T>(value: T): T => structuredClone(value);
const SERVER_IDS: ServerId[] = ['srv-fs01', 'srv-db01', 'srv-app02', 'srv-bak01', 'srv-app03', 'srv-web01', 'srv-web02'];
const PDU_IDS: PduId[] = ['pdu-a', 'pdu-b'];
const BASE_STATE = createFinishedDState() as State;
const POWER_INCIDENTS = new Set(['production-power-unplugged', 'server-power-unplugged', 'production-powered-off', 'production-network-unplugged', 'server-network-unplugged']);

function event(type: SimEvent['type'], code: string, message: string): SimEvent {
  return { type, code, message };
}
function fail(state: State, code: string, message: string): Transition & { state: State; output: string } {
  return { state, events: [event('error', code, message)], ok: false, output: message };
}
function pass(state: State, output = '', events: SimEvent[] = []): Transition & { state: State; output: string } {
  return { state, events, ok: true, output };
}
function serverName(id: ServerId): string {
  const map: Record<ServerId, string> = {
    'srv-fs01': 'SRV-FS01', 'srv-db01': 'SRV-DB01', 'srv-app02': 'SRV-APP02',
    'srv-bak01': 'SRV-BACKUP01', 'srv-app03': 'SRV-APP03', 'srv-web01': 'SRV-WEB01', 'srv-web02': 'SRV-WEB02',
  };
  return map[id];
}
function pduLabel(id: string): string {
  return id === 'pdu-a' ? 'PDU A' : 'PDU B';
}
function isServer(value: string): value is ServerId {
  return SERVER_IDS.includes(value as ServerId);
}
function cableOwner(cableId: string): ServerId | undefined {
  if (cableId.startsWith('fs01-')) return 'srv-fs01';
  if (cableId.startsWith('db01-')) return 'srv-db01';
  return SERVER_IDS.find((id) => cableId.startsWith(`${id}-`));
}
function seedInitialWiring(state: State): State {
  const disconnected = applyLessonD(state as DState, { type: 'disconnect_cable', cableId: 'db01-psu2' } as DAction);
  if (!disconnected.ok) throw new Error('Không thể dựng dây DB01 PSU2 ban đầu.');
  const connected = applyLessonD(disconnected.state as DState, {
    type: 'connect_cable', first: 'db01-psu2', second: 'pdu-a-outlet-3',
  } as DAction);
  if (!connected.ok) throw new Error('Không thể dựng dây DB01 PSU2 ban đầu.');
  return connected.state as State;
}

export function createState(): State {
  const state = seedInitialWiring(clone(BASE_STATE));
  state.feedCut = false;
  state.breakerTripped = { 'pdu-a': false, 'pdu-b': false };
  state.loosePsus = { 'srv-web02-psu2': true };
  state.pduRead = { 'pdu-a': false, 'pdu-b': false };
  state.changeRevision = 0;
  state.observedPduRevision = { 'pdu-a': -1, 'pdu-b': -1 };
  state.duringVerified = false;
  state.duringObservedIps = [];
  state.finalObservedIps = [];
  state.lastCutDuring = false;
  state.readyByCut = [];
  state.readyReasonsByCut = [];
  state.cutCount = 0;
  state.checkedBeforeCut = false;
  state.peakLoadMa = 0;
  state.finalRevision = -1;
  state.sshSession = undefined;
  state.incidents = [];
  state.ticket = { status: 'open', notes: '' };
  return state;
}

function addIncident(state: State, code: string, message: string, targetId: string): void {
  if (!state.incidents.some((item) => item.code === code && item.targetId === targetId)) state.incidents.push({ code, message, targetId });
}
function cleanLegacyIncidents(state: State): void {
  state.incidents = state.incidents.filter((item) => !POWER_INCIDENTS.has(item.code));
}

function settle(state: State): void {
  for (let passNo = 0; passNo < 20; passNo += 1) {
    let changed = false;
    for (const id of SERVER_IDS) {
      if (!isRunning(state, id) || livePsuCount(state, id) > 0) continue;
      setRunning(state, id, false);
      addIncident(state, 'power-lost', `${serverName(id)} mất toàn bộ nguồn và đã tắt ngang.`, id);
      changed = true;
    }
    const bLoad = pduLoadMa(state, 'pdu-b');
    if (state.feedCut) state.peakLoadMa = Math.max(state.peakLoadMa, bLoad);
    let tripped = false;
    for (const pduId of PDU_IDS) {
      if (!state.breakerTripped[pduId] && pduLoadMa(state, pduId) > BREAKER_MA && feedLive(state, pduId)) {
        state.breakerTripped[pduId] = true;
        addIncident(state, 'breaker-tripped', `${pduLabel(pduId)} quá tải, aptomat đã nhảy.`, pduId);
        tripped = true;
      }
    }
    if (!changed && !tripped) break;
  }
  if (state.sshSession && (!isRunning(state, state.sshSession) || !ping(state, serverIpAddresses[state.sshSession].data).success)) {
    state.sshSession = undefined;
  }
}

function allDataReachable(state: State): boolean {
  return mustRunServers.every((id) => ping(state, serverIpAddresses[id].data).success);
}
function allAddressesReachable(state: State): boolean {
  return connectionRecords.every((row) => ping(state, row.ip).success);
}
function serverHasPower(state: State, id: ServerId): boolean {
  return livePsuCount(state, id) > 0;
}

function fixtureReady(state: State, id: 'sw-core' | 'sw-mgmt'): boolean {
  const fixture = state.fixtures[id];
  return Boolean(fixture && fixture.position === 'in' && Object.values(fixture.screws).every(Boolean));
}
function serverFullyMounted(state: State, id: ServerId): boolean {
  if (id === 'srv-app02') return state.serverPosition === 'rails-in' && state.mounted;
  const mount = state.mounts[id];
  return Boolean(mount && mount.position === 'rails-in' && mount.ears.left && mount.ears.right);
}

export function connectedTo(state: State, endpointId: string): string | undefined {
  if (state.cables[endpointId]) return state.cables[endpointId].connectedTo;
  return state.ports[endpointId]?.connectedTo ?? state.outlets[endpointId]?.connectedTo;
}
export function loosePlug(state: State, psuCableId: string): boolean {
  return Boolean(state.loosePsus[psuCableId]);
}

export function devicePowerState(state: State, deviceId: string): boolean {
  if (deviceId === 'pdu-a' || deviceId === 'pdu-b') return pduStatus(state, deviceId).live;
  if (isServer(deviceId)) return isRunning(state, deviceId);
  return lessonDDevicePowerState(state as DState, deviceId);
}

function serverPowerAllowsLink(state: State, cableId: string): boolean {
  const owner = cableOwner(cableId);
  if (!owner) return true;
  const cable = state.cables[cableId];
  if (cable?.kind === 'bmc') return serverHasPower(state, owner);
  if (cable?.kind === 'network') return isRunning(state, owner);
  return true;
}

export function linkStatus(state: State, endpointId: string): { up: boolean; vlan?: number; connectedTo?: string } {
  if (state.cables[endpointId]?.kind === 'psu') {
    const status = psuStatus(state, endpointId);
    return { up: status.live, ...(status.pduId ? { connectedTo: state.cables[endpointId].connectedTo } : {}) };
  }
  if (state.outlets[endpointId]) {
    const cableId = state.outlets[endpointId].connectedTo;
    const status = cableId ? psuStatus(state, cableId) : undefined;
    return { up: Boolean(status?.live), ...(cableId ? { connectedTo: cableId } : {}) };
  }
  const base = lessonDLinkStatus(state as DState, endpointId);
  const cableId = state.cables[endpointId]
    ? endpointId
    : Object.values(state.cables).find((c) => c.connectedTo === endpointId || c.endpointId === endpointId)?.id;
  const up = base.up && Boolean(cableId && serverPowerAllowsLink(state, cableId));
  return { ...base, up };
}

export function ping(state: State, ip: string, from: 'laptop' | 'server' = 'laptop'): { success: boolean; reason: string } {
  const record = connectionRecords.find((row) => row.ip === ip);
  if (!record) return lessonDPing(state as DState, ip, from);
  const cable = state.cables[record.cableId];
  const target = cable?.connectedTo ? state.ports[cable.connectedTo] : undefined;
  const server = cableOwner(record.cableId);
  const powered = server ? (record.port === 'BMC' ? serverHasPower(state, server) : isRunning(state, server)) : false;
  const success = Boolean(cable?.connectedTo && powered && linkStatus(state, record.cableId).up && target?.vlan === record.vlan && !target.shutdown);
  return success ? { success: true, reason: 'reachable' } : { success: false, reason: 'request timed out' };
}

function serverIdFromName(value: string): ServerId | undefined {
  const normalized = value.toLocaleLowerCase().replace(/^admin@/, '').replace(/^srv-/, '').replace(/[^a-z0-9]/g, '');
  const aliases: Record<string, ServerId> = {
    fs01: 'srv-fs01', db01: 'srv-db01', app02: 'srv-app02', app03: 'srv-app03',
    backup01: 'srv-bak01', bak01: 'srv-bak01', web01: 'srv-web01', web02: 'srv-web02',
  };
  return aliases[normalized];
}
function serverByDataIp(ip: string): ServerId | undefined {
  return SERVER_IDS.find((id) => serverIpAddresses[id].data === ip);
}
function parsePdu(value: string): PduId | undefined {
  const normalized = value.toLocaleLowerCase().replace(/^pdu-?/, '');
  return normalized === 'a' ? 'pdu-a' : normalized === 'b' ? 'pdu-b' : undefined;
}
function fmtMa(milliamps: number): string {
  return `${(milliamps / 1000).toFixed(1).replace('.', ',')} A`;
}
function fmtPercent(milliamps: number): string {
  return `${(milliamps * 100 / BREAKER_MA).toFixed(1).replace('.', ',')}%`;
}
function pduOutput(state: State, pduId: PduId): { ok: boolean; output: string } {
  if (!installed(state, pduId) || !devicePowerState(state, 'sw-mgmt') || !feedLive(state, pduId)) {
    return { ok: true, output: `${pduId === 'pdu-a' ? 'PDU A' : 'PDU B'} không trả lời.` };
  }
  state.pduRead[pduId] = true;
  state.observedPduRevision[pduId] = state.changeRevision;
  const status = pduStatus(state, pduId);
  const lines = [
    `${pduId === 'pdu-a' ? 'PDU A' : 'PDU B'} · aptomat 16 A · ngưỡng 80%: 12,8 A`,
    `Aptomat: ${status.breakerTripped ? 'đã nhảy' : 'đang đóng'}`,
    `Tổng tải: ${fmtMa(status.milliamps)} (${fmtPercent(status.milliamps)} so với 16 A)`,
    'Ổ    Tên                         Dòng',
  ];
  // The PDU knows the outlet names it was given and the current it measures, not which cable is plugged in.
  const outlets = Object.values(state.outlets).filter((outlet) => outlet.deviceId === pduId).sort((a, b) => a.index - b.index);
  for (const outlet of outlets) {
    const named = powerRecords.find((row) => row.outletId === outlet.id);
    const current = outlet.connectedTo ? psuStatus(state, outlet.connectedTo).milliamps : 0;
    if (!named && current === 0) continue;
    const label = named ? `${named.server}:PSU${named.psu}` : '(chưa đặt tên)';
    lines.push(`${String(outlet.index).padEnd(4)} ${label.padEnd(27)} ${fmtMa(current)}`);
  }
  return { ok: true, output: lines.join('\n') };
}

function ipmiOutput(state: State, id: ServerId): string {
  if (id === 'srv-fs01' || id === 'srv-db01') return `${serverName(id)} không có BMC; hãy ra rack xem đèn nguồn.`;
  const running = isRunning(state, id);
  const psuLines = powerRecords.filter((row) => row.deviceId === id).map((row) => `PSU${row.psu}: ${psuStatus(state, row.cableId).live ? 'OK' : 'không có điện vào'}`);
  return [`Nguồn máy: ${running ? 'đang bật' : 'đang tắt'}`, ...psuLines].join('\n');
}
function nmsOutput(state: State): string {
  const lines = ['NMS · 12 địa chỉ'];
  let lost = 0;
  for (const record of connectionRecords) {
    const up = ping(state, record.ip).success;
    if (!up) lost += 1;
    lines.push(`${record.server.padEnd(16)} ${record.port.padEnd(4)} ${record.ip.padEnd(15)} ${up ? 'OK' : 'MẤT LIÊN LẠC'}`);
  }
  lines.push(`Mất liên lạc: ${lost}/12`);
  return lines.join('\n');
}
function markInspection(state: State, addresses: string[]): void {
  const successful = addresses.filter((ip) => ping(state, ip).success);
  const allData = mustRunServers.map((id) => serverIpAddresses[id].data);
  if (state.feedCut) {
    state.duringObservedIps = [...new Set([...state.duringObservedIps, ...successful])];
    if (allData.every((ip) => state.duringObservedIps.includes(ip)) && allDataReachable(state)) {
      state.duringVerified = true;
    }
  } else {
    state.finalObservedIps = [...new Set([...state.finalObservedIps, ...successful])];
    if (connectionRecords.every((record) => state.finalObservedIps.includes(record.ip)) && allAddressesReachable(state)) {
      state.finalRevision = state.changeRevision;
    }
  }
}
function commandResult(state: State, line: string, output: string, ok = true): GCommandResult {
  const transition = ok ? pass(state, output) : fail(state, 'invalid-command', output);
  const result = { ...transition, output, prompt: prompt(state) } as GCommandResult;
  return ok ? { ...result, action: { type: 'command', line } } : result;
}

function executeCommand(state: State, line: string): GCommandResult {
  const parsed = parseTerminalCommand(line);
  if (state.sshSession) {
    const id = state.sshSession;
    if (parsed.type === 'exit') {
      state.sshSession = undefined;
      return commandResult(state, line, 'Đã về laptop.');
    }
    if (parsed.type === 'help' || parsed.type === 'shell_help') return commandResult(state, line, terminalHelp('ssh'));
    if (parsed.type === 'hostname') return commandResult(state, line, serverName(id).toLocaleLowerCase());
    if (parsed.type === 'sudo_shutdown' || parsed.type === 'sudo_poweroff') {
      if (!isRunning(state, id)) return commandResult(state, line, `${serverName(id)} đã tắt.`);
      setRunning(state, id, false);
      if (mustRunServers.includes(id)) addIncident(state, 'server-powered-off', `${serverName(id)} đã bị tắt mềm.`, id);
      state.sshSession = undefined;
      return commandResult(state, line, `${serverName(id)} đã tắt mềm.`);
    }
    const lower = line.trim().toLocaleLowerCase();
    if (lower.startsWith('ssh ')) return commandResult(state, line, 'Gõ exit để về laptop rồi ssh.', false);
    if (/^(?:shutdown|poweroff)(?:\s|$)/.test(lower)) return commandResult(state, line, 'Phải dùng sudo để có quyền root.', false);
    if (parsed.type === 'unknown') return commandResult(state, line, `${line.trim().split(/\s+/)[0] ?? ''}: chưa được mô phỏng.`, false);
    return commandResult(state, line, 'Lệnh này chạy trên laptop. Gõ exit để về laptop trước.', false);
  }

  switch (parsed.type) {
    case 'help': return commandResult(state, line, terminalHelp());
    case 'exit': return commandResult(state, line, '');
    case 'nms': {
      const output = nmsOutput(state);
      markInspection(state, connectionRecords.map((record) => record.ip));
      return commandResult(state, line, output);
    }
    case 'ping': {
      const result = ping(state, parsed.ip);
      markInspection(state, [parsed.ip]);
      return commandResult(state, line, result.success ? `64 bytes from ${parsed.ip}: icmp_seq=0 ttl=64 time=1 ms` : `ping: ${parsed.ip}: ${result.reason}`);
    }
    case 'pdu': {
      const result = pduOutput(state, `pdu-${parsed.pdu}`);
      if (result.ok) markInspection(state, []);
      return commandResult(state, line, result.output);
    }
    case 'ipmi': {
      const id = serverIdFromName(parsed.machine);
      if (!id) return commandResult(state, line, 'Không có máy đó.', false);
      const bmcReachable = id === 'srv-fs01' || id === 'srv-db01' || ping(state, serverIpAddresses[id].bmc).success;
      if (!parsed.operation) return commandResult(state, line, bmcReachable ? ipmiOutput(state, id) : `${serverName(id)} không trả lời BMC.`);
      if (parsed.operation === 'status') return commandResult(state, line, bmcReachable ? ipmiOutput(state, id) : `${serverName(id)} không trả lời BMC.`);
      if (!bmcReachable) return commandResult(state, line, `${serverName(id)} không trả lời BMC.`);
      if (id === 'srv-fs01' || id === 'srv-db01') return commandResult(state, line, `${serverName(id)} không có BMC; hãy ra rack xem đèn nguồn.`);
      if (parsed.operation === 'off' || parsed.operation === 'cycle' || parsed.operation === 'reset') {
        return commandResult(state, line, 'Lệnh này chưa được mô phỏng; dùng power soft.', false);
      }
      if (!serverFullyMounted(state, id)) return commandResult(state, line, `${serverName(id)} chưa được lắp hoàn chỉnh trong rack.`, false);
      if (parsed.operation === 'on') {
        if (isRunning(state, id)) return commandResult(state, line, `${serverName(id)} đang chạy, không cần bật lại.`);
        if (!serverHasPower(state, id)) return commandResult(state, line, `${serverName(id)} cần ít nhất một PSU có điện trước khi bật.`, false);
        setRunning(state, id, true);
        return commandResult(state, line, `${serverName(id)} đã bật nguồn.`);
      }
      if (!isRunning(state, id)) return commandResult(state, line, `${serverName(id)} đã tắt từ trước.`);
      setRunning(state, id, false);
      if (mustRunServers.includes(id)) addIncident(state, 'server-powered-off', `${serverName(id)} đã bị tắt mềm.`, id);
      return commandResult(state, line, `${serverName(id)} đã tắt mềm.`);
    }
    case 'ssh': {
      const id = serverIdFromName(parsed.target) ?? serverByDataIp(parsed.target.replace(/^admin@/i, ''));
      if (!id) return commandResult(state, line, 'Không có máy đó.', false);
      if (!ping(state, serverIpAddresses[id].data).success) return commandResult(state, line, `${serverName(id)} không trả lời SSH.`);
      state.sshSession = id;
      return commandResult(state, line, `Đã kết nối tới ${serverName(id).toLocaleLowerCase()}.`);
    }
    default: return commandResult(state, line, `${line.trim().split(/\s+/)[0] ?? ''}: chưa được mô phỏng trong bài này.`, false);
  }
}

export function prompt(state: State): string {
  if (state.sshSession) return `admin@${serverName(state.sshSession).toLocaleLowerCase()}:~$ `;
  return lessonDPrompt(state as DState);
}
export function isClosed(state: State): boolean { return state.ticket.status === 'closed'; }

function isExact(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every((key) => key in value);
}
export function isAction(value: unknown): value is Action {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  if (item.type === 'cut_feed' || item.type === 'restore_feed') return isExact(item, ['type']);
  if (item.type === 'reset_breaker') return isExact(item, ['type', 'pduId']) && parsePdu(String(item.pduId)) === item.pduId;
  return isLessonDAction(value);
}
function readyBeforeCut(state: State): { ready: boolean; reasons: string[] } {
  const reasons: string[] = [];
  let totalLoad = 0;
  for (const id of SERVER_IDS) {
    if (!isRunning(state, id)) {
      if (mustRunServers.includes(id)) reasons.push(`${serverName(id)} đang tắt`);
      continue;
    }
    totalLoad += serverLoadMa[id];
    const hasPduB = livePsuIds(state, id).some((cableId) => psuStatus(state, cableId).pduId === 'pdu-b');
    if (!hasPduB) reasons.push(`${serverName(id)} không có PSU nào có điện trên PDU B`);
  }
  if (totalLoad > LIMIT_MA) reasons.push(`tổng tải ${fmtMa(totalLoad)}, quá 12,8 A`);
  return { ready: reasons.length === 0, reasons };
}
function applyCut(state: State): Transition & { state: State; output: string } {
  if (state.feedCut) return fail(state, 'feed-already-cut', 'Nhánh A đang bị cắt.');
  const ready = readyBeforeCut(state);
  if (state.cutCount === 0) state.checkedBeforeCut = state.pduRead['pdu-a'] && state.pduRead['pdu-b'];
  state.readyByCut.push(ready.ready);
  state.readyReasonsByCut.push(ready.reasons);
  state.feedCut = true;
  state.cutCount += 1;
  state.duringVerified = false;
  state.duringObservedIps = [];
  state.lastCutDuring = false;
  return pass(state, 'Thợ điện đã cắt nhánh A.', [event('info', 'feed-cut', 'Thợ điện đã cắt nhánh A.')]);
}
function applyRestore(state: State): Transition & { state: State; output: string } {
  if (!state.feedCut) return fail(state, 'feed-not-cut', 'Nhánh A chưa bị cắt.');
  state.lastCutDuring = state.duringVerified;
  state.feedCut = false;
  return pass(state, 'Thợ điện đã đóng điện lại nhánh A.', [event('info', 'feed-restored', 'Thợ điện đã đóng điện lại nhánh A.')]);
}
function applyResetBreaker(state: State, pduId: PduId): Transition & { state: State; output: string } {
  if (!installed(state, pduId)) return fail(state, 'pdu-not-installed', 'PDU chưa được lắp trong rack.');
  if (!state.breakerTripped[pduId]) return fail(state, 'breaker-not-tripped', 'Aptomat của PDU này chưa nhảy.');
  state.breakerTripped[pduId] = false;
  return pass(state, `Đã đóng lại aptomat ${pduLabel(pduId)}.`, [event('info', 'breaker-reset', `Đã đóng lại aptomat ${pduLabel(pduId)}.`)]);
}
function applyLessonDPowerAction(state: State, action: DAction): Transition & { state: State; output: string } {
  const result = applyLessonD(state as DState, action);
  return { ...result, state: result.state as State, output: result.output ?? '' };
}
function powerCableId(state: State, first: string, second?: string): string | undefined {
  if (state.cables[first]?.kind === 'psu') return first;
  if (second && state.cables[second]?.kind === 'psu') return second;
  const endpoint = second ? first : undefined;
  if (endpoint) return Object.values(state.cables).find((cable) => cable.endpointId === endpoint)?.id;
  return undefined;
}
function connectPsu(state: State, first: string, second: string): Transition & { state: State; output: string } | undefined {
  const cableId = powerCableId(state, first, second);
  if (!cableId || state.cables[cableId]?.kind !== 'psu') return undefined;
  const result = applyLessonDPowerAction(state, { type: 'connect_cable', first, second });
  if (result.ok) delete result.state.loosePsus[cableId];
  return result;
}
function disconnectPsu(state: State, cableId: string): Transition & { state: State; output: string } | undefined {
  if (state.cables[cableId]?.kind !== 'psu') return undefined;
  const result = applyLessonDPowerAction(state, { type: 'disconnect_cable', cableId });
  if (result.ok) delete result.state.loosePsus[cableId];
  return result;
}
function applyPowerButton(state: State, action: { type: 'press_power' | 'power_off'; deviceId?: string }): Transition & { state: State; output: string } {
  const id = (action.deviceId ?? 'srv-app02') as ServerId;
  if (!isServer(id)) return fail(state, 'unknown-server', 'Không có máy đó.');
  if (!serverFullyMounted(state, id)) return fail(state, 'not-mounted', `${serverName(id)} chưa được lắp hoàn chỉnh trong rack.`);
  if (action.type === 'power_off') {
    if (!isRunning(state, id)) return fail(state, 'server-already-off', `${serverName(id)} đã tắt.`);
    setRunning(state, id, false);
    if (mustRunServers.includes(id)) addIncident(state, 'server-powered-off', `${serverName(id)} đã bị tắt bằng nút nguồn.`, id);
    return pass(state, `Đã tắt nguồn ${serverName(id)}.`, [event('info', 'server-powered-off', `${serverName(id)} đã tắt.`)]);
  }
  if (isRunning(state, id)) return fail(state, 'server-already-on', `${serverName(id)} đang chạy, không bật lại được.`);
  if (!serverHasPower(state, id)) return fail(state, 'no-live-psu', `${serverName(id)} cần ít nhất một PSU có điện trước khi bật.`);
  setRunning(state, id, true);
  return pass(state, `Đã bật nguồn ${serverName(id)}.`, [event('info', 'server-powered-on', `${serverName(id)} đã bật.`)]);
}
function applyInternal(state: State, action: Action): Transition & { state: State; output: string } {
  if (action.type === 'cut_feed') return applyCut(state);
  if (action.type === 'restore_feed') return applyRestore(state);
  if (action.type === 'reset_breaker') return applyResetBreaker(state, action.pduId);
  if (action.type === 'press_power' || action.type === 'power_off') return applyPowerButton(state, action as { type: 'press_power' | 'power_off'; deviceId?: string });
  if (action.type === 'connect_cable') {
    const result = connectPsu(state, action.first, action.second);
    if (result) return result;
  }
  if (action.type === 'disconnect_cable') {
    const result = disconnectPsu(state, action.cableId);
    if (result) return result;
  }
  if (action.type === 'open_crash_cart' || action.type === 'set_bmc_ip' || action.type === 'select_cable_label' || action.type === 'select_server_label') {
    return fail(state, 'not-used-in-lesson-g', 'Thao tác này không dùng trong bài G.');
  }
  if (action.type === 'close_ticket') {
    if (!action.notes.trim()) return fail(state, 'notes-required', 'Ghi chú không được để trống.');
    state.ticket = { status: 'closed', notes: action.notes.trim() };
    return pass(state, 'Đã đóng phiếu.', [event('info', 'ticket-closed', 'Đã đóng phiếu.')]);
  }
  if (action.type === 'command') return executeCommand(state, action.line);
  const result = applyLessonD(state as DState, action as DAction);
  return { ...result, state: result.state as State, output: result.output ?? '' };
}
function addConnectivityIncidents(state: State, before: Record<string, boolean>, after: Record<string, boolean>): void {
  for (const record of connectionRecords) {
    if (!before[record.ip] || after[record.ip]) continue;
    const owner = cableOwner(record.cableId);
    if (!owner) continue;
    const stillPoweredForAddress = record.port === 'BMC' ? serverHasPower(state, owner) : isRunning(state, owner);
    if (stillPoweredForAddress) addIncident(state, 'connectivity-outage', `${record.server} (${record.ip}) mất liên lạc.`, record.ip);
  }
}
function reachability(state: State): Record<string, boolean> {
  return Object.fromEntries(connectionRecords.map((record) => [record.ip, ping(state, record.ip).success]));
}
function resetObservationsForChange(state: State, preserveDuring = false): void {
  state.changeRevision += 1;
  if (!preserveDuring) {
    state.duringVerified = false;
    state.duringObservedIps = [];
  }
  state.finalObservedIps = [];
  state.finalRevision = -1;
  state.observedPduRevision = { 'pdu-a': -1, 'pdu-b': -1 };
}

/** Lesson D switches some machines off by its own rules; in this lesson only settle() decides who loses power. */
function keepRunningFlags(before: State, after: State): void {
  for (const id of SERVER_IDS) if (isRunning(before, id) && !isRunning(after, id)) setRunning(after, id, true);
}

function actionConsequences(before: State, after: State): string[] {
  const messages: string[] = [];
  const lost = SERVER_IDS.filter((id) => isRunning(before, id) && !isRunning(after, id)
    && after.incidents.some((incident) => incident.code === 'power-lost' && incident.targetId === id));
  if (lost.length) messages.push(`${lost.map(serverName).join(', ')} mất hết nguồn và tắt.`);
  for (const pduId of PDU_IDS) {
    if (!before.breakerTripped[pduId] && after.breakerTripped[pduId]) messages.push(`Aptomat ${pduLabel(pduId)} nhảy.`);
  }
  return messages;
}

function operationalSnapshot(state: State): string {
  return JSON.stringify({
    feedCut: state.feedCut,
    breakerTripped: state.breakerTripped,
    loosePsus: state.loosePsus,
    cables: Object.fromEntries(Object.entries(state.cables).map(([id, cable]) => [id, cable.connectedTo])),
    ports: Object.fromEntries(Object.entries(state.ports).map(([id, port]) => [id, port.connectedTo])),
    outlets: Object.fromEntries(Object.entries(state.outlets).map(([id, outlet]) => [id, outlet.connectedTo])),
    mounts: state.mounts,
    fixtures: state.fixtures,
    rails: state.rails,
    serverPosition: state.serverPosition,
    mounted: state.mounted,
    ears: state.ears,
    poweredOn: state.poweredOn,
    dataIp: state.dataIp,
    rack: state.rack,
    devices: Object.fromEntries(SERVER_IDS.map((id) => [id, { powered: state.devices[id]?.powered, startU: state.devices[id]?.startU }])),
  });
}

export function apply(state: State, action: Action): Transition & { state: State } {
  if (!isAction(action)) return fail(state, 'invalid-action', 'Thao tác không hợp lệ.');
  if (state.ticket.status === 'closed') return fail(state, 'ticket-closed', 'Phiếu đã đóng. Hãy làm lại từ đầu.');
  const before = clone(state);
  const next = clone(state);
  const beforeReach = reachability(next);
  const beforeOperational = operationalSnapshot(next);
  const result = applyInternal(next, action);
  if (!result.ok) return { ...result, state };
  const working = result.state;
  if (action.type !== 'press_power' && action.type !== 'power_off' && action.type !== 'command') keepRunningFlags(before, working);
  cleanLegacyIncidents(working);
  settle(working);
  addConnectivityIncidents(working, beforeReach, reachability(working));
  const changed = operationalSnapshot(working) !== beforeOperational;
  if (changed) resetObservationsForChange(working, action.type === 'restore_feed');
  const consequences = actionConsequences(before, working);
  if (consequences.length) {
    result.output = [result.output, ...consequences].filter(Boolean).join(' ');
    // The shell shows the last event, so the learner must read the consequences there too.
    result.events = [...result.events, event('warning', 'power-consequence', result.output)];
  }
  return { ...result, state: working };
}

export function runCommand(state: State, line: string): GCommandResult {
  const action: Action = { type: 'command', line };
  const result = apply(state, action);
  return { ...result, output: result.output ?? '', prompt: prompt(result.state), ...(result.ok ? { action } : {}) };
}

const NOTE_NAMES: Array<[string, RegExp]> = [
  ['DB01', /(?:^|[^a-z0-9])(?:srv[- ]?)?db[- ]?01(?![a-z0-9])/],
  ['WEB02', /(?:^|[^a-z0-9])(?:srv[- ]?)?web[- ]?02(?![a-z0-9])/],
  ['BACKUP01', /(?:^|[^a-z0-9])(?:srv[- ]?)?(?:backup|bak)[- ]?01(?![a-z0-9])/],
];
function missingNoteNames(notes: string): string[] {
  const normalized = notes.normalize('NFC').toLocaleLowerCase();
  return NOTE_NAMES.filter(([, pattern]) => !pattern.test(normalized)).map(([name]) => name);
}
/** What the final check still lacks since the last change, as terminal commands. */
function missingFinalCommands(state: State): string[] {
  return [
    ...(state.finalRevision === state.changeRevision && allAddressesReachable(state) ? [] : ['nms']),
    ...PDU_IDS.filter((pduId) => state.observedPduRevision[pduId] !== state.changeRevision).map((pduId) => pduId === 'pdu-a' ? 'pdu a' : 'pdu b'),
  ];
}
function recordsReasons(state: State): string[] {
  const reasons: string[] = [];
  for (const row of powerRecords) {
    const cable = state.cables[row.cableId];
    const status = psuStatus(state, row.cableId);
    if (!cable?.connectedTo) reasons.push(`${row.server} PSU${row.psu} đang rút, đúng là PDU ${row.pduId === 'pdu-a' ? 'A' : 'B'} ổ ${row.outletNumber}.`);
    else if (cable.connectedTo !== row.outletId) {
      const target = state.outlets[cable.connectedTo];
      reasons.push(`${row.server} PSU${row.psu} đang ở PDU ${target?.deviceId === 'pdu-a' ? 'A' : target?.deviceId === 'pdu-b' ? 'B' : '?'} ổ ${target?.index ?? '?'}, đúng là PDU ${row.pduId === 'pdu-a' ? 'A' : 'B'} ổ ${row.outletNumber}.`);
    } else if (!status.live) reasons.push(`${row.server} PSU${row.psu} đúng ổ nhưng không có điện.`);
  }
  return reasons;
}
function duringReasons(state: State): string[] {
  const missing = mustRunServers.map((id) => serverIpAddresses[id].data).filter((ip) => !state.duringObservedIps.includes(ip) || !ping(state, ip).success);
  return missing.length ? [`Chưa thấy đủ sáu địa chỉ thông trong lúc cắt: ${missing.join(', ')}.`] : ['Cần kiểm tra đủ sáu địa chỉ dữ liệu sau thay đổi cuối trong lúc cắt.'];
}
function criteria(state: State): Criterion[] {
  const checked = state.cutCount === 0 ? state.pduRead['pdu-a'] && state.pduRead['pdu-b'] : state.checkedBeforeCut;
  const ready = state.cutCount > 0 && state.readyByCut.every(Boolean);
  const load = state.cutCount > 0 && state.peakLoadMa <= LIMIT_MA;
  const during = state.cutCount > 0 && (state.feedCut ? state.duringVerified : state.lastCutDuring);
  const done = state.cutCount > 0 && !state.feedCut;
  const recordFailures = recordsReasons(state);
  const records = recordFailures.length === 0;
  const runningFailures = SERVER_IDS.filter((id) => !isRunning(state, id)).map((id) => `${serverName(id)} đang tắt.`)
    .concat(connectionRecords.filter((row) => !ping(state, row.ip).success).map((row) => `${row.ip} chưa thông.`));
  const running = runningFailures.length === 0;
  const finalMissingPdus = PDU_IDS.filter((pduId) => state.observedPduRevision[pduId] !== state.changeRevision);
  const finalMissingIps = connectionRecords.filter((record) => !state.finalObservedIps.includes(record.ip) || !ping(state, record.ip).success).map((record) => record.ip);
  const final = done && missingFinalCommands(state).length === 0;
  const safety = state.incidents.length === 0;
  const missingNames = missingNoteNames(state.ticket.notes);
  const note = state.ticket.status === 'closed' && missingNames.length === 0;
  const readyReasons = state.cutCount === 0 ? ['Chưa cắt nhánh A lần nào.'] : state.readyByCut.every(Boolean) ? ['Lần cắt nào rack cũng đã sẵn sàng.'] : state.readyReasonsByCut.flatMap((reasons, index) => reasons.map((reason) => `Lần cắt ${index + 1}: ${reason}.`));
  const loadReasons = state.cutCount === 0 ? ['Chưa cắt nhánh A lần nào.'] : state.peakLoadMa > LIMIT_MA ? [`PDU B từng gánh ${fmtMa(state.peakLoadMa)} trong lúc nhánh A bị cắt, quá 12,8 A.`] : [`Đỉnh tải PDU B là ${fmtMa(state.peakLoadMa)}.`];
  const finalReasons = state.cutCount === 0 ? ['Chưa cắt nhánh A lần nào.'] : final ? ['Đã kiểm tra 12 địa chỉ và đọc cả hai PDU sau thay đổi cuối.'] : [
    ...(finalMissingIps.length ? [`Chưa thấy đủ 12 địa chỉ thông sau thay đổi cuối: ${finalMissingIps.join(', ')}.`] : []),
    ...finalMissingPdus.map((pduId) => `Chưa đọc lại ${pduId === 'pdu-a' ? 'pdu a' : 'pdu b'} sau thay đổi cuối.`),
  ];
  return [
    { id: 'checked', label: 'Đọc tải trước khi cắt', passed: checked, reasons: checked ? ['Đã đọc được cả PDU A và PDU B trước lần cắt đầu tiên.'] : ['Cần đọc được cả pdu a và pdu b trước lần cắt đầu tiên.'] },
    { id: 'ready', label: 'Sẵn sàng khi cắt', passed: ready, reasons: readyReasons },
    { id: 'load', label: 'Tải trong lúc cắt', passed: load, reasons: loadReasons },
    { id: 'during', label: 'Kiểm tra trong lúc cắt', passed: during, reasons: during ? ['Đã kiểm tra đủ sáu địa chỉ dữ liệu sau thay đổi cuối trong lúc cắt.'] : state.cutCount === 0 ? ['Chưa cắt nhánh A lần nào.'] : duringReasons(state) },
    { id: 'done', label: 'Đã đóng nhánh A', passed: done, reasons: done ? ['Nhánh A đã được cắt rồi đóng lại.'] : state.cutCount === 0 ? ['Chưa cắt nhánh A lần nào.'] : ['Nhánh A vẫn đang cắt.'] },
    { id: 'records', label: 'Đủ hai nhánh nguồn', passed: records, reasons: records ? ['Mười bốn dây nguồn đúng ổ và cả mười bốn PSU có điện.'] : recordFailures },
    { id: 'running', label: 'Máy và địa chỉ hoạt động', passed: running, reasons: running ? ['Cả bảy máy đang chạy và 12 địa chỉ đều thông.'] : runningFailures },
    { id: 'final', label: 'Kiểm tra lần cuối', passed: final, reasons: finalReasons },
    { id: 'safety', label: 'Không có sự cố', passed: safety, reasons: safety ? ['Không ghi nhận sự cố.'] : state.incidents.map((incident: Incident) => incident.message) },
    { id: 'note', label: 'Ghi chú phiếu', passed: note, reasons: note ? ['Ghi chú đã nhắc DB01, WEB02 và BACKUP01.'] : state.ticket.status !== 'closed' ? ['Chưa đóng phiếu.'] : [`Thiếu tên trong ghi chú: ${missingNames.join(', ')}.`] },
  ];
}
export function evaluate(state: State): GEvaluation {
  const items = criteria(state);
  return { passed: state.ticket.status === 'closed' && items.every((item) => item.passed), criteria: items };
}

type PowerRow = typeof powerRecords[number];
const HINT_FIRST = ['db01-psu2', 'srv-web02-psu2'];

function pullStep(row: PowerRow): string {
  return `Chọn ${row.server} trong Mặt sau, bấm dây PSU${row.psu}, bấm Rút dây`;
}
function runningLoad(state: State): number {
  return SERVER_IDS.filter((id) => isRunning(state, id)).reduce((sum, id) => sum + serverLoadMa[id], 0);
}
/** Pulling this cable leaves the machine as it is: it is off, the cable carries nothing, or the other PSU is live. */
function safeToPull(state: State, row: PowerRow): boolean {
  const live = livePsuIds(state, row.deviceId as ServerId);
  return !isRunning(state, row.deviceId) || !live.includes(row.cableId) || live.length > 1;
}
/** The next power cable to put right: one already pulled first, then the two planted faults, then the record order. */
function nextWrongCable(state: State): PowerRow | undefined {
  const wrong = powerRecords.filter((row) => state.cables[row.cableId]?.connectedTo !== row.outletId || state.loosePsus[row.cableId]);
  const rank = (row: PowerRow): number => {
    if (!state.cables[row.cableId]?.connectedTo) return 0;
    const planted = HINT_FIRST.indexOf(row.cableId);
    return (safeToPull(state, row) ? 0 : 10) + (planted >= 0 ? planted + 1 : 5);
  };
  return [...wrong].sort((a, b) => rank(a) - rank(b))[0];
}

function cableHint(state: State, row: PowerRow): string[] {
  const right = pduLabel(row.pduId);
  const target = state.outlets[state.cables[row.cableId]?.connectedTo ?? ''];
  const occupantId = state.outlets[row.outletId]?.connectedTo;
  const occupant = occupantId && occupantId !== row.cableId ? powerRecords.find((item) => item.cableId === occupantId) : undefined;
  if (occupant) return [
    'Có dây nguồn chưa đúng hồ sơ.',
    `So hai dây nguồn của ${row.server} với tab Hồ sơ.`,
    `${right} ổ ${row.outletNumber} là của ${row.server} PSU${row.psu} nhưng đang bị dây PSU${occupant.psu} của ${occupant.server} chiếm. ${pullStep(occupant)} trước.`,
  ];
  if (!target) return [
    'Còn một dây nguồn chưa về chỗ.',
    `PSU${row.psu} của ${row.server} đang rút.`,
    `Đang cầm dây thì bấm ${right} rồi bấm ổ ${row.outletNumber}. Lỡ bỏ chọn thì chọn ${row.server} trong Mặt sau và bấm chân PSU${row.psu} trước.`,
  ];
  if (target.id === row.outletId) return [
    'Có máy đang sống nhờ một nguồn.',
    'Gõ ipmi cho từng máy có BMC, hoặc xem đèn PSU ở Mặt sau từng máy. Dây đúng ổ mà PSU không có điện thì nhìn đầu cắm phía máy.',
    `Đầu cắm PSU${row.psu} phía ${row.server} bị lỏng. ${pullStep(row)}, rồi bấm ${right} và cắm lại ổ ${row.outletNumber}.`,
  ];
  const samePdu = powerRecords.filter((item) => item.deviceId === row.deviceId)
    .every((item) => state.outlets[state.cables[item.cableId]?.connectedTo ?? '']?.deviceId === target.deviceId);
  const step = `Dây PSU${row.psu} của ${row.server} đang ở ${pduLabel(target.deviceId)} ổ ${target.index}. ${pullStep(row)}, rồi bấm ${right} và bấm ổ ${row.outletNumber}.`;
  if (samePdu) return [
    'Hai đèn nguồn đều xanh chưa chắc là hai nhánh.',
    'So pdu a và pdu b với tab Hồ sơ: ổ nào có dòng mà chưa đặt tên, ổ nào có tên mà 0,0 A?',
    step,
  ];
  return ['Có dây nguồn chưa đúng hồ sơ.', `So hai dây nguồn của ${row.server} với tab Hồ sơ.`, step];
}

/** Equipment that was taken out during the lesson and has to go back before anything else makes sense. */
function missingEquipmentHint(state: State): string[] | undefined {
  const pdu = PDU_IDS.find((id) => !installed(state, id));
  if (pdu) return ['Có thiết bị chưa về chỗ trong rack.', `${pduLabel(pdu)} chưa được lắp hoàn chỉnh.`, `Lắp ${pduLabel(pdu)} lại vào rack, siết đủ hai vít trên và dưới, rồi cắm lại các dây nguồn theo tab Hồ sơ.`];
  const sw = (['sw-core', 'sw-mgmt'] as const).find((id) => !fixtureReady(state, id));
  if (sw) return ['Có thiết bị chưa về chỗ trong rack.', `${sw.toUpperCase()} chưa được lắp hoàn chỉnh.`, `Lắp ${sw.toUpperCase()} lại vào rack, siết đủ hai vít, rồi cắm lại các dây mạng.`];
  const server = SERVER_IDS.find((id) => !serverFullyMounted(state, id));
  if (server) return ['Có thiết bị chưa về chỗ trong rack.', `${serverName(server)} chưa được lắp hoàn chỉnh.`, `Lắp ${serverName(server)} lại vào rack, đẩy hết ray và khóa hai tai, rồi cắm lại dây và bật máy.`];
  return undefined;
}

function powerOnStep(state: State, id: ServerId): string {
  const bmc = serverIpAddresses[id].bmc;
  if (bmc && ping(state, bmc).success) return `Gõ ipmi ${serverName(id).replace('SRV-', '').toLocaleLowerCase()} power on, hoặc bấm Trước rồi bấm NÚT NGUỒN của ${serverName(id)}.`;
  return `${serverName(id)} không bật từ xa được: bấm Trước rồi bấm NÚT NGUỒN của máy, hoặc mở tab Cổng & ổ cắm và bấm Nút nguồn cạnh tên ${serverName(id)}.`;
}
function serverDownHint(state: State, id: ServerId): string[] {
  const name = serverName(id);
  if (serverHasPower(state, id)) return ['Có máy phải chạy đang tắt.', `${name} đang tắt. Có điện lại thì máy cũng không tự chạy.`, powerOnStep(state, id)];
  // During the cut only the cable that belongs on PDU B can bring the machine back.
  const rows = powerRecords.filter((row) => row.deviceId === id);
  const row = rows.find((item) => pduStatus(state, item.pduId as PduId).live) ?? rows[0];
  return [
    'Có máy phải chạy đang tắt.',
    `${name} không có PSU nào có điện. Xem hai dây nguồn của máy đang đi về đâu.`,
    `${cableHint(state, row)[2]} Có điện rồi thì bật máy bằng NÚT NGUỒN ở mặt Trước.`,
  ];
}

/** Three hints, from a direction to the exact step, for the first thing that is still open. */
export function hints(state: State): string[] {
  if (state.ticket.status === 'closed') return ['Phiếu đã đóng.', 'Xem bảng kết quả: mục nào chưa đạt có ghi rõ thiếu gì.', 'Muốn làm lại thì bấm Làm lại từ đầu.'];
  const load = runningLoad(state);
  const tripped = PDU_IDS.find((pduId) => state.breakerTripped[pduId]);
  if (tripped && installed(state, tripped)) {
    const name = pduLabel(tripped);
    return [
      'Một thanh nguồn vừa ngắt. Khôi phục nó trước, rồi mới tới các máy.',
      `Aptomat ${name} nhảy vì quá tải. ${state.feedCut ? 'Đóng lại được ngay, nhưng bật lại đủ mọi máy thì sẽ nhảy lần nữa.' : 'Đóng lại được ngay, sau đó bật lại từng máy đang tắt.'}`,
      `Bấm ${name} trên thanh camera, rồi bấm Đóng lại aptomat ${name}. Máy không tự chạy lại, phải bật từng máy.${state.feedCut ? ' Để SRV-BACKUP01 tắt cho tới khi nhánh A có điện.' : ''}`,
    ];
  }
  if (state.feedCut && isRunning(state, 'srv-bak01') && load > LIMIT_MA) return [
    'Nhánh B đang gánh nhiều hơn mức cho phép.',
    'Đọc pdu b và so với ngưỡng 12,8 A. Phiếu cho phép tắt máy nào?',
    'Tắt SRV-BACKUP01: gõ ipmi backup01 power soft.',
  ];
  const equipment = missingEquipmentHint(state);
  if (equipment) return equipment;
  const down = mustRunServers.find((id) => !isRunning(state, id));
  if (down) return serverDownHint(state, down);
  if (state.cutCount === 0 && !(state.pduRead['pdu-a'] && state.pduRead['pdu-b'])) {
    const missing = state.pduRead['pdu-a'] ? 'pdu b' : state.pduRead['pdu-b'] ? 'pdu a' : 'pdu a rồi pdu b';
    return [
      'Trước khi cắt một nhánh, xem mỗi nhánh đang gánh bao nhiêu.',
      'Terminal đọc được tải từng PDU. Tab Hồ sơ cho biết ổ nào của máy nào.',
      `Mở Terminal, gõ ${missing}. Ghi lại tổng tải và những ổ khác với tab Hồ sơ.`,
    ];
  }
  if (!state.feedCut) {
    const wrong = nextWrongCable(state);
    if (wrong) return cableHint(state, wrong);
  }
  const dead = connectionRecords.find((record) => {
    const owner = cableOwner(record.cableId);
    return Boolean(owner && !ping(state, record.ip).success && (record.port === 'BMC' ? serverHasPower(state, owner) : isRunning(state, owner)));
  });
  if (dead) return [
    'Có máy đang chạy nhưng mất liên lạc.',
    'Gõ nms để biết địa chỉ nào, rồi xem dây mạng của máy đó.',
    `Cắm ${dead.port} của ${dead.server} vào ${dead.port === 'BMC' ? 'SW-MGMT' : 'SW-CORE'} cổng ${dead.portNumber}.`,
  ];
  if (state.feedCut) {
    if (!state.duringVerified) return [
      'Nhánh A đang cắt. Xem có máy nào bị ảnh hưởng không.',
      'Cần thấy sáu máy phải chạy vẫn thông. SRV-BACKUP01 tắt là đúng kế hoạch.',
      'Mở Terminal, gõ nms và xem sáu dòng NIC1 của các máy phải chạy.',
    ];
    return ['Trong lúc cắt mọi thứ đã ổn.', 'Thợ điện làm xong thì cho đóng điện lại nhánh A.', 'Mở tab Thợ điện, bấm Cho đóng lại nhánh A.'];
  }
  if (state.cutCount === 0) {
    if (load > LIMIT_MA) return [
      'Đủ hai nguồn rồi, nhưng một nhánh có gánh nổi tất cả không?',
      'Cộng tổng tải của pdu a và pdu b rồi so với 12,8 A. Xem phiếu cho phép tắt máy nào.',
      `Tổng tải là ${fmtMa(load)}, quá 12,8 A. Tắt SRV-BACKUP01: gõ ssh backup01 rồi sudo shutdown -h now, hoặc ipmi backup01 power soft.`,
    ];
    return ['Rack đã sẵn sàng cho thợ điện.', 'Nhánh B gánh được mọi máy đang chạy.', 'Mở tab Thợ điện, bấm Cho cắt nhánh A rồi xác nhận.'];
  }
  if (!state.lastCutDuring) return [
    'Lần cắt vừa rồi chưa kiểm tra đủ các máy.',
    'Trong lúc nhánh A bị cắt phải thấy sáu máy phải chạy vẫn thông. Cần cắt lại một lần để kiểm tra.',
    load > LIMIT_MA
      ? 'Tắt SRV-BACKUP01 trước: gõ ipmi backup01 power soft.'
      : 'Mở tab Thợ điện, bấm Cho cắt nhánh A rồi xác nhận. Trong lúc cắt, gõ nms ở Terminal.',
  ];
  if (!isRunning(state, 'srv-bak01')) return ['Rack chưa về như lúc đầu.', 'Nhánh A đã có điện lại, còn một máy đang tắt.', powerOnStep(state, 'srv-bak01')];
  const missing = missingFinalCommands(state);
  if (missing.length) return [
    'Trước khi bàn giao, kiểm tra lại một lượt.',
    'Sau thay đổi cuối cần thấy đủ 12 địa chỉ và đọc lại tải hai PDU.',
    `Mở Terminal, gõ ${missing.join(', ')}.`,
  ];
  return ['Còn bước bàn giao.', 'Ghi vào phiếu đã sửa gì ở máy nào và đã tắt máy nào trong lúc bảo trì.', 'Mở tab Phiếu, ghi rõ DB01, WEB02 và BACKUP01, rồi bấm Đóng ticket.'];
}

export function replayProgress(input: unknown): { state: State; valid: boolean } {
  const initial = createState();
  if (!input || typeof input !== 'object') return { state: initial, valid: false };
  const candidate = input as { version?: unknown; actions?: unknown };
  if (candidate.version !== 1 || !Array.isArray(candidate.actions) || !candidate.actions.every(isAction)) return { state: initial, valid: false };
  let state = initial;
  for (const action of candidate.actions as Action[]) {
    const result = apply(state, action);
    if (!result.ok) return { state: createState(), valid: false };
    state = result.state;
  }
  return { state, valid: true };
}
