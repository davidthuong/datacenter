import { describe, expect, it } from 'vitest';
import { apply, createState, poolStatus, serverHealth, serverLed } from '../src/lessons/i/engine';
import { Run } from './lesson-i-run';

describe('lesson I pool', () => {
  it('starts with both servers active and the specified sessions', () => {
    const state = createState();
    expect(poolStatus(state, 'app05')).toBe('ACTIVE');
    expect(poolStatus(state, 'app06')).toBe('ACTIVE');
    expect(state.servers.app05.sessions).toBe(42);
    expect(state.servers.app06.sessions).toBe(48);
  });

  it('drains APP05 one minute at a time until drained', () => {
    const run = new Run().run('lb drain srv-app05');
    expect(poolStatus(run.state, 'app05')).toBe('DRAINING');
    expect(run.state.servers.app05.sessions).toBe(42);
    run.run('wait 1');
    expect(run.state.servers.app05.sessions).toBe(37);
    run.run('wait 41');
    expect(run.state.servers.app05.sessions).toBe(0);
    expect(poolStatus(run.state, 'app05')).toBe('DRAINED');
  });

  it('keeps the active peer at 90 while the drained server empties', () => {
    const run = new Run().run('lb drain srv-app05', 'wait 4');
    expect(run.state.servers.app05.sessions).toBe(22);
    expect(run.state.servers.app06.sessions).toBe(68);
  });

  it('records users-cut when a server is stopped with two sessions left', () => {
    const run = new Run().run('lb drain srv-app05', 'wait 8');
    expect(run.state.servers.app05.sessions).toBe(2);
    run.act({ type: 'press_power', server: 'app05' });
    expect(run.state.incidents.some((item) => item.code === 'users-cut')).toBe(true);
    expect(run.state.servers.app05.sessions).toBe(0);
  });

  it('records service-down when both servers leave the active pool', () => {
    const run = new Run().run('lb drain srv-app05');
    expect(run.state.incidents.some((item) => item.code === 'service-down')).toBe(false);
    run.run('lb drain srv-app06');
    expect(run.state.incidents.some((item) => item.code === 'service-down')).toBe(true);
  });

  it('allows enable while down and joins after start', () => {
    const run = new Run().act({ type: 'press_power', server: 'app05' });
    expect(poolStatus(run.state, 'app05')).toBe('DOWN');
    run.run('lb drain srv-app05', 'lb enable srv-app05');
    expect(run.state.servers.app05.inPool).toBe(true);
    run.act({ type: 'press_power', server: 'app05' });
    expect(poolStatus(run.state, 'app05')).toBe('ACTIVE');
  });

  it('starts without draining and remains in the pool', () => {
    const run = new Run().act({ type: 'press_power', server: 'app05' }, { type: 'press_power', server: 'app05' });
    expect(run.state.servers.app05.inPool).toBe(true);
    expect(poolStatus(run.state, 'app05')).toBe('ACTIVE');
  });

  it('rejects repeated drain and enable without changing state', () => {
    const run = new Run().run('lb drain srv-app05');
    expect(run.refusesCommand('lb drain srv-app05')).toContain('đã ở ngoài cụm');
    run.run('lb enable srv-app05');
    expect(run.refusesCommand('lb enable srv-app05')).toContain('đang ở trong cụm');
  });

  it('does not mutate the input on a refused action', () => {
    const state = createState();
    const before = structuredClone(state);
    const result = apply(state, { type: 'slide_in', server: 'app05' });
    expect(result.ok).toBe(false);
    expect(result.state).toBe(state);
    expect(state).toEqual(before);
  });

  it('reports the initial critical health and amber LED', () => {
    const state = createState();
    expect(serverHealth(state, 'app05')).toBe('critical');
    expect(serverLed(state, 'app05')).toBe('amber');
  });

  it('records a wrong-cord incident for APP06', () => {
    const run = new Run().act({ type: 'unplug_cord', server: 'app06', psu: 1 });
    expect(run.state.incidents[0].code).toBe('wrong-cord');
  });

  it('reports down after both cords are removed', () => {
    const run = new Run().act(
      { type: 'unplug_cord', server: 'app05', psu: 1 },
      { type: 'unplug_cord', server: 'app05', psu: 2 },
    );
    expect(poolStatus(run.state, 'app05')).toBe('DOWN');
    expect(serverLed(run.state, 'app05')).toBe('off');
    expect(run.state.bmc).toBe(null);
  });

  it('uses the 90-session handoff when the peer is active', () => {
    const run = new Run().act({ type: 'press_power', server: 'app05' });
    expect(run.state.servers.app05.sessions).toBe(0);
    expect(run.state.servers.app06.sessions).toBe(90);
  });

  it('records the first APP05 stop diagnosis snapshot', () => {
    const run = new Run().act({ type: 'open_bmc', ip: '10.20.40.65' }, { type: 'view_bmc', page: 'log' }, { type: 'view_bmc', page: 'memory' }, { type: 'press_power', server: 'app05' });
    expect(run.state.facts.diagnosedBeforeStop).toBe(true);
  });
});
