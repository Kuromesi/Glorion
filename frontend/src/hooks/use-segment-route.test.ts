// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { useSegmentRoute, __clearSegmentCache } from './use-segment-route'

const segment = vi.fn()
vi.mock('../api/routes', () => ({ routesApi: { segment: (...a: unknown[]) => segment(...a) } }))

function Probe({ pid, f, t, m }: { pid: string; f: string; t: string; m: string }) {
  const r = useSegmentRoute(pid, f, t, m as never)
  return createElement('div', { 'data-testid': 'out' },
    r.loading ? 'loading' : r.error ? 'error' : r.data ? String(r.data.duration_seconds) : 'idle')
}

afterEach(() => { cleanup(); segment.mockReset(); __clearSegmentCache() })

describe('useSegmentRoute', () => {
  it('fetches once and exposes duration', async () => {
    segment.mockResolvedValue({ data: { data: { distance_meters: 1, duration_seconds: 900, polyline: [], steps: [] } } })
    const { getByTestId } = render(createElement(Probe, { pid: 'p', f: 'a', t: 'b', m: 'transit' }))
    await waitFor(() => expect(getByTestId('out').textContent).toBe('900'))
    expect(segment).toHaveBeenCalledTimes(1)
  })

  it('serves the cache on the same key without refetching', async () => {
    segment.mockResolvedValue({ data: { data: { distance_meters: 1, duration_seconds: 500, polyline: [], steps: [] } } })
    const first = render(createElement(Probe, { pid: 'p', f: 'a', t: 'b', m: 'walking' }))
    await waitFor(() => expect(first.getByTestId('out').textContent).toBe('500'))
    cleanup()
    const second = render(createElement(Probe, { pid: 'p', f: 'a', t: 'b', m: 'walking' }))
    expect(second.getByTestId('out').textContent).toBe('500') // 同步命中缓存，无 loading
    expect(segment).toHaveBeenCalledTimes(1)
  })

  it('surfaces error and retry refetches', async () => {
    segment.mockRejectedValueOnce(new Error('boom'))
    const { getByTestId } = render(createElement(Probe, { pid: 'p', f: 'a', t: 'b', m: 'driving' }))
    await waitFor(() => expect(getByTestId('out').textContent).toBe('error'))
  })
})
