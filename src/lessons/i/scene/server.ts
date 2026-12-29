import * as THREE from 'three';
import { serverRecords } from '../scenario';
import type { Psu, ServerId } from '../types';
import { boardMap } from './board';
import { CENTER_Y, FACE_Z } from './framing';
import { box, COLORS, group, label, lamp, print, target, type Targets } from './parts';

export interface ServerModel {
  root: THREE.Group;
  lid: THREE.Group;
  lamps: { power: THREE.Mesh; health: THREE.Mesh; locator: [THREE.Mesh, THREE.Mesh]; psu: Record<Psu, THREE.Mesh> };
}

const HEIGHT = 3.36;
export const PSU_X: Record<Psu, number> = { 1: -6, 2: 6 };

function createFront(root: THREE.Object3D, id: ServerId, targets: Targets) {
  const face = group(root, `front-${id}`, [0, 0, FACE_Z]);
  box(face, [19, HEIGHT, 0.24], [0, 0, -0.14], COLORS.chassisDark);
  for (let bay = 0; bay < 12; bay += 1) {
    const x = -6.7 + (bay % 6) * 2.24;
    const y = bay < 6 ? 0.98 : -0.18;
    box(face, [2.12, 1.04, 0.12], [x, y, 0.04], bay < 8 ? COLORS.frame : COLORS.frameDark);
    for (let slat = 0; slat < 4; slat += 1) box(face, [0.12, 0.6, 0.04], [x - 0.5 + slat * 0.26, y - 0.04, 0.12], COLORS.black);
    box(face, [0.12, 0.78, 0.1], [x + 0.86, y, 0.13], COLORS.silver, { metalness: 0.75 });
  }
  print(face, serverRecords[id].name, [-5, -1.2, 0.14], [5.6, 0.78], '#7af0bd', '#050e12');
  print(face, 'NEBULA N2', [1.4, -1.2, 0.14], [3.4, 0.5], '#9fb4b6');

  // Control panel: power button, locator button, health lamp.
  box(face, [2.3, HEIGHT - 0.3, 0.12], [7.1, 0, 0.04], COLORS.frameDark);
  box(face, [0.9, 0.9, 0.16], [6.65, 0.95, 0.12], COLORS.silver, { metalness: 0.7 });
  const power = lamp(face, [0.42, 0.42, 0.08], [6.65, 0.95, 0.24]);
  print(face, '⏻', [7.65, 0.95, 0.2], [0.8, 0.8]);
  box(face, [0.9, 0.7, 0.16], [6.65, -0.2, 0.12], COLORS.silver, { metalness: 0.7 });
  const locator = lamp(face, [0.42, 0.34, 0.08], [6.65, -0.2, 0.24]);
  print(face, 'ID', [7.65, -0.2, 0.2], [0.8, 0.6]);
  const health = lamp(face, [0.9, 0.3, 0.1], [6.65, -1.2, 0.14]);
  print(face, '♥', [7.65, -1.2, 0.2], [0.7, 0.6]);
  target(targets, face, `power-${id}`, { size: [2.2, 1.3, 0.6], at: [7.1, 0.95, 0.4] });
  target(targets, face, `locator-${id}`, { size: [2.2, 1, 0.6], at: [7.1, -0.2, 0.4] });

  for (const x of [-8.85, 8.85]) {
    box(face, [0.9, 2.7, 0.3], [x, 0, 0.12], COLORS.steel, { metalness: 0.7 });
    box(face, [0.44, 1.9, 0.3], [x, 0, 0.4], COLORS.silver, { metalness: 0.8 });
  }
  target(targets, face, `rail-${id}`, { size: [1.6, 3.2, 1.4], at: [9, 0, 0.9] }, { size: [1.6, 3.2, 1.4], at: [-9, 0, 0.9] });
  return { power, locator, health };
}

function createRear(root: THREE.Object3D, id: ServerId) {
  const face = group(root, `rear-${id}`, [0, 0, -14.1]);
  box(face, [17.6, HEIGHT, 0.2], [0, 0, 0.05], COLORS.chassisDark);
  const psu = {} as Record<Psu, THREE.Mesh>;
  for (const number of [1, 2] as const) {
    const x = PSU_X[number];
    box(face, [4.4, 2.5, 0.2], [x, 0, -0.12], COLORS.frame);
    box(face, [1.5, 1.2, 0.12], [x, -0.1, -0.24], COLORS.black);
    box(face, [0.24, 1.6, 0.3], [x + 1.8, 0, -0.3], COLORS.silver, { metalness: 0.8 });
    print(face, `PSU${number}`, [x, 0.92, -0.26], [1.7, 0.46], '#d7e8e7', '#050e12', true);
    psu[number] = lamp(face, [0.34, 0.34, 0.1], [x - 1.7, -0.75, -0.26]);
  }
  for (const x of [-2, 0, 2]) box(face, [1.5, 0.9, 0.12], [x, 0.75, -0.12], COLORS.black);
  const locator = lamp(face, [3.4, 0.5, 0.14], [0, -0.75, -0.16]);
  print(face, 'ID', [0, -0.18, -0.12], [0.8, 0.44], '#d7e8e7', null, true);
  return { psu, locator };
}

/** Both servers are built the same way; only the front label differs. */
export function createServer(parent: THREE.Object3D, id: ServerId, targets: Targets): ServerModel {
  const root = group(parent, `server-${id}`, [0, CENTER_Y[id], 0]);
  box(root, [17.5, 0.1, 28], [0, -HEIGHT / 2 + 0.05, 0], COLORS.frame);
  for (const x of [-8.7, 8.7]) box(root, [0.12, HEIGHT - 0.1, 28], [x, 0, 0], COLORS.chassis);
  const front = createFront(root, id, targets);
  const rear = createRear(root, id);
  const lid = group(root, `lid-${id}`, [0, HEIGHT / 2 - 0.03, 0]);
  box(lid, [17.5, 0.1, 28], [0, 0, 0], COLORS.steel, { metalness: 0.6 });
  if (id === 'app05') {
    const map = new THREE.Mesh(new THREE.PlaneGeometry(14, 7.1), new THREE.MeshBasicMaterial({ map: boardMap() }));
    map.rotation.x = -Math.PI / 2;
    map.position.set(0, 0.08, 3);
    lid.add(map);
    box(lid, [3.2, 0.16, 1.2], [0, 0.1, 10], COLORS.touch, { metalness: 0.05 });
    label(lid, 'LẪY NẮP', [0, 0.5, 11.4], [3.4, 0.6]);
    target(targets, lid, 'lid', { size: [17, 0.7, 24], at: [0, 0.4, 2] });
  }
  return { root, lid, lamps: { power: front.power, health: front.health, locator: [front.locator, rear.locator], psu: rear.psu } };
}
