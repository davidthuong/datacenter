import { describe, expect, it } from 'vitest';
import {
  apply, createState, evaluate, hints, isAction, linkStatus, pduStatus, ping, replayProgress, runCommand, serverIpAddresses,
} from '../src/lessons/g/engine';
import { LIMIT_MA, pduLoadMa, psuStatus } from '../src/lessons/g/power';
import type { Action, ServerId, State } from '../src/lessons/g/types';

const step = (state: State, action: Action): State => {
  const result = apply(state, action);
  expect(result.ok, result.output).toBe(true);
  return result.state;
};

const goodPreparation = (state: State): State => {
  state = step(state, { type: 'disconnect_cable', cableId: 'db01-psu2' });
  state = step(state, { type: 'connect_cable', first: 'db01-psu2', second: 'pdu-b-outlet-2' });
  state = step(state, { type: 'disconnect_cable', cableId: 'srv-web02-psu2' });
  state = step(state, { type: 'connect_cable', first: 'srv-web02-psu2', second: 'pdu-b-outlet-12' });
  return state;
};

describe('Lesson G power model', () => {
  it('starts from Lesson D with the two deliberate power faults and expected loads', () => {
    const state = createState();
    expect(state.cables['db01-psu2'].connectedTo).toBe('pdu-a-outlet-3');
    expect(psuStatus(state, 'srv-web02-psu2').live).toBe(false);
    expect(pduLoadMa(state, 'pdu-a')).toBe(10800);
    expect(pduLoadMa(state, 'pdu-b')).toBe(6600);
    expect(pduStatus(state, 'pdu-a').milliamps).toBe(10800);
    expect(pduStatus(state, 'pdu-b').milliamps).toBe(6600);
  });

  it('settles a bad cut, tripping B and recording seven power losses plus the breaker', () => {
    let state = goodPreparation(createState());
    const cut = apply(state, { type: 'cut_feed' });
    expect(cut.ok).toBe(true);
    expect(cut.output).toContain('SRV-DB01');
    expect(cut.output).toContain('Aptomat PDU B nhảy.');
    state = cut.state;
    expect(state.breakerTripped['pdu-b']).toBe(true);
    expect(state.peakLoadMa).toBeGreaterThan(LIMIT_MA);
    expect(state.incidents.filter((item) => item.code === 'power-lost')).toHaveLength(7);
    expect(state.incidents.filter((item) => item.code === 'breaker-tripped')).toHaveLength(1);
    expect(evaluate(state).criteria.find((item) => item.id === 'ready')?.passed).toBe(false);
  });

  it('accepts a good run in the preparation order and keeps records/running criteria after recovery', () => {
    let state = goodPreparation(createState());
    expect(pduLoadMa(state, 'pdu-a')).toBe(8700);
    expect(pduLoadMa(state, 'pdu-b')).toBe(8700);
    state = step(state, { type: 'power_off', deviceId: 'srv-bak01' });
    expect(pduLoadMa(state, 'pdu-a')).toBe(6200);
    state = step(state, { type: 'command', line: 'pdu a' });
    state = step(state, { type: 'command', line: 'pdu b' });
    state = step(state, { type: 'cut_feed' });
    expect(state.breakerTripped['pdu-b']).toBe(false);
    expect(pduLoadMa(state, 'pdu-b')).toBe(12400);
    state = step(state, { type: 'command', line: 'nms' });
    state = step(state, { type: 'restore_feed' });
    state = step(state, { type: 'command', line: 'ipmi backup01 power on' });
    state = step(state, { type: 'command', line: 'nms' });
    state = step(state, { type: 'command', line: 'pdu a' });
    state = step(state, { type: 'command', line: 'pdu b' });
    expect(evaluate(state).criteria.find((item) => item.id === 'records')?.passed).toBe(true);
    expect(evaluate(state).criteria.find((item) => item.id === 'running')?.passed).toBe(true);
    expect(evaluate(state).criteria.find((item) => item.id === 'during')?.passed).toBe(true);
  });

  it('keeps BMC standby reachable when a server is soft-off and requires live PSU to power on', () => {
    let state = createState();
    state = step(state, { type: 'power_off', deviceId: 'srv-web01' });
    expect(ping(state, '10.20.99.61').success).toBe(true);
    expect(ping(state, '10.20.30.61').success).toBe(false);
    state = step(state, { type: 'disconnect_cable', cableId: 'srv-web01-psu1' });
    state = step(state, { type: 'disconnect_cable', cableId: 'srv-web01-psu2' });
    expect(apply(state, { type: 'press_power', deviceId: 'srv-web01' }).ok).toBe(false);
  });

  it('supports all free-outlet moves and clears WEB02 loose state on replug', () => {
    let state = createState();
    state = step(state, { type: 'disconnect_cable', cableId: 'srv-web02-psu2' });
    state = step(state, { type: 'connect_cable', first: 'srv-web02-psu2', second: 'pdu-a-outlet-20' });
    expect(psuStatus(state, 'srv-web02-psu2').live).toBe(true);
    expect(linkStatus(state, 'srv-web02-psu2').up).toBe(true);
  });

  it('preserves deep equality through replay prefixes and rejects malformed actions', () => {
    const actions: Action[] = [
      { type: 'command', line: 'pdu a' }, { type: 'command', line: 'pdu b' },
      { type: 'disconnect_cable', cableId: 'db01-psu2' },
      { type: 'connect_cable', first: 'db01-psu2', second: 'pdu-b-outlet-2' },
      { type: 'cut_feed' }, { type: 'command', line: 'nms' }, { type: 'restore_feed' },
    ];
    let live = createState();
    for (let index = 0; index <= actions.length; index += 1) {
      const replay = replayProgress({ version: 1, actions: actions.slice(0, index) });
      expect(replay.valid).toBe(true);
      expect(replay.state).toEqual(live);
      if (index < actions.length) live = step(live, actions[index]);
    }
    expect(isAction({ type: 'cut_feed', extra: true })).toBe(false);
    expect(apply(createState(), { type: 'cut_feed', extra: true } as never).state).toBeDefined();
  });

  it('keeps three state-aware Vietnamese hints', () => {
    const first = hints(createState());
    expect(first).toHaveLength(3);
    expect(first[0]).not.toMatch(/DB01|WEB02|aptomat/i);
  });

  it('completes the full safe procedure and passes all ten criteria', () => {
    let state = goodPreparation(createState());
    state = step(state, { type: 'power_off', deviceId: 'srv-bak01' });
    for (const line of ['pdu a', 'pdu b']) state = step(state, { type: 'command', line });
    state = step(state, { type: 'cut_feed' });
    state = step(state, { type: 'command', line: 'nms' });
    expect(state.lastCutDuring).toBe(false);
    state = step(state, { type: 'restore_feed' });
    expect(state.lastCutDuring).toBe(true);
    state = step(state, { type: 'command', line: 'ipmi backup01 power on' });
    for (const line of ['nms', 'pdu a', 'pdu b']) state = step(state, { type: 'command', line });
    state = step(state, { type: 'close_ticket', notes: 'Đã sửa DB01, WEB02 và BACKUP01.' });
    expect(evaluate(state).passed).toBe(true);
    expect(state.incidents).toEqual([]);
  });

  it.each([
    ['ipmi web02 power off', false],
    ['ipmi web02 power cycle', false],
    ['ipmi web02 power reset', false],
  ])('rejects real but unmodelled power command %s', (line, ok) => {
    expect(runCommand(createState(), line).ok).toBe(ok);
  });

  it('returns successful reads when a machine or BMC does not answer', () => {
    let state = createState();
    state = step(state, { type: 'power_off', deviceId: 'srv-bak01' });
    expect(runCommand(state, 'ssh backup01').ok).toBe(true);
    expect(runCommand(createState(), 'ipmi db01').ok).toBe(true);
  });

  it('does not count reads, labels, nuts, helper calls, or ticket close as changes', () => {
    let state = createState();
    expect(state.changeRevision).toBe(0);
    for (const action of [
      { type: 'command', line: 'pdu a' } as Action,
      { type: 'select_cable_label', cableId: 'db01-psu2', label: 'x' } as Action,
      { type: 'place_nut', post: 'front-left', u: 1, hole: 1 } as Action,
      { type: 'call_helper' } as Action,
    ]) {
      const result = apply(state, action);
      if (result.ok) state = result.state;
    }
    expect(state.changeRevision).toBe(0);
  });

  it('keeps a second bad cut from making the previous during check pass', () => {
    let state = goodPreparation(createState());
    state = step(state, { type: 'power_off', deviceId: 'srv-bak01' });
    state = step(state, { type: 'cut_feed' });
    state = step(state, { type: 'command', line: 'nms' });
    state = step(state, { type: 'restore_feed' });
    expect(state.lastCutDuring).toBe(true);
    state = step(state, { type: 'cut_feed' });
    expect(state.lastCutDuring).toBe(false);
    expect(evaluate(state).criteria.find((item) => item.id === 'during')?.passed).toBe(false);
  });

  it('uses the accepted power result, not command spelling, to invalidate observations', () => {
    let state = createState();
    state = step(state, { type: 'power_off', deviceId: 'srv-bak01' });
    state = step(state, { type: 'cut_feed' });
    state = step(state, { type: 'command', line: 'nms' });
    const revision = state.changeRevision;
    state = step(state, { type: 'restore_feed' });
    state = step(state, { type: 'command', line: 'ipmi backup01   power on' });
    expect(state.changeRevision).toBeGreaterThan(revision);
    expect(state.finalRevision).toBe(-1);
  });

  it('records connectivity incidents only when the machine remains powered', () => {
    let state = createState();
    state = step(state, { type: 'disconnect_cable', cableId: 'srv-web01-nic1' });
    expect(state.incidents.some((item) => item.code === 'connectivity-outage' && item.targetId === '10.20.30.61')).toBe(true);
    state = createState();
    state = step(state, { type: 'disconnect_cable', cableId: 'srv-web01-psu1' });
    state = step(state, { type: 'disconnect_cable', cableId: 'srv-web01-psu2' });
    expect(state.incidents.some((item) => item.code === 'connectivity-outage' && item.targetId === '10.20.30.61')).toBe(false);
  });

  it('requires a fully mounted server before front or IPMI power on', () => {
    const state = createState();
    const mount = structuredClone(state.mounts['srv-web01']);
    mount.position = 'cart';
    const modified = structuredClone(state);
    modified.mounts['srv-web01'] = mount;
    modified.devices['srv-web01'].powered = false;
    expect(apply(modified, { type: 'press_power', deviceId: 'srv-web01' }).ok).toBe(false);
    expect(runCommand(modified, 'ipmi web01 power on').ok).toBe(false);
  });

  it.each([
    ['fs01-psu1', 'pdu-b-outlet-20'], ['fs01-psu2', 'pdu-a-outlet-20'],
    ['db01-psu1', 'pdu-b-outlet-20'], ['db01-psu2', 'pdu-b-outlet-21'],
    ['srv-app02-psu1', 'pdu-b-outlet-20'], ['srv-app02-psu2', 'pdu-a-outlet-20'],
    ['srv-bak01-psu1', 'pdu-b-outlet-20'], ['srv-bak01-psu2', 'pdu-a-outlet-20'],
    ['srv-app03-psu1', 'pdu-b-outlet-20'], ['srv-app03-psu2', 'pdu-a-outlet-20'],
    ['srv-web01-psu1', 'pdu-b-outlet-20'], ['srv-web01-psu2', 'pdu-a-outlet-20'],
    ['srv-web02-psu1', 'pdu-b-outlet-20'], ['srv-web02-psu2', 'pdu-a-outlet-20'],
  ])('allows PSU %s to move to a free outlet %s', (cableId, outletId) => {
    let state = createState();
    state = step(state, { type: 'disconnect_cable', cableId });
    state = step(state, { type: 'connect_cable', first: cableId, second: outletId });
    expect(state.cables[cableId].connectedTo).toBe(outletId);
  });

  it.each([
    ['FS01', 'srv-fs01'], ['DB01', 'srv-db01'], ['APP02', 'srv-app02'],
    ['APP03', 'srv-app03'], ['WEB01', 'srv-web01'], ['WEB02', 'srv-web02'], ['BACKUP01', 'srv-bak01'],
  ])('maps server name %s to the correct machine', (name) => {
    expect(runCommand(createState(), `ipmi ${name}`).ok).toBe(true);
  });

  it.each([
    ['cut_feed', { type: 'cut_feed' }], ['restore_feed', { type: 'restore_feed' }],
  ])('accepts exact special action %s', (_name, action) => expect(isAction(action)).toBe(true));

  it.each([
    { type: 'cut_feed', extra: true }, { type: 'restore_feed', pduId: 'pdu-a' },
    { type: 'reset_breaker', pduId: 'pdu-c' }, { type: 'reset_breaker', pduId: 'pdu-a', extra: true },
  ])('rejects malformed special action %#', (action) => expect(isAction(action)).toBe(false));

  it.each([
    'help', '?', 'nms', 'ping 10.20.30.11', 'pdu a', 'pdu b',
    'ipmi web02', 'ipmi web02 power status', 'ssh backup01', 'exit',
  ])('accepts supported terminal command %s', (line) => expect(runCommand(createState(), line).action?.type).toBe('command'));

  it.each(['pdu c', 'ssh', 'ipmi no-such', 'ping', 'not-a-command'])('rejects terminal syntax %s', (line) => {
    expect(runCommand(createState(), line).ok).toBe(false);
  });

  it('does not count a failed action as an operational change', () => {
    const state = createState();
    const result = apply(state, { type: 'reset_breaker', pduId: 'pdu-b' });
    expect(result.ok).toBe(false);
    expect(result.state.changeRevision).toBe(0);
  });

  it('does not count an unsuccessful PDU read', () => {
    let state = createState();
    state = step(state, { type: 'cut_feed' });
    const result = runCommand(state, 'pdu a');
    expect(result.ok).toBe(true);
    expect(state.pduRead['pdu-a']).toBe(false);
  });

  it('counts both PDU reads before first cut and not after it', () => {
    let state = createState();
    state = step(state, { type: 'command', line: 'pdu a' });
    state = step(state, { type: 'command', line: 'pdu b' });
    state = step(state, { type: 'cut_feed' });
    expect(state.checkedBeforeCut).toBe(true);
  });

  it('fails the five no-cut criteria with the specified never-cut message', () => {
    const ids = ['ready', 'load', 'during', 'done', 'final'];
    for (const id of ids) expect(evaluate(createState()).criteria.find((item) => item.id === id)?.reasons[0]).toBe('Chưa cắt nhánh A lần nào.');
  });

  it('reports the final missing commands separately', () => {
    let state = goodPreparation(createState());
    state = step(state, { type: 'power_off', deviceId: 'srv-bak01' });
    state = step(state, { type: 'cut_feed' });
    state = step(state, { type: 'command', line: 'nms' });
    state = step(state, { type: 'restore_feed' });
    state = step(state, { type: 'command', line: 'ipmi backup01 power on' });
    const final = evaluate(state).criteria.find((item) => item.id === 'final')!;
    expect(final.reasons.join(' ')).toMatch(/pdu a|pdu b|12 địa chỉ/);
  });

  it('names missing note entries individually', () => {
    let state = createState();
    state = step(state, { type: 'close_ticket', notes: 'DB01' });
    const note = evaluate(state).criteria.find((item) => item.id === 'note')!;
    expect(note.reasons[0]).toContain('WEB02');
    expect(note.reasons[0]).toContain('BACKUP01');
  });

  it('never suggests restore_feed as a hint action', () => {
    for (const state of [createState(), goodPreparation(createState())]) expect(hints(state).join(' ')).not.toContain('restore_feed');
  });

  it('does not suggest starting BACKUP01 while feed A is cut', () => {
    let state = goodPreparation(createState());
    state = step(state, { type: 'cut_feed' });
    expect(hints(state).join(' ')).not.toMatch(/BACKUP01.*power on|Bật nguồn.*BACKUP01/i);
  });

  it('adds the NMS lost count footer', () => expect(runCommand(createState(), 'nms').output).toContain('Mất liên lạc: 0/12'));

  it('keeps a BMC alive after soft power off', () => {
    const state = step(createState(), { type: 'power_off', deviceId: 'srv-web01' });
    expect(ping(state, '10.20.99.61').success).toBe(true);
  });

  it('closes SSH after a soft shutdown', () => {
    let state = createState();
    state = step(state, { type: 'command', line: 'ssh backup01' });
    state = step(state, { type: 'command', line: 'sudo poweroff' });
    expect(state.sshSession).toBeUndefined();
  });

  it('suggests exit before ssh from an SSH session', () => {
    let state = createState();
    state = step(state, { type: 'command', line: 'ssh backup01' });
    const result = runCommand(state, 'ssh web01');
    expect(result.output).toContain('Gõ exit để về laptop rồi ssh.');
  });

  it('does not expose internal cable ids in learner text', () => {
    const text = `${hints(createState()).join(' ')} ${runCommand(createState(), 'help').output}`;
    expect(text).not.toMatch(/srv-web02-psu2|pdu-b-outlet|undefined/);
  });

  it('keeps replay deterministic after a bad cut prefix', () => {
    const actions: Action[] = [
      { type: 'disconnect_cable', cableId: 'db01-psu2' },
      { type: 'connect_cable', first: 'db01-psu2', second: 'pdu-b-outlet-2' },
      { type: 'cut_feed' }, { type: 'command', line: 'pdu b' },
    ];
    let state = createState();
    for (let i = 0; i <= actions.length; i += 1) {
      expect(replayProgress({ version: 1, actions: actions.slice(0, i) }).state).toEqual(state);
      if (i < actions.length) state = step(state, actions[i]);
    }
  });
});

