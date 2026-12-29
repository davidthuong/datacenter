import type { Mount, NetworkConfig, State } from './types';
import { parseConfig } from './backup-service';
import { findPartition } from './disks';
import { FSTAB, locate, SERVICE_CONFIG } from './filesystem';
import { entryProblem, fstabText, mountAtBoot, parseFstab, type FstabEntry } from './fstab';
import { BACKUP_CONFIG, backupRecord } from './scenario';
import { dataAtBackupPath } from './system';

/** Comparisons with the records that both the result and the hints need. */

const networkLabels: Record<keyof NetworkConfig, string> = { nic: 'Cổng', ip: 'Địa chỉ IP', prefix: 'Prefix', gateway: 'Gateway', dns: 'DNS', hostname: 'Tên máy' };

export const recordedNetwork: NetworkConfig = {
  nic: backupRecord.nic, ip: backupRecord.ip, prefix: backupRecord.prefix, gateway: backupRecord.gateway, dns: backupRecord.dns, hostname: backupRecord.hostname,
};

export interface NetworkMistake { label: string; actual: string; expected: string }

export function networkMistakes(network: NetworkConfig): NetworkMistake[] {
  return (Object.keys(recordedNetwork) as (keyof NetworkConfig)[])
    .filter((key) => network[key] !== recordedNetwork[key])
    .map((key) => ({ label: networkLabels[key], actual: String(network[key]), expected: String(recordedNetwork[key]) }));
}

export const sameClients = (clients: string[]): boolean => [...new Set(clients)].sort().join() === [...BACKUP_CONFIG.clients].sort().join();

export function isRecordedConfig(text: string | null | undefined): boolean {
  if (typeof text !== 'string') return false;
  const config = parseConfig(text);
  return !('error' in config) && config.repo === BACKUP_CONFIG.repo && config.schedule === BACKUP_CONFIG.schedule && sameClients(config.clients);
}

export type FstabFault = 'system-lines' | 'no-data-line' | 'device-name' | 'wrong-partition' | 'noauto' | 'read-only' | 'broken-line' | 'blocks-boot';

const STABLE_SOURCE = /^(UUID=|LABEL=|\/dev\/disk\/by-(uuid|label)\/)/;
const systemTargets = [['/', 'root'], ['/boot', 'boot'], ['/boot/efi', 'efi']] as const;

function dataLineFault(state: State, entry: FstabEntry): { fault: FstabFault; reason: string } | null {
  const found = findPartition(state, entry.source);
  if (!STABLE_SOURCE.test(entry.source)) return { fault: 'device-name', reason: `Dòng fstab của ${entry.target} dùng ${entry.source}. Tên này có thể chỉ sang ổ khác sau khi khởi động lại; cần UUID hoặc nhãn.` };
  if (found?.id !== 'data') return { fault: 'wrong-partition', reason: `Dòng fstab của ${entry.target} ghi ${entry.source}, không phải phân vùng DATA.` };
  if (entry.options.includes('noauto')) return { fault: 'noauto', reason: `Dòng fstab của ${entry.target} có noauto nên máy không tự gắn DATA.` };
  if (entry.options.filter((option) => option === 'ro' || option === 'rw').at(-1) === 'ro') return { fault: 'read-only', reason: `Dòng fstab của ${entry.target} có ro nên DATA chỉ đọc được.` };
  const problem = entryProblem(state, entry);
  return problem ? { fault: 'broken-line', reason: `Dòng fstab của ${entry.target} không gắn được: ${problem}` } : null;
}

/** A mount that hides a file or directory the server needs, for example a partition mounted on /etc. */
export function hidingMount(state: State): Mount | null {
  const needed = [FSTAB, SERVICE_CONFIG, backupRecord.dataMount, `${backupRecord.dataMount}/repo`, `${backupRecord.dataMount}/config`];
  return needed.map((path) => locate(state, path).mount).find(({ target }) => target !== '/' && target !== backupRecord.dataMount) ?? null;
}

/** Device names swap at every boot, so a line has to work at the next boot and at the one after it. */
function survivesReboots(state: State): boolean {
  return [1, 2].every((boots) => {
    const later = structuredClone(state);
    later.system!.boots += boots;
    return mountAtBoot(later) && dataAtBackupPath(later) && !hidingMount(later);
  });
}

/** Everything wrong with /etc/fstab, worst first. Needs an installed system. */
export function fstabFaults(state: State): { fault: FstabFault; reason: string }[] {
  const { entries } = parseFstab(fstabText(state));
  const lost = systemTargets.filter(([target, id]) => !entries.some((entry) => entry.target === target && findPartition(state, entry.source)?.id === id && !entry.options.includes('noauto') && !entryProblem(state, entry)));
  const faults: { fault: FstabFault; reason: string }[] = [];
  if (lost.length) faults.push({ fault: 'system-lines', reason: `fstab không còn dòng gốc dùng được cho ${lost.map(([target]) => target).join(', ')}.` });
  const dataLine = entries.filter((entry) => entry.target === backupRecord.dataMount).at(-1);
  if (!dataLine) faults.push({ fault: 'no-data-line', reason: `fstab chưa có dòng nào gắn DATA tại ${backupRecord.dataMount}.` });
  const dataFault = dataLine && dataLineFault(state, dataLine);
  if (dataFault) faults.push(dataFault);
  if (dataLine && !dataFault && !survivesReboots(state)) faults.push({ fault: 'blocks-boot', reason: 'Còn một dòng khác trong fstab làm hỏng một trong các lần khởi động tới.' });
  return faults;
}
