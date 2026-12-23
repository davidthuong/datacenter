import {
  apply as applyLessonC,
  devicePowerState as lessonCDevicePowerState,
  isAction as lessonCIsAction,
  linkStatus as lessonCLinkStatus,
  ping as lessonCPing,
  prompt as lessonCPrompt,
  runCommand as runLessonCCommand,
} from '../c/engine';
import type {
  Action as LessonCAction,
  Cable,
  CommandResult as LessonCCommandResult,
  DeviceMount,
  Evaluation as LessonCEvaluation,
  Incident,
  RackDevice,
  SimEvent,
  State as LessonCState,
  Transition,
} from '../c/types';
import {
  augmentLessonCState,
  createLessonCFinishedState,
  newServerIds,
  newServers,
  targetPlacements,
} from './scenario';
import type { NewServerId } from './scenario';

export type DMovableDeviceId = LessonCState['devices'][string] extends never
  ? never
  : 'srv-app02' | 'srv-fs01' | 'srv-db01' | 'ups-01' | NewServerId;
export type DServerId = Exclude<DMovableDeviceId, 'srv-fs01' | 'srv-db01' | 'ups-01'>;

export type State = LessonCState & {
  devices: Record<string, RackDevice>;
  mounts: Record<string, DeviceMount>;
  labels: Record<string, string | undefined>;
};

export type Action = LessonCAction
  | { type: 'attach_rail'; side: 'left' | 'right'; u: number; deviceId: DMovableDeviceId }
  | { type: 'detach_rail'; side: 'left' | 'right'; deviceId: DMovableDeviceId }
  | { type: 'lift_server' | 'return_server' | 'seat_server' | 'unseat_server' | 'press_power' | 'power_off'; deviceId: DMovableDeviceId }
  | { type: 'slide_server'; to: 'in' | 'out'; deviceId: DMovableDeviceId }
  | { type: 'fasten_ear' | 'unfasten_ear'; side: 'left' | 'right'; deviceId: DMovableDeviceId }
  | { type: 'select_server_label'; deviceId: NewServerId; label: string };

const NEW_IDS = new Set<string>(newServerIds);
const DEVICE_ACTIONS = new Set([
  'attach_rail', 'detach_rail', 'lift_server', 'return_server', 'seat_server', 'slide_server',
  'unseat_server', 'fasten_ear', 'unfasten_ear', 'press_power', 'power_off',
]);
const POSTS = ['front-left', 'front-right', 'rear-left', 'rear-right'] as const;
const RAIL_HOLES = [1, 3] as const;

type DynamicState = State;

type NewDeviceAction =
  | { type: 'attach_rail'; side: 'left' | 'right'; u: number; deviceId: NewServerId }
  | { type: 'detach_rail'; side: 'left' | 'right'; deviceId: NewServerId }
  | { type: 'lift_server' | 'return_server' | 'seat_server' | 'unseat_server' | 'press_power' | 'power_off'; deviceId: NewServerId }
  | { type: 'slide_server'; to: 'in' | 'out'; deviceId: NewServerId }
  | { type: 'fasten_ear' | 'unfasten_ear'; side: 'left' | 'right'; deviceId: NewServerId };

type LabelState = Record<string, string | undefined>;

const clone = <T>(value: T): T => structuredClone(value);

function asDynamic(state: LessonCState): DynamicState {
  return state as DynamicState;
}

function event(type: SimEvent['type'], code: string, message: string): SimEvent {
  return { type, code, message };
}

function fail(state: DynamicState, code: string, message: string, output = message): Transition {
  return { state, events: [event('error', code, message)], ok: false, output };
}

function pass(state: DynamicState, output = '', events: SimEvent[] = []): Transition {
  return { state, events, ok: true, output };
}

function deviceName(state: DynamicState, deviceId: string): string {
  return state.devices[deviceId]?.name.split(' · ')[0] ?? deviceId;
}

function deviceHeight(state: DynamicState, deviceId: string): number {
  return state.devices[deviceId]?.heightU ?? 2;
}

function deviceWeight(_state: DynamicState, deviceId: string): number {
  if (NEW_IDS.has(deviceId)) return newServers[deviceId as NewServerId].weightKg;
  if (deviceId === 'srv-app02') return 24;
  return 0;
}

function isNewId(value: unknown): value is NewServerId {
  return typeof value === 'string' && NEW_IDS.has(value);
}

function mountPosition(state: DynamicState, deviceId: DMovableDeviceId): LessonCState['serverPosition'] {
  if (deviceId === 'srv-app02') return state.serverPosition;
  return state.mounts[deviceId]?.position ?? 'cart';
}

function setPosition(state: DynamicState, deviceId: NewServerId, position: LessonCState['serverPosition']): void {
  const device = state.devices[deviceId];
  const mount = state.mounts[deviceId];
  const previousStart = device.startU;
  const rails = mount.rails;
  const nextStart = position === 'rails-in' || position === 'rails-out' ? rails.left ?? rails.right : undefined;
  if (previousStart > 0) {
    for (let u = previousStart; u < previousStart + device.heightU; u += 1) {
      if (state.rack.occupants[u] === deviceId) delete state.rack.occupants[u];
    }
  }
  mount.position = position;
  if (nextStart !== undefined) {
    device.startU = nextStart;
    for (let u = nextStart; u < nextStart + device.heightU; u += 1) state.rack.occupants[u] = deviceId;
  } else {
    device.startU = 0;
  }
}

function range(start: number, height: number): number[] {
  return Array.from({ length: height }, (_, index) => start + index);
}

function nutKey(post: string, u: number, hole: number): string {
  return `${post}:${u}:${hole}`;
}

function railPosts(side: 'left' | 'right'): [typeof POSTS[number], typeof POSTS[number]] {
  return side === 'left' ? ['front-left', 'rear-left'] : ['front-right', 'rear-right'];
}

function serverOnRails(state: DynamicState, deviceId: DMovableDeviceId): boolean {
  return mountPosition(state, deviceId) === 'rails-out' || mountPosition(state, deviceId) === 'rails-in';
}

function serverIn(state: DynamicState, deviceId: DMovableDeviceId): boolean {
  return mountPosition(state, deviceId) === 'rails-in';
}

