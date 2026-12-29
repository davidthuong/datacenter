import type { BackupConfig, BmcServerId, DataVolume, IsoContent, LaptopFile, NetworkConfig, NewSnapshot, Repository, State } from './types';

export interface ServerRecord {
  id: BmcServerId;
  name: string;
  bmcIp: string;
  serial: string;
  model: string;
  dataIp: string;
}

export const serverRecords: ServerRecord[] = [
  { id: 'srv-app02', name: 'SRV-APP02', bmcIp: '10.20.99.42', serial: 'NB2-42C1F8', model: 'Nebula N2 General', dataIp: '10.20.30.42' },
  { id: 'srv-app03', name: 'SRV-APP03', bmcIp: '10.20.99.43', serial: 'NB2-43D7M4', model: 'Nebula N2 General', dataIp: '10.20.30.43' },
  { id: 'srv-bak01', name: 'SRV-BACKUP01', bmcIp: '10.20.99.51', serial: 'NB4-51A7K2', model: 'Nebula S4 Storage', dataIp: '10.20.30.51' },
  { id: 'srv-web01', name: 'SRV-WEB01', bmcIp: '10.20.99.61', serial: 'NB1-61E3P9', model: 'Nebula N1 General', dataIp: '10.20.30.61' },
  { id: 'srv-web02', name: 'SRV-WEB02', bmcIp: '10.20.99.62', serial: 'NB1-62E3Q5', model: 'Nebula N1 General', dataIp: '10.20.30.62' },
];

export const backupRecord = {
  ...serverRecords[2],
  hostname: 'srv-backup01',
  nic: 'eno1' as const,
  ip: '10.20.30.51',
  prefix: 24,
  gateway: '10.20.30.1',
  dns: '10.20.10.53',
  os: 'Nebula Linux 12.4 x86_64',
  volumes: [
    { disk: 'VD 0', name: 'DATA', raid: 'RAID 6', size: '39,9 TB' },
    { disk: 'VD 1', name: 'OS', raid: 'RAID 1', size: '480 GB' },
  ],
  dataMount: '/srv/backup',
  service: 'nebula-backup',
  config: '/etc/nebula-backup/nebula-backup.yml',
  savedConfig: 'config/nebula-backup.yml',
  repository: '/srv/backup/repo',
  mirror: 'http://mirror.nebula.lan/iso/',
  schedule: '02:00',
  clients: ['srv-fs01', 'srv-db01', 'srv-app02', 'srv-app03', 'srv-web01', 'srv-web02'],
};
export const BACKUP_ID = 'srv-bak01' as const;
export const BACKUP_NAME = 'SRV-BACKUP01';
export const BACKUP_HOSTNAME = 'srv-backup01';
export const BACKUP_DATA_IP = '10.20.30.51';
export const BACKUP_BMC_IP = '10.20.99.51';
/** Servers that share the data network but have no remote management page in this lesson. */
export const otherHosts = [
  { name: 'srv-fs01', ip: '10.20.30.11' },
  { name: 'srv-db01', ip: '10.20.30.12' },
];
export const LAPTOP_IP = '10.20.10.57';
export const GATEWAY_IP = '10.20.30.1';
export const DATA_UUID = '3b4a1f2c-7f9e-4e8d-a6d1-1b2c3d4e5f60';
export const EFI_UUID = 'A1B2-C3D4';
export const BOOT_UUID = 'b7a4c1d9-2e6f-4a81-9c33-5d7e8f901234';
export const ROOT_UUID = 'e4d8c2b6-1a9f-45cd-8e70-6f5a4b3c2d10';

export const ISO_SIZE = 2_100_000_000;
export const PARTIAL_ISO_SIZE = 1_300_000_000;
export const OLD_ISO_SIZE = 1_900_000_000;
export const CONTENT_HASHES = {
  'linux-12.4': '9d9c5e1a3f0b2d8c7e6f4a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1d',
  'linux-12.4-partial': '4f1be07a92c6d35887aa0d1fe3b5c96240e7d8b1a35c9f02de6471b8c05a3f9e',
  'linux-10.9': '1a3b5c7d9e0f2a4c6e8b0d1f3a5c7e9b1d3f5a7c9e0b2d4f6a8c0e1b3d5f7a9c',
  sha256sums: 'c80e52f7a16b3d94e2075fb8a3d1c6490b7e2f58d6a90c134fe8b7025d39a6c1',
} as const;
export const ISO_12 = 'nebula-linux-12.4-x86_64.iso';
export const ISO_10 = 'nebula-linux-10.9-x86_64.iso';
export const SHA256SUMS_CONTENT = `${CONTENT_HASHES['linux-10.9']}  ${ISO_10}\n${CONTENT_HASHES['linux-12.4']}  ${ISO_12}\n`;

