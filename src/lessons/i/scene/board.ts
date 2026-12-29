import * as THREE from 'three';
import { boardOrder } from '../scenario';
import type { Dimm, SlotId } from '../types';
import { box, COLORS, group, label, material, picture, target, type Targets } from './parts';
import { CPU_X, SLOT } from './framing';

export interface SlotModel { root: THREE.Group; levers: [THREE.Group, THREE.Group] }
export interface BoardModel { root: THREE.Group; slots: Record<SlotId, SlotModel>; shroud: THREE.Group }

const isWhite = (slot: SlotId) => Number(slot[1]) <= 4;
const FLOOR = -1.5;

/** Distance of a slot from the centre of its CPU: four on the left, four on the right. */
export function slotX(slot: SlotId): number {
  const cpu = slot[0] as 'A' | 'B';
  const index = boardOrder[cpu].indexOf(slot);
  return CPU_X[cpu] + (index < 4 ? -(SLOT.first + (3 - index) * SLOT.pitch) : SLOT.first + (index - 4) * SLOT.pitch);
}

function createSlot(parent: THREE.Object3D, slot: SlotId, targets: Targets): SlotModel {
  const root = group(parent, `slot-${slot}`, [slotX(slot), FLOOR, SLOT.z]);
  box(root, [0.44, 0.36, SLOT.length], [0, 0.2, 0], COLORS.dark, { metalness: 0.1 });
  box(root, [0.1, 0.02, SLOT.length - 0.5], [0, 0.39, 0], COLORS.steel);
  const levers = ([-1, 1] as const).map((side) => {
    const lever = group(root, `lever-${slot}-${side}`, [0, 0.3, side * (SLOT.length / 2 + 0.02)]);
    const color = isWhite(slot) ? COLORS.white : COLORS.dark;
    box(lever, [0.46, 1.05, 0.2], [0, 0.45, 0], color, { metalness: 0.05, roughness: 0.7 });
    box(lever, [0.46, 0.16, 0.46], [0, 0.95, side * 0.12], color, { metalness: 0.05, roughness: 0.7 });
    return lever;
  }) as [THREE.Group, THREE.Group];
  label(root, slot, [0, 0.55, SLOT.length / 2 + 1.25], [0.58, 0.36], isWhite(slot) ? '#ffffff' : '#9fb4b6');
  target(targets, root, `slot-${slot}`, { size: [SLOT.pitch - 0.04, 1.9, SLOT.length + 1.9], at: [0, 1.5, 0.3] });
  return { root, levers };
}

function createShroud(parent: THREE.Object3D, targets: Targets): THREE.Group {
  const shroud = group(parent, 'shroud', [0, 0, 1]);
  const plastic = { metalness: 0.05, roughness: 0.75 };
  box(shroud, [16.9, 0.14, 8.6], [0, 1.28, 0], COLORS.shroud, plastic);
  for (const x of [-8.4, 0, 8.4]) box(shroud, [0.14, 2.5, 8.6], [x, 0.02, 0], COLORS.shroud, plastic);
  for (let rib = -7; rib <= 7; rib += 2) box(shroud, [0.12, 0.1, 8.2], [rib, 1.4, 0], 0x5b6f74, plastic);
  for (const x of [-6.4, 6.4]) box(shroud, [1.5, 0.12, 0.9], [x, 1.46, 3.2], COLORS.touch, plastic);
  label(shroud, 'TẤM DẪN GIÓ', [0, 1.7, 0], [6.4, 0.9]);
  target(targets, shroud, 'shroud', { size: [8.3, 0.6, 8.6], at: [CPU_X.A, 1.6, 0] }, { size: [8.3, 0.6, 8.6], at: [CPU_X.B, 1.6, 0] });
  return shroud;
}

