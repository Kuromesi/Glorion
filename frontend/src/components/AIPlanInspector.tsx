import { useDeferredValue, useMemo, useState } from 'react'
import type { AiPlanOption } from '../api/ai'
import { formatDistance, planWalkingMeters } from '../utils/geo-utils'
import { groupPlanPoints } from './ai-plan-inspector-utils'

export interface PlanInspection {
  mode: 'points' | 'compare'
  options: AiPlanOption[]
  selectedId: string
  groupLocked: boolean
}

interface Props extends PlanInspection {
  onBack: () => void
  onPreview: (option: AiPlanOption, locked: boolean) => void
  onAdopt: (option: AiPlanOption) => void
  onSelect: (id: string) => void
}

export default function AIPlanInspector({
  mode,
  options,
  selectedId,
  groupLocked,
  onBack,
  onPreview,
  onAdopt,
  onSelect,
}: Props) {
  const selected = options.find(option => option.id === selectedId) ?? options[0]

  return (
    <section className="ai-plan-inspector" aria-label={mode === 'points' ? '全部方案点位' : '比较候选方案'}>
      <header className="ai-plan-inspector__header">
        <button type="button" className="ai-plan-inspector__back" onClick={onBack} aria-label="返回 AI 对话">
          <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7">
            <path d="m12.5 4-6 6 6 6" />
          </svg>
        </button>
        <div>
          <h2>{mode === 'points' ? `${selected.title} · 全部点位` : `比较 ${options.length} 个方案`}</h2>
          <p>
            {mode === 'points'
              ? `${selected.points.length} 个点 · 按天折叠 · 选择点位可同步地图`
              : '比较关键差异；地图仍只预览一个方案'}
          </p>
        </div>
      </header>
      {mode === 'points' ? (
        <PointsDirectory option={selected} locked={groupLocked} onPreview={onPreview} />
      ) : (
        <OptionsComparison
          options={options}
          selectedId={selected.id}
          locked={groupLocked}
          onSelect={onSelect}
          onPreview={onPreview}
          onAdopt={onAdopt}
        />
      )}
    </section>
  )
}

function PointsDirectory({
  option,
  locked,
  onPreview,
}: {
  option: AiPlanOption
  locked: boolean
  onPreview: (option: AiPlanOption, locked: boolean) => void
}) {
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const groups = useMemo(() => groupPlanPoints(option.points, deferredQuery), [deferredQuery, option.points])

  return (
    <div className="ai-plan-inspector__body">
      <label className="ai-plan-inspector__search">
        <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7">
          <circle cx="9" cy="9" r="5.5" />
          <path d="m13 13 4 4" />
        </svg>
        <input value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索地点、区域或地址" />
      </label>
      <div className="ai-plan-inspector__days">
        {groups.map(([day, points]) => (
          <details className="ai-plan-day" key={day} open>
            <summary>
              <strong>DAY {String(day).padStart(2, '0')}</strong>
              <span>{points.length} 个地点</span>
            </summary>
            <div className="ai-plan-day__points">
              {points.map((point, index) => (
                <button
                  type="button"
                  className="ai-plan-day__point"
                  key={`${point.day_index}-${point.name}-${index}`}
                  onClick={() => onPreview({ ...option, points: [point] }, locked)}
                >
                  <span>{String(index + 1).padStart(2, '0')}</span>
                  <span>
                    <strong>{point.name}</strong>
                    <small>
                      {point.address ||
                        point.city ||
                        (point.stay_minutes ? `停留 ${point.stay_minutes} 分钟` : '同步到地图')}
                    </small>
                  </span>
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <path d="m6 3 5 5-5 5" />
                  </svg>
                </button>
              ))}
            </div>
          </details>
        ))}
        {groups.length === 0 ? <p className="ai-plan-inspector__empty">没有找到匹配的点位。</p> : null}
      </div>
    </div>
  )
}

function OptionsComparison({
  options,
  selectedId,
  locked,
  onSelect,
  onPreview,
  onAdopt,
}: {
  options: AiPlanOption[]
  selectedId: string
  locked: boolean
  onSelect: (id: string) => void
  onPreview: (option: AiPlanOption, locked: boolean) => void
  onAdopt: (option: AiPlanOption) => void
}) {
  return (
    <div className="ai-plan-inspector__body ai-plan-comparison">
      {options.map((option, index) => {
        const active = option.id === selectedId
        const minutes = option.points.reduce((sum, point) => sum + Math.max(0, point.stay_minutes ?? 0), 0)
        const days = new Set(option.points.map(point => point.day_index)).size
        return (
          <article
            className={active ? 'ai-plan-compare-card ai-plan-compare-card--active' : 'ai-plan-compare-card'}
            key={option.id}
          >
            <div className="ai-plan-compare-card__heading">
              <div>
                <span>方案 {index + 1}</span>
                <h3>{option.title}</h3>
              </div>
              {active ? <b>当前预览</b> : null}
            </div>
            <div className="ai-plan-compare-card__metrics">
              <Metric label="天数 / 点位" value={`${days} 天 / ${option.points.length} 个`} />
              <Metric label="步行距离" value={formatDistance(planWalkingMeters(option.points))} />
              <Metric label="停留时间" value={minutes > 0 ? `${Math.round(minutes / 60)} 小时` : '未估算'} />
            </div>
            {option.summary ? <p>{option.summary}</p> : null}
            <div className="ai-plan-compare-card__actions">
              <button
                type="button"
                onClick={() => {
                  onSelect(option.id)
                  onPreview(option, locked)
                }}
              >
                {active ? '正在地图预览' : '预览这个方案'}
              </button>
              <button
                type="button"
                className="ai-plan-compare-card__adopt"
                disabled={locked}
                onClick={() => onAdopt(option)}
              >
                {locked ? '本组方案已锁定' : '采用方案'}
              </button>
            </div>
          </article>
        )
      })}
    </div>
  )
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <span>
      <small>{label}</small>
      <strong>{value}</strong>
    </span>
  )
}
