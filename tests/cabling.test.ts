import { describe, expect, it } from 'vitest';
import {
  allCablingEndpoints,
  cableCurvePoints,
  cableRouteForEndpoints,
  CABLE_RADIUS,
  endpointHitArea,
  endpointHitAreasOverlap,
  endpointPosition,
  isRearEndpointVisible,
  PDU_FIRST_OUTLET_Y,
  PDU_OUTLET_COUNT,
  PDU_OUTLET_PITCH,
  routeAvoidsPortAreas,
  snapWithinHalfPitch,
} from '../src/lessons/c/scene/cabling';

describe('3D cabling geometry', () => {
  it('keeps every physical endpoint distinct and gives ports a stable pitch', () => {
    const endpoints = allCablingEndpoints();
    const positions = endpoints.map(({ position }) => `${position.x}:${position.y}:${position.z}`);
    expect(new Set(positions).size).toBe(positions.length);
    expect(endpoints.filter((endpoint) => endpoint.deviceId === 'srv-app02')).toHaveLength(4);
    expect(endpoints.every((endpoint) => endpoint.pitch > 0)).toBe(true);
  });

  it('models two full-height 24-outlet PDUs while preserving outlets 1-12', () => {
    const endpoints = allCablingEndpoints();
    const pduA = endpoints.filter((endpoint) => endpoint.deviceId === 'pdu-a');
    const pduB = endpoints.filter((endpoint) => endpoint.deviceId === 'pdu-b');
    expect(PDU_OUTLET_COUNT).toBe(24);
    expect(pduA).toHaveLength(PDU_OUTLET_COUNT);
    expect(pduB).toHaveLength(PDU_OUTLET_COUNT);
    const legacyBankSize = PDU_OUTLET_COUNT / 2;
    expect(pduA.slice(0, legacyBankSize).map((endpoint) => endpoint.position.y)).toEqual(
      Array.from({ length: legacyBankSize }, (_, index) => PDU_FIRST_OUTLET_Y + index * PDU_OUTLET_PITCH),
    );
    expect(pduA.at(-1)?.position.y).toBeCloseTo(PDU_FIRST_OUTLET_Y + (PDU_OUTLET_COUNT - 1) * PDU_OUTLET_PITCH);
    expect(pduB.map((endpoint) => endpoint.position.y)).toEqual(pduA.map((endpoint) => endpoint.position.y));
  });

  it('only exposes rear endpoints from the rear camera', () => {
    expect(isRearEndpointVisible(-10)).toBe(true);
    expect(isRearEndpointVisible(10)).toBe(false);
    expect(isRearEndpointVisible(0)).toBe(false);
  });

  it('follows the server when a wrong-U installation changes its start U', () => {
    const u14 = endpointPosition('srv-app02-bmc', 14);
    const u10 = endpointPosition('srv-app02-bmc', 10);
    expect(u14).not.toBeNull();
    expect(u10).not.toBeNull();
    expect(u14!.x).toBe(u10!.x);
    expect(u14!.z).toBe(u10!.z);
    expect(u14!.y - u10!.y).toBeCloseTo(7);
  });

  it('never snaps farther than half a projected port pitch', () => {
    expect(snapWithinHalfPitch(10, 20)).toBe(true);
    expect(snapWithinHalfPitch(10.01, 20)).toBe(false);
    expect(snapWithinHalfPitch(25, 20)).toBe(false);
  });

  it('returns a routed cable path with exact endpoint anchors', () => {
    const points = cableCurvePoints({ x: 0, y: 1, z: 0 }, { x: 10, y: 4, z: -5 });
    expect(points.length).toBeGreaterThan(2);
    expect(points[0]).toEqual({ x: 0, y: 1, z: 0 });
    expect(points.at(-1)).toEqual({ x: 10, y: 4, z: -5 });
    expect(Math.max(...points.map((point) => point.z))).toBeLessThanOrEqual(0);
  });

  it('routes production cables through a side channel without entering another port area', () => {
    const endpoints = allCablingEndpoints();
    const first = endpoints.find((endpoint) => endpoint.id === 'srv-app02-nic1');
    const second = endpoints.find((endpoint) => endpoint.id === 'sw-core-port-24');
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    const route = cableRouteForEndpoints(first!, second!);
    expect(route.some((point) => Math.abs(point.x) > 9.35)).toBe(true);
    expect(routeAvoidsPortAreas(route, endpoints, first!.id, second!.id)).toBe(true);
  });

  it('keeps endpoint hit areas separated at each device pitch', () => {
    const endpoints = allCablingEndpoints();
    for (let firstIndex = 0; firstIndex < endpoints.length; firstIndex += 1) {
      for (let secondIndex = firstIndex + 1; secondIndex < endpoints.length; secondIndex += 1) {
        const first = endpoints[firstIndex];
        const second = endpoints[secondIndex];
        if (first.deviceId !== second.deviceId) continue;
        expect(endpointHitAreasOverlap(first, second)).toBe(false);
      }
    }
    const bmc = endpoints.find((endpoint) => endpoint.id === 'srv-app02-bmc')!;
    const nic = endpoints.find((endpoint) => endpoint.id === 'srv-app02-nic1')!;
    expect(Math.abs(bmc.position.x - nic.position.x)).toBeGreaterThanOrEqual(2.5);
    expect(endpoints.filter((endpoint) => endpoint.deviceId === 'sw-core').every((endpoint) => endpoint.pitch >= 1.2)).toBe(true);
  });

  it('keeps every modeled production route out of unrelated device port areas', () => {
    const endpoints = allCablingEndpoints();
    const byId = new Map(endpoints.map((endpoint) => [endpoint.id, endpoint]));
    const pairs = [
      ['srv-app02-psu1', 'pdu-a-outlet-7'],
      ['srv-app02-psu2', 'pdu-b-outlet-7'],
      ['srv-app02-bmc', 'sw-mgmt-port-12'],
      ['srv-app02-nic1', 'sw-core-port-24'],
      ['fs01-psu1', 'pdu-a-outlet-1'],
      ['fs01-psu2', 'pdu-b-outlet-1'],
      ['fs01-nic1-port', 'sw-core-port-10'],
      ['db01-psu1', 'pdu-a-outlet-2'],
      ['db01-psu2', 'pdu-b-outlet-2'],
      ['db01-nic1-port', 'sw-core-port-11'],
    ] as const;
    for (const [firstId, secondId] of pairs) {
      const first = byId.get(firstId)!;
      const second = byId.get(secondId)!;
      expect(routeAvoidsPortAreas(cableRouteForEndpoints(first, second), endpoints, firstId, secondId)).toBe(true);
    }
  });

  // Seen head-on from behind, no cable may cross any socket but its own two.
  // U7, U12, U14 and U17 cover the ticket position and wrong installs touching neighbours.
  it.each([7, 12, 14, 17])('keeps every route off other sockets seen from behind, server at U%i', (u) => {
    const endpoints = allCablingEndpoints(u);
    const byId = new Map(endpoints.map((endpoint) => [endpoint.id, endpoint]));
    const pairs = [
      ['srv-app02-psu1', 'pdu-a-outlet-7'], ['srv-app02-psu2', 'pdu-b-outlet-7'],
      ['srv-app02-psu1', 'pdu-b-outlet-12'], ['srv-app02-psu2', 'pdu-a-outlet-3'],
      ['srv-app02-bmc', 'sw-mgmt-port-12'], ['srv-app02-nic1', 'sw-core-port-24'],
      ['fs01-psu1', 'pdu-a-outlet-1'], ['fs01-psu2', 'pdu-b-outlet-1'], ['fs01-nic1-port', 'sw-core-port-10'],
      ['db01-psu1', 'pdu-a-outlet-2'], ['db01-psu2', 'pdu-b-outlet-2'], ['db01-nic1-port', 'sw-core-port-11'],
    ];
    const crossings: string[] = [];
    for (const [firstId, secondId] of pairs) {
      const route = cableRouteForEndpoints(byId.get(firstId)!, byId.get(secondId)!);
      for (const other of endpoints) {
        if (other.id === firstId || other.id === secondId) continue;
        const area = endpointHitArea(other);
        // Drawn frame (1.65 x half size) grown by the cable radius.
        const halfW = area.halfWidth * 0.825 + CABLE_RADIUS;
        const halfH = area.halfHeight * 0.825 + CABLE_RADIUS;
        const hit = route.slice(1).some((end, index) => {
          const start = route[index];
          return Math.max(start.x, end.x) > other.position.x - halfW && Math.min(start.x, end.x) < other.position.x + halfW
            && Math.max(start.y, end.y) > other.position.y - halfH && Math.min(start.y, end.y) < other.position.y + halfH;
        });
        if (hit) crossings.push(`${firstId}>${secondId} crosses ${other.id}`);
      }
    }
    expect(crossings).toEqual([]);
  });

  it('routes every upper-bank outlet around all server sockets', () => {
    const endpoints = allCablingEndpoints();
    const byId = new Map(endpoints.map((endpoint) => [endpoint.id, endpoint]));
    const serverPower = endpoints.filter((endpoint) => endpoint.kind === 'psu' && endpoint.deviceId.startsWith('srv-'));
    for (const prefix of ['a', 'b'] as const) {
      for (let index = PDU_OUTLET_COUNT / 2 + 1; index <= PDU_OUTLET_COUNT; index += 1) {
        const outletId = `pdu-${prefix}-outlet-${index}`;
        for (const server of serverPower) {
          const outlet = byId.get(outletId)!;
          expect(routeAvoidsPortAreas(cableRouteForEndpoints(server, outlet), endpoints, server.id, outlet.id)).toBe(true);
        }
      }
    }
  });

  it('gives each Lesson F network cable a distinct channel line', () => {
    const endpoints = allCablingEndpoints(14, {}, {}, true, true);
    const byId = new Map(endpoints.map((endpoint) => [endpoint.id, endpoint]));
    const pairs = [
      ['fs01-nic1-port', 'sw-core-port-10'],
      ['db01-nic1-port', 'sw-core-port-11'],
      ['srv-bak01-nic1', 'sw-core-port-12'],
      ['srv-app03-nic1', 'sw-core-port-13'],
      ['srv-web01-nic1', 'sw-core-port-14'],
      ['srv-web02-nic1', 'sw-core-port-15'],
      ['srv-app02-nic1', 'sw-core-port-24'],
    ] as const;
    const channels = pairs.map(([firstId, secondId]) => {
      const route = cableRouteForEndpoints(byId.get(firstId)!, byId.get(secondId)!);
      return route.slice(4, 6).map((point) => [point.x, point.z] as const);
    });
    for (let first = 0; first < channels.length; first += 1) {
      for (let second = first + 1; second < channels.length; second += 1) {
        expect(Math.abs(channels[first][0][0] - channels[second][0][0]) > 0.04 || Math.abs(channels[first][0][1] - channels[second][0][1]) > 0.04).toBe(true);
      }
    }
  });

  it('keeps FS01 and DB01 routes off unrelated sockets after both devices move', () => {
    const endpoints = allCablingEndpoints(14, { fs01: 17, db01: 12 });
    const byId = new Map(endpoints.map((endpoint) => [endpoint.id, endpoint]));
    const pairs = [
      ['fs01-psu1', 'pdu-a-outlet-1'], ['fs01-psu2', 'pdu-b-outlet-1'], ['fs01-nic1-port', 'sw-core-port-10'],
      ['db01-psu1', 'pdu-a-outlet-2'], ['db01-psu2', 'pdu-b-outlet-2'], ['db01-nic1-port', 'sw-core-port-11'],
    ] as const;
    for (const [firstId, secondId] of pairs) {
      const first = byId.get(firstId)!;
      const second = byId.get(secondId)!;
      expect(routeAvoidsPortAreas(cableRouteForEndpoints(first, second), endpoints, firstId, secondId)).toBe(true);
    }
  });

  it('leaves a server socket vertically into a shared clear lane before going sideways', () => {
    const endpoints = allCablingEndpoints();
    const first = endpoints.find((endpoint) => endpoint.id === 'srv-app02-bmc')!;
    const second = endpoints.find((endpoint) => endpoint.id === 'sw-mgmt-port-12')!;
    const route = cableRouteForEndpoints(first, second);
    expect(route[2].x).toBe(first.position.x);
    expect(route[2].y).toBeLessThan(first.position.y);
    expect(route[3].y).toBe(route[2].y);
    expect(routeAvoidsPortAreas(route, endpoints, first.id, second.id)).toBe(true);
  });

  it('puts PDU horizontal legs between adjacent outlets instead of through an outlet', () => {
    const endpoints = allCablingEndpoints();
    const first = endpoints.find((endpoint) => endpoint.id === 'srv-app02-psu1')!;
    const second = endpoints.find((endpoint) => endpoint.id === 'pdu-a-outlet-7')!;
    const route = cableRouteForEndpoints(first, second);
    const pduLeg = route.find((point, index) => index > 0 && point.x === second.position.x && point.z < second.position.z);
    expect(pduLeg).toBeDefined();
    expect(pduLeg!.y).toBeCloseTo(second.position.y + PDU_OUTLET_PITCH / 2);
    expect(routeAvoidsPortAreas(route, endpoints, first.id, second.id)).toBe(true);
  });

  it('uses the top-bank clearance lane for outlet 24 without crossing switch ports', () => {
    const endpoints = allCablingEndpoints();
    const first = endpoints.find((endpoint) => endpoint.id === 'srv-app02-psu1')!;
    const second = endpoints.find((endpoint) => endpoint.id === `pdu-a-outlet-${PDU_OUTLET_COUNT}`)!;
    const route = cableRouteForEndpoints(first, second);
    const pduLeg = route.find((point, index) => index > 0 && point.x === second.position.x && point.z < second.position.z);
    expect(pduLeg).toBeDefined();
    expect(pduLeg!.y).toBeCloseTo(second.position.y - PDU_OUTLET_PITCH / 2);
    expect(routeAvoidsPortAreas(route, endpoints, first.id, second.id)).toBe(true);
  });
});