function allRails(state: DynamicState): Array<{ deviceId: string; side: 'left' | 'right'; u: number }> {
  const result: Array<{ deviceId: string; side: 'left' | 'right'; u: number }> = [];
  for (const [deviceId, mount] of Object.entries(state.mounts)) {
    for (const side of ['left', 'right'] as const) {
      const u = mount.rails[side];
      if (u !== undefined) result.push({ deviceId, side, u });
    }
  }
  for (const side of ['left', 'right'] as const) {
    const u = state.rails[side];
    if (u !== undefined) result.push({ deviceId: 'srv-app02', side, u });
  }
  return result;
}

function occupies(state: DynamicState, startU: number, heightU: number): string | undefined {
  return range(startU, heightU).map((u) => state.rack.occupants[u]).find(Boolean);
}

function attachNewRail(state: DynamicState, side: 'left' | 'right', u: number, deviceId: NewServerId): Transition {
  const name = deviceName(state, deviceId);
  const mount = state.mounts[deviceId];
  if (serverOnRails(state, deviceId)) return fail(state, 'server-on-rails', `Không thể di chuyển ray của ${name} khi ${name} đang nằm trên ray; hãy nhấc ${name} khỏi ray trước.`);
  if (mount.rails[side] !== undefined) return fail(state, 'rail-already-attached', `Ray phía này của ${name} đã được gắn; hãy tháo ray của ${name} trước.`);
  const height = deviceHeight(state, deviceId);
  if (!Number.isInteger(u) || u < 1 || u + height - 1 > state.rack.heightU) return fail(state, 'outside-rack', `Vị trí ray của ${name} nằm ngoài rack.`);
  const otherRail = allRails(state).find((rail) => rail.deviceId !== deviceId
    && range(u, height).some((candidate) => range(rail.u, deviceHeight(state, rail.deviceId)).includes(candidate)));
  if (otherRail) return fail(state, 'overlap', `Không thể gắn ray cho ${name}: ray của ${deviceName(state, otherRail.deviceId)} chồng lên vùng U${u}–U${u + height - 1}; hãy tháo ray của ${deviceName(state, otherRail.deviceId)} trước.`);
  const occupant = occupies(state, u, height);
  if (occupant) return fail(state, 'overlap', `Không thể gắn ray cho ${name}: vị trí U${u}–U${u + height - 1} chồng lên ${deviceName(state, occupant)}; hãy dọn vị trí trước.`);
  const [front, rear] = railPosts(side);
  if (!RAIL_HOLES.every((hole) => state.nuts[nutKey(front, u, hole)] && state.nuts[nutKey(rear, u, hole)])) {
    return fail(state, 'missing-rail-nuts', `Vít không bắt được ray của ${name}: thiếu cage nut tại lỗ bắt ray.`);
  }
  mount.rails[side] = u;
  return pass(state, `Đã gắn ray ${side === 'left' ? 'trái' : 'phải'} cho ${name} tại U${u}.`, [event('info', 'rail-attached', `Đã gắn ray cho ${name}.`)]);
}

function detachNewRail(state: DynamicState, side: 'left' | 'right', deviceId: NewServerId): Transition {
  const name = deviceName(state, deviceId);
  const mount = state.mounts[deviceId];
  if (serverOnRails(state, deviceId)) return fail(state, 'server-on-rails', `Không thể tháo ray của ${name} khi ${name} đang nằm trên ray; hãy nhấc ${name} khỏi ray trước.`);
  if (mount.rails[side] === undefined) return fail(state, 'rail-missing', `Ray phía này của ${name} chưa được gắn.`);
  delete mount.rails[side];
  return pass(state, `Đã tháo ray ${side === 'left' ? 'trái' : 'phải'} của ${name}.`, [event('info', 'rail-detached', `Đã tháo ray của ${name}.`)]);
}

function heldDevice(state: DynamicState): DMovableDeviceId | undefined {
  if (state.serverPosition === 'held') return 'srv-app02';
  return newServerIds.find((id) => state.mounts[id]?.position === 'held');
}

function liftNew(state: DynamicState, deviceId: NewServerId): Transition {
  const name = deviceName(state, deviceId);
  const held = heldDevice(state);
  if (held && held !== deviceId) return fail(state, 'device-held', `Hãy đặt ${deviceName(state, held)} ${held === 'srv-app02' ? 'lên xe đẩy' : 'lên chỗ riêng trên giá'} trước khi nâng ${name}.`);
  if (state.mounts[deviceId].position !== 'cart') return fail(state, 'wrong-position', `Chỉ có thể nâng ${name} khi ${name} đang ở trên giá nhận hàng.`);
  state.mounts[deviceId].position = 'held';
  if (deviceWeight(state, deviceId) > 18 && !state.helperPresent) {
    const message = `Nâng ${name} một mình rất dễ chấn thương hoặc làm rơi thiết bị.`;
    if (!state.incidents.some((incident) => incident.code === 'lifted-alone' && incident.targetId === deviceId)) {
      state.incidents.push({ code: 'lifted-alone', message, targetId: deviceId });
    }
    return pass(state, `Đã nâng ${name}. Cảnh báo: ${message}`, [event('warning', 'lifted-alone', `Nâng ${name} một mình.`)]);
  }
  return pass(state, `Đã nâng ${name} khỏi giá nhận hàng${state.helperPresent ? ' với đồng nghiệp hỗ trợ' : ''}.`, [event('info', 'server-lifted', `Đã nâng ${name}.`)]);
}

function returnNew(state: DynamicState, deviceId: NewServerId): Transition {
  const name = deviceName(state, deviceId);
  if (state.mounts[deviceId].position !== 'held') return fail(state, 'wrong-position', `${name} không đang được giữ để đặt lại lên giá nhận hàng.`);
  setPosition(state, deviceId, 'cart');
  return pass(state, `Đã đặt ${name} trở lại giá nhận hàng.`, [event('info', 'server-returned', `${name} đã rời rack.`)]);
}

function seatNew(state: DynamicState, deviceId: NewServerId): Transition {
  const name = deviceName(state, deviceId);
  if (state.mounts[deviceId].position !== 'held') return fail(state, 'wrong-position', `Cần nâng ${name} khỏi giá nhận hàng trước khi đặt lên ray.`);
  const rails = state.mounts[deviceId].rails;
  if (rails.left === undefined || rails.right === undefined || rails.left !== rails.right) return fail(state, 'rails-misaligned', `${name} không nằm được: hai ray chưa đủ hoặc lệch nhau.`);
  setPosition(state, deviceId, 'rails-out');
  return pass(state, `Đã đặt ${name} lên hai ray tại U${rails.left}–U${rails.left + deviceHeight(state, deviceId) - 1}; ${name} vẫn đang kéo ra.`, [event('info', 'server-seated', `${name} đã nằm trên ray.`)]);
}

