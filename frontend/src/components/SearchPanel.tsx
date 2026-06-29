import { useState } from 'react'
import { mapApi, type PlaceResult } from '../api/map'

interface Props {
  onSelect: (place: PlaceResult) => void
  onClose: () => void
}

export default function SearchPanel({ onSelect, onClose }: Props) {
  const [keyword, setKeyword] = useState('')
  const [results, setResults] = useState<PlaceResult[]>([])
  const [loading, setLoading] = useState(false)

  const handleSearch = async () => {
    if (!keyword.trim()) return
    setLoading(true)
    try {
      const { data } = await mapApi.searchPlaces(keyword)
      setResults(data.data)
    } catch {
      setResults([])
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{
      position: 'fixed', inset: 0, background: '#fff', zIndex: 1000,
      display: 'flex', flexDirection: 'column',
    }}>
      <div style={{ padding: '48px 16px 12px', display: 'flex', gap: 8, alignItems: 'center' }}>
        <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer' }}>←</button>
        <input
          autoFocus
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          placeholder="搜索地点名称或地址"
          style={{
            flex: 1, height: 42, border: '1.5px solid #e8e4dc', borderRadius: 12,
            padding: '0 16px', fontSize: 15, outline: 'none',
          }}
        />
        <button onClick={handleSearch} style={{
          padding: '10px 18px', background: '#1A5C4C', color: '#fff',
          border: 'none', borderRadius: 10, fontWeight: 600, cursor: 'pointer',
        }}>
          搜索
        </button>
      </div>
      <div style={{ flex: 1, overflow: 'auto', padding: '0 16px' }}>
        {loading && <p style={{ textAlign: 'center', color: '#999', padding: 20 }}>搜索中...</p>}
        {!loading && results.length === 0 && keyword && (
          <p style={{ textAlign: 'center', color: '#999', padding: 20 }}>未找到相关地点</p>
        )}
        {results.map((r) => (
          <div
            key={r.poi_id}
            onClick={() => onSelect(r)}
            style={{
              padding: '14px 0', borderBottom: '1px solid #f0ece6', cursor: 'pointer',
            }}
          >
            <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 4 }}>{r.name}</div>
            <div style={{ fontSize: 13, color: '#6b6860' }}>{r.address} · {r.type_name}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
