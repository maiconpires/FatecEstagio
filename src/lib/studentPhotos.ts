import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabaseClient.ts'

/** Bucket privado (migração 20261125000000); objeto = RA do aluno, sem extensão. */
export const PHOTO_BUCKET = 'student-photos'

export type PhotoUpload = { ra: string; contentType: string; data: Uint8Array }
export type PhotoUploadResult = { uploaded: number; failed: { ra: string; error: string }[] }

/** Envia (sobrescrevendo) as fotos, 4 por vez. Só o admin passa na RLS do bucket. */
export async function uploadStudentPhotos(
  photos: PhotoUpload[],
  onProgress?: (done: number, total: number) => void,
): Promise<PhotoUploadResult> {
  const result: PhotoUploadResult = { uploaded: 0, failed: [] }
  let next = 0
  let done = 0
  async function worker() {
    while (next < photos.length) {
      const p = photos[next++]
      const { error } = await supabase!.storage
        .from(PHOTO_BUCKET)
        .upload(p.ra, new Blob([p.data as BlobPart], { type: p.contentType }), {
          upsert: true,
          contentType: p.contentType,
        })
      if (error) result.failed.push({ ra: p.ra, error: error.message })
      else result.uploaded++
      onProgress?.(++done, photos.length)
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, photos.length) }, worker))
  return result
}

/**
 * URLs assinadas (1 h) das fotos de vários alunos numa só chamada. RAs sem foto (ou
 * que o usuário não pode ver pela RLS) ficam de fora do mapa.
 */
export function useStudentPhotoUrls(ras: string[]) {
  return useQuery({
    queryKey: ['student-photos', ras],
    enabled: ras.length > 0 && !!supabase,
    staleTime: 50 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase!.storage.from(PHOTO_BUCKET).createSignedUrls(ras, 3600)
      if (error) throw error
      const urls = new Map<string, string>()
      for (const item of data) if (item.path && item.signedUrl && !item.error) urls.set(item.path, item.signedUrl)
      return urls
    },
  })
}

/**
 * URL assinada (1 h) da foto do aluno, ou null se não houver foto ou se o usuário
 * não puder vê-la (RLS: o próprio aluno, o coordenador do curso, o admin).
 */
export function useStudentPhotoUrl(ra: string | null | undefined) {
  return useQuery({
    queryKey: ['student-photo', ra],
    enabled: !!ra && !!supabase,
    staleTime: 50 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase!.storage.from(PHOTO_BUCKET).createSignedUrl(ra!, 3600)
      return error ? null : data.signedUrl
    },
  })
}
