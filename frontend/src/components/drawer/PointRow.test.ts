// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { createElement } from 'react'
import { render, fireEvent, cleanup } from '@testing-library/react'
import PointRow from './PointRow'
import type { PlanPoint } from '../../api/points'
import type { OnlineUser } from '../../hooks/use-collab'

// A minimal point — PointRow only reads id/name/point_type/photos/amap_poi_id.
// amap_poi_id is null so the PoiRatingTag (which fetches) never mounts.
const makePoint = (_over: Partial<PlanPoint> = {}): PlanPoint =>
  ({
    id: 'point-1',
    name: '外滩',
    point_type: null,
    photos: [],
    amap_poi_id: null,
  } as unknown as PlanPoint)

const peer: OnlineUser = {
  user_id: 'user-2',
  display_name: 'Alice',
  color: 'rgb(255, 0, 0)',
  focus: 'point-1',
}

describe('PointRow presence highlighting', () => {
  it('renders no peer name when no user is focused on the point', () => {
    const { queryByText } = render(
      createElement(PointRow, { point: makePoint(), editing: false, onToggle: () => {} }),
    )
    expect(queryByText('Alice')).toBeNull()
    cleanup()
  })

  it('shows the focusing peer name and applies a colored ring', () => {
    const { getByText, getByTitle } = render(
      createElement(PointRow, {
        point: makePoint(),
        editing: false,
        onToggle: () => {},
        focusUser: peer,
      }),
    )
    // Peer name is displayed.
    expect(getByText('Alice')).toBeTruthy()
    // The pill carries the "正在查看" affordance in its title.
    const pill = getByTitle('Alice 正在查看')
    expect(pill.style.background).toBe('rgb(255, 0, 0)')
    cleanup()
  })

  it('broadcasts focus on hover and clears it on leave', () => {
    const setFocus = vi.fn()
    const { container } = render(
      createElement(PointRow, {
        point: makePoint(),
        editing: false,
        onToggle: () => {},
        setFocus,
      }),
    )
    const root = container.firstChild as HTMLElement

    fireEvent.mouseEnter(root)
    expect(setFocus).toHaveBeenLastCalledWith('point-1')

    fireEvent.mouseLeave(root)
    expect(setFocus).toHaveBeenLastCalledWith(null)
    cleanup()
  })
})