function slideNew(state: DynamicState, deviceId: NewServerId, to: 'in' | 'out'): Transition {
  const name = deviceName(state, deviceId);
  const mount = state.mounts[deviceId];
  if (to === 'in') {
    if (mount.position !== 'rails-out') return fail(state, 'not-pulled-out', `${name} chưa ở trạng thái kéo ra để đẩy vào.`);
    setPosition(state, deviceId, 'rails-in');
    return pass(state, `Đã đẩy ${name} vào hết ray.`, [event('info', 'server-slid-in', `${name} đã đẩy vào hết.`)]);
  }
  if (mount.position !== 'rails-in') return fail(state, 'not-slid-in', `${name} chưa được đẩy vào hết ray.`);
  if (mount.ears.left || mount.ears.right) return fail(state, 'ears-fastened', `Phải tháo vít tai của ${name} trước khi kéo ${name} ra.`);
  if (Object.values(state.cables).some((cable) => ownerOfCable(cable.id) === deviceId && cable.connectedTo)) return fail(state, 'cables-connected', `Phải rút hết dây của ${name} trước khi kéo ${name} ra.`);
  setPosition(state, deviceId, 'rails-out');
  return pass(state, `Đã kéo ${name} ra khỏi rack.`, [event('info', 'server-slid-out', `${name} đã kéo ra.`)]);
}

function unseatNew(state: DynamicState, deviceId: NewServerId): Transition {
  const name = deviceName(state, deviceId);
  if (state.mounts[deviceId].position !== 'rails-out') return fail(state, 'wrong-position', `Chỉ có thể nhấc ${name} khi đang kéo ra trên ray.`);
  const held = heldDevice(state);
  if (held && held !== deviceId) return fail(state, 'device-held', `Hãy đặt ${deviceName(state, held)} ${held === 'srv-app02' ? 'lên xe đẩy' : 'lên chỗ riêng trên giá'} trước khi nhấc ${name}.`);
  setPosition(state, deviceId, 'held');
  if (deviceWeight(state, deviceId) > 18 && !state.helperPresent) {
    const message = `Nhấc ${name} một mình rất dễ chấn thương hoặc làm rơi thiết bị.`;
    if (!state.incidents.some((incident) => incident.code === 'lifted-alone' && incident.targetId === deviceId)) {
      state.incidents.push({ code: 'lifted-alone', message, targetId: deviceId });
    }
    return pass(state, `Đã nhấc ${name} khỏi ray. Cảnh báo: ${message}`, [event('warning', 'lifted-alone', `Nhấc ${name} một mình.`)]);
  }
  return pass(state, `Đã nhấc ${name} khỏi ray${state.helperPresent ? ' với đồng nghiệp hỗ trợ' : ''}.`, [event('info', 'server-unseated', `${name} đã rời ray.`)]);
}

function fastenNewEar(state: DynamicState, side: 'left' | 'right', deviceId: NewServerId): Transition {
  const name = deviceName(state, deviceId);
  const mount = state.mounts[deviceId];
  if (!serverIn(state, deviceId)) return fail(state, 'not-slid-in', `Phải đẩy ${name} vào hết ray trước khi vặn tai.`);
  if (mount.ears[side]) return fail(state, 'ear-already-fastened', `Tai ${name} phía này đã được vặn vít.`);
  const railU = mount.rails[side];
  const topU = railU === undefined ? undefined : railU + deviceHeight(state, deviceId) - 1;
  const post = `front-${side}`;
  if (railU === undefined || topU === undefined || !state.nuts[nutKey(post, topU, 2)]) return fail(state, 'missing-ear-nut', `Vít không bắt được tai ${name}: hãy đặt cage nut ở lỗ 2 của U${topU ?? '?'} trước.`);
  mount.ears[side] = true;
  return pass(state, `Đã vặn vít tai ${name} phía ${side === 'left' ? 'trái' : 'phải'}.`, [event('info', 'ear-fastened', `Đã vặn vít tai ${name}.`)]);
}

function unfastenNewEar(state: DynamicState, side: 'left' | 'right', deviceId: NewServerId): Transition {
  const name = deviceName(state, deviceId);
  const mount = state.mounts[deviceId];
  if (!serverIn(state, deviceId)) return fail(state, 'not-slid-in', `Phải để ${name} ở trong ray để tháo vít tai.`);
  if (!mount.ears[side]) return fail(state, 'ear-not-fastened', `Tai ${name} phía này chưa được vặn vít.`);
  mount.ears[side] = false;
  return pass(state, `Đã tháo vít tai ${name} phía ${side === 'left' ? 'trái' : 'phải'}.`, [event('info', 'ear-unfastened', `Đã tháo vít tai ${name}.`)]);
}

function ownerOfCable(cableId: string): DMovableDeviceId | undefined {
  if (cableId.startsWith('srv-app02-')) return 'srv-app02';
  if (cableId.startsWith('fs01-')) return 'srv-fs01';
  if (cableId.startsWith('db01-')) return 'srv-db01';
  const match = newServerIds.find((id) => cableId.startsWith(`${id}-`));
  return match;
}

function endpointKind(state: DynamicState, id: string): 'network' | 'bmc' | 'psu' | undefined {
  if (state.cables[id]) return state.cables[id].kind;
  if (state.ports[id]) return state.ports[id].kind;
  if (state.outlets[id]) return 'psu';
  return undefined;
}

function endpointOccupied(state: DynamicState, id: string): boolean {
  return Boolean(state.ports[id]?.connectedTo || state.outlets[id]?.connectedTo || state.cables[id]?.connectedTo);
}

function cableForEndpoint(state: DynamicState, endpointId: string): Cable | undefined {
  return Object.values(state.cables).find((cable) => cable.endpointId === endpointId);
}

