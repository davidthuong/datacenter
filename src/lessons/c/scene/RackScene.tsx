import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { fixtureOf, mountOf, switchSlotAllowed } from '../engine';
import type { DeviceMount, FixtureId, FixtureSide, MovableDeviceId, RailSide } from '../types';
import {
  POSTS,
  RACK_HEIGHT_U,
  SERVER_DEPTH,
  U_HEIGHT_INCHES,
  holeHeightInches,
  postX,
  postZ,
  STAGING_SHELF,
  STAGING_SLOT_DATA,
  STAGING_FIXTURE_SLOT_DATA,
  DELIVERY_TABLE,
  DELIVERY_SLOT_DATA,
  targetCenterInches,
  topUnitCenterOffsetInches,
} from './geometry';
import { actionForDrop, chooseRailAttachDevice, nearestServerDropAction, usableRackTool, type RackTool } from './interaction';
import {
  allCablingEndpoints,
  cableRoutePointsForEndpoints,
  CABLE_RADIUS,
  endpointHitArea,
  isRearEndpointVisible,
  snapWithinHalfPitch,
  switchPortPosition,
  PDU_BODY_CENTER_Y,
  PDU_BODY_HEIGHT,
  PDU_BOTTOM_SCREW_Y,
  PDU_FIRST_OUTLET_Y,
  PDU_OUTLET_COUNT,
  PDU_LAYOUT_HEIGHT,
  PDU_OUTLET_PITCH,
  PDU_TARGET_HEIGHT,
  PDU_TITLE_Y,
  PDU_TOP_SCREW_Y,
  type CablingEndpoint,
  type Point3,
} from './cabling';
import {
  FIRST_PERSON_FOV,
  FIRST_PERSON_MAX_EYE_Y,
  FIRST_PERSON_MIN_EYE_Y,
  ORBIT_FOV,
  carryPlaneDistance,
  clampFirstPersonPosition,
  createFirstPersonState,
  defaultCollisionBoxes,
  firstPersonPreset,
  isFirstPersonEditableTarget,
  lookFirstPerson,
  moveFirstPerson,
  stepFirstPerson,
  type FirstPersonBox,
  type FirstPersonMode,
  type FirstPersonPreset,
  type FirstPersonState,
} from './first-person';
import {
  createArmWithHand,
  createFirstPersonHands,
  handToolForSelection,
  poseFirstPersonHands,
  reachProgress,
  type FirstPersonHands,
} from './hands';
import { getServerModel, serverHeightInches, type ServerModelId } from '../../../equipment/server-catalog';
import { buildServerMesh, type ServerMeshGroup } from '../../../equipment/server-mesh';
import { newServerIds, newServers, type NewServerId } from '../../d/scenario';
import type { RackLessonVariant } from '../variant';
import { featuresFor, staysInHand, variantCableActions, variantCableFault, variantLinkStatus, variantLoosePlug, variantPduStatus, variantPsuLive } from '../variant';

type SelectedEndpoint = { id: string; label: string } | null;
type ConnectedFocus = { cableId: string; label: string } | null;
type RackSceneProps = {
  state: any;
  feedback: string;
  selected: SelectedEndpoint;
  connectedFocus: ConnectedFocus;
  onEndpointTap: (id: string) => void;
  onPower: (deviceId?: string) => void;
  onOpenCrashCart: () => void;
  onRequestDisconnect: (cableId: string) => void;
  onClearEndpointSelection: () => void;
  onAction: (action: any) => void;
  onShowTicket: () => void;
  variant?: RackLessonVariant;
  onEscape?: () => void;
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
};

type ViewName = 'front' | 'rear' | 'close' | 'rack' | 'side' | 'pdu-a' | 'pdu-b' | 'sw-mgmt' | 'sw-core' | 'server-rear' | 'fs01-rear' | 'db01-rear' | 'selected-server-rear';
type TargetObject = THREE.Object3D & { userData: { rackTarget?: string; draggable?: string; endpointId?: string; rackAction?: 'power' | 'crash-cart'; deviceId?: MovableDeviceId } };
type PointerPoint = { x: number; y: number };
type DeviceDrag = Extract<DragState, { kind: 'object' | 'fixture' }>;
type DragState =
  | { kind: 'object'; target: string; deviceId: SceneDeviceId; pointerId: number; moved: boolean; startedFromTable: boolean; mode: 'carry' | 'slide'; startPointer: PointerPoint; startZ: number }
  | { kind: 'fixture'; fixtureId: FixtureId; pointerId: number; moved: boolean; startedFromRack: boolean; startPointer: PointerPoint }
  | { kind: 'tool'; tool: RackTool; pointerId: number; moved: boolean; body?: DeviceDrag; startPointer?: PointerPoint }
  | { kind: 'cable'; endpointId: string; pointerId: number; moved: boolean }
  | null;
type PendingToolDrag = { tool: RackTool; pointerId: number; moved: boolean; start: PointerPoint } | null;

type SceneData = {
  scene: THREE.Scene;
  interactionRoot: THREE.Group;
  targetMap: Map<string, THREE.Object3D>;
  endpointMap: Map<string, THREE.Object3D>;
  cablingGroup: THREE.Group;
  server: THREE.Group;
  movableDevices: Map<string, THREE.Group>;
  fixtureDevices: Map<FixtureId, THREE.Group>;
  attachedRails: THREE.Group;
  nuts: THREE.Group;
  helper: THREE.Group;
  hands: FirstPersonHands;
  serverDropTargets: THREE.Group;
};

type SceneDeviceId = MovableDeviceId | NewServerId;
const MOVABLE_DEVICE_IDS: SceneDeviceId[] = ['srv-app02', 'srv-fs01', 'srv-db01', 'ups-01', ...newServerIds];
const FIXTURE_IDS: FixtureId[] = ['sw-core', 'sw-mgmt', 'pdu-a', 'pdu-b'];
const FIXTURE_NAMES: Record<FixtureId, string> = {
  'sw-core': 'SW-CORE',
  'sw-mgmt': 'SW-MGMT',
  'pdu-a': 'PDU A',
  'pdu-b': 'PDU B',
};
const DEVICE_NAMES: Record<string, string> = {
  'srv-app02': 'SRV-APP02',
  'srv-fs01': 'SRV-FS01',
  'srv-db01': 'SRV-DB01',
  'ups-01': 'UPS',
  ...Object.fromEntries(newServerIds.map((id) => [id, newServers[id].name.split(' · ')[0]])),
};
const DEVICE_START_US: Record<string, number> = { 'srv-app02': 14, 'srv-fs01': 10, 'srv-db01': 5, 'ups-01': 1, ...Object.fromEntries(newServerIds.map((id) => [id, newServers[id].startU])) };

const COLORS = {
  bg: 0x071116,
  floor: 0x0b1c22,
  post: 0x86a8aa,
  postEdge: 0xb9d8d1,
  frame: 0x536e73,
  frameDark: 0x1d343c,
  hole: 0x061016,
  chassis: 0x31535c,
  chassisDark: 0x142a33,
  chassisFace: 0x1a3038,
  silver: 0xc6d8d1,
  mint: 0x7af0bd,
  cyan: 0x5ad3ff,
  amber: 0xf1b85a,
  red: 0xfb7878,
  white: 0xe7f8f2,
  violet: 0xc7a6ff,
};

const SERVER_HEIGHT_U = 2;
const RACK_FRONT_Z = postZ['front-left'];
// Wide canvas: cart beside the rack. Narrow canvas (phone): in front of it, otherwise it is out of frame.
const CART_WIDE = new THREE.Vector3(26, 4.7, 0);
const CART_NARROW = new THREE.Vector3(25, 4.7, 0);
const CART_POSITION = CART_WIDE.clone();
const HELPER_IDLE = new THREE.Vector3(-18, 0, 6);
const RACK_CENTER_Y = RACK_HEIGHT_U * U_HEIGHT_INCHES / 2;
const DRAG_SNAP_RADIUS = 36;
const TOOL_DRAG_THRESHOLD = 6;
const OBJECT_DRAG_THRESHOLD = 8;
const SERVER_OUT_Z = 20;
const SLIDE_TRAVEL_PIXELS = 120;

const LINK_LED_OFF = 0x14252b;
const LINK_LED_ON = 0x3dff8f;
const BREAKER_LEVER_Y = 0.55;

function hasFourServers(variant: RackLessonVariant): boolean {
  return featuresFor(variant).fourServers;
}

function isLessonDState(state: any): boolean {
  return Boolean(state?.devices?.['srv-bak01']);
}

function mountOfAny(state: any, deviceId: string): DeviceMount {
  if (isLessonDState(state) && newServerIds.includes(deviceId as NewServerId)) return { ...state.mounts[deviceId], rails: { ...state.mounts[deviceId].rails }, ears: { ...state.mounts[deviceId].ears } };
  if (!state?.mounts?.[deviceId] && deviceId !== 'srv-app02') return { position: 'cart', rails: {}, ears: { left: false, right: false } };
  return mountOf(state, deviceId as MovableDeviceId);
}

function deviceHeightFor(state: any, deviceId: string): number {
  return state.devices[deviceId]?.heightU ?? 2;
}

function standardMaterial(color: number, options: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.52, metalness: 0.68, ...options });
}

function basicMaterial(color: number, options: Partial<THREE.MeshBasicMaterialParameters> = {}): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color, ...options });
}

function textSprite(text: string, color = '#d7e8e7', width = 2.8, height = 0.42, depthTest = true): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const fontSize = 256;
  const padding = 28;
  const lines = text.split(/\\n|\n/);
  const measure = document.createElement('canvas').getContext('2d');
  if (measure) measure.font = `700 ${fontSize}px monospace`;
  const measuredWidth = Math.max(...lines.map((line) => Math.ceil(measure?.measureText(line).width ?? line.length * fontSize * 0.62)));
  canvas.width = measuredWidth + padding * 2;
  canvas.height = fontSize * lines.length + padding * 2;
  const context = canvas.getContext('2d');
  if (context) {
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = color;
    context.font = `700 ${fontSize}px monospace`;
    context.textBaseline = 'middle';
    lines.forEach((line, index) => context.fillText(line, padding, padding + fontSize * (index + 0.5)));
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest, depthWrite: false }));
  // Treat width as a maximum, not a forced stretch. This keeps every canvas
  // label's glyph aspect ratio intact while still bounding long labels.
  const aspect = canvas.width / canvas.height;
  const actualHeight = Math.min(height, width / aspect);
  sprite.scale.set(actualHeight * aspect, actualHeight, 1);
  sprite.userData.textAspect = aspect;
  return sprite;
}

// Names printed on a chassis face: a flat plane turns with the chassis, so the face never cuts it in half.
function textPlane(text: string, color: string, height: number): THREE.Mesh {
  const source = textSprite(text, color, Number.POSITIVE_INFINITY, height).material;
  const canvas = source.map?.image as { width: number; height: number } | undefined;
  const width = canvas ? height * (canvas.width / canvas.height) : height * 4;
  const material = basicMaterial(0xffffff, { map: source.map, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  source.dispose();
  return new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
}

function addText(parent: THREE.Object3D, text: string, position: [number, number, number], color = '#d7e8e7', width = 3.4, height = 0.9): THREE.Sprite {
  const sprite = textSprite(text, color, width, height);
  sprite.position.set(...position);
  parent.add(sprite);
  return sprite;
}

function targetMesh(id: string, geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material) as THREE.Mesh & { userData: { rackTarget?: string } };
  mesh.name = id;
  mesh.userData.rackTarget = id;
  return mesh;
}

function transparentTarget(id: string, geometry: THREE.BufferGeometry): THREE.Mesh {
  return targetMesh(id, geometry, basicMaterial(0xffffff, { transparent: true, opacity: 0, depthWrite: false }));
}

function targetIdFromObject(object: THREE.Object3D | undefined): string | null {
  let current: THREE.Object3D | null = object ?? null;
  while (current) {
    const userData = (current as TargetObject).userData;
    if (typeof userData?.rackTarget === 'string') return userData.rackTarget;
    if (typeof userData?.draggable === 'string') return userData.draggable;
    current = current.parent;
  }
  return null;
}

function endpointIdFromObject(object: THREE.Object3D | undefined): string | null {
  let current: THREE.Object3D | null = object ?? null;
  while (current) {
    const endpointId = (current as TargetObject).userData?.endpointId;
    if (typeof endpointId === 'string') return endpointId;
    current = current.parent;
  }
  return null;
}

function actionIdFromObject(object: THREE.Object3D | undefined): 'power' | 'crash-cart' | null {
  let current: THREE.Object3D | null = object ?? null;
  while (current) {
    const action = (current as TargetObject).userData?.rackAction;
    if (action) return action;
    current = current.parent;
  }
  return null;
}

function serverCenterY(startU: number): number {
  return (startU - 1) * U_HEIGHT_INCHES + (SERVER_HEIGHT_U * U_HEIGHT_INCHES) / 2;
}

function deviceCenterY(startU: number, heightU: number): number {
  return (startU - 1) * U_HEIGHT_INCHES + (heightU * U_HEIGHT_INCHES) / 2;
}

// A rail occupies only the lowest U of the device it carries (holes 1 and 3 of that U).
function railCenterY(u: number): number {
  return (u - 0.5) * U_HEIGHT_INCHES;
}

function clearGroup(group: THREE.Group): void {
  for (const child of [...group.children]) {
    child.traverse((node) => {
      const mesh = node as THREE.Mesh;
      mesh.geometry?.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const item of materials) {
        if (!item) continue;
        (item as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial).map?.dispose();
        item.dispose();
      }
    });
    group.remove(child);
  }
}

function addSquareHole(parent: THREE.Object3D, post: typeof POSTS[number], u: number, hole: 1 | 2 | 3): void {
  const y = holeHeightInches(u, hole);
  const front = post.includes('front');
  const direction = front ? 1 : -1;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.46, 0.06), standardMaterial(COLORS.postEdge, { metalness: 0.45, roughness: 0.4 }));
  frame.position.set(postX[post], y, postZ[post] + direction * 0.49);
  parent.add(frame);
  const holeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.24, 0.08), standardMaterial(COLORS.hole, { metalness: 0.1, roughness: 0.9 }));
  holeMesh.position.set(postX[post], y, postZ[post] + direction * 0.54);
  parent.add(holeMesh);
}

function addRack(scene: THREE.Scene, interactionRoot: THREE.Group): void {
  const height = RACK_HEIGHT_U * U_HEIGHT_INCHES;
  const centerY = height / 2;
  const rack = new THREE.Group();
  rack.name = 'rack-frame';
  const postMaterial = standardMaterial(COLORS.post, { metalness: 0.6, roughness: 0.38 });
  const edgeMaterial = standardMaterial(COLORS.postEdge, { metalness: 0.55, roughness: 0.35 });

  for (const post of POSTS) {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.72, height, 0.72), postMaterial);
    body.position.set(postX[post], centerY, postZ[post]);
    rack.add(body);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.9, height, 0.13), edgeMaterial);
    edge.position.set(postX[post], centerY, postZ[post] + (post.includes('front') ? 0.39 : -0.39));
    rack.add(edge);
    for (let u = 1; u <= RACK_HEIGHT_U; u += 1) {
      const direction = post.includes('front') ? 1 : -1;
      const label = textSprite(`U${u}`, '#d8f6e8', 1.15, 0.9);
      label.position.set(postX[post] + (post.includes('left') ? -0.86 : 0.86), (u - 0.5) * U_HEIGHT_INCHES, postZ[post] + direction * 0.58);
      rack.add(label);
      const boundary = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.035, 0.05), basicMaterial(COLORS.frameDark));
      boundary.position.set(postX[post], u * U_HEIGHT_INCHES, postZ[post] + direction * 0.47);
      rack.add(boundary);
      for (const hole of [1, 2, 3] as const) addSquareHole(rack, post, u, hole);
    }
  }

  const top = new THREE.Mesh(new THREE.BoxGeometry(21.7, 0.45, SERVER_DEPTH + 1.4), edgeMaterial);
  top.position.set(0, height + 0.22, 0);
  const bottom = top.clone();
  bottom.position.y = -0.22;
  // A bright base plate reads as a highlighted drop target once nothing sits on it.
  bottom.material = standardMaterial(COLORS.frameDark);
  rack.add(top, bottom);
  const rearBar = new THREE.Mesh(new THREE.BoxGeometry(20.8, 0.9, 0.42), standardMaterial(COLORS.frameDark));
  // Keep the crossbar inside the rear posts so a rear inspection is not occluded.
  rearBar.position.set(0, centerY, postZ['rear-left'] + 0.72);
  rack.add(rearBar);
  addText(rack, `R01 · ${RACK_HEIGHT_U}U`, [0, height + 0.72, 0], '#7af0bd', 4.6);
  scene.add(rack);

  const candidateTargets = new THREE.Group();
  for (const post of POSTS) {
    for (let u = 1; u <= RACK_HEIGHT_U; u += 1) {
      for (const hole of [1, 2, 3] as const) {
        const id = `nut:${post}:${u}:${hole}`;
        const target = transparentTarget(id, new THREE.BoxGeometry(0.7, 0.42, 0.7));
        target.position.set(postX[post], holeHeightInches(u, hole), postZ[post]);
        candidateTargets.add(target);
      }
    }
  }
  for (const side of ['left', 'right'] as const) {
    for (let u = 1; u < RACK_HEIGHT_U; u += 1) {
      for (const id of [`rail:${side}:${u}`, ...MOVABLE_DEVICE_IDS.filter((deviceId) => deviceId !== 'srv-app02').map((deviceId) => `${deviceId}:rail:${side}:${u}`)]) {
        const target = transparentTarget(id, new THREE.BoxGeometry(1.8, U_HEIGHT_INCHES * 0.7, SERVER_DEPTH + 1.4));
        target.position.set(side === 'left' ? -9.5 : 9.5, railCenterY(u), 0);
        candidateTargets.add(target);
      }
    }
  }
  interactionRoot.add(candidateTargets);
}

function createServerVisual(modelId: ServerModelId, displayName: string): ServerMeshGroup {
  const model = getServerModel(modelId);
  if (!model) throw new Error(`Unknown Nebula server model: ${modelId}`);
  const visual = buildServerMesh(model, { name: `server-catalog:${displayName}` });
  const powerButton = visual.getObjectByName('power-button');
  if (powerButton) powerButton.visible = false;
  for (const objectName of ['name-label', 'service-tag-tab']) {
    const plate = visual.getObjectByName(objectName) as THREE.Mesh | undefined;
    if (!plate) continue;
    const materials = Array.isArray(plate.material) ? plate.material : [plate.material];
    for (const material of materials) {
      if (material instanceof THREE.MeshBasicMaterial || material instanceof THREE.MeshStandardMaterial) material.color.set(0x0a171d);
    }
  }
  // The strip under the drive bays is the only free room for a name plate.
  const label = textPlane(displayName, '#e7f8f2', model.heightU === 1 ? 0.5 : 0.82);
  label.name = 'server-name-label';
  label.position.set(-5.3, -serverHeightInches(model) / 2 + (model.heightU === 1 ? 0.3 : 0.5), SERVER_DEPTH / 2 + 0.34);
  label.userData.detail = true;
  label.userData.raycastable = false;
  label.raycast = () => undefined;
  label.renderOrder = 3;
  visual.add(label);
  return visual;
}

function addDevice(scene: THREE.Scene, name: string, u: number, heightU: number, color: number, kind: 'server' | 'switch' | 'ups', targetMap?: Map<string, THREE.Object3D>, requestedModelId?: ServerModelId, variant: RackLessonVariant = 'c'): THREE.Group {
  const features = featuresFor(variant);
  const group = new THREE.Group();
  const deviceId = name === 'SW-CORE' ? 'sw-core' : name === 'SW-MGMT' ? 'sw-mgmt' : name === 'SRV-FS01' ? 'srv-fs01' : name === 'SRV-DB01' ? 'srv-db01' : name === 'UPS' ? 'ups-01' : name.split(' · ')[0].toLowerCase().replace('srv-backup01', 'srv-bak01');
  group.name = `device:${deviceId}`;
  group.userData.deviceId = deviceId;
  const deviceDepth = kind === 'switch' ? 16 : SERVER_DEPTH;
  const serverModelId = kind === 'server'
    ? requestedModelId ?? (heightU === 1 ? 'nebula-n1-general' : heightU === 2 ? 'nebula-n2-general' : heightU === 4 ? 'nebula-s4-storage' : null)
    : null;
  const serverModel = serverModelId ? getServerModel(serverModelId) : undefined;
  if (kind === 'server' && !serverModel) throw new Error(`No Nebula server model for ${heightU}U ${name}`);
  const height = serverModel ? serverHeightInches(serverModel) : heightU * U_HEIGHT_INCHES - 0.12;

  if (serverModel) {
    group.add(createServerVisual(serverModel.id, name.split(' · ')[0]));
  } else {
    const body = new THREE.Mesh(new THREE.BoxGeometry(18.7, height, deviceDepth), standardMaterial(color));
    body.userData.chassis = kind === 'switch' || kind === 'ups';
    group.add(body);
    const face = new THREE.Mesh(new THREE.BoxGeometry(18.4, height - 0.14, 0.16), standardMaterial(COLORS.chassisFace));
    face.position.z = deviceDepth / 2 + 0.06;
    group.add(face);
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(17.8, height - 0.32, 0.08), standardMaterial(kind === 'switch' ? 0x123a45 : 0x172b33));
    bezel.position.z = deviceDepth / 2 + 0.18;
    group.add(bezel);
    for (let index = 0; index < (kind === 'switch' ? 12 : 4); index += 1) {
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), standardMaterial(index % 3 === 0 ? COLORS.mint : COLORS.cyan, { emissive: index % 3 === 0 ? COLORS.mint : COLORS.cyan, emissiveIntensity: 0.4 }));
      led.position.set(-7.3 + index * 1.2, 0, deviceDepth / 2 + 0.31);
      group.add(led);
    }
  }

  if (kind === 'ups') {
    for (let bay = 0; bay < 4; bay += 1) {
      const slot = new THREE.Mesh(new THREE.BoxGeometry(2.6, Math.min(0.55, height * 0.45), 0.1), standardMaterial(0x0a171d));
      slot.position.set(-6.4 + bay * 3.7, 0, deviceDepth / 2 + 0.3);
      group.add(slot);
    }
    for (const x of [-9.8, 9.8]) {
      const ear = new THREE.Mesh(new THREE.BoxGeometry(1.2, 3.25, 0.34), standardMaterial(COLORS.silver, { metalness: 0.55, roughness: 0.35 }));
      ear.position.set(x, 0, deviceDepth / 2 + 0.45);
      ear.userData.chassis = true;
      group.add(ear);
      const earTargetId = `${deviceId}:ear:${x < 0 ? 'left' : 'right'}`;
      const earTarget = targetMesh(earTargetId, new THREE.BoxGeometry(1.5, 3.3, 1.6).translate(0, -0.875, 0), basicMaterial(0xffffff, { transparent: true, opacity: 0, depthWrite: false }));
      earTarget.position.set(x, 0.875, deviceDepth / 2 + 0.5);
      group.add(earTarget);
      targetMap?.set(earTargetId, earTarget);
    }
  } else if (kind === 'server') {
    for (const x of [-9.8, 9.8]) {
      const earTargetId = `${deviceId}:ear:${x < 0 ? 'left' : 'right'}`;
      const earHeight = features.fourServers ? Math.min(1.2, Math.max(0.9, height * 0.8)) : 3.3;
      const earTarget = targetMesh(earTargetId, new THREE.BoxGeometry(1.5, earHeight, 1.6).translate(0, features.fourServers ? 0 : -0.875, 0), basicMaterial(0xffffff, { transparent: true, opacity: 0, depthWrite: false }));
      earTarget.position.set(x, features.fourServers ? topUnitCenterOffsetInches(heightU) : 0.875, deviceDepth / 2 + 0.5);
      group.add(earTarget);
      targetMap?.set(earTargetId, earTarget);
    }
  }

  // The switches are mounted from the rear: their port face is flush with the rear posts.
  const groupZ = kind === 'switch' ? postZ['rear-left'] + deviceDepth / 2 : RACK_FRONT_Z - deviceDepth / 2;
  group.position.set(0, kind === 'server' ? deviceCenterY(u, heightU) : serverCenterY(u), groupZ);
  if (kind !== 'server') {
    const label = textPlane(name, '#e7f8f2', heightU === 1 ? 0.8 : 0.95);
    label.position.set(-6.9, heightU === 1 ? 0.3 : height / 2 - 0.6, deviceDepth / 2 + 0.42);
    group.add(label);
  }
  if (kind === 'ups') {
    const rearFace = new THREE.Mesh(new THREE.BoxGeometry(18.3, height - 0.16, 0.14), standardMaterial(0x10252d));
    rearFace.position.z = -deviceDepth / 2 - 0.06;
    group.add(rearFace);
  }
  if (kind === 'server') {
    const powerY = -height / 2 + 0.6;
    const powerButton = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.82, 0.2), standardMaterial(COLORS.amber, { roughness: 0.7 }));
    powerButton.name = `${deviceId}-power`;
    powerButton.position.set(7.2, powerY, deviceDepth / 2 + 0.42);
    powerButton.userData.rackAction = 'power';
    powerButton.userData.face = 1;
    powerButton.userData.deviceId = deviceId;
    group.add(powerButton);
    const powerLabel = textPlane('NÚT NGUỒN', '#1a1206', 0.5);
    powerLabel.position.set(7.2, powerY, deviceDepth / 2 + 0.55);
    powerLabel.userData.rackAction = 'power';
    powerLabel.userData.face = 1;
    powerLabel.userData.deviceId = deviceId;
    group.add(powerLabel);
  }
  if (kind === 'switch') {
    const rearFace = new THREE.Mesh(new THREE.BoxGeometry(18.3, height - 0.16, 0.14), standardMaterial(0x10252d));
    rearFace.position.z = -deviceDepth / 2 - 0.06;
    group.add(rearFace);
    const objectTarget = transparentTarget(`${deviceId}:object`, new THREE.BoxGeometry(20.9, height + 0.5, deviceDepth + 1.2));
    objectTarget.userData.draggable = `${deviceId}:object`;
    group.add(objectTarget);
    targetMap?.set(`${deviceId}:object`, objectTarget);
    for (const side of ['left', 'right'] as const) {
      // The ear stays in sight without its screw, so the learner can see where one goes.
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(1.3, height, 0.3), standardMaterial(COLORS.silver, { metalness: 0.55, roughness: 0.35 }));
      bracket.position.set(side === 'left' ? -10 : 10, 0, -deviceDepth / 2 - 0.25);
      group.add(bracket);
      const screw = createScrew();
      screw.name = `${deviceId}-screw-${side}`;
      screw.position.set(side === 'left' ? -10 : 10, 0, -deviceDepth / 2 - 0.58);
      screw.rotation.y = Math.PI;
      group.add(screw);
      const target = transparentTarget(`${deviceId}:screw:${side}`, new THREE.BoxGeometry(2.4, 2.4, 1.8));
      target.position.set(side === 'left' ? -10 : 10, 0, -deviceDepth / 2 - 0.6);
      group.add(target);
      targetMap?.set(`${deviceId}:screw:${side}`, target);
    }
    const modelledPorts = new Map(allCablingEndpoints(14, {}, {}, hasFourServers(variant), featuresFor(variant).cleanEndpointNames)
      .filter((endpoint) => endpoint.deviceId === deviceId)
      .map((endpoint) => [Number(endpoint.id.split('-').at(-1)), endpoint.usable]));
    for (let port = 1; port <= 25; port += 1) {
      const worldPort = switchPortPosition(port, u);
      const x = worldPort.x;
      const y = worldPort.y - serverCenterY(u);
      const z = worldPort.z - groupZ;
      if (!modelledPorts.has(port)) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.46, 0.18), standardMaterial(0x061016, { metalness: 0.15, roughness: 0.86 }));
        cap.position.set(x, y, z);
        cap.name = `${name}-rear-port-${port}`;
        group.add(cap);
      }
      const usable = modelledPorts.get(port) === true;
      const portLabel = textSprite(String(port), usable ? '#7af0bd' : '#587277', 0.78, 0.62);
      portLabel.name = `${name}-rear-port-label-${port}`;
      const rowDirection = port <= 13 ? -1 : 1;
      portLabel.position.set(x, y + rowDirection * 0.82, z - 0.08);
      group.add(portLabel);
    }
  }
  scene.add(group);
  return group;
}