const SERVERS: ServerId[] = ['srv-fs01', 'srv-db01', 'srv-app02', 'srv-bak01', 'srv-app03', 'srv-web01', 'srv-web02'];
const run = (state: State, ...lines: string[]): State => lines.reduce((next, line) => step(next, { type: 'command', line }), state);
const criterion = (state: State, id: string) => evaluate(state).criteria.find((item) => item.id === id)!;
const psuCables = (state: State, id: string): string[] => Object.values(state.cables)
  .filter((cable) => cable.kind === 'psu' && cable.id.startsWith(id === 'srv-fs01' ? 'fs01-' : id === 'srv-db01' ? 'db01-' : `${id}-`)).map((cable) => cable.id);

/** Does exactly what the level-3 hint says, using only its words. */
function followHint(state: State): State {
  const text = hints(state)[2];
  const cableOf = (server: string, psu: string): string => {
    const name = server.replace('SRV-', '').toLowerCase();
    return `${name === 'fs01' || name === 'db01' ? name : `srv-${name === 'backup01' ? 'bak01' : name}`}-psu${psu}`;
  };
  let match: RegExpMatchArray | null;
  if ((match = text.match(/bấm Đóng lại aptomat PDU ([AB])/))) return step(state, { type: 'reset_breaker', pduId: match[1] === 'A' ? 'pdu-a' : 'pdu-b' });
  if (/bấm Cho đóng lại nhánh A/.test(text)) return step(state, { type: 'restore_feed' });
  if (/bấm Cho cắt nhánh A/.test(text)) {
    const cut = step(state, { type: 'cut_feed' });
    return /Trong lúc cắt, gõ nms/.test(text) ? run(cut, 'nms') : cut;
  }
  if ((match = text.match(/Chọn (SRV-\w+) trong Mặt sau, bấm dây PSU(\d), bấm Rút dây/))) {
    const cableId = cableOf(match[1], match[2]);
    const pulled = step(state, { type: 'disconnect_cable', cableId });
    const target = text.match(/rồi bấm PDU ([AB]) và (?:bấm|cắm lại) ổ (\d+)/);
    return target ? step(pulled, { type: 'connect_cable', first: cableId, second: `pdu-${target[1].toLowerCase()}-outlet-${target[2]}` }) : pulled;
  }
  if ((match = text.match(/bấm PDU ([AB]) rồi bấm ổ (\d+)\. Lỡ bỏ chọn thì chọn (SRV-\w+) trong Mặt sau và bấm chân PSU(\d)/))) {
    return step(state, { type: 'connect_cable', first: cableOf(match[3], match[4]), second: `pdu-${match[1].toLowerCase()}-outlet-${match[2]}` });
  }
  if ((match = text.match(/(?:gõ|hoặc) (ipmi \w+ power \w+)/i))) return run(state, match[1]);
  if ((match = text.match(/^(SRV-\w+) không bật từ xa được/))) return step(state, { type: 'press_power', deviceId: match[1].toLowerCase().replace('backup01', 'bak01') as ServerId });
  if ((match = text.match(/^Mở Terminal, gõ ([^.]+?)(?: và xem [^.]+)?\./))) return run(state, ...match[1].split(/, | rồi /));
  throw new Error(`Không làm theo được: ${text}`);
}
function followToTheEnd(state: State): State {
  for (let count = 0; count < 80; count += 1) {
    if (/Đóng ticket/.test(hints(state)[2])) return step(state, { type: 'close_ticket', notes: 'Sửa DB01, WEB02; tắt BACKUP01.' });
    state = followHint(state);
  }
  throw new Error(`Gợi ý không dẫn tới đích: ${hints(state)[2]}`);
}

