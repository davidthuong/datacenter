import * as THREE from 'three';
import { createFirstPersonHands, poseFirstPersonHands } from '../../c/scene/hands';
import { availableTargets } from '../interaction';
import { serverLed } from '../engine';
import { createState, serverIds, slotIds } from '../scenario';
import type { Psu, State, ViewName } from '../types';
import { createBoard, createModule, type BoardModel } from './board';
import { EXTENSION } from './framing';
import { box, COLORS, group, setLamp, type Targets } from './parts';
import { createRack, setCord, type RackModel } from './rack';
import { createServer, type ServerModel } from './server';
import { bagPosition, createTable, type TableModel } from './table';

export interface SceneData {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  targets: Targets;
  rack: RackModel;
  servers: Record<'app05' | 'app06', ServerModel>;
  board: BoardModel;
  modules: Record<string, THREE.Group>;
  table: TableModel;
  hands: ReturnType<typeof createFirstPersonHands>;
  held: THREE.Group;
}

export function makeScene(): SceneData {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS.bg);
  scene.fog = new THREE.Fog(COLORS.bg, 220, 520);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 600);
  scene.add(camera, new THREE.HemisphereLight(0xe4fff8, 0x20343a, 2.3));
  for (const [x, y, z, strength] of [[24, 60, 46, 2.6], [-30, 30, -50, 2], [-10, 40, 30, 0.8]]) {
    const light = new THREE.DirectionalLight(0xffffff, strength);
    light.position.set(x, y, z);
    scene.add(light);
  }
  const floor = box(scene, [240, 0.1, 200], [0, -0.6, 0], COLORS.floor, { roughness: 0.95, metalness: 0 });
  floor.name = 'floor';

  const targets: Targets = new Map();
  const dimms = Object.values(createState().dimms);
  const rack = createRack(scene, targets);
  const servers = { app05: createServer(rack.root, 'app05', targets), app06: createServer(rack.root, 'app06', targets) };
  const board = createBoard(servers.app05.root, targets);
  const modules = Object.fromEntries(dimms.map((dimm) => [dimm.id, createModule(dimm)]));
  const table = createTable(scene, dimms, targets);

  const hands = createFirstPersonHands();
  const held = group(camera, 'held-module');
  held.add(createModule(dimms[0]));
  held.rotation.set(0.35, Math.PI / 2 - 0.35, 0);
  camera.add(hands.group);
  for (const root of [held, hands.group]) root.traverse((node) => { node.userData.passThrough = true; });
  return { scene, camera, targets, rack, servers, board, modules, table, hands, held };
}

/** Puts every object where the state says it is and offers only the targets of this view. */
export function showState(data: SceneData, state: State, view: ViewName): void {
  const { rack, servers, board, modules, table, targets } = data;
  rack.root.visible = view !== 'table';
  table.root.visible = view === 'table' || view === 'all';

  servers.app05.root.position.z = state.railOut ? EXTENSION : 0;
  rack.extension.visible = state.railOut;
  servers.app05.lid.visible = state.lidOn;
  board.root.visible = !state.lidOn;
  board.shroud.visible = !state.lidOn && state.shroudOn;
  table.lid.visible = !state.lidOn;
  table.shroud.visible = !state.shroudOn;
  table.strap.band.visible = !state.strapOn;
  table.strap.free.visible = !state.strapOn;
  table.strap.worn.visible = state.strapOn;

  for (const id of serverIds) {
    const server = state.servers[id];
    const { lamps } = servers[id];
    const led = serverLed(state, id);
    setLamp(lamps.power, COLORS.mint, server.power !== 'off');
    setLamp(lamps.health, led === 'green' ? COLORS.mint : COLORS.amber, led !== 'off');
    for (const item of lamps.locator) setLamp(item, COLORS.blue, server.locator);
    for (const psu of [1, 2] as Psu[]) {
      setLamp(lamps.psu[psu], COLORS.mint, server.cords[psu]);
      setCord(rack.cords[id][psu], id, psu, { plugged: server.cords[psu], pulledOut: id === 'app05' && state.railOut });
    }
  }

  for (const slot of slotIds) for (const lever of board.slots[slot].levers) lever.rotation.x = Math.sign(lever.position.z) * 0.55;
  for (const dimm of Object.values(state.dimms)) {
    const { place } = dimm;
    const module = modules[dimm.id];
    const bag = table.bags[dimm.id];
    module.removeFromParent();
    bag.visible = place.type === 'table' || place.type === 'faulty-bin';
    if (place.type === 'table' || place.type === 'faulty-bin') bag.position.copy(bagPosition(dimm.id, place.type));
    if (place.type === 'slot') {
      const { root, levers } = board.slots[place.slot];
      root.add(module);
      module.position.set(0, place.locked ? 0.3 : 0.75, 0);
      if (place.locked) for (const lever of levers) lever.rotation.x = 0;
    }
  }

  const offered = new Set(availableTargets(state, view));
  for (const [id, item] of targets) item.visible = offered.has(id);
}

