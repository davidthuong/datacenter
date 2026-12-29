import { connectionRecords as fConnectionRecords, createFinishedLessonDState } from '../f/scenario';
import type { State as DState } from '../d/engine';
import type { PowerRecord, ServerId } from './types';

export const connectionRecords = fConnectionRecords;

const rows: Array<[string, ServerId, number, 'pdu-a' | 'pdu-b', number, boolean]> = [
  ['SRV-FS01', 'srv-fs01', 1, 'pdu-a', 1, true],
  ['SRV-FS01', 'srv-fs01', 2, 'pdu-b', 1, true],
  ['SRV-DB01', 'srv-db01', 1, 'pdu-a', 2, true],
  ['SRV-DB01', 'srv-db01', 2, 'pdu-b', 2, true],
  ['SRV-APP02', 'srv-app02', 1, 'pdu-a', 7, true],
  ['SRV-APP02', 'srv-app02', 2, 'pdu-b', 7, true],
  ['SRV-BACKUP01', 'srv-bak01', 1, 'pdu-a', 9, false],
  ['SRV-BACKUP01', 'srv-bak01', 2, 'pdu-b', 9, false],
  ['SRV-APP03', 'srv-app03', 1, 'pdu-a', 10, true],
  ['SRV-APP03', 'srv-app03', 2, 'pdu-b', 10, true],
  ['SRV-WEB01', 'srv-web01', 1, 'pdu-a', 11, true],
  ['SRV-WEB01', 'srv-web01', 2, 'pdu-b', 11, true],
  ['SRV-WEB02', 'srv-web02', 1, 'pdu-a', 12, true],
  ['SRV-WEB02', 'srv-web02', 2, 'pdu-b', 12, true],
];

export const powerRecords: PowerRecord[] = rows.map(([server, deviceId, psu, pduId, outletNumber, mustRun]) => ({
  server,
  deviceId,
  psu: psu as 1 | 2,
  pduId,
  outletNumber,
  outletId: `${pduId}-outlet-${outletNumber}`,
  cableId: `${deviceId === 'srv-fs01' ? 'fs01' : deviceId === 'srv-db01' ? 'db01' : deviceId}-psu${psu}`,
  mustRun,
}));

export const serverIpAddresses: Record<ServerId, { bmc: string; data: string }> = {
  'srv-fs01': { bmc: '', data: '10.20.30.11' },
  'srv-db01': { bmc: '', data: '10.20.30.12' },
  'srv-app02': { bmc: '10.20.99.42', data: '10.20.30.42' },
  'srv-bak01': { bmc: '10.20.99.51', data: '10.20.30.51' },
  'srv-app03': { bmc: '10.20.99.43', data: '10.20.30.43' },
  'srv-web01': { bmc: '10.20.99.61', data: '10.20.30.61' },
  'srv-web02': { bmc: '10.20.99.62', data: '10.20.30.62' },
};

export const serverLoadMa: Record<ServerId, number> = {
  'srv-fs01': 2400,
  'srv-db01': 3000,
  'srv-app02': 2200,
  'srv-bak01': 5000,
  'srv-app03': 2400,
  'srv-web01': 1200,
  'srv-web02': 1200,
};

export const mustRunServers: ServerId[] = [
  'srv-fs01', 'srv-db01', 'srv-app02', 'srv-app03', 'srv-web01', 'srv-web02',
];

export function createFinishedDState(): DState {
  return createFinishedLessonDState();
}

export const defaultScenario = { connectionRecords, powerRecords, serverIpAddresses, serverLoadMa };
export default defaultScenario;