function addRackDevices(scene: THREE.Scene, targetMap: Map<string, THREE.Object3D>, variant: RackLessonVariant = 'c'): { movableDevices: Map<string, THREE.Group>; fixtureDevices: Map<FixtureId, THREE.Group> } {
  const movableDevices = new Map<string, THREE.Group>();
  const fixtureDevices = new Map<FixtureId, THREE.Group>();
  for (const [name, u, heightU, color, kind, deviceId] of [
    ['UPS', 1, 2, 0x3e5960, 'ups', 'ups-01'],
    ['SRV-DB01', 5, 2, 0x304b58, 'server', 'srv-db01'],
    ['SRV-FS01', 10, 2, 0x304b58, 'server', 'srv-fs01'],
  ] as const) {
    const group = addDevice(scene, name, u, heightU, color, kind, targetMap, undefined, variant);
    const targetId = `${deviceId}:object`;
    group.userData.draggable = targetId;
    // Wide enough to take in both ear plates: they are what a hand grabs first.
    const target = transparentTarget(targetId, new THREE.BoxGeometry(20.9, 3.8, SERVER_DEPTH + 0.8));
    target.userData.draggable = targetId;
    group.add(target);
    targetMap.set(targetId, target);
    for (const [localId, geometry, position] of [
      ['rails', new THREE.BoxGeometry(19.5, 4.2, SERVER_DEPTH + 1.5), new THREE.Vector3(0, 0, 0)],
      ['front', new THREE.BoxGeometry(19.5, 4.2, 2.4), new THREE.Vector3(0, 0, SERVER_DEPTH / 2)],
      ['rear', new THREE.BoxGeometry(19.5, 4.2, 2.4), new THREE.Vector3(0, 0, -SERVER_DEPTH / 2)],
    ] as const) {
      const dropTarget = transparentTarget(`${deviceId}:${localId}`, geometry);
      dropTarget.position.copy(position);
      group.add(dropTarget);
      targetMap.set(`${deviceId}:${localId}`, dropTarget);
    }
    movableDevices.set(deviceId, group);
  }
  if (hasFourServers(variant)) for (const id of newServerIds) {
    const server = newServers[id];
    const modelId: ServerModelId = id === 'srv-bak01' ? 'nebula-s4-storage' : server.heightU === 1 ? 'nebula-n1-general' : 'nebula-n2-general';
    const group = addDevice(scene, server.name, server.startU, server.heightU, 0x304b58, 'server', targetMap, modelId, variant);
    const targetId = `${id}:object`;
    group.userData.draggable = targetId;
    const target = transparentTarget(targetId, new THREE.BoxGeometry(20.9, Math.max(2.2, server.heightU * U_HEIGHT_INCHES), SERVER_DEPTH + 0.8));
    target.userData.draggable = targetId;
    group.add(target);
    targetMap.set(targetId, target);
    for (const [localId, geometry, position] of [
      ['rails', new THREE.BoxGeometry(19.5, Math.max(2.2, server.heightU * U_HEIGHT_INCHES), SERVER_DEPTH + 1.5), new THREE.Vector3(0, 0, 0)],
      ['front', new THREE.BoxGeometry(19.5, Math.max(2.2, server.heightU * U_HEIGHT_INCHES), 2.4), new THREE.Vector3(0, 0, SERVER_DEPTH / 2)],
      ['rear', new THREE.BoxGeometry(19.5, Math.max(2.2, server.heightU * U_HEIGHT_INCHES), 2.4), new THREE.Vector3(0, 0, -SERVER_DEPTH / 2)],
    ] as const) {
      const dropTarget = transparentTarget(`${id}:${localId}`, geometry);
      dropTarget.position.copy(position);
      group.add(dropTarget);
      targetMap.set(`${id}:${localId}`, dropTarget);
    }
    movableDevices.set(id, group);
  }
  const switchCore = addDevice(scene, 'SW-CORE', 22, 1, 0x21434e, 'switch', targetMap, undefined, variant);
  const switchMgmt = addDevice(scene, 'SW-MGMT', 23, 1, 0x21434e, 'switch', targetMap, undefined, variant);
  fixtureDevices.set('sw-core', switchCore);
  fixtureDevices.set('sw-mgmt', switchMgmt);
  for (const [x, name, deviceId] of [[-11.9, 'PDU A', 'pdu-a'], [11.9, 'PDU B', 'pdu-b']] as const) {
    const pdu = new THREE.Group();
    pdu.name = `device:${deviceId}`;
    pdu.userData.deviceId = deviceId;
    pdu.position.set(x, 0, postZ['rear-left'] - 0.5);
    const body = new THREE.Mesh(new THREE.BoxGeometry(3.2, PDU_BODY_HEIGHT, 0.7), standardMaterial(0x1e333b));
    body.position.set(0, PDU_BODY_CENTER_Y, 0);
    body.userData.chassis = true;
    pdu.add(body);
    if (featuresFor(variant).pduIndicators) {
      // The strip's own lamp and breaker sit beside its name, on the side away from the rack.
      const outer = deviceId === 'pdu-a' ? -1 : 1;
      const inputLamp = new THREE.Mesh(new THREE.SphereGeometry(0.55, 20, 12), basicMaterial(COLORS.frameDark));
      inputLamp.name = `${deviceId}-input-lamp`;
      inputLamp.position.set(outer * 2.6, PDU_TITLE_Y + 0.7, -0.62);
      pdu.add(inputLamp);
      const breaker = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.6, 0.5), standardMaterial(COLORS.frame));
      breaker.name = `${deviceId}-breaker`;
      breaker.position.set(outer * 2.6, PDU_TITLE_Y - 1.4, -0.4);
      const breakerSlot = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.1, 0.06), basicMaterial(COLORS.hole));
      breakerSlot.position.z = -0.27;
      const breakerLever = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.9, 0.3), standardMaterial(COLORS.silver));
      breakerLever.name = `${deviceId}-breaker-lever`;
      breakerLever.position.set(0, BREAKER_LEVER_Y, -0.4);
      const breakerMark = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.9, 0.08), basicMaterial(COLORS.amber));
      breakerMark.name = `${deviceId}-breaker-mark`;
      breakerMark.position.set(0, BREAKER_LEVER_Y, -0.32);
      breakerMark.visible = false;
      breaker.add(breakerSlot, breakerLever, breakerMark);
      pdu.add(breaker);
    }
    const title = textSprite(name, '#7af0bd', 4.2, 0.68, false);
    title.position.set(0, PDU_TITLE_Y, -0.74);
    pdu.add(title);
    for (let index = 0; index < PDU_OUTLET_COUNT; index += 1) {
      const outlet = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.78, 0.16), standardMaterial(COLORS.hole));
      outlet.position.set(0, PDU_FIRST_OUTLET_Y + index * PDU_OUTLET_PITCH, -0.45);
      pdu.add(outlet);
    }
    const topScrew = createScrew();
    topScrew.name = `${deviceId}-screw-top`;
    topScrew.position.set(0, PDU_TOP_SCREW_Y, -0.5);
    topScrew.rotation.y = Math.PI;
    pdu.add(topScrew);
    const bottomScrew = createScrew();
    bottomScrew.name = `${deviceId}-screw-bottom`;
    bottomScrew.position.set(0, PDU_BOTTOM_SCREW_Y, -0.5);
    bottomScrew.rotation.y = Math.PI;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 0.7), standardMaterial(0x1e333b));
    foot.position.set(0, 1.9, 0);
    pdu.add(foot);
    pdu.add(bottomScrew);
    for (const side of ['top', 'bottom'] as const) {
      const clamp = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.3, 0.2), standardMaterial(COLORS.silver, { metalness: 0.55, roughness: 0.35 }));
      clamp.position.set(0, side === 'top' ? PDU_TOP_SCREW_Y : PDU_BOTTOM_SCREW_Y, -0.3);
      pdu.add(clamp);
      const target = transparentTarget(`${deviceId}:screw:${side}`, new THREE.BoxGeometry(3.6, 2.2, 1.8));
      target.position.set(0, side === 'top' ? PDU_TOP_SCREW_Y : PDU_BOTTOM_SCREW_Y - 0.1, -0.6);
      pdu.add(target);
      targetMap.set(`${deviceId}:screw:${side}`, target);
    }
    const objectTarget = transparentTarget(`${deviceId}:object`, new THREE.BoxGeometry(4.2, PDU_TARGET_HEIGHT, 1.6));
    objectTarget.position.y = PDU_BODY_CENTER_Y;
    objectTarget.userData.draggable = `${deviceId}:object`;
    pdu.add(objectTarget);
    targetMap.set(`${deviceId}:object`, objectTarget);
    scene.add(pdu);
    fixtureDevices.set(deviceId, pdu);
  }
  return { movableDevices, fixtureDevices };
}

function stagingSlot(deviceId: Exclude<MovableDeviceId, 'srv-app02'>): THREE.Vector3 {
  const slot = STAGING_SLOT_DATA[deviceId];
  return new THREE.Vector3(slot.x, slot.y, slot.z);
}

function deliverySlot(deviceId: NewServerId): THREE.Vector3 {
  const slot = DELIVERY_SLOT_DATA[deviceId];
  return new THREE.Vector3(slot.x, slot.y, slot.z);
}

function fixtureStagingSlot(deviceId: FixtureId): THREE.Vector3 {
  const slot = STAGING_FIXTURE_SLOT_DATA[deviceId];
  return new THREE.Vector3(slot.x, slot.y, slot.z);
}

function fixtureGroupStagingPosition(deviceId: FixtureId): THREE.Vector3 {
  const slot = fixtureStagingSlot(deviceId);
  return new THREE.Vector3(slot.x, deviceId.startsWith('pdu-') ? slot.y - PDU_BODY_CENTER_Y : slot.y, slot.z);
}

function addDeliveryShelf(scene: THREE.Scene, interactionRoot: THREE.Group, targetMap: Map<string, THREE.Object3D>): void {
  const shelf = new THREE.Group();
  shelf.name = 'delivery-shelf';
  shelf.visible = false;
  const frameMaterial = standardMaterial(0x536e73, { metalness: 0.6, roughness: 0.4 });
  const deckMaterial = standardMaterial(0x29434b);
  const { width, depth, topY } = DELIVERY_TABLE;
  for (const id of newServerIds) {
    const slot = deliverySlot(id);
    const table = new THREE.Group();
    table.name = `delivery-table-${id}`;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(width, 0.45, depth), deckMaterial);
    deck.position.set(slot.x, topY - 0.23, slot.z);
    table.add(deck);
    for (const x of [-width / 2 + 0.6, width / 2 - 0.6]) {
      for (const z of [-depth / 2 + 0.6, depth / 2 - 0.6]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.55, topY - 0.45, 0.55), frameMaterial);
        leg.position.set(slot.x + x, (topY - 0.45) / 2, slot.z + z);
        table.add(leg);
      }
    }
    const heightInches = newServers[id].heightU * U_HEIGHT_INCHES;
    const label = addText(table, newServers[id].name.split(' · ')[0], [slot.x, topY + heightInches + 2, slot.z + depth / 2 + 0.7], '#f1b85a', 16, 2);
    label.name = `delivery-label-${id}`;
    label.renderOrder = 2;
    shelf.add(table);
    const target = transparentTarget(`${id}:table`, new THREE.BoxGeometry(19.5, Math.max(2.4, heightInches), SERVER_DEPTH + 1.2));
    target.position.copy(slot);
    interactionRoot.add(target);
    targetMap.set(`${id}:table`, target);
  }
  scene.add(shelf);
}

function addStagingShelf(scene: THREE.Scene, interactionRoot: THREE.Group, targetMap: Map<string, THREE.Object3D>): void {
  const shelf = new THREE.Group();
  shelf.name = 'device-staging-shelf';
  shelf.visible = false;
  const frameMaterial = standardMaterial(0x536e73, { metalness: 0.6, roughness: 0.4 });
  const deckMaterial = standardMaterial(0x29434b);
  const frontZ = STAGING_SHELF.z + STAGING_SHELF.depth / 2;
  for (const deviceId of ['srv-fs01', 'srv-db01', 'ups-01'] as const) {
    const y = STAGING_SHELF.tierCentersY[deviceId] - STAGING_SHELF.tierHeight / 2 - 0.35;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(STAGING_SHELF.width, 0.45, STAGING_SHELF.depth), deckMaterial);
    deck.name = `staging-shelf-tier-${deviceId}`;
    deck.position.set(STAGING_SHELF.x, y, STAGING_SHELF.z);
    shelf.add(deck);
    const label = addText(shelf, DEVICE_NAMES[deviceId], [STAGING_SHELF.x, y + 0.45, frontZ + 0.7], '#f1b85a', 5.6, 0.65);
    label.name = `staging-label-${deviceId}`;
    label.renderOrder = 2;
    const targetId = `${deviceId}:table`;
    const target = transparentTarget(targetId, new THREE.BoxGeometry(19.5, 5.8, SERVER_DEPTH + 1.2));
    target.position.copy(stagingSlot(deviceId));
    interactionRoot.add(target);
    targetMap.set(targetId, target);
  }
  for (const deviceId of FIXTURE_IDS) {
    const target = transparentTarget(`${deviceId}:table`, deviceId.startsWith('pdu-')
      ? new THREE.BoxGeometry(4.4, PDU_LAYOUT_HEIGHT, 2.2)
      : new THREE.BoxGeometry(20.9, 2.4, 17.2));
    target.position.copy(fixtureStagingSlot(deviceId));
    interactionRoot.add(target);
    targetMap.set(`${deviceId}:table`, target);
    if (deviceId.startsWith('pdu-')) continue; // A stored strip already carries its own name.
    const deck = new THREE.Mesh(new THREE.BoxGeometry(STAGING_SHELF.width, 0.45, 17), deckMaterial);
    deck.name = `staging-shelf-tier-${deviceId}`;
    deck.position.set(STAGING_SHELF.x, target.position.y - 1.1, target.position.z);
    shelf.add(deck);
    const label = addText(shelf, FIXTURE_NAMES[deviceId], [STAGING_SHELF.x, deck.position.y + 0.45, frontZ + 0.7], '#f1b85a', 5.6, 0.65);
    label.renderOrder = 2;
  }
  for (const x of [STAGING_SHELF.x - STAGING_SHELF.width / 2, STAGING_SHELF.x + STAGING_SHELF.width / 2]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.55, 22.8, 0.55), frameMaterial);
    post.position.set(x, 11.4, STAGING_SHELF.z);
    shelf.add(post);
  }
  const top = new THREE.Mesh(new THREE.BoxGeometry(STAGING_SHELF.width, 0.55, STAGING_SHELF.depth), frameMaterial);
  top.position.set(STAGING_SHELF.x, 22.8, STAGING_SHELF.z);
  shelf.add(top);
  scene.add(shelf);
}

function layoutStagingShelf(targetMap: Map<string, THREE.Object3D>): void {
  for (const deviceId of ['srv-fs01', 'srv-db01', 'ups-01'] as const) {
    targetMap.get(`${deviceId}:table`)?.position.copy(stagingSlot(deviceId));
  }
}

function addCart(scene: THREE.Scene, interactionRoot: THREE.Group): THREE.Group {
  const cart = new THREE.Group();
  cart.name = 'rack-cart';
  cart.position.copy(CART_POSITION);
  const cartDepth = SERVER_DEPTH + 3;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(20.8, 0.45, cartDepth), standardMaterial(0x29434b));
  deck.position.y = -1.35;
  cart.add(deck);
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(19.8, 0.2, cartDepth - 2), standardMaterial(0x1b3139));
  shelf.position.y = -3.4;
  cart.add(shelf);
  const pole = new THREE.Mesh(new THREE.BoxGeometry(0.32, 5.3, 0.32), standardMaterial(COLORS.postEdge));
  pole.position.set(2.8, 1.3, -cartDepth / 2 - 0.8);
  cart.add(pole);
  const screen = new THREE.Mesh(new THREE.BoxGeometry(4.4, 3, 0.25), standardMaterial(0x17323c));
  screen.position.set(2.8, 3.6, -cartDepth / 2 - 0.8);
  cart.add(screen);
  for (const x of [-3, 3]) for (const z of [-(cartDepth / 2 - 1.9), cartDepth / 2 - 1.9]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.34, 12), standardMaterial(0x111b20));
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(x, -3.8, z);
    cart.add(wheel);
  }
  addText(cart, 'XE ĐẨY', [0, 0.1, 0], '#f1b85a', 3.2);
  scene.add(cart);
  const target = transparentTarget('server:cart', new THREE.BoxGeometry(19.2, 5.8, cartDepth));
  target.position.copy(CART_POSITION).add(new THREE.Vector3(0, -0.35, 0));
  interactionRoot.add(target);
  return cart;
}

function addServerModel(scene: THREE.Scene, targetMap: Map<string, THREE.Object3D>): THREE.Group {
  const server = new THREE.Group();
  server.name = 'device:srv-app02';
  server.userData.deviceId = 'srv-app02';
  server.userData.draggable = 'server:object';
  server.add(createServerVisual('nebula-n2-general', 'SRV-APP02'));

  const leftEar = targetMesh('ear:left', new THREE.BoxGeometry(1.5, 3.3, 1.6).translate(0, -0.875, 0), basicMaterial(0xffffff, { transparent: true, opacity: 0, depthWrite: false }));
  const rightEar = targetMesh('ear:right', new THREE.BoxGeometry(1.5, 3.3, 1.6).translate(0, -0.875, 0), basicMaterial(0xffffff, { transparent: true, opacity: 0, depthWrite: false }));
  leftEar.position.set(-9.9, 0.875, RACK_FRONT_Z + 0.5);
  rightEar.position.set(9.9, 0.875, RACK_FRONT_Z + 0.5);
  server.add(leftEar, rightEar);
  targetMap.set('ear:left', leftEar);
  targetMap.set('ear:right', rightEar);

  const led = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), standardMaterial(COLORS.mint, { emissive: COLORS.mint, emissiveIntensity: 0.7 }));
  led.name = 'server-power-led';
  led.userData.serverLed = true;
  led.position.set(5.35, -1.08, SERVER_DEPTH / 2 + 0.34);
  server.add(led);

  const dragTarget = transparentTarget('server:object', new THREE.BoxGeometry(20.9, 3.8, SERVER_DEPTH + 0.8));
  dragTarget.userData.draggable = 'server:object';
  server.add(dragTarget);
  targetMap.set('server:object', dragTarget);
  scene.add(server);
  return server;
}

function addHelper(): THREE.Group {
  const helper = new THREE.Group();
  helper.name = 'rack-helper';
  helper.userData.helperVisual = true;
  const clothing = standardMaterial(0x3d8890, { roughness: 0.78 });
  const skin = standardMaterial(0xb7d2ca, { metalness: 0.04, roughness: 0.82 });

  // Keep the existing 66 in envelope: the tapered body reads as a person without
  // changing the collision/layout measurements in geometry.ts.
  for (const x of [-2, 2]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 1.02, 24, 12), clothing);
    leg.name = 'helper-leg';
    leg.position.set(x, 12, 0);
    helper.add(leg);
  }
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 3.15, 25, 12), clothing);
  torso.name = 'helper-tapered-torso';
  torso.position.y = 36.5;
  helper.add(torso);
  const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(3.1, 2.8, 8, 12), clothing);
  shoulders.name = 'helper-shoulders';
  shoulders.rotation.z = Math.PI / 2;
  shoulders.position.y = 47;
  helper.add(shoulders);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.2, 3.2, 12), skin);
  neck.position.y = 51;
  helper.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(3.55, 18, 14), skin);
  head.name = 'helper-head';
  head.position.y = 56.5;
  helper.add(head);

  // The shared arm/hand builder gives the colleague articulated hands and the
  // first-person view the same visual language.
  for (const x of [-3.1, 3.1]) {
    const shoulder = new THREE.Vector3(x, 46.5, 0);
    const grip = new THREE.Vector3(x * 1.08, 24.5, -8.5);
    const arm = createArmWithHand(shoulder, grip, { sleeveColor: 0x3d8890, skinColor: 0xb7d2ca, scale: 1.8, handSide: x < 0 ? 1 : -1 });
    arm.name = x < 0 ? 'helper-left-arm' : 'helper-right-arm';
    helper.add(arm);
  }
  const label = addText(helper, 'HỖ TRỢ', [0, 64.5, 0], '#7af0bd', 4.2, 0.9);
  label.userData.helperVisual = true;
  return helper;
}

// Carrying: stand at the right end of the chassis, facing it, hands under its edge. Idle: wait left of the rack.
function placeHelper(helper: THREE.Group, serverAt: THREE.Vector3, carrying: boolean): void {
  if (carrying) {
    helper.position.set(serverAt.x - 16.6, THREE.MathUtils.clamp(serverAt.y - 24.5, -23, RACK_HEIGHT_U * U_HEIGHT_INCHES - 24.5), serverAt.z);
    helper.rotation.y = -Math.PI / 2;
  } else {
    helper.position.copy(HELPER_IDLE);
    helper.rotation.y = -Math.PI / 2;
  }
}

const HELPER_CHEST_Y = 40;

function setHelperOpacity(helper: THREE.Group, opacity: number): void {
  // Called on every frame, so touch the materials only when the value changes.
  if (helper.userData.opacity === opacity) return;
  helper.userData.opacity = opacity;
  helper.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.material) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    materials.forEach((item) => {
      const material = item as THREE.Material & { userData: Record<string, unknown> };
      const solid = (material.userData.helperSolid ??= { transparent: material.transparent, opacity: material.opacity, depthWrite: material.depthWrite }) as { transparent: boolean; opacity: number; depthWrite: boolean };
      Object.assign(material, opacity < 1
        ? { transparent: true, opacity, depthWrite: false }
        : solid);
      material.needsUpdate = true;
    });
  });
}

