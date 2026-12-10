import { NextResponse } from 'next/server';
import { getT } from '@/lib/i18n/translate';
import type { DivisionInputError } from './validate';

const t = getT('Api');

export function divisionInputErrorResponse(error: DivisionInputError | 'invalid_members') {
  const message =
    error === 'name_required'
      ? t('divisions.nameRequired')
      : error === 'name_too_long'
        ? t('divisions.nameTooLong')
        : error === 'invalid_members'
          ? t('divisions.invalidMembers')
          : t('common.invalidRequestBody');
  return NextResponse.json({ error: message, code: error }, { status: 400 });
}

export function divisionNameTaken() {
  return NextResponse.json({ error: t('divisions.nameTaken'), code: 'name_taken' }, { status: 409 });
}

export function divisionNotFound() {
  return NextResponse.json({ error: t('common.notFound') }, { status: 404 });
}
