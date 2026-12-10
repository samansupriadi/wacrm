import { contactHandle } from '@/lib/whatsapp/wa-identity';

/**
 * Contact masking for divisions with `mask_contacts` (migration 075).
 * A display rule only: the data is still loaded, the UI just does not
 * show it to masked members.
 */

const MASK = '•';

/** "+62 812-3456-7890" → "+62 8••-••••-•890": first 3 and last 3 digits stay. */
export function maskPhone(value: string): string {
  const digits = value.replace(/\D/g, '').length;
  if (digits === 0) return value;
  const keepHead = digits > 8 ? 3 : digits > 4 ? 1 : 0;
  const keepTail = digits > 6 ? 3 : digits > 2 ? 1 : 0;
  let seen = 0;
  return value.replace(/\d/g, (d) => {
    seen += 1;
    return seen <= keepHead || seen > digits - keepTail ? d : MASK;
  });
}

type HandleSource = Parameters<typeof contactHandle>[0];

/**
 * `contactHandle` with the phone number / opaque WhatsApp id masked.
 * Public @usernames are shown as-is: they are what the customer chose
 * to show businesses, not a private number.
 */
export function displayHandle(contact: HandleSource, masked: boolean): string {
  const handle = contactHandle(contact);
  if (!masked || !handle || handle.startsWith('@')) return handle;
  return maskPhone(handle);
}

/** Whether a member with `role` in these divisions sees masked contacts. */
export function shouldMask(
  role: string | null | undefined,
  divisions: readonly { mask_contacts: boolean }[],
): boolean {
  if (role !== 'agent' && role !== 'viewer') return false;
  return divisions.some((d) => d.mask_contacts);
}
