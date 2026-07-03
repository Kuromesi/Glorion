import { describe, it, expect } from 'vitest'
import { amapTypeToPointType } from './poi-type'

describe('amapTypeToPointType', () => {
  it('maps 餐饮 categories to food', () => {
    expect(amapTypeToPointType('餐饮服务;中餐厅')).toBe('food')
    expect(amapTypeToPointType('美食;快餐厅')).toBe('food')
  })
  it('maps 住宿 categories to hotel', () => {
    expect(amapTypeToPointType('住宿服务;星级酒店')).toBe('hotel')
    expect(amapTypeToPointType('宾馆酒店')).toBe('hotel')
  })
  it('maps scenic categories to scenic', () => {
    expect(amapTypeToPointType('风景名胜;公园广场')).toBe('scenic')
    expect(amapTypeToPointType('旅游景点;博物馆')).toBe('scenic')
    expect(amapTypeToPointType('科教文化服务;博物馆')).toBe('scenic')
  })
  it('maps transit categories to transit', () => {
    expect(amapTypeToPointType('交通设施服务;火车站')).toBe('transit')
    expect(amapTypeToPointType('地铁站')).toBe('transit')
    expect(amapTypeToPointType('机场相关')).toBe('transit')
  })
  it('returns null for unknown / empty', () => {
    expect(amapTypeToPointType('公司企业;公司')).toBeNull()
    expect(amapTypeToPointType('')).toBeNull()
    expect(amapTypeToPointType(null)).toBeNull()
    expect(amapTypeToPointType(undefined)).toBeNull()
  })
})
