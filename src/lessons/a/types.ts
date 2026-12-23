export type DriveInterface = 'SAS' | 'SATA';
export type DriveStatus = 'available' | 'online' | 'failed' | 'rebuilding' | 'incompatible' | 'unconfigured' | 'foreign';
export type ArrayStatus = 'degraded' | 'rebuilding' | 'optimal' | 'offline';

export interface Drive {
  id: string;
  serial: string;
  capacityGb: number;
  interface: DriveInterface;
  status: DriveStatus;
}

export interface Scenario {
  id: string;
  title: string;
  server: { name: string; manufacturer: string; sizeU: number; rack: string; rackUnits: string; slotCount: number };
  startTimeMinutes: number;
  array: { name: string; level: 'RAID 5'; memberSlots: number[]; interface: DriveInterface; minCapacityGb: number; rebuildDurationMinutes: number };
  drives: (Drive & { slot: number | null })[];
  backup: { timeMinutes: number; status: 'success' | 'failed' };
  ticket: { id: string; title: string; description: string };
  initialLogs: { timeMinutes: number; message: string }[];
  simplificationNote: string;
}

export interface Slot { index: number; driveId: string | null; locate: boolean }
export interface SimEvent { type: 'info' | 'error'; code: string; message: string; timeMinutes: number }
export interface PullRecord {
  slot: number;
  driveId: string;
  original: boolean;
  member: boolean;
  viewedBefore: boolean;
  backupCheckedBefore: boolean;
  locateEnabled: boolean;
  timeMinutes: number;
}
export interface State {
  scenario: Scenario;
  timeMinutes: number;
  slots: Slot[];
  drives: Record<string, Drive>;
  inventoryDriveIds: string[];
  removedDriveIds: string[];
  array: { status: ArrayStatus; rebuildMinutes: number; rebuildSlot: number | null };
  shareStatus: 'up' | 'down';
  dataLoss: boolean;
  restoredToMinutes: number | null;
  backupChecked: boolean;
  viewedSlots: number[];
  pulls: PullRecord[];
  hasPulledHealthyDrive: boolean;
  bmcLog: SimEvent[];
  ticket: { status: 'open' | 'closed'; serial: string; notes: string };
}

export type Action =
  | { type: 'view_bmc_log' }
  | { type: 'check_backup' }
  | { type: 'view_drive'; slot: number }
  | { type: 'set_locate'; slot: number; enabled: boolean }
  | { type: 'pull_drive'; slot: number }
  | { type: 'insert_drive'; slot: number; driveId: string }
  | { type: 'advance_time'; minutes: number }
  | { type: 'restore_backup' }
  | { type: 'submit_ticket'; serial: string; notes: string };

export interface Transition { state: State; events: SimEvent[]; ok: boolean }
export interface Evaluation {
  passed: boolean;
  criteria: { id: 'service' | 'safety' | 'record'; passed: boolean; reasons: string[] }[];
}
export interface CommandResult extends Transition { output: string; action?: Action }
