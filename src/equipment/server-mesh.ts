import * as THREE from 'three';
import {
  EQUIPMENT_WIDTH,
  SERVER_DEPTH,
  type ServerModel,
  type ServerPortName,
  type ServerPortOffset,
  serverHeightInches,
} from './server-catalog';

const FRONT_Z = SERVER_DEPTH / 2;
const REAR_Z = -SERVER_DEPTH / 2;
const DETAIL_RAYCAST = () => undefined;

export interface ServerMeshOptions {
  name: string;
}

export type ServerMeshGroup = THREE.Group & {
  dispose: () => void;
};

function markDetail<T extends THREE.Object3D>(object: T): T {
  object.userData.detail = true;
  object.userData.raycastable = false;
  object.raycast = DETAIL_RAYCAST;
  return object;
}

function makeMaterial(
  materials: Set<THREE.Material>,
  color: number,
  options: THREE.MeshStandardMaterialParameters = {},
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.56, metalness: 0.62, ...options });
  materials.add(material);
  return material;
}

function makeBasicMaterial(
  materials: Set<THREE.Material>,
  color: number,
): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ color });
  materials.add(material);
  return material;
}

function makeMesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  geometries: Set<THREE.BufferGeometry>,
  details: boolean,
): THREE.Mesh {
  geometries.add(geometry);
  const mesh = new THREE.Mesh(geometry, material);
  return details ? markDetail(mesh) : mesh;
}

function makeInstanced(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  count: number,
  geometries: Set<THREE.BufferGeometry>,
): THREE.InstancedMesh {
  geometries.add(geometry);
  return markDetail(new THREE.InstancedMesh(geometry, material, count));
}

function setInstancePosition(instance: THREE.InstancedMesh, index: number, position: THREE.Vector3Like, scale?: THREE.Vector3Like): void {
  const helper = new THREE.Object3D();
  helper.position.set(position.x, position.y, position.z);
  if (scale) helper.scale.set(scale.x, scale.y, scale.z);
  helper.updateMatrix();
  instance.setMatrixAt(index, helper.matrix);
}

function addDriveLayout(
  group: THREE.Group,
  model: ServerModel,
  height: number,
  materials: Set<THREE.Material>,
  geometries: Set<THREE.BufferGeometry>,
): void {
  const { rows, columns, bayCount, kind } = model.driveBayLayout;
  const gap = kind === 'large-caddy' ? 0.18 : 0.14;
  const bayWidth = kind === 'gpu-module' ? 3.65 : columns >= 6 ? 2.42 : 3.55;
  const availableHeight = height - (model.frontStyle === 'gpu' ? 0.85 : 0.48);
  const bayHeight = Math.min(kind === 'large-caddy' ? 1.12 : 0.9, (availableHeight - gap * (rows - 1)) / rows);
  const frontCenterY = model.frontStyle === 'gpu' ? 0.15 : 0.28;
  const firstX = -((columns - 1) * (bayWidth + gap)) / 2;
  const firstY = frontCenterY - ((rows - 1) * (bayHeight + gap)) / 2;
  const caddyGeometry = new THREE.BoxGeometry(bayWidth, bayHeight, 0.12);
  const caddies = makeInstanced(caddyGeometry, makeMaterial(materials, kind === 'gpu-module' ? 0x253d48 : 0x0a171d), bayCount, geometries);
  caddies.name = kind === 'large-caddy' ? 'large-drive-caddies' : kind === 'gpu-module' ? 'gpu-front-modules' : 'drive-caddies';
  caddies.userData.count = bayCount;
  let index = 0;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      setInstancePosition(caddies, index, { x: firstX + column * (bayWidth + gap), y: firstY + row * (bayHeight + gap), z: FRONT_Z + 0.12 });
      index += 1;
    }
  }
  caddies.instanceMatrix.needsUpdate = true;
  group.add(caddies);

  const handleGeometry = new THREE.BoxGeometry(0.1, Math.max(0.28, bayHeight * 0.52), 0.09);
  const handles = makeInstanced(handleGeometry, makeMaterial(materials, 0x91aaa8, { metalness: 0.72, roughness: 0.35 }), bayCount, geometries);
  handles.name = 'drive-handles';
  index = 0;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const x = firstX + column * (bayWidth + gap) + bayWidth / 2 - 0.22;
      const y = firstY + row * (bayHeight + gap);
      setInstancePosition(handles, index, { x, y, z: FRONT_Z + 0.2 });
      index += 1;
    }
  }
  handles.instanceMatrix.needsUpdate = true;
  group.add(handles);

  const ledGeometry = new THREE.SphereGeometry(0.075, 8, 6);
  const leds = makeInstanced(ledGeometry, makeMaterial(materials, 0x71edb4, { emissive: 0x2a9c6a, emissiveIntensity: 0.7 }), bayCount * 2, geometries);
  leds.name = 'drive-status-leds';
  index = 0;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const x = firstX + column * (bayWidth + gap);
      const y = firstY + row * (bayHeight + gap);
      setInstancePosition(leds, index, { x: x - bayWidth / 2 + 0.28, y: y - bayHeight * 0.22, z: FRONT_Z + 0.22 });
      setInstancePosition(leds, index + 1, { x: x - bayWidth / 2 + 0.52, y: y - bayHeight * 0.22, z: FRONT_Z + 0.22 });
      index += 2;
    }
  }
  leds.instanceMatrix.needsUpdate = true;
  group.add(leds);
}

