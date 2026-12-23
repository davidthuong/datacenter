import * as THREE from 'three';
import { createFirstPersonHands, handToolForSelection, poseFirstPersonHands } from '../../c/scene/hands';
import { SERVER_DEPTH, U_HEIGHT_INCHES } from '../../../equipment/server-catalog';
import type { State } from '../types';
import { RACK_HEIGHT, SERVER_CENTER, TABLE_CENTER, TRAY_CENTER } from './framing';

export const COLORS = {
  bg: 0x071116, floor: 0x0b1c22, black: 0x061016, post: 0x86a8aa, postEdge: 0xb9d8d1,
  frame: 0x536e73, frameDark: 0x1d343c, hole: 0x061016, chassis: 0x31535c,
  chassisDark: 0x142a33, silver: 0xc6d8d1, mint: 0x7af0bd, cyan: 0x5ad3ff,
  amber: 0xf1b85a, red: 0xfb7878, white: 0xe7f8f2,
} as const;

export type TargetObject = THREE.Object3D & { userData: { maintenanceTarget?: string } };
export type SceneData = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  targets: Map<string, THREE.Object3D>;
  parts: Map<string, THREE.Group>;
  bayLights: Map<number, THREE.Mesh>;
  bayCaddies: Map<number, THREE.Group>;
  psuLights: Map<number, THREE.Mesh>;
  psuModules: Map<number, THREE.Group>;
  cords: Map<number, THREE.Mesh>;
  cordPlugs: Map<number, THREE.Mesh>;
  held: THREE.Group;
  hands: ReturnType<typeof createFirstPersonHands>;
  server: THREE.Group;
  rack: THREE.Group;
  table: THREE.Group;
  tray: THREE.Group;
};

export function standardMaterial(color: number, options: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.52, metalness: 0.62, ...options });
}

export function drawLabel(canvas: HTMLCanvasElement, value: string, color: string): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = color; context.textBaseline = 'middle'; context.textAlign = 'center';
  let size = 92;
  context.font = `700 ${size}px monospace`;
  const measured = context.measureText(value).width;
  if (measured > canvas.width - 16) size = Math.floor(size * (canvas.width - 16) / measured);
  context.font = `700 ${size}px monospace`;
  // A dark backing keeps the text readable over pale parts, tray walls and chassis.
  const backing = Math.min(canvas.width, context.measureText(value).width + 28);
  context.fillStyle = 'rgba(5, 14, 18, 0.82)';
  context.fillRect((canvas.width - backing) / 2, canvas.height / 2 - size * 0.66, backing, size * 1.32);
  context.fillStyle = color;
  context.fillText(value, canvas.width / 2, canvas.height / 2);
}

export function labelSprite(value: string, color = '#d7e8e7', width = 4, height = 0.65): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  drawLabel(canvas, value, color);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  const actualHeight = Math.min(height, width / 4);
  sprite.scale.set(actualHeight * 4, actualHeight, 1);
  return sprite;
}

function box(parent: THREE.Object3D, size: [number, number, number], position: [number, number, number], color: number, options: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), standardMaterial(color, options));
  mesh.position.set(...position); parent.add(mesh); return mesh;
}

function targetMesh(id: string, size: [number, number, number], position: [number, number, number]): THREE.Mesh {
  const target = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  target.position.set(...position); target.userData.maintenanceTarget = id; target.name = `target:${id}`; return target;
}

function addTarget(targets: Map<string, THREE.Object3D>, parent: THREE.Object3D, id: string, size: [number, number, number], position: [number, number, number]): THREE.Mesh {
  const target = targetMesh(id, size, position); parent.add(target); targets.set(id, target); return target;
}

function addText(parent: THREE.Object3D, value: string, position: [number, number, number], color = '#d7e8e7', width = 4, height = 0.65): void {
  const sprite = labelSprite(value, color, width, height); sprite.position.set(...position); parent.add(sprite);
}

function addSquareHoles(parent: THREE.Object3D, x: number, z: number, front: boolean): void {
  for (let u = 1; u <= 12; u += 1) {
    const y = (u - 0.5) * U_HEIGHT_INCHES;
    for (const hole of [-0.38, 0, 0.38]) {
      box(parent, [0.26, 0.18, 0.08], [x, y + hole, z + (front ? 0.42 : -0.42)], COLORS.hole, { metalness: 0.1, roughness: 0.88 });
    }
    box(parent, [0.9, 0.025, 0.04], [x, u * U_HEIGHT_INCHES, z + (front ? 0.44 : -0.44)], COLORS.frameDark);
  }
}

