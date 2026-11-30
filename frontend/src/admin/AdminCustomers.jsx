import { Link, useParams } from 'react-router-dom'
import { money, orderDate } from '../order-format'
import { useAdminList } from './admin-data'
import { AdminHeading, AdminLoad, AdminPagination, AdminSearch, AdminTable, OrderTable } from './AdminUI'

export function AdminCustomers() {
  const { request, params, filter } = useAdminList('/customers')
  const search = params.get('search') ?? ''
  return <>
    <AdminHeading title="Clients" />
    <div className="admin-filters"><AdminSearch key={search} value={search} onSubmit={(value) => filter('search', value)} placeholder="Nom ou adresse e-mail" /></div>
    <AdminLoad request={request}>{(result) => <section className="admin-panel">
      {result.data.length ? <AdminTable label="Clients" columns={['Nom', 'E-mail', 'Inscription', 'Commandes']}>
        {result.data.map((customer) => <tr key={customer.id}><td><Link className="text-link" to={'/admin/clients/' + customer.id}>{customer.name}</Link></td>
          <td>{customer.email}</td><td>{orderDate.format(new Date(customer.created_at))}</td><td>{customer.orders_count}</td></tr>)}
      </AdminTable> : <p className="admin-empty">Aucun client trouvé.</p>}
      <AdminPagination result={result} onPage={(page) => filter('page', page)} />
    </section>}</AdminLoad>
  </>
}

export function AdminCustomerDetail() {
  const { id } = useParams()
  const { request, filter } = useAdminList('/customers/' + id)
  return <>
    <Link className="text-link" to="/admin/clients">Tous les clients</Link>
    <AdminLoad request={request}>{({ customer, revenue, orders }) => <>
      <AdminHeading title={customer.name}>{customer.email} · Inscription le {orderDate.format(new Date(customer.created_at))}</AdminHeading>
      <dl className="admin-panel admin-customer-stats">
        <div><dt>Commandes</dt><dd>{customer.orders_count}</dd></div>
        <div><dt>Livrées</dt><dd>{customer.delivered_count}</dd></div>
        <div><dt>Total livré</dt><dd>{money.format(revenue)}</dd></div>
      </dl>
      <section className="admin-panel"><h2>Historique des commandes</h2><OrderTable orders={orders.data} customer={false} />
        <AdminPagination result={orders} onPage={(page) => filter('page', page)} /></section>
    </>}</AdminLoad>
  </>
}
