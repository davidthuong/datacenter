export type PartKind = 'psu' | 'drive';
export type ArrayStatus = 'degraded' | 'rebuilding' | 'optimal' | 'offline';
export type DriveStatus = 'online' | 'failed' | 'available' | 'rebuilding' | 'incompatible' | 'foreign';

export type PartLocation =
  | { type: 'psu-slot'; slot: 1 | 2 }
  | { type: 'bay'; bay: number }
  | { type: 'hand' }
  | { type: 'table' }
  | { type: 'faulty-bin' };

export interface Part {
  id: string;
  kind: PartKind;
  location: PartLocation;
  label: string;
  watts?: number;
  capacityGb?: number;
  interface?: 'SAS' | 'SATA';
  failed: boolean;
  status: DriveStatus | 'installed';
}

export interface Incident {
  code: string;
  message: string;
}

export interface State {
  server: { id: 'srv-db01'; powered: boolean };
  hand: string | null;
  parts: Record<string, Part>;
  cords: { 1: boolean; 2: boolean };
  array: {
    status: ArrayStatus;
    rebuildMinutes: number;
    rebuildBay: number | null;
  };
  locate: number[];
  handles: number[];
  latches: { 1: boolean; 2: boolean };
  ticket: { status: 'open' | 'closed'; note: string };
  incidents: Incident[];
  dataLoss: boolean;
  checkedBmcPsu: boolean;
  checkedDriveInventory: boolean;
  checkedBeforeRemoval: boolean;
  firstRemovalOccurred: boolean;
  drive5PulledWithLocate: boolean;
  drive5PulledWithoutLocate: boolean;
  events: SimEvent[];
  bmcLog: SimEvent[];
}

export type Action =
  | { type: 'unplug_cord' | 'plug_cord' | 'release_latch' | 'pull_psu'; slot: 1 | 2 }
  | { type: 'open_handle' | 'pull_drive'; bay: number }
  | { type: 'take_part'; part: string }
  | { type: 'put_part'; place: 'table' | 'faulty-bin' }
  | { type: 'insert_psu'; slot: 1 | 2 }
  | { type: 'insert_drive'; bay: number }
  | { type: 'bmc_psu' | 'bmc_log' | 'array_show' | 'pd_list' }
  | { type: 'pd_show'; bay: number }
  | { type: 'set_locate'; bay: number; on: boolean }
  | { type: 'wait'; minutes: number }
  | { type: 'close_ticket'; note: string };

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
  prompt?: string;
}

export interface Criterion {
  id: string;
  label: string;
  passed: boolean;
  reasons: string[];
}

export interface Evaluation {
  passed: boolean;
  criteria: Criterion[];
}

export interface Scenario {
  id: string;
  ticket: { id: string; title: string; description: string };
  server: { id: 'srv-db01'; name: string; manufacturer: string; rack: string; rackUnits: string };
  array: { name: string; level: 'RAID 5'; memberBays: number[]; minimumCapacityGb: number; rebuildDurationMinutes: number };
  parts: Part[];
}