function createRack(scene: THREE.Scene): THREE.Group {
  const rack = new THREE.Group(); rack.name = 'maintenance-rack';
  for (const x of [-11, 11]) for (const z of [-11, 13.2]) {
    box(rack, [0.8, RACK_HEIGHT, 0.8], [x, RACK_HEIGHT / 2, z], COLORS.post, { metalness: 0.66 });
    addSquareHoles(rack, x, z, z > 0);
    for (let u = 1; u <= 12; u += 1) addText(rack, `U${u}`, [x + (x < 0 ? -1 : 1) * 1.15, (u - 0.5) * U_HEIGHT_INCHES, z + (z > 0 ? 0.52 : -0.52)], '#d8f6e8', 1.6, 0.55);
  }
  box(rack, [23, 0.5, 25], [0, -0.25, 1.1], COLORS.frameDark);
  box(rack, [23, 0.5, 25], [0, RACK_HEIGHT + 0.25, 1.1], COLORS.frame);
  for (const centre of [5.25, 12.25]) {
    box(rack, [17.6, 3.3, 18], [0, centre, 5], COLORS.chassisDark, { metalness: 0.3 });
    for (let slot = -3; slot <= 3; slot += 1) box(rack, [1.9, 2.5, 0.08], [slot * 2.3, centre, 14.06], COLORS.frameDark, { metalness: 0.25 });
    for (const x of [-9.3, 9.3]) box(rack, [1, 3.3, 0.25], [x, centre, 13.9], COLORS.frame);
  }
  addText(rack, 'R01 · U2–U10', [0, RACK_HEIGHT + 1.1, 0], '#7af0bd', 5.2, 0.65);
  for (const [x, name] of [[-14, 'PDU A'], [14, 'PDU B']] as const) {
    box(rack, [2.4, 9.5, 0.55], [x, 6.3, -8.7], COLORS.chassisDark, { metalness: 0.45 });
    addText(rack, name, [x, 10.5, -9.05], '#7af0bd', 3.2, 0.42);
    for (let outlet = 0; outlet < 5; outlet += 1) box(rack, [0.55, 0.7, 0.16], [x, 2.4 + outlet * 1.55, -9.05], COLORS.hole, { metalness: 0.1, roughness: 0.9 });
  }
  scene.add(rack); return rack;
}

