import type { Action as DAction, State as DState } from '../d/engine';
import type { CommandResult, Criterion, Evaluation, Incident, SimEvent, Transition } from '../c/types';

export type { CommandResult, Criterion, Evaluation, Incident, SimEvent, Transition };
export type BaseAction = DAction;

export type SwitchId = 'sw-core' | 'sw-mgmt';
export type CliMode = 'laptop' | 'exec' | 'config' | 'interface';
export type CableFault = 'loose' | 'broken';

export interface SwitchConfig {
  vlan: number;
  shutdown: boolean;
  description?: string;
}

export interface FState extends DState {
  switchRunning: Record<SwitchId, Record<string, SwitchConfig>>;
  switchStartup: Record<SwitchId, Record<string, SwitchConfig>>;
  cableFaults: Record<string, CableFault | undefined>;
  checkedBeforeChange: boolean;
  inspectionPerformed: boolean;
  firstConnectivityChange: boolean;
  connectivityRevision: number;
  verified: boolean;
  verifiedTargets: Record<string, boolean>;
  cliTarget: SwitchId | 'laptop';
  cliMode: CliMode;
  cliInterface?: string;
  logs: Record<SwitchId, string[]>;
  /** Simulated minute for newly generated log entries; starts at 08:00. */
  logMinutes: Record<SwitchId, number>;
}

export type State = FState;

export type Action = BaseAction
  | { type: 'test_cable'; cableId: string }
  | { type: 'replace_cable'; cableId: string };

export type FTransition = Transition & { state: State };
export type FCommandResult = Omit<CommandResult, 'action'> & { state: State; action?: Action };
export type FEvaluation = Evaluation & { criteria: Criterion[] };

export interface ConnectionRecord {
  server: string;
  port: 'NIC1' | 'BMC';
  ip: string;
  mac: string;
  switchId: SwitchId;
  portNumber: number;
  portId: string;
  vlan: number;
  cableId: string;
  expectedLabel: string;
}
