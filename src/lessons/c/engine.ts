import { cables as scenarioCables, devices as scenarioDevices, outlets as scenarioOutlets, ports as scenarioPorts, serverIpAddresses } from './scenario';
import { RACK_HEIGHT_U } from './types';
import type {
  Action,
  Cable,
  CommandResult,
  Criterion,
  DeviceMount,
  Evaluation,
  FixtureId,
  FixtureMount,
  FixtureSide,
  IpConfig,
  MovableDeviceId,
  Port,
  SimEvent,
  State,
  Transition,
} from './types';

export * from './types';
export { defaultScenario } from './scenario';

function clone<T>(value: T): T {
  return structuredClone(value);
}

function event(type: SimEvent['type'], code: string, message: string): SimEvent {
  return { type, code, message };
}

function fail(state: State, code: string, message: string, output = message): Transition {
  return { state, events: [event('error', code, message)], ok: false, output };
}

function pass(state: State, output = '', events: SimEvent[] = []): Transition {
  return { state, events, ok: true, output };
}

function freshIp(): IpConfig {
  return { persistent: false };
}

function addIncident(state: State, code: string, message: string, targetId?: string): void {
  if (!state.incidents.some((incident) => incident.code === code && incident.targetId === targetId)) {
    state.incidents.push({ code, message, ...(targetId ? { targetId } : {}) });
  }
}

const MOVABLE_DEVICE_IDS = ['srv-app02', 'srv-fs01', 'srv-db01', 'ups-01'] as const satisfies readonly MovableDeviceId[];
const FIXTURE_IDS = ['sw-core', 'sw-mgmt', 'pdu-a', 'pdu-b'] as const satisfies readonly FixtureId[];
const SWITCH_IDS = ['sw-core', 'sw-mgmt'] as const satisfies readonly FixtureId[];

function range(startU: number, height = 2): number[] {
  return Array.from({ length: height }, (_, index) => startU + index);
}

function isMovableDeviceId(value: unknown): value is MovableDeviceId {
  return typeof value === 'string' && (MOVABLE_DEVICE_IDS as readonly string[]).includes(value);
}

function isFixtureId(value: unknown): value is FixtureId {
  return typeof value === 'string' && (FIXTURE_IDS as readonly string[]).includes(value);
}

function isSwitchId(value: unknown): value is 'sw-core' | 'sw-mgmt' {
  return typeof value === 'string' && (SWITCH_IDS as readonly string[]).includes(value);
}

function fixtureName(state: State, deviceId: FixtureId): string {
  return state.devices[deviceId]?.name.split(' · ')[0] ?? deviceId;
}

function deviceName(state: State, deviceId: MovableDeviceId): string {
  return state.devices[deviceId]?.name.split(' · ')[0] ?? deviceId;
}

function restingPlace(deviceId: MovableDeviceId): string {
  return deviceId === 'srv-app02' ? 'lên xe đẩy' : 'về chỗ của nó trên giá';
}

function liftAloneMessage(state: State, deviceId: MovableDeviceId): string {
  const what = deviceId === 'srv-app02' ? '24 kg' : deviceName(state, deviceId);
  return `Nâng ${what} một mình rất dễ chấn thương hoặc làm rơi thiết bị.`;
}

function initialMountNuts(startU: number): Record<string, boolean> {
  const nuts: Record<string, boolean> = {};
  for (const post of ['front-left', 'front-right', 'rear-left', 'rear-right'] as const) {
    for (const hole of [1, 3] as const) nuts[`${post}:${startU}:${hole}`] = true;
  }
  for (const post of ['front-left', 'front-right'] as const) nuts[`${post}:${startU + 1}:2`] = true;
  return nuts;
}

// A 1U switch hangs from one screw per side, in hole 2 of the rear posts.
function initialSwitchNuts(u: number): Record<string, boolean> {
  return { [`rear-left:${u}:2`]: true, [`rear-right:${u}:2`]: true };
}

function occupies(state: State, startU: number, height = 2): boolean {
  return range(startU, height).some((u) => state.rack.occupants[u] !== undefined);
}

function initializeConnections(ports: Record<string, Port>, outletMap: State['outlets'], cableMap: Record<string, Cable>): void {
  for (const cable of Object.values(cableMap)) {
    if (!cable.connectedTo) continue;
    if (ports[cable.endpointId]) ports[cable.endpointId].connectedTo = cable.connectedTo;
    if (outletMap[cable.endpointId]) outletMap[cable.endpointId].connectedTo = cable.id;
    if (ports[cable.connectedTo]) ports[cable.connectedTo].connectedTo = cable.id;
    if (outletMap[cable.connectedTo]) outletMap[cable.connectedTo].connectedTo = cable.id;
  }
}

export function createState(): State {
  const ports = clone(scenarioPorts);
  const outlets = clone(scenarioOutlets);
  const cables = clone(scenarioCables);
  initializeConnections(ports, outlets, cables);
  return {
    rack: {
      heightU: RACK_HEIGHT_U,
      occupants: Object.fromEntries(Object.values(scenarioDevices).flatMap((device) => device.startU > 0 ? range(device.startU, device.heightU).map((u) => [u, device.id]) : [])),
    },
    devices: clone(scenarioDevices),
    ports,
    outlets,
    cables,
    nuts: {
      ...initialMountNuts(10),
      ...initialMountNuts(5),
      ...initialMountNuts(1),
      ...initialSwitchNuts(22),
      ...initialSwitchNuts(23),
    },
    mounts: {
      'srv-fs01': { position: 'rails-in', rails: { left: 10, right: 10 }, ears: { left: true, right: true } },
      'srv-db01': { position: 'rails-in', rails: { left: 5, right: 5 }, ears: { left: true, right: true } },
      'ups-01': { position: 'rails-in', rails: { left: 1, right: 1 }, ears: { left: true, right: true } },
    },
    fixtures: {
      'sw-core': { position: 'in', screws: { left: true, right: true } },
      'sw-mgmt': { position: 'in', screws: { left: true, right: true } },
      'pdu-a': { position: 'in', screws: { top: true, bottom: true } },
      'pdu-b': { position: 'in', screws: { top: true, bottom: true } },
    },
    rails: {},
    serverPosition: 'cart',
    mounted: false,
    helperPresent: false,
    ears: { left: false, right: false },
    poweredOn: false,
    console: 'laptop',
    crashCartOpen: false,
    bmcIp: freshIp(),
    dataIp: freshIp(),
    dataProfile: freshIp(),
    labels: {},
    incidents: [],
    ticket: { status: 'open', notes: '' },
  };
}

function isSwitchPort(port: Port | undefined): boolean {
  return Boolean(port && (port.deviceId === 'sw-core' || port.deviceId === 'sw-mgmt'));
}

function endpointKind(state: State, id: string): 'network' | 'bmc' | 'psu' | undefined {
  if (state.cables[id]) return state.cables[id].kind;
  if (state.ports[id]) return state.ports[id].kind;
  if (state.outlets[id]) return 'psu';
  return undefined;
}

function endpointOccupied(state: State, id: string): boolean {
  if (state.ports[id]?.connectedTo) return true;
  if (state.outlets[id]?.connectedTo) return true;
  if (state.cables[id]?.connectedTo) return true;
  return false;
}

function serverCable(state: State, id: string, deviceId: MovableDeviceId = 'srv-app02'): boolean {
  const cable = state.cables[id];
  const owner = cable ? deviceIdForCable(cable) : undefined;
  return owner === deviceId;
}

function cableForEndpoint(state: State, endpointId: string): Cable | undefined {
  return Object.values(state.cables).find((cable) => cable.endpointId === endpointId);
}

function clearConnection(state: State, cableId: string): void {
  const cable = state.cables[cableId];
  if (!cable?.connectedTo) return;
  const target = cable.connectedTo;
  const source = cable.endpointId;
  if (state.ports[source]?.connectedTo === target) state.ports[source].connectedTo = undefined;
  if (state.ports[target]?.connectedTo === cableId) state.ports[target].connectedTo = undefined;
  if (state.outlets[source]?.connectedTo === cableId) state.outlets[source].connectedTo = undefined;
  if (state.outlets[target]?.connectedTo === cableId) state.outlets[target].connectedTo = undefined;
  cable.connectedTo = undefined;
}

function compatibleCableAndTarget(cable: Cable, target: string, state: State): boolean {
  if (cable.kind === 'psu') return Boolean(state.outlets[target]);
  return Boolean(state.ports[target] && isSwitchPort(state.ports[target]) && (endpointKind(state, target) === 'network' || endpointKind(state, target) === 'bmc'));
}

function fixtureForEndpoint(state: State, endpointId: string): FixtureId | undefined {
  const port = state.ports[endpointId];
  const outlet = state.outlets[endpointId];
  const deviceId = port?.deviceId ?? outlet?.deviceId;
  return isFixtureId(deviceId) ? deviceId : undefined;
}

function connectableEndpointMounted(state: State, endpointId: string): boolean {
  const fixtureId = fixtureForEndpoint(state, endpointId);
  return !fixtureId || fixtureReadyForConnection(state, fixtureId);
}

function connectCable(state: State, first: string, second: string): Transition {
  const firstCable = state.cables[first] as Cable | undefined;
  const secondCable = state.cables[second] as Cable | undefined;
  const firstEndpointCable = cableForEndpoint(state, first);
  const secondEndpointCable = cableForEndpoint(state, second);
  let cable: Cable | undefined;
  let targetId: string;
  if (firstCable) {
    cable = firstCable;
    targetId = secondCable?.endpointId ?? second;
  } else if (secondCable) {
    cable = secondCable;
    targetId = first;
  } else if (firstEndpointCable) {
    cable = firstEndpointCable;
    targetId = second;
  } else if (secondEndpointCable) {
    cable = secondEndpointCable;
    targetId = first;
  } else {
    return fail(state, 'unknown-cable', 'Không tìm thấy dây cáp.');
  }
  if (!cable) return fail(state, 'unknown-cable', 'Không tìm thấy dây cáp.');
  if (!state.cables[cable.id]) return fail(state, 'unknown-cable', 'Không tìm thấy dây cáp.');
  const owner = deviceIdForCable(cable);
  if (owner && !serverIn(state, owner)) return fail(state, 'not-mounted', `${deviceName(state, owner)} chưa đẩy vào hết ray; hãy đặt ${deviceName(state, owner)} lên ray và trượt vào trước khi cắm dây.`);
  if (!connectableEndpointMounted(state, cable.endpointId) || !connectableEndpointMounted(state, targetId)) {
    const fixtureId = fixtureForEndpoint(state, cable.endpointId) ?? fixtureForEndpoint(state, targetId);
    const name = fixtureId ? fixtureName(state, fixtureId) : 'thiết bị';
    return fail(state, 'not-mounted', `${name} chưa ở trong rack với đủ vít; hãy lắp và vặn đủ hai vít trước khi cắm dây.`);
  }
  if (!compatibleCableAndTarget(cable, targetId, state)) {
    return fail(state, 'wrong-endpoint', owner
      ? `Không thể nối dây của ${deviceName(state, owner)} vào đây; hãy chọn đúng loại ổ hoặc cổng.`
      : 'Không thể nối hai đầu cáp này với nhau.');
  }
  if (cable.connectedTo || endpointOccupied(state, targetId)) {
    return fail(state, 'occupied', owner
      ? `Ổ hoặc cổng đang có dây; hãy rút dây đó trước khi nối ${deviceName(state, owner)}.`
      : 'Ổ hoặc cổng đang có dây; hãy rút dây đó trước.');
  }
  cable.connectedTo = targetId;
  if (state.ports[cable.endpointId]) state.ports[cable.endpointId].connectedTo = targetId;
  if (state.ports[targetId]) state.ports[targetId].connectedTo = cable.id;
  if (state.outlets[targetId]) state.outlets[targetId].connectedTo = cable.id;
  const targetName = state.ports[targetId]?.name ?? state.outlets[targetId]?.name ?? targetId;
  return pass(state, `Đã nối ${cable.name} → ${targetName}.`, [event('info', 'cable-connected', `Đã nối ${cable.name}.`) ]);
}

