import { PDU_OUTLET_COUNT, PDU_OUTLET_PITCH } from '../types';
import { newServerIds, newServers } from '../../d/scenario';

export { PDU_OUTLET_COUNT, PDU_OUTLET_PITCH } from '../types';

export type CableKind = 'psu' | 'bmc' | 'network';
export type EndpointFace = 'rear';

export type Point3 = { x: number; y: number; z: number };

export interface CablingEndpoint {
  id: string;
  name: string;
  deviceId: string;
  kind: CableKind;
  face: EndpointFace;
  position: Point3;
  /** Start U used to express this endpoint's local chassis offset. */
  mountU?: number;
  pitch: number;
  usable: boolean;
}

export interface EndpointHitArea {
  endpointId: string;
  deviceId: string;
  center: Point3;
  halfWidth: number;
  halfHeight: number;
  halfDepth: number;
}

export const SERVER_PSU_PITCH = 13.2;
export const SERVER_NETWORK_PITCH = 3.4;
export const PDU_FIRST_OUTLET_Y = 3;
// The original strip had half of the new outlet bank, with 0.8 in of
// clearance above its last socket. Extending by the second bank keeps the
// lower bank fixed and moves only the top hardware upward.
export const PDU_BODY_HEIGHT = PDU_OUTLET_COUNT * PDU_OUTLET_PITCH + 0.8;
export const PDU_BODY_CENTER_Y = PDU_FIRST_OUTLET_Y + PDU_BODY_HEIGHT / 2;
export const PDU_BOTTOM_SCREW_Y = 1.2;
export const PDU_TOP_SCREW_Y = PDU_FIRST_OUTLET_Y + PDU_OUTLET_COUNT * PDU_OUTLET_PITCH;
export const PDU_TITLE_Y = PDU_TOP_SCREW_Y + 1.15;
export const PDU_TARGET_HEIGHT = PDU_BODY_HEIGHT + 0.8;
export const PDU_LAYOUT_HEIGHT = PDU_BODY_HEIGHT + 0.2;
export const PDU_STAGING_CENTER_Y = 0.4 + PDU_LAYOUT_HEIGHT / 2;
export const SWITCH_PORT_PITCH = 1.2;
export const PORT_SNAP_FRACTION = 0.5;
export const CABLE_RADIUS = 0.11;
export const REAR_FACE_Z = -1;
const SERVER_DEPTH = 28;
const SERVER_REAR_Z = -(SERVER_DEPTH / 2) - 0.2;
const SWITCH_REAR_Z = -(SERVER_DEPTH / 2) - 0.55;
const PDU_Z = -15.3;
const ROUTE_DEPTH = 1.6;
// The channels run beside the rear posts, between the faceplates (|x| <= 9.35) and the PDUs,
// so no sideways leg ever has to cross a PDU outlet.
const LEFT_CHANNEL_X = -9.58;
const RIGHT_CHANNEL_X = 9.58;
// A server's lane is the bottom edge of its own 2U chassis, clear of the device below.
const SERVER_LANE_CLEARANCE = 1.75;
// Between a switch's socket row and its printed port numbers, inside its own 1U.
const SWITCH_LANE_CLEARANCE = 0.46;

const endpoint = (
  id: string,
  name: string,
  deviceId: string,
  kind: CableKind,
  position: Point3,
  pitch: number,
  usable = true,
  mountU?: number,
): CablingEndpoint => ({ id, name, deviceId, kind, face: 'rear', position, pitch, usable, ...(mountU === undefined ? {} : { mountU }) });

function serverY(startU: number, heightU = 2): number {
  return (startU - 1) * 1.75 + (heightU * 1.75) / 2;
}

function serverEndpoint(id: string, name: string, deviceId: string, kind: CableKind, x: number, y: number, serverStartU: number, heightU = 2): CablingEndpoint {
  const pitch = kind === 'psu' ? SERVER_PSU_PITCH : SERVER_NETWORK_PITCH;
  return endpoint(id, name, deviceId, kind, { x, y: serverY(serverStartU, heightU) + y, z: SERVER_REAR_Z }, pitch, true, serverStartU);
}

export function switchPortPosition(index: number, startU: number): Point3 {
  // The rear plate has two readable rows: 1–13 and 14–25. The 1.2 in pitch
  // gives the modeled ports a real, non-overlapping hit target rather than a
  // single global rack-wide snap distance.
  const row = index <= 13 ? 0 : 1;
  const slot = index <= 13 ? index - 1 : index - 14;
  return {
    x: -7.2 + slot * SWITCH_PORT_PITCH,
    y: serverY(startU) + (row === 0 ? -0.42 : 0.42),
    z: SWITCH_REAR_Z,
  };
}

