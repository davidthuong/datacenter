import { PDU_OUTLET_COUNT } from './types';
import type { Cable, Outlet, Port, RackDevice } from './types';

const device = (id: string, name: string, kind: RackDevice['kind'], startU: number, heightU: number, powered = true): RackDevice => ({ id, name, kind, startU, heightU, powered });
const port = (id: string, name: string, deviceId: string, kind: Port['kind'], options: Partial<Port> = {}): Port => ({ id, name, deviceId, kind, ...options });
const outlet = (id: string, name: string, deviceId: string, index: number, connectedTo?: string): Outlet => ({ id, name, deviceId, index, ...(connectedTo ? { connectedTo } : {}) });
const cable = (id: string, name: string, endpointId: string, kind: Cable['kind'], connectedTo?: string, label?: string): Cable => ({ id, name, endpointId, kind, ...(connectedTo ? { connectedTo } : {}), ...(label ? { label } : {}) });

export const devices: Record<string, RackDevice> = {
  'ups-01': device('ups-01', 'UPS chính · 2U', 'ups', 1, 2),
  'srv-fs01': device('srv-fs01', 'SRV-FS01 · máy chủ file · 2U', 'server', 10, 2),
  'srv-db01': device('srv-db01', 'SRV-DB01 · máy chủ cơ sở dữ liệu · 2U', 'server', 5, 2),
  'sw-core': device('sw-core', 'SW-CORE · switch dữ liệu · 1U', 'switch', 22, 1),
  'sw-mgmt': device('sw-mgmt', 'SW-MGMT · switch quản trị · 1U', 'switch', 23, 1),
  'pdu-a': device('pdu-a', `PDU A · ${PDU_OUTLET_COUNT} ổ phía sau`, 'pdu', 0, 0),
  'pdu-b': device('pdu-b', `PDU B · ${PDU_OUTLET_COUNT} ổ phía sau`, 'pdu', 0, 0),
  'srv-app02': device('srv-app02', 'SRV-APP02 · server ứng dụng mới · 2U', 'server', 0, 2, false),
};

export const ports: Record<string, Port> = {
  'srv-app02-bmc': port('srv-app02-bmc', 'SRV-APP02 · cổng BMC', 'srv-app02', 'bmc'),
  'srv-app02-nic1': port('srv-app02-nic1', 'SRV-APP02 · NIC1 dữ liệu', 'srv-app02', 'network'),
  'sw-mgmt-port-12': port('sw-mgmt-port-12', 'SW-MGMT · cổng 12 · VLAN 99', 'sw-mgmt', 'network', { vlan: 99 }),
  'sw-mgmt-port-13': port('sw-mgmt-port-13', 'SW-MGMT · cổng 13 · VLAN 99', 'sw-mgmt', 'network', { vlan: 99 }),
  'sw-mgmt-port-14': port('sw-mgmt-port-14', 'SW-MGMT · cổng 14 · VLAN 99 · shutdown', 'sw-mgmt', 'network', { vlan: 99, shutdown: true }),
  'sw-core-port-24': port('sw-core-port-24', 'SW-CORE · cổng 24 · VLAN 30', 'sw-core', 'network', { vlan: 30 }),
  'sw-core-port-23': port('sw-core-port-23', 'SW-CORE · cổng 23 · VLAN 20', 'sw-core', 'network', { vlan: 20 }),
  'sw-core-port-25': port('sw-core-port-25', 'SW-CORE · cổng 25 · shutdown', 'sw-core', 'network', { vlan: 30, shutdown: true }),
  'fs01-nic1-port': port('fs01-nic1-port', 'SRV-FS01 · NIC1 dữ liệu', 'srv-fs01', 'network'),
  'db01-nic1-port': port('db01-nic1-port', 'SRV-DB01 · NIC1 dữ liệu', 'srv-db01', 'network'),
  'sw-core-port-10': port('sw-core-port-10', 'SW-CORE · cổng 10 · VLAN 30', 'sw-core', 'network', { vlan: 30 }),
  'sw-core-port-11': port('sw-core-port-11', 'SW-CORE · cổng 11 · VLAN 30', 'sw-core', 'network', { vlan: 30 }),
};