function updateHelperDepth(sceneData: SceneData, camera: THREE.Camera, state: any): void {
  if (!sceneData.helper.visible) return;
  const activeDevice = activeInteractionDevice(state);
  const activePosition = activeDevice === 'srv-app02'
    ? sceneData.server.getWorldPosition(new THREE.Vector3())
    : sceneData.movableDevices.get(activeDevice)?.getWorldPosition(new THREE.Vector3()) ?? HELPER_IDLE;
  // Fade the colleague only while they stand on the line of sight, in front of the device.
  const toHelper = sceneData.helper.getWorldPosition(new THREE.Vector3()).setY(HELPER_CHEST_Y).sub(camera.position);
  const toTarget = activePosition.clone().sub(camera.position);
  const blocking = toHelper.length() < toTarget.length() && toHelper.angleTo(toTarget) < 0.22;
  const standing = sceneData.scene.userData.firstPersonMode === 'standing';
  setHelperOpacity(sceneData.helper, standing && blocking ? 0.28 : 1);
}

function updateFirstPersonHands(sceneData: SceneData, state: any): void {
  const userData = sceneData.scene.userData;
  const mode = (userData.firstPersonMode as FirstPersonMode | undefined) ?? 'orbit';
  const tool = typeof userData.handsTool === 'string' ? userData.handsTool : null;
  const cableInHand = Boolean(userData.cableInHand);
  const carrying = MOVABLE_DEVICE_IDS.some((deviceId) => mountOfAny(state, deviceId).position === 'held')
    || FIXTURE_IDS.some((deviceId) => fixtureOf(state, deviceId).position === 'held');
  const dialogOpen = typeof document !== 'undefined' && Boolean(document.querySelector('[role="dialog"]'));
  poseFirstPersonHands(sceneData.hands, {
    visible: mode === 'standing' && !dialogOpen,
    viewportWidth: Number(userData.handsViewportWidth ?? 640),
    pointerSide: Number(userData.handsPointerSide ?? 0),
    carrying,
    tool: handToolForSelection(tool, cableInHand),
    reach: Number(userData.handsReach ?? 0),
  });
}

function fixtureRackPosition(deviceId: FixtureId, startU: number): THREE.Vector3 {
  if (deviceId === 'pdu-a') return new THREE.Vector3(-11.9, 0, postZ['rear-left'] - 0.5);
  if (deviceId === 'pdu-b') return new THREE.Vector3(11.9, 0, postZ['rear-left'] - 0.5);
  const depth = 16;
  return new THREE.Vector3(0, serverCenterY(startU), postZ['rear-left'] + depth / 2);
}

function endpointWorldPositionForScene(
  endpoint: CablingEndpoint,
  server: THREE.Group,
  movableDevices?: Map<string, THREE.Group>,
  fixtureDevices?: Map<FixtureId, THREE.Group>,
): THREE.Vector3 {
  if (endpoint.deviceId === 'srv-app02') {
    const baseServerY = serverCenterY(endpoint.mountU ?? 14);
    const baseServerZ = RACK_FRONT_Z - SERVER_DEPTH / 2;
    return new THREE.Vector3(
      server.position.x + endpoint.position.x,
      server.position.y + (endpoint.position.y - baseServerY),
      server.position.z + (endpoint.position.z - baseServerZ),
    );
  }
  const device = movableDevices?.get(endpoint.deviceId);
  if (device && (MOVABLE_DEVICE_IDS.includes(endpoint.deviceId as SceneDeviceId))) {
    const heightU = newServers[endpoint.deviceId as NewServerId]?.heightU ?? 2;
    const baseY = deviceCenterY(endpoint.mountU ?? DEVICE_START_US[endpoint.deviceId] ?? 1, heightU);
    const baseZ = RACK_FRONT_Z - SERVER_DEPTH / 2;
    return new THREE.Vector3(
      device.position.x + endpoint.position.x,
      device.position.y + (endpoint.position.y - baseY),
      device.position.z + (endpoint.position.z - baseZ),
    );
  }
  const fixture = fixtureDevices?.get(endpoint.deviceId as FixtureId);
  if (fixture && (endpoint.deviceId === 'sw-core' || endpoint.deviceId === 'sw-mgmt')) {
    const baseY = serverCenterY(endpoint.mountU ?? (endpoint.deviceId === 'sw-core' ? 22 : 23));
    const baseZ = postZ['rear-left'] + 8;
    return new THREE.Vector3(
      fixture.position.x + endpoint.position.x,
      fixture.position.y + (endpoint.position.y - baseY),
      fixture.position.z + (endpoint.position.z - baseZ),
    );
  }
  if (fixture && (endpoint.deviceId === 'pdu-a' || endpoint.deviceId === 'pdu-b')) {
    const rackX = endpoint.deviceId === 'pdu-a' ? -11.9 : 11.9;
    const rackZ = postZ['rear-left'] - 0.5;
    return new THREE.Vector3(
      fixture.position.x + (endpoint.position.x - rackX),
      fixture.position.y + endpoint.position.y,
      fixture.position.z + (endpoint.position.z - rackZ),
    );
  }
  return new THREE.Vector3(endpoint.position.x, endpoint.position.y, endpoint.position.z);
}

function createEndpointVisual(endpoint: CablingEndpoint, variant: RackLessonVariant = 'c'): THREE.Group {
  const features = featuresFor(variant);
  const group = new THREE.Group();
  group.name = `endpoint:${endpoint.id}`;
  const visualEndpoint = features.cleanEndpointNames
    ? { ...endpoint, usable: true, name: endpoint.name.replace(/ · (?:VLAN \d+|shutdown)/g, '') }
    : endpoint;
  group.userData.endpoint = visualEndpoint;
  const area = endpointHitArea(endpoint);
  const isPdu = endpoint.deviceId === 'pdu-a' || endpoint.deviceId === 'pdu-b';
  const isSwitch = endpoint.deviceId === 'sw-core' || endpoint.deviceId === 'sw-mgmt';
  const linkPort = features.networkPlugs && !isPdu && endpoint.kind !== 'psu';
  const capColor = linkPort ? COLORS.frame : visualEndpoint.usable ? (endpoint.kind === 'psu' && features.powerPlugs ? COLORS.frame : endpoint.kind === 'psu' ? COLORS.amber : COLORS.cyan) : COLORS.frame;
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(area.halfWidth * 1.65, area.halfHeight * 1.65, 0.18),
    standardMaterial(capColor, { metalness: 0.35, roughness: 0.65 }),
  );
  frame.userData.endpointId = endpoint.id;
  group.add(frame);
  const socket = new THREE.Mesh(
    new THREE.BoxGeometry(area.halfWidth * 1.05, area.halfHeight * 1.05, 0.24),
    standardMaterial(COLORS.hole, { metalness: 0.12, roughness: 0.86 }),
  );
  socket.position.z = 0.12;
  socket.userData.endpointId = endpoint.id;
  group.add(socket);
  if (features.powerLeds && endpoint.kind === 'psu' && !isPdu) {
    const powerLed = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), basicMaterial(COLORS.frameDark));
    powerLed.name = 'psu-power-led';
    powerLed.position.set(area.halfWidth * 0.9, 0, -0.22);
    group.add(powerLed);
  }
  if (linkPort) {
    // The rear of the rack faces -z: an open jack with a link LED on each side, clear of the cable below or above it.
    const jack = new THREE.Mesh(new THREE.BoxGeometry(area.halfWidth, area.halfHeight, 0.06), basicMaterial(COLORS.hole));
    jack.name = 'network-jack';
    jack.position.z = -0.1;
    group.add(jack);
    for (const side of [-1, 1]) {
      const led = new THREE.Mesh(new THREE.BoxGeometry(area.halfWidth * 0.2, area.halfHeight * 1.1, 0.06), basicMaterial(LINK_LED_OFF));
      led.name = 'network-link-led';
      led.position.set(side * area.halfWidth * 0.67, 0, -0.12);
      group.add(led);
    }
  }
  const target = new THREE.Mesh(
    new THREE.BoxGeometry(area.halfWidth * 2, area.halfHeight * 2, area.halfDepth * 2),
    basicMaterial(0xffffff, { transparent: true, opacity: 0, depthWrite: false }),
  );
  target.name = 'endpoint-target';
  target.userData.endpointId = endpoint.id;
  group.add(target);
  const shortLabel = isSwitch
    ? visualEndpoint.name.match(/cổng (\d+)/)?.[1] ?? visualEndpoint.name
    : isPdu
      ? visualEndpoint.name.match(/ổ (\d+)/)?.[1] ?? visualEndpoint.name
      : visualEndpoint.name.includes(' · ') ? visualEndpoint.name.split(' · ').at(-1) ?? visualEndpoint.name : visualEndpoint.name;
  const label = textSprite(shortLabel, visualEndpoint.usable ? '#d7e8e7' : '#829ba0', isPdu ? 2.2 : isSwitch ? 1.0 : 1.8, isPdu ? 0.95 : isSwitch ? 0.62 : 0.72, false);
  const labelY = isPdu ? 0 : endpoint.kind === 'psu' ? -1.32 : 1.48;
  label.position.set(isPdu ? (endpoint.deviceId === 'pdu-a' ? 1.5 : -1.5) : 0, labelY, 0.05);
  label.name = 'endpoint-label';
  label.userData.endpointId = endpoint.id;
  label.visible = !isSwitch;
  group.add(label);
  return group;
}

function addCablingScene(cablingGroup: THREE.Group, endpointMap: Map<string, THREE.Object3D>, server: THREE.Group, variant: RackLessonVariant = 'c'): void {
  const baseServerY = serverCenterY(14);
  const baseServerZ = RACK_FRONT_Z - SERVER_DEPTH / 2;
  for (const endpoint of allCablingEndpoints(14, {}, {}, hasFourServers(variant), featuresFor(variant).cleanEndpointNames)) {
    const group = createEndpointVisual(endpoint, variant);
    endpointMap.set(endpoint.id, group);
    if (endpoint.deviceId === 'srv-app02') {
      group.position.set(endpoint.position.x, endpoint.position.y - baseServerY, endpoint.position.z - baseServerZ);
      server.add(group);
    } else {
      cablingGroup.add(group);
    }
  }
  const actionMeshes = [
    { id: 'srv-app02-power', action: 'power' as const, x: 7.2, y: -1.08, z: SERVER_DEPTH / 2 + 0.42, label: 'NÚT NGUỒN', face: 1 },
    { id: 'srv-app02-crash-cart', action: 'crash-cart' as const, x: -4.2, y: -0.95, z: -SERVER_DEPTH / 2 - 0.42, label: 'CRASH CART', face: -1 },
  ];
  for (const item of actionMeshes) {
    // A visible button: face is +1 on the front of the server, -1 on the rear.
    const target = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.82, 0.2), standardMaterial(0xf1b85a, { roughness: 0.7 }));
    target.name = item.id;
    target.userData.rackAction = item.action;
    target.userData.face = item.face;
    target.position.set(item.x, item.y, item.z);
    server.add(target);
    // Printed flat on the button; a camera-facing sprite would cut into the chassis at an angle.
    const label = textPlane(item.label, '#1a1206', 0.5);
    label.position.set(item.x, item.y, item.z + item.face * 0.12);
    label.rotation.y = item.face < 0 ? Math.PI : 0;
    label.userData.rackAction = item.action;
    label.userData.face = item.face;
    server.add(label);
  }
}

function cableLabelPosition(
  first: CablingEndpoint,
  second: CablingEndpoint,
  points: Array<{ x: number; y: number; z: number }>,
  focusDeviceId: string | null,
  crowdedSwitch = false,
): THREE.Vector3 {
  const focused = focusDeviceId === first.deviceId ? first : focusDeviceId === second.deviceId ? second : null;
  if (!focused) {
    const channel = points[4] ?? points[Math.floor(points.length / 2)];
    return new THREE.Vector3(channel.x, channel.y + 0.45, channel.z);
  }
  const socket = focused === first ? points[0] : points.at(-1) ?? focused.position;
  const portNumber = Number(focused.name.match(/cổng (\d+)/)?.[1] ?? 0);
  if (focused.deviceId.startsWith('pdu-')) {
    // Outboard of the strip, level with its outlet.
    return new THREE.Vector3(socket.x + (focused.deviceId === 'pdu-a' ? -3.7 : 3.7), socket.y, socket.z - 0.1);
  }
  if (focused.deviceId.startsWith('sw-')) {
    const rowDirection = portNumber <= 13 ? -1 : 1;
    // Four neighbouring ports are in use on one row, so their labels need four steps.
    if (crowdedSwitch) return new THREE.Vector3(socket.x, socket.y + rowDirection * (1.65 + (portNumber % 4) * 0.98), socket.z - 0.1);
    const stagger = portNumber % 2 === 0 ? 0 : rowDirection * 1.3;
    return new THREE.Vector3(socket.x, socket.y + rowDirection * 1.85 + stagger, socket.z - 0.1);
  }
  // PSU labels sit below the cable lane, network labels above the socket names.
  const verticalOffset = focused.kind === 'psu' ? -3.4 : focused.kind === 'bmc' ? 2.6 : 4.3;
  return new THREE.Vector3(socket.x, socket.y + verticalOffset, socket.z - 0.1);
}

export function updateCablingScene(sceneData: SceneData, state: any, variant: RackLessonVariant = 'c'): void {
  const features = featuresFor(variant);
  const { cablingGroup, endpointMap, server } = sceneData;
  // Keep the app server endpoint layout in its neutral U14 coordinate system; the live
  // server transform below carries it with a wrong-U installation without double-shifting it.
  const endpoints = allCablingEndpoints(DEVICE_START_US['srv-app02'], {
    fs01: state.devices['srv-fs01']?.startU ?? 0,
    db01: state.devices['srv-db01']?.startU ?? 0,
  }, {
    'sw-core': state.devices['sw-core']?.startU ?? 22,
    'sw-mgmt': state.devices['sw-mgmt']?.startU ?? 23,
  }, hasFourServers(variant), features.cleanEndpointNames);
  const byId = new Map(endpoints.map((endpoint) => [endpoint.id, endpoint]));
  const focusDeviceId = (sceneData.scene.userData.focusDeviceId as string | null | undefined) ?? null;
  for (const endpoint of endpoints) {
    const group = endpointMap.get(endpoint.id);
    if (!group) continue;
    if (endpoint.deviceId === 'srv-app02') {
      group.position.set(endpoint.position.x, endpoint.position.y - serverCenterY(14), endpoint.position.z - (RACK_FRONT_Z - SERVER_DEPTH / 2));
    } else {
      group.position.copy(endpointWorldPositionForScene(endpoint, server, sceneData.movableDevices, sceneData.fixtureDevices));
    }
    const movable = MOVABLE_DEVICE_IDS.includes(endpoint.deviceId as SceneDeviceId);
    const fixture = FIXTURE_IDS.includes(endpoint.deviceId as FixtureId) ? fixtureOf(state, endpoint.deviceId as FixtureId) : null;
    const mountPosition = movable ? mountOfAny(state, endpoint.deviceId).position : 'rails-in';
    const endpointActive = endpoint.usable && (movable ? mountPosition === 'rails-in' : fixture?.position === 'in' && Boolean(fixture.screws.left && fixture.screws.right || fixture.screws.top && fixture.screws.bottom));
    const rearVisible = isRearEndpointVisible((sceneData.scene.userData.cameraZ as number | undefined) ?? -1, endpoint.face);
    const focusVisible = !focusDeviceId || endpoint.deviceId === focusDeviceId;
    group.userData.endpointActive = endpointActive;
    const appOnCart = endpoint.deviceId === 'srv-app02' && state.serverPosition === 'cart';
    group.visible = rearVisible && focusVisible && !appOnCart;
    const frame = group.children[0] as THREE.Mesh;
    const target = group.getObjectByName('endpoint-target') as THREE.Mesh;
    const label = group.getObjectByName('endpoint-label') as THREE.Sprite;
    const isSwitch = endpoint.deviceId === 'sw-core' || endpoint.deviceId === 'sw-mgmt';
    const connected = Boolean(state.ports[endpoint.id]?.connectedTo || state.outlets[endpoint.id]?.connectedTo || state.cables[endpoint.id]?.connectedTo);
    const material = frame.material as THREE.MeshStandardMaterial;
    if (features.linkLeds && endpoint.kind !== 'psu') {
      // A plugged cable proves nothing here; only the LEDs tell whether the link is up.
      const linkUp = variantLinkStatus(state, variant, endpoint.id).up;
      for (const child of group.children) {
        if (child.name === 'network-link-led') ((child as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(linkUp ? LINK_LED_ON : LINK_LED_OFF);
      }
    } else if (features.powerLeds && endpoint.kind === 'psu') {
      // Power state belongs to the separate LED; the socket frame stays neutral.
      material.emissive.set(COLORS.frameDark);
      material.emissiveIntensity = 0;
    } else {
      material.emissive.set(connected ? COLORS.mint : COLORS.cyan);
      material.emissiveIntensity = connected ? 0.65 : 0.12;
    }
    if (features.powerLeds && endpoint.kind === 'psu' && !endpoint.deviceId.startsWith('pdu-')) {
      const live = variantPsuLive(state, variant, endpoint.id);
      const led = group.getObjectByName('psu-power-led') as THREE.Mesh | undefined;
      const ledMaterial = led?.material as THREE.MeshBasicMaterial | undefined;
      ledMaterial?.color.set(live ? COLORS.mint : COLORS.frameDark);
    }
    target.visible = group.visible && Boolean(group.userData.endpointActive);
    label.visible = group.visible && !isSwitch;
  }
  for (const child of [...cablingGroup.children]) {
    if (child.name.startsWith('cable:') || child.name.startsWith('cable-label:') || child.name.startsWith('cable-plug:') || child.name.startsWith('cable-leader:')) {
      child.removeFromParent();
      child.traverse((node) => {
        const mesh = node as THREE.Mesh;
        mesh.geometry?.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        materials.forEach((item) => item?.dispose());
      });
    }
  }
  for (const cable of Object.values(state.cables) as Array<{ id: string; endpointId: string; connectedTo?: string; kind: 'psu' | 'bmc' | 'network'; label?: string; name: string }>) {
    if (!cable.connectedTo) continue;
    const from = byId.get(cable.endpointId);
    const to = byId.get(cable.connectedTo);
    if (!from || !to) continue;
    const first = endpointWorldPositionForScene(from, server, sceneData.movableDevices, sceneData.fixtureDevices);
    const second = endpointWorldPositionForScene(to, server, sceneData.movableDevices, sceneData.fixtureDevices);
    const points = cableRoutePointsForEndpoints(from, to, first, second);
    // Only a loose plug may be drawn: a broken cable looks like any other. Network plugs work loose at the switch, power plugs at the server.
    const looseAtServer = variantLoosePlug(state, variant, cable.id);
    const looseAtFarEnd = variantCableFault(state, variant, cable.id) === 'loose';
    const seatedPoints = [...points];
    // A power plug is heavier than a network plug, so it slides further out and hangs lower.
    const looseOffset = looseAtServer ? new THREE.Vector3(0.28, -0.5, -0.9) : new THREE.Vector3(0.06, -0.16, -0.6);
    const looseEnd = (at: THREE.Vector3): Point3 => ({ x: at.x + looseOffset.x, y: at.y + looseOffset.y, z: at.z + looseOffset.z - 0.3 });
    if (looseAtServer) points[0] = looseEnd(first);
    if (looseAtFarEnd) points[points.length - 1] = looseEnd(second);
    const cableVisible = !focusDeviceId || from.deviceId === focusDeviceId || to.deviceId === focusDeviceId;
    const visiblePoints = !focusDeviceId
      ? points
      : from.deviceId === focusDeviceId
        ? points.slice(0, 5)
        : points.slice(4);
    const curve = new THREE.CurvePath<THREE.Vector3>();
    for (let index = 0; index < visiblePoints.length - 1; index += 1) {
      if (Math.hypot(visiblePoints[index + 1].x - visiblePoints[index].x, visiblePoints[index + 1].y - visiblePoints[index].y, visiblePoints[index + 1].z - visiblePoints[index].z) < 0.001) continue;
      curve.add(new THREE.LineCurve3(
        new THREE.Vector3(visiblePoints[index].x, visiblePoints[index].y, visiblePoints[index].z),
        new THREE.Vector3(visiblePoints[index + 1].x, visiblePoints[index + 1].y, visiblePoints[index + 1].z),
      ));
    }
    const geometry = new THREE.TubeGeometry(curve, Math.ceil(curve.getLength() * 8), CABLE_RADIUS, 6, false);
    const cableColor = cable.kind === 'psu' ? COLORS.amber : cable.kind === 'bmc' ? COLORS.violet : COLORS.cyan;
    const material = standardMaterial(cableColor, { emissive: cableColor, emissiveIntensity: 0.22, metalness: 0.1, roughness: 0.72, transparent: Boolean(focusDeviceId), opacity: focusDeviceId ? 0.42 : 1 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `cable:${cable.id}`;
    mesh.userData.inView = cableVisible;
    mesh.visible = cableVisible && !sceneData.scene.userData.postTool;
    cablingGroup.add(mesh);
    if (features.networkPlugs || features.powerPlugs) {
      for (const [end, at, plugLoose] of [[from, first, looseAtServer], [to, second, looseAtFarEnd]] as const) {
        const drawPlug = end.kind !== 'psu' ? features.networkPlugs : features.powerPlugs;
        if (!drawPlug) continue;
        const plug = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.3, 0.8), standardMaterial(cableColor, { emissive: cableColor, emissiveIntensity: 0.12, metalness: 0.1, roughness: 0.6 }));
        plug.name = `cable-plug:${cable.id}:${end.deviceId}`;
        plug.position.set(at.x, at.y, at.z - 0.36);
        if (plugLoose) {
          // Half out of the jack and hanging from its cable. Same colour as the rest: the learner has to look.
          plug.position.add(looseOffset);
          plug.rotation.set(-0.3, 0, 0.3);
        }
        plug.userData.inView = !focusDeviceId || end.deviceId === focusDeviceId;
        plug.visible = mesh.visible && plug.userData.inView;
        cablingGroup.add(plug);
      }
    }
    const displayLabel = features.unlabeledCableText && !cable.label ? features.unlabeledCableText : (cable.label ?? cable.name).replace(' > ', '\n');
    const crowdedSwitch = hasFourServers(variant) && Boolean(focusDeviceId?.startsWith('sw-'));
    const label = textSprite(displayLabel, '#d7e8e7', 5, crowdedSwitch ? 0.84 : from.deviceId === focusDeviceId || to.deviceId === focusDeviceId ? 1.2 : 0.9, false);
    label.name = `cable-label:${cable.id}`;
    // The label belongs to the socket, even when the plug hangs half out of it.
    label.position.copy(cableLabelPosition(from, to, seatedPoints, focusDeviceId, crowdedSwitch));
    if (crowdedSwitch && cableVisible) {
      const socket = from.deviceId === focusDeviceId ? first : second;
      const leader = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(socket.x, socket.y, label.position.z), label.position]),
        new THREE.LineBasicMaterial({ color: COLORS.silver, transparent: true, opacity: 0.28, depthWrite: false }),
      );
      leader.name = `cable-leader:${cable.id}`;
      leader.raycast = () => undefined;
      leader.userData.inView = true;
      leader.visible = mesh.visible;
      cablingGroup.add(leader);
    }
    label.userData.inView = cableVisible && Boolean(focusDeviceId);
    label.visible = mesh.visible && Boolean(focusDeviceId);
    cablingGroup.add(label);
  }
  sceneData.scene.userData.endpointNames = endpoints.reduce<Record<string, string>>((result, item) => { result[item.id] = item.name; return result; }, {});
}

export function makeScene(variant: RackLessonVariant = 'c'): SceneData {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS.bg);
  scene.fog = new THREE.Fog(COLORS.bg, 110, 260);
  const interactionRoot = new THREE.Group();
  const targetMap = new Map<string, THREE.Object3D>();
  const endpointMap = new Map<string, THREE.Object3D>();
  const cablingGroup = new THREE.Group();
  cablingGroup.name = 'rack-cabling';
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(110, 125), standardMaterial(COLORS.floor, { roughness: 0.86, metalness: 0.08 }));
  floor.name = 'rack-floor';
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  addRack(scene, interactionRoot);
  const { movableDevices, fixtureDevices } = addRackDevices(scene, targetMap, variant);
  addStagingShelf(scene, interactionRoot, targetMap);
  if (hasFourServers(variant)) addDeliveryShelf(scene, interactionRoot, targetMap);
  addCart(scene, interactionRoot);
  const attachedRails = new THREE.Group();
  const nuts = new THREE.Group();
  const helper = new THREE.Group();
  const hands = createFirstPersonHands();
  const serverDropTargets = new THREE.Group();
  scene.add(attachedRails, nuts, helper, hands.group, serverDropTargets);
  const server = addServerModel(scene, targetMap);
  addCablingScene(cablingGroup, endpointMap, server, variant);
  scene.add(cablingGroup);
  interactionRoot.traverse((child) => {
    const id = (child as TargetObject).userData.rackTarget;
    if (id) targetMap.set(id, child);
  });

  const serverRailsTarget = transparentTarget('server:rails', new THREE.BoxGeometry(19.5, 4.2, SERVER_DEPTH + 1.5));
  const serverFrontTarget = transparentTarget('server:front', new THREE.BoxGeometry(19.5, 4.2, 2.4));
  const serverRearTarget = transparentTarget('server:rear', new THREE.BoxGeometry(19.5, 4.2, 2.4));
  serverDropTargets.add(serverRailsTarget, serverFrontTarget, serverRearTarget);
  targetMap.set('server:rails', serverRailsTarget);
  targetMap.set('server:front', serverFrontTarget);
  targetMap.set('server:rear', serverRearTarget);
  scene.add(interactionRoot);
  return { scene, interactionRoot, targetMap, endpointMap, cablingGroup, server, movableDevices, fixtureDevices, attachedRails, nuts, helper, hands, serverDropTargets };
}