function addRearPorts(
  group: THREE.Group,
  model: ServerModel,
  materials: Set<THREE.Material>,
  geometries: Set<THREE.BufferGeometry>,
): void {
  const socketGeometry = new THREE.BoxGeometry(0.72, 0.52, 0.22);
  const socketMaterial = makeMaterial(materials, 0x061016, { metalness: 0.18, roughness: 0.84 });
  (Object.entries(model.rearPorts) as Array<[ServerPortName, ServerPortOffset]>).forEach(([portName, offset]) => {
    const socket = makeMesh(socketGeometry, socketMaterial, geometries, true);
    socket.name = `port-${portName}`;
    socket.position.set(offset.x, offset.y, offset.z);
    socket.userData.portName = portName;
    socket.userData.portOffset = { ...offset };
    socket.userData.recessed = true;
    group.add(socket);
  });

  const auxiliaryGeometry = new THREE.BoxGeometry(0.58, 0.34, 0.18);
  const auxiliarySockets = makeInstanced(auxiliaryGeometry, socketMaterial, 3, geometries);
  auxiliarySockets.name = 'rear-vga-usb-sockets';
  const auxiliaryY = Math.min(0.52, serverHeightInches(model) / 2 - 0.26);
  [-0.25, 0.42, 1.03].forEach((x, index) => setInstancePosition(auxiliarySockets, index, { x: 3.1 + x, y: auxiliaryY, z: REAR_Z + 0.08 }));
  auxiliarySockets.instanceMatrix.needsUpdate = true;
  auxiliarySockets.userData.socketKinds = ['VGA', 'USB-A', 'USB-B'];
  group.add(auxiliarySockets);
}

