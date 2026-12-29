import * as THREE from 'three';
import type { State, ViewName } from '../types';

export interface Frame { position: THREE.Vector3; target: THREE.Vector3; fov: number }

/** Inches. The front of the rack looks towards +z, as in lesson E. */
export const U = 1.75;
export const RACK_UNITS = 12;
export const FACE_Z = 14.3;
export const EXTENSION = 24;
export const CENTER_Y = { app05: 7 * U, app06: 5 * U } as const;
export const TABLE = { x: 38, y: 5, z: 6 } as const;
/** CPU centres on the board, and the first slot and the pitch of the slots next to them. */
export const CPU_X = { A: -4.3, B: 4.3 } as const;
export const SLOT = { first: 1.72, pitch: 0.62, length: 5.6, z: 1 } as const;

const FOV = 34;

/** Distance at which a rectangle fills `fraction` of the frame. */
function distanceFor(width: number, height: number, aspect: number, fraction: number): number {
  const half = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  return Math.max(width / (2 * half * aspect * fraction), height / (2 * half * fraction));
}

/** Looks at `target` from above the floor by `pitch` degrees, from the front. */
function lookDown(target: THREE.Vector3, distance: number, pitch: number): Frame {
  const angle = THREE.MathUtils.degToRad(pitch);
  return { target, fov: FOV, position: new THREE.Vector3(target.x, target.y + Math.sin(angle) * distance, target.z + Math.cos(angle) * distance) };
}

/** Camera of a view button. Depends only on its arguments, so a button always restores the same picture. */
export function framing(view: ViewName, aspectRatio: number, state: Pick<State, 'railOut'>): Frame {
  const aspect = Math.max(aspectRatio, 0.1);
  const out = state.railOut ? EXTENSION : 0;
  switch (view) {
    case 'front': {
      // Extended, the camera stays below SRV-APP05 so that SRV-APP06 is not hidden behind it.
      const target = new THREE.Vector3(0, state.railOut ? 10.2 : 10.5, FACE_Z + out);
      const distance = distanceFor(21.5, 10.5, aspect, 0.94);
      return { target, fov: FOV, position: new THREE.Vector3(0, state.railOut ? 9 : 11.5, target.z + distance) };
    }
    case 'rear': {
      const target = new THREE.Vector3(0, 10.3, -FACE_Z);
      return { target, fov: FOV, position: new THREE.Vector3(0, 11, target.z - distanceFor(23.5, 13.4, aspect, 0.94)) };
    }
    case 'inside':
      return lookDown(new THREE.Vector3(0, CENTER_Y.app05, out + 5.2), distanceFor(20.5, 22, aspect, 0.96), 74);
    case 'cpu1':
    case 'cpu2':
      return lookDown(new THREE.Vector3(CPU_X[view === 'cpu1' ? 'A' : 'B'], CENTER_Y.app05, out + SLOT.z + 0.75), distanceFor(8.1, 8.6, aspect, 0.94), 72);
    case 'table':
      return lookDown(new THREE.Vector3(TABLE.x, TABLE.y, TABLE.z + 6.4), distanceFor(31, 26, aspect, 0.94), 56);
    case 'all': {
      const target = new THREE.Vector3(17, 9, 6);
      const distance = distanceFor(72, 34, aspect, 0.94) + 14;
      return { target, fov: FOV, position: new THREE.Vector3(target.x + distance * 0.06, target.y + distance * 0.34, target.z + distance * 0.93) };
    }
  }
}

export function aim(camera: THREE.PerspectiveCamera, view: ViewName, width: number, height: number, state: Pick<State, 'railOut'>): THREE.Vector3 {
  const frame = framing(view, width / Math.max(height, 1), state);
  camera.fov = frame.fov;
  camera.aspect = width / Math.max(height, 1);
  camera.position.copy(frame.position);
  camera.lookAt(frame.target);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return frame.target;
}
