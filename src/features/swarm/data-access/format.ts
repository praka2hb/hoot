export function fmtUsd(value: number) {
  const abs = Math.abs(value)
  if (abs >= 1e9) return `$${(value / 1e9).toFixed(2)}B`
  if (abs >= 1e6) return `$${(value / 1e6).toFixed(2)}M`
  if (abs >= 1e3) return `$${(value / 1e3).toFixed(1)}K`
  if (abs >= 1) return `$${value.toFixed(2)}`
  if (abs === 0) return '$0'
  return `$${value.toPrecision(3)}`
}

/** A token price at any size, without scientific notation: $182.40, $0.1831, $0.000000027. */
export function fmtPrice(value: number) {
  if (!Number.isFinite(value) || value <= 0) return '$0'
  if (value >= 1000) return `$${Math.round(value).toLocaleString('en-US')}`
  if (value >= 1) return `$${value.toFixed(2)}`
  const decimals = Math.min(14, Math.ceil(-Math.log10(value)) + 3)
  // Trailing zeros go, but cents stay whole: $0.20, not $0.2.
  return `$${value.toFixed(decimals).replace(/(\.\d\d\d*?)0+$/, '$1')}`
}

export function fmtPct(value: number, digits = 1) {
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}%`
}

export function fmtAmount(value: number) {
  const abs = Math.abs(value)
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`
  if (abs >= 1e3) return `${(value / 1e3).toFixed(1)}K`
  return value.toFixed(abs >= 1 ? 2 : 4)
}

export function fmtAge(minutes: number) {
  if (minutes < 60) return `${Math.round(minutes)}m`
  if (minutes < 60 * 24) return `${(minutes / 60).toFixed(1)}h`
  return `${Math.round(minutes / 1440)}d`
}

export function short(address: string, size = 4) {
  return address.length > size * 2 + 1 ? `${address.slice(0, size)}…${address.slice(-size)}` : address
}

export function timeAgo(timestamp: number, now = Date.now()) {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000))
  if (seconds < 60) return `${seconds}s ago`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`
  return `${Math.floor(seconds / 86400)}d ago`
}
