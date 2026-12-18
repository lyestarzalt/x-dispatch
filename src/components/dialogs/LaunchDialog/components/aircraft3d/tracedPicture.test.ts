import {
  BoxGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  RectAreaLight,
  Scene,
  ShaderMaterial,
  SpotLight,
  Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import { LIGHT_TIGHT, LIT_FACE } from './photometry';
import { solidCopy } from './tracedPicture';

const asIs = { of: (material: MeshStandardMaterial) => material };

function hall() {
  const scene = new Scene();
  const moved = new Group();
  moved.position.set(10, 0, -5);
  moved.rotation.y = Math.PI;
  scene.add(moved);
  const box = new BoxGeometry(1, 1, 1);
  const solid = new Mesh(box, new MeshStandardMaterial());
  solid.position.set(1, 2, 3);
  const sky = new Mesh(box, new ShaderMaterial());
  const glow = new Mesh(box, new MeshBasicMaterial());
  const hidden = new Mesh(box, new MeshStandardMaterial());
  hidden.visible = false;
  const shade = new Mesh(box, new MeshStandardMaterial());
  shade.layers.set(2);
  moved.add(solid, sky, glow, hidden, shade);
  return { scene, moved, solid, box };
}

describe('solidCopy', () => {
  it('takes a sheet that keeps light out for a black wall, from either side', () => {
    const { scene, moved, box } = hall();
    const sheet = new Mesh(box, new MeshBasicMaterial());
    sheet.userData[LIGHT_TIGHT] = true;
    moved.add(sheet);
    const copy = solidCopy(scene, new PerspectiveCamera(), asIs);
    const walls = copy.children.filter(
      (child): child is Mesh => child instanceof Mesh && child.geometry === box
    );
    expect(walls).toHaveLength(1);
    const material = (walls[0] as Mesh).material as MeshStandardMaterial;
    expect(material.color.getHex()).toBe(0);
    expect(material.side).toBe(DoubleSide);
  });

  it('keeps only what is drawn with a standard material, where it stands in the world', () => {
    const { scene, solid, box } = hall();
    const copy = solidCopy(scene, new PerspectiveCamera(), asIs);
    const meshes = copy.children.filter((child): child is Mesh => child instanceof Mesh);
    expect(meshes).toHaveLength(1);
    const [mesh] = meshes as [Mesh];
    expect(mesh.material).toBe(solid.material);
    // Turned half round with its group, then moved with it: (1, 2, 3) lands at (9, 2, -8).
    const at = mesh.matrixWorld.elements;
    expect(at[12]).toBeCloseTo(9);
    expect(at[13]).toBeCloseTo(2);
    expect(at[14]).toBeCloseTo(-8);
    // The corners are shared, under a geometry of its own.
    expect(mesh.geometry).not.toBe(box);
    expect(mesh.geometry.getAttribute('position')).toBe(box.getAttribute('position'));
    expect(mesh.geometry.index).toBe(box.index);
  });

  it('hangs each lit lamp clear of its fitting, still aimed where it was', () => {
    const { scene, moved } = hall();
    const lamp = new SpotLight(0xffffff, 100);
    lamp.position.set(0, 12, 0);
    lamp.target.position.set(0, 0, 0);
    const out = new SpotLight(0xffffff, 0);
    moved.add(lamp, lamp.target, out, out.target, new RectAreaLight(0xffffff, 13, 4, 4));
    const copy = solidCopy(scene, new PerspectiveCamera(), asIs);
    const lights = copy.children.filter((child) => (child as SpotLight).isLight);
    expect(lights).toHaveLength(1);
    const [traced] = lights as [SpotLight];
    expect(traced.position.x).toBeCloseTo(10);
    expect(traced.position.y).toBeLessThan(12);
    expect(traced.position.y).toBeGreaterThan(11);
    expect(traced.position.z).toBeCloseTo(-5);
    expect(traced.target.position.y).toBeCloseTo(0);
    expect(traced.castShadow).toBe(false);
  });

  it('follows a lamp that is a lit face as a round face of its size, as bright as its candela says', () => {
    const { scene, moved } = hall();
    const lamp = new SpotLight(0xffffff, 100);
    lamp.position.set(0, 12, 0);
    lamp.target.position.set(0, 0, 0);
    lamp.userData[LIT_FACE] = 0.5;
    moved.add(lamp, lamp.target);
    const copy = solidCopy(scene, new PerspectiveCamera(), asIs);
    const lights = copy.children.filter((child) => (child as RectAreaLight).isLight);
    expect(lights).toHaveLength(1);
    const [face] = lights as [RectAreaLight & { isCircular?: boolean }];
    expect(face.isRectAreaLight).toBe(true);
    expect(face.isCircular).toBe(true);
    expect(face.width).toBeCloseTo(1);
    // 100 cd from a face of pi / 4 square metres.
    expect(face.intensity).toBeCloseTo(100 / (Math.PI * 0.25));
    expect(face.position.y).toBeLessThan(12);
    // A rectangular light shines along its own -Z: straight down here.
    const facing = new Vector3(0, 0, -1).applyQuaternion(face.quaternion);
    expect(facing.y).toBeCloseTo(-1);
  });
});
