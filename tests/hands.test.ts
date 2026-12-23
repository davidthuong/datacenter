import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  createFirstPersonHands,
  handLayout,
  handToolForSelection,
  poseFirstPersonHands,
  reachProgress,
} from '../src/lessons/c/scene/hands';

describe('first-person hands', () => {
  it('keeps both hands low and leaves a smaller phone-safe layout', () => {
    const wide = handLayout(1366, 0);
    const narrow = handLayout(390, 1);
    expect(wide.left.y).toBeLessThan(-1);
    expect(narrow.scale).toBeLessThan(wide.scale);
    expect(Math.abs(narrow.right.x)).toBeLessThan(Math.abs(wide.right.x));
  });

  it.each([
    [1366, 3],
    [390, 0.8],
  ])('puts both hands inside a %i px wide view, fingers up and forearms leaving the bottom edge', (width, aspect) => {
    const camera = new THREE.PerspectiveCamera(60, aspect, 0.1, 440);
    const hands = createFirstPersonHands();
    camera.add(hands.group);
    poseFirstPersonHands(hands, { visible: true, viewportWidth: width, pointerSide: 0, carrying: false, tool: null, reach: 0 });
    camera.updateMatrixWorld(true);
    for (const arm of [hands.left, hands.right]) {
      const screen = (name: string) => arm.getObjectByName(name)!.getWorldPosition(new THREE.Vector3()).project(camera);
      const palm = screen('palm');
      const tip = screen('finger-2-distal');
      expect(Math.abs(tip.x)).toBeLessThan(0.9);
      expect(tip.y).toBeGreaterThan(palm.y);
      expect(tip.y).toBeGreaterThan(-0.85);
      expect(tip.y).toBeLessThan(0);
      expect(screen('upper-arm').y).toBeLessThan(-1);
    }
  });

  it('leans the right hand toward the pointer without crossing the target centre', () => {
    const left = handLayout(1366, -1);
    const right = handLayout(1366, 1);
    expect(right.right.x).toBeGreaterThan(left.right.x);
    expect(right.right.x).toBeLessThan(3);
  });

  it('maps selected rack tools and cable plugs to the right hand', () => {
    expect(handToolForSelection('rail-left', false)).toBe('rail');
    expect(handToolForSelection('screwdriver', false)).toBe('screwdriver');
    expect(handToolForSelection(null, true)).toBe('cable');
    expect(handToolForSelection('helper', false)).toBeNull();
  });

  it('uses a bounded reach pulse for on-demand frames', () => {
    expect(reachProgress(0)).toBe(0);
    expect(reachProgress(95)).toBe(1);
    expect(reachProgress(190)).toBe(0);
    expect(reachProgress(1000)).toBe(0);
  });

  it('marks every hand mesh as a non-interactive visual and poses props without changing the rig root', () => {
    const hands = createFirstPersonHands();
    const original = hands.group.position.clone();
    poseFirstPersonHands(hands, { visible: true, viewportWidth: 800, pointerSide: 0.8, carrying: false, tool: 'screwdriver', reach: 0.5 });
    expect(hands.group.visible).toBe(true);
    expect(hands.group.userData.raycastExcluded).toBe(true);
    expect(hands.right.getObjectByName('hand-held-props')?.visible).toBe(true);
    expect(hands.right.getObjectByName('hand-held-props')?.getObjectByName('prop-screwdriver')?.visible).toBe(true);
    expect(hands.group.position).toEqual(original);
    let visualCount = 0;
    hands.group.traverse((node) => {
      if (node.userData.handVisual) visualCount += 1;
    });
    expect(visualCount).toBeGreaterThan(10);
    expect(hands.right.getObjectByName('tapered-forearm')).toBeTruthy();
    expect(hands.right.getObjectByName('sleeve-cuff')).toBeTruthy();
    expect(hands.right.getObjectByName('palm')).toBeTruthy();
    expect(hands.right.getObjectByName('thumb-joint')).toBeTruthy();
    expect(hands.right.getObjectByName('finger-4-joint')).toBeTruthy();
  });
});
