import { useCallback, useState } from 'react'
import { Plus } from 'lucide-react'
import { adminWrite, getCategories } from '../api/axios'
import { useAuth } from '../auth-context'
import { money } from '../order-format'
import useRequest from '../use-request'
import { adminError, useAdminList } from './admin-data'
import { AdminHeading, AdminLoad, AdminPagination, AdminSearch, AdminTable } from './AdminUI'

const productFields = [
  ['name', 'Nom'], ['slug', 'Identifiant URL', { pattern: '[a-z0-9]+(-[a-z0-9]+)*' }],
  ['price', 'Prix en MAD', { type: 'number', min: 0, max: 99999999.99, step: '.01' }],
  ['stock', 'Quantité en stock', { type: 'number', min: 0, max: 4294967295, step: 1 }],
]

function Editor({ record, products, categories, busy, onSubmit, onClose }) {
  const [image, setImage] = useState(record?.image || '')
  const [removeImage, setRemoveImage] = useState(false)
  const fields = products ? productFields : productFields.slice(0, 2)

  function submit(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    if (!products) return onSubmit(Object.fromEntries(data))

    if (!(data.get('image')?.size > 0)) data.delete('image')
    data.set('is_active', event.currentTarget.elements.is_active.checked ? '1' : '0')
    if (removeImage) data.set('remove_image', '1')
    if (record?.id) {
      data.set('_method', 'PATCH')
      if (Number(data.get('stock')) === record.stock) data.delete('stock')
      else data.set('expected_stock', String(record.stock))
    }
    onSubmit(data)
  }

  return <form className="admin-panel admin-editor" aria-label={products ? 'Fiche produit' : 'Fiche catégorie'} onSubmit={submit} aria-busy={busy}>
    <h2>{record?.id ? 'Modifier la fiche' : products ? 'Nouveau produit' : 'Nouvelle catégorie'}</h2>
    <div className="admin-form-grid">
      {fields.map(([name, label, options]) => <label className="field" key={name}>{label}
        <input name={name} defaultValue={record?.[name] ?? ''} required maxLength={255} {...options} />
      </label>)}
      {products && <>
        <label className="field">Catégorie<select aria-label="Catégorie" name="category_id" required defaultValue={record?.category_id ?? ''}>
          <option value="" disabled>Sélectionner</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select></label>
        <label className="admin-check"><input type="checkbox" name="is_active" defaultChecked={record?.is_active ?? true} /> Visible dans le catalogue</label>
        <label className="field">Image du produit<input name="image" type="file" accept="image/jpeg,image/png,image/webp" /></label>
        {image && <div className="admin-current-image"><img src={image} alt="Image actuelle" width="64" height="64" />
          <button className="button button-outline" type="button" onClick={() => { setImage(''); setRemoveImage(true) }}>Retirer l’image</button></div>}
      </>}
      <label className="field admin-form-wide">Description<textarea name="description" rows="4" maxLength={12000} defaultValue={record?.description ?? ''} /></label>
    </div>
    <div className="admin-actions">
      <button className="button button-dark" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
      <button className="button button-outline" type="button" disabled={busy} onClick={onClose}>Fermer le formulaire</button>
    </div>
  </form>
}

