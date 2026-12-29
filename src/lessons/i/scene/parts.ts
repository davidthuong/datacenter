import * as THREE from 'three';

export const COLORS = {
  bg: 0x071116, floor: 0x0b1c22, black: 0x061016, post: 0x86a8aa, postEdge: 0xb9d8d1,
  frame: 0x536e73, frameDark: 0x1d343c, chassis: 0x31535c, chassisDark: 0x142a33, steel: 0x8fa9ab, silver: 0xc6d8d1,
  board: 0x1c5a4b, module: 0x2c8a5c, chip: 0x10181b, shroud: 0x46585d, touch: 0x3f7fd0,
  mint: 0x7af0bd, blue: 0x52a9ff, amber: 0xf1b85a, red: 0xfb7878, white: 0xf2f7f4, dark: 0x05080a,
} as const;

export type Vec = [number, number, number];
export type Targets = Map<string, THREE.Object3D>;

export function material(color: number, options: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.58, metalness: 0.4, ...options });
}

export function box(parent: THREE.Object3D, size: Vec, position: Vec, color: number, options: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material(color, options));
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}

export function group(parent: THREE.Object3D, name: string, position: Vec = [0, 0, 0]): THREE.Group {
  const item = new THREE.Group();
  item.name = name;
  item.position.set(...position);
  parent.add(item);
  return item;
}

/** A canvas picture as a texture; `draw` is skipped where there is no 2D canvas (tests). */
export function picture(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context) draw(context);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Lines of text that fill the picture, on a dark backing so they stay readable over any part. */
export function drawLines(context: CanvasRenderingContext2D, lines: string[], color: string, backing: string | null): void {
  const { width, height } = context.canvas;
  if (backing) { context.fillStyle = backing; context.fillRect(0, 0, width, height); }
  const row = height / lines.length;
  context.fillStyle = color;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  lines.forEach((line, index) => {
    const size = Math.round(row * 0.78);
    context.font = `700 ${size}px ui-monospace, Consolas, monospace`;
    const wide = context.measureText(line).width;
    if (wide > width * 0.94) context.font = `700 ${Math.floor(size * width * 0.94 / wide)}px ui-monospace, Consolas, monospace`;
    context.fillText(line, width / 2, row * (index + 0.54));
  });
}

const BACKING = 'rgba(5, 14, 18, 0.82)';

function textPicture(lines: string | string[], size: [number, number], color: string, backing: string | null): THREE.CanvasTexture {
  const pixels = 128;
  return picture(Math.round(pixels * size[0] / size[1]), pixels, (context) => drawLines(context, [lines].flat(), color, backing));
}

/** Text printed on a face of a machine; it turns with the machine. The face looks towards +z, or -z when `back`. */
export function print(parent: THREE.Object3D, text: string, position: Vec, size: [number, number], color = '#d7e8e7', backing: string | null = null, back = false): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(...size), new THREE.MeshBasicMaterial({ map: textPicture(text, size, color, backing), transparent: true }));
  mesh.position.set(...position);
  if (back) mesh.rotation.y = Math.PI;
  parent.add(mesh);
  return mesh;
}

/** Text that always faces the camera. */
export function label(parent: THREE.Object3D, lines: string | string[], position: Vec, size: [number, number], color = '#d7e8e7', backing: string | null = BACKING): THREE.Sprite {
  const texture = textPicture(lines, size, color, backing);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set(size[0], size[1], 1);
  sprite.position.set(...position);
  parent.add(sprite);
  return sprite;
}

/** An invisible hit area made of one or more boxes. */
export function target(targets: Targets, parent: THREE.Object3D, id: string, ...boxes: { size: Vec; at: Vec }[]): THREE.Group {
  const item = group(parent, `target:${id}`, boxes[0].at);
  for (const { size, at } of boxes) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    mesh.position.set(at[0] - boxes[0].at[0], at[1] - boxes[0].at[1], at[2] - boxes[0].at[2]);
    item.add(mesh);
  }
  item.traverse((node) => { node.userData.target = id; });
  targets.set(id, item);
  return item;
}

export function setLamp(lamp: THREE.Mesh, color: number, on: boolean): void {
  const surface = lamp.material as THREE.MeshStandardMaterial;
  // Only its own light colours a lit lamp; added scene light would wash it out.
  surface.color.set(on ? COLORS.black : COLORS.frameDark);
  surface.emissive.set(on ? color : COLORS.black);
  surface.emissiveIntensity = 1;
}

export function lamp(parent: THREE.Object3D, size: Vec, position: Vec): THREE.Mesh {
  return box(parent, size, position, COLORS.frameDark, { metalness: 0.1 });
}

export function dispose(root: THREE.Object3D): void {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    mesh.geometry?.dispose();
    for (const item of [mesh.material].flat()) {
      (item as THREE.MeshBasicMaterial | undefined)?.map?.dispose();
      item?.dispose();
    }
  });
}
