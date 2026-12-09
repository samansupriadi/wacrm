import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  listExists: true,
  accountContacts: new Set<string>(),
  upserts: [] as Record<string, unknown>[][],
  deletes: [] as { filters: Record<string, unknown>; ids: string[] }[],
  role: 'agent' as 'agent' | 'denied',
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(async () => {
    if (h.role === 'denied') throw new Error('forbidden')
    return { accountId: 'acc-1', userId: 'user-1' }
  }),
  toErrorResponse: vi.fn(() => Response.json({ error: 'auth' }, { status: 403 })),
}))

vi.mock('@/lib/automations/admin-client', () => ({
  supabaseAdmin: () => ({
    from: (table: string) => {
      const filters: Record<string, unknown> = {}
      let inIds: string[] = []
      let op = 'select'
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: (col: string, value: unknown) => {
          filters[col] = value
          return builder
        },
        in: (_col: string, values: string[]) => {
          inIds = values
          return builder
        },
        update: () => {
          op = 'update'
          return builder
        },
        delete: () => {
          op = 'delete'
          return builder
        },
        upsert: (rows: Record<string, unknown>[]) => {
          h.upserts.push(rows)
          return Promise.resolve({ error: null })
        },
        maybeSingle: () =>
          Promise.resolve({
            data: table === 'recipient_lists' && h.listExists ? { id: filters.id } : null,
            error: null,
          }),
        then: (resolve: (v: { data: unknown; error: null }) => void) => {
          if (table === 'contacts') {
            const ok = filters.account_id === 'acc-1'
            return resolve({
              data: inIds.filter((id) => ok && h.accountContacts.has(id)).map((id) => ({ id })),
              error: null,
            })
          }
          if (table === 'recipient_list_members' && op === 'delete') {
            h.deletes.push({ filters: { ...filters }, ids: inIds })
            return resolve({ data: inIds.map((contact_id) => ({ contact_id })), error: null })
          }
          return resolve({ data: null, error: null })
        },
      }
      return builder
    },
  }),
}))

import { DELETE, POST } from './route'

const LIST = '3f2b8c1e-9a4d-4e2f-b6a1-0c9d8e7f6a5b'
const C1 = '11111111-1111-4111-8111-111111111111'
const C2 = '22222222-2222-4222-8222-222222222222'
const params = (id = LIST) => ({ params: Promise.resolve({ id }) })

function req(method: string, body: unknown) {
  return new Request(`http://localhost/api/recipient-lists/${LIST}/members`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  h.listExists = true
  h.accountContacts = new Set([C1])
  h.upserts = []
  h.deletes = []
  h.role = 'agent'
})

describe('/api/recipient-lists/[id]/members', () => {
  it('adds only contacts that belong to the account', async () => {
    const res = await POST(req('POST', { contact_ids: [C1, C2, C1] }), params())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ added: 1, skipped: 1 })
    expect(h.upserts).toEqual([[{ list_id: LIST, contact_id: C1, account_id: 'acc-1' }]])
  })

  it('returns 404 for a list outside the account or a bad id', async () => {
    h.listExists = false
    expect((await POST(req('POST', { contact_ids: [C1] }), params())).status).toBe(404)
    h.listExists = true
    expect((await POST(req('POST', { contact_ids: [C1] }), params('nope'))).status).toBe(404)
    expect(h.upserts).toEqual([])
  })

  it('rejects a body without valid contact ids', async () => {
    const res = await POST(req('POST', { contact_ids: ['x'] }), params())
    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('contact_ids_required')
  })

  it('requires the agent role', async () => {
    h.role = 'denied'
    expect((await POST(req('POST', { contact_ids: [C1] }), params())).status).toBe(403)
  })

  it('removes members scoped to the list and account', async () => {
    const res = await DELETE(req('DELETE', { contact_ids: [C1, C2] }), params())
    expect(await res.json()).toEqual({ removed: 2 })
    expect(h.deletes).toEqual([
      { filters: { list_id: LIST, account_id: 'acc-1' }, ids: [C1, C2] },
    ])
  })
})
