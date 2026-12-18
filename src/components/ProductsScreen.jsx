import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import Labels from './Labels.jsx'
import LabelStudio from './LabelStudio.jsx'
import NewProductModal from './NewProductModal.jsx'
import Icon from './ui/Icon.jsx'
import { PageHeader, Section, EmptyState, Modal, StatusBadge, Stat, Badge, useUI, timeAgo } from './ui/ui.jsx'
import { useScanner } from '../lib/useScanner.js'
import { ConditionBadge, UnitModal, formatMoney } from './UnitActions.jsx'
import UsageReport from './UsageReport.jsx'
import CameraScanner from './CameraScanner.jsx'
import { cameraAvailable } from '../lib/cameraScan.js'
import ImportModal from './ImportModal.jsx'

export default function ProductsScreen({ engine, orgId, onShowHistory, settings = {}, isOwner = false, openCode = '', onOpened }) {
  const ui = useUI()
  const [highlight, setHighlight] = useState(null) // unit code to point at in the product
  const [importing, setImporting] = useState(false)
  const [localUnits, setLocalUnits] = useState([])
  const [onlyProblems, setOnlyProblems] = useState(false)
  const [openGroups, setOpenGroups] = useState(readOpenGroups)
  const [products, setProducts] = useState(null)
  const [offline, setOffline] = useState(false)
  const [selected, setSelected] = useState(null)
  const [creating, setCreating] = useState(false)
  const [studio, setStudio] = useState(false)
  const [query, setQuery] = useState('')
  const [view, setView] = useState('stock') // stock | usage
  const [camera, setCamera] = useState(false)

  const load = useCallback(async () => {
    const [{ data: prods, error }, { data: stock }] = await Promise.all([
      supabase.from('products').select('id, name, sku, category, code_stem, code_digits, theme_id, size, size_code, unit_cost').eq('org_id', orgId).order('name'),
      supabase.from('product_stock').select('*').eq('org_id', orgId),
    ])
    if (error) {
      if (!error.code) return setOffline(true)
      return ui.toast(error.message, 'error')
    }
    setOffline(false)
    const byId = Object.fromEntries((stock ?? []).map(s => [s.product_id, s]))
    setProducts(prods.map(p => ({ ...p, stock: byId[p.id] ?? { in_stock: 0, out: 0, lost: 0, total: 0 } })))
  }, [orgId, ui])

  useEffect(() => {
    load()
  }, [load])

  // Unit codes come from the device cache: search and scan work offline.
  useEffect(() => {
    engine.listUnits(orgId).then(setLocalUnits)
  }, [engine, orgId, selected])

  function openUnit(code) {
    const u = localUnits.find(x => x.code === code)
    if (!u) return ui.toast(`${code} is not in your inventory (or this device hasn’t synced it yet).`, 'error')
    setQuery('')
    setHighlight(u.code)
    setSelected(u.product_id)
  }
  // Opened from a code clicked elsewhere (Activity): jump to that unit once the cache is read.
  useEffect(() => {
    if (!openCode || !localUnits.length) return
    openUnit(openCode)
    onOpened?.()
  }, [openCode, localUnits]) // eslint-disable-line react-hooks/exhaustive-deps

  // Scanning a label on the product list opens that unit.
  useScanner(openUnit, { ...settings, enabled: !selected && !studio && !creating && !importing && !camera })

  if (studio)
    return (
      <LabelStudio
        engine={engine}
        orgId={orgId}
        products={products}
        onBack={() => {
          setStudio(false)
          load()
        }}
        onCreated={load}
      />
    )

  const product = products?.find(p => p.id === selected)
  if (product)
    return (
      <ProductDetail
        engine={engine}
        orgId={orgId}
        product={product}
        highlight={highlight}
        isOwner={isOwner}
        onChanged={load}
        onShowHistory={onShowHistory}
        onBack={() => {
          setSelected(null)
          setHighlight(null)
          load()
        }}
      />
    )

  const newButton = (
    <button className="primary" onClick={() => setCreating(true)} disabled={offline}>
      <Icon name="plus" /> New product
    </button>
  )

  const totals = (products ?? []).reduce(
    (t, p) => ({
      units: t.units + Number(p.stock.total),
      in_stock: t.in_stock + Number(p.stock.in_stock),
      out: t.out + Number(p.stock.out),
      lost: t.lost + Number(p.stock.lost),
      value: t.value + (p.unit_cost != null ? Number(p.unit_cost) * (Number(p.stock.in_stock) + Number(p.stock.out)) : 0),
      lostValue: t.lostValue + (p.unit_cost != null ? Number(p.unit_cost) * Number(p.stock.lost) : 0),
      costed: t.costed + (p.unit_cost != null ? 1 : 0),
    }),
    { units: 0, in_stock: 0, out: 0, lost: 0, value: 0, lostValue: 0, costed: 0 },
  )
  const shown = (products ?? []).filter(
    p =>
      `${p.name} ${p.sku ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()) &&
      (!onlyProblems || Number(p.stock.lost) > 0 || Number(p.stock.damaged) > 0),
  )
  // Products grouped by type and size (how the warehouse thinks: banners 4x5, combos C4…).
  // Groups start closed once the list is long; searching or filtering opens the ones with matches.
  const groups = groupProducts(shown)
  const longList = (products ?? []).length > 20
  const forcedOpen = query.trim() !== '' || onlyProblems
  const isOpen = key => forcedOpen || (openGroups ? openGroups.includes(key) : !longList)
  function toggleGroup(key) {
    const cur = openGroups ?? (longList ? [] : groups.map(g => g.key))
    const next = cur.includes(key) ? cur.filter(k => k !== key) : [...cur, key]
    setOpenGroups(next)
    try {
      localStorage.setItem('stb.inventoryGroups', JSON.stringify(next))
    } catch {
      /* not remembered */
    }
  }
  const q = query.trim().toUpperCase()
  const unitHits = q.length >= 2 ? localUnits.filter(u => u.code.includes(q)).sort((a, b) => a.code.localeCompare(b.code)) : []

  return (
    <>
      <PageHeader
        title="Inventory"
        description="Your products and every labelled unit. Open a product to generate and print labels."
        actions={
          <>
            {isOwner && (
              <button className="ghost" onClick={() => setImporting(true)} disabled={offline} data-testid="open-import">
                <Icon name="download" /> Import CSV
              </button>
            )}
            <button className="secondary" onClick={() => setStudio(true)} data-testid="open-labels">
              <Icon name="printer" /> Labels
            </button>
            {newButton}
          </>
        }
      />

      {offline ? (
        <Section>
          <EmptyState
            icon="wifiOff"
            title="Inventory needs a connection"
            action={
              <button className="secondary" onClick={load}>
                <Icon name="refresh" /> Try again
              </button>
            }
          >
            New label codes are created on the server. Scanning and stocktakes keep working offline.
          </EmptyState>
        </Section>
      ) : products === null ? (
        <Section>
          <p className="muted">Loading…</p>
        </Section>
      ) : products.length === 0 ? (
        <Section>
          <EmptyState icon="box" title="No products yet" action={newButton}>
            A product is a type of item (e.g. “Castle 4×4”). Each physical one then gets its own label.
          </EmptyState>
        </Section>
      ) : (
        <>
          <div className="view-tabs inventory-views" role="tablist" aria-label="Inventory view">
            <button role="tab" aria-selected={view === 'stock'} className={view === 'stock' ? 'active' : ''} onClick={() => setView('stock')} data-testid="view-stock">
              <Icon name="box" size={16} /> Stock
            </button>
            <button role="tab" aria-selected={view === 'usage'} className={view === 'usage' ? 'active' : ''} onClick={() => setView('usage')} data-testid="view-usage">
              <Icon name="chart" size={16} /> Usage
            </button>
          </div>
          {view === 'usage' ? (
            <UsageReport orgId={orgId} products={products} onOpenProduct={id => setSelected(id)} />
          ) : (
          <>
          <div className="stats">
            <Stat label="Products" value={products.length} />
            <Stat
              label="Units"
              value={totals.units}
              hint={
                totals.costed
                  ? `worth ${formatMoney(totals.value)}${totals.costed < products.length ? ` (${products.length - totals.costed} products without a cost)` : ''}`
                  : isOwner
                    ? 'add replacement costs (Edit on a product) to see the value'
                    : null
              }
            />
            <Stat label="In stock" value={totals.in_stock} tone="ok" />
            <Stat
              label="Out / lost"
              value={`${totals.out} / ${totals.lost}`}
              tone={totals.lost ? 'error' : totals.out ? 'warn' : ''}
              hint={totals.lostValue ? `${formatMoney(totals.lostValue)} lost` : null}
            />
          </div>
          {camera && <CameraScanner once onScan={openUnit} onClose={() => setCamera(false)} />}
          {unitHits.length > 0 && (
            <Section flush title="Units" description="Codes matching your search — open one to manage it">
              <ul className="list" data-testid="unit-hits">
                {unitHits.slice(0, 20).map(u => (
                  <li key={u.id} className="clickable" onClick={() => openUnit(u.code)}>
                    <div className="li-main">
                      <span className="li-title mono">{u.code}</span>
                      <span className="li-sub">{u.product}</span>
                    </div>
                    <div className="li-end">
                      <ConditionBadge unit={u} />
                      <StatusBadge status={u.status} />
                      <Icon name="chevronRight" size={16} />
                    </div>
                  </li>
                ))}
                {unitHits.length > 20 && <li className="muted small">+{unitHits.length - 20} more — type more of the code</li>}
              </ul>
            </Section>
          )}
          <Section
            flush
            title="Products"
            actions={
              <div className="row inventory-tools">
                <label className="check small">
                  <input type="checkbox" checked={onlyProblems} onChange={e => setOnlyProblems(e.target.checked)} data-testid="only-problems" />
                  <span>Only lost or damaged</span>
                </label>
                <div className="input-icon" style={{ width: 240, maxWidth: '100%' }}>
                  <Icon name="search" size={16} />
                  <input placeholder="Search name, SKU or code — or scan" value={query} onChange={e => setQuery(e.target.value)} aria-label="Search products" />
                </div>
                {cameraAvailable() && (
                  <button className="secondary icon-only" onClick={() => setCamera(true)} title="Find a unit with the camera" aria-label="Find a unit with the camera" data-testid="inventory-camera">
                    <Icon name="camera" />
                  </button>
                )}
              </div>
            }
          >
            {shown.length === 0 && unitHits.length > 0 ? (
              <p className="muted small" style={{ padding: '14px 20px' }}>No product names match — see the units above.</p>
            ) : shown.length === 0 ? (
              <EmptyState icon="search" title="No matches">
                {onlyProblems && !query.trim() ? 'Nothing is lost or damaged.' : `Nothing matches “${query}”.`}
              </EmptyState>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th className="hide-sm">Availability</th>
                      <th className="num">In stock</th>
                      <th className="num">Out</th>
                      <th className="num">Lost</th>
                      <th className="num hide-sm">Total</th>
                      <th aria-label="Open" />
                    </tr>
                  </thead>
                  {groups.map(g => {
                    const open = isOpen(g.key)
                    const gt = g.totals.total || 1
                    return (
                      <tbody key={g.key}>
                        <tr
                          className="group-row clickable"
                          onClick={() => toggleGroup(g.key)}
                          aria-expanded={open}
                          data-group={g.label}
                        >
                          <td className="primary-cell">
                            <span className="group-name">
                              <Icon name={open ? 'chevronDown' : 'chevronRight'} size={16} />
                              <span>
                                <span className="nowrap">{g.label}</span>
                                <span className="muted small group-count">
                                  {g.items.length} product{g.items.length === 1 ? '' : 's'}
                                </span>
                              </span>
                            </span>
                          </td>
                          <td className="hide-sm">
                            <StockBar s={g.totals} t={gt} />
                          </td>
                          <td className="num">{g.totals.in_stock}</td>
                          <td className="num">{g.totals.out}</td>
                          <td className={`num ${g.totals.lost ? 'error-text' : ''}`}>{g.totals.lost}</td>
                          <td className="num hide-sm">{g.totals.total}</td>
                          <td />
                        </tr>
                        {open && g.items.map(p => <ProductRow key={p.id} p={p} onOpen={() => setSelected(p.id)} />)}
                      </tbody>
                    )
                  })}
                </table>
              </div>
            )}
          </Section>
          </>
          )}
        </>
      )}

      {importing && (
        <ImportModal
          orgId={orgId}
          onClose={() => setImporting(false)}
          onImported={async () => {
            setImporting(false)
            await load()
            engine.pullUnits(orgId).then(() => engine.listUnits(orgId)).then(setLocalUnits).catch(() => {})
          }}
        />
      )}
      {creating && (
        <NewProductModal
          orgId={orgId}
          onClose={() => setCreating(false)}
          onCreated={async id => {
            setCreating(false)
            await load()
            setSelected(id)
          }}
        />
      )}
    </>
  )
}

function ProductDetail({ engine, orgId, product, highlight, isOwner, onBack, onChanged, onShowHistory }) {
  const ui = useUI()
  const [units, setUnits] = useState(null)
  const [count, setCount] = useState(1)
  const [busy, setBusy] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [checked, setChecked] = useState(new Set())
  const [printing, setPrinting] = useState(null)
  const [showRetired, setShowRetired] = useState(false)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(false)
  const [managing, setManaging] = useState(null)
  const [manualCode, setManualCode] = useState('')
  const [nextCodes, setNextCodes] = useState([])
  const manual = product.category === 'BLO'
  const scheme = product.code_stem
    ? `${product.code_stem}-${'0'.repeat(product.code_digits - 1)}1, ${product.code_stem}-${'0'.repeat(product.code_digits - 1)}2 …`
    : manual
      ? 'codes entered by hand (e.g. BLO-C3)'
      : 'random 8-character codes'

  useEffect(() => {
    if (!generating || !product.code_stem) return
    supabase
      .rpc('next_codes', { p_product: product.id, p_count: Math.min(Number(count) || 1, 3) })
      .then(({ data }) => setNextCodes(data ?? []))
  }, [generating, count, product.id, product.code_stem])

  async function addManual(e) {
    e.preventDefault()
    const { data, error } = await supabase.rpc('add_unit_with_code', { p_product: product.id, p_code: manualCode })
    if (error) return ui.toast(error.message, 'error')
    ui.toast(`${data.code} added.`, 'ok')
    setManualCode('')
    setAdding(false)
    await load()
    setChecked(prev => new Set([...prev, data.id]))
    engine.pullUnits(orgId).catch(() => {})
  }

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('units')
      .select('id, code, status, last_moved_at, created_at, condition, condition_note')
      .eq('product_id', product.id)
      .order('created_at')
      .order('code')
      .limit(1000)
    if (error) ui.toast(error.message, 'error')
    else setUnits(data)
  }, [product.id, ui])

  useEffect(() => {
    load()
  }, [load])

  async function generate(e) {
    e.preventDefault()
    setBusy(true)
    const { data, error } = await supabase.rpc('generate_units', { p_product: product.id, p_count: Number(count) })
    setBusy(false)
    if (error) return ui.toast(error.message, 'error')
    setGenerating(false)
    await load()
    setChecked(new Set(data.map(u => u.id)))
    ui.toast(`${data.length} new label${data.length === 1 ? '' : 's'} created and selected — print them next.`, 'ok')
    engine.pullUnits(orgId).catch(() => {}) // make the new codes scannable offline
  }

  function toggle(id) {
    setChecked(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  const visible = (units ?? []).filter(u => showRetired || u.status !== 'retired' || u.code === highlight)

  // Opened by a scan / code search: point at that unit.
  useEffect(() => {
    if (!highlight || !units) return
    document.querySelector(`[data-unit="${highlight}"]`)?.scrollIntoView({ block: 'center' })
  }, [highlight, units])
  const toPrint = visible.filter(u => checked.has(u.id))
  const allChecked = visible.length > 0 && visible.every(u => checked.has(u.id))

  if (printing) {
    return <Labels units={printing.map(u => ({ code: u.code, product: product.name }))} onClose={() => setPrinting(null)} />
  }

  return (
    <>
      <PageHeader
        back={{ label: 'Inventory', onClick: onBack }}
        title={product.name}
        description={
          <>
            Codes: <span className="mono">{scheme}</span>
            {product.sku && <span className="muted"> · SKU {product.sku}</span>}
          </>
        }
        actions={
          <>
            <button className="ghost" onClick={() => setEditing(true)} data-testid="edit-product">
              <Icon name="edit" /> Edit
            </button>
            <button className="secondary" disabled={!visible.length} onClick={() => setPrinting(toPrint.length ? toPrint : visible)}>
              <Icon name="printer" /> {toPrint.length ? `Print ${toPrint.length} selected` : `Print all (${visible.length})`}
            </button>
            <button className={manual ? 'primary' : 'secondary'} onClick={() => setAdding(true)}>
              <Icon name="keyboard" /> Add piece with code
            </button>
            {!manual && (
              <button className="primary" onClick={() => (manual ? setAdding(true) : setGenerating(true))}>
                <Icon name="plus" /> {manual ? 'Add piece with code' : 'Generate labels'}
              </button>
            )}
          </>
        }
      />

      <div className="stats">
        <Stat label="In stock" value={product.stock.in_stock} tone="ok" />
        <Stat label="Out" value={product.stock.out} tone={product.stock.out ? 'warn' : ''} />
        <Stat label="Lost" value={product.stock.lost} tone={product.stock.lost ? 'error' : ''} />
        <Stat
          label="Total"
          value={product.stock.total}
          hint={
            product.unit_cost != null
              ? `${formatMoney(product.unit_cost)} each · ${formatMoney(Number(product.unit_cost) * (Number(product.stock.in_stock) + Number(product.stock.out)))} on hand`
              : isOwner
                ? 'no replacement cost yet (Edit)'
                : null
          }
        />
      </div>

      <Section
        flush
        title="Units"
        description={checked.size ? `${toPrint.length} selected` : 'Click a code to see its movement history'}
        actions={
          <label className="check" style={{ alignItems: 'center' }}>
            <input type="checkbox" checked={showRetired} onChange={e => setShowRetired(e.target.checked)} />
            <span className="small">Show retired</span>
          </label>
        }
      >
        {units === null ? (
          <p className="muted" style={{ padding: 20 }}>
            Loading…
          </p>
        ) : visible.length === 0 ? (
          <EmptyState
            icon="barcode"
            title="No units yet"
            action={
              <button className="primary" onClick={() => (manual ? setAdding(true) : setGenerating(true))}>
                <Icon name={manual ? 'keyboard' : 'plus'} /> {manual ? 'Add piece with code' : 'Generate labels'}
              </button>
            }
          >
            {manual
              ? 'Add each piece with its exact code, then print the labels.'
              : 'Generate one label per physical item, print them and stick them on.'}
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 44 }}>
                    <input
                      type="checkbox"
                      aria-label="Select all"
                      checked={allChecked}
                      onChange={() => setChecked(allChecked ? new Set() : new Set(visible.map(u => u.id)))}
                    />
                  </th>
                  <th>Code</th>
                  <th>Status</th>
                  <th className="hide-sm">Last moved</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {visible.map(u => (
                  <tr key={u.id} data-unit={u.code} className={u.code === highlight ? 'row-highlight' : ''}>
                    <td>
                      <input type="checkbox" aria-label={`Select ${u.code}`} checked={checked.has(u.id)} onChange={() => toggle(u.id)} />
                    </td>
                    <td>
                      <button className="link mono" title="Movement history" onClick={() => onShowHistory(u.code)}>
                        {u.code}
                      </button>
                    </td>
                    <td>
                      <span className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <StatusBadge status={u.status} />
                        <ConditionBadge unit={u} />
                      </span>
                    </td>
                    <td className="muted small hide-sm">{u.last_moved_at ? timeAgo(u.last_moved_at) : 'Never'}</td>
                    <td className="num">
                      <button className="link" onClick={() => setManaging(u)} data-testid={`manage-${u.code}`}>
                        Manage
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {generating && (
        <form onSubmit={generate}>
          <Modal
            title="Generate labels"
            description={`New units for ${product.name}. Each gets a unique 8-character code.`}
            onClose={() => setGenerating(false)}
            footer={
              <>
                <button type="button" className="secondary" onClick={() => setGenerating(false)}>
                  Cancel
                </button>
                <button className="primary" disabled={busy}>
                  {busy ? 'Generating…' : `Generate ${count || ''} label${Number(count) === 1 ? '' : 's'}`}
                </button>
              </>
            }
          >
            <label>
              How many physical units?
              <input type="number" min={1} max={500} value={count} onChange={e => setCount(e.target.value)} />
              <span className="hint">
                {product.code_stem
                  ? nextCodes.length
                    ? `Next codes: ${nextCodes.join(', ')}${Number(count) > nextCodes.length ? ' …' : ''}`
                    : 'No piece numbers left for this pattern.'
                  : 'Up to 500 at a time. Random codes avoid 0/O and 1/I.'}
              </span>
            </label>
          </Modal>
        </form>
      )}
      {adding && (
        <form onSubmit={addManual}>
          <Modal
            title="Add piece with code"
            description="For a piece that already has a code (e.g. BLO-C3). Scan its label or type the code."
            onClose={() => setAdding(false)}
            footer={
              <>
                <button type="button" className="secondary" onClick={() => setAdding(false)}>
                  Cancel
                </button>
                <button className="primary" disabled={!manualCode.trim()}>
                  Add piece
                </button>
              </>
            }
          >
            <label>
              Code
              <input
                className="mono"
                value={manualCode}
                placeholder="e.g. BLO-C3"
                onChange={e => setManualCode(e.target.value.toUpperCase())}
                data-testid="manual-code"
              />
              <span className="hint">A–Z, 0–9 and hyphens. Must not be used by any other piece.</span>
            </label>
          </Modal>
        </form>
      )}
      {managing && (
        <UnitModal
          engine={engine}
          orgId={orgId}
          unit={{ ...managing, unit_cost: product.unit_cost }}
          onClose={() => setManaging(null)}
          onChanged={async () => {
            await load()
            await onChanged()
          }}
          onShowHistory={onShowHistory}
        />
      )}
      {editing && (
        <EditProductModal
          product={product}
          isOwner={isOwner}
          onClose={() => setEditing(false)}
          onSaved={async () => {
            setEditing(false)
            await onChanged()
            engine.pullUnits(orgId).catch(() => {}) // product names are cached with the units
          }}
        />
      )}
    </>
  )
}

// Only name and SKU can change: category, theme, size and code scheme are
// fixed once created (labels may already be printed). The database enforces it.
function EditProductModal({ product, isOwner, onClose, onSaved }) {
  const ui = useUI()
  const [name, setName] = useState(product.name)
  const [sku, setSku] = useState(product.sku ?? '')
  const [cost, setCost] = useState(product.unit_cost ?? '')
  const [busy, setBusy] = useState(false)
  async function save(e) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase
      .from('products')
      .update({ name: name.trim(), sku: sku.trim() || null })
      .eq('id', product.id)
    if (error) {
      setBusy(false)
      return ui.toast(error.code === '23505' ? 'Another product already uses that SKU.' : error.message, 'error')
    }
    const newCost = String(cost).trim() === '' ? null : Number(cost)
    if (isOwner && newCost !== (product.unit_cost == null ? null : Number(product.unit_cost))) {
      const { error: costErr } = await supabase.rpc('set_product_cost', { p_product: product.id, p_cost: newCost })
      if (costErr) {
        setBusy(false)
        return ui.toast(costErr.message, 'error')
      }
    }
    setBusy(false)
    ui.toast('Product updated.', 'ok')
    onSaved()
  }
  return (
    <Modal
      title="Edit product"
      description="Codes and labels don’t change. To change the theme or size, create a new product."
      onClose={onClose}
      size="sm"
      footer={
        <>
          <button className="ghost" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" form="edit-product" disabled={busy || !name.trim()}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <form id="edit-product" className="stack" onSubmit={save}>
        <label>
          Name
          <input value={name} onChange={e => setName(e.target.value)} maxLength={80} required />
        </label>
        <label>
          SKU <span className="hint">optional</span>
          <input value={sku} onChange={e => setSku(e.target.value)} maxLength={40} />
        </label>
        {isOwner && (
          <label>
            Replacement cost per unit <span className="hint">AUD, optional</span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={cost}
              onChange={e => setCost(e.target.value)}
              placeholder="e.g. 450"
              data-testid="product-cost"
            />
            <span className="hint">What it costs to replace one. Used for stock value, lost value and charging customers.</span>
          </label>
        )}
      </form>
    </Modal>
  )
}

function readOpenGroups() {
  try {
    return JSON.parse(localStorage.getItem('stb.inventoryGroups') || 'null')
  } catch {
    return null
  }
}

const sizeLabel = size => (size === '45x6' ? '4.5x6' : size)

function groupOf(p) {
  if (p.category === 'BAN') {
    const label = p.size_code ? `Banners ${p.size_code}` : `Banners ${sizeLabel(p.size) || ''}`.trim()
    return { key: `BAN:${p.size_code || p.size || ''}`, label, order: 0 }
  }
  if (p.category === 'CAS') return { key: 'CAS', label: 'Castles', order: 1 }
  if (p.category === 'BLO') return { key: 'BLO', label: 'Blowers', order: 2 }
  return { key: 'OTHER', label: 'Other', order: 3 }
}

function groupProducts(list) {
  const map = new Map()
  for (const p of list) {
    const g = groupOf(p)
    if (!map.has(g.key)) map.set(g.key, { ...g, items: [], totals: { in_stock: 0, out: 0, lost: 0, total: 0 } })
    const e = map.get(g.key)
    e.items.push(p)
    for (const k of ['in_stock', 'out', 'lost', 'total']) e.totals[k] += Number(p.stock[k]) || 0
  }
  for (const g of map.values()) g.items.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  return [...map.values()].sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, undefined, { numeric: true }))
}

function StockBar({ s, t }) {
  return (
    <div className="stock-bar" title={`${s.in_stock} in, ${s.out} out, ${s.lost} lost`}>
      <span className="s-in" style={{ width: `${(s.in_stock / t) * 100}%` }} />
      <span className="s-out" style={{ width: `${(s.out / t) * 100}%` }} />
      <span className="s-lost" style={{ width: `${(s.lost / t) * 100}%` }} />
    </div>
  )
}

function ProductRow({ p, onOpen }) {
  const t = Number(p.stock.total) || 1
  return (
    <tr className="clickable product-row" onClick={onOpen}>
      <td className="primary-cell">
        {p.name}
        {Number(p.stock.damaged) > 0 && (
          <>
            {' '}
            <Badge tone="error">{p.stock.damaged} damaged</Badge>
          </>
        )}
        {(p.code_stem || p.sku) && (
          <div className="muted small mono">
            {p.code_stem ? `${p.code_stem}-${'0'.repeat(p.code_digits - 1)}1` : p.category === 'BLO' ? 'codes by hand' : p.sku}
          </div>
        )}
      </td>
      <td className="hide-sm">
        <StockBar s={p.stock} t={t} />
      </td>
      <td className="num">{p.stock.in_stock}</td>
      <td className="num">{p.stock.out}</td>
      <td className={`num ${p.stock.lost ? 'error-text' : ''}`}>{p.stock.lost}</td>
      <td className="num hide-sm">{p.stock.total}</td>
      <td className="num muted">
        <Icon name="chevronRight" size={16} />
      </td>
    </tr>
  )
}
