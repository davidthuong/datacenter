import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { createFirstPersonHands, handToolForSelection, poseFirstPersonHands } from '../../c/scene/hands';
import { EQUIPMENT_WIDTH_INCHES, SERVER_DEPTH, U_HEIGHT_INCHES } from '../../../equipment/server-catalog';
import type { State } from '../types';
import { actionForClickTarget } from '../interaction';

type ViewName = 'front' | 'rear' | 'table' | 'all';
type Props = { state: State; feedback: string; onAction: (action: any) => void; onNotify?: (message: string) => void; onWait?: () => void };
type TargetObject = THREE.Object3D & { userData: { maintenanceTarget?: string } };

type SceneData = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  targets: Map<string, THREE.Object3D>;
  parts: Map<string, THREE.Group>;
  bayLights: Map<number, THREE.Mesh>;
  psuLights: Map<number, THREE.Mesh>;
  held: THREE.Group;
  hands: ReturnType<typeof createFirstPersonHands>;
};

const COLORS = {
  bg: 0x071116,
  floor: 0x0b1c22,
  rack: 0x29434b,
  edge: 0x91aaa8,
  chassis: 0x31535c,
  dark: 0x0a171d,
  black: 0x061016,
  mint: 0x7af0bd,
  cyan: 0x5ad3ff,
  amber: 0xf1b85a,
  red: 0xfb7878,
  white: 0xe7f8f2,
} as const;

function material(color: number, options: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.55, ...options });
}

function labelSprite(text: string, color = '#d7e8e7', width = 4, height = 0.65): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  canvas.width = 900;
  canvas.height = 180;
  if (context) {
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = color;
    context.font = '700 64px monospace';
    context.textBaseline = 'middle';
    context.fillText(text, 18, canvas.height / 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set(width, height, 1);
  return sprite;
}

function targetMesh(id: string, geometry: THREE.BufferGeometry, position: THREE.Vector3): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  mesh.position.copy(position);
  mesh.userData.maintenanceTarget = id;
  mesh.name = `target:${id}`;
  return mesh;
}

function box(parent: THREE.Object3D, size: [number, number, number], position: [number, number, number], color: number, options: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material(color, options));
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}

function text(parent: THREE.Object3D, value: string, position: [number, number, number], color = '#d7e8e7', width = 4, height = 0.65): void {
  const sprite = labelSprite(value, color, width, height);
  sprite.position.set(...position);
  parent.add(sprite);
}

function addTarget(targets: Map<string, THREE.Object3D>, parent: THREE.Object3D, id: string, size: [number, number, number], position: [number, number, number]): void {
  const target = targetMesh(id, new THREE.BoxGeometry(...size), new THREE.Vector3(...position));
  parent.add(target);
  targets.set(id, target);
}

