import { RACK_HEIGHT_U, SERVER_DEPTH, U_HEIGHT_INCHES } from './geometry';

export type FirstPersonMode = 'orbit' | 'standing';

export type FirstPersonState = {
  x: number;
  z: number;
  eyeY: number;
  yaw: number;
  pitch: number;
};

export type FirstPersonBox = {
  id?: string;
  x: number;
  z: number;
  width: number;
  depth: number;
};

export type FirstPersonMove = {
  forward?: number;
  strafe?: number;
  vertical?: number;
};

export const FLOOR_WIDTH = 110;
export const FLOOR_DEPTH = 125;
export const FIRST_PERSON_RADIUS = 1.45;
export const FIRST_PERSON_DEFAULT_EYE_Y = 62;
export const FIRST_PERSON_MIN_EYE_Y = 16;
export const FIRST_PERSON_MAX_EYE_Y = 76;
export const FIRST_PERSON_FOV = 60;
export const ORBIT_FOV = 39;
export const FIRST_PERSON_DEFAULT: FirstPersonState = {
  x: 0,
  z: 44,
  eyeY: FIRST_PERSON_DEFAULT_EYE_Y,
  yaw: 0,
  // Tilted down to the equipment, which is all below U24.
  pitch: 0.82,
};

const RACK_BOX: FirstPersonBox = { id: 'rack', x: 0, z: 0, width: 27, depth: 31.3 };
const CART_BOX: FirstPersonBox = { id: 'cart', x: 26, z: 0, width: 20.8, depth: SERVER_DEPTH + 3 };
const SHELF_BOX: FirstPersonBox = { id: 'staging-shelf', x: -32, z: 0, width: 20.5, depth: SERVER_DEPTH + 0.8 };

export function createFirstPersonState(saved?: Partial<FirstPersonState>): FirstPersonState {
  return {
    ...FIRST_PERSON_DEFAULT,
    ...saved,
    x: saved?.x ?? FIRST_PERSON_DEFAULT.x,
    z: saved?.z ?? FIRST_PERSON_DEFAULT.z,
    eyeY: clampEyeY(saved?.eyeY ?? FIRST_PERSON_DEFAULT.eyeY),
    yaw: saved?.yaw ?? FIRST_PERSON_DEFAULT.yaw,
    pitch: clampPitch(saved?.pitch ?? FIRST_PERSON_DEFAULT.pitch),
  };
}

export function clampEyeY(eyeY: number): number {
  return Math.min(FIRST_PERSON_MAX_EYE_Y, Math.max(FIRST_PERSON_MIN_EYE_Y, eyeY));
}

export function clampPitch(pitch: number): number {
  return Math.min(1.05, Math.max(-1.05, pitch));
}

/** Dragging pulls the view along with the pointer, as it does in the orbit view. */
export function lookFirstPerson(state: FirstPersonState, deltaX: number, deltaY: number, sensitivity = 0.005): FirstPersonState {
  return {
    ...state,
    yaw: state.yaw + deltaX * sensitivity,
    pitch: clampPitch(state.pitch - deltaY * sensitivity),
  };
}

export function firstPersonDirection(yaw: number): { x: number; z: number } {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}

function overlapsCircle(box: FirstPersonBox, x: number, z: number, radius: number): boolean {
  const closestX = Math.max(box.x - box.width / 2, Math.min(x, box.x + box.width / 2));
  const closestZ = Math.max(box.z - box.depth / 2, Math.min(z, box.z + box.depth / 2));
  return Math.hypot(x - closestX, z - closestZ) < radius;
}

function pushOutOfBox(box: FirstPersonBox, x: number, z: number, radius: number): { x: number; z: number } {
  const minX = box.x - box.width / 2 - radius;
  const maxX = box.x + box.width / 2 + radius;
  const minZ = box.z - box.depth / 2 - radius;
  const maxZ = box.z + box.depth / 2 + radius;
  if (!overlapsCircle(box, x, z, radius)) return { x, z };
  const distances = [
    { axis: 'x' as const, value: Math.abs(x - minX), position: minX },
    { axis: 'x' as const, value: Math.abs(maxX - x), position: maxX },
    { axis: 'z' as const, value: Math.abs(z - minZ), position: minZ },
    { axis: 'z' as const, value: Math.abs(maxZ - z), position: maxZ },
  ].sort((a, b) => a.value - b.value);
  const nearest = distances[0];
  return nearest.axis === 'x' ? { x: nearest.position, z } : { x, z: nearest.position };
}