function fixtureForEndpoint(state: DynamicState, endpointId: string): 'sw-core' | 'sw-mgmt' | 'pdu-a' | 'pdu-b' | undefined {
  const endpoint = state.ports[endpointId] ?? state.outlets[endpointId];
  const id = endpoint?.deviceId;
  return id === 'sw-core' || id === 'sw-mgmt' || id === 'pdu-a' || id === 'pdu-b' ? id : undefined;
}

function fixtureReady(state: DynamicState, deviceId: 'sw-core' | 'sw-mgmt' | 'pdu-a' | 'pdu-b'): boolean {
  const mount = state.fixtures[deviceId];
  return mount.position === 'in' && Object.values(mount.screws).every(Boolean);
}

function clearConnection(state: DynamicState, cableId: string): void {
  const cable = state.cables[cableId];
  if (!cable?.connectedTo) return;
  const target = cable.connectedTo;
  if (state.ports[cable.endpointId]?.connectedTo === target) state.ports[cable.endpointId].connectedTo = undefined;
  if (state.ports[target]?.connectedTo === cableId) state.ports[target].connectedTo = undefined;
  if (state.outlets[cable.endpointId]?.connectedTo === cableId) state.outlets[cable.endpointId].connectedTo = undefined;
  if (state.outlets[target]?.connectedTo === cableId) state.outlets[target].connectedTo = undefined;
  cable.connectedTo = undefined;
}

function connectNewCable(state: DynamicState, first: string, second: string): Transition {
  const firstCable = state.cables[first];
  const secondCable = state.cables[second];
  const firstEndpointCable = cableForEndpoint(state, first);
  const secondEndpointCable = cableForEndpoint(state, second);
  const cable = firstCable ?? secondCable ?? firstEndpointCable ?? secondEndpointCable;
  if (!cable) return fail(state, 'unknown-cable', 'Không tìm thấy dây cáp.');
  const target = firstCable ? (secondCable?.endpointId ?? second)
    : secondCable ? (firstEndpointCable?.endpointId ?? first)
      : firstEndpointCable ? second : first;
  const owner = ownerOfCable(cable.id);
  if (owner && owner !== 'srv-app02' && !serverIn(state, owner)) return fail(state, 'not-mounted', `${deviceName(state, owner)} chưa đẩy vào hết ray; hãy đặt ${deviceName(state, owner)} lên ray và trượt vào trước khi cắm dây.`);
  const sourceFixture = fixtureForEndpoint(state, cable.endpointId);
  const targetFixture = fixtureForEndpoint(state, target);
  if ((sourceFixture && !fixtureReady(state, sourceFixture)) || (targetFixture && !fixtureReady(state, targetFixture))) {
    const fixture = sourceFixture && !fixtureReady(state, sourceFixture) ? sourceFixture : targetFixture;
    return fail(state, 'not-mounted', `${fixture} chưa ở trong rack với đủ vít; hãy lắp và vặn đủ hai vít trước khi cắm dây.`);
  }
  const validTarget = cable.kind === 'psu'
    ? Boolean(state.outlets[target])
    : Boolean(state.ports[target] && (state.ports[target].deviceId === 'sw-core' || state.ports[target].deviceId === 'sw-mgmt') && endpointKind(state, target) === 'network');
  if (!validTarget) return fail(state, 'wrong-endpoint', `Không thể nối dây của ${owner ? deviceName(state, owner) : 'thiết bị'} vào đây; hãy chọn đúng loại ổ hoặc cổng.`);
  if (cable.connectedTo || endpointOccupied(state, target)) return fail(state, 'occupied', 'Ổ hoặc cổng đang có dây; hãy rút dây đó trước.');
  cable.connectedTo = target;
  if (state.ports[cable.endpointId]) state.ports[cable.endpointId].connectedTo = target;
  if (state.ports[target]) state.ports[target].connectedTo = cable.id;
  if (state.outlets[target]) state.outlets[target].connectedTo = cable.id;
  const targetName = state.ports[target]?.name ?? state.outlets[target]?.name ?? target;
  return pass(state, `Đã nối ${cable.name} → ${targetName}.`, [event('info', 'cable-connected', `Đã nối ${cable.name}.`)]);
}

function hasPowerFeed(state: DynamicState, deviceId: NewServerId): boolean {
  return Object.values(state.cables).some((cable) => {
    if (ownerOfCable(cable.id) !== deviceId || cable.kind !== 'psu' || !cable.connectedTo) return false;
    const outlet = state.outlets[cable.connectedTo];
    const pdu = outlet?.deviceId;
    return pdu === 'pdu-a' || pdu === 'pdu-b' ? fixtureReady(state, pdu) : false;
  });
}

function newDevicePowerState(state: DynamicState, deviceId: NewServerId): boolean {
  return Boolean(state.devices[deviceId]?.powered && hasPowerFeed(state, deviceId));
}

function linkUp(state: DynamicState, cableId: string): boolean {
  const cable = state.cables[cableId];
  const target = cable?.connectedTo ? state.ports[cable.connectedTo] : undefined;
  const source = cable ? state.ports[cable.endpointId] : undefined;
  const fixture = target ? target.deviceId : undefined;
  const switchReady = fixture === 'sw-core' || fixture === 'sw-mgmt' ? fixtureReady(state, fixture) : false;
  return Boolean(cable?.connectedTo && target && source && !target.shutdown && !source.shutdown && switchReady);
}

function newServerByIp(ip: string): { id: NewServerId; kind: 'bmc' | 'data' } | undefined {
  for (const id of newServerIds) {
    if (newServers[id].bmcIp === ip) return { id, kind: 'bmc' };
    if (newServers[id].dataIp === ip) return { id, kind: 'data' };
  }
  return undefined;
}

export function connectedTo(state: State, endpointId: string): string | undefined {
  const dynamic = asDynamic(state);
  if (dynamic.cables[endpointId]) return dynamic.cables[endpointId].connectedTo;
  return dynamic.ports[endpointId]?.connectedTo ?? dynamic.outlets[endpointId]?.connectedTo;
}

export function portConnection(state: State, portId: string): string | undefined {
  return asDynamic(state).ports[portId]?.connectedTo;
}

export function outletConnection(state: State, outletId: string): string | undefined {
  return asDynamic(state).outlets[outletId]?.connectedTo;
}

export function occupantAtU(state: State, u: number): string | undefined {
  return asDynamic(state).rack.occupants[u];
}

