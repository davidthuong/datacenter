import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { createState, slotIds } from '../src/lessons/i/scenario';
import { availableTargets, resultOfTarget, viewBlocked, viewNames } from '../src/lessons/i/interaction';
import { aim } from '../src/lessons/i/scene/framing';
import { auditTargets, makeScene, showHands, showState, type SceneData } from '../src/lessons/i/scene/model';
import type { DimmPlace, State, ViewName } from '../src/lessons/i/types';

const screens = [[1366, 560], [1920, 900], [390, 520]] as const;

function change(edit: (state: State) => void): State {
  const state = createState();
  edit(state);
  return state;
}
const opened = (edit: (state: State) => void = () => {}) => change((state) => {
  Object.assign(state, { railOut: true, lidOn: false, shroudOn: false, strapOn: true });
  edit(state);
});
const put = (state: State, dimm: string, place: DimmPlace) => { state.dimms[dimm].place = place; };

const states: Record<string, State> = {
  start: createState(),
  'pulled out': change((state) => { state.railOut = true; }),
  'lid off': change((state) => { state.railOut = true; state.lidOn = false; }),
  'shroud off': opened(),
  'lid back without shroud': opened((state) => { state.lidOn = true; }),
  'pushed in without lid or shroud': change((state) => { state.lidOn = false; state.shroudOn = false; }),
  'cords out': change((state) => { for (const server of Object.values(state.servers)) server.cords = { 1: false, 2: false }; }),
  holding: opened((state) => put(state, 'dimm-a3', { type: 'hand' })),
  'loose module': opened((state) => { put(state, 'dimm-a3', { type: 'table' }); put(state, 'new-r32', { type: 'slot', slot: 'A3', locked: false }); }),
  'all on the table': opened((state) => { for (const id of Object.keys(state.dimms)) put(state, id, { type: 'table' }); }),
  'all in the tray': opened((state) => { for (const id of Object.keys(state.dimms)) put(state, id, { type: 'faulty-bin' }); }),
};

let data: SceneData;
beforeAll(() => { data = makeScene(); });