function makeScene(): SceneData {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS.bg);
  scene.fog = new THREE.Fog(COLORS.bg, 100, 260);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 400);
  camera.position.set(0, 15, 70);
  camera.lookAt(0, 16, 0);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const targets = new Map<string, THREE.Object3D>();
  const parts = new Map<string, THREE.Group>();
  const bayLights = new Map<number, THREE.Mesh>();
  const psuLights = new Map<number, THREE.Mesh>();

  scene.add(new THREE.HemisphereLight(0xd8fff5, COLORS.bg, 2.2));
  const key = new THREE.DirectionalLight(0xffffff, 3.1);
  key.position.set(28, 54, 45);
  scene.add(key);
  const fill = new THREE.DirectionalLight(COLORS.cyan, 1.2);
  fill.position.set(-30, 30, 20);
  scene.add(fill);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(150, 150), material(COLORS.floor, { roughness: 0.9, metalness: 0.05 }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const rack = new THREE.Group();
  rack.name = 'maintenance-rack';
  const rackHeight = 12 * U_HEIGHT_INCHES;
  for (const x of [-12, 12]) {
    box(rack, [0.8, rackHeight, 0.8], [x, rackHeight / 2, 0], COLORS.edge, { metalness: 0.75 });
    for (let u = 1; u <= 12; u += 1) text(rack, `U${u}`, [x + (x < 0 ? -1.1 : 1.1), (u - 0.5) * U_HEIGHT_INCHES, 1.0], '#d7e8e7', 1.2, 0.35);
  }
  box(rack, [25, 0.7, 31], [0, -0.35, 0], COLORS.rack);
  box(rack, [25, 0.7, 31], [0, rackHeight + 0.35, 0], COLORS.rack);
  text(rack, 'R01 · U5–U6', [0, rackHeight + 1.4, 0], '#7af0bd', 5.2, 0.65);
  scene.add(rack);

  const server = new THREE.Group();
  server.name = 'server-SRV-DB01';
  server.position.set(0, (5 - 1) * U_HEIGHT_INCHES + U_HEIGHT_INCHES, 0);
  box(server, [EQUIPMENT_WIDTH_INCHES - 0.35, U_HEIGHT_INCHES * 2 - 0.12, SERVER_DEPTH], [0, 0, 0], COLORS.chassis, { metalness: 0.66 });
  box(server, [18.5, 3.35, 0.18], [0, 0, SERVER_DEPTH / 2 + 0.12], COLORS.dark);
  box(server, [18.5, 3.35, 0.18], [0, 0, -SERVER_DEPTH / 2 - 0.12], 0x152a32);
  // front details: 12 independent bays, caddy handles, release buttons and LEDs
  const bayWidth = 2.42;
  const bayGap = 0.16;
  for (let bay = 0; bay < 12; bay += 1) {
    const row = bay < 6 ? 1 : 0;
    const column = bay % 6;
    const x = -6.2 + column * (bayWidth + bayGap);
    const y = row === 0 ? 0.82 : -0.82;
    const open = bay <= 7;
    box(server, [bayWidth, 1.08, 0.14], [x, y, SERVER_DEPTH / 2 + 0.23], open ? COLORS.black : 0x213b43);
    box(server, [0.14, 0.62, 0.12], [x + 0.86, y, SERVER_DEPTH / 2 + 0.36], COLORS.edge, { metalness: 0.8 });
    const release = box(server, [0.46, 0.24, 0.16], [x - 0.88, y - 0.34, SERVER_DEPTH / 2 + 0.34], COLORS.edge, { metalness: 0.7 });
    release.userData.detail = true;
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), material(COLORS.mint, { emissive: COLORS.mint, emissiveIntensity: 0.55 }));
    led.position.set(x - 0.62, y - 0.34, SERVER_DEPTH / 2 + 0.38);
    server.add(led);
    bayLights.set(bay, led);
    if (open) {
      addTarget(targets, server, `bay-${bay}-release`, [0.78, 0.52, 0.65], [x - 0.88, y - 0.34, SERVER_DEPTH / 2 + 0.38]);
      addTarget(targets, server, `bay-${bay}-handle`, [0.48, 0.9, 0.65], [x + 0.86, y, SERVER_DEPTH / 2 + 0.42]);
      addTarget(targets, server, `bay-${bay}-slot`, [bayWidth * 0.86, 0.98, 0.5], [x, y, SERVER_DEPTH / 2 + 0.32]);
    }
  }
  box(server, [3, 0.44, 0.2], [-5.25, -1.4, SERVER_DEPTH / 2 + 0.4], COLORS.mint);
  text(server, 'SRV-DB01', [-5.25, -1.4, SERVER_DEPTH / 2 + 0.56], '#071116', 3.0, 0.35);
  box(server, [19, 0.13, 0.26], [0, 1.68, SERVER_DEPTH / 2 + 0.2], COLORS.edge);
  // rear PSU blocks with deliberately separated plug/latch/handle hit areas
  for (const slot of [1, 2] as const) {
    const x = slot === 1 ? -6.3 : 6.3;
    box(server, [3.7, 1.5, 0.3], [x, -0.35, -SERVER_DEPTH / 2 - 0.17], COLORS.black);
    box(server, [0.24, 0.78, 0.18], [x + (slot === 1 ? 1.42 : -1.42), -0.35, -SERVER_DEPTH / 2 - 0.4], COLORS.edge, { metalness: 0.8 });
    box(server, [0.4, 0.26, 0.12], [x, 0.28, -SERVER_DEPTH / 2 - 0.4], COLORS.edge, { metalness: 0.8 });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), material(COLORS.mint, { emissive: COLORS.mint, emissiveIntensity: 0.7 }));
    led.position.set(x - 1.4, 0.2, -SERVER_DEPTH / 2 - 0.42);
    server.add(led);
    psuLights.set(slot, led);
    addTarget(targets, server, `psu${slot}-cord`, [0.82, 0.95, 0.8], [x, -0.35, -SERVER_DEPTH / 2 - 0.48]);
    addTarget(targets, server, `psu${slot}-latch`, [0.7, 0.52, 0.7], [x, 0.28, -SERVER_DEPTH / 2 - 0.5]);
    addTarget(targets, server, `psu${slot}-handle`, [0.62, 1.2, 0.7], [x + (slot === 1 ? 1.42 : -1.42), -0.35, -SERVER_DEPTH / 2 - 0.5]);
    addTarget(targets, server, `psu${slot}-slot`, [3.0, 1.6, 0.6], [x, -0.35, -SERVER_DEPTH / 2 - 0.3]);
  }
  box(server, [3.9, 1.7, 0.15], [0, 0, -SERVER_DEPTH / 2 - 0.3], COLORS.dark);
  text(server, 'BMC · NIC1 · NIC2', [0, 0, -SERVER_DEPTH / 2 - 0.48], '#5ad3ff', 5.3, 0.42);
  scene.add(server);

  const table = new THREE.Group();
  table.name = 'parts-table';
  table.position.set(28, 0, 0);
  box(table, [22, 0.6, 15], [0, 5, 0], COLORS.rack);
  for (const x of [-9, 9]) for (const z of [-5.5, 5.5]) box(table, [0.5, 5, 0.5], [x, 2.5, z], COLORS.edge);
  text(table, 'BÀN LINH KIỆN', [0, 5.7, 0], '#f1b85a', 7, 0.6);
  scene.add(table);
  addTarget(targets, scene, 'parts-table', [21, 5, 14], [28, 5, 0]);

  const bin = new THREE.Group();
  bin.name = 'faulty-bin';
  bin.position.set(28, 0, 18);
  box(bin, [13, 3.8, 8], [0, 1.9, 0], COLORS.dark);
  box(bin, [13.5, 0.3, 8.5], [0, 3.9, 0], COLORS.edge);
  text(bin, 'KHAY HỎNG', [0, 4.7, 0], '#fb7878', 5.2, 0.6);
  scene.add(bin);
  addTarget(targets, scene, 'faulty-bin', [12.5, 4.2, 7.5], [28, 2, 18]);

  const held = new THREE.Group();
  held.name = 'held-part';
  held.visible = false;
  held.position.set(0, -1.2, -4.2);
  const heldBody = box(held, [2.4, 1.1, 1.1], [0, 0, 0], COLORS.amber);
  heldBody.userData.raycastExcluded = true;
  camera.add(held);
  const hands = createFirstPersonHands();
  hands.group.visible = false;
  camera.add(hands.group);
  scene.add(camera);

  const partPositions: Record<string, THREE.Vector3> = {
    'psu-a': new THREE.Vector3(22, 6.1, 3.2),
    'psu-old': new THREE.Vector3(28, 2.4, 18),
    'psu-750': new THREE.Vector3(22, 6.1, -3.2),
    'psu-500': new THREE.Vector3(28, 6.1, -3.2),
    'drive-0': new THREE.Vector3(22, 6.1, 0),
    'drive-1': new THREE.Vector3(25, 6.1, 0),
    'drive-2': new THREE.Vector3(28, 6.1, 0),
    'drive-3': new THREE.Vector3(31, 6.1, 0),
    'drive-4': new THREE.Vector3(34, 6.1, 0),
    'drive-5': new THREE.Vector3(34, 2.4, 18),
    'drive-6': new THREE.Vector3(37, 6.1, 0),
    'drive-7': new THREE.Vector3(40, 6.1, 0),
    'drive-new': new THREE.Vector3(34, 6.1, -3.2),
    'drive-small': new THREE.Vector3(40, 6.1, -3.2),
  };
  for (const [id, position] of Object.entries(partPositions)) {
    const group = new THREE.Group();
    group.name = `part:${id}`;
    box(group, [id.startsWith('psu') ? 3.2 : 2.1, id.startsWith('psu') ? 1.4 : 0.9, id.startsWith('psu') ? 1.3 : 1.1], [0, 0, 0], id === 'psu-500' || id === 'drive-small' ? COLORS.red : COLORS.amber);
    const display = id === 'psu-750' ? '750 W' : id === 'psu-500' ? '500 W' : id === 'drive-small' ? '900 GB' : id.startsWith('drive-') ? '1.2 TB' : id;
    text(group, display, [0, 1.15, 0], id === 'psu-old' || id === 'drive-5' ? '#fb7878' : '#f1b85a', 3.5, 0.42);
    group.position.copy(position);
    group.visible = false;
    scene.add(group);
    parts.set(id, group);
    addTarget(targets, scene, `part-${id}`, [id.startsWith('psu') ? 3.7 : 2.7, 1.8, 1.8], [position.x, position.y, position.z]);
  }
  return { scene, camera, renderer, targets, parts, bayLights, psuLights, held, hands };
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    mesh.geometry?.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((item) => { item?.dispose(); (item as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial | undefined)?.map?.dispose(); });
  });
}

