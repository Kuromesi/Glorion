import axios from 'axios'

const client = axios.create({ baseURL: '/api/v1' })

client.interceptors.request.use(config => {
  const token = localStorage.getItem('access_token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

/**
 * A 401 means "session expired, send the user back to sign in" — but ONLY when
 * they're on a protected page. On /login the 401 is the login request's own
 * "wrong email/password"; forcing a redirect there reloads the page and wipes
 * the form the user just filled in. Let the login form surface that error itself.
 */
export function shouldForceRelogin(status: number | undefined, pathname: string): boolean {
  return status === 401 && pathname !== '/login'
}

client.interceptors.response.use(
  res => res,
  err => {
    if (shouldForceRelogin(err.response?.status, window.location.pathname)) {
      sessionStorage.setItem('auth_expired', '1')
      sessionStorage.setItem('auth_return', window.location.pathname + window.location.search)
      localStorage.removeItem('access_token')
      window.location.href = '/login'
    }
    return Promise.reject(err)
  },
)

export default client