function deviceIdForCable(cable: Cable): MovableDeviceId | undefined {
  if (cable.endpointId.startsWith('fs01-') || cable.id.startsWith('fs01-')) return 'srv-fs01';
  if (cable.endpointId.startsWith('db01-') || cable.id.startsWith('db01-')) return 'srv-db01';
  if (cable.endpointId.startsWith('srv-app02-') || cable.id.startsWith('srv-app02-')) return 'srv-app02';
  return undefined;
}

function hasPowerFeedFor(state: State, deviceId: MovableDeviceId): boolean {
  return Object.values(state.cables).some((cable) => deviceIdForCable(cable) === deviceId && cable.kind === 'psu' && Boolean(cable.connectedTo));
}

function productionPower(deviceId: 'srv-fs01' | 'srv-db01', state: State): boolean {
  return hasPowerFeedFor(state, deviceId) && !mountOff(state, deviceId);
}

function hasPowerFeed(state: State): boolean {
  return hasPowerFeedFor(state, 'srv-app02');
}

function connectedPdus(state: State): string[] {
  return ['srv-app02-psu1', 'srv-app02-psu2']
    .map((id) => state.cables[id]?.connectedTo)
    .filter((id): id is string => Boolean(id))
    .map((id) => state.outlets[id]?.deviceId)
    .filter((id): id is string => Boolean(id));
}

function serverRunsWithPduFailure(state: State, failedPdu: 'pdu-a' | 'pdu-b'): boolean {
  if (!state.poweredOn || !hasPowerFeed(state)) return false;
  return connectedPdus(state).some((pdu) => pdu !== failedPdu);
}

function parseIpv4(value: string): string | null {
  const parts = value.split('.');
  if (parts.length !== 4 || parts.some((part) => !/^\d+$/.test(part))) return null;
  const numbers = parts.map(Number);
  if (numbers.some((part) => part < 0 || part > 255)) return null;
  return numbers.join('.');
}

function parseIp(value: string): { ip: string; prefix: number } | null {
  const match = value.match(/^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/);
  if (!match) return null;
  const ip = parseIpv4(match[1]);
  const prefix = Number(match[2]);
  if (!ip || prefix < 1 || prefix > 32) return null;
  return { ip, prefix };
}

