import { beforeAll, describe, expect, it } from 'vitest';
import { createState as createCState } from '../src/lessons/c/engine';
import { makeScene, updateCablingScene } from '../src/lessons/c/scene/RackScene';
import { createState as createDState } from '../src/lessons/d/engine';
import { createState as createFState } from '../src/lessons/f/engine';
import { createState as createGState } from '../src/lessons/g/engine';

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
});
