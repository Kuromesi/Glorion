import { useState, useRef } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { mapApi, type PlaceResult } from '../api/map'

gsap.registerPlugin(useGSAP)

interface Props {
  onSelect: (place: PlaceResult) => void
  onClose: () => void
}

export default function SearchPanel({ onSelect, onClose }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const resultsRef = useRef<HTMLDivElement>(null)
  const [keyword, setKeyword] = useState('')
  const [results, setResults] = useState<PlaceResult[]>([])
  const [loading, setLoading] = useState(false)

  useGSAP(() => {
    if (containerRef.current) {
      gsap.from(containerRef.current, { y: '100%', duration: 0.35, ease: 'power3.out' })
    }
  }, { scope: containerRef })

  useGSAP(() => {
    if (resultsRef.current && results.length > 0) {
      gsap.from(resultsRef.current.children, { y: 20, opacity: 0, stagger: 0.04, duration: 0.25, ease: 'power2.out' })
    }
  }, { dependencies: [results], scope: resultsRef })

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
    <div ref={containerRef} style={{
      position: 'fixed', inset: 0, background: 'var(--cream)', zIndex: 1000,
      display: 'flex', flexDirection: 'column',
    }}>
      {/* Top bar */}
      <div style={{ padding: '48px 16px 12px', display: 'flex', gap: 8, alignItems: 'center' }}>
        <button
          onClick={onClose}
          style={{
            background: 'none', border: 'none', fontSize: 20,
            cursor: 'pointer', color: 'var(--ink)',
          }}
        >
          ←
        </button>
        <input
          autoFocus
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          placeholder="搜索地点名称或地址"
          className="input-field"
          style={{
            flex: 1, height: 42, borderRadius: 12,
          }}
        />
        <button
          onClick={handleSearch}
          style={{
            padding: '10px 18px', background: 'var(--forest)', color: '#fff',
            border: 'none', borderRadius: 10, fontWeight: 600, cursor: 'pointer',
          }}
        >
          搜索
        </button>
      </div>

      {/* Results list */}
      <div ref={resultsRef} style={{ flex: 1, overflow: 'auto', padding: '0 16px' }}>
        {loading && (
          <p style={{ textAlign: 'center', color: 'var(--pencil)', padding: 20 }}>
            搜索中...
          </p>
        )}
        {!loading && results.length === 0 && keyword && (
          <p style={{ textAlign: 'center', color: 'var(--pencil)', padding: 20 }}>
            未找到相关地点
          </p>
        )}
        {results.map((r) => (
          <div
            key={r.poi_id}
            onClick={() => onSelect(r)}
            style={{
              padding: '14px 0', borderBottom: '1px solid var(--border)', cursor: 'pointer',
            }}
          >
            <div style={{ fontWeight: 600, fontSize: 15, color: 'var(--ink)', marginBottom: 4 }}>
              {r.name}
            </div>
            <div style={{ fontSize: 13, color: 'var(--pencil)' }}>
              {r.address} · {r.type_name}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