function objectTarget(object: THREE.Object3D | undefined): string | null {
  let current = object;
  while (current) {
    const value = (current as TargetObject).userData.maintenanceTarget;
    if (typeof value === 'string') return value;
    current = current.parent ?? undefined;
  }
  return null;
}

function cameraPreset(camera: THREE.PerspectiveCamera, view: ViewName, narrow: boolean): void {
  const target = new THREE.Vector3(0, 10, 0);
  if (view === 'front') camera.position.set(0, 10, narrow ? 78 : 66);
  else if (view === 'rear') camera.position.set(0, 10, narrow ? -78 : -66);
  else if (view === 'table') { camera.position.set(28, 18, narrow ? 78 : 58); target.set(28, 4, 0); }
  else camera.position.set(narrow ? 58 : 66, 30, narrow ? 86 : 76);
  camera.lookAt(target);
}

export default function MaintenanceScene({ state, feedback, onAction, onNotify, onWait }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<SceneData | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [view, setView] = useState<ViewName>('front');
  const [guideOpen, setGuideOpen] = useState(false);
  const stateRef = useRef(state);
  const viewRef = useRef(view);
  const dragRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const renderRef = useRef<() => void>(() => undefined);
  const animationRef = useRef<number | null>(null);
  useEffect(() => { stateRef.current = state; renderRef.current(); }, [state]);
  useEffect(() => { viewRef.current = view; renderRef.current(); }, [view]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    let data: SceneData;
    try { data = makeScene(); } catch { setWebglUnavailable(true); return undefined; }
    host.appendChild(data.renderer.domElement);
    sceneRef.current = data;
    const resize = () => {
      const width = host.clientWidth || 640;
      const height = host.clientHeight || 520;
      data.camera.aspect = width / Math.max(height, 1);
      data.camera.updateProjectionMatrix();
      data.renderer.setSize(width, height, false);
      cameraPreset(data.camera, viewRef.current, width < height);
      render();
    };
    const render = () => {
      const current = stateRef.current;
      const width = host.clientWidth || 640;
      const height = host.clientHeight || 520;
      const narrow = width < height;
      const target = new THREE.Vector3(0, 10, 0);
      if (viewRef.current === 'front') target.set(0, 10, 0);
      if (viewRef.current === 'rear') target.set(0, 10, 0);
      if (viewRef.current === 'table') target.set(28, 4, 0);
      if (viewRef.current === 'all') target.set(10, 9, 5);
      // Camera is preset once per view but target is kept stable while the learner orbits.
      void target;
      for (let bay = 0; bay < 12; bay += 1) {
        const led = data.bayLights.get(bay) as THREE.Mesh | undefined;
        if (!led) continue;
        const located = current.locate.includes(bay);
        const part = Object.values(current.parts).find((candidate) => candidate.location.type === 'bay' && candidate.location.bay === bay);
        const color = located ? COLORS.mint : part?.failed ? COLORS.amber : part ? COLORS.cyan : COLORS.edge;
        const mat = led.material as THREE.MeshStandardMaterial;
        mat.color.set(color); mat.emissive.set(color); mat.emissiveIntensity = located ? 1.8 : 0.6;
      }
      const heldPart = current.hand ? current.parts[current.hand] : undefined;
      const rearView = viewRef.current === 'rear';
      const storageView = viewRef.current === 'table' || viewRef.current === 'all';
      const tableTarget = data.targets.get('parts-table');
      const binTarget = data.targets.get('faulty-bin');
      if (tableTarget) tableTarget.visible = Boolean(heldPart) && storageView;
      if (binTarget) binTarget.visible = Boolean(heldPart) && storageView;
      for (const slot of [1, 2] as const) {
        const installed = Object.values(current.parts).find((candidate) => candidate.location.type === 'psu-slot' && candidate.location.slot === slot);
        const cord = data.targets.get(`psu${slot}-cord`);
        const latch = data.targets.get(`psu${slot}-latch`);
        const handle = data.targets.get(`psu${slot}-handle`);
        const slotTarget = data.targets.get(`psu${slot}-slot`);
        if (cord) cord.visible = rearView && Boolean(installed);
        if (latch) latch.visible = rearView && Boolean(installed && !current.cords[slot]);
        if (handle) handle.visible = rearView && Boolean(installed && !current.cords[slot] && current.latches[slot]);
        if (slotTarget) slotTarget.visible = rearView && !installed && heldPart?.kind === 'psu';
        const led = data.psuLights.get(slot) as THREE.Mesh | undefined;
        if (!led) continue;
        const part = Object.values(current.parts).find((candidate) => candidate.location.type === 'psu-slot' && candidate.location.slot === slot);
        const color = part?.failed ? COLORS.amber : part ? COLORS.mint : COLORS.red;
        const mat = led.material as THREE.MeshStandardMaterial;
        mat.color.set(color); mat.emissive.set(color); mat.emissiveIntensity = part?.failed ? 1.5 : 0.8;
      }
      for (const [id, group] of data.parts) {
        const candidate = current.parts[id];
        const location = candidate?.location;
        const inStorage = location?.type === 'table' || location?.type === 'faulty-bin';
        const inRear = location?.type === 'psu-slot';
        const inFront = location?.type === 'bay';
        group.visible = Boolean(location) && (inStorage ? storageView : location.type === 'hand');
        if (inStorage) {
          const storagePosition = location?.type === 'faulty-bin'
            ? new THREE.Vector3(28, 2, 18)
            : new THREE.Vector3(id === 'psu-750' ? 22 : id === 'psu-500' ? 28 : id === 'drive-new' ? 34 : 40, 6.1, -3.2);
          group.position.copy(storagePosition);
        } else if (inRear) {
          group.position.set(location.slot === 1 ? -6.3 : 6.3, 8.4, -SERVER_DEPTH / 2 - 0.42);
        } else if (inFront) {
          const row = location.bay < 6 ? 1 : 0;
          group.position.set(-6.2 + (location.bay % 6) * 2.58, 8.75 + (row === 0 ? 0.82 : -0.82), SERVER_DEPTH / 2 + 0.35);
        }
        const target = data.targets.get(`part-${id}`);
        if (target) {
          target.visible = Boolean(inStorage) && storageView;
          if (inStorage) target.position.copy(group.position);
        }
      }
      for (let bay = 0; bay < 8; bay += 1) {
        const drive = Object.values(current.parts).find((candidate) => candidate.location.type === 'bay' && candidate.location.bay === bay);
        const release = data.targets.get(`bay-${bay}-release`);
        const handle = data.targets.get(`bay-${bay}-handle`);
        const slot = data.targets.get(`bay-${bay}-slot`);
        if (release) release.visible = !rearView && Boolean(drive && !current.handles.includes(bay));
        if (handle) handle.visible = !rearView && Boolean(drive && current.handles.includes(bay));
        if (slot) slot.visible = !rearView && !drive && heldPart?.kind === 'drive';
      }
      const held = current.hand ? current.parts[current.hand] : undefined;
      data.held.visible = Boolean(held);
      if (held) {
        const body = data.held.children[0] as THREE.Mesh;
        const color = held.kind === 'psu' ? COLORS.amber : COLORS.cyan;
        (body.material as THREE.MeshStandardMaterial).color.set(color);
        body.scale.set(held.kind === 'psu' ? 1.15 : 0.9, held.kind === 'psu' ? 0.8 : 1, held.kind === 'psu' ? 0.6 : 1.1);
      }
      data.hands.group.visible = Boolean(held);
      poseFirstPersonHands(data.hands, { visible: Boolean(held), viewportWidth: width, pointerSide: 0, carrying: Boolean(held), tool: handToolForSelection(null, Boolean(held)), reach: 0 });
      data.renderer.render(data.scene, data.camera);
      void narrow;
    };
    renderRef.current = render;
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const pointerMap = new Map<number, { x: number; y: number }>();
    let pinchDistance: number | null = null;
    const point = (event: PointerEvent) => {
      const rect = data.renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1;
    };
    const down = (event: PointerEvent) => {
      pointerMap.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointerMap.size === 2) {
        const points = [...pointerMap.values()];
        pinchDistance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
        dragRef.current = null;
        return;
      }
      dragRef.current = { x: event.clientX, y: event.clientY, moved: false };
      data.renderer.domElement.setPointerCapture?.(event.pointerId);
    };
    const move = (event: PointerEvent) => {
      if (pointerMap.has(event.pointerId)) pointerMap.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointerMap.size === 2 && pinchDistance !== null) {
        const points = [...pointerMap.values()];
        const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
        const midpoint = new THREE.Vector3(0, 10, 0);
        const direction = data.camera.position.clone().sub(midpoint).normalize();
        data.camera.position.addScaledVector(direction, (pinchDistance - distance) * 0.06);
        pinchDistance = distance;
        data.camera.lookAt(midpoint);
        render();
        return;
      }
      const drag = dragRef.current;
      if (!drag) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      const angle = Math.atan2(data.camera.position.x, data.camera.position.z) + dx * 0.008;
      const radius = Math.max(34, Math.hypot(data.camera.position.x, data.camera.position.z));
      data.camera.position.x = Math.sin(angle) * radius;
      data.camera.position.z = Math.cos(angle) * radius;
      data.camera.position.y = THREE.MathUtils.clamp(data.camera.position.y - dy * 0.12, 5, 42);
      data.camera.lookAt(viewRef.current === 'table' ? new THREE.Vector3(28, 4, 0) : new THREE.Vector3(0, 10, 0));
      drag.x = event.clientX; drag.y = event.clientY;
      render();
    };
    const up = (event: PointerEvent) => {
      pointerMap.delete(event.pointerId);
      if (pointerMap.size < 2) pinchDistance = null;
      const drag = dragRef.current;
      dragRef.current = null;
      data.renderer.domElement.releasePointerCapture?.(event.pointerId);
      if (!drag || drag.moved) return;
      point(event);
      raycaster.setFromCamera(pointer, data.camera);
      const hit = raycaster.intersectObjects([...data.targets.values()].filter((item) => item.visible), true)[0];
      const id = objectTarget(hit?.object);
      if (!id) return;
      const result = actionForClickTarget(id, stateRef.current);
      if (result.action) onAction(result.action);
      else if (result.reason) onNotify?.(result.reason);
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const direction = data.camera.position.clone().sub(new THREE.Vector3(0, 10, 0)).normalize();
      data.camera.position.addScaledVector(direction, event.deltaY * 0.06);
      render();
    };
    data.renderer.domElement.addEventListener('pointerdown', down);
    data.renderer.domElement.addEventListener('pointermove', move);
    data.renderer.domElement.addEventListener('pointerup', up);
    data.renderer.domElement.addEventListener('pointercancel', up);
    data.renderer.domElement.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('resize', resize);
    resize();

    if (import.meta.env.DEV) {
      window.__maint3d = {
        targets: () => [...data.targets.keys()].filter((id) => !id.startsWith('part-') || Boolean(stateRef.current.parts[id.slice(5)] && (stateRef.current.parts[id.slice(5)].location.type === 'table' || stateRef.current.parts[id.slice(5)].location.type === 'faulty-bin'))),
        screenPos: (id: string) => {
          const object = data.targets.get(id);
          if (!object) return null;
          const position = object.getWorldPosition(new THREE.Vector3()).project(data.camera);
          const rect = data.renderer.domElement.getBoundingClientRect();
          return { x: rect.left + ((position.x + 1) / 2) * rect.width, y: rect.top + ((-position.y + 1) / 2) * rect.height };
        },
        audit: () => {
          const rect = data.renderer.domElement.getBoundingClientRect();
          const offScreen: string[] = [];
          const hidden: string[] = [];
          const occluded: string[] = [];
          const blockers: THREE.Object3D[] = [];
          data.scene.traverse((node) => {
            if (node instanceof THREE.Mesh && node.visible && !node.userData.maintenanceTarget && !node.userData.raycastExcluded) blockers.push(node);
          });
          const occlusionRay = new THREE.Raycaster();
          for (const [id, object] of data.targets) {
            if (!object.visible) { hidden.push(id); continue; }
            const world = object.getWorldPosition(new THREE.Vector3());
            const position = world.clone().project(data.camera);
            if (position.x < -1 || position.x > 1 || position.y < -1 || position.y > 1) offScreen.push(id);
            const direction = world.clone().sub(data.camera.position);
            const distance = direction.length();
            if (distance > 0) {
              occlusionRay.set(data.camera.position, direction.normalize());
              const blocker = occlusionRay.intersectObjects(blockers, true)[0];
              if (blocker && blocker.distance < distance - 0.08) occluded.push(id);
            }
          }
          return {
            view: viewRef.current,
            offScreen: offScreen.length === 0 ? false : offScreen.join(','),
            hidden: hidden.length === 0 ? false : hidden.join(','),
            occluded: occluded.length === 0 ? false : occluded.join(','),
            canvasWidth: rect.width,
            canvasHeight: rect.height,
          };
        },
      };
    }
    return () => {
      data.renderer.domElement.removeEventListener('pointerdown', down);
      data.renderer.domElement.removeEventListener('pointermove', move);
      data.renderer.domElement.removeEventListener('pointerup', up);
      data.renderer.domElement.removeEventListener('pointercancel', up);
      data.renderer.domElement.removeEventListener('wheel', wheel);
      window.removeEventListener('resize', resize);
      if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
      disposeObject(data.scene);
      data.renderer.dispose();
      data.renderer.domElement.remove();
      sceneRef.current = null;
      if (import.meta.env.DEV) delete window.__maint3d;
    };
  }, [onAction, onNotify]);

  const setPreset = (next: ViewName) => {
    setView(next);
    const scene = sceneRef.current;
    const host = hostRef.current;
    if (!scene || !host) return;
    cameraPreset(scene.camera, next, host.clientWidth < host.clientHeight);
    scene.renderer.render(scene.scene, scene.camera);
  };
  const guide = <>{guideOpen ? <div className="modal-backdrop rack-guide-backdrop" role="presentation"><section className="guide-dialog" role="dialog" aria-modal="true" aria-labelledby="maintenance-guide-title"><div className="guide-dialog-head"><div><span className="eyebrow">THAO TÁC BẢO TRÌ</span><h2 id="maintenance-guide-title">Hướng dẫn thao tác</h2></div><button className="button button-quiet" type="button" onClick={() => setGuideOpen(false)}>Đóng</button></div><div className="guide-dialog-content"><details open><summary>Cách cầm linh kiện</summary><div>Chạm vào một linh kiện trên bàn hoặc trong khay hỏng để cầm. Khi đang cầm, chạm vị trí đích để đặt hoặc lắp.</div></details><details><summary>Cách tháo linh kiện</summary><div>Chạm vào mục tiêu theo thứ tự hiển thị trên cảnh. Nếu chưa đủ điều kiện, thanh trạng thái sẽ giải thích lý do.</div></details><details><summary>Xoay và phóng to</summary><div>Kéo nền để xoay góc nhìn; lăn chuột hoặc chụm hai ngón để zoom. Các nút góc nhìn đưa bạn tới mặt tương ứng.</div></details></div></section></div> : null}</>;
  return <section className="rack-scene panel maintenance-scene" aria-label="Mô phỏng bảo trì nóng SRV-DB01"><div className="rack-scene-head"><div><span className="eyebrow">RACK R01 · BẢO TRÌ NÓNG</span><h2>Thay PSU2 và ổ khay 5</h2></div><div className="rack-scene-head-actions"><span className="rack-note">{state.hand ? `Đang cầm: ${state.parts[state.hand]?.label}` : 'Tay đang trống'}</span></div></div><div className="rack-scene-toolbar maintenance-toolbar"><div className="rack-camera-controls" aria-label="Góc nhìn"><button type="button" onClick={() => setPreset('front')}>Mặt trước</button><button type="button" onClick={() => setPreset('rear')}>Mặt sau</button><button type="button" onClick={() => setPreset('table')}>Bàn linh kiện</button><button type="button" onClick={() => setPreset('all')}>Toàn cảnh</button><button type="button" onClick={() => setGuideOpen(true)}>Hướng dẫn thao tác</button><button type="button" className="button-primary" onClick={() => onWait?.()}>Chờ 15 phút</button></div></div><div className="rack-scene-feedback" role="status" aria-live="polite"><span aria-hidden="true">↳</span>{feedback}{state.hand ? <strong> · {state.parts[state.hand]?.label} đang ở trên tay</strong> : null}</div><div className="rack-scene-stage" ref={hostRef}>{webglUnavailable ? <div className="rack-webgl-error" role="alert"><strong>Không mở được WebGL</strong><span>Trình duyệt hiện tại không hỗ trợ canvas 3D. Hãy dùng terminal để tiếp tục mô phỏng.</span></div> : null}</div><div className="rack-stage-hint">Chạm mục tiêu để thao tác · kéo nền để xoay · lăn chuột hoặc chụm để zoom.</div>{guide}{void animationRef}</section>;
}

declare global {
  interface Window {
    __maint3d?: { targets: () => string[]; screenPos: (id: string) => { x: number; y: number } | null; audit: () => Record<string, unknown> };
  }
}