function createServer(scene: THREE.Scene, targets: Map<string, THREE.Object3D>, bayLights: Map<number, THREE.Mesh>, bayCaddies: Map<number, THREE.Group>, psuLights: Map<number, THREE.Mesh>, psuModules: Map<number, THREE.Group>, cords: Map<number, THREE.Mesh>, cordPlugs: Map<number, THREE.Mesh>): THREE.Group {
  const server = new THREE.Group();
  server.position.copy(SERVER_CENTER); server.name = 'server-SRV-DB01';
  const halfDepth = SERVER_DEPTH / 2;
  box(server, [17.6, 3.38, SERVER_DEPTH], [0, 0, 0], COLORS.chassis, { metalness: 0.55 });
  box(server, [17.6, 3.38, 0.1], [0, 0, halfDepth + 0.04], COLORS.frameDark, { metalness: 0.4 });
  box(server, [17.6, 3.38, 0.1], [0, 0, -halfDepth - 0.04], COLORS.frameDark, { metalness: 0.4 });
  for (let vent = -5; vent <= 5; vent += 1) box(server, [0.28, 0.05, 5], [vent * 0.8, 1.71, -3], COLORS.hole, { metalness: 0.1, roughness: 0.9 });
  for (const x of [-9.3, 9.3]) {
    box(server, [1, 3.38, 0.32], [x, 0, halfDepth + 0.05], COLORS.silver, { metalness: 0.8 });
    for (const y of [-1.2, 1.2]) box(server, [0.3, 0.3, 0.12], [x, y, halfDepth + 0.26], COLORS.hole, { metalness: 0.2 });
  }
  const frontZ = halfDepth + 0.31;
  const bayWidth = 2.55; const gap = 0.22;
  for (let bay = 0; bay < 12; bay += 1) {
    const row = bay < 6 ? 1 : 0; const col = bay % 6; const x = -6.93 + col * (bayWidth + gap); const y = row === 1 ? 0.66 : -0.66;
    box(server, [bayWidth, 1.2, 0.04], [x, y, halfDepth + 0.11], COLORS.black, { metalness: 0.1, roughness: 0.9 });
    const caddy = new THREE.Group(); caddy.name = `caddy:${bay}`;
    box(caddy, [bayWidth - 0.06, 1.18, 0.16], [x, y, frontZ], bay >= 8 ? COLORS.chassisDark : COLORS.frame, { metalness: 0.35 });
    box(caddy, [bayWidth - 0.34, 0.9, 0.04], [x, y, frontZ + 0.1], bay >= 8 ? COLORS.frameDark : COLORS.black);
    if (bay <= 7) {
      for (let slat = 0; slat < 4; slat += 1) box(caddy, [0.09, 0.5, 0.03], [x - 0.1 + slat * 0.22, y - 0.14, frontZ + 0.13], COLORS.frameDark);
      const handle = box(caddy, [0.14, 0.8, 0.15], [x + 0.95, y, frontZ + 0.16], COLORS.silver, { metalness: 0.82 });
      handle.name = 'caddy-handle'; handle.userData.closedX = handle.position.x;
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), standardMaterial(COLORS.mint, { emissive: COLORS.mint, emissiveIntensity: 0.8 }));
      led.position.set(x - 0.92, y - 0.25, frontZ + 0.19); caddy.add(led); bayLights.set(bay, led);
    }
    // Position the sprite itself: Object3D.add returns the parent, not the child.
    const number = labelSprite(String(bay), bay >= 8 ? '#5f7678' : '#d7e8e7', 2, 0.42);
    number.position.set(x - 0.45, y + 0.24, frontZ + 0.2); caddy.add(number);
    server.add(caddy); bayCaddies.set(bay, caddy);
    if (bay <= 7) {
      // The closed caddy release target is intentionally the whole face, not the tiny latch.
      addTarget(targets, server, `bay-${bay}-release`, [bayWidth, 1.16, 0.7], [x, y, frontZ + 0.22]);
      addTarget(targets, server, `bay-${bay}-handle`, [bayWidth, 1.1, 0.7], [x, y, frontZ + 0.28]);
      addTarget(targets, server, `bay-${bay}-slot`, [bayWidth, 1.1, 0.8], [x, y, frontZ + 0.32]);
    }
  }
  box(server, [3.2, 0.34, 0.08], [-6.4, -1.5, frontZ], COLORS.chassisDark);
  addText(server, 'SRV-DB01', [-6.4, -1.5, frontZ + 0.12], '#7af0bd', 1.6, 0.4);
  box(server, [0.7, 0.3, 0.12], [7.7, -1.5, frontZ], COLORS.silver, { metalness: 0.8 });
  const powerLed = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), standardMaterial(COLORS.mint, { emissive: COLORS.mint, emissiveIntensity: 0.8 }));
  powerLed.name = 'server-power-led'; powerLed.position.set(6.9, -1.5, frontZ); server.add(powerLed);

  const rearZ = -SERVER_DEPTH / 2 - 0.34;
  for (const slot of [1, 2] as const) {
    const x = slot === 1 ? -6.3 : 6.3;
    const module = new THREE.Group(); module.name = `psu:${slot}`;
    box(module, [4.6, 2.25, 0.26], [x, 0, rearZ], slot === 2 ? 0x392d24 : COLORS.chassisDark);
    box(module, [3.5, 1.35, 0.1], [x, 0, rearZ - 0.18], COLORS.black);
    box(module, [0.32, 1.25, 0.24], [x + (slot === 1 ? 1.9 : -1.9), 0, rearZ - 0.3], COLORS.silver, { metalness: 0.88 });
    box(module, [0.7, 0.28, 0.25], [x, 0.75, rearZ - 0.3], COLORS.mint, { metalness: 0.35 });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), standardMaterial(COLORS.mint, { emissive: COLORS.mint, emissiveIntensity: 0.9 }));
    led.position.set(x - 1.45, -0.65, rearZ - 0.3); module.add(led); psuLights.set(slot, led);
    addText(module, `PSU${slot}`, [x + (slot === 1 ? -1.35 : 1.35), 0.82, rearZ - 0.42], slot === 2 ? '#f1b85a' : '#9eb9b5', 2, 0.32);
    server.add(module); psuModules.set(slot, module);
    box(server, [4.4, 2.2, 0.06], [x, 0, -halfDepth - 0.11], COLORS.black, { metalness: 0.05, roughness: 0.95 });
    addTarget(targets, server, `psu${slot}-cord`, [1.35, 1.4, 1.2], [x, -0.05, rearZ - 0.56]);
    addTarget(targets, server, `psu${slot}-latch`, [1.35, 0.75, 0.9], [x, 0.75, rearZ - 0.5]);
    addTarget(targets, server, `psu${slot}-handle`, [1.2, 1.6, 0.9], [x + (slot === 1 ? 1.9 : -1.9), 0, rearZ - 0.5]);
    addTarget(targets, server, `psu${slot}-slot`, [4.3, 2.25, 0.8], [x, 0, rearZ - 0.3]);
    const cordCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(x, -0.05, rearZ - 0.55), new THREE.Vector3(x, -4.4, -10), new THREE.Vector3(slot === 1 ? -11 : 11, 4.2, -10)]);
    const cord = new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 18, 0.12, 8, false), standardMaterial(COLORS.amber, { roughness: 0.7, metalness: 0.15 }));
    cord.name = `power-cord:${slot}`; cord.userData.raycastExcluded = true; scene.add(cord); cords.set(slot, cord);
    const plug = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.8, 0.7), standardMaterial(0x25363b, { metalness: 0.12, roughness: 0.85 }));
    box(plug, [1.2, 0.18, 0.74], [0, 0.18, 0], COLORS.amber, { metalness: 0.2 });
    plug.name = `power-plug:${slot}`; plug.userData.raycastExcluded = true; plug.position.set(x, SERVER_CENTER.y, rearZ - 0.6); scene.add(plug); cordPlugs.set(slot, plug);
  }
  box(server, [8, 1.65, 0.14], [0, 0, rearZ - 0.26], COLORS.chassisDark);
  for (const x of [-2.4, 0, 2.4]) box(server, [1.5, 0.9, 0.08], [x, -0.3, rearZ - 0.36], COLORS.black);
  addText(server, 'BMC · NIC1 · NIC2', [0, 0.6, rearZ - 0.42], '#5ad3ff', 6, 0.55);
  scene.add(server); return server;
}