export function devicePowerState(state: State, deviceId: string): boolean {
  const dynamic = asDynamic(state);
  if (isNewId(deviceId)) return newDevicePowerState(dynamic, deviceId);
  return lessonCDevicePowerState(state, deviceId);
}

export function linkStatus(state: State, endpointId: string): { up: boolean; vlan?: number; connectedTo?: string } {
  const dynamic = asDynamic(state);
  if (!newServerIds.some((id) => endpointId.startsWith(`${id}-`))) return lessonCLinkStatus(state, endpointId);
  const port = dynamic.ports[endpointId];
  const connected = connectedTo(state, endpointId);
  return { up: Boolean(connected && linkUp(dynamic, endpointId)), vlan: port?.vlan, ...(connected ? { connectedTo: connected } : {}) };
}

export function ping(state: State, ip: string, from: 'laptop' | 'server' = 'laptop'): { success: boolean; reason: string } {
  const dynamic = asDynamic(state);
  const target = newServerByIp(ip);
  if (!target) return lessonCPing(state, ip, from);
  const cableId = `${target.id}-${target.kind === 'bmc' ? 'bmc' : 'nic1'}`;
  const cable = dynamic.cables[cableId];
  const targetPort = cable?.connectedTo ? dynamic.ports[cable.connectedTo] : undefined;
  const expectedVlan = target.kind === 'bmc' ? 99 : 30;
  const powered = target.kind === 'bmc' ? hasPowerFeed(dynamic, target.id) : newDevicePowerState(dynamic, target.id);
  const success = powered && linkUp(dynamic, cableId) && targetPort?.vlan === expectedVlan;
  return success ? { success: true, reason: 'reachable' } : { success: false, reason: 'request timed out' };
}

function pressPowerNew(state: DynamicState, deviceId: NewServerId): Transition {
  const name = deviceName(state, deviceId);
  if (!serverIn(state, deviceId) || !hasPowerFeed(state, deviceId)) return fail(state, 'power-required', `${name} cần được đẩy vào hết ray và có ít nhất một dây nguồn trước khi bật.`);
  state.devices[deviceId].powered = true;
  return pass(state, `Đã bấm nút nguồn ${name}.`, [event('info', 'server-powered-on', `${name} đã bật.`)]);
}

function powerOffNew(state: DynamicState, deviceId: NewServerId): Transition {
  const name = deviceName(state, deviceId);
  if (!serverIn(state, deviceId)) return fail(state, 'power-required', `Cần đẩy ${name} vào hết ray trước khi tắt nguồn ${name}.`);
  if (!state.devices[deviceId].powered) return fail(state, 'server-already-off', `${name} đã tắt nguồn.`);
  state.devices[deviceId].powered = false;
  return pass(state, `Đã tắt nguồn ${name}.`, [event('info', 'server-powered-off', `${name} đã tắt nguồn.`)]);
}

function addIncident(state: DynamicState, code: string, message: string, targetId: string): void {
  if (!state.incidents.some((incident) => incident.code === code && incident.targetId === targetId)) {
    state.incidents.push({ code, message, targetId });
  }
}

function disconnectNewCable(state: DynamicState, cableId: string): Transition {
  const cable = state.cables[cableId];
  if (!cable) return fail(state, 'unknown-cable', 'Không tìm thấy dây cáp.');
  if (!cable.connectedTo) return fail(state, 'not-connected', 'Dây này chưa được cắm.');
  const owner = ownerOfCable(cableId);
  const wasPowered = owner && isNewId(owner) ? newDevicePowerState(state, owner) : false;
  const wasLinkUp = cable.kind !== 'psu' && linkUp(state, cableId);
  clearConnection(state, cableId);
  if (owner && isNewId(owner)) {
    if (cable.kind === 'psu' && wasPowered && !hasPowerFeed(state, owner)) {
      state.devices[owner].powered = false;
      addIncident(state, 'server-power-unplugged', `${deviceName(state, owner)} mất toàn bộ nguồn.`, owner);
    }
    if (cable.kind !== 'psu' && wasLinkUp && state.devices[owner].powered) {
      addIncident(state, 'server-network-unplugged', `${deviceName(state, owner)} mất đường mạng.`, owner);
    }
  }
  return pass(state, `Đã rút ${cable.name}.`, [event('warning', 'cable-disconnected', `Đã rút ${cable.name}.`)]);
}

function isExactObject(item: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(item).length === keys.length && keys.every((key) => key in item);
}

function isNewDeviceAction(value: unknown): value is NewDeviceAction {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  if (!DEVICE_ACTIONS.has(item.type as string) || !isNewId(item.deviceId)) return false;
  if (item.type === 'attach_rail') return isExactObject(item, ['type', 'side', 'u', 'deviceId']) && (item.side === 'left' || item.side === 'right') && Number.isInteger(item.u);
  if (item.type === 'detach_rail' || item.type === 'fasten_ear' || item.type === 'unfasten_ear') return isExactObject(item, ['type', 'side', 'deviceId']) && (item.side === 'left' || item.side === 'right');
  if (item.type === 'slide_server') return isExactObject(item, ['type', 'to', 'deviceId']) && (item.to === 'in' || item.to === 'out');
  return isExactObject(item, ['type', 'deviceId']);
}

export function isAction(value: unknown): value is Action {
  if (!value || typeof value !== 'object') return false;
  if (isNewDeviceAction(value)) return true;
  const item = value as Record<string, unknown>;
  if (item.type === 'select_server_label' && isNewId(item.deviceId)) {
    return isExactObject(item, ['type', 'deviceId', 'label']) && typeof item.label === 'string';
  }
  return lessonCIsAction(value);
}

function isNewLabelAction(action: Action): action is { type: 'select_server_label'; deviceId: NewServerId; label: string } {
  return action.type === 'select_server_label' && 'deviceId' in action && isNewId(action.deviceId);
}

