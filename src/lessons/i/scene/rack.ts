import * as THREE from 'three';
import type { Psu, ServerId } from '../types';
import { CENTER_Y, EXTENSION, RACK_UNITS, U } from './framing';
import { box, COLORS, group, label, material, target, type Targets, type Vec } from './parts';
import { PSU_X } from './server';

/** Pulled out: the machine is forward on its rails and a cord still in it runs along with it. */
export interface CordState { plugged: boolean; pulledOut: boolean }
export interface CordModel { cable: THREE.Mesh; plug: THREE.Group; area: THREE.Group }
export interface RackModel {
  root: THREE.Group;
  cords: Record<ServerId, Record<Psu, CordModel>>;
  /** Rails and cable arm, seen only while SRV-APP05 is pulled out. */
  extension: THREE.Group;
}

const PLUG_Z = -14.9;

/** The cord leaves sideways, so the one of the upper server does not hang over the lower one. */
export function cordPath(server: ServerId, psu: Psu, { plugged, pulledOut }: CordState): THREE.Vector3[] {
  const side = psu === 1 ? -1 : 1;
  const y = CENTER_Y[server] - 0.1;
  const outlet: Vec = [side * 14.4, server === 'app05' ? 9.6 : 5.6, -11.4];
  const points: Vec[] = plugged && pulledOut
    ? [[PSU_X[psu], y, PLUG_Z - 0.3 + EXTENSION], [PSU_X[psu], y - 0.5, PLUG_Z - 3 + EXTENSION], [PSU_X[psu] + side * 0.6, y - 0.55, PLUG_Z], [side * 11.2, y - 0.9, PLUG_Z - 1.2], outlet]
    : plugged ? [[PSU_X[psu], y, PLUG_Z - 0.3], [PSU_X[psu] + side * 1.8, y - 0.2, PLUG_Z - 1.6], [side * 11.2, y - 0.9, PLUG_Z - 1.2], outlet]
    : [[side * 10.6, y - 1.3, PLUG_Z - 1.2], [side * 11, y - 2.1, PLUG_Z - 1], [side * 12.6, outlet[1] - 1, PLUG_Z + 1], outlet];
  return points.map((point) => new THREE.Vector3(...point));
}

export function cordGeometry(server: ServerId, psu: Psu, cord: CordState): THREE.TubeGeometry {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cordPath(server, psu, cord)), 40, 0.15, 8, false);
}

function createCord(parent: THREE.Object3D, server: ServerId, psu: Psu, targets: Targets): CordModel {
  const cable = new THREE.Mesh(cordGeometry(server, psu, { plugged: true, pulledOut: false }), material(COLORS.amber, { roughness: 0.75, metalness: 0.05 }));
  const plug = group(parent, `plug-${server}-${psu}`);
  box(plug, [1.2, 0.9, 0.7], [0, 0, 0], COLORS.black, { metalness: 0.05 });
  box(plug, [1.24, 0.2, 0.72], [0, 0.2, 0], COLORS.amber, { metalness: 0.05 });
  parent.add(cable);
  // The cord and its plug belong to the target, they never hide it.
  for (const node of [cable, plug]) node.traverse((item) => { item.userData.passThrough = true; });
  const area = target(targets, parent, `cord-${server}-${psu}`, { size: [4.3, 2.7, 1.4], at: [PSU_X[psu], CENTER_Y[server], PLUG_Z] });
  return { cable, plug, area };
}

export function createRack(parent: THREE.Object3D, targets: Targets): RackModel {
  const root = group(parent, 'rack');
  const height = RACK_UNITS * U;
  for (const x of [-10.4, 10.4]) for (const z of [-11.6, 13.4]) {
    box(root, [1.1, height, 0.8], [x, height / 2, z], COLORS.post, { metalness: 0.6 });
    for (let unit = 1; unit <= RACK_UNITS; unit += 1) {
      const y = (unit - 0.5) * U;
      const face = z > 0 ? 0.43 : -0.43;
      for (const hole of [-0.5, 0, 0.5]) box(root, [0.3, 0.26, 0.06], [x, y + hole, z + face], COLORS.black);
      label(root, `U${unit}`, [x + Math.sign(x) * 1.25, y, z + face], [1.3, 0.62], unit >= 5 && unit <= 8 ? '#ffffff' : '#8eacae');
    }
  }
  box(root, [22, 0.5, 26], [0, -0.25, 0.9], COLORS.frameDark);
  box(root, [22, 0.5, 26], [0, height + 0.25, 0.9], COLORS.frame);
  label(root, 'RACK R02', [0, height + 1.2, 13], [6, 1], '#7af0bd');
  for (let unit = 1; unit <= RACK_UNITS; unit += 1) {
    if (unit >= 5 && unit <= 8) continue;
    const y = (unit - 0.5) * U;
    box(root, [19, U - 0.08, 0.2], [0, y, 13.7], COLORS.chassisDark, { metalness: 0.2 });
    box(root, [17.6, U - 0.08, 24], [0, y, 0.6], COLORS.black, { metalness: 0.2 });
    for (let vent = -3; vent <= 3; vent += 1) box(root, [1.7, 0.16, 0.04], [vent * 2.4, y, 13.82], COLORS.frameDark);
  }
  for (const [x, name] of [[-14.4, 'PDU A'], [14.4, 'PDU B']] as const) {
    box(root, [2, 15, 1], [x, 8, -10.7], COLORS.chassisDark);
    label(root, name, [x, 16.2, -11.3], [3.4, 0.8], '#7af0bd');
    for (let outlet = 0; outlet < 6; outlet += 1) box(root, [0.9, 0.9, 0.1], [x, 1.6 + outlet * 2, -11.24], COLORS.black);
  }
  const extension = group(root, 'extension');
  for (const x of [-9, 9]) box(extension, [0.24, 1.3, EXTENSION + 4], [x, CENTER_Y.app05, 14 + EXTENSION / 2 - 4], COLORS.silver, { metalness: 0.8 });
  box(extension, [15.6, 0.5, 0.4], [0, CENTER_Y.app05 - 0.9, -13.4], COLORS.steel);
  box(extension, [0.5, 0.5, 22], [7.4, CENTER_Y.app05 - 0.9, -2.2], COLORS.steel);
  const cords = Object.fromEntries((['app05', 'app06'] as const).map((server) => [server, { 1: createCord(root, server, 1, targets), 2: createCord(root, server, 2, targets) }])) as RackModel['cords'];
  return { root, cords, extension };
}

export function setCord(cord: CordModel, server: ServerId, psu: Psu, state: CordState): void {
  cord.cable.geometry.dispose();
  cord.cable.geometry = cordGeometry(server, psu, state);
  const [end] = cordPath(server, psu, state);
  cord.area.position.z = PLUG_Z + (state.pulledOut ? EXTENSION : 0);
  cord.plug.position.set(end.x, end.y, end.z + (state.plugged ? 0.2 : 0));
}
