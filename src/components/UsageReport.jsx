import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import Icon from './ui/Icon.jsx'
import { Section, EmptyState, Stat, Badge, timeAgo } from './ui/ui.jsx'
import { formatMoney } from './UnitActions.jsx'

// Which products earn their place: loads per product over a period (from the
// movements), units owned, days every unit was out at once, and money tied up.
// Answers "what should we buy more of" and "what never leaves the shelf".

const PERIODS = [
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 365, label: '12 months' },
]
const VIEWS = [
  { id: 'all', label: 'All' },
  { id: 'busy', label: 'Ran out' },
  { id: 'idle', label: 'Not used' },
]
const PAGE = 25

export default function UsageReport({ orgId, products, onOpenProduct }) {
  const [days, setDays] = useState(90)
  const [view, setView] = useState('all')
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [all, setAll] = useState(false)

  useEffect(() => {
    let alive = true
    setRows(null)
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Australia/Sydney'
    supabase.rpc('usage_report', { p_org: orgId, p_days: days, p_tz: tz }).then(({ data, error: err }) => {
      if (!alive) return
      if (err) return setError(err.code ? err.message : 'The usage report needs a connection.')
      setError('')
      setRows(data)
    })
    return () => {
      alive = false
    }
  }, [orgId, days])

  if (error)
    return (
      <Section>
        <EmptyState icon="wifiOff" title="Usage unavailable">
          {error}
        </EmptyState>
      </Section>
    )
  if (!rows) return <Section><p className="muted">Loading…</p></Section>

  const byId = Object.fromEntries(rows.map(r => [r.product_id, r]))
  const list = products
    .map(p => {
      const r = byId[p.id] ?? { loads: 0, load_days: 0, sold_out_days: 0, last_loaded: null }
      const units = Number(p.stock.total) - Number(p.stock.lost)
      return {
        ...p,
        units,
        loads: Number(r.loads),
        loadDays: Number(r.load_days),
        soldOut: Number(r.sold_out_days),
        lastLoaded: r.last_loaded,
        perUnit: units ? Number(r.loads) / units : 0,
        value: p.unit_cost != null ? Number(p.unit_cost) * units : null,
      }
    })
    .filter(p => p.units > 0)
  // "Ran out" only means something with 2+ units: a single banner is "sold out"
  // every time it goes out. Busy single units show up at the top of the loads sort.
  const busy = list.filter(p => p.units >= 2 && p.soldOut > 0).sort((a, b) => b.soldOut - a.soldOut || b.loads - a.loads)
  const idle = list.filter(p => p.loads === 0).sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || a.name.localeCompare(b.name))
  const idleValue = idle.reduce((s, p) => s + (p.value ?? 0), 0)
  const idleNoCost = idle.filter(p => p.value == null).length
  const totalLoads = list.reduce((s, p) => s + p.loads, 0)
  const sorted =
    view === 'busy' ? busy : view === 'idle' ? idle : [...list].sort((a, b) => b.loads - a.loads || a.name.localeCompare(b.name))
  const shown = all ? sorted : sorted.slice(0, PAGE)
  const top = [...list].sort((a, b) => b.loads - a.loads)[0]

  return (
    <>
      <div className="row usage-head">
        <div className="view-tabs" role="tablist" aria-label="Period">
          {PERIODS.map(p => (
            <button key={p.days} role="tab" aria-selected={days === p.days} className={days === p.days ? 'active' : ''} onClick={() => setDays(p.days)}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="stats">
        <Stat label="Loads" value={totalLoads} hint={`in the last ${PERIODS.find(p => p.days === days).label}`} />
        <Stat
          label="Ran out"
          value={busy.length}
          tone={busy.length ? 'warn' : ''}
          hint={busy.length ? 'products whose every unit was out on the same day: consider buying more' : 'no product with 2+ units had them all out'}
        />
        <Stat label="Busiest" value={top?.loads ? top.loads : '—'} hint={top?.loads ? `loads of ${top.name}` : 'nothing loaded yet'} />
        <Stat
          label="Not used"
          value={idle.length}
          hint={
            idle.length
              ? `${idleValue ? `${formatMoney(idleValue)} sitting on the shelf` : 'never loaded in this period'}${idleNoCost && idleValue ? ` (+${idleNoCost} without a cost)` : ''}`
              : 'everything went out at least once'
          }
        />
      </div>

      <Section
        flush
        title="Usage by product"
        description="Loads counted from Load & return scans (undone scans left out). “Ran out”: every unit of a product out on the same day."
        actions={
          <div className="view-tabs" role="tablist" aria-label="Show">
            {VIEWS.map(v => (
              <button key={v.id} role="tab" aria-selected={view === v.id} className={view === v.id ? 'active' : ''} onClick={() => { setView(v.id); setAll(false) }} data-testid={`usage-${v.id}`}>
                {v.label}
              </button>
            ))}
          </div>
        }
      >
        {sorted.length === 0 ? (
          <EmptyState icon="chart" title={view === 'busy' ? 'Nothing ran out' : view === 'idle' ? 'Everything was used' : 'No products'}>
            {view === 'busy' ? 'No product had all its units out on the same day.' : 'Every product was loaded at least once in this period.'}
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="table usage-table" data-testid="usage-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th className="num">Units</th>
                  <th className="num">Loads</th>
                  <th className="num hide-sm">Per unit</th>
                  <th className="num">Ran out</th>
                  <th className="hide-sm">Last loaded</th>
                  <th className="num hide-sm">Value</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(p => (
                  <tr key={p.id} className="clickable" onClick={() => onOpenProduct(p.id)}>
                    <td className="primary-cell">
                      {p.name}
                      {p.units >= 2 && p.soldOut > 0 && (
                        <>
                          {' '}
                          <Badge tone="warn">buy more?</Badge>
                        </>
                      )}
                    </td>
                    <td className="num">{p.units}</td>
                    <td className="num">{p.loads}</td>
                    <td className="num hide-sm">{p.perUnit ? p.perUnit.toFixed(1) : '0'}</td>
                    <td className="num">{p.units >= 2 && p.soldOut ? `${p.soldOut} day${p.soldOut === 1 ? '' : 's'}` : '—'}</td>
                    <td className="muted small hide-sm">{p.lastLoaded ? timeAgo(p.lastLoaded) : 'Never'}</td>
                    <td className="num hide-sm">{p.value != null ? formatMoney(p.value) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {sorted.length > PAGE && (
          <button className="list-more" onClick={() => setAll(v => !v)} data-testid="usage-all">
            {all ? 'Show fewer' : `Show all ${sorted.length}`}
            <Icon name={all ? 'chevronDown' : 'chevronRight'} size={14} />
          </button>
        )}
      </Section>
    </>
  )
}