function applyNewAction(next: DynamicState, action: Action): Transition | undefined {
  if (isNewDeviceAction(action)) {
    switch (action.type) {
      case 'attach_rail': return attachNewRail(next, action.side, action.u, action.deviceId);
      case 'detach_rail': return detachNewRail(next, action.side, action.deviceId);
      case 'lift_server': return liftNew(next, action.deviceId);
      case 'return_server': return returnNew(next, action.deviceId);
      case 'seat_server': return seatNew(next, action.deviceId);
      case 'slide_server': return slideNew(next, action.deviceId, action.to);
      case 'unseat_server': return unseatNew(next, action.deviceId);
      case 'fasten_ear': return fastenNewEar(next, action.side, action.deviceId);
      case 'unfasten_ear': return unfastenNewEar(next, action.side, action.deviceId);
      case 'press_power': return pressPowerNew(next, action.deviceId);
      case 'power_off': return powerOffNew(next, action.deviceId);
      default: return undefined;
    }
  }
  if (isNewLabelAction(action)) {
    next.labels[action.deviceId] = action.label;
    return pass(next, `Đã dán nhãn tên ${deviceName(next, action.deviceId)}.`);
  }
  return undefined;
}

/** U values covered by a new server's rails, for the Lesson C rules that do not know these machines. */
function newRailAt(state: DynamicState, uFrom: number, height: number, side?: 'left' | 'right'): NewServerId | undefined {
  const wanted = range(uFrom, height);
  return newServerIds.find((id) => (['left', 'right'] as const).some((railSide) => {
    if (side && side !== railSide) return false;
    const u = state.mounts[id].rails[railSide];
    return u !== undefined && range(u, deviceHeight(state, id)).some((candidate) => wanted.includes(candidate));
  }));
}

/**
 * Lesson C's engine only tracks its own devices, so anything that touches the space,
 * the cage nuts or the hands used by a new server is checked here before delegating.
 */
function guardLessonC(state: DynamicState, action: Action): Transition | undefined {
  const picksUp = action.type === 'lift_server' || action.type === 'unseat_server'
    || action.type === 'lift_fixture' || action.type === 'remove_fixture';
  const held = newServerIds.find((id) => state.mounts[id].position === 'held');
  if (picksUp && held) return fail(state, 'device-held', `Hãy đặt ${deviceName(state, held)} lên chỗ riêng trên giá nhận hàng hoặc lên ray trước.`);

  if (action.type === 'attach_rail') {
    const other = newRailAt(state, action.u, 2);
    if (other) return fail(state, 'overlap', `Không thể gắn ray: ray của ${deviceName(state, other)} chồng lên vùng U${action.u}–U${action.u + 1}; hãy tháo ray của ${deviceName(state, other)} trước.`);
  }
  if (action.type === 'mount_fixture' && action.u !== undefined) {
    const other = newRailAt(state, action.u, 1);
    if (other) return fail(state, 'overlap', `Không thể lắp tại U${action.u}: ray của ${deviceName(state, other)} đang ở đó; hãy chọn U trống.`);
  }
  if (action.type === 'remove_nut' && state.nuts[nutKey(action.post, action.u, action.hole)]) {
    const side = action.post.endsWith('left') ? 'left' : 'right';
    const user = newServerIds.find((id) => {
      const mount = state.mounts[id];
      const railU = mount.rails[side];
      if (railU === undefined) return false;
      if (action.hole !== 2) return action.u === railU;
      return action.post.startsWith('front-') && mount.ears[side] && action.u === railU + deviceHeight(state, id) - 1;
    });
    if (user) {
      return fail(state, 'nut-in-use', action.hole === 2
        ? `Cage nut đang giữ vít tai ${deviceName(state, user)}; hãy mở vít tai trước của ${deviceName(state, user)}.`
        : `Cage nut đang giữ ray của ${deviceName(state, user)}; hãy tháo ray trước của ${deviceName(state, user)}.`);
    }
  }
  return undefined;
}

function applyInternal(next: DynamicState, action: Action): Transition {
  const newAction = applyNewAction(next, action);
  if (newAction) return newAction;
  const blocked = guardLessonC(next, action);
  if (blocked) return blocked;
  if (action.type === 'connect_cable') {
    const cable = next.cables[action.first] ?? next.cables[action.second] ?? cableForEndpoint(next, action.first) ?? cableForEndpoint(next, action.second);
    if (cable && isNewId(ownerOfCable(cable.id))) return connectNewCable(next, action.first, action.second);
  }
  if (action.type === 'disconnect_cable' && isNewId(ownerOfCable(action.cableId))) return disconnectNewCable(next, action.cableId);
  if (action.type === 'select_cable_label') {
    if (next.cables[action.cableId] && isNewId(ownerOfCable(action.cableId))) {
      next.cables[action.cableId].label = action.label;
      return pass(next, 'Đã dán nhãn dây.');
    }
  }
  if (action.type === 'close_ticket') return closeTicket(next, action.notes);
  if (action.type === 'command') return executeCommand(next, action.line);
  const result = applyLessonC(next, action as LessonCAction);
  return { ...result, state: asDynamic(result.state) };
}

export function createState(): State {
  const state = asDynamic(augmentLessonCState(createLessonCFinishedState()));
  state.ticket = { status: 'open', notes: '' };
  state.helperPresent = false;
  for (const id of newServerIds) {
    state.devices[id] = clone({ ...newServers[id], kind: 'server', startU: 0, powered: false });
    state.mounts[id] = { position: 'cart', rails: {}, ears: { left: false, right: false } };
  }
  // The D state has the same fields as C; these extra keys are only data on the existing maps.
  state.labels = { ...state.labels } as LabelState;
  return state;
}

export function apply(state: State, action: Action): Transition {
  if (!isAction(action)) return fail(state, 'invalid-action', 'Thao tác không hợp lệ.');
  if (state.ticket.status === 'closed') return fail(state, 'ticket-closed', 'Ticket đã đóng. Hãy làm lại từ đầu.');
  const next = clone(state) as DynamicState;
  const result = applyInternal(next, action);
  if (!result.ok) return { ...result, state };
  return { ...result, state: result.state as State };
}

function closeTicket(state: DynamicState, notes: string): Transition {
  if (!notes.trim()) return fail(state, 'notes-required', 'Ghi chú không được để trống.');
  const oneReachable = newServerIds.some((id) => devicePowerState(state, id)
    && (ping(state, newServers[id].bmcIp).success || ping(state, newServers[id].dataIp).success));
  if (!oneReachable) return fail(state, 'ticket-not-ready', 'Cần ít nhất một server mới đã bật và có đường mạng ping được từ laptop.');
  state.ticket = { status: 'closed', notes: notes.trim() };
  return pass(state, 'Đã đóng ticket.', [event('info', 'ticket-closed', 'Ticket đã được đóng.')]);
}

