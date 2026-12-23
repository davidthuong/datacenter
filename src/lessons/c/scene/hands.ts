import * as THREE from 'three';

export type HandTool = 'cage-nut' | 'rail' | 'screwdriver' | 'remove' | 'cable' | null;

export type HandLayout = {
  left: THREE.Vector3;
  right: THREE.Vector3;
  scale: number;
};

export type FirstPersonHands = {
  group: THREE.Group;
  left: THREE.Group;
  right: THREE.Group;
};

export type FirstPersonHandsOptions = {
  visible: boolean;
  viewportWidth: number;
  pointerSide: number;
  carrying: boolean;
  tool: HandTool;
  reach: number;
};

const UP = new THREE.Vector3(0, 1, 0);
const SIDE = new THREE.Vector3(1, 0, 0);

function material(color: number, options: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.08, ...options });
}

function capsule(radius: number, length: number, surface: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 8, 12), surface);
}

function segment(parent: THREE.Object3D, name: string, x: number, y: number, z: number, rotationX: number, skin: THREE.Material): void {
  const mesh = capsule(0.12, 0.27, skin);
  mesh.name = name;
  mesh.position.set(x, y, z);
  mesh.rotation.x = rotationX;
  parent.add(mesh);
}

function makeHeldProps(): THREE.Group {
  const props = new THREE.Group();
  props.name = 'hand-held-props';
  // Local -y points away from the elbow and local -z is the side the camera sees.
  props.position.set(0, -0.85, -0.32);
  props.rotation.x = Math.PI;
  props.userData.handVisual = true;
  props.userData.raycastExcluded = true;

  const cageNut = new THREE.Group();
  cageNut.name = 'prop-cage-nut';
  const cage = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.26, 0.12), material(0xf1b85a, { metalness: 0.55, roughness: 0.38 }));
  const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.14, 8), material(0x532e12, { metalness: 0.65, roughness: 0.32 }));
  hole.rotation.x = Math.PI / 2;
  hole.position.z = 0.08;
  cageNut.add(cage, hole);

  const rail = new THREE.Group();
  rail.name = 'prop-rail';
  const railBeam = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 1.35), material(0xc6d8d1, { metalness: 0.75, roughness: 0.3 }));
  const railLip = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.08, 1.05), material(0x86a8aa, { metalness: 0.7, roughness: 0.34 }));
  railLip.position.y = -0.12;
  rail.add(railBeam, railLip);

  const screwdriver = new THREE.Group();
  screwdriver.name = 'prop-screwdriver';
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.9, 8), material(0xc6d8d1, { metalness: 0.86, roughness: 0.25 }));
  shaft.position.y = 0.35;
  const handle = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.34, 8, 12), material(0xf1b85a, { roughness: 0.55 }));
  handle.position.y = -0.22;
  screwdriver.add(shaft, handle);

  const remove = new THREE.Group();
  remove.name = 'prop-remove';
  const pry = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.78, 0.08), material(0xc6d8d1, { metalness: 0.78, roughness: 0.3 }));
  const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.24, 8, 12), material(0x7a9da0, { roughness: 0.6 }));
  grip.position.y = -0.48;
  remove.add(pry, grip);

  const cable = new THREE.Group();
  cable.name = 'prop-cable';
  const plug = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.42, 0.2), material(0x2d4d56, { metalness: 0.35, roughness: 0.62 }));
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.22, 8), material(0xc6d8d1, { metalness: 0.8, roughness: 0.25 }));
  tip.rotation.x = Math.PI / 2;
  tip.position.z = 0.17;
  cable.add(plug, tip);

  props.add(cageNut, rail, screwdriver, remove, cable);
  props.traverse((node) => {
    node.userData.handVisual = true;
    node.userData.handProp = true;
    node.userData.raycastExcluded = true;
  });
  return props;
}

export function createArmWithHand(from: THREE.Vector3, to: THREE.Vector3, options: { sleeveColor?: number; skinColor?: number; scale?: number; handSide?: -1 | 1 } = {}): THREE.Group {
  const scale = options.scale ?? 1;
  const sleeve = material(options.sleeveColor ?? 0x31535c, { roughness: 0.78 });
  const skin = material(options.skinColor ?? 0xb7d2ca, { roughness: 0.82 });
  const root = new THREE.Group();
  root.name = 'human-arm-with-hand';
  root.userData.handVisual = true;
  root.userData.raycastExcluded = true;
  root.position.copy(to);
  root.quaternion.setFromUnitVectors(UP, from.clone().sub(to).normalize());
  root.scale.setScalar(scale);

  // The root is scaled, so divide here to keep the elbow end at `from`.
  const armLength = Math.max(1.8, from.distanceTo(to) / scale);
  const forearm = capsule(0.42, armLength * 0.42, sleeve);
  forearm.name = 'tapered-forearm';
  forearm.scale.x = 1.15;
  forearm.position.y = armLength * 0.24;
  root.add(forearm);
  const upperArm = capsule(0.5, armLength * 0.42, sleeve);
  upperArm.name = 'upper-arm';
  upperArm.position.y = armLength * 0.72;
  root.add(upperArm);
  const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.53, 0.11, 8, 16), sleeve);
  cuff.name = 'sleeve-cuff';
  cuff.rotation.x = Math.PI / 2;
  cuff.position.y = 0.05;
  root.add(cuff);

  const palm = capsule(0.54, 0.52, skin);
  palm.name = 'palm';
  palm.scale.set(0.82, 0.95, 0.7);
  palm.position.y = -0.3;
  root.add(palm);

  const fingerOffsets = [-0.36, -0.12, 0.12, 0.36];
  fingerOffsets.forEach((x, index) => {
    const bend = index % 2 === 0 ? 0.22 : 0.14;
    segment(root, `finger-${index + 1}-proximal`, x, -0.72, 0.02, bend, skin);
    const joint = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), skin);
    joint.name = `finger-${index + 1}-joint`;
    joint.position.set(x, -0.91, 0.02);
    root.add(joint);
    segment(root, `finger-${index + 1}-distal`, x + (index < 2 ? -0.02 : 0.02), -1.08, -0.03, -bend * 0.72, skin);
  });

  const thumbDirection = options.handSide ?? (to.x <= 0 ? -1 : 1);
  segment(root, 'thumb-proximal', thumbDirection * 0.55, -0.42, 0.03, -0.38, skin);
  const thumbJoint = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), skin);
  thumbJoint.name = 'thumb-joint';
  thumbJoint.position.set(thumbDirection * 0.66, -0.62, 0.02);
  root.add(thumbJoint);
  segment(root, 'thumb-distal', thumbDirection * 0.76, -0.82, 0.04, -0.64, skin);

  return root;
}