export function clampFirstPersonPosition(x: number, z: number, boxes: FirstPersonBox[] = [], radius = FIRST_PERSON_RADIUS): { x: number; z: number } {
  let result = {
    x: Math.min(FLOOR_WIDTH / 2 - radius, Math.max(-FLOOR_WIDTH / 2 + radius, x)),
    z: Math.min(FLOOR_DEPTH / 2 - radius, Math.max(-FLOOR_DEPTH / 2 + radius, z)),
  };
  // Resolve repeatedly so a push out of one obstacle cannot leave the learner in another.
  for (let pass = 0; pass < boxes.length + 2; pass += 1) {
    const before = result;
    for (const box of boxes) result = pushOutOfBox(box, result.x, result.z, radius);
    result = {
      x: Math.min(FLOOR_WIDTH / 2 - radius, Math.max(-FLOOR_WIDTH / 2 + radius, result.x)),
      z: Math.min(FLOOR_DEPTH / 2 - radius, Math.max(-FLOOR_DEPTH / 2 + radius, result.z)),
    };
    if (before.x === result.x && before.z === result.z) break;
  }
  return result;
}

export function moveFirstPerson(
  state: FirstPersonState,
  input: FirstPersonMove,
  deltaSeconds: number,
  boxes: FirstPersonBox[] = [],
  speed = 18,
): FirstPersonState {
  const direction = firstPersonDirection(state.yaw);
  const right = { x: -direction.z, z: direction.x };
  const forward = input.forward ?? 0;
  const strafe = input.strafe ?? 0;
  const distance = Math.max(0, deltaSeconds) * speed;
  const nextX = state.x + (direction.x * forward + right.x * strafe) * distance;
  const nextZ = state.z + (direction.z * forward + right.z * strafe) * distance;
  const position = clampFirstPersonPosition(nextX, nextZ, boxes);
  return { ...state, ...position, eyeY: clampEyeY(state.eyeY + (input.vertical ?? 0) * distance) };
}

export function stepFirstPerson(state: FirstPersonState, amount: number, boxes: FirstPersonBox[] = []): FirstPersonState {
  const direction = firstPersonDirection(state.yaw);
  const position = clampFirstPersonPosition(state.x + direction.x * amount, state.z + direction.z * amount, boxes);
  return { ...state, ...position };
}

export function defaultCollisionBoxes(options: { includeCart?: boolean; includeShelf?: boolean } = {}): FirstPersonBox[] {
  return [
    { ...RACK_BOX },
    ...(options.includeCart ? [{ ...CART_BOX }] : []),
    ...(options.includeShelf ? [{ ...SHELF_BOX }] : []),
  ];
}

export type FirstPersonPreset = 'front' | 'rear' | 'side' | 'close' | 'rack' | 'pdu-a' | 'pdu-b' | 'sw-mgmt' | 'sw-core' | 'server-rear' | 'fs01-rear' | 'db01-rear';

type Spot = { x: number; z: number; eyeY: number; target: { x: number; y: number; z: number } };

