// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import TabLayout from './TabLayout'

vi.mock('./AgentFab', () => ({
  default: () => createElement('button', { type: 'button', 'aria-label': '全局 Glorion 助手' }),
}))

vi.mock('./TabBar', () => ({
  default: () => createElement('nav', { 'aria-label': '底部导航' }),
}))

afterEach(cleanup)

function renderLayout(pathname: string) {
  return render(
    createElement(
      MemoryRouter,
      { initialEntries: [pathname] },
      createElement(
        Routes,
        null,
        createElement(
          Route,
          { element: createElement(TabLayout) },
          createElement(Route, { path: '*', element: createElement('main', null, '页面内容') }),
        ),
      ),
    ),
  )
}

describe('TabLayout agent entry', () => {
  it('does not duplicate the dedicated plan-page agent entry', () => {
    const view = renderLayout('/plans')

    expect(view.queryByRole('button', { name: '全局 Glorion 助手' })).toBeNull()
  })

  it('keeps the global agent entry on the other tab routes', () => {
    const view = renderLayout('/profile')

    expect(view.getByRole('button', { name: '全局 Glorion 助手' })).toBeTruthy()
  })
})
