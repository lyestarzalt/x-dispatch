import { describe, expect, it } from 'vitest';
import { MessageChannel, receiveMessageOnPort } from 'worker_threads';
import { type BuildingsWorkerReply, transferable } from './buildingsWorkerProtocol';
import type { AirportScene, ScenePiece } from './loadAirportScene';

function piece(): ScenePiece {
  return {
    positions: new Float32Array(9),
    normals: new Int8Array(9),
    uvs: new Float32Array(6),
    indices: new Uint16Array(3),
    anchors: null,
    texture: 'wall',
    lit: null,
    doubleSided: false,
    cutoff: null,
    withinM: null,
    raised: false,
    around: null,
  } as unknown as ScenePiece;
}

function sceneReply(textures: AirportScene['textures']): BuildingsWorkerReply {
  const scene: AirportScene = {
    origin: { latitude: 43.66, longitude: 7.21 },
    textures,
    walls: [piece()],
    objects: [],
    triangles: 1,
    skipped: 0,
  };
  return { id: 1, ok: true, kind: 'scene', scene, builtInMs: 0 };
}

describe('transferable', () => {
  // X-DISPATCH-C6: a scene's textures were copied into the one message the worker posts, and
  // an add-on airport with large pictures made that message ask for 2.86 GB at once, which
  // took the whole app down. A texture that owns its bytes is handed over like the triangles.
  it("hands over a texture's bytes when the texture owns them", () => {
    const wall = new Uint8Array(4096).fill(7);
    const reply = sceneReply({ wall: { format: 'png', data: wall } });

    expect(transferable(reply)).toContain(wall.buffer);
  });

  it('leaves a texture that is a view of a larger buffer to be copied', () => {
    const file = new Uint8Array(8192).fill(3);
    const view = file.subarray(128, 4096);
    const reply = sceneReply({ wall: { format: 'dds', data: view } });

    expect(transferable(reply)).not.toContain(file.buffer);
  });

  it('lists a buffer two textures share once', () => {
    const shared = new Uint8Array(1024);
    const reply = sceneReply({
      a: { format: 'png', data: shared },
      b: { format: 'png', data: new Uint8Array(shared.buffer) },
    });

    const list = transferable(reply);
    expect(list.filter((buffer) => buffer === shared.buffer)).toHaveLength(1);
  });

  it('crosses to the other thread whole, leaving nothing behind to copy', () => {
    const wall = new Uint8Array(4096).fill(7);
    const reply = sceneReply({ wall: { format: 'png', data: wall } });
    const { port1, port2 } = new MessageChannel();

    port1.postMessage(reply, transferable(reply));
    const received = receiveMessageOnPort(port2)?.message as BuildingsWorkerReply;
    port1.close();

    // Handed over, not copied: the sender's array is empty afterwards.
    expect(wall.byteLength).toBe(0);
    if (!received.ok || received.kind !== 'scene' || !received.scene) throw new Error('no scene');
    const arrived = received.scene.textures.wall?.data;
    expect(arrived?.byteLength).toBe(4096);
    expect(arrived?.[100]).toBe(7);
  });

  it('has nothing to hand over for a failure or a ground reply', () => {
    expect(transferable({ id: 1, ok: false, message: 'no' })).toEqual([]);
  });
});