// Camera space: y is up and -z is into the screen. createArmWithHand puts the
// fingers below the wrist and the arm above it, so a first-person arm needs its
// elbow below and behind the wrist: the fingers then point up and into the view.
const FIRST_PERSON_ELBOW = new THREE.Vector3(0.16, -0.62, 0.77);

export function createFirstPersonHands(): FirstPersonHands {
  const group = new THREE.Group();
  group.name = 'first-person-hands';
  group.userData.handVisual = true;
  group.userData.raycastExcluded = true;
  group.renderOrder = 20;

  const wrist = new THREE.Vector3();
  const elbow = (side: -1 | 1) => new THREE.Vector3(FIRST_PERSON_ELBOW.x * side, FIRST_PERSON_ELBOW.y, FIRST_PERSON_ELBOW.z).multiplyScalar(2.4);
  const left = createArmWithHand(elbow(-1), wrist, { sleeveColor: 0x31535c, scale: 1, handSide: 1 });
  const right = createArmWithHand(elbow(1), wrist, { sleeveColor: 0x31535c, scale: 1, handSide: -1 });
  left.name = 'first-person-left-hand';
  right.name = 'first-person-right-hand';
  left.userData.handSide = 'left';
  right.userData.handSide = 'right';
  const leftProps = makeHeldProps();
  leftProps.visible = false;
  right.add(makeHeldProps());
  left.add(leftProps);
  group.add(left, right);
  group.visible = false;
  return { group, left, right };
}

export function handLayout(viewportWidth: number, pointerSide = 0, carrying = false): HandLayout {
  const narrow = viewportWidth <= 420;
  const scale = narrow ? 0.48 : 0.6;
  const y = narrow ? -1.72 : -1.58;
  const z = narrow ? -3.4 : -3.05;
  const leftX = narrow ? -0.85 : -2.2;
  const rightX = (narrow ? 0.85 : 2.2) + THREE.MathUtils.clamp(pointerSide, -1, 1) * (narrow ? 0.18 : 0.3);
  const carryLift = carrying ? 0.35 : 0;
  return {
    left: new THREE.Vector3(leftX, y + carryLift, z),
    right: new THREE.Vector3(rightX, y + carryLift, z - (carrying ? 0.12 : 0)),
    scale,
  };
}

export function reachProgress(elapsed: number, duration = 190): number {
  if (duration <= 0) return 1;
  const normalized = THREE.MathUtils.clamp(elapsed / duration, 0, 1);
  return normalized < 0.5 ? normalized * 2 : (1 - normalized) * 2;
}

function selectProp(arm: THREE.Group, tool: HandTool): void {
  const props = arm.getObjectByName('hand-held-props');
  if (!props) return;
  props.visible = Boolean(tool);
  props.children.forEach((child) => { child.visible = false; });
  const selected = tool === 'rail' ? 'prop-rail' : tool === 'cage-nut' ? 'prop-cage-nut' : tool ? `prop-${tool}` : null;
  if (selected) props.getObjectByName(selected)!.visible = true;
}

export function poseFirstPersonHands(hands: FirstPersonHands, options: FirstPersonHandsOptions): void {
  const layout = handLayout(options.viewportWidth, options.pointerSide, options.carrying);
  hands.left.position.copy(layout.left);
  hands.right.position.copy(layout.right);
  hands.left.scale.setScalar(layout.scale);
  hands.right.scale.setScalar(layout.scale);
  const reach = THREE.MathUtils.clamp(options.reach, 0, 1);
  hands.right.position.y += reach * 0.7;
  hands.right.position.z -= reach * 0.45;
  // Tilt on top of the resting pose; writing rotation.x would erase that pose.
  for (const arm of [hands.left, hands.right]) {
    const rest = (arm.userData.restPose ??= arm.quaternion.clone()) as THREE.Quaternion;
    arm.quaternion.copy(rest);
  }
  hands.right.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(SIDE, -reach * 0.12));
  selectProp(hands.right, options.tool);
  selectProp(hands.left, null);
  hands.group.visible = options.visible;
}

export function handToolForSelection(tool: string | null, cableInHand: boolean): HandTool {
  if (cableInHand) return 'cable';
  if (tool === 'cage-nut' || tool === 'screwdriver' || tool === 'remove') return tool;
  if (tool === 'rail-left' || tool === 'rail-right') return 'rail';
  return null;
}
