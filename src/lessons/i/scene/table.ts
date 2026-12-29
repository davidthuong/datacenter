import * as THREE from 'three';
import type { Dimm } from '../types';
import { boardMap, createModule } from './board';
import { TABLE } from './framing';
import { box, COLORS, group, label, material, target, type Targets } from './parts';

export interface TableModel {
  root: THREE.Group;
  strap: { band: THREE.Group; worn: THREE.Sprite; free: THREE.Sprite };
  lid: THREE.Group;
  shroud: THREE.Group;
  bags: Record<string, THREE.Group>;
}

const TRAY_Z = 14.6;
const COLUMNS = [-10.2, -3.4, 3.4, 10.2];
/** Every module has its own place on the table and the same one in the tray, so nothing moves when one is taken. */
const ORDER = ['new-r32', 'new-l32', 'new-r16', 'new-d5', 'dimm-a1', 'dimm-a2', 'dimm-a3', 'dimm-a4', 'dimm-b1', 'dimm-b2', 'dimm-b3', 'dimm-b4'];

export function bagPosition(id: string, place: 'table' | 'faulty-bin'): THREE.Vector3 {
  const index = ORDER.indexOf(id);
  return new THREE.Vector3(COLUMNS[index % 4], place === 'table' ? 0.4 : 0.3, (place === 'table' ? 0.4 : TRAY_Z - 2.5) + Math.floor(index / 4) * 2.5);
}

function createBag(parent: THREE.Object3D, dimm: Dimm, targets: Targets): THREE.Group {
  const bag = group(parent, `bag-${dimm.id}`);
  box(bag, [6.3, 0.08, 2.1], [0, 0, 0], 0x8fa3ad, { metalness: 0.5, roughness: 0.3 });
  const module = createModule(dimm);
  module.rotation.set(0, Math.PI / 2, 0);
  module.rotateZ(Math.PI / 2);
  module.position.set(0, 0.25, 0.62);
  bag.add(module);
  const [part, detail] = dimm.label.split(' · ');
  label(bag, [part, detail.replace(/^(\d+ GB) \S+ /, '$1 ')], [0, 0.75, 0.1], [5.6, 1.4]);
  target(targets, bag, `dimm-${dimm.id}`, { size: [6.3, 0.8, 2.2], at: [0, 0.5, 0] });
  return bag;
}

export function createTable(parent: THREE.Object3D, dimms: Dimm[], targets: Targets): TableModel {
  const root = group(parent, 'table', [TABLE.x, TABLE.y, TABLE.z]);
  box(root, [29, 0.5, 17], [0, 0, -0.6], COLORS.frame);
  for (const x of [-13.6, 13.6]) for (const z of [-8, 7]) box(root, [0.6, TABLE.y, 0.6], [x, -TABLE.y / 2, z], COLORS.postEdge);
  // Aim at the free front edge; the second box covers the rest of the top.
  target(targets, root, 'parts-table', { size: [28.6, 0.1, 1.6], at: [0, 0.32, 7.1] }, { size: [28.6, 0.1, 15], at: [0, 0.32, -1.2] });

  const tray = group(root, 'tray', [0, 0, TRAY_Z]);
  box(tray, [29, 0.3, 8.6], [0, 0, 0], COLORS.frameDark);
  for (const z of [-4.3, 4.3]) box(tray, [29, 0.9, 0.3], [0, 0.35, z], COLORS.red);
  for (const x of [-14.4, 14.4]) box(tray, [0.3, 0.9, 8.6], [x, 0.35, 0], COLORS.red);
  for (const x of [-13.6, 13.6]) for (const z of [-3.6, 3.6]) box(tray, [0.6, TABLE.y, 0.6], [x, -TABLE.y / 2, z], COLORS.postEdge);
  label(tray, 'KHAY LINH KIỆN HỎNG', [0, 0.9, 4.9], [11, 1.1], '#ffd2d2');
  target(targets, tray, 'faulty-bin', { size: [28.4, 0.2, 8], at: [0, 0.4, 0] });

  const strap = group(root, 'strap', [10.4, 0.5, -5.2]);
  const band = group(strap, 'band');
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.24, 10, 32), material(COLORS.touch, { metalness: 0.05 }));
  ring.rotation.x = Math.PI / 2;
  band.add(ring);
  const wire = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(1.4, 0, 0), new THREE.Vector3(2.4, 0, -1.4), new THREE.Vector3(1.4, 0, -2.4), new THREE.Vector3(3.2, 0, -3)]), 24, 0.09, 6, false), material(COLORS.black));
  band.add(wire);
  const free = label(strap, 'VÒNG CHỐNG TĨNH ĐIỆN', [-0.4, 0.8, 2.3], [7, 0.8]);
  const worn = label(strap, 'ĐANG ĐEO Ở TAY', [-0.4, 0.8, 2.3], [7, 0.8], '#7af0bd');
  target(targets, strap, 'strap', { size: [7, 1, 5.6], at: [-0.4, 0.4, 0.4] });

  const lid = group(root, 'stored-lid', [0.4, 0.5, -5]);
  box(lid, [11, 0.16, 6.6], [0, 0, 0], COLORS.steel, { metalness: 0.6 });
  const map = new THREE.Mesh(new THREE.PlaneGeometry(9, 4.6), new THREE.MeshBasicMaterial({ map: boardMap() }));
  map.rotation.x = -Math.PI / 2;
  map.position.set(0, 0.1, -0.6);
  lid.add(map);
  label(lid, 'NẮP MÁY', [0, 0.6, 2.6], [4.4, 0.8]);
  target(targets, lid, 'lid-stored', { size: [11, 0.8, 6.6], at: [0, 0.4, 0] });

  const shroud = group(root, 'stored-shroud', [-9.6, 0.5, -5]);
  box(shroud, [7.8, 0.9, 5], [0, 0.4, 0], COLORS.shroud, { metalness: 0.05, roughness: 0.75 });
  for (let rib = -3; rib <= 3; rib += 1) box(shroud, [0.12, 0.08, 4.8], [rib * 1.05, 0.88, 0], 0x5b6f74);
  for (const x of [-2.8, 2.8]) box(shroud, [0.9, 0.1, 0.6], [x, 0.92, 1.8], COLORS.touch);
  label(shroud, 'TẤM DẪN GIÓ', [0, 1.4, 0], [5.4, 0.8]);
  target(targets, shroud, 'shroud-stored', { size: [7.8, 0.9, 5], at: [0, 1, 0] });

  const bags = Object.fromEntries(dimms.map((dimm) => [dimm.id, createBag(root, dimm, targets)]));
  return { root, strap: { band, worn, free }, lid, shroud, bags };
}