function createRail(side: RailSide, u: number, extended = false): THREE.Group {
  const rail = new THREE.Group();
  const x = side === 'left' ? -9.5 : 9.5;
  const centerY = railCenterY(u);
  const beamDepth = SERVER_DEPTH - 1.2;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.48, beamDepth), standardMaterial(COLORS.silver, { metalness: 0.8, roughness: 0.32 }));
  beam.position.set(x, centerY, 0);
  rail.add(beam);
  for (const z of [postZ['front-left'], postZ['rear-left']]) {
    const flange = new THREE.Mesh(new THREE.BoxGeometry(0.94, 1.6, 0.46), standardMaterial(COLORS.postEdge, { metalness: 0.65, roughness: 0.36 }));
    flange.position.set(x * (9.75 / 9.5), centerY, z);
    rail.add(flange);
    for (const hole of [1, 3] as const) {
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 10), standardMaterial(COLORS.hole, { metalness: 0.1, roughness: 0.9 }));
      bolt.rotation.x = Math.PI / 2;
      bolt.position.set(x * (10 / 9.5), holeHeightInches(u, hole), z + (z > 0 ? 0.25 : -0.25));
      rail.add(bolt);
    }
  }
  const lip = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.18, SERVER_DEPTH - 2.2), standardMaterial(COLORS.postEdge, { metalness: 0.7, roughness: 0.32 }));
  lip.position.set(x, centerY - 0.79, 0);
  rail.add(lip);
  if (extended) {
    const innerDepth = SERVER_OUT_Z - RACK_FRONT_Z;
    const inner = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.28, innerDepth), standardMaterial(COLORS.silver, { metalness: 0.85, roughness: 0.28 }));
    inner.position.set(x, centerY + 0.02, (SERVER_OUT_Z + RACK_FRONT_Z) / 2);
    rail.add(inner);
  }
  return rail;
}

function createCageNut(): THREE.Group {
  const nut = new THREE.Group();
  const cage = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.36, 0.16), standardMaterial(COLORS.amber, { metalness: 0.62, roughness: 0.35 }));
  nut.add(cage);
  const threaded = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.2, 10), standardMaterial(0x532e12, { metalness: 0.75, roughness: 0.3 }));
  threaded.rotation.x = Math.PI / 2;
  threaded.position.z = 0.11;
  nut.add(threaded);
  return nut;
}

function createScrew(): THREE.Group {
  const screw = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.32, 10), standardMaterial(COLORS.silver, { metalness: 0.9, roughness: 0.26 }));
  shaft.rotation.x = Math.PI / 2;
  screw.add(shaft);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.1, 12), standardMaterial(COLORS.silver, { metalness: 0.85, roughness: 0.25 }));
  head.rotation.x = Math.PI / 2;
  head.position.z = 0.18;
  screw.add(head);
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.035, 0.04), standardMaterial(COLORS.chassisDark));
  slot.position.z = 0.24;
  screw.add(slot);
  return screw;
}

function railOccupiedByOther(state: any, u: number, deviceId: SceneDeviceId): boolean {
  return MOVABLE_DEVICE_IDS.some((otherId) => otherId !== deviceId && Object.values(mountOfAny(state, otherId).rails).some((railU) => railU !== undefined && rangeForDevice(state, otherId, railU).includes(u)));
}

function rangeForDevice(state: any, deviceId: string, startU: number): number[] {
  return Array.from({ length: deviceHeightFor(state, deviceId) }, (_, index) => startU + index);
}

function railAttachCandidates(state: any, side: RailSide): SceneDeviceId[] {
  return MOVABLE_DEVICE_IDS.filter((deviceId) => {
    const mount = mountOfAny(state, deviceId);
    return (mount.position === 'cart' || mount.position === 'held') && mount.rails[side] === undefined;
  });
}

function stagingShelfVisible(state: any): boolean {
  return (['srv-fs01', 'srv-db01', 'ups-01'] as const).some((deviceId) => {
    const position = mountOfAny(state, deviceId).position;
    return position === 'cart' || position === 'held';
  }) || FIXTURE_IDS.some((deviceId) => fixtureOf(state, deviceId).position !== 'in');
}

function activeInteractionDevice(state: any): SceneDeviceId {
  return MOVABLE_DEVICE_IDS.find((deviceId) => mountOfAny(state, deviceId).position === 'held')
    ?? MOVABLE_DEVICE_IDS.find((deviceId) => mountOfAny(state, deviceId).position === 'rails-out')
    ?? 'srv-app02';
}

function reconcileTargetVisibility(sceneData: SceneData, state: any, tool: RackTool | null): void {
  const held = MOVABLE_DEVICE_IDS.find((deviceId) => mountOfAny(state, deviceId).position === 'held');
  const fixtureHeld = FIXTURE_IDS.some((deviceId) => fixtureOf(state, deviceId).position === 'held');
  for (const fixtureId of FIXTURE_IDS) {
    const mount = fixtureOf(state, fixtureId);
    const object = sceneData.targetMap.get(`${fixtureId}:object`);
    const table = sceneData.targetMap.get(`${fixtureId}:table`);
    if (object) object.visible = mount.position === 'held' || (mount.position === 'in' && !fixtureHeld);
    if (table) table.visible = mount.position === 'held' && !fixtureHeld;
    for (const side of (fixtureId.startsWith('sw-') ? ['left', 'right'] : ['top', 'bottom']) as FixtureSide[]) {
      const screw = sceneData.targetMap.get(`${fixtureId}:screw:${side}`);
      if (!screw) continue;
      const fastened = Boolean(mount.screws[side]);
      screw.visible = mount.position === 'in' && ((tool === 'screwdriver' && !fastened) || (tool === 'remove' && fastened));
    }
  }
  for (const [id, target] of sceneData.targetMap) {
    const deviceMatch = id.match(/^(srv-fs01|srv-db01|ups-01|srv-bak01|srv-app03|srv-web01|srv-web02):(.*)$/);
    const deviceId = deviceMatch?.[1] as SceneDeviceId | undefined;
    const localId = deviceMatch?.[2] ?? id;
    if (deviceId) {
      const mount = mountOfAny(state, deviceId);
      if (localId === 'object') { target.visible = true; continue; }
      if (localId === 'table') { target.visible = mount.position === 'held' && held === deviceId && tool === 'server'; continue; }
      if (localId === 'rails') { target.visible = tool === 'server' && activeInteractionDevice(state) === deviceId && mount.position === 'held'; continue; }
      if (localId === 'front') { target.visible = tool === 'server' && activeInteractionDevice(state) === deviceId && mount.position === 'rails-out'; continue; }
      if (localId === 'rear') { target.visible = tool === 'server' && activeInteractionDevice(state) === deviceId && mount.position === 'rails-in'; continue; }
      if (localId.startsWith('rail:')) {
        const [, side, u] = localId.split(':');
        target.visible = (tool === `rail-${side}` && (mount.position === 'cart' || mount.position === 'held') && mount.rails[side as RailSide] === undefined && !railOccupiedByOther(state, Number(u), deviceId))
          || (tool === 'remove' && mount.rails[side as RailSide] === Number(u));
        continue;
      }
      if (localId.startsWith('ear:')) {
        const side = localId.split(':')[1] as RailSide;
        target.visible = mount.position === 'rails-in' && ((tool === 'screwdriver' && !mount.ears[side]) || (tool === 'remove' && mount.ears[side]));
        continue;
      }
    }
    if (id.startsWith('nut:')) {
      const [, post, u, hole] = id.split(':');
      const present = Boolean(state.nuts[`${post}:${u}:${hole}`]);
      target.visible = tool === 'cage-nut' ? !present : tool === 'remove' ? present : false;
      continue;
    }
    if (id.startsWith('rail:')) {
      const side = id.split(':')[1] as RailSide;
      target.visible = tool === `rail-${side}` ? state.rails[side] === undefined : tool === 'remove' ? state.rails[side] === Number(id.split(':')[2]) : state.serverPosition === 'held';
      continue;
    }
    if (id === 'server:cart') { target.visible = activeInteractionDevice(state) === 'srv-app02' && state.serverPosition === 'cart' && (tool === 'server' || tool === 'helper'); continue; }
    if (id === 'server:object') { target.visible = true; continue; }
    if (id === 'server:rails') { target.visible = activeInteractionDevice(state) === 'srv-app02' && state.serverPosition === 'held'; continue; }
    if (id === 'server:front') { target.visible = activeInteractionDevice(state) === 'srv-app02' && state.serverPosition === 'rails-out'; continue; }
    if (id === 'server:rear') { target.visible = activeInteractionDevice(state) === 'srv-app02' && state.serverPosition === 'rails-in'; continue; }
    if (id === 'ear:left' || id === 'ear:right') {
      const side = id.split(':')[1] as RailSide;
      target.visible = state.serverPosition === 'rails-in' && ((tool === 'screwdriver' && !state.ears[side]) || (tool === 'remove' && state.ears[side]));
    }
  }
  sceneData.serverDropTargets.visible = tool === 'server' || state.serverPosition !== 'cart';
  // Cables run beside the rear posts and cover their holes, so put them away while a post tool is in the hand.
  const postTool = tool === 'cage-nut' || tool === 'remove' || tool === 'rail-left' || tool === 'rail-right';
  sceneData.scene.userData.postTool = postTool;
  for (const child of sceneData.cablingGroup.children) if (child.name.startsWith('cable')) child.visible = !postTool && child.userData.inView !== false;
  // A 28 in server pulled out on its rails hides the posts, so fade it while a post tool is in the hand.
  const seeThrough = (state.serverPosition === 'rails-out' || state.serverPosition === 'held')
    && (tool === 'cage-nut' || tool === 'remove' || tool === 'rail-left' || tool === 'rail-right');
  sceneData.server.traverse((node) => {
    const mesh = node as THREE.Mesh;
    const material = mesh.material as THREE.Material | undefined;
    if (!material || material.opacity === 0 || mesh.userData.serverLed) return;
    material.userData.solid ??= { transparent: material.transparent, opacity: material.opacity, depthWrite: material.depthWrite };
    const solid = material.userData.solid as { transparent: boolean; opacity: number; depthWrite: boolean };
    Object.assign(material, seeThrough ? { transparent: true, opacity: 0.18, depthWrite: false } : solid);
    material.needsUpdate = true;
  });
}

export function reconcileScene(sceneData: SceneData, state: any, tool: RackTool | null, variant: RackLessonVariant = 'c'): void {
  const { server, attachedRails, nuts, helper, serverDropTargets } = sceneData;
  const shelfVisible = stagingShelfVisible(state);
  sceneData.scene.getObjectByName('device-staging-shelf')!.visible = shelfVisible;
  const deliveryVisible = hasFourServers(variant) && newServerIds.some((deviceId) => ['cart', 'held'].includes(mountOfAny(state, deviceId).position));
  const deliveryShelf = sceneData.scene.getObjectByName('delivery-shelf');
  if (deliveryShelf) {
    deliveryShelf.visible = deliveryVisible;
    // A table is carried away once its machine is on the rails.
    for (const deviceId of newServerIds) {
      const table = deliveryShelf.getObjectByName(`delivery-table-${deviceId}`);
      if (table) table.visible = ['cart', 'held'].includes(mountOfAny(state, deviceId).position);
    }
  }
  sceneData.scene.userData.stagingShelfVisible = shelfVisible || deliveryVisible;
  clearGroup(attachedRails);
  for (const deviceId of MOVABLE_DEVICE_IDS) {
    const mount = mountOfAny(state, deviceId);
    for (const side of ['left', 'right'] as const) {
      const u = mount.rails[side];
      if (u !== undefined) {
        const rail = createRail(side, u, mount.position === 'rails-out');
        rail.name = `rail-${deviceId}-${side}`;
        attachedRails.add(rail);
      }
    }
  }

  const wantedNuts = new Set(Object.entries(state.nuts).filter(([, present]) => present).map(([key]) => `nut-${key}`));
  for (const child of [...nuts.children]) {
    if (!wantedNuts.has(child.name)) {
      child.removeFromParent();
      child.traverse((node) => {
        const mesh = node as THREE.Mesh;
        mesh.geometry?.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        materials.forEach((item) => item?.dispose());
      });
    }
  }
  for (const [key, present] of Object.entries(state.nuts)) {
    if (!present || nuts.getObjectByName(`nut-${key}`)) continue;
    const nut = createCageNut();
    nut.name = `nut-${key}`;
    const point = targetCenterInches(`nut:${key}`);
    nut.position.set(point.x, point.y, point.z + (key.startsWith('front-') ? 0.72 : -0.72));
    nuts.add(nut);
  }

  const appRailU = state.rails.left ?? state.rails.right ?? 14;
  const appCenterY = serverCenterY(appRailU);
  const appPosition = state.serverPosition === 'cart'
    ? CART_POSITION.clone()
    : state.serverPosition === 'held'
      ? ((server.userData.heldPosition as THREE.Vector3 | undefined)?.clone() ?? new THREE.Vector3(0, appCenterY + 3.1, SERVER_OUT_Z))
      : new THREE.Vector3(0, appCenterY, state.serverPosition === 'rails-out' ? SERVER_OUT_Z : 0);
  server.position.copy(appPosition);
  server.visible = true;
  server.scale.setScalar(state.serverPosition === 'held' ? 1.03 : 1);

  for (const fixtureId of FIXTURE_IDS) {
    const group = sceneData.fixtureDevices.get(fixtureId);
    if (!group) continue;
    const mount = fixtureOf(state, fixtureId);
    const rackPosition = fixtureId.startsWith('sw-')
      ? fixtureRackPosition(fixtureId, state.devices[fixtureId].startU || (fixtureId === 'sw-core' ? 22 : 23))
      : new THREE.Vector3(fixtureId === 'pdu-a' ? -11.9 : 11.9, 0, postZ['rear-left'] - 0.5);
    const defaultPosition = mount.position === 'in' ? rackPosition : mount.position === 'shelf'
      ? fixtureGroupStagingPosition(fixtureId)
      : ((group.userData.heldPosition as THREE.Vector3 | undefined)?.clone() ?? fixtureGroupStagingPosition(fixtureId).add(new THREE.Vector3(0, 0.8, 9)));
    if (mount.position !== 'held' || !group.userData.heldPosition) group.position.copy(defaultPosition);
    group.visible = true;
    group.scale.setScalar(mount.position === 'held' ? 1.03 : 1);
    for (const side of (fixtureId.startsWith('sw-') ? ['left', 'right'] : ['top', 'bottom']) as FixtureSide[]) {
      const screw = group.getObjectByName(`${fixtureId}-screw-${side}`);
      if (screw) screw.visible = Boolean(mount.screws[side]);
    }
    if (featuresFor(variant).pduIndicators && fixtureId.startsWith('pdu-')) {
      const status = variantPduStatus(state, variant, fixtureId as 'pdu-a' | 'pdu-b');
      const lamp = group.getObjectByName(`${fixtureId}-input-lamp`) as THREE.Mesh | undefined;
      const lampMaterial = lamp?.material as THREE.MeshBasicMaterial | undefined;
      lampMaterial?.color.set(status.live ? COLORS.mint : COLORS.frameDark);
      const lever = group.getObjectByName(`${fixtureId}-breaker-lever`);
      // Lever up is closed. Tripped, it drops and uncovers the orange mark.
      if (lever) lever.position.y = status.breakerTripped ? -BREAKER_LEVER_Y : BREAKER_LEVER_Y;
      const mark = group.getObjectByName(`${fixtureId}-breaker-mark`);
      if (mark) mark.visible = status.breakerTripped;
    }
  }

  for (const deviceId of ['srv-fs01', 'srv-db01', 'ups-01'] as const) {
    const group = sceneData.movableDevices.get(deviceId);
    if (!group) continue;
    const mount = mountOfAny(state, deviceId);
    const defaultPosition = mount.position === 'cart'
      ? stagingSlot(deviceId)
      : mount.position === 'held'
        ? ((group.userData.heldPosition as THREE.Vector3 | undefined)?.clone() ?? new THREE.Vector3(0, serverCenterY(mount.rails.left ?? mount.rails.right ?? DEVICE_START_US[deviceId]) + 3.1, SERVER_OUT_Z))
        : new THREE.Vector3(0, serverCenterY(mount.rails.left ?? mount.rails.right ?? DEVICE_START_US[deviceId]), mount.position === 'rails-out' ? SERVER_OUT_Z : RACK_FRONT_Z - SERVER_DEPTH / 2);
    if (mount.position !== 'held' || !group.userData.heldPosition) group.position.copy(defaultPosition);
    group.visible = true;
    group.scale.setScalar(mount.position === 'held' ? 1.03 : 1);
    for (const side of ['left', 'right'] as const) {
      const screwName = `${deviceId}-ear-screw-${side}`;
      const existing = group.getObjectByName(screwName);
      if (mount.ears[side] && !existing) {
        const screw = createScrew();
        screw.name = screwName;
        screw.position.set(side === 'left' ? -10 : 10, 0.875, SERVER_DEPTH / 2 + 0.64);
        group.add(screw);
      } else if (!mount.ears[side] && existing) {
        existing.removeFromParent();
        existing.traverse((node) => {
          const mesh = node as THREE.Mesh;
          mesh.geometry?.dispose();
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          materials.forEach((item) => item?.dispose());
        });
      }
    }
  }
  for (const deviceId of newServerIds) {
    const group = sceneData.movableDevices.get(deviceId);
    if (!group) continue;
    const mount = mountOfAny(state, deviceId);
    const heightU = deviceHeightFor(state, deviceId);
    const railU = mount.rails.left ?? mount.rails.right ?? newServers[deviceId].startU;
    const defaultPosition = mount.position === 'cart'
      ? deliverySlot(deviceId)
      : mount.position === 'held'
        ? ((group.userData.heldPosition as THREE.Vector3 | undefined)?.clone() ?? new THREE.Vector3(0, deviceCenterY(railU, heightU) + 3.1, SERVER_OUT_Z))
        : new THREE.Vector3(0, deviceCenterY(railU, heightU), mount.position === 'rails-out' ? SERVER_OUT_Z : RACK_FRONT_Z - SERVER_DEPTH / 2);
    if (mount.position !== 'held' || !group.userData.heldPosition) group.position.copy(defaultPosition);
    group.visible = true;
    group.scale.setScalar(mount.position === 'held' ? 1.03 : 1);
    for (const side of ['left', 'right'] as const) {
      const screwName = `${deviceId}-ear-screw-${side}`;
      const existing = group.getObjectByName(screwName);
      if (mount.ears[side] && !existing) {
        const screw = createScrew();
        screw.name = screwName;
        screw.position.set(side === 'left' ? -10 : 10, topUnitCenterOffsetInches(heightU), SERVER_DEPTH / 2 + 0.64);
        group.add(screw);
      } else if (!mount.ears[side] && existing) {
        existing.removeFromParent();
        existing.traverse((node) => {
          const mesh = node as THREE.Mesh;
          mesh.geometry?.dispose();
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          materials.forEach((item) => item?.dispose());
        });
      }
    }
  }

  const activeDevice = activeInteractionDevice(state);
  const activeMount = mountOfAny(state, activeDevice);
  const activePosition = activeDevice === 'srv-app02' ? appPosition : sceneData.movableDevices.get(activeDevice)?.position ?? HELPER_IDLE;
  const carrying = activeMount.position === 'held' || activeMount.position === 'rails-out';
  // The colleague is only on screen while there is something to lift; once it is in the rack they leave.
  const helperNeeded = state.helperPresent && (carrying || state.serverPosition === 'cart');
  if (helperNeeded && helper.children.length === 0) {
    const figure = addHelper();
    helper.add(...figure.children);
  } else if (!helperNeeded && helper.children.length > 0) {
    clearGroup(helper);
  }
  placeHelper(helper, activePosition, carrying);
  // An idle colleague steps back so they do not stand in front of the shelf.
  if (!carrying && shelfVisible) helper.position.z = -16;

  updateCablingScene(sceneData, state, variant);
  const powerLed = sceneData.server.getObjectByName('server-power-led') as THREE.Mesh | undefined;
  const ledMaterial = powerLed?.material as THREE.MeshStandardMaterial | undefined;
  if (ledMaterial) {
    ledMaterial.color.set(state.poweredOn ? COLORS.mint : COLORS.red);
    ledMaterial.emissive.set(state.poweredOn ? COLORS.mint : COLORS.red);
    ledMaterial.emissiveIntensity = state.poweredOn ? 0.9 : 0.08;
    ledMaterial.opacity = 1;
    ledMaterial.transparent = false;
  }

  serverDropTargets.getObjectByName('server:rails')?.position.set(0, appCenterY, 0);
  serverDropTargets.getObjectByName('server:front')?.position.set(0, appCenterY, RACK_FRONT_Z);
  serverDropTargets.getObjectByName('server:rear')?.position.set(0, appCenterY, -RACK_FRONT_Z);
  reconcileTargetVisibility(sceneData, state, tool);
  const focus = sceneData.scene.userData.focusView as FocusView | null | undefined;
  // "Máy sau" shows whichever server was picked; keep that one, not the view's default.
  if (focus) applyFocusVisibility(sceneData, focus, (sceneData.scene.userData.focusDeviceId as string | null) ?? undefined);
}

function targetFacesCamera(id: string, camera: THREE.Camera): boolean {
  const nut = id.match(/(?:^|:)nut:(front|rear)-/);
  if (nut) return nut[1] === 'front' ? camera.position.z > 0 : camera.position.z < 0;
  if (id.includes(':screw:')) return camera.position.z < 0;
  return true;
}

type ScreenRect = { left: number; top: number; right: number; bottom: number };

function screenPoint(world: THREE.Vector3, camera: THREE.Camera, rect: DOMRect): PointerPoint {
  world.project(camera);
  return { x: rect.left + ((world.x + 1) / 2) * rect.width, y: rect.top + ((-world.y + 1) / 2) * rect.height };
}

function projectedRect(object: THREE.Object3D, halfWidth: number, halfHeight: number, camera: THREE.Camera, rect: DOMRect): ScreenRect {
  const center = new THREE.Vector3();
  object.getWorldPosition(center);
  const points = [
    screenPoint(center.clone().add(new THREE.Vector3(-halfWidth, -halfHeight, 0)), camera, rect),
    screenPoint(center.clone().add(new THREE.Vector3(halfWidth, halfHeight, 0)), camera, rect),
  ];
  return {
    left: Math.min(points[0].x, points[1].x),
    right: Math.max(points[0].x, points[1].x),
    top: Math.min(points[0].y, points[1].y),
    bottom: Math.max(points[0].y, points[1].y),
  };
}

function rectanglesOverlap(first: ScreenRect, second: ScreenRect): boolean {
  return first.left < second.right && first.right > second.left && first.top < second.bottom && first.bottom > second.top;
}

function segmentIntersectsScreenRect(first: PointerPoint, second: PointerPoint, target: ScreenRect): boolean {
  for (let step = 0; step <= 24; step += 1) {
    const t = step / 24;
    const point = { x: first.x + (second.x - first.x) * t, y: first.y + (second.y - first.y) * t };
    if (point.x >= target.left && point.x <= target.right && point.y >= target.top && point.y <= target.bottom) return true;
  }
  return false;
}

function rectInsideCanvas(rectangle: ScreenRect, canvas: DOMRect): boolean {
  return rectangle.left >= canvas.left && rectangle.right <= canvas.right && rectangle.top >= canvas.top && rectangle.bottom <= canvas.bottom;
}

function distanceToSegment(point: PointerPoint, first: PointerPoint, second: PointerPoint): number {
  const dx = second.x - first.x;
  const dy = second.y - first.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(point.x - first.x, point.y - first.y);
  const t = THREE.MathUtils.clamp(((point.x - first.x) * dx + (point.y - first.y) * dy) / lengthSquared, 0, 1);
  return Math.hypot(point.x - (first.x + t * dx), point.y - (first.y + t * dy));
}

// Cage nuts and rails live on the posts, so a device in front of them hides them from the hand.
const POST_TARGET = /(^|:)(nut|rail):/;

// How far along the ray the first solid device surface is. A server faded for a post tool does not count.
function chassisDistance(raycaster: THREE.Raycaster, targetMap: Map<string, THREE.Object3D>): number | null {
  const bodies: THREE.Object3D[] = [];
  for (const id of ['server:object', 'srv-fs01:object', 'srv-db01:object', 'ups-01:object', ...FIXTURE_IDS.map((deviceId) => `${deviceId}:object`)]) {
    targetMap.get(id)?.parent?.traverse((child) => {
      if (!child.userData.chassis) return;
      const material = (child as THREE.Mesh).material as THREE.Material | undefined;
      if (!material || !material.transparent) bodies.push(child);
    });
  }
  return raycaster.intersectObjects(bodies, false)[0]?.distance ?? null;
}