function executeCommand(state: DynamicState, line: string): LessonCCommandResult {
  const trimmed = line.trim();
  const tokens = trimmed.split(/\s+/);
  const commandTokens = tokens[0] === 'sudo' ? tokens.slice(1) : tokens;
  if (commandTokens[0] === 'ping' && commandTokens.length === 2 && newServerByIp(commandTokens[1])) {
    const result = ping(state, commandTokens[1], state.console === 'laptop' ? 'laptop' : 'server');
    const output = result.success ? `64 bytes from ${commandTokens[1]}: icmp_seq=0 ttl=64 time=1 ms` : `ping: ${commandTokens[1]}: ${result.reason}`;
    return { state, events: [], ok: true, output, action: { type: 'command', line }, prompt: prompt(state) };
  }
  const result = runLessonCCommand(state, line);
  return { ...result, state: asDynamic(result.state), prompt: prompt(state) };
}

export function runCommand(state: State, line: string): LessonCCommandResult {
  if (state.ticket.status === 'closed') return { state, events: [event('error', 'ticket-closed', 'Ticket đã đóng. Hãy làm lại từ đầu.')], ok: false, output: 'Ticket đã đóng. Hãy làm lại từ đầu.', prompt: prompt(state) };
  const next = clone(state) as DynamicState;
  const result = executeCommand(next, line);
  if (!result.ok) return { ...result, state };
  return { ...result, state: result.state as State, action: result.action ?? { type: 'command', line }, prompt: prompt(result.state as State) };
}

const expectedCableTargets: Record<string, string> = Object.fromEntries(newServerIds.flatMap((id) => {
  const server = newServers[id];
  return [
    [`${id}-psu1`, `pdu-a-outlet-${server.outlets.a}`],
    [`${id}-psu2`, `pdu-b-outlet-${server.outlets.b}`],
    [`${id}-bmc`, `sw-mgmt-port-${server.ports.mgmt}`],
    [`${id}-nic1`, `sw-core-port-${server.ports.core}`],
  ];
}));

function expectedServerLabel(id: NewServerId): string {
  return newServers[id].name.split(' · ')[0];
}

function installationReasons(state: DynamicState): { passed: boolean; reasons: string[] } {
  const reasons: string[] = [];
  for (const id of newServerIds) {
    const mount = state.mounts[id];
    const expected = targetPlacements[id];
    const ok = mount.position === 'rails-in' && mount.rails.left === expected && mount.rails.right === expected
      && mount.ears.left && mount.ears.right && state.devices[id].startU === expected;
    if (!ok) reasons.push(`${deviceName(state, id)}: cần U${expected}–U${expected + deviceHeight(state, id) - 1}, hai ray cùng U, đẩy vào hết và vặn đủ hai tai.`);
  }
  return reasons.length === 0
    ? { passed: true, reasons: ['Cả bốn server đều đúng vị trí, có đủ hai ray, đã đẩy vào hết và vặn đủ hai tai.'] }
    : { passed: false, reasons };
}

function powerReasons(state: DynamicState): { passed: boolean; reasons: string[] } {
  const reasons: string[] = [];
  for (const id of newServerIds) {
    const checks = [`${id}-psu1`, `${id}-psu2`].map((cableId) => state.cables[cableId]?.connectedTo === expectedCableTargets[cableId]);
    if (!checks.every(Boolean)) reasons.push(`${deviceName(state, id)}: PSU1 phải vào PDU A ổ ${newServers[id].outlets.a}, PSU2 phải vào PDU B ổ ${newServers[id].outlets.b}.`);
  }
  return reasons.length === 0
    ? { passed: true, reasons: ['PSU1 và PSU2 của cả bốn server đã vào đúng hai PDU theo phiếu.'] }
    : { passed: false, reasons };
}

function networkReasons(state: DynamicState): { passed: boolean; reasons: string[] } {
  const reasons: string[] = [];
  for (const id of newServerIds) {
    if (state.cables[`${id}-bmc`]?.connectedTo !== expectedCableTargets[`${id}-bmc`]
      || state.cables[`${id}-nic1`]?.connectedTo !== expectedCableTargets[`${id}-nic1`]) {
      reasons.push(`${deviceName(state, id)}: BMC phải vào SW-MGMT cổng ${newServers[id].ports.mgmt}, NIC1 phải vào SW-CORE cổng ${newServers[id].ports.core}.`);
    }
  }
  return reasons.length === 0
    ? { passed: true, reasons: ['BMC và NIC1 của cả bốn server đã nối đúng cổng switch.'] }
    : { passed: false, reasons };
}

function connectivityReasons(state: DynamicState): { passed: boolean; reasons: string[] } {
  const reasons: string[] = [];
  for (const id of newServerIds) {
    const bmc = ping(state, newServers[id].bmcIp).success;
    const data = ping(state, newServers[id].dataIp).success;
    if (!devicePowerState(state, id) || !bmc || !data) reasons.push(`${deviceName(state, id)}: nguồn ${devicePowerState(state, id) ? 'đang bật' : 'chưa bật'}, BMC ${bmc ? 'ping được' : 'chưa ping được'}, dữ liệu ${data ? 'ping được' : 'chưa ping được'}.`);
  }
  return reasons.length === 0
    ? { passed: true, reasons: ['Cả bốn server đang bật và laptop ping được đủ tám địa chỉ BMC/data.'] }
    : { passed: false, reasons };
}

function documentationReasons(state: DynamicState): { passed: boolean; reasons: string[] } {
  const labels = state.labels as LabelState;
  const reasons: string[] = [];
  for (const id of newServerIds) {
    if (labels[id] !== expectedServerLabel(id)) reasons.push(`${deviceName(state, id)}: nhãn tên chưa đúng.`);
    for (const suffix of ['psu1', 'psu2', 'bmc', 'nic1'] as const) {
      const cableId = `${id}-${suffix}`;
      const expected = cableId === `${id}-psu1`
        ? `${expectedServerLabel(id)}:PSU1 > PDU A:${newServers[id].outlets.a}`
        : cableId === `${id}-psu2`
          ? `${expectedServerLabel(id)}:PSU2 > PDU B:${newServers[id].outlets.b}`
          : cableId === `${id}-bmc`
            ? `${expectedServerLabel(id)}:BMC > SW-MGMT:${newServers[id].ports.mgmt}`
            : `${expectedServerLabel(id)}:NIC1 > SW-CORE:${newServers[id].ports.core}`;
      if (state.cables[cableId]?.label !== expected) reasons.push(`${deviceName(state, id)}: nhãn ${suffix.toUpperCase()} chưa đúng.`);
    }
  }
  return reasons.length === 0
    ? { passed: true, reasons: ['Đủ mười sáu nhãn cáp và bốn nhãn tên server đều đúng.'] }
    : { passed: false, reasons };
}

