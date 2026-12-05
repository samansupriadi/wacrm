import { describe, expect, it } from 'vitest';

import {
  isSafeUrl,
  normalizeWhatsapp,
  parseBioInput,
  slugify,
  whatsappHref,
} from './bio';

const base = {
  slug: 'toko-maju',
  title: 'Toko Maju',
  bio: '',
  theme: 'emerald',
  links: [{ id: 'a1', title: 'Katalog', url: 'https://toko.test/katalog' }],
  whatsapp_number: '0812-3456-7890',
  published: true,
};

describe('parseBioInput', () => {
  it('accepts a valid page and normalizes the WhatsApp number', () => {
    const r = parseBioInput(base);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.whatsapp_number).toBe('6281234567890');
      expect(r.value.theme).toBe('emerald');
    }
  });

  it.each([
    [{ slug: 'A' }, 'slugInvalid'],
    [{ slug: 'ab--cd' }, 'slugInvalid'],
    [{ title: '  ' }, 'titleRequired'],
    [
      { links: [{ id: 'x', title: 'X', url: 'javascript:alert(1)' }] },
      'linkInvalid',
    ],
    [
      { links: [{ id: 'whatsapp', title: 'X', url: 'https://a.test' }] },
      'linkInvalid',
    ],
    [
      {
        links: [
          { id: 'd', title: 'A', url: 'https://a.test' },
          { id: 'd', title: 'B', url: 'https://b.test' },
        ],
      },
      'linkInvalid',
    ],
    [{ avatar_url: 'data:image/png;base64,xx' }, 'avatarInvalid'],
    [{ whatsapp_number: '12' }, 'whatsappInvalid'],
  ])('rejects %j', (patch, error) => {
    expect(parseBioInput({ ...base, ...patch })).toEqual({ ok: false, error });
  });

  it('falls back to the default theme', () => {
    const r = parseBioInput({ ...base, theme: 'neon' });
    expect(r.ok && r.value.theme).toBe('violet');
  });
});

describe('helpers', () => {
  it('slugifies names', () => {
    expect(slugify('Toko Maju Jaya!')).toBe('toko-maju-jaya');
    expect(slugify('Café Ñ')).toBe('cafe-n');
    expect(slugify('')).toBe('toko-link');
  });
  it('only allows http(s)', () => {
    expect(isSafeUrl('https://x.test')).toBe(true);
    expect(isSafeUrl('javascript:alert(1)')).toBe(false);
  });
  it('normalizes WhatsApp numbers', () => {
    expect(normalizeWhatsapp('')).toBeNull();
    expect(normalizeWhatsapp('+62 812 3456 7890')).toBe('6281234567890');
    expect(normalizeWhatsapp('abc')).toBe(false);
  });
  it('builds wa.me links', () => {
    expect(whatsappHref('628', 'Halo kak')).toBe(
      'https://wa.me/628?text=Halo%20kak'
    );
  });
});