function asIpv4Number(parts: number[]): number {
  return (((parts[0] << 24) >>> 0) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function sameSubnet(ip: string, other: string, prefix: number): boolean {
  if (prefix < 1 || prefix > 32) return false;
  const left = ip.split('.').map(Number);
  const right = other.split('.').map(Number);
  if (left.length !== 4 || right.length !== 4) return false;
  const mask = prefix === 32 ? 0xffffffff : (0xffffffff << (32 - prefix)) >>> 0;
  return (asIpv4Number(left) & mask) === (asIpv4Number(right) & mask);
}

function networkAddress(ip: string, prefix: number): string | undefined {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || prefix < 1 || prefix > 32) return undefined;
  const mask = prefix === 32 ? 0xffffffff : (0xffffffff << (32 - prefix)) >>> 0;
  const network = asIpv4Number(parts) & mask;
  return [network >>> 24, (network >>> 16) & 255, (network >>> 8) & 255, network & 255].join('.');
}

function subnetForVlan(vlan: number | undefined): string | undefined {
  if (vlan === 99) return '10.20.99.0';
  if (vlan === 30) return '10.20.30.0';
  return undefined;
}

function portForCable(state: State, cableId: string): Port | undefined {
  const target = state.cables[cableId]?.connectedTo;
  return target ? state.ports[target] : undefined;
}

function cableLinkUp(state: State, cableId: string): boolean {
  const cable = state.cables[cableId];
  const target = portForCable(state, cableId);
  if (!cable?.connectedTo || !target || target.shutdown) return false;
  const source = state.ports[cable.endpointId];
  return !source?.shutdown
    && connectableEndpointMounted(state, cable.endpointId)
    && connectableEndpointMounted(state, cable.connectedTo);
}

function configAddresses(state: State): string[] {
  return [
    ...Object.values(serverIpAddresses),
    '10.20.99.1',
    '10.20.30.1',
    state.bmcIp.ip,
    state.dataIp.ip,
  ].filter((ip): ip is string => Boolean(ip));
}

function isDuplicateForConfig(state: State, ip: string, owner: 'bmc' | 'data'): boolean {
  const known = [
    ...Object.values(serverIpAddresses),
    '10.20.99.1',
    '10.20.30.1',
    ...(owner === 'bmc' ? [state.dataIp.ip, state.dataProfile.ip] : [state.bmcIp.ip]),
  ].filter((value): value is string => Boolean(value));
  return known.includes(ip);
}

function isDuplicateOnNetwork(state: State, ip: string): boolean {
  const occurrences = configAddresses(state).filter((value) => value === ip).length;
  return occurrences > 1;
}

function recordDuplicateIfNeeded(state: State, ip: string, owner: 'bmc' | 'data'): void {
  if (isDuplicateForConfig(state, ip, owner)) addIncident(state, 'duplicate-ip', 'Phát hiện xung đột địa chỉ IP.', ip);
}

export function connectedTo(state: State, endpointId: string): string | undefined {
  if (state.cables[endpointId]) return state.cables[endpointId].connectedTo;
  return state.ports[endpointId]?.connectedTo ?? state.outlets[endpointId]?.connectedTo;
}

export function portConnection(state: State, portId: string): string | undefined {
  return state.ports[portId]?.connectedTo;
}

export function outletConnection(state: State, outletId: string): string | undefined {
  return state.outlets[outletId]?.connectedTo;
}

export function occupantAtU(state: State, u: number): string | undefined {
  return state.rack.occupants[u];
}

export function fixtureOf(state: State, deviceId: FixtureId): FixtureMount {
  return { position: state.fixtures[deviceId].position, screws: { ...state.fixtures[deviceId].screws } };
}

function fixtureScrewsIn(state: State, deviceId: FixtureId): boolean {
  const screws = state.fixtures[deviceId].screws;
  return Boolean(screws.top && screws.bottom || screws.left && screws.right);
}

function fixtureReadyForConnection(state: State, deviceId: FixtureId): boolean {
  return state.fixtures[deviceId].position === 'in' && fixtureScrewsIn(state, deviceId);
}

function switchSlotHasOverlap(state: State, u: number): boolean {
  if (state.rack.occupants[u] !== undefined) return true;
  const allRails = [state.rails, ...Object.values(state.mounts).map((mount) => mount.rails)];
  return allRails.some((rails) => Object.values(rails).some((railU) => railU !== undefined && range(railU, 2).includes(u)));
}

export function switchSlotAllowed(state: State, u: number): boolean {
  if (!Number.isInteger(u) || u < 1 || u > state.rack.heightU) return false;
  if (switchSlotHasOverlap(state, u)) return false;
  return state.nuts[nutKey('rear-left', u, 2)] === true && state.nuts[nutKey('rear-right', u, 2)] === true;
}

export function devicePowerState(state: State, deviceId: string): boolean {
  if (deviceId === 'srv-app02') return hasPowerFeed(state);
  if (deviceId === 'srv-fs01' || deviceId === 'srv-db01') return productionPower(deviceId, state);
  if (deviceId === 'ups-01') return false;
  if (isFixtureId(deviceId)) return state.fixtures[deviceId].position === 'in' && Boolean(state.devices[deviceId]?.powered);
  return state.devices[deviceId]?.powered ?? false;
}

export function linkStatus(state: State, endpointId: string): { up: boolean; vlan?: number; connectedTo?: string } {
  const port = state.ports[endpointId];
  const connected = connectedTo(state, endpointId);
  if (!port) return { up: Boolean(connected), connectedTo: connected };
  const peerCable = state.cables[connected ?? ''];
  const peerPort = peerCable ? state.ports[peerCable.endpointId] : undefined;
  const connectedPort = peerCable ? state.ports[peerCable.connectedTo ?? ''] : state.ports[connected ?? ''];
  const up = Boolean(connected) && !port.shutdown && !connectedPort?.shutdown && !peerPort?.shutdown;
  return { up, vlan: port.vlan, ...(connected ? { connectedTo: connected } : {}) };
}

function networkPortMatches(state: State, cableId: string, ip: string): boolean {
  const port = portForCable(state, cableId);
  const subnet = subnetForVlan(port?.vlan);
  return Boolean(port && subnet && port.vlan !== 20 && sameSubnet(ip, subnet, 24));
}

function serverUplinkWorks(state: State): boolean {
  const active = state.dataIp;
  const port = portForCable(state, 'srv-app02-nic1');
  const subnet = subnetForVlan(port?.vlan);
  return Boolean(
    state.poweredOn
      && cableLinkUp(state, 'srv-app02-nic1')
      && active.ip
      && active.prefix === 24
      && subnet
      && sameSubnet(active.ip, subnet, 24)
      && !isDuplicateOnNetwork(state, active.ip),
  );
}

function sourceCanReach(state: State, source: 'laptop' | 'server', targetSubnet: string, gateway: string | undefined): boolean {
  if (source === 'laptop') return Boolean(gateway && parseIpv4(gateway) && sameSubnet(gateway, targetSubnet, 24));
  if (!serverUplinkWorks(state)) return false;
  const active = state.dataIp;
  const sameLocalSubnet = Boolean(active.ip && sameSubnet(active.ip, targetSubnet, 24));
  const routedFromDataSubnet = Boolean(
    active.ip
      && sameSubnet(active.ip, '10.20.30.0', 24)
      && active.gateway === '10.20.30.1',
  );
  return sameLocalSubnet || routedFromDataSubnet;
}

function pingResult(success: boolean): { success: boolean; reason: string } {
  return success ? { success: true, reason: 'reachable' } : { success: false, reason: 'request timed out' };
}

export function ping(state: State, ip: string, from: 'laptop' | 'server' = 'laptop'): { success: boolean; reason: string } {
  const normalized = parseIpv4(ip);
  if (!normalized) return pingResult(false);

  if (normalized === '10.20.99.1' || normalized === '10.20.30.1') {
    const switchId = normalized === '10.20.99.1' ? 'sw-mgmt' : 'sw-core';
    if (state.fixtures[switchId].position !== 'in') return pingResult(false);
    if (from === 'laptop') return pingResult(true);
    return pingResult(sourceCanReach(state, 'server', normalized === '10.20.99.1' ? '10.20.99.0' : '10.20.30.0', normalized));
  }

  if (state.dataIp.ip === normalized) {
    if (from === 'server') return pingResult(Boolean(state.poweredOn && !isDuplicateOnNetwork(state, normalized)));
    const port = portForCable(state, 'srv-app02-nic1');
    const sameSubnetAsData = state.dataIp.prefix === 24 && sameSubnet(normalized, '10.20.30.0', 24);
    const sourceRoute = state.dataIp.gateway === '10.20.30.1';
    const success = state.poweredOn
      && !isDuplicateOnNetwork(state, normalized)
      && cableLinkUp(state, 'srv-app02-nic1')
      && port?.vlan === 30
      && sameSubnetAsData
      && sourceRoute
      && Boolean(state.dataIp.gateway && sameSubnet(normalized, state.dataIp.gateway, 24));
    return pingResult(success);
  }

  if (isDuplicateOnNetwork(state, normalized)) return pingResult(false);

  if (state.bmcIp.ip === normalized) {
    if (from === 'server') {
      const targetSubnet = state.bmcIp.prefix === 24 ? networkAddress(normalized, 24) : undefined;
      return pingResult(Boolean(targetSubnet && sourceCanReach(state, 'server', targetSubnet, state.bmcIp.gateway)));
    }
    const port = portForCable(state, 'srv-app02-bmc');
    const success = hasPowerFeed(state)
      && Boolean(state.bmcIp.gateway && sameSubnet(state.bmcIp.gateway, '10.20.99.0', 24))
      && cableLinkUp(state, 'srv-app02-bmc')
      && port?.vlan === 99
      && state.bmcIp.prefix === 24
      && sameSubnet(normalized, '10.20.99.0', 24)
      && state.bmcIp.gateway === '10.20.99.1'
      && sameSubnet(normalized, state.bmcIp.gateway, 24);
    return pingResult(success);
  }

  const production = Object.entries(serverIpAddresses).find(([, address]) => address === normalized);
  if (production) {
    const cableId = production[0] === 'srv-fs01' ? 'fs01-nic1' : 'db01-nic1';
    const success = devicePowerState(state, production[0])
      && cableLinkUp(state, cableId)
      && networkPortMatches(state, cableId, normalized)
      && sourceCanReach(state, from, '10.20.30.0', '10.20.30.1');
    return pingResult(success);
  }

  return pingResult(false);
}

function disconnectCable(state: State, cableId: string): Transition {
  const cable = state.cables[cableId];
  if (!cable) return fail(state, 'unknown-cable', 'Không tìm thấy dây cáp.');
  if (!cable.connectedTo) return fail(state, 'not-connected', 'Dây này chưa được cắm.');
  const owner = deviceIdForCable(cable);
  const productionOwner = owner === 'srv-fs01' || owner === 'srv-db01' ? owner : undefined;
  const wasPowered = productionOwner ? devicePowerState(state, productionOwner) : false;
  const wasNetworkUp = productionOwner && cable.kind !== 'psu' ? cableLinkUp(state, cableId) : false;
  clearConnection(state, cableId);
  if (owner === 'srv-app02' && !hasPowerFeed(state)) {
    state.poweredOn = false;
    state.dataIp = freshIp();
    state.console = 'laptop';
    state.crashCartOpen = false;
  }
  if (productionOwner) {
    const name = deviceName(state, productionOwner);
    if (cable.kind === 'psu' && wasPowered && !devicePowerState(state, productionOwner)) {
      addIncident(state, 'production-power-unplugged', `${name} mất toàn bộ nguồn.`, productionOwner);
    }
    if (cable.kind !== 'psu' && wasNetworkUp) {
      addIncident(state, 'production-network-unplugged', `${name} mất đường mạng.`, productionOwner);
    }
  }
  return pass(state, `Đã rút ${cable.name}.`, [event('warning', serverCable(state, cableId) ? 'cable-disconnected' : 'production-cable-unplugged', `Đã rút ${cable.name}.`) ]);
}

const RAIL_NUT_HOLES = [1, 3] as const;
const POSTS = ['front-left', 'front-right', 'rear-left', 'rear-right'] as const;

function nutKey(post: string, u: number, hole: number): string {
  return `${post}:${u}:${hole}`;
}

function isRackPost(value: unknown): value is typeof POSTS[number] {
  return typeof value === 'string' && (POSTS as readonly string[]).includes(value);
}

function mountPosition(state: State, deviceId: MovableDeviceId): State['serverPosition'] {
  return deviceId === 'srv-app02' ? state.serverPosition : state.mounts[deviceId].position;
}

function mountRails(state: State, deviceId: MovableDeviceId): State['rails'] {
  return deviceId === 'srv-app02' ? state.rails : state.mounts[deviceId].rails;
}

function mountEars(state: State, deviceId: MovableDeviceId): State['ears'] {
  return deviceId === 'srv-app02' ? state.ears : state.mounts[deviceId].ears;
}

function mountOff(state: State, deviceId: MovableDeviceId): boolean {
  return deviceId !== 'srv-app02' && Boolean(state.mounts[deviceId].off);
}

export function mountOf(state: State, deviceId: MovableDeviceId): DeviceMount {
  const mount = {
    position: mountPosition(state, deviceId),
    rails: { ...mountRails(state, deviceId) },
    ears: { ...mountEars(state, deviceId) },
  } satisfies DeviceMount;
  return mountOff(state, deviceId) ? { ...mount, off: true } : mount;
}

function heldDevice(state: State): MovableDeviceId | FixtureId | undefined {
  const server = MOVABLE_DEVICE_IDS.find((deviceId) => mountPosition(state, deviceId) === 'held');
  if (server) return server;
  return FIXTURE_IDS.find((deviceId) => state.fixtures[deviceId].position === 'held');
}

function serverOnRails(state: State, deviceId: MovableDeviceId = 'srv-app02'): boolean {
  const position = mountPosition(state, deviceId);
  return position === 'rails-out' || position === 'rails-in';
}

function serverIn(state: State, deviceId: MovableDeviceId = 'srv-app02'): boolean {
  return mountPosition(state, deviceId) === 'rails-in';
}

function setDevicePosition(state: State, deviceId: MovableDeviceId, position: State['serverPosition']): void {
  const device = state.devices[deviceId];
  const previousStartU = device.startU;
  const rails = mountRails(state, deviceId);
  const nextStartU = position === 'rails-out' || position === 'rails-in' ? (rails.left ?? rails.right) : undefined;
  if (previousStartU > 0 && previousStartU !== nextStartU) {
    for (const u of range(previousStartU, device.heightU)) {
      if (state.rack.occupants[u] === deviceId) delete state.rack.occupants[u];
    }
  }
  if (deviceId === 'srv-app02') {
    state.serverPosition = position;
    state.mounted = position === 'rails-in';
  } else {
    state.mounts[deviceId].position = position;
  }
  if (nextStartU !== undefined) {
    device.startU = nextStartU;
    for (const u of range(nextStartU, device.heightU)) state.rack.occupants[u] = deviceId;
  } else {
    device.startU = 0;
  }
}

function occupiedByDevice(state: State, u: number): boolean {
  const occupant = state.rack.occupants[u];
  // A device pulled out on its rails leaves the post holes reachable.
  return occupant !== undefined && (!isMovableDeviceId(occupant) || mountPosition(state, occupant) !== 'rails-out');
}

function canPlaceNutBesideUnscrewedSwitch(state: State, post: typeof POSTS[number], u: number, hole: number): boolean {
  if (hole !== 2 || !post.startsWith('rear-')) return false;
  const side = post.endsWith('left') ? 'left' : 'right';
  const deviceId = state.rack.occupants[u];
  return isSwitchId(deviceId)
    && state.fixtures[deviceId].position === 'in'
    && state.fixtures[deviceId].screws[side] === false;
}

function makeRoomStep(deviceId: string | undefined, name: string): string {
  return isFixtureId(deviceId) ? `hãy tháo ${name} khỏi rack trước` : `hãy kéo ${name} ra trước`;
}

function placeNut(state: State, post: typeof POSTS[number], u: number, hole: 1 | 2 | 3): Transition {
  if (!Number.isInteger(u) || u < 1 || u > state.rack.heightU || !Number.isInteger(hole) || hole < 1 || hole > 3) {
    return fail(state, 'invalid-nut-position', 'Vị trí cage nut không hợp lệ.');
  }
  const key = nutKey(post, u, hole);
  const occupant = state.rack.occupants[u];
  if (occupiedByDevice(state, u) && !canPlaceNutBesideUnscrewedSwitch(state, post, u, hole)) {
    const name = isMovableDeviceId(occupant) ? deviceName(state, occupant) : (occupant ? state.devices[occupant]?.name.split(' · ')[0] ?? occupant : 'thiết bị');
    return fail(state, 'occupied', `Không thể đặt cage nut: thiết bị ${name} đang che U${u}; ${makeRoomStep(occupant, name)}.`);
  }
  if (state.nuts[key]) return fail(state, 'duplicate-nut', 'Cage nut đã được đặt ở vị trí này.');
  state.nuts[key] = true;
  return pass(state, `Đã đặt cage nut tại ${post}, U${u}, lỗ ${hole}.`, [event('info', 'nut-placed', 'Đã đặt cage nut.')]);
}

function railDeviceAt(state: State, side: 'left' | 'right', u: number, except?: MovableDeviceId): MovableDeviceId | undefined {
  return MOVABLE_DEVICE_IDS.find((deviceId) => deviceId !== except && mountRails(state, deviceId)[side] === u);
}

function earDeviceAt(state: State, post: string, u: number, hole: number, except?: MovableDeviceId): MovableDeviceId | undefined {
  if (hole !== 2 || !post.startsWith('front-')) return undefined;
  const side = post.endsWith('left') ? 'left' : 'right';
  return MOVABLE_DEVICE_IDS.find((deviceId) => {
    if (deviceId === except) return false;
    const rails = mountRails(state, deviceId);
    return mountEars(state, deviceId)[side] && rails[side] !== undefined && rails[side]! + 1 === u;
  });
}

function removeNut(state: State, post: typeof POSTS[number], u: number, hole: 1 | 2 | 3): Transition {
  const key = nutKey(post, u, hole);
  if (!state.nuts[key]) return fail(state, 'missing-nut', `Không có cage nut tại ${post}, U${u}, lỗ ${hole}.`);
  const railDevice = RAIL_NUT_HOLES.includes(hole as 1 | 3) ? railDeviceAt(state, post.endsWith('left') ? 'left' : 'right', u) : undefined;
  const earDevice = earDeviceAt(state, post, u, hole);
  const fixtureDevice = hole === 2 && post.startsWith('rear-') && isSwitchId(state.rack.occupants[u])
    && state.fixtures[state.rack.occupants[u] as 'sw-core' | 'sw-mgmt'].screws[post.endsWith('left') ? 'left' : 'right']
    ? state.rack.occupants[u] as 'sw-core' | 'sw-mgmt'
    : undefined;
  if (railDevice || earDevice || fixtureDevice) {
    if (earDevice) return fail(state, 'nut-in-use', `Cage nut đang giữ vít tai ${deviceName(state, earDevice)}; hãy mở vít tai trước của ${deviceName(state, earDevice)}.`);
    if (fixtureDevice) return fail(state, 'nut-in-use', `Cage nut đang giữ vít ${fixtureName(state, fixtureDevice)}; hãy tháo vít trước của ${fixtureName(state, fixtureDevice)}.`);
    return fail(state, 'nut-in-use', `Cage nut đang giữ ray của ${deviceName(state, railDevice!)}; hãy tháo ray trước của ${deviceName(state, railDevice!)}.`);
  }
  delete state.nuts[key];
  return pass(state, `Đã tháo cage nut tại ${post}, U${u}, lỗ ${hole}.`, [event('info', 'nut-removed', 'Đã tháo cage nut.')]);
}

function railPosts(side: 'left' | 'right'): [typeof POSTS[number], typeof POSTS[number]] {
  return side === 'left' ? ['front-left', 'rear-left'] : ['front-right', 'rear-right'];
}

function attachRail(state: State, side: 'left' | 'right', u: number, deviceId: MovableDeviceId = 'srv-app02'): Transition {
  const name = deviceName(state, deviceId);
  if (serverOnRails(state, deviceId)) return fail(state, 'server-on-rails', `Không thể di chuyển ray của ${name} khi ${name} đang nằm trên ray; hãy nhấc ${name} khỏi ray trước.`);
  const rails = mountRails(state, deviceId);
  if (rails[side] !== undefined) return fail(state, 'rail-already-attached', `Ray phía này của ${name} đã được gắn; hãy tháo ray của ${name} trước.`);
  if (!Number.isInteger(u) || u < 1 || u + 1 > state.rack.heightU) return fail(state, 'outside-rack', `Vị trí ray của ${name} nằm ngoài rack.`);
  const overlappingRailDevice = MOVABLE_DEVICE_IDS.find((otherId) => otherId !== deviceId
    && (['left', 'right'] as const).some((otherSide) => {
      const otherU = mountRails(state, otherId)[otherSide];
      return otherU !== undefined && range(u).some((candidateU) => range(otherU).includes(candidateU));
    }));
  if (overlappingRailDevice) {
    const otherName = deviceName(state, overlappingRailDevice);
    return fail(state, 'overlap', `Không thể gắn ray cho ${name}: ray của ${otherName} chồng lên vùng U${u}–U${u + 1}; hãy tháo ray của ${otherName} trước.`);
  }
  const occupant = state.rack.occupants[u];
  if (occupies(state, u)) {
    const otherName = occupant && isMovableDeviceId(occupant) ? deviceName(state, occupant) : (occupant ? state.devices[occupant]?.name.split(' · ')[0] ?? occupant : 'thiết bị');
    return fail(state, 'overlap', `Không thể gắn ray cho ${name}: vị trí U${u} chồng lên ${otherName}; ${makeRoomStep(occupant, otherName)}.`);
  }
  const [front, rear] = railPosts(side);
  if (!RAIL_NUT_HOLES.every((hole) => state.nuts[nutKey(front, u, hole)] && state.nuts[nutKey(rear, u, hole)])) {
    return fail(state, 'missing-rail-nuts', `Vít không bắt được ray của ${name}: thiếu cage nut tại lỗ bắt ray.`);
  }
  rails[side] = u;
  return pass(state, `Đã gắn ray ${side === 'left' ? 'trái' : 'phải'} cho ${name} tại U${u}.`, [event('info', 'rail-attached', `Đã gắn ray cho ${name}.`)]);
}

function detachRail(state: State, side: 'left' | 'right', deviceId: MovableDeviceId = 'srv-app02'): Transition {
  const name = deviceName(state, deviceId);
  if (serverOnRails(state, deviceId)) return fail(state, 'server-on-rails', `Không thể tháo ray của ${name} khi ${name} đang nằm trên ray; hãy nhấc ${name} khỏi ray trước.`);
  const rails = mountRails(state, deviceId);
  if (rails[side] === undefined) return fail(state, 'rail-missing', `Ray phía này của ${name} chưa được gắn.`);
  delete rails[side];
  return pass(state, `Đã tháo ray ${side === 'left' ? 'trái' : 'phải'} của ${name}.`, [event('info', 'rail-detached', `Đã tháo ray của ${name}.`)]);
}

function callHelper(state: State): Transition {
  state.helperPresent = true;
  return pass(state, 'Đồng nghiệp đã tới hỗ trợ nâng server.', [event('info', 'helper-called', 'Đã gọi đồng nghiệp hỗ trợ.')]);
}

function liftServer(state: State, deviceId: MovableDeviceId = 'srv-app02'): Transition {
  const name = deviceName(state, deviceId);
  const held = heldDevice(state);
  if (held && held !== deviceId) {
    const heldName = isFixtureId(held) ? fixtureName(state, held) : deviceName(state, held);
    const place = isFixtureId(held) ? 'lên giá để thiết bị' : restingPlace(held);
    return fail(state, 'device-held', `Hãy đặt ${heldName} ${place} trước khi nâng ${name}.`);
  }
  if (mountPosition(state, deviceId) !== 'cart') return fail(state, 'wrong-position', `Chỉ có thể nâng ${name} khi ${name} đang ở ${deviceId === 'srv-app02' ? 'trên xe đẩy' : 'chỗ riêng trên giá'}.`);
  setDevicePosition(state, deviceId, 'held');
  if (!state.helperPresent) {
    const warning = liftAloneMessage(state, deviceId);
    addIncident(state, 'lifted-alone', warning, deviceId);
    return pass(state, `Đã nâng ${name} khỏi vị trí đặt. Cảnh báo: ${warning}`, [event('warning', 'lifted-alone', `Nâng ${name} một mình.`)]);
  }
  return pass(state, `Đã nâng ${name} khỏi vị trí đặt với đồng nghiệp hỗ trợ.`, [event('info', 'server-lifted', `Đã nâng ${name}.`)]);
}

function returnServer(state: State, deviceId: MovableDeviceId = 'srv-app02'): Transition {
  const name = deviceName(state, deviceId);
  if (mountPosition(state, deviceId) !== 'held') return fail(state, 'wrong-position', `${name} không đang được giữ để đặt lại lên vị trí riêng.`);
  setDevicePosition(state, deviceId, 'cart');
  return pass(state, `Đã đặt ${name} trở lại ${deviceId === 'srv-app02' ? 'xe đẩy' : 'chỗ riêng trên giá'}.`, [event('info', 'server-returned', `${name} đã rời rack.`)]);
}

function seatServer(state: State, deviceId: MovableDeviceId = 'srv-app02'): Transition {
  const name = deviceName(state, deviceId);
  if (mountPosition(state, deviceId) !== 'held') return fail(state, 'wrong-position', `Cần nâng ${name} khỏi vị trí đặt trước khi đặt lên ray.`);
  const rails = mountRails(state, deviceId);
  if (rails.left === undefined || rails.right === undefined || rails.left !== rails.right) {
    return fail(state, 'rails-misaligned', `${name} không nằm được: hai ray chưa đủ hoặc lệch nhau.`);
  }
  setDevicePosition(state, deviceId, 'rails-out');
  return pass(state, `Đã đặt ${name} lên hai ray tại U${rails.left}–U${rails.left + 1}; ${name} vẫn đang kéo ra.`, [event('info', 'server-seated', `${name} đã nằm trên ray.`)]);
}

function slideServer(state: State, to: 'in' | 'out', deviceId: MovableDeviceId = 'srv-app02'): Transition {
  const name = deviceName(state, deviceId);
  const ears = mountEars(state, deviceId);
  if (to === 'in') {
    if (mountPosition(state, deviceId) !== 'rails-out') return fail(state, 'not-pulled-out', `${name} chưa ở trạng thái kéo ra để đẩy vào.`);
    setDevicePosition(state, deviceId, 'rails-in');
    return pass(state, `Đã đẩy ${name} vào hết ray.`, [event('info', 'server-slid-in', `${name} đã đẩy vào hết.`)]);
  }
  if (mountPosition(state, deviceId) !== 'rails-in') return fail(state, 'not-slid-in', `${name} chưa được đẩy vào hết ray.`);
  if (ears.left || ears.right) return fail(state, 'ears-fastened', `Phải tháo vít tai của ${name} trước khi kéo ${name} ra.`);
  if (Object.values(state.cables).some((cable) => serverCable(state, cable.id, deviceId) && cable.connectedTo)) {
    return fail(state, 'cables-connected', `Phải rút hết dây của ${name} trước khi kéo ${name} ra.`);
  }
  setDevicePosition(state, deviceId, 'rails-out');
  if (deviceId === 'ups-01') addIncident(state, 'production-ups-removed', `${name} đã bị kéo ra khỏi rack khi đang được sử dụng.`, deviceId);
  return pass(state, `Đã kéo ${name} ra khỏi rack.`, [event('info', 'server-slid-out', `${name} đã kéo ra.`)]);
}

function unseatServer(state: State, deviceId: MovableDeviceId = 'srv-app02'): Transition {
  const name = deviceName(state, deviceId);
  if (mountPosition(state, deviceId) !== 'rails-out') return fail(state, 'wrong-position', `Chỉ có thể nhấc ${name} khi đang kéo ra trên ray.`);
  const held = heldDevice(state);
  if (held && held !== deviceId) {
    const heldName = isFixtureId(held) ? fixtureName(state, held) : deviceName(state, held);
    const place = isFixtureId(held) ? 'lên giá để thiết bị' : restingPlace(held);
    return fail(state, 'device-held', `Hãy đặt ${heldName} ${place} trước khi nhấc ${name}.`);
  }
  setDevicePosition(state, deviceId, 'held');
  if (!state.helperPresent) {
    const warning = liftAloneMessage(state, deviceId);
    addIncident(state, 'lifted-alone', warning, deviceId);
    return pass(state, `Đã nhấc ${name} khỏi ray. Cảnh báo: ${warning}`, [event('warning', 'lifted-alone', `Nhấc ${name} một mình.`)]);
  }
  return pass(state, `Đã nhấc ${name} khỏi ray với đồng nghiệp hỗ trợ.`, [event('info', 'server-unseated', `${name} đã rời ray.`)]);
}

function fastenEar(state: State, side: 'left' | 'right', deviceId: MovableDeviceId = 'srv-app02'): Transition {
  const name = deviceName(state, deviceId);
  const ears = mountEars(state, deviceId);
  if (!serverIn(state, deviceId)) return fail(state, 'not-slid-in', `Phải đẩy ${name} vào hết ray trước khi vặn tai.`);
  if (ears[side]) return fail(state, 'ear-already-fastened', `Tai ${name} phía này đã được vặn vít.`);
  const railU = mountRails(state, deviceId)[side];
  const post = `front-${side}`;
  if (railU === undefined || !state.nuts[nutKey(post, railU + 1, 2)]) {
    return fail(state, 'missing-ear-nut', `Vít không bắt được tai ${name}: hãy đặt cage nut ở lỗ 2 của U${railU === undefined ? '?' : railU + 1} trước.`);
  }
  ears[side] = true;
  return pass(state, `Đã vặn vít tai ${name} phía ${side === 'left' ? 'trái' : 'phải'}.`, [event('info', 'ear-fastened', `Đã vặn vít tai ${name}.`)]);
}

function unfastenEar(state: State, side: 'left' | 'right', deviceId: MovableDeviceId = 'srv-app02'): Transition {
  const name = deviceName(state, deviceId);
  const ears = mountEars(state, deviceId);
  if (!serverIn(state, deviceId)) return fail(state, 'not-slid-in', `Phải để ${name} ở trong ray để tháo vít tai.`);
  if (!ears[side]) return fail(state, 'ear-not-fastened', `Tai ${name} phía này chưa được vặn vít.`);
  ears[side] = false;
  return pass(state, `Đã tháo vít tai ${name} phía ${side === 'left' ? 'trái' : 'phải'}.`, [event('info', 'ear-unfastened', `Đã tháo vít tai ${name}.`)]);
}

function setBmc(state: State, ipValue: string, gateway: string): Transition {
  if (!state.crashCartOpen) return fail(state, 'crash-cart-required', 'Hãy mở màn hình cài đặt tại chỗ trước khi cấu hình.');
  if (!hasPowerFeed(state)) return fail(state, 'no-standby-power', 'Thiết bị chưa có nguồn chờ.');
  const parsed = parseIp(ipValue);
  const parsedGateway = parseIpv4(gateway);
  if (!parsed || !parsedGateway) return fail(state, 'malformed-ip', 'Địa chỉ IP hoặc gateway có định dạng không hợp lệ.');
  state.bmcIp = { ...parsed, gateway: parsedGateway, persistent: true };
  recordDuplicateIfNeeded(state, parsed.ip, 'bmc');
  return pass(state, 'Đã cấu hình IP BMC.', [event('info', 'bmc-configured', 'Đã cấu hình BMC.')]);
}

function setDataProfile(state: State, values: { ip?: string; gateway?: string; method?: string }): Transition {
  if (!state.poweredOn) return fail(state, 'server-off', 'SRV-APP02 chưa bật.');
  const next = { ...state.dataProfile };
  if (values.ip !== undefined) {
    const parsed = parseIp(values.ip);
    if (!parsed) return fail(state, 'malformed-ip', 'Địa chỉ IP có định dạng không hợp lệ.');
    next.ip = parsed.ip;
    next.prefix = parsed.prefix;
  }
  if (values.gateway !== undefined) {
    const parsedGateway = parseIpv4(values.gateway);
    if (!parsedGateway) return fail(state, 'malformed-ip', 'Gateway có định dạng không hợp lệ.');
    next.gateway = parsedGateway;
  }
  if (values.method !== undefined) next.method = values.method;
  next.persistent = next.method === 'manual' && Boolean(next.ip);
  state.dataProfile = next;
  return pass(state, 'Đã lưu profile eth0.', [event('info', 'data-profile-saved', 'Đã lưu profile eth0.')]);
}

function setTemporaryData(state: State, ipValue: string): Transition {
  if (!state.poweredOn) return fail(state, 'server-off', 'SRV-APP02 chưa bật.');
  const parsed = parseIp(ipValue);
  if (!parsed) return fail(state, 'malformed-ip', 'Địa chỉ IP có định dạng không hợp lệ.');
  state.dataIp = { ...parsed, persistent: false };
  recordDuplicateIfNeeded(state, parsed.ip, 'data');
  return pass(state, 'Đã thêm IP tạm thời cho eth0.', [event('info', 'data-ip-temporary', 'Đã thêm IP tạm thời.')]);
}

function activateDataProfile(state: State): Transition {
  if (state.dataProfile.method !== 'manual' || !state.dataProfile.ip) {
    return fail(state, 'not-configured', 'Profile eth0 chưa sẵn sàng để kích hoạt.');
  }
  state.dataIp = { ...clone(state.dataProfile), persistent: true };
  recordDuplicateIfNeeded(state, state.dataIp.ip!, 'data');
  return pass(state, 'Connection successfully activated.', [event('info', 'data-profile-active', 'Profile eth0 đã được kích hoạt.')]);
}

function powerOff(state: State, deviceId: MovableDeviceId = 'srv-app02'): Transition {
  const name = deviceName(state, deviceId);
  if (deviceId === 'ups-01') return fail(state, 'no-power-button', `UPS không có nút nguồn; không thể tắt ${name}.`);
  if (!serverIn(state, deviceId)) return fail(state, 'power-required', `Cần đẩy ${name} vào hết ray trước khi tắt nguồn ${name}.`);
  if (deviceId === 'srv-app02') {
    if (!state.poweredOn) return fail(state, 'server-already-off', `${name} đã tắt nguồn.`);
    state.poweredOn = false;
    state.dataIp = freshIp();
    state.console = 'laptop';
    state.crashCartOpen = false;
    return pass(state, `Đã tắt nguồn ${name}.`, [event('info', 'server-powered-off', `${name} đã tắt nguồn.`)]);
  }
  if (!devicePowerState(state, deviceId)) return fail(state, 'server-already-off', `${name} đã tắt nguồn hoặc chưa có dây nguồn.`);
  state.mounts[deviceId].off = true;
  addIncident(state, 'production-powered-off', `${name} đã bị tắt bằng nút nguồn.`, deviceId);
  return pass(state, `Đã tắt nguồn ${name}; sự cố production đã được ghi nhận.`, [event('warning', 'production-powered-off', `${name} đã bị tắt.`)]);
}

function pressPower(state: State, deviceId: MovableDeviceId = 'srv-app02'): Transition {
  const name = deviceName(state, deviceId);
  if (deviceId === 'ups-01') return fail(state, 'no-power-button', `UPS không có nút nguồn; không thể bật ${name}.`);
  if (!serverIn(state, deviceId) || !hasPowerFeedFor(state, deviceId)) {
    return fail(state, 'power-required', `${name} cần được đẩy vào hết ray và có ít nhất một dây nguồn trước khi bật.`);
  }
  if (deviceId === 'srv-app02') {
    state.poweredOn = true;
    if (state.dataProfile.method === 'manual' && state.dataProfile.ip) {
      state.dataIp = { ...clone(state.dataProfile), persistent: true };
      recordDuplicateIfNeeded(state, state.dataIp.ip!, 'data');
    }
    return pass(state, `Đã bấm nút nguồn ${name}.`, [event('info', 'server-powered-on', `${name} đã bật.`)]);
  }
  delete state.mounts[deviceId].off;
  return pass(state, `Đã bấm nút nguồn ${name}.`, [event('info', 'server-powered-on', `${name} đã bật.`)]);
}

function screwName(side: FixtureSide): string {
  if (side === 'left' || side === 'right') return `vít tai ${side === 'left' ? 'trái' : 'phải'}`;
  return `vít kẹp ${side === 'top' ? 'trên' : 'dưới'}`;
}

function fixtureSideAllowed(deviceId: FixtureId, side: FixtureSide): boolean {
  return isSwitchId(deviceId) ? side === 'left' || side === 'right' : side === 'top' || side === 'bottom';
}

function fixtureHasConnectedCable(state: State, deviceId: FixtureId): boolean {
  return Object.values(state.cables).some((cable) => {
    if (!cable.connectedTo) return false;
    const source = state.ports[cable.endpointId]?.deviceId ?? state.outlets[cable.endpointId]?.deviceId;
    const target = state.ports[cable.connectedTo]?.deviceId ?? state.outlets[cable.connectedTo]?.deviceId;
    return source === deviceId || target === deviceId;
  });
}

function clearFixtureOccupancy(state: State, deviceId: FixtureId): void {
  const startU = state.devices[deviceId].startU;
  if (startU > 0) {
    for (const u of range(startU, state.devices[deviceId].heightU)) {
      if (state.rack.occupants[u] === deviceId) delete state.rack.occupants[u];
    }
  }
  state.devices[deviceId].startU = 0;
}

function setFixturePosition(state: State, deviceId: FixtureId, position: FixtureMount['position'], u?: number): void {
  if (position !== 'in') clearFixtureOccupancy(state, deviceId);
  state.fixtures[deviceId].position = position;
  if (position === 'in' && isSwitchId(deviceId)) {
    state.devices[deviceId].startU = u!;
    for (const occupiedU of range(u!, state.devices[deviceId].heightU)) state.rack.occupants[occupiedU] = deviceId;
  }
}

function unscrewFixture(state: State, deviceId: FixtureId, side: FixtureSide): Transition {
  const name = fixtureName(state, deviceId);
  if (!fixtureSideAllowed(deviceId, side)) return fail(state, 'invalid-action', `Không có ${screwName(side)} trên ${name}; hãy chọn đúng loại vít.`);
  const mount = state.fixtures[deviceId];
  if (mount.position !== 'in') return fail(state, 'wrong-position', `${name} chưa ở trong rack; hãy đặt ${name} vào rack trước.`);
  if (mount.screws[side] === false) return fail(state, 'ear-not-fastened', `${name}: ${screwName(side)} đã được tháo rồi.`);
  if (fixtureHasConnectedCable(state, deviceId)) return fail(state, 'cables-connected', `Còn dây cắm vào ${name}; hãy rút hết dây của ${name} trước khi tháo vít.`);
  mount.screws[side] = false;
  return pass(state, `Đã tháo ${screwName(side)} của ${name}.`, [event('info', 'fixture-unscrewed', `Đã tháo vít ${name}.`)]);
}

function screwFixture(state: State, deviceId: FixtureId, side: FixtureSide): Transition {
  const name = fixtureName(state, deviceId);
  if (!fixtureSideAllowed(deviceId, side)) return fail(state, 'invalid-action', `Không có ${screwName(side)} trên ${name}; hãy chọn đúng loại vít.`);
  const mount = state.fixtures[deviceId];
  if (mount.position !== 'in') return fail(state, 'wrong-position', `${name} chưa ở trong rack; hãy lắp ${name} vào rack trước.`);
  if (mount.screws[side] === true) return fail(state, 'ear-already-fastened', `${name}: ${screwName(side)} đã được vặn rồi.`);
  if (isSwitchId(deviceId)) {
    const post = `rear-${side}` as typeof POSTS[number];
    const u = state.devices[deviceId].startU;
    if (!state.nuts[nutKey(post, u, 2)]) return fail(state, 'missing-ear-nut', `Vít không bắt được ${name}: hãy đặt cage nut ở lỗ 2 phía sau trước.`);
  }
  mount.screws[side] = true;
  return pass(state, `Đã vặn ${screwName(side)} của ${name}.`, [event('info', 'fixture-screwed', `Đã vặn vít ${name}.`)]);
}

function removeFixture(state: State, deviceId: FixtureId): Transition {
  const name = fixtureName(state, deviceId);
  const mount = state.fixtures[deviceId];
  if (mount.position !== 'in') return fail(state, 'wrong-position', `${name} không ở trong rack; hãy đặt ${name} vào rack trước.`);
  if (fixtureHasConnectedCable(state, deviceId)) return fail(state, 'cables-connected', `Còn dây cắm vào ${name}; hãy rút hết dây trước khi nhấc ${name}.`);
  if (Object.values(mount.screws).some(Boolean)) return fail(state, 'ears-fastened', `Hãy tháo cả hai vít của ${name} trước khi nhấc thiết bị.`);
  const held = heldDevice(state);
  if (held) {
    const heldName = isFixtureId(held) ? fixtureName(state, held) : deviceName(state, held);
    return fail(state, 'device-held', `Hãy đặt ${heldName} ${isFixtureId(held) ? 'lên giá để thiết bị' : restingPlace(held)} trước khi nhấc ${name}.`);
  }
  setFixturePosition(state, deviceId, 'held');
  addIncident(state, isSwitchId(deviceId) ? 'production-switch-removed' : 'production-pdu-removed', `${name} đã bị nhấc khỏi rack.`, deviceId);
  return pass(state, `Đã nhấc ${name} khỏi rack.`, [event('warning', 'fixture-removed', `Đã nhấc ${name} khỏi rack.`)]);
}

function shelveFixture(state: State, deviceId: FixtureId): Transition {
  const name = fixtureName(state, deviceId);
  if (state.fixtures[deviceId].position !== 'held') return fail(state, 'wrong-position', `Chỉ có thể đặt ${name} lên giá khi đang cầm ${name}.`);
  setFixturePosition(state, deviceId, 'shelf');
  return pass(state, `Đã đặt ${name} lên giá để thiết bị.`, [event('info', 'fixture-shelved', `Đã đặt ${name} lên giá.`)]);
}

function liftFixture(state: State, deviceId: FixtureId): Transition {
  const name = fixtureName(state, deviceId);
  if (state.fixtures[deviceId].position !== 'shelf') return fail(state, 'wrong-position', `Chỉ có thể nhấc ${name} khi ${name} đang ở trên giá.`);
  const held = heldDevice(state);
  if (held) {
    const heldName = isFixtureId(held) ? fixtureName(state, held) : deviceName(state, held);
    return fail(state, 'device-held', `Hãy đặt ${heldName} ${isFixtureId(held) ? 'lên giá để thiết bị' : restingPlace(held)} trước khi nhấc ${name}.`);
  }
  setFixturePosition(state, deviceId, 'held');
  return pass(state, `Đã nhấc ${name} khỏi giá để thiết bị.`, [event('info', 'fixture-lifted', `Đã nhấc ${name} khỏi giá.`)]);
}

function mountFixture(state: State, deviceId: FixtureId, u?: number): Transition {
  const name = fixtureName(state, deviceId);
  if (state.fixtures[deviceId].position !== 'held') return fail(state, 'wrong-position', `Cần cầm ${name} trước khi lắp ${name} vào rack.`);
  if (isSwitchId(deviceId)) {
    if (u === undefined || !Number.isInteger(u)) return fail(state, 'outside-rack', `Hãy chọn một vị trí U hợp lệ cho ${name} trước khi lắp.`);
    if (u < 1 || u > state.rack.heightU) return fail(state, 'outside-rack', `Vị trí U${u} của ${name} nằm ngoài rack.`);
    if (switchSlotHasOverlap(state, u)) return fail(state, 'overlap', `Không thể lắp ${name} tại U${u}; hãy chọn U trống và dọn ray đang vướng trước.`);
    if (!switchSlotAllowed(state, u)) return fail(state, 'missing-ear-nut', `Không thể lắp ${name} tại U${u}; hãy đặt đủ cage nut lỗ 2 trên hai trụ sau trước.`);
  } else if (u !== undefined) {
    return fail(state, 'invalid-action', `${name} không có vị trí U; hãy đặt ${name} về đúng bên của nó.`);
  }
  setFixturePosition(state, deviceId, 'in', u);
  return pass(state, `Đã đặt ${name} vào rack${u === undefined ? '' : ` tại U${u}`}; hãy vặn đủ hai vít trước khi cắm dây.`, [event('info', 'fixture-mounted', `Đã lắp ${name} vào rack.`)]);
}

function applyAction(next: State, action: Action): Transition {
  switch (action.type) {
    case 'place_nut': return placeNut(next, action.post, action.u, action.hole);
    case 'remove_nut': return removeNut(next, action.post, action.u, action.hole);
    case 'attach_rail': return attachRail(next, action.side, action.u, action.deviceId);
    case 'detach_rail': return detachRail(next, action.side, action.deviceId);
    case 'call_helper': return callHelper(next);
    case 'lift_server': return liftServer(next, action.deviceId);
    case 'return_server': return returnServer(next, action.deviceId);
    case 'seat_server': return seatServer(next, action.deviceId);
    case 'slide_server': return slideServer(next, action.to, action.deviceId);
    case 'unseat_server': return unseatServer(next, action.deviceId);
    case 'fasten_ear': return fastenEar(next, action.side, action.deviceId);
    case 'unfasten_ear': return unfastenEar(next, action.side, action.deviceId);
    case 'connect_cable': return connectCable(next, action.first, action.second);
    case 'disconnect_cable': return disconnectCable(next, action.cableId);
    case 'press_power': return pressPower(next, action.deviceId);
    case 'power_off': return powerOff(next, action.deviceId);
    case 'open_crash_cart':
      next.crashCartOpen = true;
      next.console = 'crash-cart';
      return pass(next, 'Đã mở màn hình cài đặt tại chỗ.');
    case 'close_crash_cart':
      next.crashCartOpen = false;
      next.console = 'laptop';
      return pass(next, 'Đã đóng crash cart.');
    case 'set_bmc_ip': return setBmc(next, action.ip, action.gateway);
    case 'select_cable_label':
      if (!next.cables[action.cableId]) return fail(next, 'unknown-cable', 'Không tìm thấy dây cáp.');
      next.cables[action.cableId].label = action.label;
      return pass(next, 'Đã dán nhãn dây.');
    case 'select_server_label':
      next.labels.server = action.label;
      return pass(next, 'Đã dán nhãn tên server.');
    case 'unscrew_fixture': return unscrewFixture(next, action.deviceId, action.side);
    case 'screw_fixture': return screwFixture(next, action.deviceId, action.side);
    case 'remove_fixture': return removeFixture(next, action.deviceId);
    case 'shelve_fixture': return shelveFixture(next, action.deviceId);
    case 'lift_fixture': return liftFixture(next, action.deviceId);
    case 'mount_fixture': return mountFixture(next, action.deviceId, action.u);
    case 'close_ticket':
      if (!next.poweredOn || (!ping(next, next.bmcIp.ip ?? '', 'laptop').success && !ping(next, next.dataIp.ip ?? '', 'laptop').success)) {
        return fail(next, 'ticket-not-ready', 'Cần SRV-APP02 đã bật và ít nhất một đường mạng ping được từ laptop.');
      }
      if (!action.notes.trim()) return fail(next, 'notes-required', 'Ghi chú không được để trống.');
      next.ticket = { status: 'closed', notes: action.notes.trim() };
      return pass(next, 'Đã đóng ticket.', [event('info', 'ticket-closed', 'Ticket đã được đóng.')]);
    case 'command':
      return executeCommand(next, action.line);
    default: return fail(next, 'invalid-action', 'Thao tác không hợp lệ.');
  }
}

export function isAction(value: unknown): value is Action {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  const type = item.type;
  const exact = (...keys: string[]) => Object.keys(item).length === keys.length + 1 && keys.every((key) => key in item);
  const exactWithDevice = (...keys: string[]) => {
    const hasDevice = 'deviceId' in item;
    const allowed = new Set(['type', ...keys, ...(hasDevice ? ['deviceId'] : [])]);
    return Object.keys(item).length === allowed.size
      && Object.keys(item).every((key) => allowed.has(key))
      && keys.every((key) => key in item)
      && (!hasDevice || isMovableDeviceId(item.deviceId));
  };
  const exactOnlyDevice = () => Object.keys(item).length === 2 && isMovableDeviceId(item.deviceId);
  const exactFixtureDevice = () => Object.keys(item).length === 2 && isFixtureId(item.deviceId);
  const validUnit = (unit: unknown): boolean => Number.isInteger(unit) && (unit as number) >= 1 && (unit as number) <= RACK_HEIGHT_U;
  const validHole = (hole: unknown): hole is 1 | 2 | 3 => hole === 1 || hole === 2 || hole === 3;
  const validSide = (side: unknown): side is 'left' | 'right' => side === 'left' || side === 'right';
  const validFixtureSide = (deviceId: unknown, side: unknown): boolean => isFixtureId(deviceId)
    && (isSwitchId(deviceId) ? side === 'left' || side === 'right' : side === 'top' || side === 'bottom');
  if (type === 'place_nut' || type === 'remove_nut') return exact('post', 'u', 'hole') && isRackPost(item.post) && validUnit(item.u) && validHole(item.hole);
  if (type === 'attach_rail') return exactWithDevice('side', 'u') && validSide(item.side) && validUnit(item.u);
  if (type === 'detach_rail' || type === 'fasten_ear' || type === 'unfasten_ear') return exactWithDevice('side') && validSide(item.side);
  if (type === 'slide_server') return exactWithDevice('to') && (item.to === 'in' || item.to === 'out');
  if (type === 'call_helper' || type === 'open_crash_cart' || type === 'close_crash_cart') return Object.keys(item).length === 1;
  if (type === 'lift_server' || type === 'return_server' || type === 'seat_server' || type === 'unseat_server'
    || type === 'press_power' || type === 'power_off') return Object.keys(item).length === 1 || exactOnlyDevice();
  if (type === 'connect_cable') return exact('first', 'second') && typeof item.first === 'string' && typeof item.second === 'string';
  if (type === 'disconnect_cable') return exact('cableId') && typeof item.cableId === 'string';
  if (type === 'set_bmc_ip') return exact('ip', 'gateway') && typeof item.ip === 'string' && typeof item.gateway === 'string';
  if (type === 'select_cable_label') return exact('cableId', 'label') && typeof item.cableId === 'string' && typeof item.label === 'string';
  if (type === 'select_server_label') return exact('label') && typeof item.label === 'string';
  if (type === 'unscrew_fixture' || type === 'screw_fixture') {
    return exact('deviceId', 'side') && validFixtureSide(item.deviceId, item.side);
  }
  if (type === 'remove_fixture' || type === 'shelve_fixture' || type === 'lift_fixture') return exactFixtureDevice();
  if (type === 'mount_fixture') {
    if (!isFixtureId(item.deviceId)) return false;
    if (isSwitchId(item.deviceId)) return Object.keys(item).length === 3 && Number.isInteger(item.u);
    return Object.keys(item).length === 2;
  }
  if (type === 'close_ticket') return exact('notes') && typeof item.notes === 'string';
  if (type === 'command') return exact('line') && typeof item.line === 'string';
  return false;
}

export function apply(state: State, action: Action): Transition {
  if (!isAction(action)) return fail(state, 'invalid-action', 'Thao tác không hợp lệ.');
  if (state.ticket.status === 'closed') return fail(state, 'ticket-closed', 'Ticket đã đóng. Hãy làm lại từ đầu.');
  const next = clone(state);
  const result = applyAction(next, action);
  if (!result.ok) return { ...result, state };
  return result;
}

function profileMatchesActive(state: State): boolean {
  return Boolean(state.dataIp.ip && state.dataProfile.ip
    && state.dataIp.ip === state.dataProfile.ip
    && state.dataIp.prefix === state.dataProfile.prefix
    && state.dataIp.gateway === state.dataProfile.gateway
    && state.dataProfile.method === 'manual'
    && state.dataIp.persistent);
}

function formatAddress(config: IpConfig): string {
  return config.ip ? `${config.ip}/${config.prefix}` : 'chưa cấu hình';
}

function executeCommand(state: State, line: string): CommandResult {
  const trimmed = line.trim();
  if (!trimmed) return { ...pass(state), output: '', prompt: prompt(state) };
  const tokens = trimmed.split(/\s+/);
  const commandTokens = tokens[0] === 'sudo' ? tokens.slice(1) : tokens;
  const [command, ...args] = commandTokens;
  const unsupported = (): CommandResult => ({ ...fail(state, 'unknown-command', `${command}: chưa được mô phỏng. Gõ help để xem các lệnh.`), output: `${command}: chưa được mô phỏng. Gõ help để xem các lệnh.` });
  if (command === 'help') {
    const output = 'help\nserver · chuyển sang console SRV-APP02\nlaptop · chuyển về laptop quản trị\ncrash-cart · mở màn hình BMC tại chỗ\nexit · về laptop\nping <ip>\nip a\nip route\nnmcli con show eth0\nsudo nmcli con mod eth0 ipv4.addresses <ip/prefix> ipv4.gateway <gateway> ipv4.method manual\nsudo nmcli con up eth0\nsudo ip addr add <ip/prefix> dev eth0\nreboot\nclear';
    return { ...pass(state, output), output, prompt: prompt(state) };
  }
  if (command === 'clear') return { ...pass(state, ''), output: '', prompt: prompt(state) };
  if (command === 'server') {
    if (!state.mounted || !state.poweredOn) return { ...fail(state, 'server-off', 'SRV-APP02 chưa bật.'), output: 'SRV-APP02 chưa bật.', prompt: prompt(state) };
    state.console = 'server';
    return { ...pass(state, 'Đã chuyển tới console SRV-APP02.'), output: 'Đã chuyển tới console SRV-APP02.', action: { type: 'command', line }, prompt: prompt(state) };
  }
  if (command === 'laptop' || command === 'exit') {
    state.console = 'laptop';
    state.crashCartOpen = false;
    return { ...pass(state, 'Đã chuyển tới laptop quản trị.'), output: 'Đã chuyển tới laptop quản trị.', action: { type: 'command', line }, prompt: prompt(state) };
  }
  if (command === 'crash-cart') {
    state.crashCartOpen = true;
    state.console = 'crash-cart';
    return { ...pass(state, 'Đã mở crash cart.'), output: 'Đã mở crash cart.', action: { type: 'command', line }, prompt: prompt(state) };
  }
  if (command === 'ping' && args.length === 1) {
    const result = ping(state, args[0], state.console === 'laptop' ? 'laptop' : 'server');
    const output = result.success ? `64 bytes from ${args[0]}: icmp_seq=0 ttl=64 time=1 ms` : `ping: ${args[0]}: ${result.reason}`;
    return { ...pass(state, output), output, action: { type: 'command', line }, prompt: prompt(state) };
  }
  if (state.console === 'server') {
    if (command === 'ip' && args[0] === 'a') {
      const link = linkStatus(state, 'srv-app02-nic1').up;
      const output = `1: lo: <LOOPBACK,UP>\n2: eth0: <BROADCAST,${link ? 'UP' : 'DOWN'}>${state.dataIp.ip ? `\n    inet ${formatAddress(state.dataIp)}` : ''}`;
      return { ...pass(state, output), output, action: { type: 'command', line }, prompt: prompt(state) };
    }
    if (command === 'ip' && args[0] === 'route') {
      const route = state.dataIp.gateway && state.dataIp.ip ? `default via ${state.dataIp.gateway} dev eth0\n` : '';
      const subnet = state.dataIp.ip && state.dataIp.prefix
        ? `${networkAddress(state.dataIp.ip, state.dataIp.prefix)}/${state.dataIp.prefix} dev eth0 scope link src ${state.dataIp.ip}`
        : '';
      const output = `${route}${subnet}`.trim();
      return { ...pass(state, output), output, action: { type: 'command', line }, prompt: prompt(state) };
    }
    if (command === 'nmcli' && args[0] === 'con' && args[1] === 'show' && (args.length === 2 || args[2] === 'eth0')) {
      const output = `NAME  UUID  TYPE  DEVICE\neth0  simulated  ethernet  ${state.dataIp.ip ? 'eth0' : '--'}\n  ipv4.method: ${state.dataProfile.method ?? 'disabled'}\n  ipv4.addresses: ${formatAddress(state.dataProfile)}\n  ipv4.gateway: ${state.dataProfile.gateway ?? 'chưa cấu hình'}`;
      return { ...pass(state, output), output, action: { type: 'command', line }, prompt: prompt(state) };
    }
    if (command === 'nmcli' && args[0] === 'con' && args[1] === 'mod') {
      if (args[2] !== 'eth0' || args.length < 4 || (args.length - 3) % 2 !== 0) {
        return { ...fail(state, 'usage', 'Cú pháp nmcli không hợp lệ.'), output: 'Cú pháp nmcli không hợp lệ.', prompt: prompt(state) };
      }
      const values: { ip?: string; gateway?: string; method?: string } = {};
      for (let index = 3; index < args.length; index += 2) {
        const property = args[index];
        const value = args[index + 1];
        if (!['ipv4.addresses', 'ipv4.gateway', 'ipv4.method'].includes(property) || !value) {
          return { ...fail(state, 'usage', 'Cú pháp nmcli không hợp lệ.'), output: 'Cú pháp nmcli không hợp lệ.', prompt: prompt(state) };
        }
        if (property === 'ipv4.addresses') values.ip = value;
        if (property === 'ipv4.gateway') values.gateway = value;
        if (property === 'ipv4.method') values.method = value;
      }
      const result = setDataProfile(state, values);
      return { ...result, output: result.output ?? '', action: result.ok ? { type: 'command', line } : undefined, prompt: prompt(state) };
    }
    if (command === 'nmcli' && args[0] === 'con' && args[1] === 'up' && args[2] === 'eth0') {
      const result = activateDataProfile(state);
      return { ...result, output: result.output ?? '', action: result.ok ? { type: 'command', line } : undefined, prompt: prompt(state) };
    }
    if (command === 'ip' && args[0] === 'addr' && args[1] === 'add' && args[3] === 'dev' && args[4] === 'eth0') {
      const result = setTemporaryData(state, args[2] ?? '');
      return { ...result, output: result.output ?? '', action: result.ok ? { type: 'command', line } : undefined, prompt: prompt(state) };
    }
    if (command === 'reboot' && args.length === 0) {
      state.dataIp = state.dataProfile.method === 'manual' && state.dataProfile.ip ? { ...clone(state.dataProfile), persistent: true } : freshIp();
      if (state.dataIp.ip) recordDuplicateIfNeeded(state, state.dataIp.ip, 'data');
      state.console = 'laptop';
      return { ...pass(state, state.dataIp.ip ? 'Đã khởi động lại; profile nmcli đã được áp dụng.' : 'Đã khởi động lại; IP tạm thời đã mất.'), output: state.dataIp.ip ? 'Đã khởi động lại; profile nmcli đã được áp dụng.' : 'Đã khởi động lại; IP tạm thời đã mất.', action: { type: 'command', line }, prompt: prompt(state) };
    }
    return unsupported();
  }
  return unsupported();
}

export function runCommand(state: State, line: string): CommandResult {
  if (state.ticket.status === 'closed') return { ...fail(state, 'ticket-closed', 'Ticket đã đóng. Hãy làm lại từ đầu.'), output: 'Ticket đã đóng. Hãy làm lại từ đầu.', prompt: prompt(state) };
  const next = clone(state);
  const result = executeCommand(next, line);
  if (!result.ok) return { ...result, state };
  return { ...result, state: result.state, action: result.action ?? { type: 'command', line }, prompt: prompt(result.state) };
}

const EXPECTED_LABELS: Record<string, string> = {
  'srv-app02-psu1': 'SRV-APP02:PSU1 > PDU A:7',
  'srv-app02-psu2': 'SRV-APP02:PSU2 > PDU B:7',
  'srv-app02-bmc': 'SRV-APP02:BMC > SW-MGMT:12',
  'srv-app02-nic1': 'SRV-APP02:NIC1 > SW-CORE:24',
};

function endpointName(state: State, id: string | undefined): string {
  if (!id) return 'chưa cắm';
  return state.ports[id]?.name ?? state.outlets[id]?.name ?? id;
}

function criteriaFor(state: State): Criterion[] {
  const bmcPing = Boolean(state.bmcIp.ip && ping(state, state.bmcIp.ip, 'laptop').success);
  const dataPing = Boolean(state.dataIp.ip && ping(state, state.dataIp.ip, 'laptop').success);
  const installation = state.rails.left === 14
    && state.rails.right === 14
    && state.serverPosition === 'rails-in'
    && state.ears.left
    && state.ears.right
    && state.poweredOn;
  const network = bmcPing && dataPing && profileMatchesActive(state);
  const redundancyA = serverRunsWithPduFailure(state, 'pdu-a');
  const redundancyB = serverRunsWithPduFailure(state, 'pdu-b');
  const correctConnections = state.cables['srv-app02-psu1'].connectedTo === 'pdu-a-outlet-7'
    && state.cables['srv-app02-psu2'].connectedTo === 'pdu-b-outlet-7'
    && state.cables['srv-app02-bmc'].connectedTo === 'sw-mgmt-port-12'
    && state.cables['srv-app02-nic1'].connectedTo === 'sw-core-port-24';
  const correctBmc = state.bmcIp.ip === '10.20.99.42' && state.bmcIp.prefix === 24 && state.bmcIp.gateway === '10.20.99.1';
  const correctData = state.dataIp.ip === '10.20.30.42' && state.dataIp.prefix === 24 && state.dataIp.gateway === '10.20.30.1'
    && state.dataProfile.ip === '10.20.30.42' && state.dataProfile.prefix === 24 && state.dataProfile.gateway === '10.20.30.1';
  const correctTicket = correctConnections && correctBmc && correctData;
  const safety = !state.incidents.some((incident) => incident.code.startsWith('production-') || incident.code === 'duplicate-ip' || incident.code === 'lifted-alone');
  const labels = Object.entries(EXPECTED_LABELS).every(([id, label]) => state.cables[id].label === label)
    && state.labels.server === 'SRV-APP02'
    && Boolean(state.ticket.notes.trim());
  const observedConnections = ['srv-app02-psu1', 'srv-app02-psu2', 'srv-app02-bmc', 'srv-app02-nic1']
    .map((id) => `${state.cables[id].name} → ${endpointName(state, state.cables[id].connectedTo)}`)
    .join('; ');
  const incidentText = state.incidents.length > 0
    ? state.incidents.map((incident) => incident.message).join(' ')
    : 'Chưa ghi nhận sự cố ảnh hưởng đến thiết bị đang chạy hoặc địa chỉ IP.';
  const labelCount = Object.entries(EXPECTED_LABELS).filter(([id, label]) => state.cables[id].label === label).length;
  return [
    { id: 'installation', label: 'Lắp đặt', passed: installation, reasons: installation
      ? ['Hai ray đang ở U14, server đã đẩy vào hết ray, hai tai đã vặn vít và SRV-APP02 đang bật.']
      : [`Ray trái U${state.rails.left ?? 'chưa gắn'}, ray phải U${state.rails.right ?? 'chưa gắn'}; server ${state.serverPosition === 'rails-in' ? 'đã đẩy vào hết' : 'chưa ở trong ray'}, tai trái ${state.ears.left ? 'đã vặn' : 'chưa vặn'}, tai phải ${state.ears.right ? 'đã vặn' : 'chưa vặn'}, nguồn ${state.poweredOn ? 'đang bật' : 'đang tắt'}.`] },

    { id: 'network', label: 'Mạng', passed: network, reasons: network ? ['Laptop ping được cả BMC và mạng dữ liệu; cấu hình đang chạy trùng với profile đã lưu.'] : [`Kết quả kiểm tra từ laptop: BMC ${bmcPing ? 'ping được' : 'chưa ping được'}, mạng dữ liệu ${dataPing ? 'ping được' : 'chưa ping được'}; cấu hình bền vững ${profileMatchesActive(state) ? 'đã khớp' : 'chưa khớp'}.`] },
    { id: 'power-redundancy', label: 'Dự phòng nguồn', passed: redundancyA && redundancyB, reasons: [redundancyA ? 'Khi mất nguồn PDU A, SRV-APP02 vẫn chạy.' : 'Khi mất nguồn PDU A, SRV-APP02 mất điện.', redundancyB ? 'Khi mất nguồn PDU B, SRV-APP02 vẫn chạy.' : 'Khi mất nguồn PDU B, SRV-APP02 mất điện.'] },
    { id: 'ticket', label: 'Đúng phiếu', passed: correctTicket, reasons: correctTicket ? ['Bốn kết nối, địa chỉ BMC/gateway và địa chỉ dữ liệu/gateway đều khớp phiếu.'] : [`Kết nối hiện tại: ${observedConnections}. BMC ${formatAddress(state.bmcIp)}, gateway ${state.bmcIp.gateway ?? 'chưa cấu hình'}; dữ liệu ${formatAddress(state.dataIp)}, gateway ${state.dataIp.gateway ?? 'chưa cấu hình'}.`] },
    { id: 'safety', label: 'An toàn', passed: safety, reasons: safety ? ['Không ghi nhận sự cố làm gián đoạn thiết bị production hoặc xung đột địa chỉ IP.'] : [incidentText] },
    { id: 'documentation', label: 'Hồ sơ', passed: labels, reasons: labels ? ['Bốn nhãn dây, nhãn SRV-APP02 và ghi chú công việc đã đầy đủ.'] : [`Đã chọn đúng ${labelCount}/4 nhãn dây; nhãn tên ${state.labels.server ? 'đã có' : 'chưa có'}; ghi chú ${state.ticket.notes.trim() ? 'đã có' : 'chưa có'}.`] },
  ];
}

export function evaluate(state: State): Evaluation {
  const criteria = criteriaFor(state);
  return { passed: state.ticket.status === 'closed' && criteria.every((criterion) => criterion.passed), criteria };
}

export function prompt(state: State): string {
  if (state.console === 'server') return 'admin@SRV-APP02:~$ ';
  if (state.console === 'crash-cart') return 'crash-cart@SRV-APP02:~$ ';
  return 'admin@laptop-hd07:~$ ';
}

export function isClosed(state: State): boolean {
  return state.ticket.status === 'closed';
}

export function hints(state: State): string[] {
  const leftRailReady = Boolean(state.rails.left);
  const rightRailReady = Boolean(state.rails.right);
  const leftNuts = [1, 3].every((hole) => state.nuts[nutKey('front-left', 14, hole)] && state.nuts[nutKey('rear-left', 14, hole)]);
  const rightNuts = [1, 3].every((hole) => state.nuts[nutKey('front-right', 14, hole)] && state.nuts[nutKey('rear-right', 14, hole)]);
  if (!leftNuts || !rightNuts) return [
    'Bắt đầu bằng việc chuẩn bị cage nut cho ray.',
    'Mỗi ray cần cage nut ở lỗ 1 và lỗ 3 trên cả trụ trước và trụ sau của bên tương ứng.',
    'Đặt cage nut tại front-left/rear-left/front-right/rear-right, U14, lỗ 1 và 3; sau đó gắn hai ray U14.',
  ];
  if (!leftRailReady || !rightRailReady) return [
    'Hoàn tất việc gắn hai ray ở vị trí lắp đặt.',
    'Hai ray phải cùng một U và không chồng lên thiết bị đang có.',
    'Gắn ray trái U14 và ray phải U14.',
  ];
  if (state.serverPosition === 'cart') return [
    'Chuẩn bị nâng server khỏi xe đẩy.',
    'Gọi đồng nghiệp trước khi nâng để tránh sự cố an toàn.',
    'Chạm Gọi đồng nghiệp trong khay dụng cụ, rồi kéo SRV-APP02 khỏi xe đẩy.',
  ];
  if (state.serverPosition === 'held') return [
    'Đặt server lên cặp ray đã gắn.',
    'Server chỉ nằm được khi hai ray đủ và cùng U.',
    'Kéo SRV-APP02 tới cặp ray cùng U để đặt lên, rồi kéo vào hết.',
  ];
  if (state.serverPosition === 'rails-out') return [
    'Hoàn tất thao tác trượt server vào vị trí làm việc.',
    'Server phải được đẩy vào hết ray trước khi cắm dây hoặc bật nguồn.',
    'Kéo SRV-APP02 về phía trong rack cho tới khi khớp vị trí làm việc.',
  ];
  if (!state.ears.left || !state.ears.right) return [
    'Cố định hai tai server trước khi tiếp tục.',
    'Mỗi tai cần cage nut ở lỗ 2 của U trên cùng, trên trụ trước.',
    'Đặt nut U15 lỗ 2 ở front-left và front-right, rồi vặn cả hai tai.',
  ];
  if (!hasPowerFeed(state)) return [
    'Cấp nguồn chờ cho server trước khi cấu hình quản trị.',
    'Kiểm tra hai dây PSU và các ổ cắm PDU đang trống.',
    'Nối PSU1 tới PDU A:7 và PSU2 tới PDU B:7.',
  ];
  if (!state.bmcIp.ip || !ping(state, state.bmcIp.ip, 'laptop').success) return [
    'Thiết lập đường quản trị tại chỗ trước khi kiểm tra từ laptop.',
    'Kiểm tra cáp BMC, cổng switch và giá trị IP/gateway đã lưu.',
    'Chạm cổng crash cart ở mặt sau server, nhập 10.20.99.42/24 và gateway 10.20.99.1, rồi ping từ laptop.',
  ];
  if (!state.poweredOn) return [
    'Bật server sau khi đã có nguồn chờ.',
    'Kiểm tra đèn nguồn và nút nguồn của SRV-APP02.',
    'Chạm nút nguồn trên mặt server để bật, rồi dùng lệnh server để vào console.',
  ];
  if (!state.dataIp.ip || !profileMatchesActive(state) || !ping(state, state.dataIp.ip, 'laptop').success) return [
    'Hoàn tất cấu hình đường dữ liệu trên console server.',
    'Kiểm tra NIC1, cổng switch và profile eth0 đang hoạt động.',
    'Chạy “sudo nmcli con mod eth0 ipv4.addresses 10.20.30.42/24 ipv4.gateway 10.20.30.1 ipv4.method manual”, sau đó “sudo nmcli con up eth0”.',
  ];
  if (!Object.entries(EXPECTED_LABELS).every(([id, label]) => state.cables[id].label === label) || state.labels.server !== 'SRV-APP02') return [
    'Hoàn thiện hồ sơ vật lý trước khi đóng ticket.',
    'Đối chiếu từng nhãn với chữ ở hai đầu dây và tên server.',
    'Chọn bốn nhãn đúng theo phiếu, nhãn SRV-APP02 và ghi chú công việc.',
  ];
  return [
    'Rà soát trạng thái vật lý và ghi chú trước khi bàn giao.',
    'Kiểm tra lại các kết nối, địa chỉ đã lưu và trạng thái đèn.',
    'Ping hai địa chỉ từ laptop rồi ghi chú và đóng CHG-2026-0117.',
  ];
}

export function replayProgress(input: unknown): { state: State; valid: boolean } {
  if (!input || typeof input !== 'object') return { state: createState(), valid: false };
  const candidate = input as { version?: unknown; actions?: unknown };
  if (candidate.version !== 1 || !Array.isArray(candidate.actions) || !candidate.actions.every(isAction)) return { state: createState(), valid: false };
  let state = createState();
  for (const action of candidate.actions) {
    const result = apply(state, action);
    if (!result.ok) return { state: createState(), valid: false };
    state = result.state;
  }
  return { state, valid: true };
}
