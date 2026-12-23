import { apply as applyLessonC, createState as createLessonCState } from '../c/engine';
import type { Action as LessonCAction, State as LessonCState } from '../c/types';
import type { Cable, Port, RackDevice } from '../c/types';

const clone = <T>(value: T): T => structuredClone(value);

const cRailNuts = (u = 14): LessonCAction[] => ([
  ['front-left', 1], ['front-left', 3], ['rear-left', 1], ['rear-left', 3],
  ['front-right', 1], ['front-right', 3], ['rear-right', 1], ['rear-right', 3],
] as const).map(([post, hole]) => ({ type: 'place_nut', post, u, hole }));

/** A real Lesson C completion path, replayed for every Lesson D initial state. */
export const lessonCFinishedActions: LessonCAction[] = [
  ...cRailNuts(),
  { type: 'place_nut', post: 'front-left', u: 15, hole: 2 },
  { type: 'place_nut', post: 'front-right', u: 15, hole: 2 },
  { type: 'attach_rail', side: 'left', u: 14 },
  { type: 'attach_rail', side: 'right', u: 14 },
  { type: 'call_helper' },
  { type: 'lift_server' },
  { type: 'seat_server' },
  { type: 'slide_server', to: 'in' },
  { type: 'fasten_ear', side: 'left' },
  { type: 'fasten_ear', side: 'right' },
  { type: 'connect_cable', first: 'srv-app02-psu1', second: 'pdu-a-outlet-7' },
  { type: 'connect_cable', first: 'srv-app02-psu2', second: 'pdu-b-outlet-7' },
  { type: 'connect_cable', first: 'srv-app02-bmc', second: 'sw-mgmt-port-12' },
  { type: 'connect_cable', first: 'srv-app02-nic1', second: 'sw-core-port-24' },
  { type: 'press_power' },
  { type: 'open_crash_cart' },
  { type: 'set_bmc_ip', ip: '10.20.99.42/24', gateway: '10.20.99.1' },
  { type: 'close_crash_cart' },
  { type: 'command', line: 'server' },
  { type: 'command', line: 'sudo nmcli con mod eth0 ipv4.addresses 10.20.30.42/24 ipv4.gateway 10.20.30.1 ipv4.method manual' },
  { type: 'command', line: 'sudo nmcli con up eth0' },
  { type: 'command', line: 'laptop' },
  { type: 'select_cable_label', cableId: 'srv-app02-psu1', label: 'SRV-APP02:PSU1 > PDU A:7' },
  { type: 'select_cable_label', cableId: 'srv-app02-psu2', label: 'SRV-APP02:PSU2 > PDU B:7' },
  { type: 'select_cable_label', cableId: 'srv-app02-bmc', label: 'SRV-APP02:BMC > SW-MGMT:12' },
  { type: 'select_cable_label', cableId: 'srv-app02-nic1', label: 'SRV-APP02:NIC1 > SW-CORE:24' },
  { type: 'select_server_label', label: 'SRV-APP02' },
];

export function createLessonCFinishedState(): LessonCState {
  let state = createLessonCState();
  for (const action of lessonCFinishedActions) {
    const result = applyLessonC(state, action);
    if (!result.ok) throw new Error(`Lesson C seed action failed: ${action.type}: ${result.output ?? ''}`);
    state = result.state;
  }
  return state;
}

const device = (id: string, name: string, heightU: number): RackDevice => ({
  id,
  name,
  kind: 'server',
  startU: 0,
  heightU,
  powered: false,
});

const port = (id: string, name: string, deviceId: string, kind: Port['kind'], options: Partial<Port> = {}): Port => ({
  id,
  name,
  deviceId,
  kind,
  ...options,
});

const cable = (id: string, name: string, endpointId: string, kind: Cable['kind']): Cable => ({ id, name, endpointId, kind });

export const newServers = {
  'srv-bak01': {
    id: 'srv-bak01',
    name: 'SRV-BACKUP01 · lưu trữ backup',
    heightU: 4,
    weightKg: 38,
    startU: 16,
    bmcIp: '10.20.99.51',
    dataIp: '10.20.30.51',
    ports: { mgmt: 15, core: 12 },
    outlets: { a: 9, b: 9 },
  },
  'srv-app03': {
    id: 'srv-app03',
    name: 'SRV-APP03 · ứng dụng',
    heightU: 2,
    weightKg: 24,
    startU: 7,
    bmcIp: '10.20.99.43',
    dataIp: '10.20.30.43',
    ports: { mgmt: 16, core: 13 },
    outlets: { a: 10, b: 10 },
  },
  'srv-web01': {
    id: 'srv-web01',
    name: 'SRV-WEB01 · web',
    heightU: 1,
    weightKg: 14,
    startU: 12,
    bmcIp: '10.20.99.61',
    dataIp: '10.20.30.61',
    ports: { mgmt: 17, core: 14 },
    outlets: { a: 11, b: 11 },
  },
  'srv-web02': {
    id: 'srv-web02',
    name: 'SRV-WEB02 · web',
    heightU: 1,
    weightKg: 14,
    startU: 13,
    bmcIp: '10.20.99.62',
    dataIp: '10.20.30.62',
    ports: { mgmt: 18, core: 15 },
    outlets: { a: 12, b: 12 },
  },
} as const;

export type NewServerId = keyof typeof newServers;

export const newServerIds = Object.keys(newServers) as NewServerId[];

export const targetPlacements: Record<NewServerId, number> = Object.fromEntries(
  newServerIds.map((id) => [id, newServers[id].startU]),
) as Record<NewServerId, number>;

