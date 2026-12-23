import { describe, expect, it } from 'vitest';
import { actionForDrop, chooseRailAttachDevice, nearestServerDropAction, type RackTool, usableRackTool } from '../src/lessons/c/scene/interaction';

describe('rack 3D interaction mapping', () => {
  const tools: RackTool[] = ['cage-nut', 'rail-left', 'rail-right', 'screwdriver', 'remove', 'helper', 'server'];
  const targets = ['nut:front-left:14:1', 'rail:left:14', 'rail:right:14', 'ear:left', 'ear:right', 'server:cart', 'server:rails', 'server:front', 'server:rear'];

  it('maps every physical tool and valid target pair to the engine action', () => {
    expect(actionForDrop('cage-nut', 'nut:front-left:14:1')).toEqual({ type: 'place_nut', post: 'front-left', u: 14, hole: 1 });
    expect(actionForDrop('remove', 'srv-fs01:ear:left')).toEqual({ type: 'unfasten_ear', side: 'left', deviceId: 'srv-fs01' });
    expect(actionForDrop('remove', 'srv-db01:rail:right:5')).toEqual({ type: 'detach_rail', side: 'right', deviceId: 'srv-db01' });
    expect(actionForDrop('server', 'ups-01:rail:left:1')).toEqual({ type: 'seat_server', deviceId: 'ups-01' });
    expect(actionForDrop('rail-left', 'rail:left:14')).toEqual({ type: 'attach_rail', side: 'left', u: 14 });
    expect(actionForDrop('rail-right', 'rail:right:14')).toEqual({ type: 'attach_rail', side: 'right', u: 14 });
    expect(actionForDrop('screwdriver', 'ear:left')).toEqual({ type: 'fasten_ear', side: 'left' });
    expect(actionForDrop('remove', 'ear:right')).toEqual({ type: 'unfasten_ear', side: 'right' });
    expect(actionForDrop('remove', 'rail:left:14')).toEqual({ type: 'detach_rail', side: 'left' });
    expect(actionForDrop('helper', 'server:cart')).toEqual({ type: 'call_helper' });
    expect(actionForDrop('server', 'server:cart')).toEqual({ type: 'lift_server' });
    expect(actionForDrop('server', 'server:rails')).toEqual({ type: 'seat_server' });
    expect(actionForDrop('server', 'server:front')).toEqual({ type: 'slide_server', to: 'in' });
    expect(actionForDrop('server', 'server:rear')).toEqual({ type: 'slide_server', to: 'out' });
  });

  it('chooses the nearest cart or rail drop anchor', () => {
    expect(nearestServerDropAction([{ target: 'rails', distance: 18 }, { target: 'cart', distance: 27 }])).toEqual({ type: 'seat_server' });
    expect(nearestServerDropAction([{ target: 'rails', distance: 27 }, { target: 'cart', distance: 18 }])).toEqual({ type: 'return_server' });
    expect(nearestServerDropAction([])).toBeNull();
  });

  it('uses the rail selector instead of a namespaced target when the selected device is a candidate', () => {
    const action = actionForDrop('rail-left', 'srv-fs01:rail:left:10');
    expect(chooseRailAttachDevice(action!, 'srv-db01', ['srv-fs01', 'srv-db01'])).toEqual({ type: 'attach_rail', side: 'left', u: 10, deviceId: 'srv-db01' });
    expect(chooseRailAttachDevice(action!, 'srv-app02', ['srv-fs01'])).toEqual({ type: 'attach_rail', side: 'left', u: 10, deviceId: 'srv-fs01' });
  });

  it('keeps APP02-only server targets from acting on another active device', () => {
    expect(actionForDrop('server', 'server:front', 'srv-fs01')).toBeNull();
    expect(actionForDrop('server', 'srv-fs01:front', 'srv-fs01')).toEqual({ type: 'slide_server', to: 'in', deviceId: 'srv-fs01' });
  });

  it('falls back to normal rack interaction when the selected tool is invalid there', () => {
    expect(usableRackTool('rail-right', 'server:object')).toBeNull();
    expect(usableRackTool('rail-right', 'rail:right:14')).toBe('rail-right');
    expect(usableRackTool(null, 'server:object')).toBeNull();
  });

  it('returns no action for every physically invalid pair', () => {
    for (const tool of tools) {
      for (const target of targets) {
        const valid = (tool === 'cage-nut' && target.startsWith('nut:'))
          || (tool === 'rail-left' && target.startsWith('rail:left:'))
          || (tool === 'rail-right' && target.startsWith('rail:right:'))
          || (tool === 'screwdriver' && target.startsWith('ear:'))
          || (tool === 'remove' && (target.startsWith('nut:') || target.startsWith('rail:') || target.startsWith('ear:')))
          || (tool === 'helper' && target === 'server:cart')
          || (tool === 'server' && (target.startsWith('server:') || target.startsWith('rail:')));
        if (!valid) expect(actionForDrop(tool, target)).toBeNull();
      }
    }
    expect(actionForDrop('cage-nut', 'not-a-target')).toBeNull();
    expect(actionForDrop('rail-left', 'rail:left:42')).toBeNull();
    expect(actionForDrop('rail-left', 'rail:left:24')).toEqual({ type: 'attach_rail', side: 'left', u: 24 });
    expect(actionForDrop('rail-left', 'rail:left:41')).toEqual({ type: 'attach_rail', side: 'left', u: 41 });
    expect(actionForDrop('screwdriver', 'ear:middle')).toBeNull();
  });
});
