import type { CSSProperties } from 'react'

const AMBER = '#F0C27F'
const SMOKE = '#C4BFB4'
const SKY = '#5BA4B5'
const DARK_CLOUD = '#9BAFB8'

interface IconProps {
  size?: number
  style?: CSSProperties
}

function Sun({ size = 22, style }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style}>
      <circle cx="12" cy="12" r="4.5" fill={AMBER} />
      <g stroke={AMBER} strokeWidth="1.8" strokeLinecap="round">
        <line x1="12" y1="2" x2="12" y2="5" />
        <line x1="12" y1="19" x2="12" y2="22" />
        <line x1="2" y1="12" x2="5" y2="12" />
        <line x1="19" y1="12" x2="22" y2="12" />
        <line x1="5.6" y1="5.6" x2="7.4" y2="7.4" />
        <line x1="16.6" y1="16.6" x2="18.4" y2="18.4" />
        <line x1="5.6" y1="18.4" x2="7.4" y2="16.6" />
        <line x1="16.6" y1="7.4" x2="18.4" y2="5.6" />
      </g>
    </svg>
  )
}

function PartlyCloudy({ size = 22, style }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style}>
      <circle cx="10" cy="9" r="4" fill={AMBER} />
      <g stroke={AMBER} strokeWidth="1.5" strokeLinecap="round">
        <line x1="10" y1="1" x2="10" y2="3" />
        <line x1="10" y1="15" x2="10" y2="17" />
        <line x1="2" y1="9" x2="4" y2="9" />
        <line x1="16" y1="9" x2="18" y2="9" />
      </g>
      <path
        d="M8 17a3.5 3.5 0 0 1 3-3.5 2.5 2.5 0 0 1 4.6 1A2.5 2.5 0 0 1 16 19.5H8.5A3 3 0 0 1 8 17z"
        fill={SMOKE}
        opacity="0.6"
      />
    </svg>
  )
}

function Cloudy({ size = 22, style }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style}>
      <path
        d="M7 14.5a4.5 4.5 0 0 1 4-4.5 3.5 3.5 0 0 1 6.2 1.5A3.5 3.5 0 0 1 18 18H7.5A4 4 0 0 1 7 14.5z"
        fill={SMOKE}
      />
    </svg>
  )
}

function Rain({ size = 22, style }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style}>
      <path d="M7 13a4 4 0 0 1 3.5-4 3 3 0 0 1 5.5 1.5A3 3 0 0 1 17 16H7.5A3.5 3.5 0 0 1 7 13z" fill={DARK_CLOUD} />
      <line x1="9" y1="18" x2="8.2" y2="21" stroke={SKY} strokeWidth="1.5" strokeLinecap="round" />
      <line x1="12" y1="18" x2="11.2" y2="21" stroke={SKY} strokeWidth="1.5" strokeLinecap="round" />
      <line x1="15" y1="18" x2="14.2" y2="21" stroke={SKY} strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

function Thunderstorm({ size = 22, style }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style}>
      <path d="M7 11a4 4 0 0 1 3.5-4 3 3 0 0 1 5.5 1.5A3 3 0 0 1 17 14H7.5A3.5 3.5 0 0 1 7 11z" fill={DARK_CLOUD} />
      <polyline
        points="12,15 10,19 13,19 11,23"
        stroke={AMBER}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  )
}

function Snow({ size = 22, style }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style}>
      <path d="M7 13a4 4 0 0 1 3.5-4 3 3 0 0 1 5.5 1.5A3 3 0 0 1 17 16H7.5A3.5 3.5 0 0 1 7 13z" fill={SMOKE} />
      <circle cx="9" cy="19" r="1" fill={SKY} opacity="0.7" />
      <circle cx="12" cy="20" r="1" fill={SKY} opacity="0.7" />
      <circle cx="15" cy="19" r="1" fill={SKY} opacity="0.7" />
    </svg>
  )
}

function Mist({ size = 22, style }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style}>
      <line x1="4" y1="8" x2="20" y2="8" stroke={SMOKE} strokeWidth="2" strokeLinecap="round" />
      <line x1="6" y1="12" x2="18" y2="12" stroke={SMOKE} strokeWidth="2" strokeLinecap="round" />
      <line x1="4" y1="16" x2="20" y2="16" stroke={SMOKE} strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

export function WeatherIcon({ icon, size = 22, style }: { icon: string } & IconProps) {
  const code = icon.replace(/[dn]$/, '')
  const props = { size, style }
  switch (code) {
    case '01':
      return <Sun {...props} />
    case '02':
      return <PartlyCloudy {...props} />
    case '03':
    case '04':
      return <Cloudy {...props} />
    case '09':
    case '10':
      return <Rain {...props} />
    case '11':
      return <Thunderstorm {...props} />
    case '13':
      return <Snow {...props} />
    case '50':
      return <Mist {...props} />
    default:
      return <PartlyCloudy {...props} />
  }
}

export function weatherRibbonColor(icon: string): string {
  const code = icon.replace(/[dn]$/, '')
  switch (code) {
    case '01':
    case '02':
      return `linear-gradient(90deg, ${AMBER}, #F5D99A, ${AMBER})`
    case '09':
    case '10':
    case '11':
      return `linear-gradient(90deg, ${SKY}, #8DC4D1, ${SKY})`
    default:
      return `linear-gradient(90deg, ${SMOKE}, #D4D0C8, ${SMOKE})`
  }
}
