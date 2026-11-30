import { Link } from 'react-router-dom'
import { ArrowUpRight, Boxes, CircleDollarSign, ClipboardList, Clock3, PackageMinus, Users } from 'lucide-react'
import { money } from '../order-format'
import { useAdminResource } from './admin-data'
import { AdminHeading, AdminLoad, OrderTable } from './AdminUI'

const metrics = [
  ['revenue', 'Chiffre d’affaires livré', CircleDollarSign],
  ['orders', 'Commandes', ClipboardList],
  ['customers', 'Clients', Users],
  ['products', 'Produits', Boxes],
  ['pending', 'En attente', Clock3],
  ['out_of_stock', 'Ruptures', PackageMinus],
  ['low_stock', 'Stock faible', Boxes],

]
const dateLabel = new Intl.DateTimeFormat('fr-MA', { day: 'numeric', month: 'short', timeZone: 'UTC' })

function SalesChart({ sales }) {
  const max = Math.max(...sales.map((sale) => Number(sale.total)))
  return <section className="admin-panel admin-sales">
    <div className="admin-panel-heading"><div><h2>Évolution des ventes</h2><p>Commandes livrées · 14 derniers jours</p></div><strong>{money.format(max)}<small>Pic journalier</small></strong></div>
    <ol className="admin-chart" aria-label="Chiffre d’affaires par jour">
      {sales.map(({ date, total }, index) => {
        const label = dateLabel.format(new Date(date + 'T00:00:00Z'))
        return <li key={date} title={label + ' · ' + money.format(total)}>
          <span className="admin-sr">{label}, {money.format(total)}</span>
          <span className="admin-chart-track" aria-hidden="true"><span style={{ height: (max ? Number(total) / max * 100 : 0) + '%' }} /></span>
          <span className="admin-chart-date" aria-hidden="true">{index % 3 === 0 || index === sales.length - 1 ? label : ''}</span>
        </li>
      })}
    </ol>
    {max === 0 && <p className="admin-empty">Aucune vente livrée sur cette période.</p>}
  </section>
}

export default function AdminDashboard() {
  const request = useAdminResource('/dashboard')
  return <>
    <AdminHeading title="Vue d’ensemble">Ventes, commandes et disponibilité du catalogue.</AdminHeading>
    <AdminLoad request={request}>{(data) => <>
      <div className="review-dashboard-link"><Link className="button button-outline" to="/admin/avis?status=pending">
        Avis à modérer <strong>{data.metrics.pending_reviews}</strong>
      </Link></div>
      <div className="admin-metrics">
        {metrics.map(([key, label, Icon]) => <section className="admin-metric" data-primary={key === 'revenue'} key={key}>
          <span className="admin-metric-icon"><Icon size={19} aria-hidden="true" /></span>
          <h2>{label}</h2><strong>{key === 'revenue' ? money.format(data.metrics[key]) : data.metrics[key]}</strong>
        </section>)}
      </div>
      <div className="admin-dashboard-grid">
        <SalesChart sales={data.sales} />
        <section className="admin-panel"><div className="admin-panel-heading"><h2>Alertes de stock</h2><Link to="/admin/produits?stock=low" aria-label="Voir les produits en stock faible" className="admin-icon-button"><ArrowUpRight size={18} aria-hidden="true" /></Link></div>
          {data.stock_alerts.length ? <ul className="admin-compact-list">{data.stock_alerts.map((item) => <li key={item.id}><span>{item.name}</span><strong>{item.stock} en stock</strong></li>)}</ul>
            : <p className="admin-empty">Aucun produit en stock faible ou en rupture.</p>}
        </section>
      </div>
      <div className="admin-dashboard-grid">
        <section className="admin-panel"><div className="admin-panel-heading"><h2>Dernières commandes</h2><Link className="text-link" to="/admin/commandes">Toutes les commandes</Link></div><OrderTable orders={data.recent_orders} /></section>
        <section className="admin-panel"><h2>Produits les plus vendus</h2>
          {data.top_products.length ? <ol className="admin-compact-list admin-ranked">{data.top_products.map((item) => <li key={item.id}><span>{item.name}</span><strong>{item.quantity} vendus</strong></li>)}</ol>
            : <p className="admin-empty">Aucun produit livré.</p>}
        </section>
      </div>
    </>}</AdminLoad>
  </>
}
