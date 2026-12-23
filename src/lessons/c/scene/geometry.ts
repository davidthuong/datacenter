import { RACK_HEIGHT_U } from '../types';
import { PDU_LAYOUT_HEIGHT, PDU_STAGING_CENTER_Y } from './cabling';

export { RACK_HEIGHT_U } from '../types';
export const U_HEIGHT_INCHES = 1.75;
export const EQUIPMENT_WIDTH_INCHES = 19;
export const SERVER_DEPTH = 28;
export const EIA310_HOLE_OFFSETS_INCHES = { 1: 0.25, 2: 0.875, 3: 1.5 } as const;
export const POSTS = ['front-left', 'front-right', 'rear-left', 'rear-right'] as const;
export type RackPost = typeof POSTS[number];

export const postX: Record<RackPost, number> = {
  'front-left': -10,
  'front-right': 10,
  'rear-left': -10,
  'rear-right': 10,
};

export const postZ: Record<RackPost, number> = {
  'front-left': SERVER_DEPTH / 2 + 0.35,
  'front-right': SERVER_DEPTH / 2 + 0.35,
  'rear-left': -(SERVER_DEPTH / 2 + 0.35),
  'rear-right': -(SERVER_DEPTH / 2 + 0.35),
};

export type StagingLayout = 'wide' | 'narrow';
export type Axis = 'x' | 'y' | 'z';
export type BoxSize = Record<Axis, number>;
export type BoxCenter = Record<Axis, number>;
export type LayoutBox = { id: string; center: BoxCenter; size: BoxSize };

export const STAGING_SHELF = {
  x: -32,
  z: 0,
  width: 20.5,
  depth: 30,
  tierCentersY: { 'srv-fs01': 12.5, 'srv-db01': 8, 'ups-01': 3.5 },
  tierHeight: 3.8,
} as const;

export const STAGING_SLOT_DATA = {
  'srv-fs01': { x: STAGING_SHELF.x, y: STAGING_SHELF.tierCentersY['srv-fs01'], z: STAGING_SHELF.z },
  'srv-db01': { x: STAGING_SHELF.x, y: STAGING_SHELF.tierCentersY['srv-db01'], z: STAGING_SHELF.z },
  'ups-01': { x: STAGING_SHELF.x, y: STAGING_SHELF.tierCentersY['ups-01'], z: STAGING_SHELF.z },
} as const;

// Switches sit on two extra tiers of the same shelf; the full-height PDU
// strips stand upright on the floor just left of it. Each value is the centre
// of the stored device.
export const STAGING_FIXTURE_SLOT_DATA = {
  // Their faces are flush with the front edge, or the tier above would hide them.
  'sw-core': { x: STAGING_SHELF.x, y: 16.9, z: STAGING_SHELF.z + 7 },
  'sw-mgmt': { x: STAGING_SHELF.x, y: 20.4, z: STAGING_SHELF.z + 7 },
  'pdu-a': { x: -45.5, y: PDU_STAGING_CENTER_Y, z: STAGING_SHELF.z },
  'pdu-b': { x: -50, y: PDU_STAGING_CENTER_Y, z: STAGING_SHELF.z },
} as const;

const RACK_AND_PDU_BOX: LayoutBox = {
  id: 'rack-and-pdus',
  center: { x: 0, y: RACK_HEIGHT_U * U_HEIGHT_INCHES / 2, z: 0 },
  size: { x: 27, y: RACK_HEIGHT_U * U_HEIGHT_INCHES, z: 31.3 },
};
const HELPER_IDLE_BOX: LayoutBox = {
  id: 'helper-idle',
  center: { x: -18, y: 33, z: -16 },
  size: { x: 7.5, y: 66, z: 10 },
};