function addFrontControls(
  group: THREE.Group,
  model: ServerModel,
  height: number,
  materials: Set<THREE.Material>,
  geometries: Set<THREE.BufferGeometry>,
): void {
  const controlY = -height / 2 + 0.46;
  const panel = makeMesh(
    new THREE.BoxGeometry(2.35, 0.46, 0.11),
    makeMaterial(materials, 0x263e47),
    geometries,
    true,
  );
  panel.name = 'control-panel';
  panel.position.set(7.05, controlY, FRONT_Z + 0.1);
  group.add(panel);

  const button = makeMesh(
    new THREE.CylinderGeometry(0.18, 0.18, 0.1, 12),
    makeMaterial(materials, 0xb9d8d1, { metalness: 0.78, roughness: 0.28 }),
    geometries,
    true,
  );
  button.name = 'power-button';
  button.rotation.x = Math.PI / 2;
  button.position.set(7.65, controlY, FRONT_Z + 0.2);
  group.add(button);

  const statusGeometry = new THREE.SphereGeometry(0.07, 8, 6);
  const status = makeInstanced(statusGeometry, makeMaterial(materials, 0x5ad3ff, { emissive: 0x1d7f9d, emissiveIntensity: 0.72 }), 3, geometries);
  status.name = 'control-status-leds';
  [-0.65, -0.34, -0.03].forEach((x, index) => setInstancePosition(status, index, { x: 6.2 + x, y: controlY, z: FRONT_Z + 0.2 }));
  status.instanceMatrix.needsUpdate = true;
  group.add(status);

  const pullGeometry = new THREE.BoxGeometry(0.2, Math.max(0.7, height * 0.56), 0.24);
  const pulls = makeInstanced(pullGeometry, makeMaterial(materials, 0xb9d8d1, { metalness: 0.68, roughness: 0.36 }), 2, geometries);
  pulls.name = 'pull-handles';
  setInstancePosition(pulls, 0, { x: -8.72, y: 0, z: FRONT_Z + 0.16 });
  setInstancePosition(pulls, 1, { x: 8.72, y: 0, z: FRONT_Z + 0.16 });
  pulls.instanceMatrix.needsUpdate = true;
  group.add(pulls);

  if (model.frontStyle === 'gpu') {
    const intakeGeometry = new THREE.BoxGeometry(0.18, Math.min(1.8, height * 0.28), 0.06);
    const intake = makeInstanced(intakeGeometry, makeMaterial(materials, 0x071116), 8, geometries);
    intake.name = 'gpu-intake-grille';
    for (let index = 0; index < intake.count; index += 1) {
      setInstancePosition(intake, index, { x: -5.6 + index * 1.6, y: height * 0.28, z: FRONT_Z + 0.22 });
    }
    intake.instanceMatrix.needsUpdate = true;
    group.add(intake);
  }
}

function addChassisDetails(
  group: THREE.Group,
  model: ServerModel,
  name: string,
  height: number,
  materials: Set<THREE.Material>,
  geometries: Set<THREE.BufferGeometry>,
): void {
  const lid = makeMesh(
    new THREE.BoxGeometry(17.85, 0.045, 26.8),
    makeMaterial(materials, 0x6f9290, { metalness: 0.5, roughness: 0.45 }),
    geometries,
    true,
  );
  lid.name = 'lid-seam';
  lid.position.y = height / 2 + 0.025;
  group.add(lid);

  const ventGeometry = new THREE.BoxGeometry(0.22, 0.035, 1.7);
  const vents = makeInstanced(ventGeometry, makeMaterial(materials, 0x142a33), 12, geometries);
  vents.name = 'lid-vents';
  for (let index = 0; index < vents.count; index += 1) {
    const row = Math.floor(index / 6);
    const column = index % 6;
    setInstancePosition(vents, index, { x: -2.2 + column * 0.5, y: height / 2 + 0.06, z: -2.2 + row * 2.2 });
  }
  vents.instanceMatrix.needsUpdate = true;
  group.add(vents);

  const front = makeMesh(
    new THREE.BoxGeometry(18.35, Math.max(0.6, height - 0.16), 0.12),
    makeMaterial(materials, 0x1a3038),
    geometries,
    true,
  );
  front.name = 'front-bezel';
  front.position.z = FRONT_Z + 0.02;
  group.add(front);

  addDriveLayout(group, model, height, materials, geometries);
  addFrontControls(group, model, height, materials, geometries);

  const ears = makeInstanced(
    new THREE.BoxGeometry(0.7, Math.max(0.8, height * 0.9), 0.36),
    makeMaterial(materials, 0xc6d8d1, { metalness: 0.62, roughness: 0.34 }),
    2,
    geometries,
  );
  ears.name = 'rack-ears';
  setInstancePosition(ears, 0, { x: -9.15, y: 0, z: FRONT_Z + 0.06 });
  setInstancePosition(ears, 1, { x: 9.15, y: 0, z: FRONT_Z + 0.06 });
  ears.instanceMatrix.needsUpdate = true;
  group.add(ears);

  const screwGeometry = new THREE.CylinderGeometry(0.09, 0.09, 0.05, 8);
  const screws = makeInstanced(screwGeometry, makeMaterial(materials, 0x061016, { metalness: 0.38, roughness: 0.55 }), 4, geometries);
  screws.name = 'ear-screw-holes';
  screws.rotation.x = Math.PI / 2;
  let index = 0;
  for (const x of [-9.15, 9.15]) {
    for (const y of [-height * 0.28, height * 0.28]) {
      setInstancePosition(screws, index, { x, y, z: FRONT_Z + 0.27 });
      index += 1;
    }
  }
  screws.instanceMatrix.needsUpdate = true;
  group.add(screws);

  const label = makeMesh(
    new THREE.BoxGeometry(3.2, 0.42, 0.06),
    makeBasicMaterial(materials, 0x7af0bd),
    geometries,
    true,
  );
  label.name = 'name-label';
  label.position.set(-5.3, -height / 2 + 0.42, FRONT_Z + 0.23);
  label.userData.text = name;
  label.userData.modelName = model.modelName;
  group.add(label);

  const serviceTag = makeMesh(
    new THREE.BoxGeometry(1.55, 0.58, 0.14),
    makeMaterial(materials, 0xf1b85a, { metalness: 0.22, roughness: 0.68 }),
    geometries,
    true,
  );
  serviceTag.name = 'service-tag-tab';
  serviceTag.position.set(3.95, -height / 2 + 0.52, FRONT_Z + 0.2);
  serviceTag.userData.text = 'SERVICE';
  group.add(serviceTag);
}