function switchEndpoint(id: string, name: string, deviceId: string, index: number, startU: number, usable = true): CablingEndpoint {
  return endpoint(id, name, deviceId, 'network', switchPortPosition(index, startU), SWITCH_PORT_PITCH, usable, startU);
}

export function endpointPosition(id: string, serverStartU = 14): Point3 | null {
  return allCablingEndpoints(serverStartU).find((item) => item.id === id)?.position ?? null;
}

export function allCablingEndpoints(
  serverStartU = 14,
  productionStartUs: { fs01?: number; db01?: number } = {},
  fixtureStartUs: { 'sw-core'?: number; 'sw-mgmt'?: number } = {},
  includeNewServers = false,
  lessonFLabels = false,
): CablingEndpoint[] {
  const fs01StartU = productionStartUs.fs01 ?? 10;
  const db01StartU = productionStartUs.db01 ?? 5;
  const endpoints: CablingEndpoint[] = [
    serverEndpoint('srv-app02-psu1', 'SRV-APP02 · PSU1', 'srv-app02', 'psu', -6.6, 0, serverStartU),
    serverEndpoint('srv-app02-psu2', 'SRV-APP02 · PSU2', 'srv-app02', 'psu', 6.6, 0, serverStartU),
    // Keep the two network sockets separated by more than one socket width so
    // their 44 px interaction targets never become one ambiguous hit.
    serverEndpoint('srv-app02-bmc', 'SRV-APP02 · BMC', 'srv-app02', 'bmc', -1.8, 0.72, serverStartU),
    serverEndpoint('srv-app02-nic1', 'SRV-APP02 · NIC1', 'srv-app02', 'network', 1.8, 0.72, serverStartU),
    serverEndpoint('fs01-psu1', 'SRV-FS01 · PSU1', 'srv-fs01', 'psu', -6.6, 0, fs01StartU),
    serverEndpoint('fs01-psu2', 'SRV-FS01 · PSU2', 'srv-fs01', 'psu', 6.6, 0, fs01StartU),
    serverEndpoint('fs01-nic1-port', 'SRV-FS01 · NIC1', 'srv-fs01', 'network', 1.8, 0.72, fs01StartU),
    serverEndpoint('db01-psu1', 'SRV-DB01 · PSU1', 'srv-db01', 'psu', -6.6, 0, db01StartU),
    serverEndpoint('db01-psu2', 'SRV-DB01 · PSU2', 'srv-db01', 'psu', 6.6, 0, db01StartU),
    serverEndpoint('db01-nic1-port', 'SRV-DB01 · NIC1', 'srv-db01', 'network', 1.8, 0.72, db01StartU),
  ];

  for (let index = 1; index <= PDU_OUTLET_COUNT; index += 1) {
    endpoints.push(endpoint(`pdu-a-outlet-${index}`, `PDU A · ổ ${index}`, 'pdu-a', 'psu', { x: -11.9, y: PDU_FIRST_OUTLET_Y + (index - 1) * PDU_OUTLET_PITCH, z: PDU_Z }, PDU_OUTLET_PITCH));
    endpoints.push(endpoint(`pdu-b-outlet-${index}`, `PDU B · ổ ${index}`, 'pdu-b', 'psu', { x: 11.9, y: PDU_FIRST_OUTLET_Y + (index - 1) * PDU_OUTLET_PITCH, z: PDU_Z }, PDU_OUTLET_PITCH));
  }

  const switchPorts: Array<[string, string, string, number, number, boolean]> = [
    ['sw-mgmt-port-12', 'SW-MGMT · cổng 12', 'sw-mgmt', 12, 23, true],
    ['sw-mgmt-port-13', 'SW-MGMT · cổng 13', 'sw-mgmt', 13, 23, true],
    ['sw-mgmt-port-14', 'SW-MGMT · cổng 14 · shutdown', 'sw-mgmt', 14, 23, false],
    ['sw-core-port-24', 'SW-CORE · cổng 24', 'sw-core', 24, 22, true],
    ['sw-core-port-23', 'SW-CORE · cổng 23', 'sw-core', 23, 22, true],
    ['sw-core-port-25', 'SW-CORE · cổng 25 · shutdown', 'sw-core', 25, 22, false],
    ['sw-core-port-10', 'SW-CORE · cổng 10', 'sw-core', 10, 22, true],
    ['sw-core-port-11', 'SW-CORE · cổng 11', 'sw-core', 11, 22, true],
  ];
  for (const [id, name, deviceId, index, startU, usable] of switchPorts) {
    const liveStartU = deviceId === 'sw-core' ? fixtureStartUs['sw-core'] ?? startU : fixtureStartUs['sw-mgmt'] ?? startU;
    endpoints.push(switchEndpoint(id, name, deviceId, index, liveStartU, usable));
  }
  if (includeNewServers) {
    const existing = new Set(endpoints.map((item) => item.id));
    const missingPorts: Array<[string, string, string, number, number, boolean]> = [
      ...[15, 16, 17, 18, 19].map((port) => [`sw-mgmt-port-${port}`, `SW-MGMT · cổng ${port}${port === 19 ? ' · shutdown' : ''}`, 'sw-mgmt', port, 23, port !== 19] as [string, string, string, number, number, boolean]),
      ...[12, 13, 14, 15, 16].map((port) => [`sw-core-port-${port}`, `SW-CORE · cổng ${port} · VLAN ${port === 16 ? 20 : 30}`, 'sw-core', port, 22, true] as [string, string, string, number, number, boolean]),
    ];
    for (const [id, name, deviceId, index, startU, usable] of missingPorts) if (!existing.has(id)) endpoints.push(switchEndpoint(id, name, deviceId, index, deviceId === 'sw-core' ? fixtureStartUs['sw-core'] ?? startU : fixtureStartUs['sw-mgmt'] ?? startU, usable));
    for (const id of newServerIds) {
      const server = newServers[id];
      const offsets = server.heightU === 4
        ? { PSU1: { x: -6.6, y: -1.08 }, PSU2: { x: 6.6, y: -1.08 }, BMC: { x: -1.8, y: 1.08 }, NIC1: { x: 1.8, y: 1.08 } }
        : server.heightU === 1
          ? { PSU1: { x: -6.6, y: -0.43 }, PSU2: { x: 6.6, y: -0.43 }, BMC: { x: -1.8, y: 0.43 }, NIC1: { x: 1.8, y: 0.43 } }
          : { PSU1: { x: -6.6, y: 0 }, PSU2: { x: 6.6, y: 0 }, BMC: { x: -1.8, y: 0.72 }, NIC1: { x: 1.8, y: 0.72 } };
      const name = server.name.split(' · ')[0];
      endpoints.push(serverEndpoint(`${id}-psu1`, `${name} · PSU1`, id, 'psu', offsets.PSU1.x, offsets.PSU1.y, server.startU, server.heightU));
      endpoints.push(serverEndpoint(`${id}-psu2`, `${name} · PSU2`, id, 'psu', offsets.PSU2.x, offsets.PSU2.y, server.startU, server.heightU));
      endpoints.push(serverEndpoint(`${id}-bmc`, `${name} · BMC`, id, 'bmc', offsets.BMC.x, offsets.BMC.y, server.startU, server.heightU));
      endpoints.push(serverEndpoint(`${id}-nic1`, `${name} · NIC1`, id, 'network', offsets.NIC1.x, offsets.NIC1.y, server.startU, server.heightU));
    }
  }
  return lessonFLabels
    ? endpoints.map((item) => ({ ...item, usable: true, name: item.name.replace(/ · (?:VLAN \d+|shutdown)/g, '') }))
    : endpoints;
}