export function stagingLayoutBoxes(layout: StagingLayout): LayoutBox[] {
  const cart = layout === 'wide'
    ? { x: 26, y: -1.35, z: 0 }
    : { x: 25, y: -1.35, z: 0 };
  return [
    RACK_AND_PDU_BOX,
    { id: 'cart-with-app02', center: cart, size: { x: 20.8, y: 5.8, z: SERVER_DEPTH + 3 } },
    layout === 'wide' ? HELPER_IDLE_BOX : { ...HELPER_IDLE_BOX, center: { x: -18.5, y: 33, z: -16 } },
    ...(['srv-fs01', 'srv-db01', 'ups-01'] as const).map((deviceId) => ({
      id: deviceId,
      center: STAGING_SLOT_DATA[deviceId],
      size: { x: 19.2, y: STAGING_SHELF.tierHeight, z: SERVER_DEPTH + 0.8 },
    })),
    { id: 'sw-core', center: STAGING_FIXTURE_SLOT_DATA['sw-core'], size: { x: 19.2, y: 1.8, z: 17 } },
    { id: 'sw-mgmt', center: STAGING_FIXTURE_SLOT_DATA['sw-mgmt'], size: { x: 19.2, y: 1.8, z: 17 } },
    { id: 'pdu-a', center: STAGING_FIXTURE_SLOT_DATA['pdu-a'], size: { x: 3.6, y: PDU_LAYOUT_HEIGHT, z: 1.2 } },
    { id: 'pdu-b', center: STAGING_FIXTURE_SLOT_DATA['pdu-b'], size: { x: 3.6, y: PDU_LAYOUT_HEIGHT, z: 1.2 } },
  ];
}

export function holeHeightInches(u: number, hole: 1 | 2 | 3): number {
  return (u - 1) * U_HEIGHT_INCHES + EIA310_HOLE_OFFSETS_INCHES[hole];
}

export function holeSpacingInches(u1: number, hole1: 1 | 2 | 3, u2: number, hole2: 1 | 2 | 3): number {
  return Math.abs(holeHeightInches(u2, hole2) - holeHeightInches(u1, hole1));
}

export function targetCenterInches(id: string): { x: number; y: number; z: number } {
  const nut = id.match(/^nut:(front-left|front-right|rear-left|rear-right):(\d+):([123])$/);
  if (nut) {
    const post = nut[1] as RackPost;
    return { x: postX[post], y: holeHeightInches(Number(nut[2]), Number(nut[3]) as 1 | 2 | 3), z: postZ[post] };
  }
  const rail = id.match(/^rail:(left|right):(\d+)$/);
  if (rail) return { x: rail[1] === 'left' ? -9.5 : 9.5, y: (Number(rail[2]) - 1) * U_HEIGHT_INCHES + U_HEIGHT_INCHES / 2, z: 0 };
  if (id === 'server:cart') return { x: 26, y: 4.7, z: SERVER_DEPTH };
  // Server drop targets are positioned from live engine state by RackScene.
  // These neutral defaults keep this pure helper free of a preselected U.
  if (id === 'server:rails') return { x: 0, y: 0, z: 0 };
  if (id === 'server:front') return { x: 0, y: 0, z: SERVER_DEPTH / 2 };
  if (id === 'server:rear') return { x: 0, y: 0, z: -SERVER_DEPTH / 2 };
  if (id === 'ear:left') return { x: -9.8, y: 24.5, z: postZ['front-left'] + 0.3 };
  if (id === 'ear:right') return { x: 9.8, y: 24.5, z: postZ['front-right'] + 0.3 };
  return { x: 0, y: 0, z: 0 };
}

export function rackTargetIds(): string[] {
  const ids: string[] = [];
  for (const post of POSTS) for (let u = 1; u <= RACK_HEIGHT_U; u += 1) for (const hole of [1, 2, 3] as const) ids.push(`nut:${post}:${u}:${hole}`);
  for (const side of ['left', 'right'] as const) for (let u = 1; u < RACK_HEIGHT_U; u += 1) ids.push(`rail:${side}:${u}`);
  ids.push('server:cart', 'server:rails', 'server:front', 'server:rear', 'ear:left', 'ear:right');
  return ids;
}
