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

const el = (mode: string) =>
  createElement(RouteDetail, { planId: 'p', fromId: 'a', toId: 'b', mode: mode as never })

describe('RouteDetail', () => {
  it('shows real duration', () => {
    mockState = { data: { distance_meters: 1, duration_seconds: 900, polyline: [], steps: [] }, loading: false, error: false, retry: () => {} }
    const { getByText } = render(el('walking'))
    expect(getByText('15 分钟')).toBeTruthy()
  })

  it('shows transfer count and expands transit steps on click', () => {
    mockState = {
      data: {
        distance_meters: 1, duration_seconds: 2280, polyline: [],
        steps: [
          { instruction: '步行 450 米', distance_meters: 450, duration_seconds: 360 },
          { instruction: '乘坐 地铁1号线', distance_meters: 4000, duration_seconds: 600 },
          { instruction: '乘坐 地铁11号线', distance_meters: 3000, duration_seconds: 480 },
        ],
      },
      loading: false, error: false, retry: () => {},
    }
    const { getByText, queryByText } = render(el('transit'))
    // 2 段乘坐 (地铁1号线 → 地铁11号线) = 1 次换乘，口径见 spec: max(0, 乘车段数 - 1)
    expect(getByText(/1 次换乘/)).toBeTruthy()
    expect(queryByText('乘坐 地铁1号线')).toBeNull() // 默认收起
    fireEvent.click(getByText(/查看乘坐方式/))
    expect(getByText('乘坐 地铁1号线')).toBeTruthy()
  })

  it('does not show transit expander for non-transit modes', () => {
    mockState = { data: { distance_meters: 1, duration_seconds: 600, polyline: [], steps: [] }, loading: false, error: false, retry: () => {} }
    const { queryByText } = render(el('driving'))
    expect(queryByText(/查看乘坐方式/)).toBeNull()
  })

  it('renders error with retry', () => {
    const retry = vi.fn()
    mockState = { data: null, loading: false, error: true, retry }
    const { getByText } = render(el('transit'))
    fireEvent.click(getByText(/重试/))
    expect(retry).toHaveBeenCalled()
  })
})