export const newDevices: Record<NewServerId, RackDevice> = Object.fromEntries(
  newServerIds.map((id) => [id, device(id, newServers[id].name, newServers[id].heightU)]),
) as Record<NewServerId, RackDevice>;

export const newPorts: Record<string, Port> = {};
export const newCables: Record<string, Cable> = {};

for (const id of newServerIds) {
  const server = newServers[id];
  const mgmtPort: number = server.ports.mgmt;
  const corePort: number = server.ports.core;
  newPorts[`${id}-bmc`] = port(`${id}-bmc`, `${server.name.split(' · ')[0]} · cổng BMC`, id, 'bmc');
  newPorts[`${id}-nic1`] = port(`${id}-nic1`, `${server.name.split(' · ')[0]} · NIC1 dữ liệu`, id, 'network');
  newPorts[`sw-mgmt-port-${mgmtPort}`] = port(
    `sw-mgmt-port-${mgmtPort}`,
    `SW-MGMT · cổng ${mgmtPort} · VLAN 99${mgmtPort === 19 ? ' · shutdown' : ''}`,
    'sw-mgmt',
    'network',
    { vlan: 99, ...(mgmtPort === 19 ? { shutdown: true } : {}) },
  );
  newPorts[`sw-core-port-${corePort}`] = port(
    `sw-core-port-${corePort}`,
    `SW-CORE · cổng ${corePort} · VLAN ${corePort === 16 ? 20 : 30}`,
    'sw-core',
    'network',
    { vlan: corePort === 16 ? 20 : 30 },
  );
  for (const [suffix, kind, label] of [
    ['psu1', 'psu', 'PSU1'], ['psu2', 'psu', 'PSU2'], ['bmc', 'bmc', 'BMC'], ['nic1', 'network', 'NIC1'],
  ] as const) {
    newCables[`${id}-${suffix}`] = cable(`${id}-${suffix}`, `${server.name.split(' · ')[0]}:${label}`, `${id}-${suffix}`, kind);
  }
}

newPorts['sw-mgmt-port-19'] = port('sw-mgmt-port-19', 'SW-MGMT · cổng 19 · VLAN 99 · shutdown', 'sw-mgmt', 'network', { vlan: 99, shutdown: true });
newPorts['sw-core-port-16'] = port('sw-core-port-16', 'SW-CORE · cổng 16 · VLAN 20', 'sw-core', 'network', { vlan: 20 });

export const newServerLabelOptions: Record<NewServerId, string[]> = {
  'srv-bak01': ['SRV-BACKUP01', 'SRV-BACKUP10', 'SRV-BACK01'],
  'srv-app03': ['SRV-APP30', 'SRV-APP03', 'SRV-APP02'],
  'srv-web01': ['SRV-WEB10', 'SRV-WEB01', 'SRV-WEB02'],
  'srv-web02': ['SRV-WEB02', 'SRV-WEB20', 'SRV-WEB01'],
};

export const cableLabelOptions: Record<string, string[]> = Object.fromEntries(newServerIds.flatMap((id) => {
  const server = newServers[id];
  const name = server.name.split(' · ')[0];
  return [
    [`${id}-psu1`, [`${name}:PSU1 > PDU B:${server.outlets.a}`, `${name}:PSU1 > PDU A:${server.outlets.a}`, `${name}:PSU2 > PDU A:${server.outlets.a}`]],
    [`${id}-psu2`, [`${name}:PSU2 > PDU A:${server.outlets.b}`, `${name}:PSU2 > PDU B:${server.outlets.b}`, `${name}:PSU1 > PDU B:${server.outlets.b}`]],
    [`${id}-bmc`, [`${name}:BMC > SW-CORE:${server.ports.mgmt}`, `${name}:BMC > SW-MGMT:${server.ports.mgmt}`, `${name}:NIC1 > SW-MGMT:${server.ports.mgmt}`]],
    [`${id}-nic1`, [`${name}:NIC1 > SW-CORE:${server.ports.core}`, `${name}:BMC > SW-CORE:${server.ports.core}`, `${name}:NIC1 > SW-MGMT:${server.ports.core}`]],
  ];
}));

export const serverIpAddresses: Record<NewServerId, { bmc: string; data: string }> = Object.fromEntries(
  newServerIds.map((id) => [id, { bmc: newServers[id].bmcIp, data: newServers[id].dataIp }]),
) as Record<NewServerId, { bmc: string; data: string }>;

// Keep the scenario surface parallel to Lesson C while exposing per-cable choices for D.
export const devices = newDevices;
export const ports = newPorts;
export const cables = newCables;
export const labelOptions = cableLabelOptions;
export const serverLabelOptions = newServerLabelOptions;

export const scenario = {
  lessonCFinishedActions,
  newServers,
  newServerIds,
  targetPlacements,
  newDevices,
  newPorts,
  newCables,
  newServerLabelOptions,
  cableLabelOptions,
  serverIpAddresses,
  devices,
  ports,
  cables,
  labelOptions,
  serverLabelOptions,
};

export default scenario;
export { outlets } from '../c/scenario';

export function augmentLessonCState(state: LessonCState): LessonCState & {
  devices: LessonCState['devices'] & Record<NewServerId, RackDevice>;
  ports: LessonCState['ports'] & Record<string, Port>;
  cables: LessonCState['cables'] & Record<string, Cable>;
} {
  return {
    ...state,
    devices: { ...clone(state.devices), ...clone(newDevices) },
    ports: { ...clone(state.ports), ...clone(newPorts) },
    cables: { ...clone(state.cables), ...clone(newCables) },
  };
}
