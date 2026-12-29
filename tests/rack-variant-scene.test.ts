import type * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { createState as createCState } from '../src/lessons/c/engine';
import { applyFocusVisibility, focusedDeviceMoved, makeScene, reconcileScene, updateCablingScene } from '../src/lessons/c/scene/RackScene';
import { createState as createDState } from '../src/lessons/d/engine';
import { apply as applyF, createState as createFState } from '../src/lessons/f/engine';
import type { Action as FAction } from '../src/lessons/f/types';
import { apply as applyG, createState as createGState } from '../src/lessons/g/engine';
import type { Action as GAction } from '../src/lessons/g/types';

beforeAll(() => {
  const context = { font: '', measureText: (text: string) => ({ width: text.length * 10 }), clearRect() {}, fillText() {} };
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { configurable: true, value: () => context });
});

describe('rack scene lesson variants', () => {
  it('only builds G power indicators and power plugs', () => {
    const states = [
      ['c', createCState()],
      ['d', createDState()],
      ['f', createFState()],
      ['g', createGState()],
    ] as const;
    for (const [variant, state] of states) {
      const sceneData = makeScene(variant);
      updateCablingScene(sceneData, state, variant);
      const names: string[] = [];
      sceneData.scene.traverse((object) => names.push(object.name));
      const powerPlugNames = names.filter((name) => name.startsWith('cable-plug:') && /-psu[12]:/.test(name));
      if (variant === 'g') {
        expect(names).toContain('pdu-a-input-lamp');
        expect(names).toContain('pdu-a-breaker-lever');
        expect(names).toContain('psu-power-led');
        expect(powerPlugNames.length).toBeGreaterThan(0);
      } else {
        expect(names.some((name) => name.endsWith('-input-lamp'))).toBe(false);
        expect(names.some((name) => name.endsWith('-breaker-lever'))).toBe(false);
        expect(names).not.toContain('psu-power-led');
        expect(powerPlugNames).toEqual([]);
      }
    }
  });

  it.each([
    ['d', createDState()],
    ['f', createFState()],
    ['g', createGState()],
  ] as const)('keeps showing the picked server in lesson %s after every action', (variant, state) => {
    const sceneData = makeScene(variant);
    reconcileScene(sceneData, state, null, variant);
    applyFocusVisibility(sceneData, 'selected-server-rear', 'srv-db01');
    for (let round = 0; round < 2; round += 1) reconcileScene(sceneData, state, null, variant);
    const shown = sceneData.scene.children.filter((child) => child.name.startsWith('device:') && child.visible).map((child) => child.name);
    expect(shown).toEqual(['device:srv-db01']);
    const cables = sceneData.cablingGroup.children.filter((child) => child.name.startsWith('cable-label:') && child.visible).map((child) => child.name);
    expect(cables.length).toBeGreaterThan(0);
    expect(cables.every((name) => name.startsWith('cable-label:db01-'))).toBe(true);
  });

  it('leaves the close view of a server once that server slides out, and only then', () => {
    let state = createFState();
    for (const cable of ['psu1', 'psu2', 'nic1']) state = applyF(state, { type: 'disconnect_cable', cableId: `db01-${cable}` } as FAction).state;
    const before = state;
    for (const side of ['left', 'right'] as const) state = applyF(state, { type: 'unfasten_ear', side, deviceId: 'srv-db01' }).state;
    expect(focusedDeviceMoved('srv-db01', before, state)).toBe(false);
    const out = applyF(state, { type: 'slide_server', to: 'out', deviceId: 'srv-db01' });
    expect(out.ok).toBe(true);
    expect(focusedDeviceMoved('srv-db01', state, out.state)).toBe(true);
    expect(focusedDeviceMoved('srv-fs01', state, out.state)).toBe(false);
    expect(focusedDeviceMoved(null, state, out.state)).toBe(false);
  });

  it('shows the breaker lever down and the lamp dark after a trip, and a dark light on the loose power supply', () => {
    let state = createGState();
    const sceneData = makeScene('g');
    const look = () => {
      reconcileScene(sceneData, state, null, 'g');
      const colour = (name: string) => ((sceneData.scene.getObjectByName(name) as THREE.Mesh).material as THREE.MeshBasicMaterial).color.getHex();
      const led = (id: string) => ((sceneData.endpointMap.get(id)!.getObjectByName('psu-power-led') as THREE.Mesh).material as THREE.MeshBasicMaterial).color.getHex();
      return { lampA: colour('pdu-a-input-lamp'), lampB: colour('pdu-b-input-lamp'), leverB: sceneData.scene.getObjectByName('pdu-b-breaker-lever')!.position.y, markB: sceneData.scene.getObjectByName('pdu-b-breaker-mark')!.visible, web02: [led('srv-web02-psu1'), led('srv-web02-psu2')] };
    };
    const start = look();
    expect(start.lampA).toBe(start.lampB);
    expect(start.web02[0]).not.toBe(start.web02[1]);
    expect(start.markB).toBe(false);
    for (const action of [
      { type: 'disconnect_cable', cableId: 'db01-psu2' }, { type: 'connect_cable', first: 'db01-psu2', second: 'pdu-b-outlet-2' },
      { type: 'disconnect_cable', cableId: 'srv-web02-psu2' }, { type: 'connect_cable', first: 'srv-web02-psu2', second: 'pdu-b-outlet-12' },
      { type: 'cut_feed' },
    ] as GAction[]) state = applyG(state, action).state;
    const tripped = look();
    expect(tripped.lampA).not.toBe(start.lampA);
    expect(tripped.lampB).not.toBe(start.lampB);
    expect(tripped.leverB).toBeLessThan(start.leverB);
    expect(tripped.markB).toBe(true);
  });
});