export function evaluate(state: State): LessonCEvaluation {
  const dynamic = asDynamic(state);
  const installation = installationReasons(dynamic);
  const power = powerReasons(dynamic);
  const network = networkReasons(dynamic);
  const connectivity = connectivityReasons(dynamic);
  const documentation = documentationReasons(dynamic);
  const safetyPassed = dynamic.incidents.length === 0;
  const ticketPassed = dynamic.ticket.status === 'closed' && Boolean(dynamic.ticket.notes.trim());
  const criteria = [
    { id: 'installation', label: 'Lắp đặt', ...installation },
    { id: 'power', label: 'Nguồn', ...power },
    { id: 'network', label: 'Mạng', ...network },
    { id: 'ping', label: 'Ping', passed: connectivity.passed, reasons: connectivity.reasons },
    { id: 'documentation', label: 'Nhãn', ...documentation },
    { id: 'safety', label: 'An toàn', passed: safetyPassed, reasons: safetyPassed ? ['Không ghi nhận sự cố.'] : dynamic.incidents.map((incident: Incident) => incident.message) },
    { id: 'ticket', label: 'Phiếu', passed: ticketPassed, reasons: ticketPassed ? ['Ticket đã đóng kèm ghi chú.'] : ['Phiếu chưa đóng hoặc ghi chú còn trống.'] },
  ];
  return { passed: criteria.every((criterion) => criterion.passed), criteria };
}

export function prompt(state: State): string {
  return lessonCPrompt(state);
}

export function isClosed(state: State): boolean {
  return state.ticket.status === 'closed';
}

function incompleteInstallation(state: DynamicState): NewServerId | undefined {
  const unfinished = newServerIds.filter((id) => {
    const mount = state.mounts[id];
    return !(mount.position === 'rails-in' && mount.rails.left === targetPlacements[id]
      && mount.rails.right === targetPlacements[id] && mount.ears.left && mount.ears.right);
  });
  const started = unfinished.find((id) => {
    const mount = state.mounts[id];
    return mount.position !== 'cart' || mount.rails.left !== undefined || mount.rails.right !== undefined;
  });
  return started ?? unfinished[0];
}

export function hints(state: State): string[] {
  const dynamic = asDynamic(state);
  const incomplete = incompleteInstallation(dynamic);
  if (incomplete) {
    const server = newServers[incomplete];
    return [
      'Bắt đầu bằng việc chuẩn bị từng server và kiểm tra vùng trống trong rack.',
      `${deviceName(dynamic, incomplete)} là máy ${server.heightU}U; ray bắt ở U dưới cùng, còn tai bắt ở U trên cùng của máy.`,
      `Với ${deviceName(dynamic, incomplete)}, đặt cage nut lỗ 1 và 3 ở U${server.startU} trên bốn trụ, lỗ 2 ở U${server.startU + server.heightU - 1} trên hai trụ trước, rồi gắn ray, nâng, trượt vào và vặn hai tai.`,
    ];
  }
  if (!powerReasons(dynamic).passed) return [
    'Kiểm tra từng dây nguồn trước khi bật máy.',
    'Mỗi server cần một dây vào PDU A và một dây vào PDU B đúng theo phiếu.',
    'Đối chiếu PSU1/PSU2 của từng server với các ổ 9, 10, 11 hoặc 12 trên PDU tương ứng rồi cắm đủ tám dây nguồn.',
  ];
  if (!networkReasons(dynamic).passed) return [
    'Kiểm tra hai đường mạng của từng server mới.',
    'BMC đi vào SW-MGMT, NIC1 đi vào SW-CORE; cổng shutdown hoặc VLAN khác sẽ làm ping thất bại.',
    'Nối lần lượt BMC vào cổng 15–18 và NIC1 vào cổng 12–15 theo đúng dòng của từng server.',
  ];
  if (!connectivityReasons(dynamic).passed) return [
    'Bật từng server rồi kiểm tra cả địa chỉ quản trị và địa chỉ dữ liệu.',
    'BMC cần điện; NIC1 cần máy đã bật và cổng SW-CORE VLAN 30 không shutdown.',
    'Dùng laptop chạy ping cho tám địa chỉ trong phiếu; sửa dây hoặc bật máy nào chưa trả lời.',
  ];
  if (!documentationReasons(dynamic).passed) return [
    'Hoàn tất hồ sơ sau khi các đèn link đã ổn định.',
    'Mỗi server có bốn nhãn cáp và một nhãn tên; chọn theo chữ ở hai đầu dây.',
    'Dán đủ 16 nhãn theo dạng SRV-...:<cổng> > <thiết bị>:<cổng>, rồi dán đúng tên bốn máy.',
  ];
  if (!dynamic.ticket.notes.trim()) return [
    'Rà soát kết quả trước khi bàn giao phiếu.',
    'Ghi chú cần nêu việc đã lắp, cấp nguồn, kiểm tra mạng và dán nhãn.',
    'Nhập ghi chú không rỗng rồi đóng CHG-2026-0142.',
  ];
  return ['Rà soát lại cả bốn server trước khi kết thúc.', 'Kiểm tra đủ bảy tiêu chí và không có sự cố.', 'Đóng phiếu sau khi xác nhận trạng thái rack, nguồn, mạng và nhãn.'];
}

export function replayProgress(input: unknown): { state: State; valid: boolean } {
  if (!input || typeof input !== 'object') return { state: createState(), valid: false };
  const candidate = input as { version?: unknown; actions?: unknown };
  if (candidate.version !== 1 || !Array.isArray(candidate.actions) || !candidate.actions.every(isAction)) return { state: createState(), valid: false };
  let state = createState();
  for (const action of candidate.actions as Action[]) {
    const result = apply(state, action);
    if (!result.ok) return { state: createState(), valid: false };
    state = result.state as State;
  }
  return { state, valid: true };
}
