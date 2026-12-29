import { describe, expect, it } from 'vitest';
import { apply, bmcReachable, createState, exhaustTemperature, serverHealth, serverLed } from '../src/lessons/i/engine';
import { Run } from './lesson-i-run';

describe('lesson I BMC', () => {
  it('opens the overview and tracks the current page', () => {
    const result = apply(createState(), { type: 'open_bmc', ip: '10.20.40.65' });
    expect(result.ok).toBe(true);
    expect(result.state.bmc).toEqual({ server: 'app05', page: 'overview' });
    expect(result.state.facts.memoryChecked).toBe(true);
  });

  it('rejects a wrong BMC address', () => {
    const state = createState();
    const result = apply(state, { type: 'open_bmc', ip: '10.20.40.99' });
    expect(result.ok).toBe(false);
    expect(result.state).toBe(state);
  });

  it('opens each BMC page and marks log and memory facts', () => {
    const run = new Run().act({ type: 'open_bmc', ip: '10.20.40.65' }, { type: 'view_bmc', page: 'log' });
    expect(run.state.facts.readLog).toBe(true);
    run.act({ type: 'view_bmc', page: 'memory' });
    expect(run.state.facts.readSlots).toBe(true);
    expect(run.state.facts.memoryChecked).toBe(true);
  });

  it('marks the log entries handled without deleting them', () => {
    const run = new Run().act({ type: 'open_bmc', ip: '10.20.40.65' }, { type: 'view_bmc', page: 'log' });
    const count = run.state.servers.app05.log.length;
    run.act({ type: 'handle_log' });
    expect(run.state.servers.app05.log).toHaveLength(count);
    expect(run.state.servers.app05.log.some((entry) => entry.open)).toBe(false);
  });

  it('refuses to handle an already closed log', () => {
    const run = new Run().act({ type: 'open_bmc', ip: '10.20.40.65' }, { type: 'view_bmc', page: 'log' }, { type: 'handle_log' });
    expect(run.refuses({ type: 'handle_log' })).toContain('Không có mục nào');
  });

  it('turns the BMC off after both cords are removed', () => {
    const run = new Run().act({ type: 'open_bmc', ip: '10.20.40.65' }, { type: 'unplug_cord', server: 'app05', psu: 1 }, { type: 'unplug_cord', server: 'app05', psu: 2 });
    expect(run.state.bmc).toBe(null);
    expect(bmcReachable(run.state, 'app05')).toBe(false);
  });

  it('changes an open BMC page to power after a start', () => {
    const run = new Run().act({ type: 'open_bmc', ip: '10.20.40.65' }, { type: 'press_power', server: 'app05' }, { type: 'press_power', server: 'app05' });
    expect(run.state.bmc?.page).toBe('power');
  });

  it('computes exhaust temperature by running state and shroud', () => {
    const state = createState();
    expect(exhaustTemperature(state, 'app05')).toBe(34);
    const open = apply(state, { type: 'slide_out', server: 'app05' });
    const lid = apply(open.state, { type: 'remove_lid' });
    const shroud = apply(lid.state, { type: 'remove_shroud' });
    expect(exhaustTemperature(shroud.state, 'app05')).toBe(71);
    const off = apply(createState(), { type: 'unplug_cord', server: 'app05', psu: 1 });
    const off2 = apply(off.state, { type: 'unplug_cord', server: 'app05', psu: 2 });
    expect(exhaustTemperature(off2.state, 'app05')).toBe(24);
  });

  it('uses amber for one cord and off for zero cords', () => {
    const one = apply(createState(), { type: 'unplug_cord', server: 'app05', psu: 1 });
    expect(serverLed(one.state, 'app05')).toBe('amber');
    const two = apply(one.state, { type: 'unplug_cord', server: 'app05', psu: 2 });
    expect(serverLed(two.state, 'app05')).toBe('off');
  });

  it('shows critical health while a critical initial log is open', () => {
    const state = createState();
    expect(serverHealth(state, 'app05')).toBe('critical');
  });
});
