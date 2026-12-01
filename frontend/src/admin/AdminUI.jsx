import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { money, orderDate, orderStatuses } from '../order-format'
import { paymentLabel } from '../payment'
import { RequestStatus } from '../ShopLayout'

export function AdminHeading({ title, action, children }) {
  return <header className="admin-heading"><div><h1>{title}</h1>{children && <p>{children}</p>}</div>{action}</header>
}

export function AdminSearch({ value, onSubmit, placeholder }) {
  const [input, setInput] = useState(value)
  return <form className="search-form admin-search" role="search" onSubmit={(event) => { event.preventDefault(); onSubmit(input.trim()) }}>
    <input type="search" aria-label="Rechercher" placeholder={placeholder} value={input} maxLength={160} onChange={(event) => setInput(event.target.value)} />
    <button type="submit" aria-label="Lancer la recherche"><Search size={18} aria-hidden="true" /></button>
  </form>
}

export function AdminLoad({ request, children }) {
  if (request.code === 404) return <p className="notice" role="alert">Ressource introuvable.</p>
  return <><RequestStatus request={request} />{request.data && children(request.data)}</>
}

export function AdminPagination({ result, onPage }) {
  if (result.last_page <= 1 && result.current_page <= 1) return null
  return <nav className="admin-pagination" aria-label="Pagination">
    <span>{result.total} résultat{result.total === 1 ? '' : 's'} · Page {result.current_page} sur {result.last_page}</span>
    <div>
      <button className="button button-outline" type="button" disabled={result.current_page <= 1}
        onClick={() => onPage(Math.min(result.last_page, result.current_page - 1))} aria-label="Page précédente"><ChevronLeft size={18} aria-hidden="true" /></button>
      <button className="button button-outline" type="button" disabled={result.current_page >= result.last_page}
        onClick={() => onPage(result.current_page + 1)} aria-label="Page suivante"><ChevronRight size={18} aria-hidden="true" /></button>
    </div>
  </nav>
}

export function AdminTable({ label, columns, children }) {
  return <div className="admin-table-wrap" role="region" aria-label={label} tabIndex={0}>
    <table className="admin-table" aria-label={label}><thead><tr>{columns.map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead>
      <tbody>{children}</tbody></table>
  </div>
}

export function OrderBadge({ status }) {
  return <span className="admin-badge" data-tone={status}>{orderStatuses[status] ?? status}</span>
}

export function OrderTable({ orders, customer = true }) {
  if (!orders.length) return <p className="admin-empty">Aucune commande.</p>
  const columns = ['Référence', ...(customer ? ['Client'] : []), 'Date', 'Statut', 'Paiement', 'Total']
  return <AdminTable label="Commandes" columns={columns}>
    {orders.map((order) => <tr key={order.id}>
      <td><Link className="text-link admin-order-reference" to={'/admin/commandes/' + order.id}>{order.reference}</Link></td>
      {customer && <td>{order.user?.name ?? '—'}</td>}
      <td>{orderDate.format(new Date(order.created_at))}</td><td><OrderBadge status={order.status} /></td><td>{paymentLabel(order)}</td><td>{money.format(order.total)}</td>
    </tr>)}
  </AdminTable>
}