export function isRearEndpointVisible(cameraZ: number, endpointFace: EndpointFace = 'rear'): boolean {
  if (endpointFace === 'rear') return cameraZ < 0;
  return true;
}

export function snapWithinHalfPitch(distancePixels: number, pitchPixels: number): boolean {
  return distancePixels <= Math.max(0, pitchPixels * PORT_SNAP_FRACTION);
}

export function endpointHitArea(endpoint: CablingEndpoint): EndpointHitArea {
  const isPdu = endpoint.deviceId === 'pdu-a' || endpoint.deviceId === 'pdu-b';
  const isSwitch = endpoint.deviceId === 'sw-core' || endpoint.deviceId === 'sw-mgmt';
  const isPsu = endpoint.kind === 'psu';
  return {
    endpointId: endpoint.id,
    deviceId: endpoint.deviceId,
    center: endpoint.position,
    halfWidth: isPdu ? 1.1 : isSwitch ? 0.5 : isPsu ? 0.82 : 0.68,
    halfHeight: isPdu ? 1.2 : isSwitch ? 0.38 : isPsu ? 0.82 : 0.7,
    halfDepth: isPdu ? 0.44 : isSwitch ? 0.38 : 0.44,
  };
}

export function endpointHitAreasOverlap(first: CablingEndpoint, second: CablingEndpoint, padding = 0): boolean {
  if (first.id === second.id) return false;
  const a = endpointHitArea(first);
  const b = endpointHitArea(second);
  return Math.abs(a.center.x - b.center.x) < a.halfWidth + b.halfWidth + padding
    && Math.abs(a.center.y - b.center.y) < a.halfHeight + b.halfHeight + padding
    && Math.abs(a.center.z - b.center.z) < a.halfDepth + b.halfDepth + padding;
}

