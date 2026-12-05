import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  kindForMime,
  LIBRARY_ACCEPT,
  validateLibraryFile,
} from './library';
import { buildMediaPath } from '@/lib/storage/upload-media';

describe('media library helpers', () => {
  it('classifies MIME types the bucket accepts', () => {
    expect(kindForMime('image/png')).toBe('image');
    expect(kindForMime('video/mp4')).toBe('video');
    expect(kindForMime('application/pdf')).toBe('document');
    expect(kindForMime('audio/ogg')).toBeNull();
    expect(kindForMime('image/gif')).toBeNull();
    expect(LIBRARY_ACCEPT).toContain('application/pdf');
  });

  it('applies WhatsApp size caps per kind', () => {
    expect(
      validateLibraryFile({ type: 'image/jpeg', size: 4 * 1024 * 1024 })
    ).toBeNull();
    expect(
      validateLibraryFile({ type: 'image/jpeg', size: 6 * 1024 * 1024 })
    ).toBe('tooLarge');
    expect(
      validateLibraryFile({ type: 'application/pdf', size: 15 * 1024 * 1024 })
    ).toBeNull();
    expect(validateLibraryFile({ type: 'application/zip', size: 10 })).toBe(
      'unsupported'
    );
  });

  it('stores files inside the account library folder (matches the 065 CHECK)', () => {
    const p = buildMediaPath(
      'acc-1',
      'Katalog Harga 2026.pdf',
      1700000000000,
      'library'
    );
    expect(p).toBe(
      'account-acc-1/library/1700000000000-Katalog_Harga_2026.pdf'
    );
  });

  it('formats sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
