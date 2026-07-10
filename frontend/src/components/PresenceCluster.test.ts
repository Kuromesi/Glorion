// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { cleanup, fireEvent, render } from '@testing-library/react'
import PresenceCluster from './PresenceCluster'
import type { PlanPoint } from '../api/points'
import type { OnlineUser } from '../hooks/use-collab'

const users: OnlineUser[] = [
  { user_id: 'u1', display_name: '小明', color: '#ff6b6b', focus: null },
  { user_id: 'u2', display_name: 'Alice', color: '#4ecdc4', focus: 'point-1' },
  { user_id: 'u3', display_name: '旅行者', color: '#45b7d1', focus: null },
  { user_id: 'u4', display_name: '大卫', color: '#ffa07a', focus: 'point-2' },
  { user_id: 'u5', display_name: 'Yuki', color: '#98d8c8', focus: 'missing-point' },
]

const points = [
  { id: 'point-1', name: '外滩' },
  { id: 'point-2', name: '武康路' },
] as PlanPoint[]

const renderPresence = () => render(createElement(PresenceCluster, { users, points }))

afterEach(cleanup)

describe('PresenceCluster', () => {
  it('uses the compact Design B trigger with two avatars and an overflow count', () => {
    const { getByRole, getByText, queryByText } = renderPresence()

    const trigger = getByRole('button', { name: '查看 5 位在线协作者' })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(getByText('+3')).toBeTruthy()
    expect(getByText('小')).toBeTruthy()
    expect(getByText('A')).toBeTruthy()
    expect(queryByText('旅')).toBeNull()
  })

  it('expands to a complete list with names and focus-aware statuses', () => {
    const { getByRole, getByText, getAllByText } = renderPresence()

    fireEvent.click(getByRole('button', { name: '查看 5 位在线协作者' }))

    expect(getByRole('button', { name: '5 位在线协作者已展开' }).getAttribute('aria-expanded')).toBe('true')
    expect(getByRole('region', { name: '在线协作者' })).toBeTruthy()
    expect(document.activeElement).toBe(getByRole('button', { name: '收起在线协作者' }))
    expect(getByText('5 人在线')).toBeTruthy()
    for (const user of users) expect(getByText(user.display_name)).toBeTruthy()
    expect(getByText('正在查看 外滩')).toBeTruthy()
    expect(getByText('正在查看 武康路')).toBeTruthy()
    expect(getAllByText('在线')).toHaveLength(3)
  })

  it('collapses from its close button, Escape, and an outside click', () => {
    const { getByRole, queryByRole } = renderPresence()
    const open = () => fireEvent.click(getByRole('button', { name: '查看 5 位在线协作者' }))

    open()
    fireEvent.click(getByRole('button', { name: '收起在线协作者' }))
    expect(queryByRole('region', { name: '在线协作者' })).toBeNull()
    expect(document.activeElement).toBe(getByRole('button', { name: '查看 5 位在线协作者' }))

    open()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(queryByRole('region', { name: '在线协作者' })).toBeNull()
    expect(document.activeElement).toBe(getByRole('button', { name: '查看 5 位在线协作者' }))

    open()
    fireEvent.mouseDown(document.body)
    expect(queryByRole('region', { name: '在线协作者' })).toBeNull()
  })

  it('keeps a large room compact and exposes every collaborator in the scrollable list', () => {
    const manyUsers = Array.from({ length: 15 }, (_, index): OnlineUser => ({
      user_id: `large-room-${index}`,
      display_name: `协作者 ${index + 1}`,
      color: '#4ecdc4',
      focus: null,
    }))
    const { container, getByRole, getByText } = render(createElement(PresenceCluster, { users: manyUsers, points: [] }))

    expect(getByText('+13')).toBeTruthy()
    fireEvent.click(getByRole('button', { name: '查看 15 位在线协作者' }))

    expect(getByText('15 人在线')).toBeTruthy()
    expect(getByText('协作者 15')).toBeTruthy()
    expect(container.querySelector('.presence-cluster__list')).toBeTruthy()
  })
})