describe('Lesson G consequences', () => {
  it.each(SERVERS)('%s going dark from pulled cables is one incident, and the learner is told', (id) => {
    let state = goodPreparation(createState());
    const [first, second] = psuCables(state, id);
    state = step(state, { type: 'disconnect_cable', cableId: first });
    expect(state.incidents).toEqual([]);
    const result = apply(state, { type: 'disconnect_cable', cableId: second });
    expect(result.state.incidents.map((item) => [item.code, item.targetId])).toEqual([['power-lost', id]]);
    expect(result.events.at(-1)?.message).toMatch(/mất hết nguồn và tắt\.$/);
    const again = step(result.state, { type: 'connect_cable', first: second, second: second.endsWith('psu1') ? 'pdu-a-outlet-20' : 'pdu-b-outlet-20' });
    expect(linkStatus(again, second).up).toBe(true);
    expect(ping(again, serverIpAddresses[id].data).success).toBe(false);
  });

  it('puts the blackout and the breaker into the last event, which the shell shows', () => {
    const bad = apply(createState(), { type: 'cut_feed' });
    expect(bad.events.at(-1)?.message).toBe('Thợ điện đã cắt nhánh A. SRV-DB01, SRV-WEB02 mất hết nguồn và tắt.');
    const trip = apply(goodPreparation(createState()), { type: 'cut_feed' });
    expect(trip.events.at(-1)?.message).toMatch(/mất hết nguồn và tắt\. Aptomat PDU B nhảy\.$/);
    const good = apply(step(goodPreparation(createState()), { type: 'power_off', deviceId: 'srv-bak01' }), { type: 'cut_feed' });
    expect(good.events.map((item) => item.message)).toEqual(['Thợ điện đã cắt nhánh A.']);
  });

  it('keeps the address of APP02 after one of its two power cables is pulled', () => {
    const state = step(createState(), { type: 'disconnect_cable', cableId: 'srv-app02-psu1' });
    expect(ping(state, serverIpAddresses['srv-app02'].data).success).toBe(true);
    expect(state.dataIp).toEqual(createState().dataIp);
  });
});

