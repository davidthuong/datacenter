export const RACK_HEIGHT_U = 42;
export const PDU_OUTLET_COUNT = 24;
export const PDU_OUTLET_PITCH = 2.85;

export type ConsoleTarget = 'laptop' | 'server' | 'crash-cart';
export type EndpointKind = 'network' | 'bmc' | 'psu';
export type RackPost = 'front-left' | 'front-right' | 'rear-left' | 'rear-right';
export type RailSide = 'left' | 'right';
export type ServerPosition = 'cart' | 'held' | 'rails-out' | 'rails-in';
export type MovableDeviceId = 'srv-app02' | 'srv-fs01' | 'srv-db01' | 'ups-01';
export type AdditionalMovableDeviceId = Exclude<MovableDeviceId, 'srv-app02'>;
export type FixtureId = 'sw-core' | 'sw-mgmt' | 'pdu-a' | 'pdu-b';
export type FixtureSide = 'left' | 'right' | 'top' | 'bottom';

export interface FixtureMount {
  position: 'in' | 'held' | 'shelf';
  screws: Partial<Record<FixtureSide, boolean>>;
}

export interface DeviceMount {
  position: ServerPosition;
  rails: { left?: number; right?: number };
  ears: { left: boolean; right: boolean };
  off?: boolean;
}

export interface RackDevice {
  id: string;
  name: string;
  kind: 'server' | 'switch' | 'pdu' | 'ups';
  startU: number;
  heightU: number;
  powered: boolean;
}

export interface Port {
  id: string;
  name: string;
  deviceId: string;
  kind: EndpointKind;
  vlan?: number;
  shutdown?: boolean;
  connectedTo?: string;
}

export interface Outlet {
  id: string;
  name: string;
  deviceId: string;
  index: number;
  connectedTo?: string;
}

export interface Cable {
  id: string;
  name: string;
  endpointId: string;
  kind: EndpointKind;
  connectedTo?: string;
  label?: string;
}

export interface IpConfig {
  ip?: string;
  prefix?: number;
  gateway?: string;
  method?: string;
  /** Whether this is the saved profile rather than a temporary address. */
  persistent: boolean;
}

export interface Incident {
  code: string;
  message: string;
  targetId?: string;
}

export interface TicketState {
  status: 'open' | 'closed';
  notes: string;
}

export interface RackState {
  heightU: number;
  occupants: Record<number, string>;
}

export interface State {
  rack: RackState;
  devices: Record<string, RackDevice>;
  ports: Record<string, Port>;
  outlets: Record<string, Outlet>;
  cables: Record<string, Cable>;
  /** Cage nuts keyed as `${post}:${u}:${hole}`. */
  nuts: Record<string, boolean>;
  /** Mechanical state for the three initially installed movable devices. */
  mounts: Record<AdditionalMovableDeviceId, DeviceMount>;
  fixtures: Record<FixtureId, FixtureMount>;
  rails: { left?: number; right?: number };
  serverPosition: ServerPosition;
  /** Kept as a convenient compatibility selector: true exactly when serverPosition is rails-in. */
  mounted: boolean;
  helperPresent: boolean;
  ears: { left: boolean; right: boolean };
  poweredOn: boolean;
  console: ConsoleTarget;
  crashCartOpen: boolean;
  bmcIp: IpConfig;
  /** Active address on eth0. It is intentionally separate from dataProfile. */
  dataIp: IpConfig;
  /** Saved NetworkManager profile; changing it does not activate it. */
  dataProfile: IpConfig;
  labels: { server?: string };
  incidents: Incident[];
  ticket: TicketState;
  events?: SimEvent[];
}

export type Action =
  | { type: 'place_nut'; post: RackPost; u: number; hole: 1 | 2 | 3 }
  | { type: 'remove_nut'; post: RackPost; u: number; hole: 1 | 2 | 3 }
  | { type: 'attach_rail'; side: RailSide; u: number; deviceId?: MovableDeviceId }
  | { type: 'detach_rail'; side: RailSide; deviceId?: MovableDeviceId }
  | { type: 'call_helper' }
  | { type: 'lift_server'; deviceId?: MovableDeviceId }
  | { type: 'return_server'; deviceId?: MovableDeviceId }
  | { type: 'seat_server'; deviceId?: MovableDeviceId }
  | { type: 'slide_server'; to: 'in' | 'out'; deviceId?: MovableDeviceId }
  | { type: 'unseat_server'; deviceId?: MovableDeviceId }
  | { type: 'fasten_ear'; side: RailSide; deviceId?: MovableDeviceId }
  | { type: 'unfasten_ear'; side: RailSide; deviceId?: MovableDeviceId }
  | { type: 'connect_cable'; first: string; second: string }
  | { type: 'disconnect_cable'; cableId: string }
  | { type: 'press_power'; deviceId?: MovableDeviceId }
  | { type: 'power_off'; deviceId?: MovableDeviceId }
  | { type: 'open_crash_cart' }
  | { type: 'close_crash_cart' }
  | { type: 'set_bmc_ip'; ip: string; gateway: string }
  | { type: 'select_cable_label'; cableId: string; label: string }
  | { type: 'select_server_label'; label: string }
  | { type: 'close_ticket'; notes: string }
  | { type: 'unscrew_fixture' | 'screw_fixture'; deviceId: FixtureId; side: FixtureSide }
  | { type: 'remove_fixture' | 'shelve_fixture' | 'lift_fixture'; deviceId: FixtureId }
  | { type: 'mount_fixture'; deviceId: FixtureId; u?: number }
  | { type: 'command'; line: string };

export interface SimEvent {
  type: 'info' | 'error' | 'warning';
  code: string;
  message: string;
}

export interface Transition {
  state: State;
  events: SimEvent[];
  ok: boolean;
  output?: string;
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