describe('Lesson I scene', () => {
  it('shows every offered object in frame, uncovered, and clickable at its aim point', () => {
    const problems: string[] = [];
    for (const [name, state] of Object.entries(states)) for (const [view] of viewNames) {
      if (viewBlocked(state, view)) continue;
      for (const [width, height] of screens) {
        showState(data, state, view);
        aim(data.camera, view, width, height, state);
        const { offScreen, covered, stolen } = auditTargets(data);
        for (const [kind, ids] of Object.entries({ offScreen, covered, stolen })) for (const id of ids) problems.push(`${name} / ${view} / ${width}: ${kind} ${id}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('offers a drawn object for every target name', () => {
    for (const state of Object.values(states)) for (const [view] of viewNames) for (const id of availableTargets(state, view)) expect(data.targets.has(id), id).toBe(true);
  });

  it('keeps memory slots at least 22 pixels apart on a phone', () => {
    const state = states['shroud off'];
    for (const view of ['cpu1', 'cpu2'] as const) {
      showState(data, state, view);
      aim(data.camera, view, 390, 520, state);
      data.scene.updateMatrixWorld(true);
      const xs = availableTargets(state, view).map((id) => (data.targets.get(id)!.getWorldPosition(new THREE.Vector3()).project(data.camera).x + 1) * 195).sort((a, b) => a - b);
      for (let index = 1; index < xs.length; index += 1) expect(xs[index] - xs[index - 1]).toBeGreaterThanOrEqual(22);
    }
  });

  it('draws the slots from left to right in the order printed on the lid', () => {
    const order = (cpu: string) => slotIds.filter((slot) => slot[0] === cpu).sort((a, b) => data.board.slots[a].root.position.x - data.board.slots[b].root.position.x);
    expect(order('A')).toEqual(['A5', 'A1', 'A6', 'A2', 'A3', 'A7', 'A4', 'A8']);
    expect(order('B').map((slot) => slot.slice(1))).toEqual(order('A').map((slot) => slot.slice(1)));
  });

  it('gives every module of one kind the same look, so the picture never names the bad one', () => {
    const look = (id: string) => { const colors: string[] = []; data.modules[id].traverse((node) => { if (node instanceof THREE.Mesh) colors.push(`${(node.material as THREE.MeshStandardMaterial).color.getHexString()}@${node.position.toArray().map((value) => value.toFixed(2))}`); }); return colors.join(); };
    for (const id of Object.keys(data.modules)) expect(look(id)).toBe(look('dimm-a1'));
  });

  it('moves lamps, cords and modules with the state', () => {
    const color = (mesh: THREE.Mesh) => (mesh.material as THREE.MeshStandardMaterial).emissive.getHex();
    showState(data, createState(), 'front');
    const before = { health: color(data.servers.app05.lamps.health), locator: color(data.servers.app05.lamps.locator[0]), plug: data.rack.cords.app05[1].plug.position.clone() };
    expect(before.health).not.toBe(color(data.servers.app06.lamps.health));
    showState(data, change((state) => { state.servers.app05.locator = true; state.servers.app05.cords[1] = false; }), 'front');
    expect(color(data.servers.app05.lamps.locator[0])).not.toBe(before.locator);
    expect(data.rack.cords.app05[1].plug.position.distanceTo(before.plug)).toBeGreaterThan(2);
    for (const name of ['start', 'pulled out']) {
      showState(data, states[name], 'rear');
      // The learner clicks what is drawn: a plug that moved with its machine takes its click area along.
      for (const { plug, area } of Object.values(data.rack.cords.app05)) expect(area.position.distanceTo(plug.position), name).toBeLessThan(1);
    }
    showState(data, states['loose module'], 'cpu1');
    expect(data.modules['new-r32'].parent).toBe(data.board.slots.A3.root);
    expect(data.board.slots.A3.levers[0].rotation.x).not.toBe(0);
  });

  it('shows a held module in the hand only while one is held', () => {
    for (const name of ['holding', 'start']) {
      showState(data, states[name], 'front');
      showHands(data, states[name], 1366);
      expect(data.held.visible).toBe(name === 'holding');
    }
  });
});

describe('Lesson I clicks', () => {
  const action = (state: State, target: string) => resultOfTarget(state, target);

  it('turns rack objects into actions', () => {
    const state = createState();
    expect(action(state, 'rail-app05')).toEqual({ action: { type: 'slide_out', server: 'app05' } });
    expect(action(states['pulled out'], 'rail-app05')).toEqual({ action: { type: 'slide_in', server: 'app05' } });
    expect(action(states['pulled out'], 'rail-app06')).toEqual({ action: { type: 'slide_out', server: 'app06' } });
    expect(action(state, 'power-app06')).toEqual({ action: { type: 'press_power', server: 'app06' } });
    expect(action(state, 'locator-app05')).toEqual({ action: { type: 'set_locator', server: 'app05', on: true } });
    expect(action(state, 'cord-app05-2')).toEqual({ action: { type: 'unplug_cord', server: 'app05', psu: 2 } });
    expect(action(states['cords out'], 'cord-app06-1')).toEqual({ action: { type: 'plug_cord', server: 'app06', psu: 1 } });
  });

  it('turns lid, shroud, strap and tray into actions', () => {
    const state = states['shroud off'];
    expect(action(state, 'lid')).toEqual({ action: { type: 'remove_lid' } });
    expect(action(state, 'lid-stored')).toEqual({ action: { type: 'replace_lid' } });
    expect(action(state, 'shroud')).toEqual({ action: { type: 'remove_shroud' } });
    expect(action(state, 'shroud-stored')).toEqual({ action: { type: 'replace_shroud' } });
    expect(action(state, 'strap')).toEqual({ action: { type: 'set_strap', on: false } });
    expect(action(state, 'faulty-bin')).toEqual({ action: { type: 'put_dimm', place: 'faulty-bin' } });
    expect(action(state, 'zoom-cpu2')).toEqual({ view: 'cpu2' });
  });

  it('asks before touching a loose module and shows a label before taking a part', () => {
    expect(action(states['loose module'], 'slot-A3')).toEqual({ loose: 'A3' });
    expect(action(states['shroud off'], 'slot-A3')).toEqual({ action: { type: 'release_dimm', slot: 'A3' } });
    expect(action(states['shroud off'], 'slot-A5')).toEqual({ message: 'Khe A5 đang trống.' });
    expect(action(states.holding, 'slot-A3')).toEqual({ action: { type: 'insert_dimm', slot: 'A3' } });
    for (const id of Object.keys(createState().dimms)) expect(action(states['all on the table'], `dimm-${id}`)).toEqual({ inspect: id });
  });

  it('offers the table and the tray as places only while a module is held', () => {
    expect(availableTargets(states.holding, 'table')).toEqual(expect.arrayContaining(['parts-table', 'faulty-bin']));
    expect(availableTargets(states['shroud off'], 'table')).not.toContain('faulty-bin');
  });

  it('opens the inside only while the server is pulled out, and the CPU views without the lid', () => {
    const views: ViewName[] = ['inside', 'cpu1', 'cpu2'];
    expect(views.map((view) => Boolean(viewBlocked(createState(), view)))).toEqual([true, true, true]);
    expect(views.map((view) => Boolean(viewBlocked(states['pulled out'], view)))).toEqual([false, true, true]);
    expect(views.map((view) => Boolean(viewBlocked(states['lid off'], view)))).toEqual([false, false, false]);
  });
});
