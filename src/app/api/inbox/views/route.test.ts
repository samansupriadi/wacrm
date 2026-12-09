import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  count: 0,
  insertError: null as null | { code: string; message: string },
  inserts: [] as Record<string, unknown>[],
  deleteFilters: [] as Record<string, unknown>[],
  deleted: true,
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(async () => ({ accountId: 'acc-1', userId: 'user-1' })),
  toErrorResponse: vi.fn(() => Response.json({ error: 'auth' }, { status: 403 })),
}))

vi.mock('@/lib/automations/admin-client', () => ({
  supabaseAdmin: () => ({
    from: () => {
      const filters: Record<string, unknown> = {}
      let op: 'select' | 'insert' | 'delete' = 'select'
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: (col: string, value: unknown) => {
          filters[col] = value
          return builder
        },
        insert: (row: Record<string, unknown>) => {
          op = 'insert'
          h.inserts.push(row)
          return builder
        },
        delete: () => {
          op = 'delete'
          return builder
        },
        single: () =>
          Promise.resolve(
            h.insertError ? { data: null, error: h.insertError } : { data: { id: 'v1', name: 'x' }, error: null },
          ),
        then: (resolve: (v: unknown) => void) => {
          if (op === 'delete') {
            h.deleteFilters.push({ ...filters })
            return resolve({ data: h.deleted ? [{ id: 'v1' }] : [], error: null })
          }
          return resolve({ count: h.count, error: null })
        },
      }
      return builder
    },
  }),
}))

import { POST } from './route'
import { DELETE } from './[id]/route'

const post = (body: unknown) => POST(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }))
const VIEW = '0f8fad5b-d9cb-469f-a165-70867728950e'

beforeEach(() => {
  h.count = 0
  h.insertError = null
  h.inserts = []
  h.deleteFilters = []
  h.deleted = true
})

describe('POST /api/inbox/views', () => {
  it('saves the view for the caller with normalized filters', async () => {
    const res = await post({ name: ' Zakat ', filters: { filter: 'unassigned', tagIds: ['bad'], company: 'X' } })
    expect(res.status).toBe(201)
    expect(h.inserts[0]).toEqual({
      account_id: 'acc-1',
      user_id: 'user-1',
      name: 'Zakat',
      filters: { filter: 'unassigned', tagIds: [], company: 'X', division: null },
    })
  })

  it('rejects a missing name, the 21st view and a duplicate name', async () => {
    expect((await post({ name: '', filters: {} })).status).toBe(400)
    h.count = 20
    expect((await post({ name: 'A', filters: {} })).status).toBe(400)
    h.count = 0
    h.insertError = { code: '23505', message: 'dup' }
    expect((await post({ name: 'A', filters: {} })).status).toBe(409)
  })
})

describe('DELETE /api/inbox/views/:id', () => {
  it('only deletes the caller’s own view', async () => {
    const res = await DELETE(new Request('http://x'), { params: Promise.resolve({ id: VIEW }) })
    expect(res.status).toBe(200)
    expect(h.deleteFilters[0]).toEqual({ id: VIEW, account_id: 'acc-1', user_id: 'user-1' })
    h.deleted = false
    expect((await DELETE(new Request('http://x'), { params: Promise.resolve({ id: VIEW }) })).status).toBe(404)
  })
})
