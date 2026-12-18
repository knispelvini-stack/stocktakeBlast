import { supabase } from './supabase.js'

// Unit photos: shrunk on the phone (a 12 MP photo is 4 MB; this is ~200 KB),
// stored in the private "unit-photos" bucket as <org>/<unit>/<uuid>.jpg and
// registered with add_unit_photo(). Needs a connection.

const BUCKET = 'unit-photos'
const MAX_SIDE = 1600

export async function shrinkPhoto(file) {
  const bitmap = await createImageBitmap(file).catch(() => null)
  let img = bitmap
  if (!img) {
    // Older Safari: decode via <img>
    const url = URL.createObjectURL(file)
    img = await new Promise((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = reject
      el.src = url
    }).finally(() => URL.revokeObjectURL(url))
  }
  const w0 = img.width
  const h0 = img.height
  const scale = Math.min(1, MAX_SIDE / Math.max(w0, h0))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w0 * scale)
  canvas.height = Math.round(h0 * scale)
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
  bitmap?.close?.()
  return new Promise((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not read the photo'))), 'image/jpeg', 0.75),
  )
}

export async function uploadUnitPhoto({ orgId, unitId, file, note = null }) {
  const blob = await shrinkPhoto(file)
  const path = `${orgId}/${unitId}/${crypto.randomUUID()}.jpg`
  const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg' })
  if (upErr) throw upErr
  const { error } = await supabase.rpc('add_unit_photo', { p_unit: unitId, p_path: path, p_note: note })
  if (error) throw error
  return path
}

export async function listUnitPhotos(unitId) {
  const { data, error } = await supabase
    .from('unit_photos')
    .select('id, path, note, created_at')
    .eq('unit_id', unitId)
    .order('created_at', { ascending: false })
    .limit(12)
  if (error || !data?.length) return []
  const { data: urls } = await supabase.storage.from(BUCKET).createSignedUrls(
    data.map(p => p.path),
    3600,
  )
  const byPath = Object.fromEntries((urls ?? []).map(u => [u.path, u.signedUrl]))
  return data.map(p => ({ ...p, url: byPath[p.path] })).filter(p => p.url)
}
