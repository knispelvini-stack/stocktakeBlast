import Icon from './ui/Icon.jsx'
import { PageHeader } from './ui/ui.jsx'

// Printable list of what went onto a vehicle (today, or still on it), grouped
// by product with a tick box per piece: the driver checks it against the van
// and signs. Built from the device cache, so it works offline too.
export default function LoadSheet({ vehicle, units, title, orgName, onClose }) {
  const byProduct = units.reduce((m, u) => ((m[u.product] ??= []).push(u), m), {})
  const refs = [...new Set(units.map(u => u.last_ref).filter(Boolean))]
  const now = new Date()
  return (
    <div className="load-sheet-screen">
      <div className="no-print">
        <PageHeader
          back={{ label: 'Back to scanning', onClick: onClose }}
          title="Load sheet"
          description={`${vehicle.name} · ${units.length} item${units.length === 1 ? '' : 's'}`}
          actions={
            <button className="primary" onClick={() => window.print()} data-testid="print-load-sheet">
              <Icon name="printer" /> Print
            </button>
          }
        />
      </div>
      <div className="print-area load-sheet" data-testid="load-sheet">
        <div className="ls-head">
          <div>
            <div className="ls-title">
              {title} — {vehicle.name}
              {vehicle.plate ? ` (${vehicle.plate})` : ''}
            </div>
            <div className="ls-sub">
              {orgName ? `${orgName} · ` : ''}
              {now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · printed{' '}
              {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </div>
            {refs.length > 0 && <div className="ls-sub">Jobs: {refs.join(' · ')}</div>}
          </div>
          <div className="ls-total">
            {units.length}
            <small>items</small>
          </div>
        </div>
        <table className="ls-table">
          <thead>
            <tr>
              <th>Product</th>
              <th className="num">Qty</th>
              <th>Codes (tick each one on the van)</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(byProduct)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([product, list]) => (
                <tr key={product}>
                  <td className="ls-product">{product}</td>
                  <td className="num">{list.length}</td>
                  <td>
                    <div className="ls-codes">
                      {list.map(u => (
                        <span key={u.id} className="ls-code">
                          <span className="ls-box" aria-hidden="true" />
                          {u.code}
                          {u.condition === 'damaged' && <b className="ls-damaged"> DAMAGED</b>}
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
        <div className="ls-sign">
          <div>Loaded by</div>
          <div>Driver</div>
          <div>Signature</div>
        </div>
      </div>
    </div>
  )
}