function nearestTarget(
  tool: RackTool,
  point: PointerPoint,
  targetMap: Map<string, THREE.Object3D>,
  renderer: THREE.WebGLRenderer,
  camera: THREE.Camera,
  activeDevice: string = 'srv-app02',
): string | null {
  const rect = renderer.domElement.getBoundingClientRect();
  if (tool === 'remove') {
    // A screwed-down ear plate lies over cage nuts, so a tap anywhere on the plate means the ear.
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(
      ((point.x - rect.left) / rect.width) * 2 - 1,
      -((point.y - rect.top) / rect.height) * 2 + 1,
    ), camera);
    for (const id of targetMap.keys()) {
      if (!id.endsWith(':ear:left') && !id.endsWith(':ear:right') && id !== 'ear:left' && id !== 'ear:right') continue;
      const ear = targetMap.get(id);
      if (ear?.visible && targetFacesCamera(id, camera) && raycaster.intersectObject(ear, false).length > 0) return id;
    }
  }
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(new THREE.Vector2(((point.x - rect.left) / rect.width) * 2 - 1, -((point.y - rect.top) / rect.height) * 2 + 1), camera);
  const chassisHit = chassisDistance(raycaster, targetMap);
  let closest: { id: string; distance: number } | null = null;
  for (const [id, object] of targetMap) {
    if (actionForDrop(tool, id, activeDevice) === null || !targetFacesCamera(id, camera)) continue;
    if (!object.visible) continue;
    const world = new THREE.Vector3();
    object.getWorldPosition(world);
    let distance: number;
    if (id.includes(':rail:') || id.startsWith('rail:')) {
      const front = new THREE.Vector3(world.x, world.y, postZ['front-left']);
      const rear = new THREE.Vector3(world.x, world.y, postZ['rear-left']);
      // A rail behind a chassis cannot be touched: that press belongs to the device in front of it.
      if (chassisHit !== null) {
        const onRail = new THREE.Vector3();
        raycaster.ray.distanceSqToSegment(front, rear, undefined, onRail);
        if (chassisHit <= camera.position.distanceTo(onRail) + 0.3) continue;
      }
      distance = distanceToSegment(point, screenPoint(front, camera, rect), screenPoint(rear, camera, rect));
    } else {
      if (chassisHit !== null && POST_TARGET.test(id) && chassisHit <= camera.position.distanceTo(world) + 0.3) continue;
      const projected = screenPoint(world, camera, rect);
      distance = Math.hypot(projected.x - point.x, projected.y - point.y);
    }
    if ((!closest || distance < closest.distance) && distance <= DRAG_SNAP_RADIUS) closest = { id, distance };
  }
  return closest?.id ?? null;
}

type OrbitState = { theta: number; phi: number; radius: number; targetX: number; targetY: number; targetZ: number; fitShift: number; active: boolean; x: number; y: number };

// A phone frame with the shelf and the cart both out needs the camera this far back.
const MAX_ORBIT_RADIUS = 240;

// Fog follows the camera so a pulled-back view does not fade the rack away.
function fogForOrbit(scene: THREE.Scene, radius: number): void {
  if (!(scene.fog instanceof THREE.Fog)) return;
  scene.fog.near = Math.max(110, radius);
  scene.fog.far = scene.fog.near + 150;
}

function cameraFromOrbit(camera: THREE.PerspectiveCamera, orbit: OrbitState): void {
  camera.position.set(
    orbit.targetX + Math.sin(orbit.theta) * Math.sin(orbit.phi) * orbit.radius,
    Math.cos(orbit.phi) * orbit.radius + orbit.targetY,
    Math.cos(orbit.theta) * Math.sin(orbit.phi) * orbit.radius + orbit.targetZ,
  );
  camera.lookAt(orbit.targetX, orbit.targetY, orbit.targetZ);
}

function cameraFromFirstPerson(camera: THREE.PerspectiveCamera, state: FirstPersonState): void {
  const horizontal = { x: -Math.sin(state.yaw), z: -Math.cos(state.yaw) };
  const cosPitch = Math.cos(state.pitch);
  camera.position.set(state.x, state.eyeY, state.z);
  camera.lookAt(
    state.x + horizontal.x * cosPitch,
    state.eyeY - Math.sin(state.pitch),
    state.z + horizontal.z * cosPitch,
  );
}

function fogForFirstPerson(scene: THREE.Scene): void {
  if (!(scene.fog instanceof THREE.Fog)) return;
  scene.fog.near = 70;
  scene.fog.far = 210;
}

/** Lesson F works on the lower 24U from behind: fill the frame with it instead of the empty top half. */
function frameNetworkArea(orbit: OrbitState, aspect: number): void {
  const height = 25 * U_HEIGHT_INCHES;
  const halfTan = Math.tan(THREE.MathUtils.degToRad(ORBIT_FOV / 2));
  orbit.theta = Math.PI - 0.16;
  orbit.phi = 1.42;
  orbit.targetX = 0;
  orbit.targetY = height / 2;
  orbit.targetZ = -SERVER_DEPTH / 2;
  orbit.fitShift = 0;
  // 14 in either side of centre keeps both PDUs inside a narrow canvas.
  orbit.radius = Math.max(height / 2 / halfTan, 14 / (halfTan * aspect)) * 1.12;
}

type FocusView = 'pdu-a' | 'pdu-b' | 'sw-mgmt' | 'sw-core' | 'server-rear' | 'fs01-rear' | 'db01-rear' | 'selected-server-rear';

function focusDeviceId(view: FocusView): string {
  if (view === 'server-rear') return 'srv-app02';
  if (view === 'fs01-rear') return 'srv-fs01';
  if (view === 'db01-rear') return 'srv-db01';
  if (view === 'selected-server-rear') return 'srv-app02';
  return view;
}

function focusBounds(view: FocusView, serverY: number, serverZ = 0, serverX = 0): THREE.Box3 {
  if (view === 'pdu-a' || view === 'pdu-b') {
    const x = view === 'pdu-a' ? -11.9 : 11.9;
    return new THREE.Box3(new THREE.Vector3(x - 2.8, 0.2, -16.3), new THREE.Vector3(x + 2.8, PDU_TITLE_Y + 0.6, -14.1));
  }
  if (view === 'server-rear' || view === 'fs01-rear' || view === 'db01-rear' || view === 'selected-server-rear') {
    const rearZ = serverZ - SERVER_DEPTH / 2 - 0.6;
    return new THREE.Box3(new THREE.Vector3(serverX - 10.2, serverY - 2.1, rearZ - 0.8), new THREE.Vector3(serverX + 10.2, serverY + 2.1, rearZ + 0.8));
  }
  const y = serverY;
  return new THREE.Box3(new THREE.Vector3(-9.8, y - 2.0, -14.9), new THREE.Vector3(9.8, y + 2.0, -13.5));
}

/** True when the device in a close view is no longer where that view was framed. */
export function focusedDeviceMoved(focusedId: string | null | undefined, before: any, after: any): boolean {
  const fixture = FIXTURE_IDS.find((deviceId) => deviceId === focusedId);
  if (fixture) return fixtureOf(after, fixture).position !== 'in';
  const server = MOVABLE_DEVICE_IDS.find((deviceId) => deviceId === focusedId);
  return Boolean(server) && mountOfAny(before, server!).position !== mountOfAny(after, server!).position;
}

export function applyFocusVisibility(sceneData: SceneData, focus: FocusView | null, focusedIdOverride?: string): void {
  const { scene, interactionRoot, attachedRails, nuts, helper, serverDropTargets } = sceneData;
  scene.userData.focusDeviceId = focus ? focusedIdOverride ?? focusDeviceId(focus) : null;
  scene.userData.focusView = focus;
  const focusedDevice = focus ? (focusedIdOverride ?? focusDeviceId(focus)) : null;
  const focusActive = Boolean(focusedDevice);
  if (!focusActive) {
    for (const child of scene.children) child.visible = true;
    // The empty shelf stays hidden: it only exists while a device is off the rack.
    const shelf = scene.getObjectByName('device-staging-shelf');
    if (shelf) shelf.visible = Boolean(scene.userData.stagingShelfVisible);
    interactionRoot.visible = true;
    attachedRails.visible = true;
    nuts.visible = true;
    helper.visible = true;
    serverDropTargets.visible = true;
    return;
  }

  // Focus views are a strict whitelist: the focused device and the cabling
  // layer survive; every unrelated mesh is hidden and therefore cannot catch a
  // raycast or leave a floating slab in the phone view.
  const allowedDeviceName = `device:${focusedDevice}`;
  for (const child of scene.children) {
    if (child instanceof THREE.Light || child.name === 'rack-cabling' || child.name === allowedDeviceName || child.name === 'rack-camera') child.visible = true;
    else child.visible = false;
  }
  interactionRoot.visible = true;
  attachedRails.visible = false;
  nuts.visible = false;
  helper.visible = false;
  serverDropTargets.visible = false;
  for (const [id, target] of sceneData.targetMap) {
    const belongsToFocus = id.startsWith(`${focusedDevice}:`)
      || (focusedDevice === 'srv-app02' && (id === 'server:object' || id === 'server:cart' || id === 'server:rails' || id === 'server:front' || id === 'server:rear' || id === 'ear:left' || id === 'ear:right'));
    target.visible = belongsToFocus;
  }
}

function targetReadout(target: string | null): string | null {
  if (!target) return null;
  const fixture = target.match(/^(sw-core|sw-mgmt|pdu-a|pdu-b):screw:(left|right|top|bottom)$/);
  if (fixture) return `${FIXTURE_NAMES[fixture[1] as FixtureId]} · vít ${({ left: 'trái', right: 'phải', top: 'trên', bottom: 'dưới' } as Record<string, string>)[fixture[2]]}`;
  const device = target.match(/^(srv-fs01|srv-db01|ups-01):(.+)$/);
  if (device) {
    const name = DEVICE_NAMES[device[1] as Exclude<MovableDeviceId, 'srv-app02'>];
    const nested = targetReadout(device[2]);
    return nested ? `${name} · ${nested}` : `${name} · ${device[2]}`;
  }
  const nut = target.match(/^nut:(front|rear)-(left|right):(\d+):([123])$/);
  if (nut) return `Trụ ${nut[1] === 'front' ? 'trước' : 'sau'} ${nut[2] === 'left' ? 'trái' : 'phải'} · U${nut[3]} · lỗ ${nut[4]}`;
  const rail = target.match(/^rail:(left|right):(\d+)$/);
  if (rail) return `Ray ${rail[1] === 'left' ? 'trái' : 'phải'} · U${rail[2]}`;
  if (target === 'ear:left' || target === 'ear:right') return `Tai ${target.endsWith('left') ? 'trái' : 'phải'}`;
  if (target === 'server:cart') return 'Xe đẩy · SRV-APP02';
  if (target === 'server:rails') return 'Ray · vị trí đặt server';
  if (target === 'server:front') return 'Mặt trước · đẩy vào';
  if (target === 'server:rear') return 'Mặt sau · kéo ra';
  return target;
}

