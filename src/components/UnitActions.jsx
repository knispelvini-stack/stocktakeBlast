import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { listUnitPhotos, uploadUnitPhoto } from '../lib/photos.js'
import Icon from './ui/Icon.jsx'
import { Modal, Badge, StatusBadge, useUI, timeAgo, formatDateTime } from './ui/ui.jsx'

// Unit actions shared by Inventory and Check out / in. All go through
// SECURITY DEFINER RPCs (set_unit_condition / set_unit_status) — the client
// has no write access to units. They need a connection.

export function ConditionBadge({ unit }) {
  if (unit.condition !== 'damaged') return null
  return (
    <span title={unit.condition_note || 'Damaged'} data-testid="damaged-badge">
      <Badge tone="error">damaged</Badge>
    </span>
  )
}

export function DamageModal({ code, onClose, onSave }) {
  const [note, setNote] = useState('')
  const [photo, setPhoto] = useState(null)
  const [busy, setBusy] = useState(false)
  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    await onSave(note.trim(), photo)
    setBusy(false)
  }
  return (
    <form onSubmit={submit}>
      <Modal
        title={`Report damage · ${code}`}
        description="It stays in the system and can still be scanned, but shows as damaged (not available) until it is marked repaired."
        onClose={onClose}
        size="sm"
        footer={
          <>
            <button type="button" className="secondary" onClick={onClose}>
              Cancel
            </button>
            <button className="primary" disabled={busy || !note.trim()}>
              {busy ? 'Saving…' : 'Mark damaged'}
            </button>
          </>
        }
      >
        <label>
          What’s wrong?
          <input
            value={note}
            maxLength={200}
            placeholder="e.g. torn seam on the left tower"
            onChange={e => setNote(e.target.value)}
            data-testid="damage-note"
          />
        </label>
        <PhotoPicker file={photo} onChange={setPhoto} label="Photo (optional, helps decide repair or charge the customer)" />
      </Modal>
    </form>
  )
}

export function useUnitActions({ engine, orgId, onChanged }) {
  const ui = useUI()
  async function done(msg) {
    ui.toast(msg, 'ok')
    await onChanged?.()
    engine.pullUnits(orgId).catch(() => {})
  }
  return {
    async setCondition(unit, condition, note = null, photo = null) {
      const { error } = await supabase.rpc('set_unit_condition', { p_unit: unit.id, p_condition: condition, p_note: note })
      if (error) {
        ui.toast(error.code ? error.message : 'Needs a connection — try again when online.', 'error')
        return false
      }
      if (photo) {
        try {
          await uploadUnitPhoto({ orgId, unitId: unit.id, file: photo, note })
        } catch {
          ui.toast(`${unit.code} marked damaged, but the photo didn’t upload. Add it again from Inventory.`, 'error')
        }
      }
      await done(condition === 'damaged' ? `${unit.code} marked damaged.` : `${unit.code} marked repaired.`)
      return true
    },
    async setStatus(unit, status) {
      const ask = {
        retired: {
          title: `Retire ${unit.code}?`,
          body: 'Use this for a unit that was sold, scrapped or written off. It will no longer be expected in stocktakes. You can restore it later.',
          confirmLabel: 'Retire unit',
        },
        lost: {
          title: `Mark ${unit.code} as lost?`,
          body: 'For a piece a customer kept or that went missing. It is no longer expected in stocktakes. If it turns up, just scan it in.',
          confirmLabel: 'Mark lost',
        },
      }[status]
      if (ask && !(await ui.confirm({ ...ask, danger: true }))) return false
      const { error } = await supabase.rpc('set_unit_status', { p_unit: unit.id, p_status: status })
      if (error) {
        ui.toast(error.code ? error.message : 'Needs a connection — try again when online.', 'error')
        return false
      }
      await done(
        status === 'retired' ? `${unit.code} retired.` : status === 'lost' ? `${unit.code} marked lost.` : `${unit.code} restored to stock.`,
      )
      return true
    },
  }
}