function createTable(scene: THREE.Scene, targets: Map<string, THREE.Object3D>): THREE.Group {
  const table = new THREE.Group(); table.name = 'parts-table'; table.position.copy(TABLE_CENTER);
  box(table, [21, 0.55, 13], [0, 0, 0], COLORS.frame, { metalness: 0.48 });
  for (const x of [-9.5, 9.5]) for (const z of [-5.5, 5.5]) box(table, [0.5, 5, 0.5], [x, -2.5, z], COLORS.postEdge);
  addText(table, 'BÀN LINH KIỆN', [0, -0.9, 6.8], '#f1b85a', 8, 1.3); scene.add(table);
  table.traverse((node) => { if (node instanceof THREE.Mesh) node.userData.raycastExcluded = true; });
  addTarget(targets, scene, 'parts-table', [20.4, 2.2, 12.4], [TABLE_CENTER.x, TABLE_CENTER.y + 0.9, TABLE_CENTER.z]); return table;
}

function createTray(scene: THREE.Scene, targets: Map<string, THREE.Object3D>): THREE.Group {
  const tray = new THREE.Group(); tray.name = 'faulty-tray'; tray.position.copy(TRAY_CENTER);
  box(tray, [13, 0.35, 9], [0, 0, 0], COLORS.frameDark);
  box(tray, [13, 1, 0.35], [0, 0.5, -4.3], COLORS.red);
  box(tray, [13, 1, 0.35], [0, 0.5, 4.3], COLORS.red);
  box(tray, [0.35, 1, 9], [-6.3, 0.5, 0], COLORS.red); box(tray, [0.35, 1, 9], [6.3, 0.5, 0], COLORS.red);
  addText(tray, 'KHAY LINH KIỆN HỎNG', [0, 0.2, 5.6], '#fb7878', 9, 1.4); scene.add(tray);
  tray.traverse((node) => { if (node instanceof THREE.Mesh) node.userData.raycastExcluded = true; });
  addTarget(targets, scene, 'faulty-bin', [12.4, 2.2, 8.4], [TRAY_CENTER.x, TRAY_CENTER.y + 2.2, TRAY_CENTER.z]); return tray;
}

export const PART_ORDER = ['psu-750', 'psu-500', 'drive-new', 'drive-small', 'psu-old', 'drive-5', 'psu-a', 'drive-0', 'drive-1', 'drive-2', 'drive-3', 'drive-4', 'drive-6', 'drive-7'];

export function partLabel(id: string): string {
  if (id === 'psu-old') return 'PSU hỏng';
  if (id === 'drive-5') return 'Ổ hỏng';
  if (id === 'psu-500') return '500 W';
  if (id.startsWith('psu')) return '750 W';
  if (id === 'drive-small') return '900 GB';
  return id === 'drive-new' ? '1.2 TB' : `Ổ khay ${id.slice(6)}`;
}

