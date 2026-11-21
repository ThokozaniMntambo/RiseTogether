export const canRecruit = (role?: string) => role === 'employer' || role === 'admin'
export { cvFileError } from './cvUploadPolicy.ts'
export function externalApplicationLink(value?: string | null) {
  if (!value) return null
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && !url.port && !url.searchParams.has('app_key') && /(^|\.)adzuna\.(co\.za|com|co\.uk)$/.test(url.hostname) ? url.href : null } catch { return null }
}