export default function RackScene({ state, feedback, selected, connectedFocus, onEndpointTap, onPower, onOpenCrashCart, onRequestDisconnect, onClearEndpointSelection, onAction, onShowTicket, onEscape, fullscreen = false, onToggleFullscreen, variant = 'c' }: RackSceneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const sceneDataRef = useRef<SceneData | null>(null);
  const stateRef = useRef(state);
  const escapeRef = useRef(onEscape);
  const actionRef = useRef(onAction);
  const endpointTapRef = useRef(onEndpointTap);
  const powerRef = useRef(onPower);
  const crashCartRef = useRef(onOpenCrashCart);
  const renderRef = useRef<() => void>(() => undefined);
  const updateCameraRef = useRef<() => void>(() => undefined);
  const fitCameraRef = useRef<(theta: number, phi: number, targetY?: number, preserveOrbit?: boolean) => void>(() => undefined);
  const focusCameraRef = useRef<(view: FocusView) => void>(() => undefined);
  const features = featuresFor(variant);
  const orbitRef = useRef<OrbitState>({ theta: features.opensAtRear ? Math.PI - 0.24 : 0.58, phi: 1.28, radius: 92, targetX: 0, targetY: RACK_CENTER_Y, targetZ: 0, fitShift: 0, active: false, x: 0, y: 0 });
  const firstPersonRef = useRef<FirstPersonState>(createFirstPersonState());
  const firstPersonModeRef = useRef<FirstPersonMode>(features.opensAtRear ? 'orbit' : (typeof window !== 'undefined' && (() => {
    try { return window.localStorage.getItem('rack3d-view-mode') === 'standing'; } catch { return false; }
  })() ? 'standing' : 'orbit'));
  const [firstPersonMode, setFirstPersonMode] = useState<FirstPersonMode>(firstPersonModeRef.current);
  const [activeView, setActiveView] = useState<ViewName>(features.opensAtRear ? 'rear' : 'front');
  // Maintenance lessons always open at the rear in orbit view; that must not overwrite the learner's own choice.
  const viewModeChosenRef = useRef(false);
  const heldKeysRef = useRef(new Set<string>());
  const movementFrameRef = useRef<number | null>(null);
  const movementLastTimeRef = useRef<number | null>(null);
  const handsReachStartRef = useRef<number | null>(null);
  const handsReachFrameRef = useRef<number | null>(null);
  const handsPointerSideRef = useRef(0);
  const dragRef = useRef<DragState>(null);
  const toolRef = useRef<RackTool | null>(null);
  const [railDeviceChoice, setRailDeviceChoice] = useState<SceneDeviceId>('srv-app02');
  const railDeviceChoiceRef = useRef<SceneDeviceId>('srv-app02');
  const previousStateRef = useRef<any>(state);
  const hoverTargetRef = useRef<string | null>(null);
  const hoverEndpointRef = useRef<string | null>(null);
  const cableDragRef = useRef<{ endpointId: string; pointerId: number } | null>(null);
  const pointerMapRef = useRef(new Map<number, PointerPoint>());
  const pinchRef = useRef<{ distance: number; radius: number } | null>(null);
  const serverAnimationRef = useRef<number | null>(null);
  const pendingToolDragRef = useRef<PendingToolDrag>(null);
  const suppressToolClickRef = useRef(false);
  const fixtureDropRef = useRef<{ fixtureId: FixtureId; u?: number } | null>(null);
  const [tool, setTool] = useState<RackTool | null>(null);
  const [hoverTarget, setHoverTarget] = useState<string | null>(null);
  const [hoverEndpoint, setHoverEndpoint] = useState<string | null>(null);
  const [cableInHand, setCableInHand] = useState<string | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const guideOpenRef = useRef(false);
  const guideCloseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { stateRef.current = state; }, [state]);
  useEffect(() => { guideOpenRef.current = guideOpen; }, [guideOpen]);
  useEffect(() => { escapeRef.current = onEscape; }, [onEscape]);
  useEffect(() => {
    if (!guideOpen) return undefined;
    guideCloseRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setGuideOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [guideOpen]);
  useEffect(() => { actionRef.current = onAction; }, [onAction]);
  useEffect(() => { endpointTapRef.current = onEndpointTap; }, [onEndpointTap]);
  useEffect(() => { powerRef.current = onPower; }, [onPower]);
  useEffect(() => { crashCartRef.current = onOpenCrashCart; }, [onOpenCrashCart]);
  useEffect(() => { toolRef.current = tool; }, [tool]);
  useEffect(() => { railDeviceChoiceRef.current = railDeviceChoice; }, [railDeviceChoice]);
  useEffect(() => {
    firstPersonModeRef.current = firstPersonMode;
    if (features.opensAtRear && !viewModeChosenRef.current) return;
    try { window.localStorage.setItem('rack3d-view-mode', firstPersonMode); } catch { /* storage is optional */ }
  }, [firstPersonMode]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      setWebglUnavailable(true);
      return undefined;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(host.clientWidth || 640, host.clientHeight || 520, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);
    rendererRef.current = renderer;
    const camera = new THREE.PerspectiveCamera(39, 1, 0.1, 440);
    camera.name = 'rack-camera';
    cameraRef.current = camera;
    const sceneData = makeScene(variant);
    camera.add(sceneData.hands.group);
    sceneData.scene.add(camera);
    sceneDataRef.current = sceneData;
    sceneData.scene.add(new THREE.HemisphereLight(0xd8fff5, 0x071116, 2.3));
    const key = new THREE.DirectionalLight(0xffffff, 3.8);
    key.position.set(18, 50, 30);
    sceneData.scene.add(key);
    const fill = new THREE.DirectionalLight(COLORS.cyan, 1.7);
    fill.position.set(-25, 28, 12);
    sceneData.scene.add(fill);
    const rim = new THREE.PointLight(COLORS.mint, 13, 80);
    rim.position.set(28, 34, 30);
    sceneData.scene.add(rim);

    const render = () => {
      const start = handsReachStartRef.current;
      sceneData.scene.userData.firstPersonMode = firstPersonModeRef.current;
      sceneData.scene.userData.handsTool = toolRef.current;
      sceneData.scene.userData.cableInHand = Boolean(cableDragRef.current);
      sceneData.scene.userData.handsViewportWidth = host.clientWidth || 640;
      sceneData.scene.userData.handsPointerSide = handsPointerSideRef.current;
      sceneData.scene.userData.handsReach = start === null ? 0 : reachProgress(performance.now() - start);
      updateFirstPersonHands(sceneData, stateRef.current);
      updateHelperDepth(sceneData, camera, stateRef.current);
      renderer.render(sceneData.scene, camera);
    };
    const updateHands = (now = performance.now()) => {
      const start = handsReachStartRef.current;
      sceneData.scene.userData.handsReach = start === null ? 0 : reachProgress(now - start);
      updateFirstPersonHands(sceneData, stateRef.current);
      updateHelperDepth(sceneData, camera, stateRef.current);
    };
    const animateHands = (now: number) => {
      updateHands(now);
      render();
      if (handsReachStartRef.current !== null && now - handsReachStartRef.current < 190) {
        handsReachFrameRef.current = requestAnimationFrame(animateHands);
      } else {
        handsReachStartRef.current = null;
        handsReachFrameRef.current = null;
        updateHands(now);
      }
    };
    const pulseHands = () => {
      if (firstPersonModeRef.current !== 'standing') return;
      handsReachStartRef.current = performance.now();
      if (handsReachFrameRef.current === null) handsReachFrameRef.current = requestAnimationFrame(animateHands);
      updateHands();
      render();
    };
    const collisionBoxes = (): FirstPersonBox[] => {
      const boxes = defaultCollisionBoxes({ includeCart: true, includeShelf: Boolean(sceneData.scene.userData.stagingShelfVisible) });
      const cart = boxes.find((box) => box.id === 'cart');
      if (cart) { cart.x = CART_POSITION.x; cart.z = CART_POSITION.z; }
      const shelf = boxes.find((box) => box.id === 'staging-shelf');
      if (shelf) { shelf.x = STAGING_SHELF.x; shelf.z = STAGING_SHELF.z; }
      if (hasFourServers(variant)) {
        for (const deviceId of newServerIds) {
          if (!['cart', 'held'].includes(mountOfAny(stateRef.current, deviceId).position)) continue;
          const slot = DELIVERY_SLOT_DATA[deviceId];
          boxes.push({ id: `delivery-table-${deviceId}`, x: slot.x, z: slot.z, width: DELIVERY_TABLE.width, depth: DELIVERY_TABLE.depth });
        }
      }
      const state = stateRef.current;
      for (const deviceId of MOVABLE_DEVICE_IDS) {
        const mount = mountOfAny(state, deviceId);
        // What is in the learner's hands moves with them; only a device left out on its rails is in the way.
        if (mount.position !== 'rails-out') continue;
        const group = deviceId === 'srv-app02' ? sceneData.server : sceneData.movableDevices.get(deviceId);
        if (!group) continue;
        // Where it ends up, not where the slide animation currently has it, with room to stand clear.
        boxes.push({ id: deviceId, x: group.position.x, z: SERVER_OUT_Z, width: 20.5, depth: SERVER_DEPTH + 8 });
      }
      return boxes;
    };
    let lastFittedRadius = 0;
    const fitCamera = (theta: number, phi: number, targetY = RACK_CENTER_Y, preserveOrbit = false) => {
      if (firstPersonModeRef.current === 'standing') {
        camera.fov = FIRST_PERSON_FOV;
        camera.updateProjectionMatrix();
        const position = clampFirstPersonPosition(firstPersonRef.current.x, firstPersonRef.current.z, collisionBoxes());
        firstPersonRef.current = { ...firstPersonRef.current, ...position };
        fogForFirstPerson(sceneData.scene);
        cameraFromFirstPerson(camera, firstPersonRef.current);
        sceneData.scene.userData.cameraZ = camera.position.z;
        return;
      }
      camera.fov = ORBIT_FOV;
      camera.updateProjectionMatrix();
      const previousOrbit = { ...orbitRef.current };
      const currentState = stateRef.current;
      const includeCart = currentState.serverPosition === 'cart';
      const fitObjects: Array<THREE.Object3D | undefined> = [sceneData.scene.getObjectByName('rack-frame'), sceneData.server];
      if (stagingShelfVisible(currentState)) {
        fitObjects.push(sceneData.scene.getObjectByName('device-staging-shelf'));
        for (const fixtureId of FIXTURE_IDS) if (fixtureOf(currentState, fixtureId).position !== 'in') fitObjects.push(sceneData.fixtureDevices.get(fixtureId));
      }
      for (const deviceId of ['srv-fs01', 'srv-db01', 'ups-01'] as const) {
        if (mountOfAny(currentState, deviceId).position === 'rails-out') fitObjects.push(sceneData.movableDevices.get(deviceId));
      }
      if (includeCart) fitObjects.push(sceneData.scene.getObjectByName('rack-cart'));
      // Corners of each object's own box: one box around everything has large empty corners and pushes the camera far back.
      const points: THREE.Vector3[] = [];
      for (const object of fitObjects) {
        if (!object) continue;
        const bounds = new THREE.Box3().expandByObject(object);
        if (bounds.isEmpty()) continue;
        for (const x of [bounds.min.x, bounds.max.x]) {
          for (const y of [bounds.min.y, bounds.max.y]) {
            for (const z of [bounds.min.z, bounds.max.z]) points.push(new THREE.Vector3(x, y, z));
          }
        }
      }
      if (points.length === 0) return;
      const margin = 0.95;
      let radius = 30;
      const boundsMinX = Math.min(...points.map((point) => point.x));
      const boundsMaxX = Math.max(...points.map((point) => point.x));
      const boundsMinZ = Math.min(...points.map((point) => point.z));
      const boundsMaxZ = Math.max(...points.map((point) => point.z));
      const fitTargetX = stagingShelfVisible(currentState) || includeCart ? (boundsMinX + boundsMaxX) / 2 : 0;
      const fitTargetZ = stagingShelfVisible(currentState) || includeCart ? (boundsMinZ + boundsMaxZ) / 2 : 0;
      const orbit = orbitRef.current;
      const halfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const project = () => {
        cameraFromOrbit(camera, orbit);
        camera.updateMatrixWorld();
        return points.map((point) => {
          const depth = -point.clone().applyMatrix4(camera.matrixWorldInverse).z;
          return { ...point.clone().project(camera), depth };
        });
      };
      let centreY = targetY;
      for (let attempt = 0; attempt < 110; attempt += 1, radius *= 1.02) {
        Object.assign(orbit, { theta, phi, radius, targetX: fitTargetX, targetY: centreY, targetZ: fitTargetZ });
        // The cart sits low and near the camera, so centre what is actually on screen before judging the distance.
        for (let pass = 0; pass < 3; pass += 1) {
          const seen = project();
          if (seen.some((point) => point.depth <= camera.near)) break;
          const low = seen.reduce((best, point) => (point.y < best.y ? point : best));
          const high = seen.reduce((best, point) => (point.y > best.y ? point : best));
          centreY += ((low.y + high.y) * halfFov) / (1 / low.depth + 1 / high.depth);
          orbit.targetY = centreY;
        }
        if (project().every((point) => point.depth > camera.near && Math.abs(point.x) <= margin && Math.abs(point.y) <= margin)) break;
      }
      const fittedRadius = Math.min(radius, MAX_ORBIT_RADIUS);
      // A resize only keeps the old view when the learner had zoomed in; otherwise the rack is framed afresh.
      const zoomedIn = preserveOrbit && previousOrbit.radius < lastFittedRadius * 0.9;
      lastFittedRadius = fittedRadius;
      if (zoomedIn) {
        orbit.theta = previousOrbit.theta;
        orbit.phi = previousOrbit.phi;
        orbit.targetX = previousOrbit.targetX;
        orbit.targetY = previousOrbit.targetY;
        orbit.targetZ = previousOrbit.targetZ;
        orbit.radius = previousOrbit.radius;
        orbit.fitShift = previousOrbit.fitShift;
      } else {
        orbit.radius = fittedRadius;
        orbit.fitShift = centreY - targetY;
      }
      fogForOrbit(sceneData.scene, orbit.radius);
      cameraFromOrbit(camera, orbit);
    };
    const updateCamera = () => {
      if (firstPersonModeRef.current === 'standing') {
        camera.fov = FIRST_PERSON_FOV;
        camera.updateProjectionMatrix();
        const position = clampFirstPersonPosition(firstPersonRef.current.x, firstPersonRef.current.z, collisionBoxes());
        firstPersonRef.current = { ...firstPersonRef.current, ...position };
        fogForFirstPerson(sceneData.scene);
        cameraFromFirstPerson(camera, firstPersonRef.current);
      } else {
        camera.fov = ORBIT_FOV;
        camera.updateProjectionMatrix();
        fogForOrbit(sceneData.scene, orbitRef.current.radius);
        cameraFromOrbit(camera, orbitRef.current);
      }
      sceneData.scene.userData.cameraZ = camera.position.z;
      updateCablingScene(sceneData, stateRef.current, variant);
      updateHands();
      render();
    };
    const focusCamera = (view: FocusView) => {
      if (firstPersonModeRef.current === 'standing') return;
      const width = host.clientWidth || 640;
      const height = host.clientHeight || 520;
      const aspect = width / Math.max(height, 1);
      const narrow = aspect < 0.9;
      const focusedId = (view === 'selected-server-rear' ? railDeviceChoiceRef.current : focusDeviceId(view)) as SceneDeviceId;
      const focusedDeviceGroup = MOVABLE_DEVICE_IDS.includes(focusedId) ? (focusedId === 'srv-app02' ? sceneData.server : sceneData.movableDevices.get(focusedId)) : undefined;
      const focusedPosition = focusedDeviceGroup?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3(0, serverCenterY(stateRef.current.devices[focusedId]?.startU ?? DEVICE_START_US[focusedId]), 0);
      const bounds = focusBounds(view, focusedPosition.y, focusedPosition.z, focusedPosition.x);
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      const verticalFit = size.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
      const horizontalFit = size.x / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.max(aspect, 0.1));
      const isPdu = view === 'pdu-a' || view === 'pdu-b';
      const isHorizontalStrip = view === 'sw-mgmt' || view === 'sw-core' || view === 'server-rear' || view === 'fs01-rear' || view === 'db01-rear' || view === 'selected-server-rear';
      const targetWidth = view === 'server-rear' || view === 'fs01-rear' || view === 'db01-rear' || view === 'selected-server-rear' ? 10.5 : 5.2;
      const narrowPdu = isPdu && narrow;
      // A phone frame shows only a few ports, so with a screw tool in hand pull back to both screws.
      const screwing = narrow && (toolRef.current === 'remove' || toolRef.current === 'screwdriver');
      const showEars = screwing && (view === 'sw-core' || view === 'sw-mgmt');
      const radius = narrowPdu
        ? (screwing ? 58 : 32)
        : showEars
          ? 11.6 / (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.max(aspect, 0.1))
        : narrow && isHorizontalStrip
          ? Math.max(8, targetWidth / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.max(aspect, 0.1)) * 0.72)
          : isPdu
            ? Math.max(104, verticalFit) * 1.05
            : Math.max(14, verticalFit, horizontalFit) * 1.18;
      let targetX = center.x;
      if (narrow && view === 'sw-core' && !showEars) targetX = 4.8;
      if (narrow && view === 'sw-mgmt' && !showEars) targetX = 3.6;
      Object.assign(orbitRef.current, {
        theta: Math.PI - 0.002,
        phi: Math.PI / 2,
        radius,
        targetX,
        targetY: center.y,
        targetZ: center.z,
        fitShift: 0,
      });
      applyFocusVisibility(sceneData, view, view === 'selected-server-rear' ? railDeviceChoiceRef.current : undefined);
      updateCamera();
    };
    focusCameraRef.current = focusCamera;
    renderRef.current = render;
    updateCameraRef.current = updateCamera;
    fitCameraRef.current = fitCamera;

    const resize = () => {
      const width = host.clientWidth || 640;
      const height = host.clientHeight || 520;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
      const narrow = width < height;
      CART_POSITION.copy(narrow ? CART_NARROW : CART_WIDE);
      HELPER_IDLE.set(narrow ? -17 : -18, 0, narrow ? 9 : 6);
      sceneData.scene.getObjectByName('rack-cart')?.position.copy(CART_POSITION);
      sceneData.targetMap.get('server:cart')?.position.copy(CART_POSITION).add(new THREE.Vector3(0, -0.35, 0));
      layoutStagingShelf(sceneData.targetMap);
      reconcileScene(sceneData, stateRef.current, toolRef.current, variant);
      const focusedView = sceneData.scene.userData.focusView as FocusView | null | undefined;
      if (focusedView) {
        focusCamera(focusedView);
      } else {
        if (!camera.userData.rackFitted) {
          if (features.opensAtRear) {
            fitCamera(Math.PI - 0.24, 1.28);
            frameNetworkArea(orbitRef.current, camera.aspect);
          } else fitCamera(narrow ? 0.24 : orbitRef.current.theta, orbitRef.current.phi, orbitRef.current.targetY - orbitRef.current.fitShift);
          camera.userData.rackFitted = true;
        } else {
          fitCamera(orbitRef.current.theta, orbitRef.current.phi, orbitRef.current.targetY - orbitRef.current.fitShift, true);
        }
        updateCamera();
      }
    };
    const pointerCoordinates = (event: { clientX: number; clientY: number }): PointerPoint => ({ x: event.clientX, y: event.clientY });
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const verticalPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -SERVER_OUT_Z);
    const projectPointerToCarryPlane = (point: PointerPoint): THREE.Vector3 => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((point.x - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((point.y - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      if (firstPersonModeRef.current === 'standing') {
        const horizontal = new THREE.Vector3();
        camera.getWorldDirection(horizontal).setY(0);
        if (horizontal.lengthSq() < 0.01) horizontal.set(0, 0, -1);
        horizontal.normalize();
        verticalPlane.normal.copy(horizontal);
        verticalPlane.constant = -(horizontal.dot(camera.position) + carryPlaneDistance(camera.position, horizontal, SERVER_OUT_Z));
      } else {
        verticalPlane.constant = camera.position.z > 0 ? -SERVER_OUT_Z : SERVER_OUT_Z;
        verticalPlane.normal.set(0, 0, camera.position.z > 0 ? 1 : -1);
      }
      const intersection = new THREE.Vector3();
      raycaster.ray.intersectPlane(verticalPlane, intersection);
      return intersection;
    };
    const slideZFromPointer = (drag: Extract<DragState, { kind: 'object' }>, point: PointerPoint): number => {
      const rect = renderer.domElement.getBoundingClientRect();
      const mount = mountOfAny(stateRef.current, drag.deviceId);
      const railU = mount.rails.left ?? mount.rails.right ?? DEVICE_START_US[drag.deviceId];
      const axisStart = screenPoint(new THREE.Vector3(0, serverCenterY(railU), 0), camera, rect);
      const axisEnd = screenPoint(new THREE.Vector3(0, serverCenterY(railU), SERVER_OUT_Z), camera, rect);
      const axisX = axisEnd.x - axisStart.x;
      const axisY = axisEnd.y - axisStart.y;
      const axisLengthSquared = axisX * axisX + axisY * axisY;
      const deltaX = point.x - drag.startPointer.x;
      const deltaY = point.y - drag.startPointer.y;
      const axisLength = Math.sqrt(axisLengthSquared);
      // At eye level, looking straight at the rack makes the depth axis nearly invisible.
      // Use vertical drag there: down pulls the server out, up pushes it in.
      const projectedDelta = firstPersonModeRef.current === 'standing' && axisLength < 18
        ? deltaY
        : axisLength > 0 ? (deltaX * axisX + deltaY * axisY) / axisLength : 0;
      const travelPixels = Math.max(axisLength, SLIDE_TRAVEL_PIXELS);
      return THREE.MathUtils.clamp(drag.startZ + (projectedDelta / travelPixels) * SERVER_OUT_Z, 0, SERVER_OUT_Z);
    };
    const hitEndpoint = (point: PointerPoint): string | null => {
      if (!isRearEndpointVisible(camera.position.z)) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((point.x - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((point.y - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const objects = [...sceneData.endpointMap.values()].filter((object) => object.visible && object.userData.endpointActive !== false);
      const hits = raycaster.intersectObjects(objects, true);
      return endpointIdFromObject(hits[0]?.object);
    };
    const hitSpecial = (point: PointerPoint): { action: 'power' | 'crash-cart'; deviceId?: MovableDeviceId } | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((point.x - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((point.y - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const specialTargets: THREE.Object3D[] = [];
      const specialRoots = [sceneData.server, ...sceneData.movableDevices.values()];
      for (const root of specialRoots) {
        const rootZ = root.getWorldPosition(new THREE.Vector3()).z;
        const facing = camera.position.z > rootZ ? 1 : -1;
        root.traverse((node) => {
          if ((node as TargetObject).userData?.rackAction && node.userData.face === facing) specialTargets.push(node);
        });
      }
      const hits = raycaster.intersectObjects(specialTargets, true);
      const action = actionIdFromObject(hits[0]?.object);
      if (!action) return null;
      let current: THREE.Object3D | null = hits[0]?.object ?? null;
      while (current) {
        const deviceId = (current as TargetObject).userData?.deviceId;
        if (deviceId) return { action, deviceId };
        current = current.parent;
      }
      return { action };
    };
    const nearestEndpoint = (point: PointerPoint): string | null => {
      if (!isRearEndpointVisible(camera.position.z)) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      let closest: { id: string; distance: number } | null = null;
      for (const [id, object] of sceneData.endpointMap) {
        if (!object.visible || object.userData.endpointActive === false) continue;
        const endpoint = object.userData.endpoint as CablingEndpoint | undefined;
        if (!endpoint) continue;
        const world = new THREE.Vector3();
        object.getWorldPosition(world);
        const projected = screenPoint(world, camera, rect);
        const distance = Math.hypot(projected.x - point.x, projected.y - point.y);
        const axis = endpoint.deviceId === 'pdu-a' || endpoint.deviceId === 'pdu-b'
          ? new THREE.Vector3(0, endpoint.pitch, 0)
          : new THREE.Vector3(endpoint.pitch, 0, 0);
        const projectedPitch = screenPoint(world.clone().add(axis), camera, rect);
        const pitchPixels = Math.max(12, Math.min(88, Math.hypot(projectedPitch.x - projected.x, projectedPitch.y - projected.y)));
        if (snapWithinHalfPitch(distance, pitchPixels) && (!closest || distance < closest.distance)) closest = { id, distance };
      }
      return closest?.id ?? null;
    };
    const hit = (point: PointerPoint, activeTool = toolRef.current, includeServerDrops = false): string | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((point.x - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((point.y - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const targets = [...sceneData.targetMap.entries()]
        .filter(([id, object]) => object.visible && targetFacesCamera(id, camera) && id !== (includeServerDrops ? 'server:object' : '') && (!activeTool || actionForDrop(activeTool, id, activeInteractionDevice(stateRef.current)) !== null))
        .map(([, object]) => object);
      const movableTargets = [
        sceneData.targetMap.get('server:object'),
        ...MOVABLE_DEVICE_IDS.filter((deviceId) => deviceId !== 'srv-app02').map((deviceId) => sceneData.targetMap.get(`${deviceId}:object`)),
        ...FIXTURE_IDS.map((deviceId) => sceneData.targetMap.get(`${deviceId}:object`)),
      ].filter((object): object is THREE.Object3D => Boolean(object));
      const objects = activeTool || includeServerDrops
        ? targets.concat(includeServerDrops ? sceneData.serverDropTargets.children : [])
        : movableTargets;
      const chassisHit = activeTool ? chassisDistance(raycaster, sceneData.targetMap) : null;
      const hits = raycaster.intersectObjects(objects, true).filter((found) => chassisHit === null
        || !POST_TARGET.test(targetIdFromObject(found.object) ?? '') || chassisHit > found.distance + 0.3);
      return targetIdFromObject(hits[0]?.object);
    };
    const setHover = (target: string | null) => {
      if (hoverTargetRef.current === target) return;
      hoverTargetRef.current = target;
      setHoverTarget(target);
    };
    const updateGhost = (target: string | null) => {
      const ghost = sceneData.scene.getObjectByName('rack-ghost') as THREE.Group | undefined;
      if (!ghost) return;
      ghost.visible = false;
      for (const child of [...ghost.children]) {
        child.removeFromParent();
        const mesh = child as THREE.Mesh;
        mesh.geometry?.dispose();
        (mesh.material as THREE.Material).dispose();
      }
      if (!target) return;
      const liveTarget = sceneData.targetMap.get(target);
      const world = new THREE.Vector3();
      if (liveTarget) liveTarget.getWorldPosition(world);
      else {
        const point = targetCenterInches(target);
        world.set(point.x, point.y, point.z);
      }
      let geometry: THREE.BufferGeometry;
      if (target.startsWith('rail:') || target.includes(':rail:')) geometry = new THREE.BoxGeometry(0.72, 0.42, SERVER_DEPTH + 1.4);
      else if (target.startsWith('nut:') || target.includes(':nut:')) geometry = new THREE.BoxGeometry(0.62, 0.42, 0.16);
      else if (target.startsWith('ear:') || target.includes(':ear:')) geometry = new THREE.BoxGeometry(1.0, 2.8, 0.24);
      else geometry = new THREE.BoxGeometry(19.2, 3.6, SERVER_DEPTH + 0.6);
      const mesh = new THREE.Mesh(geometry, basicMaterial(COLORS.mint, { transparent: true, opacity: 0.3, depthWrite: false, depthTest: !(target.startsWith('ear:') || target.includes(':ear:')) }));
      mesh.position.copy(world);
      ghost.add(mesh);
      ghost.visible = true;
    };
    const updateFixtureGhost = (fixtureId: FixtureId, point: PointerPoint) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const candidates: Array<{ u?: number; position: THREE.Vector3 }> = fixtureId.startsWith('sw-')
        ? Array.from({ length: stateRef.current.rack.heightU }, (_, index) => index + 1)
          .filter((u) => switchSlotAllowed(stateRef.current, u))
          .map((u) => ({ u, position: fixtureRackPosition(fixtureId, u) }))
        : [{ position: fixtureRackPosition(fixtureId, 0) }];
      const nearest = candidates
        .map((candidate) => ({ ...candidate, distance: Math.hypot(screenPoint(candidate.position.clone().add(fixtureId.startsWith('pdu-') ? new THREE.Vector3(0, PDU_BODY_CENTER_Y, 0) : new THREE.Vector3()), camera, rect).x - point.x, screenPoint(candidate.position.clone().add(fixtureId.startsWith('pdu-') ? new THREE.Vector3(0, PDU_BODY_CENTER_Y, 0) : new THREE.Vector3()), camera, rect).y - point.y) }))
        .sort((a, b) => a.distance - b.distance)[0];
      const ghost = sceneData.scene.getObjectByName('rack-ghost') as THREE.Group | undefined;
      const storage = screenPoint(fixtureStagingSlot(fixtureId), camera, rect);
      const overRack = Boolean(nearest)
        && nearest.distance < Math.max(70, Math.min(rect.width, rect.height) * 0.35)
        && nearest.distance < Math.hypot(storage.x - point.x, storage.y - point.y);
      fixtureDropRef.current = overRack
        ? { fixtureId, ...(nearest.u === undefined ? {} : { u: nearest.u }) }
        : null;
      if (!ghost || !nearest) return;
      for (const child of [...ghost.children]) child.removeFromParent();
      const position = nearest.position.clone().add(fixtureId.startsWith('pdu-') ? new THREE.Vector3(0, PDU_BODY_CENTER_Y, 0) : new THREE.Vector3());
      const geometry = fixtureId.startsWith('pdu-') ? new THREE.BoxGeometry(3.2, PDU_BODY_HEIGHT, 0.7) : new THREE.BoxGeometry(18.7, 1.63, 16);
      const mesh = new THREE.Mesh(geometry, basicMaterial(COLORS.mint, { transparent: true, opacity: 0.3, depthWrite: false }));
      mesh.position.copy(position);
      ghost.add(mesh);
      ghost.visible = overRack;
    };
    const updateToolHover = (point: PointerPoint, activeTool: RackTool | null) => {
      const target = activeTool ? nearestTarget(activeTool, point, sceneData.targetMap, renderer, camera, activeInteractionDevice(stateRef.current)) ?? hit(point) : hit(point);
      const resolved = activeTool && target && actionForDrop(activeTool, target, activeInteractionDevice(stateRef.current)) ? target : null;
      setHover(resolved);
      updateGhost(resolved);
      render();
    };
    const windowMove = (event: PointerEvent) => {
      const pending = pendingToolDragRef.current;
      if (!pending || pending.pointerId !== event.pointerId) return;
      const point = pointerCoordinates(event);
      if (!pending.moved && Math.hypot(point.x - pending.start.x, point.y - pending.start.y) < TOOL_DRAG_THRESHOLD) return;
      pending.moved = true;
      setTool(pending.tool);
      updateToolHover(point, pending.tool);
    };
    const windowUp = (event: PointerEvent) => {
      const pending = pendingToolDragRef.current;
      if (!pending || pending.pointerId !== event.pointerId) return;
      pendingToolDragRef.current = null;
      if (!pending.moved) return;
      const point = pointerCoordinates(event);
      const target = hoverTargetRef.current ?? nearestTarget(pending.tool, point, sceneData.targetMap, renderer, camera, activeInteractionDevice(stateRef.current));
      const action = target ? actionForDrop(pending.tool, target, activeInteractionDevice(stateRef.current)) : null;
      if (action) {
        const candidates = action.type === 'attach_rail' ? railAttachCandidates(stateRef.current, action.side) : [];
        const selected = candidates.includes(railDeviceChoiceRef.current) ? railDeviceChoiceRef.current : candidates[0];
        actionRef.current(chooseRailAttachDevice(action, selected, candidates));
      }
      if (pending.tool === 'helper') setTool(null);
      setHover(null);
      updateGhost(null);
      suppressToolClickRef.current = true;
      window.setTimeout(() => { suppressToolClickRef.current = false; }, 0);
      render();
    };
    const beginOrbit = (event: PointerEvent) => {
      const orbit = orbitRef.current;
      orbit.active = true;
      orbit.x = event.clientX;
      orbit.y = event.clientY;
    };
    const move = (event: PointerEvent) => {
      const point = pointerCoordinates(event);
      const rect = renderer.domElement.getBoundingClientRect();
      handsPointerSideRef.current = THREE.MathUtils.clamp(((point.x - rect.left) / Math.max(rect.width, 1)) * 2 - 1, -1, 1);
      if (pointerMapRef.current.has(event.pointerId)) pointerMapRef.current.set(event.pointerId, point);
      if (pointerMapRef.current.size >= 2) {
        const points = [...pointerMapRef.current.values()];
        const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
        if (!pinchRef.current) {
          pinchRef.current = { distance, radius: firstPersonModeRef.current === 'standing' ? firstPersonRef.current.z : orbitRef.current.radius };
        }
        const pinch = pinchRef.current;
        if (firstPersonModeRef.current === 'standing') {
          const delta = distance - pinch.distance;
          firstPersonRef.current = stepFirstPerson(firstPersonRef.current, delta * 0.045, collisionBoxes());
          pinch.distance = distance;
        } else {
          orbitRef.current.radius = THREE.MathUtils.clamp(pinch.radius * (pinch.distance / Math.max(distance, 1)), 24, MAX_ORBIT_RADIUS);
        }
        updateCamera();
        return;
      }
      let drag = dragRef.current;
      if (drag?.kind === 'tool' && drag.body && drag.startPointer) {
        if (Math.hypot(point.x - drag.startPointer.x, point.y - drag.startPointer.y) < OBJECT_DRAG_THRESHOLD) return;
        drag = drag.body;
        dragRef.current = drag;
        setHover(null);
        updateGhost(null);
      }
      if (drag) {
        if (drag.kind === 'cable') {
          drag.moved = true;
          const endpoint = hitEndpoint(point) ?? nearestEndpoint(point);
          if (hoverEndpointRef.current !== endpoint) {
            hoverEndpointRef.current = endpoint;
            setHoverEndpoint(endpoint);
          }
          render();
          return;
        }
        if (drag.kind === 'fixture') {
          if (!drag.moved && Math.hypot(point.x - drag.startPointer.x, point.y - drag.startPointer.y) < OBJECT_DRAG_THRESHOLD) return;
          if (!drag.moved && fixtureOf(stateRef.current, drag.fixtureId).position !== 'held') {
            actionRef.current(drag.startedFromRack ? { type: 'remove_fixture', deviceId: drag.fixtureId } : { type: 'lift_fixture', deviceId: drag.fixtureId });
          }
          drag.moved = true;
          const group = sceneData.fixtureDevices.get(drag.fixtureId);
          if (!group) return;
          const world = projectPointerToCarryPlane(point);
          group.position.set(THREE.MathUtils.clamp(world.x, -58, 58), drag.fixtureId.startsWith('pdu-') ? THREE.MathUtils.clamp(world.y, 2, RACK_HEIGHT_U * U_HEIGHT_INCHES) - PDU_BODY_CENTER_Y : THREE.MathUtils.clamp(world.y, 2, RACK_HEIGHT_U * U_HEIGHT_INCHES), world.z);
          group.userData.heldPosition = group.position.clone();
          updateCablingScene(sceneData, stateRef.current, variant);
          updateFixtureGhost(drag.fixtureId, point);
          render();
          return;
        }
        if (drag.kind === 'object') {
          if (!drag.moved && Math.hypot(point.x - drag.startPointer.x, point.y - drag.startPointer.y) < OBJECT_DRAG_THRESHOLD) return;
          if (!drag.moved && drag.startedFromTable) actionRef.current({ type: 'lift_server', deviceId: drag.deviceId });
          drag.moved = true;
          const group = drag.deviceId === 'srv-app02' ? sceneData.server : sceneData.movableDevices.get(drag.deviceId);
          if (!group) return;
          if (drag.mode === 'carry') {
            const world = projectPointerToCarryPlane(point);
            group.position.set(THREE.MathUtils.clamp(world.x, -44, 44), THREE.MathUtils.clamp(world.y, 2, RACK_HEIGHT_U * U_HEIGHT_INCHES), world.z);
            group.userData.heldPosition = group.position.clone();
            updateCablingScene(sceneData, stateRef.current, variant);
            placeHelper(sceneData.helper, group.position, true);
          } else {
            group.position.z = slideZFromPointer(drag, point);
            updateCablingScene(sceneData, stateRef.current, variant);
            placeHelper(sceneData.helper, group.position, true);
          }
          render();
        } else {
          updateToolHover(point, drag.tool);
        }
        return;
      }
      if (orbitRef.current.active) {
        if (firstPersonModeRef.current === 'standing') {
          firstPersonRef.current = lookFirstPerson(firstPersonRef.current, event.clientX - orbitRef.current.x, event.clientY - orbitRef.current.y);
          orbitRef.current.x = event.clientX;
          orbitRef.current.y = event.clientY;
        } else {
          const orbit = orbitRef.current;
          orbit.theta -= (event.clientX - orbit.x) * 0.008;
          if (orbit.targetZ !== 0) orbit.targetZ = RACK_FRONT_Z * Math.cos(orbit.theta);
          orbit.phi = THREE.MathUtils.clamp(orbit.phi + (event.clientY - orbit.y) * 0.006, 0.78, 1.48);
          orbit.x = event.clientX;
          orbit.y = event.clientY;
        }
        updateCamera();
        return;
      }
      if (toolRef.current) updateToolHover(point, toolRef.current);
      else if (!cableDragRef.current) {
        const endpoint = hitEndpoint(point) ?? nearestEndpoint(point);
        if (hoverEndpointRef.current !== endpoint) {
          hoverEndpointRef.current = endpoint;
          setHoverEndpoint(endpoint);
        }
      }
    };
    // What a drag starting on this body would move, if the device is free to move at all.
    const deviceDragFor = (rawTarget: string | null, point: PointerPoint, pointerId: number): DeviceDrag | null => {
      const fixtureId = FIXTURE_IDS.find((id) => rawTarget === `${id}:object`);
      if (fixtureId) {
        const mount = fixtureOf(stateRef.current, fixtureId);
        if (mount.position === 'in' && Object.values(mount.screws).some(Boolean)) return null;
        return { kind: 'fixture', fixtureId, pointerId, moved: false, startedFromRack: mount.position === 'in', startPointer: point };
      }
      const deviceId = rawTarget === 'server:object' || rawTarget === 'server:cart'
        ? 'srv-app02'
        : MOVABLE_DEVICE_IDS.find((id) => rawTarget === `${id}:object`);
      if (!deviceId) return null;
      const position = mountOfAny(stateRef.current, deviceId).position;
      const startedFromTable = position === 'cart';
      const group = deviceId === 'srv-app02' ? sceneData.server : sceneData.movableDevices.get(deviceId);
      return { kind: 'object', target: rawTarget!, deviceId, pointerId, moved: false, startedFromTable, mode: startedFromTable || position === 'held' ? 'carry' : 'slide', startPointer: point, startZ: group?.position.z ?? 0 };
    };
    // Buttons on the server act on release, so grabbing the chassis there still drags it.
    let press: { special: 'power' | 'crash-cart'; deviceId?: MovableDeviceId; pointerId: number; x: number; y: number } | null = null;
    const down = (event: PointerEvent) => {
      pointerMapRef.current.set(event.pointerId, pointerCoordinates(event));
      if (pointerMapRef.current.size >= 2) {
        pinchRef.current = null;
        orbitRef.current.active = false;
        return;
      }
      const point = pointerCoordinates(event);
      const activeTool = toolRef.current;
      const toolTarget = activeTool
        ? nearestTarget(activeTool, point, sceneData.targetMap, renderer, camera, activeInteractionDevice(stateRef.current)) ?? hit(point, activeTool, false)
        : null;
      const usableTool = usableRackTool(activeTool, toolTarget, activeInteractionDevice(stateRef.current));
      const bodyTarget = !usableTool ? hit(point, null, false) : null;
      const bodyFixtureMatch = bodyTarget?.match(/^(sw-core|sw-mgmt|pdu-a|pdu-b):object$/);
      if (bodyFixtureMatch) {
        const fixtureId = bodyFixtureMatch[1] as FixtureId;
        const mount = fixtureOf(stateRef.current, fixtureId);
        const screwsFastened = Object.values(mount.screws).some(Boolean);
        if (mount.position !== 'in' || !screwsFastened) {
          dragRef.current = { kind: 'fixture', fixtureId, pointerId: event.pointerId, moved: false, startedFromRack: mount.position === 'in', startPointer: point };
          renderer.domElement.setPointerCapture?.(event.pointerId);
          return;
        }
      }
      const endpointHit = !usableTool ? hitEndpoint(point) ?? nearestEndpoint(point) : null;
      if (endpointHit) {
        endpointTapRef.current(endpointHit);
        pulseHands();
        dragRef.current = { kind: 'cable', endpointId: endpointHit, pointerId: event.pointerId, moved: false };
        cableDragRef.current = { endpointId: endpointHit, pointerId: event.pointerId };
        setCableInHand(endpointHit);
        hoverEndpointRef.current = endpointHit;
        setHoverEndpoint(endpointHit);
        renderer.domElement.setPointerCapture?.(event.pointerId);
        render();
        return;
      }
      const special = usableTool ? null : hitSpecial(point);
      if (usableTool || special || bodyTarget) pulseHands();
      press = special ? { special: special.action, deviceId: special.deviceId, pointerId: event.pointerId, x: event.clientX, y: event.clientY } : null;
      const rawTarget = hit(point, usableTool, false);
      const target = usableTool ? toolTarget : rawTarget;
      const targetMatch = rawTarget?.match(/^(srv-fs01|srv-db01|ups-01|srv-bak01|srv-app03|srv-web01|srv-web02):object$/);
      const fixtureMatch = rawTarget?.match(/^(sw-core|sw-mgmt|pdu-a|pdu-b):object$/);
      const deviceId = (targetMatch?.[1] as SceneDeviceId | undefined) ?? (rawTarget === 'server:object' || rawTarget === 'server:cart' ? 'srv-app02' : undefined);
      const fixtureId = fixtureMatch?.[1] as FixtureId | undefined;
      if (!usableTool && fixtureId) {
        const mount = fixtureOf(stateRef.current, fixtureId);
        const screwsFastened = Object.values(mount.screws).some(Boolean);
        const canGrab = mount.position !== 'in' || !screwsFastened;
        if (canGrab) {
          dragRef.current = { kind: 'fixture', fixtureId, pointerId: event.pointerId, moved: false, startedFromRack: mount.position === 'in', startPointer: point };
          renderer.domElement.setPointerCapture?.(event.pointerId);
          return;
        }
      }
      if (!usableTool && deviceId) {
        const mount = mountOfAny(stateRef.current, deviceId);
        if (mount.position === 'cart' || mount.position === 'held' || mount.position === 'rails-out' || mount.position === 'rails-in') {
          const startedFromTable = mount.position === 'cart';
          const mode = startedFromTable || mount.position === 'held' ? 'carry' : 'slide';
          const group = deviceId === 'srv-app02' ? sceneData.server : sceneData.movableDevices.get(deviceId);
          dragRef.current = { kind: 'object', target: rawTarget!, deviceId, pointerId: event.pointerId, moved: false, startedFromTable, mode, startPointer: point, startZ: group?.position.z ?? 0 };
          renderer.domElement.setPointerCapture?.(event.pointerId);
          return;
        }
      }
      if (usableTool && target) {
        const body = usableTool === 'server' ? null : deviceDragFor(hit(point, null, false), point, event.pointerId);
        dragRef.current = { kind: 'tool', tool: usableTool, pointerId: event.pointerId, moved: false, ...(body ? { body, startPointer: point } : {}) };
        setHover(target);
        updateGhost(target);
        renderer.domElement.setPointerCapture?.(event.pointerId);
        return;
      }
      beginOrbit(event);
      renderer.domElement.setPointerCapture?.(event.pointerId);
    };
    const finishDrag = (event: PointerEvent) => {
      pointerMapRef.current.delete(event.pointerId);
      if (pointerMapRef.current.size < 2) pinchRef.current = null;
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const point = pointerCoordinates(event);
      const currentState = stateRef.current;
      dragRef.current = null;
      renderer.domElement.releasePointerCapture?.(event.pointerId);
      if (drag.kind === 'cable') {
        const target = hitEndpoint(point) ?? nearestEndpoint(point);
        if (drag.moved && target && target !== drag.endpointId) endpointTapRef.current(target);
        cableDragRef.current = null;
        setCableInHand(null);
        hoverEndpointRef.current = null;
        setHoverEndpoint(null);
        render();
        return;
      }
      if (drag.kind === 'fixture') {
        const drop = fixtureDropRef.current;
        const group = sceneData.fixtureDevices.get(drag.fixtureId);
        if (drag.moved && drop && group) {
          actionRef.current({ type: 'mount_fixture', deviceId: drag.fixtureId, ...(drop.u === undefined ? {} : { u: drop.u }) });
        } else if (drag.moved && group) {
          actionRef.current({ type: 'shelve_fixture', deviceId: drag.fixtureId });
        }
        if (group) delete group.userData.heldPosition;
        fixtureDropRef.current = null;
        const ghost = sceneData.scene.getObjectByName('rack-ghost') as THREE.Group | undefined;
        if (ghost) ghost.visible = false;
      } else if (drag.kind === 'tool') {
        const target = hoverTargetRef.current ?? nearestTarget(drag.tool, point, sceneData.targetMap, renderer, camera, activeInteractionDevice(currentState));
        const action = target ? actionForDrop(drag.tool, target, activeInteractionDevice(currentState)) : null;
        if (action) {
          const candidates = action.type === 'attach_rail' ? railAttachCandidates(currentState, action.side) : [];
          const selected = candidates.includes(railDeviceChoiceRef.current) ? railDeviceChoiceRef.current : candidates[0];
          actionRef.current(chooseRailAttachDevice(action, selected, candidates));
        }
        if (drag.tool === 'helper') setTool(null);
      } else {
        const mount = mountOfAny(currentState, drag.deviceId);
        const group = drag.deviceId === 'srv-app02' ? sceneData.server : sceneData.movableDevices.get(drag.deviceId);
        const railU = mount.rails.left ?? mount.rails.right ?? DEVICE_START_US[drag.deviceId];
        const centerY = serverCenterY(railU);
        const rect = renderer.domElement.getBoundingClientRect();
        const isCarry = drag.startedFromTable || mount.position === 'held';
        if (isCarry) {
          const railDistances = [
            screenPoint(new THREE.Vector3(0, centerY, 0), camera, rect),
            screenPoint(new THREE.Vector3(0, centerY, RACK_FRONT_Z), camera, rect),
            screenPoint(new THREE.Vector3(0, centerY, SERVER_OUT_Z), camera, rect),
          ].map((anchor) => Math.hypot(point.x - anchor.x, point.y - anchor.y));
          const anchors: Array<{ target: 'cart' | 'rails'; distance: number }> = [{ target: 'rails', distance: Math.min(...railDistances) }];
          if (mount.position === 'held') {
            const tableTarget = drag.deviceId === 'srv-app02'
              ? sceneData.targetMap.get('server:cart')
              : sceneData.targetMap.get(`${drag.deviceId}:table`);
            const tableWorld = tableTarget?.getWorldPosition(new THREE.Vector3()) ?? (drag.deviceId === 'srv-app02'
              ? CART_POSITION.clone()
              : newServerIds.includes(drag.deviceId as NewServerId) ? deliverySlot(drag.deviceId as NewServerId) : stagingSlot(drag.deviceId as Exclude<MovableDeviceId, 'srv-app02'>));
            const tableScreen = screenPoint(tableWorld, camera, rect);
            anchors.push({ target: 'cart', distance: Math.hypot(point.x - tableScreen.x, point.y - tableScreen.y) });
          }
          const dropRadius = Math.max(42, Math.min(rect.width, rect.height) * 0.13);
          const nearest = anchors.reduce((best, candidate) => candidate.distance < best.distance ? candidate : best);
          if (drag.moved && nearest.distance <= dropRadius) {
            const action = nearestServerDropAction(anchors);
            if (action) {
              if (action.type === 'return_server') actionRef.current({ type: 'return_server', ...(drag.deviceId === 'srv-app02' ? {} : { deviceId: drag.deviceId }) });
              else actionRef.current({ type: 'seat_server', ...(drag.deviceId === 'srv-app02' ? {} : { deviceId: drag.deviceId }) });
            }
          }
        } else if (group) {
          const to = group.position.z > SERVER_OUT_Z / 2 ? 'out' : 'in';
          if ((mount.position === 'rails-out' && to === 'in') || (mount.position === 'rails-in' && to === 'out')) actionRef.current({ type: 'slide_server', to, deviceId: drag.deviceId });
        }
        if (group) delete group.userData.heldPosition;
      }
      reconcileScene(sceneData, stateRef.current, toolRef.current, variant);
      setHover(null);
      updateGhost(null);
      render();
    };
    const up = (event: PointerEvent) => {
      pointerMapRef.current.delete(event.pointerId);
      if (pointerMapRef.current.size < 2) pinchRef.current = null;
      if (press && press.pointerId === event.pointerId) {
        if (event.type === 'pointerup' && Math.hypot(event.clientX - press.x, event.clientY - press.y) < OBJECT_DRAG_THRESHOLD) {
          if (press.special === 'power') powerRef.current(press.deviceId); else crashCartRef.current();
        }
        press = null;
      }
      if (dragRef.current) finishDrag(event);
      orbitRef.current.active = false;
      render();
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      if (firstPersonModeRef.current === 'standing') {
        firstPersonRef.current = stepFirstPerson(firstPersonRef.current, -event.deltaY * 0.055, collisionBoxes());
      } else {
        orbitRef.current.radius = THREE.MathUtils.clamp(orbitRef.current.radius + event.deltaY * 0.045, 24, MAX_ORBIT_RADIUS);
      }
      updateCamera();
    };
    const movementKey = (key: string): string | null => {
      const normalized = key.toLowerCase();
      return normalized === 'w' || normalized === 'arrowup' ? 'forward'
        : normalized === 's' || normalized === 'arrowdown' ? 'back'
          : normalized === 'a' || normalized === 'arrowleft' ? 'left'
            : normalized === 'd' || normalized === 'arrowright' ? 'right' : null;
    };
    const stopMovement = () => {
      heldKeysRef.current.clear();
      if (movementFrameRef.current !== null) cancelAnimationFrame(movementFrameRef.current);
      movementFrameRef.current = null;
      movementLastTimeRef.current = null;
    };
    const movementFrame = (now: number) => {
      if (firstPersonModeRef.current !== 'standing' || heldKeysRef.current.size === 0) {
        movementFrameRef.current = null;
        movementLastTimeRef.current = null;
        return;
      }
      const previous = movementLastTimeRef.current ?? now;
      const deltaSeconds = Math.min(0.08, Math.max(0, (now - previous) / 1000));
      movementLastTimeRef.current = now;
      const input = {
        forward: (heldKeysRef.current.has('w') ? 1 : 0) + (heldKeysRef.current.has('s') ? -1 : 0),
        strafe: (heldKeysRef.current.has('d') ? 1 : 0) + (heldKeysRef.current.has('a') ? -1 : 0),
      };
      firstPersonRef.current = moveFirstPerson(firstPersonRef.current, input, deltaSeconds, collisionBoxes());
      updateCamera();
      movementFrameRef.current = requestAnimationFrame(movementFrame);
    };
    const startMovement = () => {
      if (movementFrameRef.current === null) {
        movementLastTimeRef.current = null;
        movementFrameRef.current = requestAnimationFrame(movementFrame);
      }
    };
    const onResize = () => resize();
    const hostResizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize);
    const dialogObserver = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => {
      const open = Boolean(document.querySelector('[role="dialog"]'));
      if (open === dialogWasOpen) return;
      dialogWasOpen = open;
      render();
    });
    let dialogWasOpen = false;
    if (dialogObserver && typeof document !== 'undefined') dialogObserver.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['role', 'class', 'aria-hidden'] });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (guideOpenRef.current) { setGuideOpen(false); return; }
        if (cableDragRef.current) {
          cableDragRef.current = null;
          dragRef.current = null;
          setCableInHand(null);
          setHoverEndpoint(null);
          hoverEndpointRef.current = null;
          onClearEndpointSelection();
          render();
          return;
        }
        escapeRef.current?.();
        return;
      }
      const direction = movementKey(event.key);
      if (!direction || firstPersonModeRef.current !== 'standing') return;
      const dialogOpen = guideOpenRef.current || Boolean(document.querySelector('[role="dialog"]'));
      if (isFirstPersonEditableTarget(event.target, dialogOpen) || isFirstPersonEditableTarget(document.activeElement, dialogOpen)) return;
      const rawKey = event.key.toLowerCase();
      const key = rawKey === 'arrowup' ? 'w' : rawKey === 'arrowdown' ? 's' : rawKey === 'arrowleft' ? 'a' : rawKey === 'arrowright' ? 'd' : rawKey;
      heldKeysRef.current.add(key);
      event.preventDefault();
      startMovement();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const rawKey = event.key.toLowerCase();
      const key = rawKey === 'arrowup' ? 'w' : rawKey === 'arrowdown' ? 's' : rawKey === 'arrowleft' ? 'a' : rawKey === 'arrowright' ? 'd' : rawKey;
      if (!heldKeysRef.current.has(key)) return;
      heldKeysRef.current.delete(key);
      if (heldKeysRef.current.size === 0) stopMovement();
    };
    const onWindowBlur = () => stopMovement();
    renderer.domElement.addEventListener('pointermove', move);
    renderer.domElement.addEventListener('pointerdown', down);
    renderer.domElement.addEventListener('pointerup', up);
    renderer.domElement.addEventListener('pointercancel', up);
    renderer.domElement.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('resize', onResize);
    hostResizeObserver?.observe(host);
    window.addEventListener('pointermove', windowMove);
    window.addEventListener('pointerup', windowUp);
    window.addEventListener('pointercancel', windowUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    updateCamera();
    resize();

    const ghost = new THREE.Group();
    ghost.name = 'rack-ghost';
    ghost.visible = false;
    sceneData.scene.add(ghost);

    if (import.meta.env.DEV) {
      const objectIsVisible = (object: THREE.Object3D): boolean => {
        let current: THREE.Object3D | null = object;
        while (current) {
          if (!current.visible) return false;
          current = current.parent;
        }
        return true;
      };
      const audit = () => {
        const canvasRect = renderer.domElement.getBoundingClientRect();
        const endpoints = allCablingEndpoints(DEVICE_START_US['srv-app02'], {}, {}, hasFourServers(variant), features.cleanEndpointNames);
        const byId = new Map(endpoints.map((endpoint) => [endpoint.id, endpoint]));
        const endpointRects = new Map<string, ScreenRect>();
        const endpointHitRects = new Map<string, ScreenRect>();
        for (const endpoint of endpoints) {
          const object = sceneData.endpointMap.get(endpoint.id);
          if (!object) continue;
          const area = endpointHitArea(endpoint);
          const hitArea = endpointHitArea(endpoint);
          const socketHalfWidth = hitArea.halfWidth * 0.825;
          const socketHalfHeight = hitArea.halfHeight * 0.825;
          endpointRects.set(endpoint.id, projectedRect(object, socketHalfWidth, socketHalfHeight, camera, canvasRect));
          endpointHitRects.set(endpoint.id, projectedRect(object, area.halfWidth, area.halfHeight, camera, canvasRect));
        }

        let noCableSocketCrossing = true;
        const cableSocketFailures: string[] = [];
        for (const cable of Object.values(stateRef.current.cables) as Array<{ id: string; endpointId: string; connectedTo?: string }>) {
          if (!cable.connectedTo) continue;
          const first = byId.get(cable.endpointId);
          const second = byId.get(cable.connectedTo);
          if (!first || !second) continue;
          const focusDeviceId = sceneData.scene.userData.focusDeviceId as string | null | undefined;
          if (focusDeviceId && first.deviceId !== focusDeviceId && second.deviceId !== focusDeviceId) continue;
          const firstWorld = endpointWorldPositionForScene(first, sceneData.server, sceneData.movableDevices, sceneData.fixtureDevices);
          const secondWorld = endpointWorldPositionForScene(second, sceneData.server, sceneData.movableDevices, sceneData.fixtureDevices);
          const points = cableRoutePointsForEndpoints(first, second, firstWorld, secondWorld);
          const projected = points.map((point) => screenPoint(new THREE.Vector3(point.x, point.y, point.z), camera, canvasRect));
          for (let index = 0; index < projected.length - 1; index += 1) {
            for (const endpoint of endpoints) {
              if (endpoint.id === first.id || endpoint.id === second.id) continue;
              const socketObject = sceneData.endpointMap.get(endpoint.id);
              const socket = socketObject && objectIsVisible(socketObject) ? endpointRects.get(endpoint.id) : undefined;
              if (socket && segmentIntersectsScreenRect(projected[index], projected[index + 1], socket)) {
                noCableSocketCrossing = false;
                if (cableSocketFailures.length < 12) cableSocketFailures.push(`${cable.id}(${first.id}->${second.id})[${index}]->${endpoint.id}`);
              }
            }
          }
        }

        const labels: Array<{ object: THREE.Object3D; rect: ScreenRect; number: boolean }> = [];
        for (const endpoint of endpoints) {
          const object = sceneData.endpointMap.get(endpoint.id);
          const label = object?.getObjectByName('endpoint-label');
          if (label && label.visible && objectIsVisible(label)) labels.push({ object: label, rect: projectedRect(label, label.scale.x / 2, label.scale.y / 2, camera, canvasRect), number: endpoint.deviceId.startsWith('pdu-') });
        }
        sceneData.scene.traverse((node) => {
          if (!node.name.includes('-rear-port-label-') || node.type !== 'Sprite' || !objectIsVisible(node)) return;
          const sprite = node as THREE.Sprite;
          labels.push({ object: sprite, rect: projectedRect(sprite, sprite.scale.x / 2, sprite.scale.y / 2, camera, canvasRect), number: true });
        });
        sceneData.cablingGroup.children.filter((child) => child.name.startsWith('cable-label:') && objectIsVisible(child)).forEach((label) => {
          labels.push({ object: label, rect: projectedRect(label, (label as THREE.Sprite).scale.x / 2, (label as THREE.Sprite).scale.y / 2, camera, canvasRect), number: false });
        });
        const visibleSocketRects = [...endpointRects.entries()]
          .filter(([id]) => objectIsVisible(sceneData.endpointMap.get(id)!))
          .map(([, rectangle]) => rectangle);
        let noLabelOverlap = true;
        for (let firstIndex = 0; firstIndex < labels.length; firstIndex += 1) {
          for (let secondIndex = firstIndex + 1; secondIndex < labels.length; secondIndex += 1) {
            if (rectanglesOverlap(labels[firstIndex].rect, labels[secondIndex].rect)) noLabelOverlap = false;
          }
          for (const socket of visibleSocketRects) if (rectanglesOverlap(labels[firstIndex].rect, socket)) noLabelOverlap = false;
        }

        const numberLabels = labels.filter((label) => label.number);
        const numbersReadable = numberLabels.length === 0 || numberLabels.every(({ object, rect }) => {
          const aspect = object.userData.textAspect as number | undefined;
          const renderedAspect = object.scale.x / Math.max(object.scale.y, 0.001);
          return rect.bottom - rect.top >= 12 && (!aspect || Math.abs(renderedAspect - aspect) < 0.02);
        });
        const hitRects = [...endpointHitRects.entries()].filter(([id]) => objectIsVisible(sceneData.endpointMap.get(id)!));
        const hitRectsSeparated = hitRects.every(([, first], firstIndex) => hitRects.slice(firstIndex + 1).every(([, second]) => !rectanglesOverlap(first, second)));
        const narrow = canvasRect.width <= 600;
        const hitTargetsLargeEnough = !narrow || hitRects.every(([, rectangle]) => rectangle.right - rectangle.left >= 44 && rectangle.bottom - rectangle.top >= 44);
        const focusedDevice = sceneData.scene.userData.focusDeviceId as string | null | undefined;
        const whitelist = !focusedDevice || sceneData.scene.children.every((child) => child instanceof THREE.Light || child.name === 'rack-cabling' || child.name === 'rack-camera' || child.name === `device:${focusedDevice}` || !child.visible);
        const focusedEndpoints = focusedDevice ? endpoints.filter((endpoint) => endpoint.deviceId === focusedDevice) : [];
        const socketsReachable = focusedEndpoints.every((endpoint) => {
          const rectangle = endpointHitRects.get(endpoint.id);
          return rectangle ? rectInsideCanvas(rectangle, canvasRect) || (narrow && Boolean(sceneData.scene.userData.focusView)) : false;
        });
        const result = {
          view: sceneData.scene.userData.focusView ?? 'none',
          a: noCableSocketCrossing,
          b: noLabelOverlap,
          c: numbersReadable,
          d: hitRectsSeparated && hitTargetsLargeEnough,
          e: whitelist,
          f: socketsReachable,
        };
        console.table([Object.fromEntries(Object.entries(result).map(([key, value]) => [key, typeof value === 'boolean' ? (value ? 'PASS' : 'FAIL') : value]))]);
        return result;
      };
      window.__rack3d = {
        targets: () => [...sceneData.targetMap.keys(), ...sceneData.endpointMap.keys()],
        screenPos: (id: string) => {
          const object = sceneData.targetMap.get(id) ?? sceneData.endpointMap.get(id);
          if (!object) return null;
          const vector = new THREE.Vector3();
          object.getWorldPosition(vector);
          vector.project(camera);
          const rect = renderer.domElement.getBoundingClientRect();
          return { x: rect.left + ((vector.x + 1) / 2) * rect.width, y: rect.top + ((-vector.y + 1) / 2) * rect.height };
        },
        audit: audit as () => Record<string, string | boolean>,
      };
    }
    return () => {
      renderer.domElement.removeEventListener('pointermove', move);
      renderer.domElement.removeEventListener('pointerdown', down);
      renderer.domElement.removeEventListener('pointerup', up);
      renderer.domElement.removeEventListener('pointercancel', up);
      renderer.domElement.removeEventListener('wheel', wheel);
      window.removeEventListener('resize', onResize);
      hostResizeObserver?.disconnect();
      dialogObserver?.disconnect();
      window.removeEventListener('pointermove', windowMove);
      window.removeEventListener('pointerup', windowUp);
      window.removeEventListener('pointercancel', windowUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      stopMovement();
      if (handsReachFrameRef.current !== null) cancelAnimationFrame(handsReachFrameRef.current);
      handsReachFrameRef.current = null;
      handsReachStartRef.current = null;
      sceneData.scene.traverse((node) => {
        const mesh = node as THREE.Mesh;
        mesh.geometry?.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        materials.forEach((item) => item?.dispose());
      });
      if (serverAnimationRef.current !== null) cancelAnimationFrame(serverAnimationRef.current);
      serverAnimationRef.current = null;
      renderer.dispose();
      renderer.domElement.remove();
      rendererRef.current = null;
      sceneDataRef.current = null;
      renderRef.current = () => undefined;
      updateCameraRef.current = () => undefined;
      if (import.meta.env.DEV) delete window.__rack3d;
    };
  }, []);

  useEffect(() => {
    const sceneData = sceneDataRef.current;
    if (!sceneData) return;
    if (serverAnimationRef.current !== null) cancelAnimationFrame(serverAnimationRef.current);
    const from = sceneData.server.position.clone();
    const previousShelfVisible = Boolean(sceneData.scene.userData.stagingShelfVisible);
    const draggingServer = dragRef.current?.kind === 'object' || dragRef.current?.kind === 'fixture';
    const strips = (['pdu-a', 'pdu-b'] as const).filter((deviceId) => fixtureOf(state, deviceId).position !== 'in').join();
    const stripsLeft = strips.length > ((sceneData.scene.userData.strips as string | undefined) ?? strips).length;
    sceneData.scene.userData.strips = strips;
    reconcileScene(sceneData, state, toolRef.current, variant);
    // Equipment that has just moved leaves its close view empty: step back to the rear.
    if (focusedDeviceMoved(sceneData.scene.userData.focusDeviceId as string | null | undefined, previousStateRef.current, state)) {
      applyFocusVisibility(sceneData, null);
      reconcileScene(sceneData, state, toolRef.current, variant);
      fitCameraRef.current(Math.PI - 0.24, 1.28, RACK_CENTER_Y);
      updateCameraRef.current();
    }
    previousStateRef.current = state;
    const pulledOut = MOVABLE_DEVICE_IDS.filter((deviceId) => mountOfAny(state, deviceId).position === 'rails-out');
    const previouslyOut = (sceneData.scene.userData.pulledOut as MovableDeviceId[] | undefined) ?? pulledOut;
    sceneData.scene.userData.pulledOut = pulledOut;
    const camera = cameraRef.current;
    const leftTheFrame = Boolean(camera) && pulledOut.some((deviceId) => {
      if (previouslyOut.includes(deviceId)) return false;
      const rails = mountOfAny(state, deviceId).rails;
      const front = new THREE.Vector3(0, serverCenterY(rails.left ?? rails.right ?? DEVICE_START_US[deviceId]), SERVER_OUT_Z + SERVER_DEPTH / 2).project(camera!);
      return Math.abs(front.x) > 0.95 || Math.abs(front.y) > 0.95;
    });
    if (leftTheFrame || stripsLeft || previousShelfVisible !== Boolean(sceneData.scene.userData.stagingShelfVisible)) sceneData.scene.userData.needsFit = true;
    if (sceneData.scene.userData.needsFit && !draggingServer && !sceneData.scene.userData.focusView && firstPersonModeRef.current === 'orbit') {
      sceneData.scene.userData.needsFit = false;
      fitCameraRef.current(orbitRef.current.theta, orbitRef.current.phi, orbitRef.current.targetY - orbitRef.current.fitShift);
    }
    if (firstPersonModeRef.current === 'standing') updateCameraRef.current();
    const to = sceneData.server.position.clone();
    if (draggingServer) {
      renderRef.current();
      return;
    }
    const distance = from.distanceTo(to);
    if (distance > 0.02) {
      const startedAt = performance.now();
      sceneData.server.position.copy(from);
      const animate = (now: number) => {
        const progress = Math.min(1, (now - startedAt) / 260);
        const eased = 1 - ((1 - progress) ** 3);
        sceneData.server.position.lerpVectors(from, to, eased);
        renderRef.current();
        if (progress < 1) serverAnimationRef.current = requestAnimationFrame(animate);
        else serverAnimationRef.current = null;
      };
      serverAnimationRef.current = requestAnimationFrame(animate);
    }
    renderRef.current();
  }, [state]);

  useEffect(() => {
    const sceneData = sceneDataRef.current;
    if (!sceneData) return;
    reconcileTargetVisibility(sceneData, stateRef.current, tool);
    const view = sceneData.scene.userData.focusView as FocusView | null | undefined;
    const host = hostRef.current;
    const narrow = Boolean(host) && host!.clientWidth / Math.max(host!.clientHeight, 1) < 0.9;
    if (narrow && (view === 'sw-core' || view === 'sw-mgmt' || view === 'pdu-a' || view === 'pdu-b')) focusCameraRef.current(view);
    renderRef.current();
  }, [tool]);

  useEffect(() => {
    const sceneData = sceneDataRef.current;
    if (!sceneData) return;
    const ghost = sceneData.scene.getObjectByName('rack-ghost') as THREE.Mesh | undefined;
    if (ghost) ghost.visible = Boolean(hoverTarget);
    renderRef.current();
  }, [hoverTarget]);

  const setCamera = (name: ViewName) => {
    // There is nothing to look at up close while a switch or PDU is out of the rack.
    if (FIXTURE_IDS.some((deviceId) => deviceId === name && fixtureOf(state, deviceId).position !== 'in')) name = 'rear';
    setActiveView(name);
    if (firstPersonModeRef.current === 'standing') {
      const sceneData = sceneDataRef.current;
      if (sceneData?.scene.userData.focusView) {
        applyFocusVisibility(sceneData, null);
        reconcileScene(sceneData, state, toolRef.current, variant);
      }
      firstPersonRef.current = firstPersonPreset(name === 'selected-server-rear' ? 'rear' : name as FirstPersonPreset, firstPersonRef.current, serverCenterY(14));
      hoverTargetRef.current = null;
      setHoverTarget(null);
      updateCameraRef.current();
      return;
    }
    const orbit = orbitRef.current;
    const focusViews: FocusView[] = ['pdu-a', 'pdu-b', 'sw-mgmt', 'sw-core', 'server-rear', 'fs01-rear', 'db01-rear', 'selected-server-rear'];
    if (focusViews.includes(name as FocusView)) {
      focusCameraRef.current(name as FocusView);
      hoverTargetRef.current = null;
      setHoverTarget(null);
      return;
    }
    const sceneData = sceneDataRef.current;
    if (sceneData?.scene.userData.focusDeviceId) {
      applyFocusVisibility(sceneData, null);
      // Focus mode switched every drop target off; bring back the ones the current step needs.
      reconcileScene(sceneData, state, toolRef.current, variant);
    }
    if (name === 'close') {
      // Work at arm's length from the face the learner is on: look at that face, not at the middle of a 28 in deep rack.
      const rear = Boolean(cameraRef.current && cameraRef.current.position.z < 0);
      const aspect = hostRef.current ? hostRef.current.clientWidth / Math.max(hostRef.current.clientHeight, 1) : 1;
      orbit.theta = rear ? Math.PI - 0.18 : 0.18;
      // The overview may have been centred between the rack and the cart or shelf.
      orbit.targetX = 0;
      orbit.targetY = serverCenterY(14);
      orbit.fitShift = 0;
      orbit.phi = 1.22;
      orbit.targetZ = rear ? -RACK_FRONT_Z : RACK_FRONT_Z;
      // Both posts and their U numbers (about 12 units either side of centre) stay inside a narrow canvas.
      orbit.radius = Math.max(28, 12 / (Math.tan(THREE.MathUtils.degToRad(39 / 2)) * aspect));
    } else {
      const theta = name === 'rear' ? Math.PI - 0.24 : name === 'side' ? Math.PI / 2 : name === 'front' || (hostRef.current && hostRef.current.clientWidth < hostRef.current.clientHeight) ? 0.24 : 0.55;
      fitCameraRef.current(theta, 1.28, RACK_CENTER_Y);
      if (features.opensAtRear && name === 'rear') frameNetworkArea(orbit, cameraRef.current?.aspect ?? 1);
    }
    hoverTargetRef.current = null;
    setHoverTarget(null);
    updateCameraRef.current();
  };
  const toggleFirstPersonMode = () => {
    const next: FirstPersonMode = firstPersonModeRef.current === 'standing' ? 'orbit' : 'standing';
    firstPersonModeRef.current = next;
    const sceneData = sceneDataRef.current;
    if (sceneData?.scene.userData.focusView) {
      applyFocusVisibility(sceneData, null);
      reconcileScene(sceneData, state, toolRef.current, variant);
    }
    viewModeChosenRef.current = true;
    // In lesson F the work is behind the rack, so that is where the learner stands first.
    if (features.opensAtRear && next === 'standing') firstPersonRef.current = firstPersonPreset('rear', firstPersonRef.current, serverCenterY(14));
    setFirstPersonMode(next);
    if (next === 'orbit') fitCameraRef.current(orbitRef.current.theta, orbitRef.current.phi, orbitRef.current.targetY - orbitRef.current.fitShift, true);
    updateCameraRef.current();
  };
  const beginToolPointerDrag = (next: RackTool, pointerId: number, event: { clientX: number; clientY: number }) => {
    pendingToolDragRef.current = { tool: next, pointerId, moved: false, start: { x: event.clientX, y: event.clientY } };
  };
  const selectTool = (next: RackTool) => {
    if (suppressToolClickRef.current) return;
    setTool((current) => current === next ? null : next);
  };
  const panFocus = (axis: 'x' | 'y', delta: number) => {
    const sceneData = sceneDataRef.current;
    if (firstPersonModeRef.current === 'standing') {
      const current = firstPersonRef.current;
      firstPersonRef.current = axis === 'y'
        ? { ...current, eyeY: THREE.MathUtils.clamp(current.eyeY + delta * 4, FIRST_PERSON_MIN_EYE_Y, FIRST_PERSON_MAX_EYE_Y) }
        : moveFirstPerson(current, { strafe: delta / 18 }, 1, defaultCollisionBoxes({ includeCart: true, includeShelf: Boolean(sceneData?.scene.userData.stagingShelfVisible) }), 18);
      updateCameraRef.current();
      return;
    }
    const focus = sceneData?.scene.userData.focusView as FocusView | null | undefined;
    if (axis === 'y') {
      if (focus === 'pdu-a' || focus === 'pdu-b') orbitRef.current.targetY = THREE.MathUtils.clamp(orbitRef.current.targetY + delta, PDU_FIRST_OUTLET_Y, PDU_TITLE_Y);
      else orbitRef.current.targetY = THREE.MathUtils.clamp(orbitRef.current.targetY + delta, 0, RACK_HEIGHT_U * U_HEIGHT_INCHES);
    } else {
      const limit = focus === 'server-rear' ? 7 : 6.4;
      // Behind the rack, screen-right is world -x.
      const screenDelta = Boolean(cameraRef.current && cameraRef.current.position.z < 0) ? -delta : delta;
      orbitRef.current.targetX = THREE.MathUtils.clamp(orbitRef.current.targetX + screenDelta, -limit, limit);
    }
    updateCameraRef.current();
  };
  const activeDevice = activeInteractionDevice(state);
  const activeMount = mountOfAny(state, activeDevice);
  const activeName = DEVICE_NAMES[activeDevice];
  const heldFixtureId = FIXTURE_IDS.find((deviceId) => fixtureOf(state, deviceId).position === 'held');
  const heldFixtureName = heldFixtureId ? FIXTURE_NAMES[heldFixtureId] : null;
  const switchMountOptions = heldFixtureId && heldFixtureId.startsWith('sw-')
    ? Array.from({ length: state.rack.heightU }, (_, index) => index + 1).filter((u) => switchSlotAllowed(state, u))
    : [];
  const [fixtureMountPick, setFixtureMountChoice] = useState<number>(1);
  const fixtureMountChoice = switchMountOptions.includes(fixtureMountPick) ? fixtureMountPick : switchMountOptions[0] ?? 1;
  const railsOutDevices = MOVABLE_DEVICE_IDS.filter((deviceId) => mountOfAny(state, deviceId).position === 'rails-out');
  const heldDeviceId = MOVABLE_DEVICE_IDS.find((deviceId) => mountOfAny(state, deviceId).position === 'held');
  const statusText = heldFixtureName
    ? `${heldFixtureName} đang được giữ`
    : activeMount?.position === 'held'
      ? `${activeName} đang được giữ`
      : activeMount?.position === 'rails-out'
        ? `${activeName} đang kéo ra`
        : state.serverPosition === 'cart' ? 'SRV-APP02 trên xe đẩy' : state.serverPosition === 'held' ? 'SRV-APP02 đang được giữ' : state.serverPosition === 'rails-out' ? 'SRV-APP02 đang kéo ra' : 'SRV-APP02 đã vào ray';
  const newInRack = hasFourServers(variant) ? newServerIds.filter((deviceId) => mountOfAny(state, deviceId).position === 'rails-in').length : 0;
  const headline = features.headline;
  // Lesson D starts with SRV-APP02 already installed, so its status counts the new machines instead.
  const note = features.deliversNewServers && !heldFixtureName && activeMount?.position !== 'held' && activeMount?.position !== 'rails-out'
    ? `${newInRack}/${newServerIds.length} máy mới đã vào ray`
    : features.note || statusText;
  const railCandidates = [...new Set((['left', 'right'] as const).flatMap((side) => railAttachCandidates(state, side)))];
  const deviceChoices = hasFourServers(variant) ? newServerIds as string[] : railCandidates;
  const networkServerChoices = MOVABLE_DEVICE_IDS.filter((deviceId) => deviceId.startsWith('srv-'));
  const selectedCable = selected
    ? (Object.values(state.cables) as Array<{ endpointId: string; id: string; connectedTo?: string; kind: 'psu' | 'network' | 'bmc' }>).find((cable) => cable.endpointId === selected.id && !cable.connectedTo)
    : undefined;
  const heldCableId = features.cableTestReplace && selectedCable && variantCableActions(state, variant, selectedCable.id).canTest ? selectedCable.id : undefined;
  const pulledKindMatches = selectedCable && (staysInHand(features, selectedCable.kind));
  const selectedCableInHand = Boolean(pulledKindMatches || heldCableId);
  // Maintenance lessons need only the screwdriver/remove/helper tools once all devices are racked.
  const allInRack = features.trimmedToolTray && !heldFixtureId && FIXTURE_IDS.every((deviceId) => fixtureOf(state, deviceId).position === 'in')
    && MOVABLE_DEVICE_IDS.every((deviceId) => mountOfAny(state, deviceId).position === 'rails-in');
  const selectedPduForBreaker = features.pduIndicators
    ? (selected?.id?.startsWith('pdu-a-') ? 'pdu-a' : selected?.id?.startsWith('pdu-b-') ? 'pdu-b' : connectedFocus ? (state.cables[connectedFocus.cableId]?.connectedTo?.startsWith('pdu-a-') ? 'pdu-a' : state.cables[connectedFocus.cableId]?.connectedTo?.startsWith('pdu-b-') ? 'pdu-b' : null) : null)
    : null;
  const tools = ([
    { id: 'cage-nut', label: 'Cage nut', icon: '▦' },
    { id: 'rail-left', label: 'Ray trái', icon: '╞' },
    { id: 'rail-right', label: 'Ray phải', icon: '╡' },
    { id: 'screwdriver', label: 'Tua vít', icon: '⌕' },
    { id: 'remove', label: 'Tháo', icon: '−' },
    { id: 'helper', label: 'Gọi đồng nghiệp', icon: '＋' },
  ] as Array<{ id: RackTool; label: string; icon: string }>).filter((item) => !allInRack || ['screwdriver', 'remove', 'helper'].includes(item.id));

  return <section className="rack-scene panel" aria-label={features.ariaLabel}>
    <div className="rack-scene-head">
      <div><span className="eyebrow">RACK R01 · KHÔNG GIAN 3D</span><h2>{headline}</h2></div>
      <div className="rack-scene-head-actions"><span className="rack-note">{note}</span>{onToggleFullscreen ? <button className="button button-small button-quiet" type="button" onClick={onToggleFullscreen}>{fullscreen ? 'Thu nhỏ' : 'Toàn màn hình'}</button> : null}</div>
    </div>
    <div className="rack-scene-toolbar">
      <div className="rack-tool-tray" aria-label="Khay dụng cụ">
        {tools.map((item) => <button key={item.id} type="button" aria-pressed={item.id === 'helper' ? false : tool === item.id} className={item.id !== 'helper' && tool === item.id ? 'is-selected' : ''} aria-label={item.id === 'cage-nut' ? 'Đặt cage nut' : item.label} onPointerDown={item.id === 'helper' ? undefined : (event) => { beginToolPointerDrag(item.id, event.pointerId, event); }} onClick={item.id === 'helper' ? () => onAction({ type: 'call_helper' }) : () => selectTool(item.id)}><b aria-hidden="true">{item.icon}</b><span>{item.label}</span></button>)}
        {!heldFixtureId && !allInRack ? <button type="button" className={`server-tool ${tool === 'server' ? 'is-selected' : ''}`} aria-pressed={tool === 'server'} aria-label={activeDevice === 'srv-app02' ? 'SRV-APP02: xe đẩy và ray' : `${activeName}: đặt lên ray`} onPointerDown={(event) => { beginToolPointerDrag('server', event.pointerId, event); }} onClick={() => selectTool('server')}><b aria-hidden="true">▰</b><span>{activeDevice === 'srv-app02' ? 'SRV-APP02 · xe đẩy/ray' : `${activeName} · đặt lên ray`}</span></button> : null}
        {deviceChoices.length > 0 && !allInRack && (features.deliversNewServers || tool === 'rail-left' || tool === 'rail-right') ? <label className="rack-device-selector">Đang lắp<select aria-label="Đang lắp" value={deviceChoices.includes(railDeviceChoice) ? railDeviceChoice : deviceChoices[0]} onChange={(event) => { const deviceId = event.target.value as SceneDeviceId; railDeviceChoiceRef.current = deviceId; setRailDeviceChoice(deviceId); }}>{deviceChoices.map((deviceId) => <option key={deviceId} value={deviceId}>{DEVICE_NAMES[deviceId]}</option>)}</select></label> : null}
      </div>
      <div className="rack-camera-controls" aria-label="Điều khiển camera">
        <button type="button" className="rack-view-toggle" aria-pressed={firstPersonMode === 'standing'} onClick={toggleFirstPersonMode}>{firstPersonMode === 'standing' ? 'Góc nhìn xoay' : 'Góc nhìn đứng'}</button>
        <button type="button" className="rack-guide-trigger" onClick={() => setGuideOpen(true)}>Hướng dẫn thao tác</button>
        {features.viewButtons.map((view) => <button key={view.id} type="button" onClick={() => setCamera(view.id as ViewName)}>{view.label}</button>)}
        {features.allServerRearList ? <><label className="rack-camera-server-select">Mặt sau<select aria-label="Máy xem mặt sau" value={railDeviceChoice} onChange={(event) => { const deviceId = event.target.value as SceneDeviceId; railDeviceChoiceRef.current = deviceId; setRailDeviceChoice(deviceId); setCamera('selected-server-rear'); }}>{networkServerChoices.map((deviceId) => <option key={deviceId} value={deviceId}>{DEVICE_NAMES[deviceId]}</option>)}</select></label><button type="button" onClick={() => setCamera('selected-server-rear')}>Máy sau</button></> : null}
        <button type="button" onClick={() => panFocus('x', -2)} aria-label="Sang trái">←</button><button type="button" onClick={() => panFocus('x', 2)} aria-label="Sang phải">→</button><button type="button" onClick={() => panFocus('y', 2)} aria-label="Nâng góc nhìn">↑</button><button type="button" onClick={() => panFocus('y', -2)} aria-label="Hạ góc nhìn">↓</button>
      </div>
    </div>
    <div className="rack-scene-feedback" role="status" aria-live="polite"><span aria-hidden="true">↳</span>{feedback}</div>
    <div className={`rack-cabling-status ${selected || connectedFocus || cableInHand || hoverEndpoint ? '' : 'rack-cabling-status-empty'}`} role="status" aria-hidden={!selected && !connectedFocus && !cableInHand && !hoverEndpoint}>
      {cableInHand ? <span>Đang cầm dây từ <strong>{cableInHand}</strong> · chạm đầu kia, xoay góc nhìn hoặc hủy</span> : null}
      {!cableInHand && hoverEndpoint ? <span>Rê trên cổng: <strong>{hoverEndpoint}</strong></span> : null}
      {!cableInHand && selected ? <><span>{selectedCableInHand ? 'Đang cầm' : 'Đã chọn'}: <strong>{selected.label}</strong></span>{heldCableId ? <><button className="button button-small button-quiet" type="button" onClick={() => onAction({ type: 'test_cable', cableId: heldCableId })}>Thử dây</button><button className="button button-small button-quiet" type="button" onClick={() => onAction({ type: 'replace_cable', cableId: heldCableId })}>Thay dây mới</button></> : null}</> : null}
      {!cableInHand && connectedFocus ? <><span>Đang xem: <strong>{connectedFocus.label}</strong></span><button className="button button-small button-danger" type="button" onClick={() => onRequestDisconnect(connectedFocus.cableId)}>Rút dây</button></> : null}
      {cableInHand ? <button className="button button-small button-quiet" type="button" onClick={() => { dragRef.current = null; cableDragRef.current = null; setCableInHand(null); setHoverEndpoint(null); hoverEndpointRef.current = null; onClearEndpointSelection(); }}>Hủy cắm</button> : null}
      {!cableInHand && selected ? <button className="button button-small button-quiet" type="button" onClick={onClearEndpointSelection}>Bỏ chọn</button> : null}
    </div>
    <div className="rack-scene-stage" ref={hostRef}>
      {webglUnavailable ? <div className="rack-webgl-error" role="alert"><strong>Không mở được WebGL</strong><span>Trình duyệt hiện tại không hỗ trợ canvas 3D. Bạn vẫn có thể tiếp tục phần đi dây ở bên dưới.</span></div> : null}
      {tool && hoverTarget ? <div className="rack-target-chip">{targetReadout(hoverTarget)}</div> : null}
    </div>
    <div className="rack-action-stack">
      {features.pduIndicators ? (['pdu-a', 'pdu-b'] as const).filter((pduId) => state.breakerTripped?.[pduId] && (activeView === pduId || selectedPduForBreaker === pduId)).map((pduId) => <button key={`reset-${pduId}`} className="rack-lift-rails button button-primary" type="button" onClick={() => onAction({ type: 'reset_breaker', pduId })}>Đóng lại aptomat {pduId === 'pdu-a' ? 'PDU A' : 'PDU B'}</button>) : null}
      {railsOutDevices.map((deviceId) => <button key={deviceId} className="rack-lift-rails button button-quiet" type="button" onClick={() => onAction({ type: 'unseat_server', ...(deviceId === 'srv-app02' ? {} : { deviceId }) })}>Nhấc khỏi ray · {DEVICE_NAMES[deviceId]}</button>)}
      {FIXTURE_IDS.map((fixtureId) => {
        const mount = fixtureOf(state, fixtureId);
        const unscrewed = Object.values(mount.screws).every((value) => value === false);
        if (mount.position === 'in' && unscrewed) return <button key={`remove-${fixtureId}`} className="rack-lift-rails button button-quiet" type="button" onClick={() => onAction({ type: 'remove_fixture', deviceId: fixtureId })}>Rút {FIXTURE_NAMES[fixtureId]} ra</button>;
        if (mount.position === 'shelf') return <button key={`lift-${fixtureId}`} className="rack-lift-rails button button-quiet" type="button" onClick={() => onAction({ type: 'lift_fixture', deviceId: fixtureId })}>Nhấc {FIXTURE_NAMES[fixtureId]} khỏi giá</button>;
        return null;
      })}
      {heldDeviceId ? <button className="rack-return-cart button button-quiet" type="button" onClick={() => onAction({ type: 'return_server', ...(heldDeviceId === 'srv-app02' ? {} : { deviceId: heldDeviceId }) })}>{heldDeviceId === 'srv-app02' ? 'Đặt lại lên xe đẩy' : `Đặt ${DEVICE_NAMES[heldDeviceId]} về giá`}</button> : null}
      {heldFixtureId ? <div className="fixture-held-actions">
        {heldFixtureId.startsWith('sw-') ? <label>U lắp switch<select aria-label={`U lắp ${heldFixtureName}`} value={fixtureMountChoice} onChange={(event) => setFixtureMountChoice(Number(event.target.value))}>{switchMountOptions.map((u) => <option key={u} value={u}>U{u}</option>)}</select></label> : null}
        {heldFixtureId ? <button className="rack-mount-fixture button button-primary" type="button" onClick={() => onAction({ type: 'mount_fixture', deviceId: heldFixtureId, ...(heldFixtureId.startsWith('sw-') ? { u: fixtureMountChoice } : {}) })}>Lắp {heldFixtureName} vào rack</button> : null}
        <button className="rack-return-cart button button-quiet" type="button" onClick={() => onAction({ type: 'shelve_fixture', deviceId: heldFixtureId })}>Đặt {heldFixtureName} lên giá</button>
      </div> : null}
    </div>
    <div className="rack-stage-hint">Chạm dụng cụ rồi chạm đích, hoặc kéo trực tiếp. {firstPersonMode === 'standing' ? 'Kéo chỗ trống để nhìn quanh · W A S D để đi · bánh xe / hai ngón để tiến lùi.' : 'Kéo nền để xoay · bánh xe / hai ngón để zoom.'}</div>
    <div className="rack-scene-footer"><span>{features.footer}</span><button className="button button-small button-quiet" type="button" onClick={onShowTicket}>Xem phiếu</button></div>
    {guideOpen ? <div className="modal-backdrop rack-guide-backdrop" role="presentation"><section className="guide-dialog" role="dialog" aria-modal="true" aria-labelledby="rack-guide-title">
      <div className="guide-dialog-head"><div><span className="eyebrow">THAO TÁC RACK 3D</span><h2 id="rack-guide-title">Hướng dẫn thao tác</h2></div><button ref={guideCloseRef} className="button button-quiet" type="button" onClick={() => setGuideOpen(false)}>Đóng</button></div>
      <div className="guide-dialog-content">{features.guide.map(([title, content]) => <details key={title}><summary>{title}</summary><div>{typeof content === 'string' ? content : <ol>{content.map((step) => <li key={step}>{step}</li>)}</ol>}</div></details>)}</div>
    </section></div> : null}
  </section>;
}

declare global {
  interface Window {
    __rack3d?: {
      targets: () => string[];
      screenPos: (id: string) => { x: number; y: number } | null;
      audit: () => Record<string, string | boolean>;
    };
  }
}
