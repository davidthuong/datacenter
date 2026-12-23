export type Connection = 'pc' | 'server';
export type ServiceStatus = 'active' | 'inactive' | 'failed';

export interface VirtualFile {
  path: string;
  content: string;
  sizeGb: number;
  kind: 'file' | 'directory';
  owner: string;
  mode: string;
}

export interface OpenDeletedFile {
  path: string;
  sizeGb: number;
  service: string;
}

export interface DiskState {
  capacityGb: number;
  visibleUsedGb: number;
  deletedOpenGb: number;
  usedGb: number;
  percent: number;
}

export interface LogrotateCheck {
  valid: boolean;
  syntaxValid: boolean;
  matched: boolean;
  reason: string;
  projectedMaxGb: number;
}

export interface LessonTicketState {
  status: 'open' | 'closed';
  cause: string;
  notes: string;
}

export type Action =
  | { type: 'command'; line: string }
  | { type: 'save_file'; path: string; content: string }
  | { type: 'close_ticket'; cause: string; notes: string };

export interface SimEvent {
  type: 'info' | 'error' | 'warning';
  code: string;
  message: string;
}

export interface EditorState {
  path: string | null;
  canWrite: boolean;
}

export interface State {
  connection: Connection;
  cwd: string;
  files: Record<string, VirtualFile>;
  deletedOpenFiles: OpenDeletedFile[];
  services: Record<string, ServiceStatus>;
  disk: DiskState;
  webStatus: 200 | 500 | 502;
  sshDowntimeMinutes: number;
  rebooted: boolean;
  userDataDeleted: boolean;
  directoryDeleted: boolean;
  unsafeChange: boolean;
  observedPaths: string[];
  checkedFacts: string[];
  commandHistory: string[];
  editor: EditorState;
  ticket: LessonTicketState;
  lastLogrotate: LogrotateCheck | null;
}

export interface Transition {
  state: State;
  events: SimEvent[];
  ok: boolean;
}

export interface CommandResult extends Transition {
  output: string;
  action?: Action;
  ui?: string;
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

export interface LessonScenario {
  capacityGb: number;
  files: Record<string, VirtualFile>;
  services: Record<string, ServiceStatus>;
  ticket: { id: string; title: string; description: string };
}