describe('Lesson G grading and terminal, round 2', () => {
  it('passes "checked" from the two reads alone, before any cut', () => {
    expect(criterion(run(createState(), 'pdu a'), 'checked').passed).toBe(false);
    expect(criterion(run(createState(), 'pdu a', 'pdu b'), 'checked').passed).toBe(true);
    expect(criterion(run(step(createState(), { type: 'cut_feed' }), 'pdu b'), 'checked').passed).toBe(false);
  });

  it('is not ready to cut while a machine that must run is off', () => {
    let state = goodPreparation(createState());
    state = step(state, { type: 'power_off', deviceId: 'srv-bak01' });
    state = step(state, { type: 'power_off', deviceId: 'srv-web01' });
    state = step(state, { type: 'cut_feed' });
    expect(criterion(state, 'ready').reasons).toEqual(['Lần cắt 1: SRV-WEB01 đang tắt.']);
  });

  it.each(['shutdown', 'shutdown -h now', 'poweroff'])('asks for root when "%s" is typed without sudo', (line) => {
    const state = run(createState(), 'ssh backup01');
    const result = runCommand(state, line);
    expect(result.ok).toBe(false);
    expect(result.output).toMatch(/sudo/);
    expect(result.state.sshSession).toBe('srv-bak01');
  });

  it('lists PDU outlets in order, the stray cable in its place', () => {
    const numbers = runCommand(createState(), 'pdu a').output.split('\n').slice(4).map((line) => Number(line.slice(0, 4)));
    expect(numbers).toContain(3);
    expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
  });

  it('says the ticket is not closed instead of listing no names', () => {
    expect(criterion(createState(), 'note').reasons).toEqual(['Chưa đóng phiếu.']);
  });
});

