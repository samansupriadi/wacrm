import { describe, expect, it } from 'vitest';
import {
  generateReferralCode,
  parseBankDetails,
  payoutErrorKey,
} from './affiliates';
import { normalizeReferralCode } from './referral';

describe('referral codes', () => {
  it('normalises user input and rejects junk', () => {
    expect(normalizeReferralCode(' budi2026 ')).toBe('BUDI2026');
    expect(normalizeReferralCode('<script>')).toBeNull();
    expect(normalizeReferralCode('ab')).toBeNull();
    expect(normalizeReferralCode(42)).toBeNull();
  });

  it('builds readable codes from the account name', () => {
    expect(generateReferralCode('Toko Maju Jaya', () => 7)).toBe('TOKOMA0007');
    expect(generateReferralCode('Café Ñoño', () => 1234)).toBe('CAFENO1234');
    expect(generateReferralCode('— 🚀 —', () => 1)).toBe('REF0001');
    expect(
      normalizeReferralCode(generateReferralCode('Anything at all'))
    ).not.toBeNull();
  });
});

describe('bank details', () => {
  it('accepts a complete Indonesian bank account', () => {
    expect(
      parseBankDetails({
        bank_name: 'BCA',
        bank_account_number: '123 456 7890',
        bank_account_holder: 'Budi',
      })
    ).toEqual({
      ok: true,
      value: {
        bank_name: 'BCA',
        bank_account_number: '123 456 7890',
        bank_account_holder: 'Budi',
      },
    });
  });
  it('rejects missing or malformed fields', () => {
    expect(
      parseBankDetails({
        bank_name: 'BCA',
        bank_account_number: 'abc',
        bank_account_holder: 'Budi',
      }).ok
    ).toBe(false);
    expect(
      parseBankDetails({
        bank_name: '',
        bank_account_number: '1234',
        bank_account_holder: 'Budi',
      }).ok
    ).toBe(false);
    expect(parseBankDetails(null).ok).toBe(false);
  });
});

describe('payoutErrorKey', () => {
  it('maps the SQL refusals', () => {
    expect(payoutErrorKey({ message: 'affiliate:bank_missing' })).toBe(
      'bankMissing'
    );
    expect(payoutErrorKey({ message: 'affiliate:open_request' })).toBe(
      'openRequest'
    );
    expect(payoutErrorKey({ message: 'affiliate:below_minimum' })).toBe(
      'belowMinimum'
    );
    expect(payoutErrorKey({ message: 'other' })).toBeNull();
  });
});