/** Everything under the lid of SRV-APP05, seen with the front of the server at the bottom. */
export function createBoard(parent: THREE.Object3D, targets: Targets): BoardModel {
  const root = group(parent, 'board');
  box(root, [17, 0.08, 18], [0, FLOOR, -1.4], COLORS.board, { metalness: 0.15 });
  box(root, [16.8, 2.6, 0.2], [0, -0.2, 11.6], COLORS.board, { metalness: 0.15 });
  for (let fan = 0; fan < 6; fan += 1) {
    const x = -7 + fan * 2.8;
    box(root, [2.5, 2.6, 1.6], [x, -0.2, 9.2], COLORS.frameDark, { metalness: 0.1 });
    box(root, [1.5, 0.08, 0.5], [x, 1.14, 9.2], COLORS.touch, { metalness: 0.05 });
    const rotor = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.1, 20), material(COLORS.steel));
    rotor.rotation.x = Math.PI / 2;
    rotor.position.set(x, -0.2, 8.36);
    root.add(rotor);
  }
  for (const x of [-6, -1.5, 3, 7]) box(root, [2.8, 0.9, 3.4], [x, -1, -8], COLORS.chassisDark);
  for (const [cpu, name] of [['A', 'CPU1'], ['B', 'CPU2']] as const) {
    const sink = group(root, name, [CPU_X[cpu], FLOOR, SLOT.z]);
    box(sink, [2.5, 0.5, 4.2], [0, 0.3, 0], COLORS.steel, { metalness: 0.7 });
    for (let fin = -5; fin <= 5; fin += 1) box(sink, [0.09, 1.5, 4.1], [fin * 0.235, 1.25, 0], COLORS.silver, { metalness: 0.75 });
    label(sink, name, [0, 2.2, 0], [1.9, 0.6], '#7af0bd');
    target(targets, sink, `zoom-${name.toLowerCase()}`, { size: [8.2, 1.8, SLOT.length + 1.9], at: [0, 1.6, 0.3] });
  }
  const slots = Object.fromEntries([...boardOrder.A, ...boardOrder.B].map((slot) => [slot, createSlot(root, slot, targets)])) as Record<SlotId, SlotModel>;
  return { root, slots, shroud: createShroud(parent, targets) };
}

/** A memory module lying along z, standing on its contacts. Good and bad ones look the same. */
export function createModule(dimm: Dimm): THREE.Group {
  const root = new THREE.Group();
  root.name = `module-${dimm.id}`;
  box(root, [0.16, 1.2, 5.2], [0, 0.6, 0], COLORS.module, { metalness: 0.1 });
  box(root, [0.18, 0.14, 5], [0, 0.07, 0], COLORS.amber, { metalness: 0.7 });
  for (let chip = 0; chip < 9; chip += 1) box(root, [0.34, 0.62, 0.44], [0, 0.66, -2.24 + chip * 0.56], COLORS.chip, { metalness: 0.1 });
  box(root, [0.36, 0.12, 3.4], [0, 1.18, 0], COLORS.white, { metalness: 0, roughness: 0.9 });
  return root;
}

/** The drawing printed on the lid. */
export function boardMap(): THREE.CanvasTexture {
  return picture(1024, 520, (context) => {
    context.fillStyle = '#e8efec';
    context.fillRect(0, 0, 1024, 520);
    context.strokeStyle = '#1d343c';
    context.fillStyle = '#1d343c';
    context.lineWidth = 4;
    context.strokeRect(10, 10, 1004, 500);
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.font = '700 34px ui-monospace, Consolas, monospace';
    context.fillText('SƠ ĐỒ BO MẠCH · NHÌN TỪ TRÊN XUỐNG', 512, 46);
    const x = (inches: number) => 512 + inches * 57;
    for (const cpu of ['A', 'B'] as const) {
      context.strokeRect(x(CPU_X[cpu]) - 62, 150, 124, 170);
      context.fillText(cpu === 'A' ? 'CPU1' : 'CPU2', x(CPU_X[cpu]), 235);
      for (const slot of boardOrder[cpu]) {
        const middle = x(slotX(slot));
        if (isWhite(slot)) context.strokeRect(middle - 10, 100, 20, 270);
        else context.fillRect(middle - 11, 99, 22, 272);
        context.font = '700 25px ui-monospace, Consolas, monospace';
        context.fillText(slot, middle, 394);
        context.font = '700 34px ui-monospace, Consolas, monospace';
      }
    }
    context.font = '600 28px ui-monospace, Consolas, monospace';
    context.fillText('Lẫy trắng: 1–4   Lẫy đen: 5–8', 512, 440);
    context.fillText('▼ MẶT TRƯỚC ▼', 512, 482);
  });
}
