import { describe, expect, it } from 'vitest';
import { displayHandle, maskPhone, shouldMask } from './mask';

describe('maskPhone', () => {
  it('keeps the country prefix and last digits, preserving formatting', () => {
    expect(maskPhone('6281234567890')).toBe('628•••••••890');
    expect(maskPhone('+62 812-3456-7890')).toBe('+62 8••-••••-•890');
  });

  it('masks short values harder and leaves non-numbers alone', () => {
    expect(maskPhone('12345')).toBe('1•••5');
    expect(maskPhone('123')).toBe('••3');
    expect(maskPhone('abc')).toBe('abc');
  });
});

describe('displayHandle', () => {
  it('masks phones and opaque ids but not public usernames', () => {
    expect(displayHandle({ phone: '6281234567890' }, true)).toBe('628•••••••890');
    expect(displayHandle({ phone: '6281234567890' }, false)).toBe('6281234567890');
    expect(displayHandle({ phone: '', wa_username: 'budi' }, true)).toBe('@budi');
    expect(displayHandle({ phone: null, wa_user_id: 'ID.1234567890' }, true)).toBe('ID.123••••890');
  });
});

describe('shouldMask', () => {
  it('applies to agents and viewers in a masked division only', () => {
    expect(shouldMask('agent', [{ mask_contacts: false }, { mask_contacts: true }])).toBe(true);
    expect(shouldMask('viewer', [{ mask_contacts: true }])).toBe(true);
    expect(shouldMask('agent', [{ mask_contacts: false }])).toBe(false);
    expect(shouldMask('admin', [{ mask_contacts: true }])).toBe(false);
    expect(shouldMask('owner', [{ mask_contacts: true }])).toBe(false);
  });
});
