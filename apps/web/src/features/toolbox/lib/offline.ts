export function registerOffline() {
  if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return
  const register = () => {
    navigator.serviceWorker
      .register('/tools/sw.js', { scope: '/tools/' })
      .then(async (registration) => {
        const prepare = () => {
          // Resolve the worker at send time: an update can activate after registration.
          const worker = navigator.serviceWorker.controller ?? registration.active
          worker?.postMessage('OFFLINE_STATUS')
          if (navigator.onLine) worker?.postMessage('PREPARE_OFFLINE')
        }
        navigator.serviceWorker.addEventListener('controllerchange', prepare)
        window.addEventListener('online', prepare)
        await navigator.serviceWorker.ready
        if ('requestIdleCallback' in window) window.requestIdleCallback(prepare, { timeout: 5000 })
        else setTimeout(prepare, 1500)
      })
      .catch(() => {
        /* Online tools remain available if caching is unavailable. */
      })
  }
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}
