import { apply as applyLessonD, createState as createLessonDState } from '../d/engine';
import type { Action as DAction, State as DState } from '../d/engine';
import type { ConnectionRecord, SwitchId } from './types';

const clone = <T>(value: T): T => structuredClone(value);

const networkRows: ConnectionRecord[] = [
  { server: 'SRV-FS01', port: 'NIC1', ip: '10.20.30.11', mac: '024e.4230.0011', switchId: 'sw-core', portNumber: 10, portId: 'sw-core-port-10', vlan: 30, cableId: 'fs01-nic1', expectedLabel: 'SRV-FS01:NIC1 > SW-CORE:10' },
  { server: 'SRV-DB01', port: 'NIC1', ip: '10.20.30.12', mac: '024e.4230.0012', switchId: 'sw-core', portNumber: 11, portId: 'sw-core-port-11', vlan: 30, cableId: 'db01-nic1', expectedLabel: 'SRV-DB01:NIC1 > SW-CORE:11' },
  { server: 'SRV-BACKUP01', port: 'NIC1', ip: '10.20.30.51', mac: '024e.4230.0051', switchId: 'sw-core', portNumber: 12, portId: 'sw-core-port-12', vlan: 30, cableId: 'srv-bak01-nic1', expectedLabel: 'SRV-BACKUP01:NIC1 > SW-CORE:12' },
  { server: 'SRV-APP03', port: 'NIC1', ip: '10.20.30.43', mac: '024e.4230.0043', switchId: 'sw-core', portNumber: 13, portId: 'sw-core-port-13', vlan: 30, cableId: 'srv-app03-nic1', expectedLabel: 'SRV-APP03:NIC1 > SW-CORE:13' },
  { server: 'SRV-WEB01', port: 'NIC1', ip: '10.20.30.61', mac: '024e.4230.0061', switchId: 'sw-core', portNumber: 14, portId: 'sw-core-port-14', vlan: 30, cableId: 'srv-web01-nic1', expectedLabel: 'SRV-WEB01:NIC1 > SW-CORE:14' },
  { server: 'SRV-WEB02', port: 'NIC1', ip: '10.20.30.62', mac: '024e.4230.0062', switchId: 'sw-core', portNumber: 15, portId: 'sw-core-port-15', vlan: 30, cableId: 'srv-web02-nic1', expectedLabel: 'SRV-WEB02:NIC1 > SW-CORE:15' },
  { server: 'SRV-APP02', port: 'NIC1', ip: '10.20.30.42', mac: '024e.4230.0042', switchId: 'sw-core', portNumber: 24, portId: 'sw-core-port-24', vlan: 30, cableId: 'srv-app02-nic1', expectedLabel: 'SRV-APP02:NIC1 > SW-CORE:24' },
  { server: 'SRV-APP02', port: 'BMC', ip: '10.20.99.42', mac: '024e.4299.0042', switchId: 'sw-mgmt', portNumber: 12, portId: 'sw-mgmt-port-12', vlan: 99, cableId: 'srv-app02-bmc', expectedLabel: 'SRV-APP02:BMC > SW-MGMT:12' },
  { server: 'SRV-BACKUP01', port: 'BMC', ip: '10.20.99.51', mac: '024e.4299.0051', switchId: 'sw-mgmt', portNumber: 15, portId: 'sw-mgmt-port-15', vlan: 99, cableId: 'srv-bak01-bmc', expectedLabel: 'SRV-BACKUP01:BMC > SW-MGMT:15' },
  { server: 'SRV-APP03', port: 'BMC', ip: '10.20.99.43', mac: '024e.4299.0043', switchId: 'sw-mgmt', portNumber: 16, portId: 'sw-mgmt-port-16', vlan: 99, cableId: 'srv-app03-bmc', expectedLabel: 'SRV-APP03:BMC > SW-MGMT:16' },
  { server: 'SRV-WEB01', port: 'BMC', ip: '10.20.99.61', mac: '024e.4299.0061', switchId: 'sw-mgmt', portNumber: 17, portId: 'sw-mgmt-port-17', vlan: 99, cableId: 'srv-web01-bmc', expectedLabel: 'SRV-WEB01:BMC > SW-MGMT:17' },
  { server: 'SRV-WEB02', port: 'BMC', ip: '10.20.99.62', mac: '024e.4299.0062', switchId: 'sw-mgmt', portNumber: 18, portId: 'sw-mgmt-port-18', vlan: 99, cableId: 'srv-web02-bmc', expectedLabel: 'SRV-WEB02:BMC > SW-MGMT:18' },
];

export const connectionRecords = networkRows;
export const networkCableIds = networkRows.map((row) => row.cableId);

/** Only these switch ports are part of the lesson's model. */
export const modeledPorts: Record<SwitchId, number[]> = {
  'sw-core': [10, 11, 12, 13, 14, 15, 16, 23, 24, 25],
  'sw-mgmt': [12, 13, 14, 15, 16, 17, 18, 19],
};