/** The module in the learner's hand, in front of the camera. */
export function showHands(data: SceneData, state: State, width: number): void {
  const holding = Object.values(state.dimms).some((dimm) => dimm.place.type === 'hand');
  poseFirstPersonHands(data.hands, { visible: holding, viewportWidth: width, pointerSide: 0, carrying: holding, tool: null, reach: 0 });
  data.held.visible = holding;
  const tall = data.camera.aspect < 1;
  data.hands.group.visible = holding && !tall;
  if (tall) {
    // On a phone hands would cover the slot labels: only the module, below the picture's subject.
    const half = Math.tan(THREE.MathUtils.degToRad(data.camera.fov / 2));
    data.held.scale.setScalar(half * data.camera.aspect * 0.2);
    data.held.position.set(0, -half * 0.88, -1);
    return;
  }
  data.held.scale.setScalar(0.17);
  // The shared hands are laid out for a 60 degree lens; shrink them sideways for this narrower one.
  const fit = Math.tan(THREE.MathUtils.degToRad(data.camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(30));
  data.hands.group.scale.set(fit, fit, 1);
  const { x, y, z } = data.hands.right.position;
  data.held.position.set(x * fit - 0.12, y * fit + 0.12, z);
}

export function isShown(object: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) if (!node.visible) return false;
  return true;
}

export function targetAt(data: SceneData, pointer: THREE.Vector2): string | null {
  const ray = new THREE.Raycaster();
  ray.setFromCamera(pointer, data.camera);
  const shown = [...data.targets.values()].filter(isShown);
  return (ray.intersectObjects(shown, true)[0]?.object.userData.target as string | undefined) ?? null;
}

/** Where to aim at a target: the middle of the first of its boxes that is in the frame, or null. */
export function aimPoint(data: SceneData, item: THREE.Object3D): THREE.Vector3 | null {
  const middles = item.children.map((part) => part.getWorldPosition(new THREE.Vector3()));
  return middles.find((point) => { const { x, y, z } = point.clone().project(data.camera); return Math.abs(x) < 0.99 && Math.abs(y) < 0.99 && z < 1; }) ?? null;
}

/** Offered targets that are outside the frame, behind another object, or whose aim point belongs to another target. */
export function auditTargets(data: SceneData): { offScreen: string[]; covered: string[]; stolen: string[] } {
  data.scene.updateMatrixWorld(true);
  const solid: THREE.Object3D[] = [];
  data.scene.traverse((node) => { if (node instanceof THREE.Mesh && !node.userData.target && !node.userData.passThrough && isShown(node)) solid.push(node); });
  const report = { offScreen: [] as string[], covered: [] as string[], stolen: [] as string[] };
  for (const [id, item] of data.targets) {
    if (!isShown(item)) continue;
    const point = aimPoint(data, item);
    if (!point) { report.offScreen.push(id); continue; }
    const onScreen = point.clone().project(data.camera);
    const away = point.clone().sub(data.camera.position);
    const distance = away.length();
    const hit = new THREE.Raycaster(data.camera.position, away.normalize()).intersectObjects(solid, false)[0];
    if (hit && hit.distance < distance - 0.6) report.covered.push(`${id} behind ${hit.object.parent?.name || hit.object.name}`);
    const winner = targetAt(data, new THREE.Vector2(onScreen.x, onScreen.y));
    if (winner !== id) report.stolen.push(`${id} by ${winner}`);
  }
  return report;
}
