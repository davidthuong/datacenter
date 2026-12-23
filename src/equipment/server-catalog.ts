// Keep the catalogue independent from the scene module so rear-port geometry cannot
// become NaN through a geometry ↔ catalogue import cycle.
export const EQUIPMENT_WIDTH_INCHES = 19;
export const U_HEIGHT_INCHES = 1.75;
export const SERVER_DEPTH = 28;
export const EQUIPMENT_WIDTH = EQUIPMENT_WIDTH_INCHES;
export const SERVER_GAP_INCHES = 0.12;
export const SERVER_REAR_PORT_Z = -(SERVER_DEPTH / 2) - 0.2;

export type ServerHeightU = 1 | 2 | 4;
export type ServerPortName = 'PSU1' | 'PSU2' | 'BMC' | 'NIC1';
export type ServerFrontStyle = 'general' | 'storage' | 'gpu';
export type DriveBayKind = 'small-caddy' | 'large-caddy' | 'gpu-module';

export interface ServerPortOffset {
  /** Local x offset in inches from the server centre. */
  x: number;
  /** Local y offset in inches from the server centre. */
  y: number;
  /** Local z offset in inches from the server centre; the rear is negative z. */
  z: number;
}

export interface DriveBayLayout {
  rows: number;
  columns: number;
  bayCount: number;
  kind: DriveBayKind;
}

export interface ServerModel {
  id: string;
  displayName: string;
  modelName: string;
  heightU: ServerHeightU;
  depth: number;
  weightKg: number;
  /** True when the model exceeds the 18 kg solo-lift threshold. */
  requiresTwoPeople: boolean;
  powerDrawW: number;
  psuCount: 2;
  psuRatingW: number;
  driveBayLayout: DriveBayLayout;
  frontStyle: ServerFrontStyle;
  rearPorts: Readonly<Record<ServerPortName, ServerPortOffset>>;
}

const port = (x: number, y: number): ServerPortOffset => ({ x, y, z: SERVER_REAR_PORT_Z });

const portsFor = (psuY: number, dataY: number): Readonly<Record<ServerPortName, ServerPortOffset>> => ({
  PSU1: port(-6.6, psuY),
  PSU2: port(6.6, psuY),
  BMC: port(-1.8, dataY),
  NIC1: port(1.8, dataY),
});

function model(input: Omit<ServerModel, 'requiresTwoPeople'>): ServerModel {
  return { ...input, requiresTwoPeople: input.weightKg > 18 };
}

export const SERVER_CATALOG = [
  model({
    id: 'nebula-n1-general',
    displayName: 'Nebula N1 · server đa dụng 1U',
    modelName: 'Nebula N1 General',
    heightU: 1,
    depth: SERVER_DEPTH,
    weightKg: 14,
    powerDrawW: 260,
    psuCount: 2,
    psuRatingW: 500,
    driveBayLayout: { rows: 1, columns: 4, bayCount: 4, kind: 'small-caddy' },
    frontStyle: 'general',
    rearPorts: portsFor(-0.43, 0.43),
  }),
  model({
    id: 'nebula-n2-general',
    displayName: 'Nebula N2 · server đa dụng 2U',
    modelName: 'Nebula N2 General',
    heightU: 2,
    depth: SERVER_DEPTH,
    weightKg: 24,
    powerDrawW: 420,
    psuCount: 2,
    psuRatingW: 750,
    driveBayLayout: { rows: 2, columns: 6, bayCount: 12, kind: 'small-caddy' },
    frontStyle: 'general',
    // These are the existing SRV-APP02 offsets used by cabling.ts.
    rearPorts: portsFor(0, 0.72),
  }),
  model({
    id: 'nebula-s4-storage',
    displayName: 'Nebula S4 · server lưu trữ 4U',
    modelName: 'Nebula S4 Storage',
    heightU: 4,
    depth: SERVER_DEPTH,
    weightKg: 38,
    powerDrawW: 880,
    psuCount: 2,
    psuRatingW: 1200,
    driveBayLayout: { rows: 4, columns: 6, bayCount: 24, kind: 'large-caddy' },
    frontStyle: 'storage',
    rearPorts: portsFor(-1.08, 1.08),
  }),
  model({
    id: 'nebula-g4-compute',
    displayName: 'Nebula G4 · server GPU 4U',
    modelName: 'Nebula G4 Compute',
    heightU: 4,
    depth: SERVER_DEPTH,
    weightKg: 41,
    powerDrawW: 1650,
    psuCount: 2,
    psuRatingW: 2000,
    driveBayLayout: { rows: 1, columns: 4, bayCount: 4, kind: 'gpu-module' },
    frontStyle: 'gpu',
    rearPorts: portsFor(-1.12, 1.12),
  }),
] as const satisfies readonly ServerModel[];

export type ServerModelId = typeof SERVER_CATALOG[number]['id'];

export function getServerModel(id: ServerModelId | string): ServerModel | undefined {
  return SERVER_CATALOG.find((item) => item.id === id);
}

export function getRearPortOffsets(modelOrId: ServerModel | ServerModelId | string): Readonly<Record<ServerPortName, ServerPortOffset>> {
  const item = typeof modelOrId === 'string' ? getServerModel(modelOrId) : modelOrId;
  if (!item) throw new Error(`Unknown Nebula server model: ${String(modelOrId)}`);
  return item.rearPorts;
}

export function serverHeightInches(serverModel: Pick<ServerModel, 'heightU'>): number {
  return serverModel.heightU * U_HEIGHT_INCHES - SERVER_GAP_INCHES;
}

export function portInsideRearFace(serverModel: Pick<ServerModel, 'heightU' | 'depth'>, offset: ServerPortOffset): boolean {
  const halfHeight = serverHeightInches(serverModel) / 2;
  return Math.abs(offset.x) < EQUIPMENT_WIDTH_INCHES / 2
    && Math.abs(offset.y) < halfHeight
    && Math.abs(offset.z) <= serverModel.depth / 2 + 0.25;
}
