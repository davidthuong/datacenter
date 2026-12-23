import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { allCablingEndpoints } from '../src/lessons/c/scene/cabling';
import {
  EQUIPMENT_WIDTH,
  SERVER_CATALOG,
  SERVER_DEPTH,
  getRearPortOffsets,
  portInsideRearFace,
  serverHeightInches,
} from '../src/equipment/server-catalog';
import { buildServerMesh, countServerDrawCalls } from '../src/equipment/server-mesh';

const PORT_NAMES = ['PSU1', 'PSU2', 'BMC', 'NIC1'] as const;

function serverCenterY(startU: number): number {
  return (startU - 1) * 1.75 + 1.75;
}

function collectMeshes(group: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  group.traverse((object) => {
    if (object instanceof THREE.Mesh) meshes.push(object);
  });
  return meshes;
}

function portOverlaps(first: typeof PORT_NAMES[number], second: typeof PORT_NAMES[number], offsets: ReturnType<typeof getRearPortOffsets>): boolean {
  const a = offsets[first];
  const b = offsets[second];
  const aHalfWidth = first.startsWith('PSU') ? 1.7 : 0.5;
  const bHalfWidth = second.startsWith('PSU') ? 1.7 : 0.5;
  const aHalfHeight = first.startsWith('PSU') ? 0.42 : 0.3;
  const bHalfHeight = second.startsWith('PSU') ? 0.42 : 0.3;
  return Math.abs(a.x - b.x) < aHalfWidth + bHalfWidth
    && Math.abs(a.y - b.y) < aHalfHeight + bHalfHeight
    && Math.abs(a.z - b.z) < 0.22;
}

describe('Nebula server catalogue', () => {
  it('contains the four required fictional form factors with physical metadata', () => {
    expect(SERVER_CATALOG).toHaveLength(4);
    expect(new Set(SERVER_CATALOG.map((model) => model.heightU))).toEqual(new Set([1, 2, 4]));
    expect(SERVER_CATALOG.map((model) => model.id)).toEqual([
      'nebula-n1-general',
      'nebula-n2-general',
      'nebula-s4-storage',
      'nebula-g4-compute',
    ]);
    for (const model of SERVER_CATALOG) {
      expect(model.depth).toBe(SERVER_DEPTH);
      expect(model.psuCount).toBe(2);
      expect(model.psuRatingW).toBeGreaterThan(0);
      expect(model.powerDrawW).toBeGreaterThan(0);
      expect(model.requiresTwoPeople).toBe(model.weightKg > 18);
      expect(model.driveBayLayout.bayCount).toBe(model.driveBayLayout.rows * model.driveBayLayout.columns);
    }
    const storage = SERVER_CATALOG.find((model) => model.frontStyle === 'storage');
    const gpu = SERVER_CATALOG.find((model) => model.frontStyle === 'gpu');
    expect(storage?.driveBayLayout.kind).toBe('large-caddy');
    expect(storage?.driveBayLayout.bayCount).toBeGreaterThanOrEqual(20);
    expect(gpu?.driveBayLayout.kind).toBe('gpu-module');
  });

  it('keeps all named rear ports distinct and inside their model face', () => {
    for (const model of SERVER_CATALOG) {
      const offsets = getRearPortOffsets(model);
      for (const name of PORT_NAMES) {
        expect(portInsideRearFace(model, offsets[name])).toBe(true);
      }
      for (let first = 0; first < PORT_NAMES.length; first += 1) {
        for (let second = first + 1; second < PORT_NAMES.length; second += 1) {
          expect(portOverlaps(PORT_NAMES[first], PORT_NAMES[second], offsets)).toBe(false);
        }
      }
    }
  });

  it('matches the existing SRV-APP02 2U cabling offsets exactly', () => {
    const model = SERVER_CATALOG.find((item) => item.heightU === 2);
    expect(model).toBeDefined();
    const offsets = getRearPortOffsets(model!);
    const endpoints = allCablingEndpoints(14);
    const byId = new Map(endpoints.map((endpoint) => [endpoint.id, endpoint]));
    const endpointNames = { PSU1: 'srv-app02-psu1', PSU2: 'srv-app02-psu2', BMC: 'srv-app02-bmc', NIC1: 'srv-app02-nic1' } as const;
    for (const name of PORT_NAMES) {
      const endpoint = byId.get(endpointNames[name]);
      expect(endpoint).toBeDefined();
      expect(offsets[name].x).toBeCloseTo(endpoint!.position.x);
      expect(offsets[name].y).toBeCloseTo(endpoint!.position.y - serverCenterY(14));
      expect(offsets[name].z).toBeCloseTo(endpoint!.position.z);
    }
  });

  it('builds a centred chassis whose height follows the U count and whose body is the only pickable detail', () => {
    for (const model of SERVER_CATALOG) {
      const group = buildServerMesh(model, { name: `test-${model.id}` });
      const chassis = collectMeshes(group).find((mesh) => mesh.userData.chassis === true);
      expect(chassis).toBeDefined();
      const bodyGeometry = chassis!.geometry as THREE.BoxGeometry;
      expect(bodyGeometry.parameters.width).toBeCloseTo(18.6);
      expect(bodyGeometry.parameters.height).toBeCloseTo(serverHeightInches(model));
      expect(bodyGeometry.parameters.depth).toBe(SERVER_DEPTH);
      expect(group.userData.dimensions).toEqual({ width: EQUIPMENT_WIDTH, height: serverHeightInches(model), depth: SERVER_DEPTH });
      expect(collectMeshes(group).filter((mesh) => mesh.userData.chassis === true)).toHaveLength(1);
      for (const mesh of collectMeshes(group).filter((item) => item !== chassis)) {
        expect(mesh.userData.raycastable).toBe(false);
        expect(mesh.userData.detail).toBe(true);
      }
      group.dispose();
    }
  });

  it('keeps each detailed model below the per-server draw-call budget', () => {
    for (const model of SERVER_CATALOG) {
      const group = buildServerMesh(model, { name: model.modelName });
      expect(countServerDrawCalls(group)).toBeLessThan(30);
      expect(group.userData.drawCalls).toBe(countServerDrawCalls(group));
      if (model.frontStyle === 'gpu') expect(group.getObjectByName('gpu-front-modules')).toBeDefined();
      if (model.frontStyle === 'storage') expect(group.getObjectByName('large-drive-caddies')).toBeDefined();
      group.dispose();
    }
  });

  it('disposes every shared geometry and material, and does so idempotently', () => {
    const group = buildServerMesh(SERVER_CATALOG[2], { name: 'disposal-test' });
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.geometry || !mesh.material) return;
      geometries.add(mesh.geometry);
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        materials.add(material);
      }
    });
    const geometrySpies = [...geometries].map((geometry) => vi.spyOn(geometry, 'dispose'));
    const materialSpies = [...materials].map((material) => vi.spyOn(material, 'dispose'));
    group.dispose();
    group.dispose();
    expect(geometrySpies.every((spy) => spy.mock.calls.length === 1)).toBe(true);
    expect(materialSpies.every((spy) => spy.mock.calls.length === 1)).toBe(true);
    expect(group.userData.disposed).toBe(true);
  });
});
