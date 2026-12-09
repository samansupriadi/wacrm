import { beforeEach, describe, expect, it, vi } from 'vitest'

const DIV = '0f8fad5b-d9cb-469f-a165-70867728950e'
const U1 = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
const U2 = '16fd2706-8baf-433b-82eb-8c7fada847da'

const h = vi.hoisted(() => ({
  divisionExists: true,
  accountMembers: new Set<string>(),
  deletes: [] as { filters: Record<string, unknown>; not: string | null }[],
  upserts: [] as Record<string, unknown>[][],
  role: 'admin' as 'admin' | 'denied',
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(async () => {
    if (h.role === 'denied') throw new Error('forbidden')
    return { accountId: 'acc-1', userId: 'admin-1' }
  }),
  toErrorResponse: vi.fn(() => Response.json({ error: 'auth' }, { status: 403 })),
}))

vi.mock('@/lib/automations/admin-client', () => ({
  supabaseAdmin: () => ({
    from: (table: string) => {
      const filters: Record<string, unknown> = {}
      let inIds: string[] = []
      let notClause: string | null = null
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
        not: (_col: string, _op: string, value: string) => {
          notClause = value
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
            data: table === 'divisions' && h.divisionExists && filters.account_id === 'acc-1' ? { id: filters.id } : null,
            error: null,
          }),
        then: (resolve: (v: { data: unknown; error: null }) => void) => {
          if (table === 'profiles') {
            const ok = filters.account_id === 'acc-1'
            return resolve({
              data: inIds.filter((id) => ok && h.accountMembers.has(id)).map((id) => ({ user_id: id })),
              error: null,
            })
          }
          if (table === 'division_members' && op === 'delete') {
            h.deletes.push({ filters: { ...filters }, not: notClause })
          }
          return resolve({ data: null, error: null })
        },
      }
      return builder
    },
  }),
}))

import { PUT } from './route'

const put = (body: unknown) =>
  PUT(new Request('http://x', { method: 'PUT', body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: DIV }),
  })

beforeEach(() => {
  h.divisionExists = true
  h.accountMembers = new Set([U1, U2])
  h.deletes = []
  h.upserts = []
  h.role = 'admin'
})

describe('PUT /api/divisions/:id/members', () => {
  it('replaces the member set within the account', async () => {
    const res = await put({ user_ids: [U1] })
    expect(res.status).toBe(200)
    expect(h.deletes).toEqual([{ filters: { division_id: DIV, account_id: 'acc-1' }, not: `(${U1})` }])
    expect(h.upserts).toEqual([[{ division_id: DIV, user_id: U1, account_id: 'acc-1' }]])
  })

  it('rejects users from another account without writing', async () => {
    h.accountMembers = new Set([U1])
    const res = await put({ user_ids: [U1, U2] })
    expect(res.status).toBe(400)
    expect(h.deletes).toEqual([])
    expect(h.upserts).toEqual([])
  })

  it('clears the division with an empty list', async () => {
    const res = await put({ user_ids: [] })
    expect(res.status).toBe(200)
    expect(h.deletes[0].not).toBeNull()
    expect(h.upserts).toEqual([])
  })

  it('404s for a division outside the account and 403s for non-admins', async () => {
    h.divisionExists = false
    expect((await put({ user_ids: [U1] })).status).toBe(404)
    h.role = 'denied'
    expect((await put({ user_ids: [U1] })).status).toBe(403)
  })
})