function addRearDetails(
  group: THREE.Group,
  model: ServerModel,
  height: number,
  materials: Set<THREE.Material>,
  geometries: Set<THREE.BufferGeometry>,
): void {
  const rear = makeMesh(
    new THREE.BoxGeometry(18.3, Math.max(0.6, height - 0.16), 0.12),
    makeMaterial(materials, 0x152a32),
    geometries,
    true,
  );
  rear.name = 'rear-panel';
  rear.position.z = REAR_Z - 0.02;
  group.add(rear);

  // The supply bays must stay inside the face, so their height follows the room below PSU1.
  const psuHeight = Math.min(1.55, height * 0.68, 2 * (height / 2 - Math.abs(model.rearPorts.PSU1.y)));
  const psus = makeInstanced(
    new THREE.BoxGeometry(3.2, psuHeight, 0.2),
    makeMaterial(materials, 0x0a171d),
    2,
    geometries,
  );
  psus.name = 'rear-psus';
  setInstancePosition(psus, 0, { x: -6.6, y: model.rearPorts.PSU1.y, z: REAR_Z - 0.08 });
  setInstancePosition(psus, 1, { x: 6.6, y: model.rearPorts.PSU2.y, z: REAR_Z - 0.08 });
  psus.instanceMatrix.needsUpdate = true;
  group.add(psus);

  const handleGeometry = new THREE.BoxGeometry(0.18, Math.max(0.4, psuHeight * 0.62), 0.08);
  const handles = makeInstanced(handleGeometry, makeMaterial(materials, 0x91aaa8, { metalness: 0.66, roughness: 0.38 }), 2, geometries);
  handles.name = 'rear-psu-handles';
  setInstancePosition(handles, 0, { x: -5.42, y: model.rearPorts.PSU1.y, z: REAR_Z - 0.22 });
  setInstancePosition(handles, 1, { x: 7.78, y: model.rearPorts.PSU2.y, z: REAR_Z - 0.22 });
  handles.instanceMatrix.needsUpdate = true;
  group.add(handles);

  const fanHeight = Math.min(1.35, height * 0.7);
  const fan = makeMesh(
    new THREE.BoxGeometry(3.5, fanHeight, 0.05),
    makeMaterial(materials, 0x071116),
    geometries,
    true,
  );
  fan.name = 'rear-fan-grille';
  fan.position.set(0, 0.15, REAR_Z - 0.08);
  group.add(fan);

  const fanBarGeometry = new THREE.BoxGeometry(0.08, fanHeight * 0.9, 0.07);
  const fanBars = makeInstanced(fanBarGeometry, makeMaterial(materials, 0x536e73), 7, geometries);
  fanBars.name = 'rear-fan-bars';
  for (let index = 0; index < fanBars.count; index += 1) {
    setInstancePosition(fanBars, index, { x: -1.35 + index * 0.45, y: 0.15, z: REAR_Z - 0.14 });
  }
  fanBars.instanceMatrix.needsUpdate = true;
  group.add(fanBars);

  const fanLed = makeMesh(
    new THREE.SphereGeometry(0.09, 8, 6),
    makeMaterial(materials, 0x7af0bd, { emissive: 0x2a9c6a, emissiveIntensity: 0.72 }),
    geometries,
    true,
  );
  fanLed.name = 'rear-fan-led';
  fanLed.position.set(2.15, 0.15, REAR_Z - 0.15);
  group.add(fanLed);

  const pcie = makeInstanced(
    new THREE.BoxGeometry(0.84, 0.28, 0.06),
    makeMaterial(materials, 0x061016),
    4,
    geometries,
  );
  pcie.name = 'pcie-slot-covers';
  for (let index = 0; index < pcie.count; index += 1) {
    setInstancePosition(pcie, index, { x: 1.7 + index * 0.98, y: -Math.min(0.55, height * 0.18), z: REAR_Z - 0.11 });
  }
  pcie.instanceMatrix.needsUpdate = true;
  group.add(pcie);

  addRearPorts(group, model, materials, geometries);
}

