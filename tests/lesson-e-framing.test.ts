import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { framing, NAMED_BOUNDS } from '../src/lessons/e/scene/framing';

function project(point: THREE.Vector3, view: 'front' | 'rear' | 'table' | 'all', width: number, height: number) {
  const frame = framing(view, width / height);
  const camera = new THREE.PerspectiveCamera(frame.fov, width / height, 0.1, 400);
  camera.position.copy(frame.position);
  camera.lookAt(frame.target);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  const result = point.clone().project(camera);
  return { x: (result.x + 1) * width / 2, y: (1 - result.y) * height / 2 };
}

function projectedBounds(view: 'front' | 'rear' | 'table' | 'all', width: number, height: number) {
  const bounds = NAMED_BOUNDS[view];
  const corners = [bounds.min.x, bounds.max.x].flatMap((x) => [bounds.min.y, bounds.max.y].flatMap((y) => [bounds.min.z, bounds.max.z].map((z) => project(new THREE.Vector3(x, y, z), view, width, height))));
  return {
    left: Math.min(...corners.map((point) => point.x)), right: Math.max(...corners.map((point) => point.x)),
    top: Math.min(...corners.map((point) => point.y)), bottom: Math.max(...corners.map((point) => point.y)),
  };
}

describe('lesson E camera framing', () => {
  it('fits the complete server face wide and tall', () => {
    for (const view of ['front', 'rear'] as const) {
      const wide = projectedBounds(view, 1520, 520);
      const phone = projectedBounds(view, 390, 520);
      expect(wide.left).toBeGreaterThanOrEqual(0);
      expect(wide.right).toBeLessThanOrEqual(1520);
      expect(wide.right - wide.left).toBeGreaterThanOrEqual(1520 * 0.75);
      expect(phone.left).toBeGreaterThanOrEqual(0);
      expect(phone.right).toBeLessThanOrEqual(390);
      expect(phone.right - phone.left).toBeGreaterThanOrEqual(390 * 0.92);
    }
  });

  it('keeps table and faulty tray side by side in the table view', () => {
    const table = projectedBounds('table', 1520, 520);
    expect(table.left).toBeGreaterThanOrEqual(-1);
    expect(table.right).toBeLessThanOrEqual(1521);
    expect(table.right - table.left).toBeGreaterThan(300);
  });

  it('keeps the complete rack, server, table, and tray in the overview', () => {
    const overview = projectedBounds('all', 1520, 520);
    expect(overview.left).toBeGreaterThanOrEqual(0);
    expect(overview.right).toBeLessThanOrEqual(1520);
    expect(overview.top).toBeGreaterThanOrEqual(0);
    expect(overview.bottom).toBeLessThanOrEqual(520);
  });

  it('returns stable, named frames for the overview', () => {
    const first = framing('all', 1520 / 520);
    const second = framing('all', 1520 / 520);
    expect(first.position.toArray()).toEqual(second.position.toArray());
    expect(first.target.toArray()).toEqual(second.target.toArray());
    expect(first.fov).toBeGreaterThan(20);
    expect(first.fov).toBeLessThan(50);
  });
});
