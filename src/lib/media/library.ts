// ============================================================
// Media library (migration 065) — client helpers.
//
// Files go to the public `flow-media` bucket under
// account-<id>/library/, catalogued in `media_assets`. RLS on both the
// bucket (account-scoped path) and the table (agent+) does the
// authorisation; these helpers only orchestrate.
// ============================================================

import { createClient } from '@/lib/supabase/client';
import {
  buildMediaPath,
  MEDIA_MAX_BYTES_BY_KIND,
} from '@/lib/storage/upload-media';

export const LIBRARY_BUCKET = 'flow-media';

export type LibraryKind = 'image' | 'video' | 'document';

export interface MediaAsset {
  id: string;
  account_id: string;
  path: string;
  url: string;
  name: string;
  mime_type: string;
  size_bytes: number;
  kind: LibraryKind;
  created_at: string;
}

export const MEDIA_ASSET_COLUMNS =
  'id, account_id, path, url, name, mime_type, size_bytes, kind, created_at';

/** MIME types the `flow-media` bucket accepts (migration 016), by kind. */
const KIND_BY_MIME: Record<string, LibraryKind> = {
  'image/png': 'image',
  'image/jpeg': 'image',
  'image/webp': 'image',
  'video/mp4': 'video',
  'video/3gpp': 'video',
  'application/pdf': 'document',
  'application/msword': 'document',
  'application/vnd.ms-excel': 'document',
  'application/vnd.ms-powerpoint': 'document',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    'document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
    'document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    'document',
  'text/plain': 'document',
};

export const LIBRARY_ACCEPT = Object.keys(KIND_BY_MIME).join(',');

export function kindForMime(mime: string): LibraryKind | null {
  return KIND_BY_MIME[mime] ?? null;
}

/** null when OK, otherwise the reason key (Media.errors.*). */
export function validateLibraryFile(
  file: Pick<File, 'type' | 'size'>
): 'unsupported' | 'tooLarge' | null {
  const kind = kindForMime(file.type);
  if (!kind) return 'unsupported';
  if (file.size > MEDIA_MAX_BYTES_BY_KIND[kind]) return 'tooLarge';
  return null;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export async function listLibrary(
  accountId: string,
  kind?: LibraryKind
): Promise<MediaAsset[]> {
  let q = createClient()
    .from('media_assets')
    .select(MEDIA_ASSET_COLUMNS)
    .eq('account_id', accountId)
    .order('created_at', { ascending: false })
    .limit(500);
  if (kind) q = q.eq('kind', kind);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as MediaAsset[];
}

/** Upload + catalogue. Removes the object again if the insert fails. */
export async function uploadToLibrary(
  accountId: string,
  userId: string,
  file: File
): Promise<MediaAsset> {
  const kind = kindForMime(file.type);
  if (!kind) throw new Error('unsupported');
  const supabase = createClient();
  const path = buildMediaPath(accountId, file.name, Date.now(), 'library');

  const { error: upErr } = await supabase.storage
    .from(LIBRARY_BUCKET)
    .upload(path, file, {
      cacheControl: '31536000',
      upsert: false,
      contentType: file.type,
    });
  if (upErr) throw new Error(upErr.message);

  const {
    data: { publicUrl },
  } = supabase.storage.from(LIBRARY_BUCKET).getPublicUrl(path);

  const { data, error } = await supabase
    .from('media_assets')
    .insert({
      account_id: accountId,
      path,
      url: publicUrl,
      name: file.name.slice(0, 200) || 'file',
      mime_type: file.type,
      size_bytes: file.size,
      kind,
      uploaded_by: userId,
    })
    .select(MEDIA_ASSET_COLUMNS)
    .single();
  if (error) {
    await supabase.storage.from(LIBRARY_BUCKET).remove([path]);
    throw new Error(error.message);
  }
  return data as MediaAsset;
}

export async function deleteFromLibrary(
  asset: Pick<MediaAsset, 'id' | 'path'>
): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase
    .from('media_assets')
    .delete()
    .eq('id', asset.id);
  if (error) throw new Error(error.message);
  // Catalogue row first: a leftover object is harmless, a row pointing
  // at a deleted object would show a broken tile.
  await supabase.storage.from(LIBRARY_BUCKET).remove([asset.path]);
}
