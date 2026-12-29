import type { PartitionId, State } from './types';
import { BOOT_UUID, EFI_UUID, ROOT_UUID } from './scenario';
import { locate } from './filesystem';
import { wipeVolume } from './machine';

export interface Partition {
  id: PartitionId;
  /** `sda1`, without /dev/. */
  name: string;
  size: string;
  type: string | null;
  label: string | null;
  uuid: string | null;
}
export interface Disk { name: 'sda' | 'sdb'; size: string; holds: 'system' | 'data' | 'nothing'; partitions: Partition[] }

/** Device names follow the order in which the controller answered: the system disk is sda on odd boots only. */
export function disks(state: State): Disk[] {
  const system = state.system!;
  const systemFirst = system.boots % 2 === 1;
  const systemName = systemFirst ? 'sda' : 'sdb';
  const otherName = systemFirst ? 'sdb' : 'sda';
  // lsblk counts in powers of 1024: 480 GB and 39,9 TB of the records are 447.1G and 36.3T here.
  const [small, large] = ['447.1G', '36.3T'];
  const onData = system.volume === 'data';
  const systemDisk: Disk = {
    name: systemName, size: onData ? large : small, holds: 'system', partitions: [
      { id: 'efi', name: `${systemName}1`, size: '512M', type: 'vfat', label: null, uuid: EFI_UUID },
      { id: 'boot', name: `${systemName}2`, size: '1G', type: 'xfs', label: null, uuid: BOOT_UUID },
      { id: 'root', name: `${systemName}3`, size: onData ? large : '445.6G', type: 'xfs', label: null, uuid: ROOT_UUID },
    ],
  };
  const { filesystem, label, uuid } = state.data;
  const otherDisk: Disk = onData
    ? { name: otherName, size: small, holds: 'nothing', partitions: [] }
    : { name: otherName, size: large, holds: 'data', partitions: [{ id: 'data', name: `${otherName}1`, size: large, type: filesystem, label, uuid }] };
  return systemFirst ? [systemDisk, otherDisk] : [otherDisk, systemDisk];
}

export const partitions = (state: State): Partition[] => disks(state).flatMap((disk) => disk.partitions);
export const partition = (state: State, id: PartitionId): Partition => partitions(state).find((item) => item.id === id)!;

/** Finds the partition that `/dev/sdb1`, `UUID=…`, `LABEL=…` or `/dev/disk/by-…/…` means right now. */
export function findPartition(state: State, source: string): Partition | null {
  const text = source.replace(/^\/dev\/disk\/by-uuid\//, 'UUID=').replace(/^\/dev\/disk\/by-label\//, 'LABEL=').replaceAll('"', '');
  const all = partitions(state);
  if (text.startsWith('UUID=')) return all.find((item) => item.uuid !== null && item.uuid === text.slice(5)) ?? null;
  if (text.startsWith('LABEL=')) return all.find((item) => item.label !== null && item.label === text.slice(6)) ?? null;
  return all.find((item) => `/dev/${item.name}` === text) ?? null;
}

const targetsOf = (state: State, id: PartitionId) => state.system!.mounts.filter((mount) => mount.source === id).map((mount) => mount.target);

function table(rows: string[][]): string {
  const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => row[column].length)));
  return rows.map((row) => row.map((cell, column) => cell.padEnd(widths[column])).join(' ').trimEnd()).join('\n');
}

export function lsblk(state: State, withFilesystems: boolean): string {
  const rows = [withFilesystems ? ['NAME', 'FSTYPE', 'LABEL', 'UUID', 'MOUNTPOINTS'] : ['NAME', 'SIZE', 'TYPE', 'MOUNTPOINTS']];
  for (const disk of disks(state)) {
    rows.push(withFilesystems ? [disk.name, '', '', '', ''] : [disk.name, disk.size, 'disk', '']);
    disk.partitions.forEach((item, index) => {
      const name = `${index === disk.partitions.length - 1 ? '└─' : '├─'}${item.name}`;
      const targets = targetsOf(state, item.id).join(',');
      rows.push(withFilesystems ? [name, item.type ?? '', item.label ?? '', item.uuid ?? '', targets] : [name, item.size, 'part', targets]);
    });
  }
  return table(rows);
}

