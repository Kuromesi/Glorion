const ROUTES = [
  {
    path: 'M42 98 C118 30 194 120 276 66 S438 30 568 92',
    pins: [
      { left: '8%', top: '48%' },
      { left: '45%', top: '32%' },
      { left: '84%', top: '40%' },
    ],
    tone: 'primary',
  },
  {
    path: 'M36 82 C112 132 180 34 254 82 S414 118 572 48',
    pins: [
      { left: '7%', top: '39%' },
      { left: '42%', top: '42%' },
      { left: '85%', top: '23%' },
    ],
    tone: 'info',
  },
  {
    path: 'M40 92 C106 40 184 128 270 72 S430 42 570 98',
    pins: [
      { left: '8%', top: '44%' },
      { left: '44%', top: '36%' },
      { left: '85%', top: '44%' },
    ],
    tone: 'accent',
  },
] as const

function stableVariant(planId: string): number {
  let hash = 0
  for (const character of planId) hash = (hash * 31 + character.charCodeAt(0)) >>> 0
  return hash % ROUTES.length
}

interface Props {
  planId: string
}

export default function RouteArtwork({ planId }: Props) {
  const route = ROUTES[stableVariant(planId)]

  return (
    <div className={`route-artwork route-artwork--${route.tone}`} aria-hidden="true">
      <div className="route-artwork__roads" />
      <svg className="route-artwork__route" viewBox="0 0 610 150" preserveAspectRatio="none">
        <path className="route-artwork__path route-artwork__path--ghost" d={route.path} />
        <path className="route-artwork__path route-artwork__path--draw" d={route.path} />
      </svg>
      {route.pins.map((position, index) => (
        <span
          className={`route-artwork__pin route-artwork__pin--${index + 1}`}
          key={`${position.left}-${position.top}`}
          style={position}
        >
          {index + 1}
        </span>
      ))}
    </div>
  )
}
