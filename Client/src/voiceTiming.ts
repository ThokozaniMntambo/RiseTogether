export function interviewTime(startedAt: number, expiresAt: number, now: number) {
  if (!startedAt || !expiresAt) return { elapsed: 0, remaining: 0 }
  return { elapsed: Math.max(0, Math.floor((Math.min(now, expiresAt) - startedAt) / 1000)), remaining: Math.max(0, Math.ceil((expiresAt - now) / 1000)) }
}
export function clockTime(seconds: number) { return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}` }