export const networkCableLabelOptions: Record<string, string[]> = Object.fromEntries(networkRows.map((row, index) => {
  const switchName = row.switchId === 'sw-core' ? 'SW-CORE' : 'SW-MGMT';
  const otherSwitch = row.switchId === 'sw-core' ? 'SW-MGMT' : 'SW-CORE';
  const alternatePort = row.server === 'SRV-WEB01' && row.port === 'NIC1'
    ? 16
    : row.portNumber === 24 ? 23 : row.portNumber + 1;
  const options = [
    row.expectedLabel,
    `${row.server}:${row.port} > ${switchName}:${alternatePort}`,
    `${row.server}:${row.port === 'BMC' ? 'NIC1' : 'BMC'} > ${switchName}:${row.portNumber}`,
    `${row.server}:${row.port} > ${otherSwitch}:${row.portNumber}`,
  ];
  // Keep the correct answer at a variable position so it cannot be selected by index.
  const rotation = (index + 2) % options.length;
  return [row.cableId, [...options.slice(rotation), ...options.slice(0, rotation)]];
}));

function mechanicalActions(id: string, start: number, height: number): DAction[] {
  return [
    ...(['front-left', 'rear-left', 'front-right', 'rear-right'] as const).flatMap((post) => ([1, 3] as const).map((hole) => ({ type: 'place_nut', post, u: start, hole } as DAction))),
    { type: 'place_nut', post: 'front-left', u: start + height - 1, hole: 2 },
    { type: 'place_nut', post: 'front-right', u: start + height - 1, hole: 2 },
    { type: 'attach_rail', side: 'left', u: start, deviceId: id as never },
    { type: 'attach_rail', side: 'right', u: start, deviceId: id as never },
    { type: 'lift_server', deviceId: id as never },
    { type: 'seat_server', deviceId: id as never },
    { type: 'slide_server', to: 'in', deviceId: id as never },
    { type: 'fasten_ear', side: 'left', deviceId: id as never },
    { type: 'fasten_ear', side: 'right', deviceId: id as never },
  ];
}

const finishedDState = (() => {
  let state = createLessonDState();
  const servers = [
    ['srv-bak01', 16, 4, 9, 9, 15, 12],
    ['srv-app03', 7, 2, 10, 10, 16, 13],
    ['srv-web01', 12, 1, 11, 11, 17, 14],
    ['srv-web02', 13, 1, 12, 12, 18, 15],
  ] as const;
  const doAction = (action: DAction): void => {
    const result = applyLessonD(state, action);
    if (!result.ok) throw new Error(`Lesson D seed action failed: ${action.type}: ${result.output ?? ''}`);
    state = result.state;
  };
  doAction({ type: 'call_helper' });
  for (const [id, start, height, outletA, outletB, mgmt, core] of servers) {
    for (const action of mechanicalActions(id, start, height)) doAction(action);
    doAction({ type: 'connect_cable', first: `${id}-psu1`, second: `pdu-a-outlet-${outletA}` });
    doAction({ type: 'connect_cable', first: `${id}-psu2`, second: `pdu-b-outlet-${outletB}` });
    doAction({ type: 'connect_cable', first: `${id}-bmc`, second: `sw-mgmt-port-${mgmt}` });
    doAction({ type: 'connect_cable', first: `${id}-nic1`, second: `sw-core-port-${core}` });
    doAction({ type: 'press_power', deviceId: id });
    const server = state.devices[id];
    const label = server.name.split(' · ')[0];
    doAction({ type: 'select_cable_label', cableId: `${id}-psu1`, label: `${label}:PSU1 > PDU A:${outletA}` });
    doAction({ type: 'select_cable_label', cableId: `${id}-psu2`, label: `${label}:PSU2 > PDU B:${outletB}` });
    doAction({ type: 'select_cable_label', cableId: `${id}-bmc`, label: `${label}:BMC > SW-MGMT:${mgmt}` });
    doAction({ type: 'select_cable_label', cableId: `${id}-nic1`, label: `${label}:NIC1 > SW-CORE:${core}` });
    doAction({ type: 'select_server_label', deviceId: id as never, label });
  }
  return state;
})();

export function createFinishedLessonDState(): DState {
  return clone(finishedDState);
}

export function sanitizePortNames(state: DState): void {
  for (const port of Object.values(state.ports)) {
    if (port.deviceId !== 'sw-core' && port.deviceId !== 'sw-mgmt') continue;
    const match = port.id.match(/port-(\d+)$/);
    if (match) port.name = `${port.deviceId === 'sw-core' ? 'SW-CORE' : 'SW-MGMT'} · cổng ${match[1]}`;
  }
}

export function expectedConfig(): Record<SwitchId, Record<string, { vlan: number; shutdown: boolean; description?: string }>> {
  const result: Record<SwitchId, Record<string, { vlan: number; shutdown: boolean; description?: string }>> = {
    'sw-core': {}, 'sw-mgmt': {},
  };
  for (const port of modeledPorts['sw-core']) {
    result['sw-core'][`sw-core-port-${port}`] = { vlan: port === 16 || port === 23 ? 20 : 30, shutdown: port === 25 };
  }
  for (const port of modeledPorts['sw-mgmt']) {
    result['sw-mgmt'][`sw-mgmt-port-${port}`] = { vlan: 99, shutdown: port === 14 || port === 19 };
  }
  return result;
}

export const scenario = { connectionRecords, networkCableIds, networkCableLabelOptions };
export default scenario;