export function endpointPortArea(endpoint: CablingEndpoint, padding = 0): EndpointHitArea {
  const area = endpointHitArea(endpoint);
  return {
    ...area,
    halfWidth: area.halfWidth + padding,
    halfHeight: area.halfHeight + padding,
    halfDepth: area.halfDepth + padding,
  };
}

function pointInsideArea(point: Point3, area: EndpointHitArea): boolean {
  return Math.abs(point.x - area.center.x) <= area.halfWidth
    && Math.abs(point.y - area.center.y) <= area.halfHeight
    && Math.abs(point.z - area.center.z) <= area.halfDepth;
}

function segmentIntersectsAxisAlignedArea(first: Point3, second: Point3, area: EndpointHitArea): boolean {
  let tMin = 0;
  let tMax = 1;
  for (const axis of ['x', 'y', 'z'] as const) {
    const start = first[axis];
    const delta = second[axis] - start;
    const half = axis === 'x' ? area.halfWidth : axis === 'y' ? area.halfHeight : area.halfDepth;
    const min = area.center[axis] - half;
    const max = area.center[axis] + half;
    if (Math.abs(delta) < 1e-9) {
      if (start < min || start > max) return false;
      continue;
    }
    const t1 = (min - start) / delta;
    const t2 = (max - start) / delta;
    const near = Math.min(t1, t2);
    const far = Math.max(t1, t2);
    tMin = Math.max(tMin, near);
    tMax = Math.min(tMax, far);
    if (tMin > tMax) return false;
  }
  return tMax >= 0 && tMin <= 1;
}

export function segmentEntersEndpointArea(first: Point3, second: Point3, area: EndpointHitArea): boolean {
  return pointInsideArea(first, area) || pointInsideArea(second, area) || segmentIntersectsAxisAlignedArea(first, second, area);
}

function channelForEndpoint(endpoint: CablingEndpoint): number {
  if (endpoint.deviceId === 'pdu-a') return LEFT_CHANNEL_X;
  if (endpoint.deviceId === 'pdu-b') return RIGHT_CHANNEL_X;
  return endpoint.position.x < 0 ? LEFT_CHANNEL_X : RIGHT_CHANNEL_X;
}

function isCrossingPowerRoute(first: CablingEndpoint, second: CablingEndpoint): boolean {
  const server = isPduEndpoint(first) ? second : first;
  const pdu = isPduEndpoint(first) ? first : second;
  if (server.kind !== 'psu' || !isPduEndpoint(pdu) || !server.deviceId.startsWith('srv-')) return false;
  return server.id.endsWith('-psu1') ? pdu.deviceId === 'pdu-b' : server.id.endsWith('-psu2') && pdu.deviceId === 'pdu-a';
}

// Standard routes are shared by C, D and F. A physically crossed PSU gets one small
// extra lane so a wrong-but-allowed connection remains visible without moving every G cable.
function cableSlot(first: CablingEndpoint, second: CablingEndpoint): number {
  const server = isPduEndpoint(first) || first.deviceId.startsWith('sw-') ? second : first;
  const orderedDevices = ['srv-app02', 'srv-fs01', 'srv-db01', ...newServerIds];
  const device = Math.max(0, orderedDevices.indexOf(server.deviceId));
  return device * 3 + { psu: 0, bmc: 1, network: 2 }[server.kind];
}

export function cableChannelX(first: CablingEndpoint, second: CablingEndpoint): number {
  const power = isPduEndpoint(first) || isPduEndpoint(second);
  const side = first.deviceId === 'pdu-a' || second.deviceId === 'pdu-a' ? LEFT_CHANNEL_X
    : first.deviceId === 'pdu-b' || second.deviceId === 'pdu-b' ? RIGHT_CHANNEL_X
      : channelForEndpoint(second);
  const crossingOffset = isCrossingPowerRoute(first, second) ? 0.22 : 0;
  return Math.sign(side) * (Math.abs(side) + crossingOffset + (power ? 0 : -0.12) + Math.floor(cableSlot(first, second) / 3) * 0.05);
}

