import axios from 'axios'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  headers: { Accept: 'application/json' },
  timeout: 12000,
})

const authorization = (token) => ({ headers: { Authorization: `Bearer ${token}` } })

export const getCategories = async (signal) => (await api.get('/categories', { signal })).data.data

export const getProducts = async (params, signal) =>
  (await api.get('/products', { params, signal })).data.data

export const getProduct = async (id, signal) =>
  (await api.get(`/products/${encodeURIComponent(id)}`, { signal })).data.data

export const authenticate = async (mode, fields) => (await api.post(`/${mode}`, fields)).data.data

export const getCurrentUser = async (token, signal) =>
  (await api.get('/user', { ...authorization(token), signal })).data

export const revokeToken = (token) => api.post('/logout', null, authorization(token))

export const getCart = async (token, signal) =>
  (await api.get('/cart', { ...authorization(token), signal })).data.data
export const addCartItem = async (token, productId, quantity) =>
  (await api.post('/cart/items', { product_id: productId, quantity }, authorization(token))).data.data
export const updateCartItem = async (token, id, quantity) =>
  (await api.patch(`/cart/items/${id}`, { quantity }, authorization(token))).data.data
export const removeCartItem = async (token, id) =>
  (await api.delete(`/cart/items/${id}`, authorization(token))).data.data
export const clearCart = async (token) =>
  (await api.delete('/cart', authorization(token))).data.data
