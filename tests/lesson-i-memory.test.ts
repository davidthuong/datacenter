import { describe, expect, it } from 'vitest';
import { apply, createState, runCommand } from '../src/lessons/i/engine';
import { Run } from './lesson-i-run';

function prepareForMemory(run = new Run()): Run {
  return run.run('lb drain srv-app05', 'wait 42').act(
    { type: 'press_power', server: 'app05' },
    { type: 'unplug_cord', server: 'app05', psu: 1 },
    { type: 'unplug_cord', server: 'app05', psu: 2 },
    { type: 'slide_out', server: 'app05' },
    { type: 'remove_lid' },
    { type: 'remove_shroud' },
    { type: 'set_strap', on: true },
  );
}

describe('lesson I memory check', () => {
  it('starts APP05 with 224 GB and a disabled A3', () => {
    const state = createState();
    expect(state.servers.app05.memory.totalGb).toBe(224);
    expect(state.servers.app05.memory.slots.A3.status).toBe('disabled');
    expect(state.servers.app05.memory.slots.A3.dimm?.partNumber).toBe('NB-M32R');
  });

  it('shows all 16 slots in order after dmidecode', () => {
    const state = createState();
    const result = runCommand(state, 'ssh srv-app05');
    expect(result.ok).toBe(true);
    const output = runCommand(result.state, 'sudo dmidecode -t memory').output;
    expect(output.indexOf('Locator: A1')).toBeLessThan(output.indexOf('Locator: A2'));
    expect(output.indexOf('Locator: A8')).toBeLessThan(output.indexOf('Locator: B1'));
    expect(output).toContain('Size: No Module Installed');
    expect(output).toContain('Configured Memory Speed: Unknown');
  });

  it('replaces the faulty A3 with a matching module and boots to 256 GB', () => {
    const run = prepareForMemory();
    run.act(
      { type: 'release_dimm', slot: 'A3' },
      { type: 'pull_dimm', slot: 'A3' },
      { type: 'put_dimm', place: 'faulty-bin' },
      { type: 'take_dimm', dimm: 'new-r32' },
      { type: 'insert_dimm', slot: 'A3' },
      { type: 'press_dimm', slot: 'A3' },
      { type: 'replace_shroud' },
      { type: 'replace_lid' },
      { type: 'slide_in', server: 'app05' },
      { type: 'plug_cord', server: 'app05', psu: 1 },
      { type: 'plug_cord', server: 'app05', psu: 2 },
      { type: 'press_power', server: 'app05' },
    );
    expect(run.state.servers.app05.power).toBe('running');
    expect(run.state.servers.app05.memory.totalGb).toBe(256);
    expect(run.state.servers.app05.memory.slots.A3.status).toBe('ok');
    expect(run.state.dimms['dimm-a3'].place).toEqual({ type: 'faulty-bin' });
    expect(run.state.dimms['new-r32'].place).toEqual({ type: 'slot', slot: 'A3', locked: true });
  });

  it('takes nine minutes when the locked layout changes', () => {
    const run = prepareForMemory();
    run.act(
      { type: 'release_dimm', slot: 'A3' },
      { type: 'pull_dimm', slot: 'A3' },
      { type: 'put_dimm', place: 'faulty-bin' },
      { type: 'take_dimm', dimm: 'new-r32' },
      { type: 'insert_dimm', slot: 'A3' },
      { type: 'press_dimm', slot: 'A3' },
      { type: 'replace_shroud' }, { type: 'replace_lid' }, { type: 'slide_in', server: 'app05' },
      { type: 'plug_cord', server: 'app05', psu: 1 }, { type: 'plug_cord', server: 'app05', psu: 2 },
    );
    const before = run.state.minutes;
    run.act({ type: 'press_power', server: 'app05' });
    expect(run.state.minutes - before).toBe(9);
  });

  it('resets memoryChecked at every APP05 start and sets it when memory is viewed', () => {
    const run = new Run().act({ type: 'press_power', server: 'app05' });
    expect(run.state.facts.memoryChecked).toBe(false);
    run.act({ type: 'open_bmc', ip: '10.20.40.65' });
    expect(run.state.facts.memoryChecked).toBe(true);
  });

  it('dmidecode and free both mark APP05 memory checked', () => {
    const state = createState();
    let result = runCommand(state, 'ssh srv-app05');
    expect(result.ok).toBe(true);
    result = runCommand(result.state, 'free');
    expect(result.ok).toBe(true);
    expect(result.state.facts.memoryChecked).toBe(true);
    result = runCommand(result.state, 'sudo dmidecode -t 17 | grep -i -E "Locator"');
    expect(result.ok).toBe(true);
    expect(result.output).toContain('Locator: A1');
  });

  it('rejects DDR5 without changing the state', () => {
    const run = prepareForMemory();
    const result = apply(run.state, { type: 'take_dimm', dimm: 'new-d5' });
    expect(result.ok).toBe(true);
    const inserted = apply(result.state, { type: 'insert_dimm', slot: 'A3' });
    expect(inserted.ok).toBe(false);
    expect(inserted.state).toBe(result.state);
  });

  it('records no-esd when handling a module without the strap', () => {
    const run = prepareForMemory();
    run.state.strapOn = false;
    run.act({ type: 'release_dimm', slot: 'A3' });
    expect(run.state.incidents.some((item) => item.code === 'no-esd')).toBe(true);
  });

  it('records dimm-live and shuts down when touching a live module', () => {
    const state = createState();
    const result = apply(state, { type: 'release_dimm', slot: 'A1' });
    expect(result.ok).toBe(false);
    const open = apply(state, { type: 'slide_out', server: 'app05' });
    const lid = apply(open.state, { type: 'remove_lid' });
    const shroud = apply(lid.state, { type: 'remove_shroud' });
    const touch = apply(shroud.state, { type: 'release_dimm', slot: 'A1' });
    expect(touch.ok).toBe(true);
    expect(touch.state.incidents.some((item) => item.code === 'dimm-live')).toBe(true);
    expect(touch.state.servers.app05.power).toBe('off');
  });

  it('does not count a loose module during the memory check', () => {
    const run = prepareForMemory();
    run.act({ type: 'release_dimm', slot: 'A3' }, { type: 'pull_dimm', slot: 'A3' }, { type: 'put_dimm', place: 'faulty-bin' }, { type: 'take_dimm', dimm: 'new-r32' }, { type: 'insert_dimm', slot: 'A3' });
    run.act({ type: 'replace_shroud' }, { type: 'replace_lid' }, { type: 'slide_in', server: 'app05' }, { type: 'plug_cord', server: 'app05', psu: 1 }, { type: 'plug_cord', server: 'app05', psu: 2 }, { type: 'press_power', server: 'app05' });
    expect(run.state.servers.app05.power).toBe('running');
    expect(run.state.servers.app05.memory.totalGb).toBe(224);
  });
});
