import { NextResponse } from 'next/server'
import { getT } from '@/lib/i18n/translate'
import type { ContactIdsError, ListInputError } from './validate'

const t = getT('Api')

export function listInputErrorResponse(error: ListInputError) {
  const message =
    error === 'invalid_body'
      ? t('common.invalidRequestBody')
      : error === 'name_required'
        ? t('recipientLists.nameRequired')
        : error === 'name_too_long'
          ? t('recipientLists.nameTooLong')
          : t('recipientLists.descriptionTooLong')
  return NextResponse.json({ error: message, code: error }, { status: 400 })
}

export function contactIdsErrorResponse(error: ContactIdsError) {
  const message =
    error === 'too_many_contact_ids'
      ? t('recipientLists.tooManyContacts')
      : t('recipientLists.contactIdsRequired')
  return NextResponse.json({ error: message, code: error }, { status: 400 })
}

export function uniqueNameConflict() {
  return NextResponse.json(
    { error: t('recipientLists.nameTaken'), code: 'name_taken' },
    { status: 409 },
  )
}

export function listNotFound() {
  return NextResponse.json({ error: t('common.notFound') }, { status: 404 })
}
