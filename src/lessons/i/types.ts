export type ServerId = 'app05' | 'app06';
export type Psu = 1 | 2;
export type Cpu = 'A' | 'B';
export type SlotNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type SlotId = `${Cpu}${SlotNumber}`;

export type DimmPlace =
  | { type: 'slot'; slot: SlotId; locked: boolean }
  | { type: 'hand' }
  | { type: 'table' }
  | { type: 'faulty-bin' };

export interface Dimm {
  id: string;
  partNumber: string;
  label: string;
  sizeGb: number;
  generation: 'DDR4' | 'DDR5';
  kind: 'RDIMM' | 'LRDIMM';
  speed: number;
  ranks: number;
  faulty: boolean;
  place: DimmPlace;
}

export type SlotStatus = 'ok' | 'disabled' | 'misplaced' | 'empty';

/** What the memory check of the last start found in one slot. `dimm` is set unless the slot is 'empty'. */
export interface SlotReport {
  status: SlotStatus;
  dimm: Pick<Dimm, 'id' | 'partNumber' | 'sizeGb' | 'generation' | 'kind' | 'speed' | 'ranks'> | null;
}

export interface MemoryReport {
  slots: Record<SlotId, SlotReport>;
  totalGb: number;
  /** MT/s; null when the machine stopped at the memory check. */
  speed: number | null;
  /** Locked modules at that start, as "A1:dimm-a1,…"; a different layout makes the next start take 9 minutes. */
  layout: string;
}

export type LogLevel = 'info' | 'warning' | 'critical';
export interface LogEntry { at: string; level: LogLevel; text: string; open: boolean }

export type Power = 'running' | 'halted' | 'off';
export interface Server {
  power: Power;
  cords: Record<Psu, boolean>;
  locator: boolean;
  inPool: boolean;
  sessions: number;
  /** Start of the operating system, in minutes from 2026-12-16 09:00 (negative: earlier). */
  osSince: number;
  log: LogEntry[];
  memory: MemoryReport;
}

export type BmcPage = 'overview' | 'log' | 'memory' | 'power';
export type PowerOp = 'on' | 'soft' | 'force' | 'reset';
export type IncidentCode =
  | 'users-cut' | 'service-down' | 'dirty-off' | 'wrong-cord' | 'lid-live' | 'dimm-live' | 'no-esd' | 'no-shroud' | 'open-run';
export interface Incident { code: IncidentCode; message: string; minute: number }

export interface State {
  minutes: number;
  servers: Record<ServerId, Server>;
  /** Physical state of SRV-APP05; SRV-APP06 never leaves the rack. */
  railOut: boolean;
  lidOn: boolean;
  shroudOn: boolean;
  strapOn: boolean;
  /** Every module of SRV-APP05 and the parts table. */
  dimms: Record<string, Dimm>;
  shell: 'laptop' | ServerId;
  bmc: { server: ServerId; page: BmcPage } | null;
  facts: {
    /** SRV-APP05 before its first stop. */
    readLog: boolean;
    readSlots: boolean;
    /** null until SRV-APP05 stops for the first time. */
    diagnosedBeforeStop: boolean | null;
    /** Memory of SRV-APP05 looked at since its last start. */
    memoryChecked: boolean;
    /** Value at the last time SRV-APP05 became ACTIVE. */
    joinedChecked: boolean;
    app06Stopped: boolean;
  };
  incidents: Incident[];
  ticket: { status: 'open' | 'closed'; note: string };
}

export type Action =
  | { type: 'command'; line: string }
  | { type: 'wait'; minutes: number }
  | { type: 'open_bmc'; ip: string }
  | { type: 'view_bmc'; page: BmcPage }
  | { type: 'bmc_power'; op: PowerOp }
  | { type: 'handle_log' }
  | { type: 'set_locator'; server: ServerId; on: boolean }
  | { type: 'press_power'; server: ServerId }
  | { type: 'unplug_cord' | 'plug_cord'; server: ServerId; psu: Psu }
  | { type: 'slide_out' | 'slide_in'; server: ServerId }
  | { type: 'set_strap'; on: boolean }
  | { type: 'remove_lid' | 'replace_lid' | 'remove_shroud' | 'replace_shroud' }
  | { type: 'release_dimm' | 'pull_dimm' | 'insert_dimm' | 'press_dimm'; slot: SlotId }
  | { type: 'take_dimm'; dimm: string }
  | { type: 'put_dimm'; place: 'table' | 'faulty-bin' }
  | { type: 'close_ticket'; note: string };

export interface SimEvent { type: 'info' | 'warning' | 'error'; code: string; message: string }

/** `events` always ends with the message the learner sees. Refused: ok false and the same state. */
export interface Transition { state: State; events: SimEvent[]; ok: boolean; output: string }
export interface CommandResult extends Transition { action?: Action; prompt?: string }

export interface Criterion { id: string; label: string; passed: boolean; reasons: string[] }
export interface Evaluation { passed: boolean; criteria: Criterion[] }

export type ViewName = 'front' | 'rear' | 'inside' | 'cpu1' | 'cpu2' | 'table' | 'all';
