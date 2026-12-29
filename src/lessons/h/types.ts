export type BmcServerId = 'srv-app02' | 'srv-app03' | 'srv-bak01' | 'srv-web01' | 'srv-web02';
export type PowerOp = 'on' | 'soft' | 'force' | 'reset';
export type BootChoice = 'disk' | 'cdrom-once' | 'cdrom-always';
export type VolumeId = 'data' | 'os';
export type InstallerDisk = 'sda' | 'sdb';
export type NicId = 'eno1' | 'eno2';

/** What the remote console of SRV-BACKUP01 is showing. */
export type Screen = 'off' | 'no-boot' | 'installer' | 'install-failed' | 'install-done' | 'os' | 'emergency';

export interface NetworkConfig {
  nic: NicId;
  ip: string;
  prefix: number;
  gateway: string;
  dns: string;
  hostname: string;
}

export type IsoContent = 'linux-12.4' | 'linux-12.4-partial' | 'linux-10.9';

export interface LaptopFile {
  content: IsoContent | 'sha256sums';
  sizeBytes: number;
}

export interface InstallerState {
  network: NetworkConfig | null;
  disk: InstallerDisk | null;
  failure: 'read-error' | 'media-lost' | null;
}

export interface Mount {
  source: 'data';
  target: string;
  readOnly: boolean;
}

export interface BackupConfig {
  repo: string;
  clients: string[];
}

export interface BackupService {
  installed: boolean;
  enabled: boolean;
  status: 'inactive' | 'active' | 'failed';
  /** Configuration read when the service last started, not the file on disk. */
  loaded: BackupConfig | null;
  failure: string | null;
}

export interface BootReport {
  dataAtBackupPath: boolean;
  serviceActive: boolean;
}

export interface InstalledSystem {
  volume: VolumeId;
  version: '12.4' | '10.9';
  network: NetworkConfig;
  hostKey: string;
  /** Boots of this installation. Odd: the system disk is sda. Even: DATA is sda. */
  boots: number;
  /** Files on the system volume, by absolute path. Directories are listed too. */
  files: Record<string, string | null>;
  mounts: Mount[];
  service: BackupService;
  lastBoot: BootReport | null;
  configChangedSinceBoot: boolean;
  checkedSinceBoot: boolean;
}

export interface NewSnapshot {
  time: string;
  clients: number;
}

export interface DataVolume {
  /** False once the array has been overwritten or its repository deleted. */
  intact: boolean;
  filesystem: 'xfs' | 'ext4' | null;
  uuid: string | null;
  label: string | null;
  files: Record<string, string | null>;
  newSnapshots: NewSnapshot[];
  checkedSnapshots: number | null;
}

export type Session =
  | { kind: 'laptop' }
  | { kind: 'hostkey'; host: string }
  | { kind: 'server'; cwd: string };

export type IncidentCode = 'data-destroyed' | 'wrong-server' | 'dirty-shutdown' | 'ip-conflict';

export interface Incident {
  code: IncidentCode;
  targetId: string;
  message: string;
}

export interface State {
  minutes: number;
  openBmc: BmcServerId | null;
  otherServersPowered: Record<Exclude<BmcServerId, 'srv-bak01'>, boolean>;
  media: string | null;
  boot: BootChoice;
  screen: Screen;
  installer: InstallerState;
  installs: number;
  system: InstalledSystem | null;
  data: DataVolume;
  laptopFiles: Record<string, LaptopFile>;
  /** known_hosts lines: comma-separated host names → recorded key fingerprint. */
  knownHostKeys: Record<string, string>;
  session: Session;
  incidents: Incident[];
  ticket: { status: 'open' | 'closed'; notes: string };
}

export type Action =
  | { type: 'open_bmc'; ip: string }
  | { type: 'bmc_power'; op: PowerOp }
  | { type: 'mount_media'; file: string }
  | { type: 'eject_media' }
  | { type: 'set_boot'; choice: BootChoice }
  | { type: 'installer_network'; network: NetworkConfig }
  | { type: 'installer_disk'; disk: InstallerDisk }
  | { type: 'installer_start' }
  | { type: 'console_reboot' }
  | { type: 'console_network'; network: NetworkConfig }
  | { type: 'save_file'; via: 'ssh' | 'console'; path: string; content: string }
  | { type: 'command'; line: string }
  | { type: 'close_ticket'; notes: string };

export interface SimEvent {
  type: 'info' | 'warning' | 'error';
  code: string;
  message: string;
}

export interface Transition {
  state: State;
  events: SimEvent[];
  ok: boolean;
}

export interface CommandResult extends Transition {
  output: string;
  action?: Action;
  /** `edit:<path>` or `view:<path>` asks the UI to open the file editor. */
  ui?: string;
  prompt?: string;
}