function CatalogAdmin({ products }) {
  const path = products ? '/products' : '/categories'
  const { request, params, filter } = useAdminList(path)
  const categoryRequest = useRequest(useCallback((signal) => products ? getCategories(signal) : Promise.resolve([]), [products]))
  const categories = categoryRequest.data ?? []
  const { token } = useAuth()
  const [editor, setEditor] = useState(null)
  const [deletion, setDeletion] = useState(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)
  const search = params.get('search') ?? ''

  function open(record) {
    setNotice(null)
    setDeletion(null)
    setEditor(record)
  }

  async function mutate(method, record, data) {
    setBusy(true)
    setNotice(null)
    try {
      await adminWrite(token, method, path + (record?.id ? '/' + record.id : ''), data)
      setNotice({ text: method === 'delete' ? (products ? 'Produit retiré du catalogue.' : 'Catégorie supprimée.') : 'Fiche enregistrée.' })
      setEditor(null)
      setDeletion(null)
      request.retry()

    } catch (error) {
      setNotice({ error: true, text: adminError(error) })
      if (products && error.response?.status === 409) {
        setEditor(null)
        request.retry()
      }
    } finally {
      setBusy(false)
    }
  }

  return <>
    <AdminHeading title={products ? 'Produits' : 'Catégories'} action={<button className="button button-dark" type="button"
      disabled={busy || (products && categoryRequest.status !== 'ready')} onClick={() => open({})}>
      <Plus size={17} aria-hidden="true" />{products ? 'Ajouter un produit' : 'Ajouter une catégorie'}
    </button>}>{products ? 'Prix, visibilité et disponibilité du catalogue.' : 'Organisation des univers et nombre de produits associés.'}</AdminHeading>
    <div className="admin-filters">
      <AdminSearch key={search} value={search} onSubmit={(value) => filter('search', value)} placeholder={products ? 'Nom ou identifiant produit' : 'Nom de catégorie'} />
      {products && <>
        <label className="field">Catégorie<select aria-label="Catégorie" value={params.get('category_id') ?? ''} onChange={(event) => filter('category_id', event.target.value)}>
          <option value="">Toutes les catégories</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select></label>
        <label className="field">Stock<select aria-label="Stock" value={params.get('stock') ?? ''} onChange={(event) => filter('stock', event.target.value)}>
          <option value="">Tous les stocks</option><option value="out">Rupture</option><option value="low">Faible</option><option value="available">Disponible</option>
        </select></label>
      </>}
    </div>
    {products && categoryRequest.status === 'error' && <p className="notice" role="alert">Impossible de charger les catégories. <button className="button button-outline" onClick={categoryRequest.retry}>Réessayer</button></p>}
    {notice && <p role={notice.error ? 'alert' : 'status'} className={'notice ' + (notice.error ? 'form-error' : 'admin-success')}>{notice.text}</p>}
    {editor && <Editor key={editor.id ?? 'new'} record={editor} products={products} categories={categories} busy={busy}
      onClose={() => setEditor(null)} onSubmit={(data) => mutate(products || !editor.id ? 'post' : 'patch', editor, data)} />}
    {deletion && <div className="admin-panel admin-confirm" role="group" aria-label="Confirmer la suppression">
      <p>Supprimer « {deletion.name} » ?{products && ' Ses commandes resteront consultables.'}</p>
      <button className="button button-dark" type="button" disabled={busy} onClick={() => mutate('delete', deletion)}>Confirmer la suppression</button>
      <button className="button button-outline" type="button" disabled={busy} onClick={() => setDeletion(null)}>Retour</button>
    </div>}
    <AdminLoad request={request}>{(result) => <section className="admin-panel">
      {result.data.length ? <AdminTable label={products ? 'Produits' : 'Catégories'} columns={products
        ? ['Produit', 'Catégorie', 'Prix', 'Stock', 'Visibilité', 'Actions']
        : ['Catégorie', 'Identifiant', 'Produits', 'Actions']}>
        {result.data.map((record) => <tr key={record.id}>
          <td>{products ? <div className="admin-product-cell">{record.image && <img src={record.image} width="42" height="42" alt="" loading="lazy" />}<strong>{record.name}</strong></div> : <strong>{record.name}</strong>}</td>
          {products ? <>
            <td>{record.category?.name}</td><td>{money.format(record.price)}</td>
            <td><span className="admin-badge" data-tone={record.stock === 0 ? 'cancelled' : record.stock <= 5 ? 'pending' : 'delivered'}>{record.stock}</span></td>
            <td>{record.is_active ? 'Visible' : 'Masqué'}</td>
          </> : <><td>{record.slug}</td><td>{record.products_count}</td></>}
          <td><div className="admin-actions">
            <button className="button button-outline" disabled={busy || (products && categoryRequest.status !== 'ready')} type="button" onClick={() => open(record)}>Modifier</button>
            <button className="button button-outline" disabled={busy} type="button" onClick={() => { setEditor(null); setNotice(null); setDeletion(record) }}>Supprimer</button>
          </div></td>
        </tr>)}
      </AdminTable> : <p className="admin-empty">Aucun résultat pour ces filtres.</p>}
      <AdminPagination result={result} onPage={(page) => filter('page', page)} />
    </section>}</AdminLoad>
  </>
}

export function AdminProducts() {
  return <CatalogAdmin products />
}

export function AdminCategories() {
  return <CatalogAdmin products={false} />
}
