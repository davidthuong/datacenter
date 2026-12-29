import { describe, expect, it } from 'vitest';
import { apply, createState } from '../src/lessons/i/engine';
import { evaluate } from '../src/lessons/i/grading';
import { nextStep } from '../src/lessons/i/hints';
import { slotIds } from '../src/lessons/i/scenario';
import type { Action, State } from '../src/lessons/i/types';
import { BMC05, BMC06, cord, opened, page, press, pull, put, restarted, Run, shutDown, swapped } from './lesson-i-run';

const level3 = (run: Run) => nextStep(run.state).hints[2];

/** Does literally what level 3 says until nothing is left. */
function follow(state: State): { state: State; steps: number } {
  for (let steps = 0; steps < 80; steps += 1) {
    const { hints, actions } = nextStep(state);
    expect(new Set(hints).size).toBe(3);
    expect(hints.join('\n')).not.toMatch(/undefined|null|\[object/);
    if (!actions.length) return { state, steps };
    for (const action of actions) {
      if (action.type === 'command') expect(hints[2].split('\n')).toContain(action.line);
      const result = apply(state, action);
      expect(result.ok, `${JSON.stringify(action)}: ${result.output}\n${hints[2]}`).toBe(true);
      state = result.state;
    }
  }
  throw new Error(`more than 80 steps, now at: ${nextStep(state).hints[2]}`);
}

describe('Lesson I hints', () => {
  it('lead from the start to a passed lesson without a mistake', () => {
    const { state, steps } = follow(createState());
    expect(evaluate(state).passed).toBe(true);
    expect(state.incidents).toEqual([]);
    expect(steps).toBeLessThan(40);
  });

  const situations: [string, () => Run, RegExp][] = [
    ['the BMC of the other server is open', () => new Run().act(BMC06), /10\.20\.40\.65/],
    ['users are still on the machine', () => new Run().act(BMC05, page('log'), page('memory')).run('lb drain srv-app05'), /wait 10/],
    ['the terminal is on the other server', () => new Run().act(BMC05, page('log'), page('memory')).run('ssh srv-app06'), /exit$/],
    ['SRV-APP06 lost a cord', () => new Run().act(cord('app06', 2)), /PSU2 của SRV-APP06/],
    ['SRV-APP06 is off', () => new Run().act(press('app06')), /nút nguồn của SRV-APP06/],
    ['SRV-APP06 left the pool', () => new Run().run('lb drain srv-app06'), /lb enable srv-app06/],
    ['the machine was pulled out with its cords in', () => shutDown().act({ type: 'slide_out', server: 'app05' }), /đẩy máy vào/],
    ['the strap is missing', () => shutDown().act(cord('app05', 1), cord('app05', 2), { type: 'slide_out', server: 'app05' }, { type: 'remove_lid' }), /vòng chống tĩnh điện/],
    ['a wrong module is in the hand', () => opened().act({ type: 'take_dimm', dimm: 'new-l32' }), /mặt bàn/],
    ['the bad module is in the hand', () => opened().act(...pull('A3')), /khay linh kiện hỏng/],
    ['the wrong module is in the slot', () => swapped('new-r16'), /khe A3 để mở lẫy/],
    ['the module is still loose', () => opened().act(...pull('A3'), { type: 'put_dimm', place: 'faulty-bin' }, { type: 'take_dimm', dimm: 'new-r32' }, { type: 'insert_dimm', slot: 'A3' }), /Ấn xuống/],
    ['the module went into a black slot', () => opened().act(...put('new-r32', 'A7')), /khe A3 để mở lẫy|khe A7 để mở lẫy/],
    ['the lid was closed without the shroud', () => swapped().act({ type: 'replace_lid' }), /mở/],
    ['the machine stopped at the check', () => restarted(swapped('new-l32')), /nút nguồn của SRV-APP05 để tắt/],
    ['nobody looked at the memory yet', () => restarted(swapped()), /10\.20\.40\.65/],
    ['the machine joined the pool unchecked', () => restarted(swapped().run('lb enable srv-app05')).act(BMC05, page('memory'), page('log'), { type: 'handle_log' }), /lb drain srv-app05/],
    ['the bad module lies among the good ones', () => restarted(opened().act(...pull('A3'), { type: 'put_dimm', place: 'table' }, ...put('new-r32', 'A3'))), /NB-M32R · từ khe A3/],
  ];
  it.each(situations)('know what to do when %s, and still reach the end', (_name, create, expected) => {
    const run = create();
    expect(level3(run)).toMatch(expected);
    const { state } = follow(run.state);
    const lasting = new Set(evaluate(state).criteria.filter((item) => !item.passed).map((item) => item.id));
    for (const id of ['memory', 'verified', 'log', 'faulty-part', 'note']) expect(lasting.has(id), id).toBe(false);
  });

  it('lead out of any mess: random moves first, then the hints', () => {
    let seed = 7;
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
    const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
    const move = (): Action => pick<() => Action>([
      () => ({ type: 'command', line: pick(['lb drain srv-app05', 'lb enable srv-app05', 'lb drain srv-app06', 'ssh srv-app05', 'ssh srv-app06', 'exit', 'sudo reboot', 'sudo poweroff', 'wait 7']) }),
      () => pick([BMC05, BMC06]),
      () => page(pick(['overview', 'log', 'memory', 'power'] as const)),
      () => ({ type: 'bmc_power', op: pick(['on', 'soft', 'force', 'reset'] as const) }),
      () => press(pick(['app05', 'app05', 'app06'] as const)),
      () => cord(pick(['app05', 'app05', 'app06'] as const), pick([1, 2] as const), random() < 0.4),
      () => ({ type: pick(['slide_out', 'slide_out', 'slide_in'] as const), server: 'app05' }),
      () => ({ type: pick(['remove_lid', 'remove_lid', 'remove_shroud', 'remove_shroud', 'replace_lid', 'replace_shroud'] as const) }),
      () => ({ type: pick(['release_dimm', 'pull_dimm', 'insert_dimm', 'press_dimm'] as const), slot: pick([...slotIds, 'A3', 'A3', 'A7'] as const) }),
      () => ({ type: 'take_dimm', dimm: pick(['new-r32', 'new-l32', 'new-r16', 'dimm-a3', 'dimm-b2']) }),
      () => ({ type: 'put_dimm', place: pick(['table', 'faulty-bin'] as const) }),
    ])();
    for (let walk = 0; walk < 60; walk += 1) {
      let state = walk % 2 ? opened().state : createState();
      for (let tries = 0; tries < 80; tries += 1) state = apply(state, move()).state;
      expect(follow(state).state.ticket.status).toBe('closed');
    }
  });
});