// Everything you can do to one unit, from Inventory.
export function UnitModal({ engine, orgId, unit, onClose, onChanged, onShowHistory }) {
  const actions = useUnitActions({ engine, orgId, onChanged })
  const [damaging, setDamaging] = useState(false)
  const run = async p => (await p) && onClose()

  if (damaging)
    return (
      <DamageModal
        code={unit.code}
        onClose={() => setDamaging(false)}
        onSave={(note, photo) => run(actions.setCondition(unit, 'damaged', note, photo))}
      />
    )

  const retired = unit.status === 'retired'
  return (
    <Modal title={unit.code} onClose={onClose} size="sm">
      <div className="stack" data-testid="unit-modal">
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <StatusBadge status={unit.status} />
          <ConditionBadge unit={unit} />
          <span className="muted small">{unit.last_moved_at ? `moved ${timeAgo(unit.last_moved_at)}` : 'never moved'}</span>
        </div>
        {unit.condition === 'damaged' && unit.condition_note && <p className="muted small">Damage: {unit.condition_note}</p>}
        {unit.unit_cost != null && (
          <p className="muted small" data-testid="unit-cost">
            Replacement cost {formatMoney(unit.unit_cost)}
          </p>
        )}
        <UnitPhotos orgId={orgId} unit={unit} />
        <div className="unit-actions">
          {!retired &&
            (unit.condition === 'damaged' ? (
              <button className="secondary" onClick={() => run(actions.setCondition(unit, 'ok'))}>
                <Icon name="check" /> Mark repaired
              </button>
            ) : (
              <button className="secondary" onClick={() => setDamaging(true)}>
                <Icon name="alert" /> Report damage
              </button>
            ))}
          {['in_stock', 'out'].includes(unit.status) && (
            <button className="secondary" onClick={() => run(actions.setStatus(unit, 'lost'))}>
              <Icon name="x" /> Mark lost
            </button>
          )}
          {retired ? (
            <button className="secondary" onClick={() => run(actions.setStatus(unit, 'in_stock'))}>
              <Icon name="refresh" /> Restore
            </button>
          ) : (
            <button className="secondary danger-text" onClick={() => run(actions.setStatus(unit, 'retired'))}>
              Retire
            </button>
          )}
          <button
            className="ghost"
            onClick={() => {
              onClose()
              onShowHistory(unit.code)
            }}
          >
            <Icon name="activity" /> Movement history
          </button>
        </div>
      </div>
    </Modal>
  )
}

export const formatMoney = v =>
  v == null || v === ''
    ? '—'
    : Number(v).toLocaleString('en-AU', { style: 'currency', currency: 'AUD', maximumFractionDigits: Number(v) % 1 ? 2 : 0 })

// File input that opens the camera on phones. Keeps the chosen file and shows a preview.
export function PhotoPicker({ file, onChange, label = 'Photo' }) {
  const [preview, setPreview] = useState('')
  useEffect(() => {
    if (!file) return setPreview('')
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  return (
    <div className="photo-picker">
      <span className="field-label">{label}</span>
      {preview ? (
        <div className="photo-chosen">
          <img src={preview} alt="Chosen" />
          <button type="button" className="ghost btn-sm" onClick={() => onChange(null)}>
            <Icon name="x" size={14} /> Remove
          </button>
        </div>
      ) : (
        <label className="secondary photo-add">
          <Icon name="camera" /> Take or choose photo
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={e => onChange(e.target.files?.[0] ?? null)}
            data-testid="photo-input"
          />
        </label>
      )}
    </div>
  )
}

// Photos of one unit, newest first, plus "Add photo". Needs a connection.
export function UnitPhotos({ orgId, unit }) {
  const ui = useUI()
  const [photos, setPhotos] = useState(null)
  const [busy, setBusy] = useState(false)
  const [big, setBig] = useState(null)
  const input = useRef(null)
  const reload = () => listUnitPhotos(unit.id).then(setPhotos)
  useEffect(() => {
    reload()
  }, [unit.id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function add(file) {
    if (!file) return
    setBusy(true)
    try {
      await uploadUnitPhoto({ orgId, unitId: unit.id, file })
      await reload()
      ui.toast('Photo added.', 'ok')
    } catch (e) {
      ui.toast(e?.message && e.statusCode !== undefined ? e.message : 'The photo needs a connection — try again when online.', 'error')
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <div className="unit-photos" data-testid="unit-photos">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="field-label">Photos</span>
        <label className={`ghost btn-sm photo-add ${busy ? 'is-busy' : ''}`}>
          <Icon name="camera" size={16} /> {busy ? 'Uploading…' : 'Add photo'}
          <input ref={input} type="file" accept="image/*" capture="environment" disabled={busy} onChange={e => add(e.target.files?.[0])} />
        </label>
      </div>
      {photos === null ? null : photos.length === 0 ? (
        <p className="muted small">No photos yet. Take one when it comes back damaged, as evidence.</p>
      ) : (
        <div className="photo-strip">
          {photos.map(p => (
            <button type="button" key={p.id} className="photo-thumb" onClick={() => setBig(p)} title={formatDateTime(p.created_at)}>
              <img src={p.url} alt={p.note || `Photo of ${unit.code}`} loading="lazy" />
            </button>
          ))}
        </div>
      )}
      {big && (
        <div className="photo-big" onClick={() => setBig(null)} role="dialog" aria-label="Photo">
          <img src={big.url} alt={big.note || unit.code} />
          <p>
            {formatDateTime(big.created_at)}
            {big.note ? ` · ${big.note}` : ''}
          </p>
        </div>
      )}
    </div>
  )
}
