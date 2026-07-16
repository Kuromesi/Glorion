import { describe, expect, it } from 'vitest'
import { parseTransitRides, transferCount } from './transit-legs'

const step = (instruction: string, duration_seconds = 0) => ({ instruction, duration_seconds })

describe('parseTransitRides', () => {
  it('parses a bus ride with line name, badge, and direction', () => {
    const [ride] = parseTransitRides([step('乘坐 863路(聚贤道公交站--东姜井公交站)', 720)])
    expect(ride).toEqual({
      kind: 'bus',
      name: '863路',
      badge: '863',
      direction: '往东姜井公交站方向',
      durationSeconds: 720,
    })
  })

  it('detects subway lines and extracts the line number as badge', () => {
    const [ride] = parseTransitRides([step('乘坐 地铁1号线(刘园--双桥河)', 540)])
    expect(ride.kind).toBe('subway')
    expect(ride.name).toBe('地铁1号线')
    expect(ride.badge).toBe('1')
    expect(ride.direction).toBe('往双桥河方向')
  })

  it('drops walking steps and keeps only rides, in order', () => {
    const rides = parseTransitRides([
      step('步行29米左转', 60),
      step('沿古文化街步行253米左转', 180),
      step('乘坐 619路(万科新城公交站--体院北公交站)', 600),
      step('步行120米换乘', 120),
      step('乘坐 954路(金钟河大街公交站--渌水道公交站)', 1080),
      step('沿步行街步行102米', 90),
    ])
    expect(rides.map(r => r.name)).toEqual(['619路', '954路'])
  })

  it('handles a ride with no parenthetical direction', () => {
    const [ride] = parseTransitRides([step('乘坐 机场专线', 900)])
    expect(ride.name).toBe('机场专线')
    expect(ride.direction).toBeUndefined()
    expect(ride.kind).toBe('bus')
  })

  it('returns an empty list when there are no rides', () => {
    expect(parseTransitRides([step('步行 450 米', 360)])).toEqual([])
  })
})

describe('transferCount', () => {
  it('is zero for a direct (single-ride) trip', () => {
    expect(transferCount(parseTransitRides([step('乘坐 863路(A--B)', 1)]))).toBe(0)
  })
  it('is rides minus one', () => {
    const rides = parseTransitRides([step('乘坐 地铁1号线(A--B)', 1), step('乘坐 954路(C--D)', 1)])
    expect(transferCount(rides)).toBe(1)
  })
  it('is zero (not negative) with no rides', () => {
    expect(transferCount([])).toBe(0)
  })
})