/** A stable old key remains in known_hosts until the learner removes it. */
export const OLD_HOST_KEY = 'SHA256:e8NbT3xKqW6yLs0RvJ2mDgA7hUcP5zFi9oYrE1tVkXw';
export const INSTALL_HOST_KEYS = [
  'SHA256:Q9m1vEw2R3tY4uI5oP6aS7dF8gH9jK0lZxCvBnM1Q2A',
  'SHA256:K4p7sN2xV8cD1fG6hJ9lQ3wE5rT0yU2iO4aS6dF8gHA',
  'SHA256:M8n2bV6cX0zL4kJ1hG5fD9sA3pQ7wE2rT6yU0iO4sAA',
  'SHA256:R5tY9uI3oP7aS1dF6gH0jK4lZ8xC2vB6nM0qW4eE8rA',
  'SHA256:A7sD1fG5hJ9kL3zX7cV1bN5mQ9wE3rT7yU1iO5pP9aA',
  'SHA256:F2gH6jK0lZ4xC8vB2nM6qW0eE4rT8yU2iO6pA0sD4fA',
] as const;

export const BACKUP_CONFIG: BackupConfig = {
  repo: '/srv/backup/repo',
  schedule: '02:00',
  clients: ['srv-fs01', 'srv-db01', 'srv-app02', 'srv-app03', 'srv-web01', 'srv-web02'],
};

function directoryMap(...paths: string[]): Record<string, string | null> {
  return Object.fromEntries(paths.map((path) => [path, null]));
}

export const DATA_CONFIG = [
  'repo: /srv/backup/repo',
  'schedule: "02:00"',
  'clients:',
  ...BACKUP_CONFIG.clients.map((client) => `  - ${client}`),
  '',
].join('\n');

function oldRepository(): Repository {
  return { oldSnapshots: 42, newSnapshots: [], checkedAt: null };
}

/** Old snapshots were made every night at 02:00 from 2026-11-16 on. */
export function snapshotsOf(repository: Repository): NewSnapshot[] {
  const old = Array.from({ length: repository.oldSnapshots }, (_, index) => {
    const date = index < 15 ? `2026-11-${16 + index}` : `2026-12-${String(index - 14).padStart(2, '0')}`;
    return { time: `${date} 02:00`, clients: BACKUP_CONFIG.clients.length };
  });
  return [...old, ...repository.newSnapshots];
}

export function createDataVolume(): DataVolume {
  return {
    filesystem: 'xfs', uuid: DATA_UUID, label: 'backup',
    files: {
      ...directoryMap('/', '/config', '/repo'),
      '/config/nebula-backup.yml': DATA_CONFIG,
    },
    repositories: { '/repo': oldRepository() },
  };
}

export function createLaptopFiles(): Record<string, LaptopFile> {
  return {
    'nebula-linux-10.9-x86_64.iso': { content: 'linux-10.9', sizeBytes: OLD_ISO_SIZE },
    'nebula-linux-12.4-x86_64.iso': { content: 'linux-12.4-partial', sizeBytes: PARTIAL_ISO_SIZE },
    SHA256SUMS: { content: 'sha256sums', sizeBytes: SHA256SUMS_CONTENT.length },
  };
}

export function freshSystemFiles(version: '12.4' | '10.9', network: NetworkConfig): Record<string, string | null> {
  return {
    ...directoryMap('/', '/boot', '/etc', '/home', '/home/admin', '/mnt', '/srv', '/tmp', '/var', '/var/lib'),
    '/etc/os-release': `NAME="Nebula Linux"\nVERSION="${version}"\nID="nebula"\nVERSION_ID="${version}"\nPRETTY_NAME="Nebula Linux ${version}"\n`,
    '/etc/hostname': `${network.hostname}\n`,
    '/etc/resolv.conf': `nameserver ${network.dns}\n`,
    '/etc/fstab': [
      `UUID=${ROOT_UUID}  /          xfs   defaults    0 0`,
      `UUID=${BOOT_UUID}  /boot      xfs   defaults    0 0`,
      `UUID=${EFI_UUID}  /boot/efi  vfat  umask=0077  0 2`,
      '',
    ].join('\n'),
  };
}

export function createInitialState(): State {
  return {
    minutes: 0,
    openBmc: null,
    otherServersPowered: {
      'srv-app02': true, 'srv-app03': true, 'srv-web01': true, 'srv-web02': true,
    },
    media: null,
    boot: 'disk',
    screen: 'no-boot',
    installer: { network: null, disk: null, failure: null },
    installs: 0,
    systems: {},
    system: null,
    data: createDataVolume(),
    laptopFiles: createLaptopFiles(),
    knownHostKeys: {
      'srv-fs01,10.20.30.11': 'SHA256:u7Hc2mXq9TzLwE4rBvN1sYkP6dGfJ8aRoC3iWbQeZtM',
      'srv-db01,10.20.30.12': 'SHA256:Zk5pWn8RfD1yVtQ7gLxB3hMcSe6uJaXoT9iKrE2wNbY',
      'srv-backup01,10.20.30.51': OLD_HOST_KEY,
    },
    session: { kind: 'laptop' },
    incidents: [],
    ticket: { status: 'open', notes: '' },
  };
}

/** Content of the attached image, or null when the virtual drive is empty. */
export function attachedImage(state: State): IsoContent | null {
  const file = state.media ? state.laptopFiles[state.media] : undefined;
  return file && file.content !== 'sha256sums' ? file.content : null;
}

export function nextHostKey(installs: number): string {
  return INSTALL_HOST_KEYS[installs % INSTALL_HOST_KEYS.length];
}
