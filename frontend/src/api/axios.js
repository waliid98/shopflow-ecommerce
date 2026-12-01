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

export const getAddresses = async (token, signal) =>
  (await api.get('/addresses', { ...authorization(token), signal })).data.data
export const saveAddress = async (token, id, fields) => {
  const config = authorization(token)
  const response = id ? await api.patch(`/addresses/${id}`, fields, config) : await api.post('/addresses', fields, config)
  return response.data.data
}
export const removeAddress = (token, id) => api.delete(`/addresses/${id}`, authorization(token))

export const createOrder = async (token, payload) =>
  (await api.post('/orders', payload, authorization(token))).data.data
export const getOrders = async (token, page, signal) =>
  (await api.get('/orders', { ...authorization(token), params: { page }, signal })).data.data
export const getOrder = async (token, id, signal) =>
  (await api.get(`/orders/${encodeURIComponent(id)}`, { ...authorization(token), signal })).data.data
export const cancelOrder = async (token, id) =>
  (await api.patch(`/orders/${encodeURIComponent(id)}/cancel`, null, authorization(token))).data.data

export const adminRead = async (token, path, signal) =>
  (await api.get('/admin' + path, { ...authorization(token), signal })).data.data
export const adminWrite = async (token, method, path, data) =>
  (await api.request({ url: '/admin' + path, method, data, ...authorization(token) })).data?.data

export const getReviews = async (productId, sort, page, signal) =>
  (await api.get(`/products/${encodeURIComponent(productId)}/reviews`, { params: { sort, page }, signal })).data.data
export const getOwnReview = async (token, productId, signal) =>
  (await api.get(`/products/${encodeURIComponent(productId)}/review`, { ...authorization(token), signal })).data.data
export const saveReview = async (token, productId, reviewId, data) => {
  const config = authorization(token)
  const response = reviewId
    ? await api.patch(`/reviews/${encodeURIComponent(reviewId)}`, data, config)
    : await api.post(`/products/${encodeURIComponent(productId)}/reviews`, data, config)
  return response.data.data
}
export const deleteReview = (token, reviewId) =>
  api.delete(`/reviews/${encodeURIComponent(reviewId)}`, authorization(token)).then(() => null)

export const getPaymentOptions = async (signal) =>
  (await api.get('/payment-options', { signal })).data.data
export const getPayment = async (token, id, signal) =>
  (await api.get(`/orders/${encodeURIComponent(id)}/payment`, { ...authorization(token), signal })).data.data
export const startPayment = async (token, id) =>
  (await api.post(`/orders/${encodeURIComponent(id)}/payment/session`, null, authorization(token))).data.data
export const cancelPayment = async (token, id) =>
  (await api.post(`/orders/${encodeURIComponent(id)}/payment/cancel`, null, authorization(token))).data.data
