// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { createElement } from 'react'
import RouteDetail from './RouteDetail'

let mockState: { data: unknown; loading: boolean; error: boolean; retry: () => void }
vi.mock('../hooks/use-segment-route', () => ({
  useSegmentRoute: () => mockState,
}))

afterEach(() => cleanup())

const ok = (steps: { instruction: string; duration_seconds: number }[], duration = 1320) => ({
  data: { distance_meters: 1, duration_seconds: duration, polyline: [], steps },
  loading: false,
  error: false,
  retry: () => {},
})

const el = (mode: string, extra: Record<string, unknown> = {}) =>
  createElement(RouteDetail, { planId: 'p', fromId: 'a', toId: 'b', mode: mode as never, ...extra })

describe('RouteDetail', () => {
  it('shows real duration and no transit UI for non-transit modes', () => {
    mockState = ok([], 900)
    const { getByText, queryByText } = render(el('walking'))
    expect(getByText('15 分钟')).toBeTruthy()
    expect(queryByText(/乘坐方式/)).toBeNull()
  })

  it('labels a single-ride transit trip as 直达', () => {
    mockState = ok([
      { instruction: '步行 450 米', duration_seconds: 360 },
      { instruction: '乘坐 863路(聚贤道公交站--东姜井公交站)', duration_seconds: 720 },
    ])
    const { getByText } = render(el('transit'))
    expect(getByText('直达')).toBeTruthy()
  })

  it('expands to a ride-only diagram, dropping walking steps', () => {
    mockState = ok([
      { instruction: '步行 210 米左转', duration_seconds: 180 },
      { instruction: '乘坐 地铁1号线(刘园--双桥河)', duration_seconds: 540 },
      { instruction: '步行 120 米换乘', duration_seconds: 120 },
      { instruction: '乘坐 954路(金钟河大街公交站--渌水道公交站)', duration_seconds: 1080 },
      { instruction: '步行 320 米到达', duration_seconds: 300 },
    ])
    const { getByText, queryByText, getAllByText } = render(
      el('transit', { fromName: '古文化街', toName: '五大道' }),
    )
    expect(getByText('换乘 1 次')).toBeTruthy()
    expect(queryByText('地铁1号线')).toBeNull() // collapsed by default

    fireEvent.click(getByText(/查看乘坐方式/))

    expect(getByText('地铁1号线')).toBeTruthy()
    expect(getByText('954路')).toBeTruthy()
    expect(getByText('往双桥河方向')).toBeTruthy()
    expect(getByText('出发 · 古文化街')).toBeTruthy()
    expect(getByText('到达 · 五大道')).toBeTruthy()
    // the transfer marker renders exactly once, and walking turn-steps are gone
    expect(getAllByText('换乘').length).toBe(1)
    expect(queryByText(/步行/)).toBeNull()
  })

  it('renders error with a working retry', () => {
    const retry = vi.fn()
    mockState = { data: null, loading: false, error: true, retry }
    const { getByText } = render(el('transit'))
    fireEvent.click(getByText('重试'))
    expect(retry).toHaveBeenCalled()
  })
})