function isPduEndpoint(endpoint: CablingEndpoint): boolean {
  return endpoint.deviceId === 'pdu-a' || endpoint.deviceId === 'pdu-b';
}

function outletLaneY(endpoint: CablingEndpoint, point: Point3): number {
  const outlet = Number(endpoint.id.match(/outlet-(\d+)$/)?.[1] ?? 1);
  return point.y + (outlet < PDU_OUTLET_COUNT ? PDU_OUTLET_PITCH / 2 : -PDU_OUTLET_PITCH / 2);
}

function clearLaneY(endpoint: CablingEndpoint, point: Point3): number {
  if (isPduEndpoint(endpoint)) return outletLaneY(endpoint, point);
  if (endpoint.deviceId.startsWith('sw-')) return point.y + switchLaneDirection(endpoint) * SWITCH_LANE_CLEARANCE;
  const chassisCentre = point.y - (endpoint.kind === 'psu' ? 0 : 0.72);
  return chassisCentre - SERVER_LANE_CLEARANCE + { psu: 0, bmc: -0.13, network: 0.13 }[endpoint.kind];
}

function switchLaneDirection(endpoint: CablingEndpoint): 1 | -1 {
  const port = Number(endpoint.id.match(/port-(\d+)$/)?.[1] ?? 1);
  return port <= 13 ? -1 : 1;
}

export function cableRoutePoints(
  first: Point3,
  second: Point3,
  channelX = first.x < second.x ? LEFT_CHANNEL_X : RIGHT_CHANNEL_X,
  firstLaneY = first.y - SERVER_LANE_CLEARANCE,
  secondLaneY = second.y + SERVER_LANE_CLEARANCE,
  depthOffset = 0,
): Point3[] {
  const routeZ = Math.min(first.z, second.z) - ROUTE_DEPTH - depthOffset;
  const firstBack = { x: first.x, y: first.y, z: first.z - 1.4 };
  const secondBack = { x: second.x, y: second.y, z: second.z - 1.4 };
  const firstClearBack = { x: first.x, y: firstLaneY, z: firstBack.z };
  const secondClearBack = { x: second.x, y: secondLaneY, z: secondBack.z };
  return [
    { ...first },
    firstBack,
    firstClearBack,
    { x: first.x, y: firstLaneY, z: routeZ },
    { x: channelX, y: firstLaneY, z: routeZ },
    { x: channelX, y: secondLaneY, z: routeZ },
    { x: second.x, y: secondLaneY, z: routeZ },
    secondClearBack,
    secondBack,
    { ...second },
  ];
}

export function cableRoutePointsForEndpoints(
  first: CablingEndpoint,
  second: CablingEndpoint,
  firstPoint: Point3,
  secondPoint: Point3,
): Point3[] {
  const crossing = isCrossingPowerRoute(first, second);
  const serverEndpoint = first.deviceId.startsWith('srv-') ? first : second.deviceId.startsWith('srv-') ? second : null;
  const firstLaneY = clearLaneY(first, firstPoint) + (crossing && first === serverEndpoint ? 0.42 : 0);
  const secondLaneY = clearLaneY(second, secondPoint) + (crossing && second === serverEndpoint ? 0.42 : 0);
  return cableRoutePoints(
    firstPoint,
    secondPoint,
    cableChannelX(first, second),
    firstLaneY,
    secondLaneY,
    cableSlot(first, second) * 0.12 + (crossing ? 0.28 : 0),
  );
}

export function cableRouteForEndpoints(first: CablingEndpoint, second: CablingEndpoint): Point3[] {
  return cableRoutePointsForEndpoints(first, second, first.position, second.position);
}

export function routeAvoidsPortAreas(route: Point3[], endpoints: CablingEndpoint[], firstId: string, secondId: string): boolean {
  for (let index = 0; index < route.length - 1; index += 1) {
    for (const endpoint of endpoints) {
      if (endpoint.id === firstId || endpoint.id === secondId) continue;
      if (segmentEntersEndpointArea(route[index], route[index + 1], endpointPortArea(endpoint, 0.05))) return false;
    }
  }
  return true;
}

// Kept as the public helper used by earlier slices; it now returns a physical
// rear-face route rather than a sagging line across the faceplates.
export function cableCurvePoints(from: Point3, to: Point3, _sag = 2.2): Point3[] {
  return cableRoutePoints(from, to);
}

export function endpointIdsForCable(endpointId: string, connectedTo?: string): [string, string] | null {
  return connectedTo ? [endpointId, connectedTo] : null;
}

export function endpointWorldPosition(id: string, serverStartU = 14): Point3 | null {
  return endpointPosition(id, serverStartU);
}
