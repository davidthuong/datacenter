import * as THREE from 'three';
import { EQUIPMENT_WIDTH_INCHES, SERVER_DEPTH, U_HEIGHT_INCHES } from '../../../equipment/server-catalog';

export type ViewName = 'front' | 'rear' | 'table' | 'all' | 'psu1' | 'psu2';

export type Frame = {
  position: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
};

export const RACK_HEIGHT = 12 * U_HEIGHT_INCHES;
export const SERVER_CENTER = new THREE.Vector3(0, 8.75, 0);
export const SERVER_FACE_Z = SERVER_DEPTH / 2 + 0.45;
export const TABLE_CENTER = new THREE.Vector3(25, 5, 4);
// In front of the table, so both still fit a narrow phone screen.
export const TRAY_CENTER = new THREE.Vector3(25, 3.25, 17);

const SERVER_FACE_WIDTH = EQUIPMENT_WIDTH_INCHES + 0.8;
const SERVER_FACE_HEIGHT = U_HEIGHT_INCHES * 2 + 0.7;

function distanceForWidth(width: number, aspect: number, fraction: number, fov: number): number {
  const verticalHalf = Math.tan(THREE.MathUtils.degToRad(fov / 2));
  return width / (2 * verticalHalf * Math.max(aspect, 0.1) * fraction);
}

function distanceForHeight(height: number, fraction: number, fov: number): number {
  const verticalHalf = Math.tan(THREE.MathUtils.degToRad(fov / 2));
  return height / (2 * verticalHalf * fraction);
}

/**
 * Pure, deterministic camera framing for the maintenance scene.
 * The distances are chosen from the named bounds rather than from the current
 * camera, so pressing a view button always restores the same fit.
 */
export function framing(view: ViewName, aspect: number): Frame {
  const safeAspect = Math.max(aspect, 0.1);
  const fov = view === 'all' ? 34 : view === 'table' ? 38 : 36;
  const narrow = safeAspect < 1;

  if (view === 'front' || view === 'rear') {
    const target = new THREE.Vector3(0, SERVER_CENTER.y + 0.1, view === 'rear' ? -SERVER_FACE_Z : SERVER_FACE_Z);
    // Wide frames are width-led. Phone frames are still width-led, but leave a
    // little more breathing room so every bay target remains distinct.
    const fraction = narrow ? 0.94 : 0.82;
    const distance = Math.max(
      distanceForWidth(SERVER_FACE_WIDTH, safeAspect, fraction, fov),
      distanceForHeight(SERVER_FACE_HEIGHT, 0.84, fov),
    );
    const direction = view === 'rear' ? -1 : 1;
    return {
      target,
      fov,
      position: new THREE.Vector3(0, target.y + Math.min(1.25, distance * 0.035), target.z + direction * distance),
    };
  }

  if (view === 'psu1' || view === 'psu2') {
    const x = view === 'psu1' ? -6.25 : 6.25;
    const target = new THREE.Vector3(x, 8.3, -SERVER_FACE_Z);
    const width = 5.2;
    const height = 4.2;
    const distance = Math.max(distanceForWidth(width, safeAspect, narrow ? 0.86 : 0.78, fov), distanceForHeight(height, 0.8, fov));
    return { target, fov, position: new THREE.Vector3(x + distance * 0.025, target.y + distance * 0.04, target.z - distance) };
  }

  if (view === 'table') {
    // Look down into the tray: from eye level its walls hide what is inside.
    const target = new THREE.Vector3(TABLE_CENTER.x, 4.2, 10.5);
    const distance = Math.max(distanceForWidth(23, safeAspect, narrow ? 0.94 : 0.82, fov), distanceForHeight(20.5, 0.86, fov));
    const pitch = THREE.MathUtils.degToRad(40);
    return { target, fov, position: new THREE.Vector3(target.x, target.y + Math.sin(pitch) * distance, target.z + Math.cos(pitch) * distance) };
  }

  // Rack, table and tray together, seen from slightly above and to the right.
  const target = new THREE.Vector3(10.5, 7.5, 5);
  const distance = Math.max(
    distanceForWidth(58, safeAspect, narrow ? 0.94 : 0.86, fov),
    distanceForHeight(27, 0.86, fov),
  ) + 18;
  return { target, fov, position: new THREE.Vector3(target.x + distance * 0.08, target.y + distance * 0.3, target.z + distance * 0.95) };
}

export function viewTarget(view: ViewName): THREE.Vector3 {
  return framing(view, 1).target.clone();
}

export type NamedBounds = { min: THREE.Vector3; max: THREE.Vector3 };

export const NAMED_BOUNDS: Record<ViewName, NamedBounds> = {
  front: { min: new THREE.Vector3(-SERVER_FACE_WIDTH / 2, SERVER_CENTER.y - SERVER_FACE_HEIGHT / 2, SERVER_FACE_Z), max: new THREE.Vector3(SERVER_FACE_WIDTH / 2, SERVER_CENTER.y + SERVER_FACE_HEIGHT / 2, SERVER_FACE_Z) },
  rear: { min: new THREE.Vector3(-SERVER_FACE_WIDTH / 2, SERVER_CENTER.y - SERVER_FACE_HEIGHT / 2, -SERVER_FACE_Z), max: new THREE.Vector3(SERVER_FACE_WIDTH / 2, SERVER_CENTER.y + SERVER_FACE_HEIGHT / 2, -SERVER_FACE_Z) },
  psu1: { min: new THREE.Vector3(-9.5, 6.2, -SERVER_FACE_Z), max: new THREE.Vector3(-3.1, 10.4, -SERVER_FACE_Z) },
  psu2: { min: new THREE.Vector3(3.1, 6.2, -SERVER_FACE_Z), max: new THREE.Vector3(9.5, 10.4, -SERVER_FACE_Z) },
  table: { min: new THREE.Vector3(14, 0, -3), max: new THREE.Vector3(36, 8, 22) },
  all: { min: new THREE.Vector3(-15, 0, -15), max: new THREE.Vector3(36, 22, 23) },
};