function createParts(scene: THREE.Scene, targets: Map<string, THREE.Object3D>, parts: Map<string, THREE.Group>): void {
  for (const id of PART_ORDER) {
    const group = new THREE.Group(); group.name = `part:${id}`;
    const isPsu = id.startsWith('psu'); const old = id === 'psu-old' || id === 'drive-5';
    const colour = old ? COLORS.red : isPsu ? COLORS.amber : COLORS.cyan;
    box(group, [isPsu ? 3.1 : 2.45, isPsu ? 1.65 : 1.05, isPsu ? 1.45 : 1.25], [0, 0, 0], colour, { metalness: 0.5 });
    box(group, [0.2, isPsu ? 1.1 : 0.7, 0.2], [isPsu ? 1.2 : 0.9, 0, isPsu ? 0.82 : 0.72], COLORS.silver, { metalness: 0.85 });
    addText(group, partLabel(id), [0, 1.55, 0], old ? '#ffd9d9' : '#f7d9a0', 4.4, 1.1);
    group.visible = false; group.traverse((node) => { if (node instanceof THREE.Mesh) node.userData.raycastExcluded = true; }); scene.add(group); parts.set(id, group);
    addTarget(targets, scene, `part-${id}`, [isPsu ? 3.8 : 3.0, 2.2, 2.1], [0, 0, 0]);
  }
}

export function makeScene(): SceneData {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(COLORS.bg); scene.fog = new THREE.Fog(COLORS.bg, 180, 460);
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 400); scene.add(camera);
  const targets = new Map<string, THREE.Object3D>(); const parts = new Map<string, THREE.Group>(); const bayLights = new Map<number, THREE.Mesh>(); const bayCaddies = new Map<number, THREE.Group>(); const psuLights = new Map<number, THREE.Mesh>(); const psuModules = new Map<number, THREE.Group>(); const cords = new Map<number, THREE.Mesh>(); const cordPlugs = new Map<number, THREE.Mesh>();
  scene.add(new THREE.HemisphereLight(0xd8fff5, COLORS.bg, 2.4)); const key = new THREE.DirectionalLight(0xffffff, 3.5); key.position.set(24, 48, 36); scene.add(key); const fill = new THREE.DirectionalLight(COLORS.cyan, 1.5); fill.position.set(-30, 25, 18); scene.add(fill);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(150, 150), standardMaterial(COLORS.floor, { roughness: 0.9, metalness: 0.05 })); floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const rack = createRack(scene); const server = createServer(scene, targets, bayLights, bayCaddies, psuLights, psuModules, cords, cordPlugs); const table = createTable(scene, targets); const tray = createTray(scene, targets); createParts(scene, targets, parts);
  const held = new THREE.Group(); held.name = 'held-part'; held.visible = false; box(held, [0.44, 0.2, 0.3], [0, 0, 0], COLORS.amber); const heldLabel = labelSprite('ĐANG CẦM', '#f1b85a', 0.9, 0.13); heldLabel.name = 'held-label'; heldLabel.position.set(0, 0.2, 0); held.add(heldLabel); camera.add(held);
  const hands = createFirstPersonHands(); hands.group.visible = false; camera.add(hands.group);
  for (const root of [held, hands.group]) root.traverse((node) => { node.userData.raycastExcluded = true; });
  return { scene, camera, targets, parts, bayLights, bayCaddies, psuLights, psuModules, cords, cordPlugs, held, hands, server, rack, table, tray };
}

export function updateHands(data: SceneData, state: State, width: number): void {
  const held = state.hand ? state.parts[state.hand] : undefined;
  data.hands.group.visible = Boolean(held);
  poseFirstPersonHands(data.hands, { visible: Boolean(held), viewportWidth: width, pointerSide: 0, carrying: Boolean(held), tool: handToolForSelection(null, false), reach: 0 });
  // The shared hands are laid out for the 60 degree standing view; shrink them sideways for this narrower lens.
  const fit = Math.tan(THREE.MathUtils.degToRad(data.camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(30));
  data.hands.group.scale.set(fit, fit, 1);
  data.held.position.set(data.hands.right.position.x * fit - 0.1, data.hands.right.position.y * fit + 0.22, data.hands.right.position.z);
}

export function disposeScene(scene: THREE.Scene): void {
  scene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    mesh.geometry?.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    materials.forEach((item) => { item?.dispose(); (item as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial | undefined)?.map?.dispose(); });
  });
}