const REAR_Z = -(SERVER_DEPTH / 2);
const FRONT_Z = SERVER_DEPTH / 2;
// Equipment sits low in a 42U rack, so most spots crouch and tilt down to it.
const PRESET_SPOTS: Record<Exclude<FirstPersonPreset, 'close'>, Spot> = {
  front: { x: 0, z: 44, eyeY: FIRST_PERSON_DEFAULT_EYE_Y, target: { x: 0, y: 30, z: FRONT_Z } },
  rear: { x: 0, z: -44, eyeY: FIRST_PERSON_DEFAULT_EYE_Y, target: { x: 0, y: 30, z: REAR_Z } },
  side: { x: 40, z: 0, eyeY: FIRST_PERSON_DEFAULT_EYE_Y, target: { x: 10, y: 30, z: 0 } },
  // As far back as the floor allows and on tiptoe, so U1 and U42 are both in view.
  rack: { x: 0, z: 61, eyeY: 72, target: { x: 0, y: 47, z: FRONT_Z } },
  'pdu-a': { x: -24, z: -36, eyeY: FIRST_PERSON_DEFAULT_EYE_Y, target: { x: -11.9, y: 36, z: REAR_Z } },
  'pdu-b': { x: 24, z: -36, eyeY: FIRST_PERSON_DEFAULT_EYE_Y, target: { x: 11.9, y: 36, z: REAR_Z } },
  'sw-mgmt': { x: 0, z: -34, eyeY: 50, target: { x: 0, y: 39, z: REAR_Z } },
  'sw-core': { x: 0, z: -34, eyeY: 50, target: { x: 0, y: 37, z: REAR_Z } },
  'server-rear': { x: 0, z: -36, eyeY: 40, target: { x: 0, y: 24.5, z: REAR_Z } },
  'fs01-rear': { x: 0, z: -36, eyeY: 32, target: { x: 0, y: 17.5, z: REAR_Z } },
  'db01-rear': { x: 0, z: -36, eyeY: 26, target: { x: 0, y: 9, z: REAR_Z } },
};

export function lookAtPoint(from: { x: number; z: number; eyeY: number }, target: { x: number; y: number; z: number }): { yaw: number; pitch: number } {
  const dx = target.x - from.x;
  const dz = target.z - from.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: clampPitch(Math.atan2(from.eyeY - target.y, Math.hypot(dx, dz))) };
}

export function firstPersonPreset(preset: FirstPersonPreset, current: FirstPersonState = FIRST_PERSON_DEFAULT, targetY = 14 * U_HEIGHT_INCHES): FirstPersonState {
  // "Close" stays on the face the learner is already at, level with the U being worked on.
  const side = current.z < 0 ? -1 : 1;
  const spot: Spot = preset === 'close'
    // In front, stay clear of a server pulled fully out on its rails.
    ? { x: 0, z: side > 0 ? frontStandingZ() + 7 : -34, eyeY: clampEyeY(targetY + 8), target: { x: 0, y: targetY, z: side * FRONT_Z } }
    : PRESET_SPOTS[preset] ?? PRESET_SPOTS.front;
  return { x: spot.x, z: spot.z, eyeY: spot.eyeY, ...lookAtPoint(spot, spot.target) };
}

/**
 * Where a carried device follows the pointer: a plane facing the learner, a slide
 * length in front of the rack, and never behind them however close they stand.
 */
export function carryPlaneDistance(camera: { x: number; z: number }, facing: { x: number; z: number }, reach: number): number {
  const toRackCentre = -(camera.x * facing.x + camera.z * facing.z);
  return Math.max(12, toRackCentre - reach);
}

export function collisionBoxFromBounds(bounds: { min: { x: number; z: number }; max: { x: number; z: number } }, id?: string): FirstPersonBox {
  return { id, x: (bounds.min.x + bounds.max.x) / 2, z: (bounds.min.z + bounds.max.z) / 2, width: bounds.max.x - bounds.min.x, depth: bounds.max.z - bounds.min.z };
}

export function isFirstPersonEditableTarget(target: EventTarget | null, guideOpen = false): boolean {
  if (guideOpen) return true;
  const element = target as HTMLElement | null;
  // A key event can be aimed at the window or document, which have no `closest`.
  if (typeof element?.closest !== 'function') return false;
  return Boolean(element.closest('input, select, textarea, [contenteditable="true"], [role="dialog"], .xterm'));
}

export function firstPersonRackHeight(): number {
  return RACK_HEIGHT_U * U_HEIGHT_INCHES;
}

export function frontStandingZ(): number {
  return 20 + SERVER_DEPTH / 2 + 1;
}
