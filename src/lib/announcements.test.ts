import { describe, expect, it } from 'vitest';
import { parseAnnouncementInput } from './announcements';

describe('parseAnnouncementInput', () => {
  it('requires a title on create, not on update', () => {
    expect(parseAnnouncementInput({}, { partial: false }).ok).toBe(false);
    expect(parseAnnouncementInput({}, { partial: true })).toEqual({
      ok: true,
      value: {},
    });
  });

  it('accepts a full announcement and normalises dates', () => {
    const r = parseAnnouncementInput(
      {
        title: '  Harga WhatsApp berubah ',
        body: 'Mulai 1 Oktober',
        link_url: 'https://developers.facebook.com/pricing',
        link_label: 'Detail',
        level: 'warning',
        starts_at: '2026-12-01T00:00:00+07:00',
        ends_at: '2026-12-31T00:00:00+07:00',
      },
      { partial: false }
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.title).toBe('Harga WhatsApp berubah');
      expect(r.value.starts_at).toBe('2026-11-30T17:00:00.000Z');
    }
  });

  it('rejects unsafe links, bad levels and inverted windows', () => {
    expect(
      parseAnnouncementInput(
        { title: 'x', link_url: 'javascript:alert(1)' },
        { partial: false }
      ).ok
    ).toBe(false);
    expect(
      parseAnnouncementInput(
        { title: 'x', level: 'danger' },
        { partial: false }
      ).ok
    ).toBe(false);
    expect(
      parseAnnouncementInput(
        {
          title: 'x',
          starts_at: '2026-12-10T00:00:00Z',
          ends_at: '2026-12-01T00:00:00Z',
        },
        { partial: false }
      ).ok
    ).toBe(false);
  });

  it('allows internal links and clearing optional fields', () => {
    const r = parseAnnouncementInput(
      { link_url: '/settings?tab=billing', ends_at: null, link_label: '' },
      { partial: true }
    );
    expect(r).toEqual({
      ok: true,
      value: {
        link_url: '/settings?tab=billing',
        ends_at: null,
        link_label: null,
      },
    });
  });
});