function disposeResources(group: THREE.Group, geometries: Set<THREE.BufferGeometry>, materials: Set<THREE.Material>): void {
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => {
    const textureMaterial = material as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
    textureMaterial.map?.dispose();
    material.dispose();
  });
  group.userData.disposed = true;
}

export function buildServerMesh(model: ServerModel, { name }: ServerMeshOptions): ServerMeshGroup {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const group = new THREE.Group() as ServerMeshGroup;
  const height = serverHeightInches(model);
  group.name = name;
  group.userData.modelId = model.id;
  group.userData.modelName = model.modelName;
  group.userData.displayName = model.displayName;
  group.userData.dimensions = { width: EQUIPMENT_WIDTH, height, depth: model.depth };
  group.userData.frontFaceZ = FRONT_Z;
  group.userData.rearFaceZ = REAR_Z;
  group.userData.portOffsets = model.rearPorts;

  const chassis = makeMesh(
    new THREE.BoxGeometry(18.6, height, model.depth),
    makeMaterial(materials, 0x31535c),
    geometries,
    false,
  );
  chassis.name = 'chassis-body';
  chassis.userData.chassis = true;
  chassis.userData.pickable = true;
  group.add(chassis);

  addChassisDetails(group, model, name, height, materials, geometries);
  addRearDetails(group, model, height, materials, geometries);

  group.userData.drawCalls = countServerDrawCalls(group);
  let disposed = false;
  group.dispose = () => {
    if (disposed) return;
    disposed = true;
    disposeResources(group, geometries, materials);
  };
  return group;
}

export function countServerDrawCalls(group: THREE.Object3D): number {
  let count = 0;
  group.traverse((object) => {
    if (object instanceof THREE.Mesh && object.geometry) count += 1;
  });
  return count;
}

export function serverPortPosition(model: ServerModel, portName: ServerPortName): THREE.Vector3 {
  const offset = model.rearPorts[portName];
  return new THREE.Vector3(offset.x, offset.y, offset.z);
}
