import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { sceneTextures, sendSome } from './warmUp';

describe('sceneTextures', () => {
  it('finds each texture of every surface once, in materials and lists of them', () => {
    const paint = new Texture();
    const bumps = new Texture();
    const cloth = new Texture();
    const root = new Group();
    root.add(
      new Mesh(new BoxGeometry(), new MeshStandardMaterial({ map: paint, normalMap: bumps }))
    );
    root.add(
      new Mesh(new BoxGeometry(), [
        new MeshStandardMaterial({ map: paint }),
        new MeshStandardMaterial({ map: cloth }),
      ])
    );
    const found = sceneTextures(root);
    expect(found).toHaveLength(3);
    expect(found).toEqual(expect.arrayContaining([paint, bumps, cloth]));
  });
});

describe('sendSome', () => {
  it('sends a slice until the time is up and goes on from there', () => {
    const textures = [new Texture(), new Texture(), new Texture(), new Texture()];
    const sent: Texture[] = [];
    let clock = 0;
    // Each texture takes 10 ms; 15 ms allowed: two go, the next frame starts at the third.
    const next = sendSome(
      textures,
      0,
      (texture) => {
        sent.push(texture);
        clock += 10;
      },
      15,
      () => clock
    );
    expect(next).toBe(2);
    expect(sent).toEqual(textures.slice(0, 2));
    expect(
      sendSome(
        textures,
        next,
        () => undefined,
        1000,
        () => clock
      )
    ).toBe(4);
  });
});