export const outlets: Record<string, Outlet> = {};
for (const [prefix, label] of [['a', 'PDU A'], ['b', 'PDU B']] as const) {
  for (let index = 1; index <= PDU_OUTLET_COUNT; index += 1) {
    const id = `pdu-${prefix}-outlet-${index}`;
    outlets[id] = outlet(id, `${label} · ổ ${index}`, `pdu-${prefix}`, index);
  }
}

outlets['pdu-a-outlet-1'].connectedTo = 'fs01-psu1';
outlets['pdu-b-outlet-1'].connectedTo = 'fs01-psu2';
outlets['pdu-a-outlet-2'].connectedTo = 'db01-psu1';
outlets['pdu-b-outlet-2'].connectedTo = 'db01-psu2';

export const cables: Record<string, Cable> = {
  'srv-app02-psu1': cable('srv-app02-psu1', 'SRV-APP02:PSU1', 'srv-app02-psu1', 'psu'),
  'srv-app02-psu2': cable('srv-app02-psu2', 'SRV-APP02:PSU2', 'srv-app02-psu2', 'psu'),
  'srv-app02-bmc': cable('srv-app02-bmc', 'SRV-APP02:BMC', 'srv-app02-bmc', 'bmc'),
  'srv-app02-nic1': cable('srv-app02-nic1', 'SRV-APP02:NIC1', 'srv-app02-nic1', 'network'),
  'fs01-nic1': cable('fs01-nic1', 'SRV-FS01:NIC1', 'fs01-nic1-port', 'network', 'sw-core-port-10', 'SRV-FS01:NIC1 > SW-CORE:10'),
  'db01-nic1': cable('db01-nic1', 'SRV-DB01:NIC1', 'db01-nic1-port', 'network', 'sw-core-port-11', 'SRV-DB01:NIC1 > SW-CORE:11'),
  'fs01-psu1': cable('fs01-psu1', 'SRV-FS01:PSU1', 'fs01-psu1', 'psu', 'pdu-a-outlet-1', 'SRV-FS01:PSU1 > PDU A:1'),
  'fs01-psu2': cable('fs01-psu2', 'SRV-FS01:PSU2', 'fs01-psu2', 'psu', 'pdu-b-outlet-1', 'SRV-FS01:PSU2 > PDU B:1'),
  'db01-psu1': cable('db01-psu1', 'SRV-DB01:PSU1', 'db01-psu1', 'psu', 'pdu-a-outlet-2', 'SRV-DB01:PSU1 > PDU A:2'),
  'db01-psu2': cable('db01-psu2', 'SRV-DB01:PSU2', 'db01-psu2', 'psu', 'pdu-b-outlet-2', 'SRV-DB01:PSU2 > PDU B:2'),
};

for (const cableId of ['fs01-nic1', 'db01-nic1'] as const) {
  const target = cables[cableId].connectedTo;
  if (target) ports[target].connectedTo = cableId;
}

export const serverIpAddresses = {
  'srv-fs01': '10.20.30.11',
  'srv-db01': '10.20.30.12',
};

export const labelOptions = [
  'SRV-APP02:PSU1 > PDU A:7',
  'SRV-APP02:PSU1 > PDU B:7',
  'SRV-APP02:PSU2 > PDU A:7',
  'SRV-APP02:PSU2 > PDU B:7',
  'SRV-APP02:BMC > SW-MGMT:12',
  'SRV-APP02:BMC > SW-CORE:24',
  'SRV-APP02:NIC1 > SW-CORE:24',
  'SRV-APP02:NIC1 > SW-CORE:23',
];

export const serverLabelOptions = ['SRV-APP02', 'SRV-APP20', 'SRV-APP01'];

export const railInstructions = [
  'Ray bắt ở U dưới cùng của thiết bị, cần cage nut ở lỗ 1 và lỗ 3 của U đó, trên cả trụ trước và trụ sau.',
  'Tai server bắt vít vào cage nut ở lỗ 2 của U trên, trên hai trụ trước.',
];

export const defaultScenario = { devices, ports, outlets, cables, serverIpAddresses, labelOptions, serverLabelOptions, railInstructions };
export default defaultScenario;
