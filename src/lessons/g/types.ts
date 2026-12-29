import type { Action as DAction, State as DState } from '../d/engine';
import type { CommandResult, Criterion, Evaluation, Transition } from '../c/types';

export type ServerId = 'srv-fs01' | 'srv-db01' | 'srv-app02' | 'srv-bak01' | 'srv-app03' | 'srv-web01' | 'srv-web02';
export type PduId = 'pdu-a' | 'pdu-b';
export type Action = DAction
  | { type: 'cut_feed' }
  | { type: 'restore_feed' }
  | { type: 'reset_breaker'; pduId: PduId };

export interface PowerRecord {
  server: string;
  deviceId: ServerId;
  psu: 1 | 2;
  pduId: PduId;
  outletNumber: number;
  outletId: string;
  cableId: string;
  mustRun: boolean;
}

export interface GState extends DState {
  /** Whether feed A is currently cut. */
  feedCut: boolean;
  /** Whether each PDU breaker has tripped. */
  breakerTripped: Record<PduId, boolean>;
  /** PSU plugs that are connected but still loose at the server end. */
  loosePsus: Record<string, boolean>;
  /** PDUs successfully read by the terminal. */
  pduRead: Record<PduId, boolean>;
  /** Revision of the last accepted operational change. */
  changeRevision: number;
  /** Revision at which each PDU was last successfully read. */
  observedPduRevision: Record<PduId, number>;
  /** Whether the current/last cut passed its in-cut connectivity check. */
  duringVerified: boolean;
  /** Data addresses seen OK during the current/last cut. */
  duringObservedIps: string[];
  /** Addresses seen OK during the final post-change check. */
  finalObservedIps: string[];
  /** Result of the most recently completed cut's connectivity check. */
  lastCutDuring: boolean;
  /** Readiness result for each cut, in chronological order. */
  readyByCut: boolean[];
  /** Human-readable readiness failures for each cut. */
  readyReasonsByCut: string[][];
  /** Number of times feed A has been cut. */
  cutCount: number;
  /** Whether both PDU reads completed before the first cut. */
  checkedBeforeCut: boolean;
  /** Highest observed PDU B load while feed A was cut. */
  peakLoadMa: number;
  /** Revision at which the final twelve-address check completed. */
  finalRevision: number;
  /** Active SSH target, if the laptop is inside a server shell. */
  sshSession?: ServerId;
}

export type State = GState;
export type GTransition = Transition & { state: State };
export type GCommandResult = CommandResult & { state: State; action?: Action };
export type GEvaluation = Evaluation & { criteria: Criterion[] };

export interface PduStatus {
  live: boolean;
  feedLive: boolean;
  breakerTripped: boolean;
  installed: boolean;
  milliamps: number;
}

export interface PsuStatus {
  live: boolean;
  pduId?: PduId;
  outletNumber?: number;
  milliamps: number;
}