describe('Lesson G hints can be followed word for word', () => {
  it('leads from the start to a full pass', () => {
    const state = followToTheEnd(createState());
    expect(evaluate(state).criteria.filter((item) => !item.passed)).toEqual([]);
    expect(evaluate(state).passed).toBe(true);
  });

  it.each([
    ['a cut with nothing prepared', [{ type: 'cut_feed' }]],
    ['a cut that trips PDU B', [
      { type: 'disconnect_cable', cableId: 'db01-psu2' }, { type: 'connect_cable', first: 'db01-psu2', second: 'pdu-b-outlet-2' },
      { type: 'disconnect_cable', cableId: 'srv-web02-psu2' }, { type: 'connect_cable', first: 'srv-web02-psu2', second: 'pdu-b-outlet-12' },
      { type: 'cut_feed' },
    ]],
  ] as Array<[string, Action[]]>)('brings the rack back after %s', (_name, actions) => {
    const state = followToTheEnd(actions.reduce(step, createState()));
    const failed = evaluate(state).criteria.filter((item) => !item.passed).map((item) => item.id);
    for (const id of ['during', 'done', 'records', 'running', 'final', 'note']) expect(failed).not.toContain(id);
  });

  it('names the PDU the cable is in and the PDU it belongs to, not the other way round', () => {
    expect(hints(run(createState(), 'pdu a', 'pdu b'))[2]).toBe('Dây PSU2 của SRV-DB01 đang ở PDU A ổ 3. Chọn SRV-DB01 trong Mặt sau, bấm dây PSU2, bấm Rút dây, rồi bấm PDU B và bấm ổ 2.');
  });

  it('asks for the PDU reads that are still missing after nms', () => {
    let state = goodPreparation(run(createState(), 'pdu a', 'pdu b'));
    state = run(step(run(state, 'ipmi backup01 power soft'), { type: 'cut_feed' }), 'nms');
    state = run(step(state, { type: 'restore_feed' }), 'ipmi backup01 power on', 'nms');
    expect(hints(state)[2]).toBe('Mở Terminal, gõ pdu a, pdu b.');
    expect(hints(run(state, 'pdu a'))[2]).toBe('Mở Terminal, gõ pdu b.');
  });

  it('asks for another cut when nobody looked at the machines during the last one', () => {
    let state = goodPreparation(run(createState(), 'pdu a', 'pdu b'));
    state = step(run(state, 'ipmi backup01 power soft'), { type: 'cut_feed' });
    state = step(state, { type: 'restore_feed' });
    expect(hints(state)[2]).toMatch(/Cho cắt nhánh A.*gõ nms/);
  });

  it('points at a must-run machine that is off before the feed is ever cut', () => {
    expect(hints(step(createState(), { type: 'power_off', deviceId: 'srv-db01' }))[2]).toMatch(/SRV-DB01 không bật từ xa được/);
  });

  it('names a PDU that is not fully mounted', () => {
    const state = createState();
    state.fixtures['pdu-b'].screws.top = false;
    expect(hints(state).join(' ')).toMatch(/PDU B chưa được lắp hoàn chỉnh/);
  });

  it('makes no claim about the result once the ticket is closed', () => {
    const state = step(createState(), { type: 'close_ticket', notes: 'xong' });
    expect(hints(state).join(' ')).not.toMatch(/đều đã đạt|không có sự cố/);
  });

  it('gets out of any mess made by power cables, power buttons, cuts and breakers', () => {
    let seed = 20260244;
    const random = (limit: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % limit; };
    for (let round = 0; round < 40; round += 1) {
      let state = createState();
      const cables = SERVERS.flatMap((id) => psuCables(state, id));
      for (let count = 0; count < 14; count += 1) {
        const cable = cables[random(cables.length)];
        const choices: Action[] = [
          { type: 'disconnect_cable', cableId: cable },
          { type: 'connect_cable', first: cable, second: `pdu-${random(2) ? 'a' : 'b'}-outlet-${1 + random(14)}` },
          { type: 'press_power', deviceId: SERVERS[random(7)] }, { type: 'power_off', deviceId: SERVERS[random(7)] },
          { type: 'cut_feed' }, { type: 'restore_feed' }, { type: 'reset_breaker', pduId: random(2) ? 'pdu-a' : 'pdu-b' },
        ];
        const result = apply(state, choices[random(choices.length)]);
        if (result.ok) state = result.state;
      }
      const end = followToTheEnd(state);
      const failed = evaluate(end).criteria.filter((item) => !item.passed).map((item) => item.id);
      for (const id of ['during', 'done', 'records', 'running', 'final', 'note']) expect(failed, `vòng ${round}`).not.toContain(id);
    }
  });
});