export function blkid(state: State): string {
  return partitions(state).filter((item) => item.type)
    .map((item) => `/dev/${item.name}:${item.label ? ` LABEL="${item.label}"` : ''} UUID="${item.uuid}" TYPE="${item.type}"`).join('\n');
}

export function df(state: State, path: string | null): string {
  const mounts = path === null ? state.system!.mounts : [locate(state, path).mount];
  const usage: Record<PartitionId, [string, string, string]> = {
    root: ['3.2G', '443G', '1%'], boot: ['310M', '650M', '33%'], efi: ['8.1M', '504M', '2%'],
    data: Object.values(state.data.repositories).some((repository) => repository.oldSnapshots > 0) ? ['28.4T', '7.9T', '79%'] : ['255G', '36.1T', '1%'],
  };
  return table([['Filesystem', 'Size', 'Used', 'Avail', 'Use%', 'Mounted on'], ...mounts.map((mount) => {
    const item = partition(state, mount.source);
    return [`/dev/${item.name}`, item.size, ...usage[mount.source], mount.target];
  })]);
}

export function findmnt(state: State, target: string | null): string {
  const rows = state.system!.mounts.filter((mount) => target === null || mount.target === target).map((mount) => {
    const item = partition(state, mount.source);
    return [mount.target, `/dev/${item.name}`, item.type ?? '', mount.readOnly ? 'ro,relatime' : 'rw,relatime'];
  });
  return rows.length ? table([['TARGET', 'SOURCE', 'FSTYPE', 'OPTIONS'], ...rows]) : '';
}

/** `mkfs.xfs`, `mkfs.ext4` and `wipefs -a`. Returns what the tool prints and whether anything was erased. */
export function eraseDevice(state: State, tool: 'mkfs.xfs' | 'mkfs.ext4' | 'wipefs', device: string, options: { force: boolean; label: string | null }): { erased: boolean; output: string } {
  const refused = (output: string) => ({ erased: false, output });
  const wholeDisk = disks(state).find((disk) => `/dev/${disk.name}` === device);
  const item = findPartition(state, device);
  if (!wholeDisk && !item) return refused(`${tool}: ${device}: No such file or directory`);
  const onSystem = wholeDisk ? wholeDisk.holds === 'system' : item!.id !== 'data';
  const inUse = onSystem ? (wholeDisk ? true : targetsOf(state, item!.id).length > 0) : targetsOf(state, 'data').length > 0;
  if (inUse) {
    if (tool === 'wipefs') return refused(`wipefs: error: ${device}: probing initialization failed: Device or resource busy`);
    return refused(tool === 'mkfs.xfs' ? `mkfs.xfs: ${device} contains a mounted filesystem` : `${device} is mounted; will not make a filesystem here!`);
  }
  if (onSystem || wholeDisk?.holds === 'nothing') return refused(`${tool} ${device}: bài này không mô phỏng việc định dạng ổ đó.`);
  const { filesystem, label } = state.data;
  const content = wholeDisk ? 'a partition table (gpt)' : filesystem && `an existing filesystem (${filesystem})`;
  if (content && !options.force && tool === 'mkfs.xfs') return refused(`mkfs.xfs: ${device} appears to contain ${content}.\nmkfs.xfs: Use the -f option to force overwrite.`);
  if (content && !options.force && tool === 'mkfs.ext4') return refused(`${device} contains ${wholeDisk ? content : `a ${filesystem} file system${label ? ` labelled '${label}'` : ''}`}\nProceed anyway? (y,N) N`);
  wipeVolume(state, 'data', `Mảng DATA bị ${tool} xoá. Mất toàn bộ bản backup cũ.`);
  if (tool === 'wipefs') return { erased: true, output: `${device}: 4 bytes were erased at offset 0x00000000 (${filesystem ?? 'gpt'})` };
  state.data.filesystem = tool === 'mkfs.xfs' ? 'xfs' : 'ext4';
  state.data.uuid = `5f0c${state.minutes.toString(16).padStart(4, '0')}-7b1d-4c2e-9a64-0d8e6f7a1b3c`;
  state.data.label = options.label;
  state.data.files = { '/': null };
  return { erased: true, output: `Đã tạo hệ thống file ${state.data.filesystem} mới trên ${device}.\nUUID=${state.data.uuid}` };
}
