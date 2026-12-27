import { describe, expect, it } from 'vitest';
import { formatFileSize } from './fileSize';

describe('formatFileSize', () => {
  it('picks KB, MB or GB', () => {
    expect(formatFileSize(831_488)).toBe('812 KB');
    expect(formatFileSize(4.2 * 1024 * 1024)).toBe('4.2 MB');
    expect(formatFileSize(1.3 * 1024 ** 3)).toBe('1.3 GB');
  });
});
