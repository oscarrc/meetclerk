export function Logo() {
  return (
    <div className="brand">
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="10" fill="currentColor" />
        <path
          d="M7 14v5m4.5-9v12M16 7v18m4.5-14v10M25 14v4"
          stroke="var(--paper)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </svg>
      Meetclerk
    </div>
  )
}
export function Wave({ seed = 0 }) {
  return (
    <svg className="wave" viewBox="0 0 440 118" preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: 110 }, (_, i) => {
        const h =
          2 +
          Math.abs(Math.sin(i * 0.091 + seed) ** 2 * Math.sin(i * 0.034) * Math.cos(i * 0.41 + seed)) *
            48
        return (
          <path
            key={i}
            d={'M' + (2 + i * 4) + ' ' + (59 - h) + 'v' + 2 * h}
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        )
      })}
    </svg>
  )
}
