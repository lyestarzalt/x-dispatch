import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { absorbSocketErrors } from './socketErrors';

describe('absorbSocketErrors', () => {
  it('takes an error the socket would otherwise throw', () => {
    const socket = new EventEmitter();
    const epipe = new Error('write EPIPE');
    expect(() => socket.emit('error', epipe)).toThrow('write EPIPE');

    const onError = vi.fn();
    absorbSocketErrors({ socket }, onError);

    expect(() => socket.emit('error', epipe)).not.toThrow();
    expect(onError).toHaveBeenCalledWith(epipe);
  });

  it('listens once however often it is asked', () => {
    const socket = new EventEmitter();
    absorbSocketErrors({ socket }, vi.fn());
    absorbSocketErrors({ socket }, vi.fn());
    expect(socket.listenerCount('error')).toBe(1);
  });

  it('accepts a transport that has no socket yet', () => {
    expect(() => absorbSocketErrors({}, vi.fn())).not.toThrow();
    expect(() => absorbSocketErrors(null, vi.fn())).not.toThrow();
  });
});
