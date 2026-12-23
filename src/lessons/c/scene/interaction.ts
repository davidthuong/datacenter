import { RACK_HEIGHT_U } from '../types';
import type { FixtureId, FixtureSide } from '../types';
import type { NewServerId } from '../../d/scenario';

export type RackTool = 'cage-nut' | 'rail-left' | 'rail-right' | 'screwdriver' | 'remove' | 'helper' | 'server';

const devicePrefix = /^(srv-app02|srv-fs01|srv-db01|ups-01|srv-bak01|srv-app03|srv-web01|srv-web02):/;
const fixtureScrewTarget = /^(sw-core|sw-mgmt|pdu-a|pdu-b):screw:(left|right|top|bottom)$/;
const fixturePrefix = /^(sw-core|sw-mgmt|pdu-a|pdu-b):/;
const devicePattern = '(srv-app02|srv-fs01|srv-db01|ups-01|srv-bak01|srv-app03|srv-web01|srv-web02)';
const nutTarget = new RegExp(`^(?:${devicePattern}:)?nut:(front-left|front-right|rear-left|rear-right):(\\d+):([123])$`);
const railTarget = new RegExp(`^(?:${devicePattern}:)?rail:(left|right):(\\d+)$`);
const earTarget = new RegExp(`^(?:${devicePattern}:)?ear:(left|right)$`);
const deviceServerTarget = new RegExp(`^${devicePattern}:(rails|front|rear)$`);

type DeviceId = 'srv-app02' | 'srv-fs01' | 'srv-db01' | 'ups-01' | NewServerId;

function targetDevice(match: RegExpMatchArray | null): DeviceId | undefined {
  const value = match?.[1];
  return value && devicePrefix.test(`${value}:`) ? value as DeviceId : undefined;
}

export function actionForDrop(tool: RackTool, target: string, activeDevice: string = 'srv-app02'): any {
  const fixtureScrew = target.match(fixtureScrewTarget);
  if ((tool === 'screwdriver' || tool === 'remove') && fixtureScrew) {
    const deviceId = fixtureScrew[1] as FixtureId;
    const side = fixtureScrew[2] as FixtureSide;
    return { type: tool === 'screwdriver' ? 'screw_fixture' : 'unscrew_fixture', deviceId, side };
  }
  const nut = target.match(nutTarget);
  const rail = target.match(railTarget);
  const ear = target.match(earTarget);
  const deviceServer = target.match(deviceServerTarget);
  const railDevice = targetDevice(rail);
  const earDevice = targetDevice(ear);
  if (tool === 'cage-nut' && nut) return { type: 'place_nut', post: nut[2] as 'front-left' | 'front-right' | 'rear-left' | 'rear-right', u: Number(nut[3]), hole: Number(nut[4]) as 1 | 2 | 3 };
  if ((tool === 'rail-left' || tool === 'rail-right') && rail && rail[2] === tool.slice(5) && Number(rail[3]) >= 1 && Number(rail[3]) < RACK_HEIGHT_U) {
    return { type: 'attach_rail', side: rail[2] as 'left' | 'right', u: Number(rail[3]), ...(railDevice ? { deviceId: railDevice } : {}) };
  }
  if (tool === 'screwdriver' && ear) return { type: 'fasten_ear', side: ear[2] as 'left' | 'right', ...(earDevice ? { deviceId: earDevice } : {}) };
  if (tool === 'remove' && ear) return { type: 'unfasten_ear', side: ear[2] as 'left' | 'right', ...(earDevice ? { deviceId: earDevice } : {}) };
  if (tool === 'remove' && rail) return { type: 'detach_rail', side: rail[2] as 'left' | 'right', ...(railDevice ? { deviceId: railDevice } : {}) };
  if (tool === 'remove' && nut) return { type: 'remove_nut', post: nut[2] as 'front-left' | 'front-right' | 'rear-left' | 'rear-right', u: Number(nut[3]), hole: Number(nut[4]) as 1 | 2 | 3 };
  if (tool === 'helper' && target === 'server:cart') return { type: 'call_helper' };
  if (tool !== 'server') return null;
  if (target === 'server:cart' || target === 'server:rails' || target === 'server:front' || target === 'server:rear') {
    if (activeDevice !== 'srv-app02') return null;
    if (target === 'server:cart') return { type: 'lift_server' };
    if (target === 'server:rails') return { type: 'seat_server' };
    if (target === 'server:front') return { type: 'slide_server', to: 'in' };
    return { type: 'slide_server', to: 'out' };
  }
  if (deviceServer) {
    if (deviceServer[1] !== activeDevice) return null;
    if (deviceServer[2] === 'rails') return { type: 'seat_server', deviceId: deviceServer[1] as DeviceId };
    return { type: 'slide_server', to: deviceServer[2] === 'front' ? 'in' : 'out', deviceId: deviceServer[1] as DeviceId };
  }
  if (rail && Number(rail[3]) >= 1 && Number(rail[3]) < RACK_HEIGHT_U) return { type: 'seat_server', ...(railDevice ? { deviceId: railDevice } : {}) };
  return null;
}

export function chooseRailAttachDevice(action: any, selected: string | undefined, candidates: string[]): any {
  if (action.type !== 'attach_rail' || candidates.length === 0) return action;
  const deviceId = selected && candidates.includes(selected) ? selected : candidates[0];
  return { ...action, deviceId };
}

export function isInteractionTarget(id: string): boolean {
  return actionForDrop('cage-nut', id) !== null || actionForDrop('rail-left', id) !== null || actionForDrop('rail-right', id) !== null
    || actionForDrop('screwdriver', id) !== null || actionForDrop('remove', id) !== null || actionForDrop('helper', id) !== null || actionForDrop('server', id) !== null;
}

export function isFixtureTarget(id: string): boolean {
  return fixturePrefix.test(id);
}

export function usableRackTool(tool: RackTool | null, target: string | null, activeDevice: string = 'srv-app02'): RackTool | null {
  return tool && target && actionForDrop(tool, target, activeDevice) ? tool : null;
}

type ServerDropTarget = 'cart' | 'rails';

export function nearestServerDropAction(anchors: Array<{ target: ServerDropTarget; distance: number }>): any {
  const nearest = anchors
    .filter((anchor) => Number.isFinite(anchor.distance))
    .sort((first, second) => first.distance - second.distance)[0];
  if (!nearest) return null;
  return nearest.target === 'cart' ? { type: 'return_server' } : { type: 'seat_server' };
}
