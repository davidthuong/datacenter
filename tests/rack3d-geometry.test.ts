import { describe, expect, it } from 'vitest';
import {
  EIA310_HOLE_OFFSETS_INCHES,
  EQUIPMENT_WIDTH_INCHES,
  RACK_HEIGHT_U,
  SERVER_DEPTH,
  holeHeightInches,
  holeSpacingInches,
  postZ,
  rackTargetIds,
  stagingLayoutBoxes,
  targetCenterInches,
  topUnitCenterOffsetInches,
  DELIVERY_SLOT_DATA,
} from '../src/lessons/c/scene/geometry';
import { getServerModel, portInsideRearFace, serverHeightInches } from '../src/equipment/server-catalog';
import { PDU_LAYOUT_HEIGHT } from '../src/lessons/c/scene/cabling';

describe('rack 3D geometry', () => {
  it('models a 42U rack with three EIA-310 holes per U', () => {
    expect(RACK_HEIGHT_U).toBe(42);
    expect(EIA310_HOLE_OFFSETS_INCHES).toEqual({ 1: 0.25, 2: 0.875, 3: 1.5 });
    expect(holeHeightInches(14, 1)).toBeCloseTo(23.0);
    expect(holeHeightInches(14, 3)).toBeCloseTo(24.25);
  });

  it('keeps adjacent holes at their real vertical spacing', () => {
    expect(holeSpacingInches(14, 1, 14, 2)).toBeCloseTo(0.625);
    expect(holeSpacingInches(14, 2, 14, 3)).toBeCloseTo(0.625);
    expect(holeSpacingInches(14, 3, 15, 1)).toBeCloseTo(0.5);
  });

  it('provides stable target ids for all rack posts and mechanical targets', () => {
    const ids = rackTargetIds();
    expect(ids).toContain('nut:front-left:14:1');
    expect(ids).toContain('nut:rear-right:14:3');
    expect(ids).toContain('rail:left:14');
    expect(ids).toContain('rail:right:14');
    expect(ids).toContain('server:cart');
    expect(ids).toContain('server:rails');
    expect(ids).toContain('ear:left');
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('centers a target on its post or unit instead of encoding the answer in geometry', () => {
    const left = targetCenterInches('nut:front-left:14:1');
    const right = targetCenterInches('nut:front-right:14:1');
    expect(left.y).toBe(right.y);
    expect(left.x).toBeLessThan(right.x);
  });

  it('gives the server realistic depth relative to its equipment width', () => {
    expect(SERVER_DEPTH).toBeGreaterThanOrEqual(EQUIPMENT_WIDTH_INCHES * 1.4);
  });

  it('keeps front-to-rear post spacing within two inches of server depth', () => {
    expect(Math.abs(Math.abs(postZ['front-left'] - postZ['rear-left']) - SERVER_DEPTH)).toBeLessThanOrEqual(2);
  });

  it('places ear targets at the top U and keeps catalogue rear ports inside 1U and 4U faces', () => {
    expect(topUnitCenterOffsetInches(1)).toBeCloseTo(0);
    expect(topUnitCenterOffsetInches(2)).toBeCloseTo(0.875);
    expect(topUnitCenterOffsetInches(4)).toBeCloseTo(2.625);
    for (const modelId of ['nebula-n1-general', 'nebula-s4-storage'] as const) {
      const model = getServerModel(modelId)!;
      expect(serverHeightInches(model)).toBeGreaterThan(0);
      for (const [port, offset] of Object.entries(model.rearPorts)) expect(portInsideRearFace(model, offset), `${modelId}:${port}`).toBe(true);
    }
  });

  it('keeps the four delivery shelf slots vertically disjoint', () => {
    const slots = Object.entries(DELIVERY_SLOT_DATA);
    for (let first = 0; first < slots.length; first += 1) for (let second = first + 1; second < slots.length; second += 1) {
      const [firstId, firstSlot] = slots[first];
      const [secondId, secondSlot] = slots[second];
      // Separate tables: footprints must not touch, whichever axis keeps them apart.
      const apart = Math.abs(firstSlot.x - secondSlot.x) >= 20 || Math.abs(firstSlot.z - secondSlot.z) >= 30;
      expect(apart, `${firstId} / ${secondId}`).toBe(true);
    }
  });

  it('stands the full-height stored PDU strips on the floor, not through it', () => {
    const pduBoxes = stagingLayoutBoxes('wide').filter((box) => box.id.startsWith('pdu-'));
    expect(pduBoxes).toHaveLength(2);
    for (const box of pduBoxes) {
      expect(box.size.y).toBeCloseTo(PDU_LAYOUT_HEIGHT);
      expect(box.center.y - box.size.y / 2).toBeGreaterThanOrEqual(0);
      expect(box.center.y - box.size.y / 2).toBeLessThan(1);
    }
  });

  it('keeps the shelf devices, rack, cart, and idle helper pairwise disjoint in both layouts', () => {
    for (const layout of ['wide', 'narrow'] as const) {
      const boxes = stagingLayoutBoxes(layout);
      for (let firstIndex = 0; firstIndex < boxes.length; firstIndex += 1) {
        for (let secondIndex = firstIndex + 1; secondIndex < boxes.length; secondIndex += 1) {
          const first = boxes[firstIndex];
          const second = boxes[secondIndex];
          const overlaps = (axis: 'x' | 'y' | 'z') => Math.abs(first.center[axis] - second.center[axis]) * 2 < first.size[axis] + second.size[axis];
          expect(overlaps('x') && overlaps('y') && overlaps('z'), `${layout}: ${first.id} overlaps ${second.id}`).toBe(false);
        }
      }
    }
  });
});
