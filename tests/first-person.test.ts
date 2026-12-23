import { describe, expect, it } from 'vitest';
import {
  FIRST_PERSON_DEFAULT_EYE_Y,
  FIRST_PERSON_MAX_EYE_Y,
  FIRST_PERSON_MIN_EYE_Y,
  FIRST_PERSON_DEFAULT,
  carryPlaneDistance,
  clampFirstPersonPosition,
  createFirstPersonState,
  defaultCollisionBoxes,
  firstPersonDirection,
  firstPersonPreset,
  frontStandingZ,
  isFirstPersonEditableTarget,
  lookFirstPerson,
  moveFirstPerson,
  stepFirstPerson,
} from '../src/lessons/c/scene/first-person';

describe('first-person rack navigation', () => {
  it('starts at human eye height and beyond the pulled-out server', () => {
    const state = createFirstPersonState();
    expect(state.eyeY).toBe(FIRST_PERSON_DEFAULT_EYE_Y);
    expect(state.z).toBeGreaterThan(frontStandingZ());
  });

  it('restores a saved position while clamping eye height and pitch', () => {
    const state = createFirstPersonState({ x: 4, z: -30, eyeY: 100, pitch: 4 });
    expect(state.x).toBe(4);
    expect(state.z).toBe(-30);
    expect(state.eyeY).toBe(FIRST_PERSON_MAX_EYE_Y);
    expect(state.pitch).toBeLessThan(1.1);
    expect(createFirstPersonState({ eyeY: 0 }).eyeY).toBe(FIRST_PERSON_MIN_EYE_Y);
  });

  it('moves forward in the direction the learner is looking', () => {
    const state = { ...FIRST_PERSON_DEFAULT, yaw: Math.PI / 2 };
    const direction = firstPersonDirection(state.yaw);
    const moved = moveFirstPerson(state, { forward: 1 }, 1, [], 10);
    expect(direction.x).toBeCloseTo(-1);
    expect(moved.x).toBeCloseTo(state.x - 10);
  });

  it('slides along a rack edge instead of walking through the rack', () => {
    const boxes = defaultCollisionBoxes({ includeCart: true, includeShelf: true });
    const stopped = clampFirstPersonPosition(0, 0, boxes);
    expect(Math.abs(stopped.x)).toBeGreaterThan(13.5);
    const fromFront = createFirstPersonState({ x: 0, z: 40, yaw: 0 });
    const slid = moveFirstPerson(fromFront, { forward: 1, strafe: 1 }, 2, boxes, 10);
    expect(slid.z).toBeGreaterThan(15.65);
    expect(slid.x).toBeGreaterThan(fromFront.x);
  });

  it('keeps stepping and crouching within the floor and eye limits', () => {
    const crouched = stepFirstPerson(createFirstPersonState({ z: 40 }), 100, defaultCollisionBoxes({ includeCart: true }));
    expect(crouched.z).toBeLessThanOrEqual(60 - 1.45);
    const raised = moveFirstPerson({ ...FIRST_PERSON_DEFAULT, eyeY: FIRST_PERSON_MAX_EYE_Y }, { vertical: 1 }, 10);
    expect(raised.eyeY).toBe(FIRST_PERSON_MAX_EYE_Y);
  });

  it('faces the selected object without hiding the scene', () => {
    const rear = firstPersonPreset('server-rear');
    expect(rear.z).toBeLessThan(0);
    expect(Math.abs(rear.yaw)).toBeCloseTo(Math.PI);
    const pdu = firstPersonPreset('pdu-a');
    expect(pdu.x).toBeLessThan(0);
    expect(pdu.z).toBeLessThan(0);
  });

  it('clamps look pitch and drags the view along with the pointer', () => {
    const looked = lookFirstPerson(FIRST_PERSON_DEFAULT, 20, -200);
    expect(looked.yaw).toBeGreaterThan(FIRST_PERSON_DEFAULT.yaw);
    expect(looked.pitch).toBe(1.05);
  });

  it('aims every preset so its subject is inside the 60 degree view', () => {
    const heights: Array<[Parameters<typeof firstPersonPreset>[0], number[]]> = [
      ['front', [2, 44]], ['rack', [1, 73]], ['server-rear', [23, 26]], ['fs01-rear', [16, 19]], ['db01-rear', [7, 10]], ['sw-core', [37, 39]],
    ];
    for (const [preset, ys] of heights) {
      const spot = firstPersonPreset(preset);
      const face = Math.abs(spot.z) - 14;
      for (const y of ys) {
        const angle = Math.atan2(spot.eyeY - y, face);
        expect(Math.abs(angle - spot.pitch), `${preset} y=${y}`).toBeLessThanOrEqual(Math.PI / 6 + 0.02);
      }
    }
  });

  it('stands clear of a pulled-out server in the front close-up, and stays on the current face', () => {
    expect(firstPersonPreset('close', { ...FIRST_PERSON_DEFAULT, z: 40 }).z).toBeGreaterThan(frontStandingZ() + 4);
    expect(firstPersonPreset('close', { ...FIRST_PERSON_DEFAULT, z: -40 }).z).toBeLessThan(-14);
  });

  it('keeps a carried device in front of the learner, not behind the rack or the learner', () => {
    expect(carryPlaneDistance({ x: 0, z: 44 }, { x: 0, z: -1 }, 20)).toBe(24);
    expect(carryPlaneDistance({ x: 0, z: -44 }, { x: 0, z: 1 }, 20)).toBe(24);
    expect(carryPlaneDistance({ x: 0, z: 18 }, { x: 0, z: -1 }, 20)).toBe(12);
  });

  it('does not start walking from editable controls or an open guide', () => {
    const input = document.createElement('input');
    document.body.append(input);
    expect(isFirstPersonEditableTarget(input)).toBe(true);
    expect(isFirstPersonEditableTarget(document.body, true)).toBe(true);
    expect(isFirstPersonEditableTarget(document.body)).toBe(false);
    expect(isFirstPersonEditableTarget(window)).toBe(false);
    expect(isFirstPersonEditableTarget(document)).toBe(false);
    input.remove();
  });
});
