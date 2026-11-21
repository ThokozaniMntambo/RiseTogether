export const MAX_CV_FILE_BYTES = 5 * 1024 * 1024
export type ExtractedCv = { text: string; filename: string; format: 'pdf' | 'docx' | 'txt'; pages?: number; warnings: string[] }
export function cvFileError(file: { name: string; size: number; type: string }) {
  const extension = file.name.split('.').pop()?.toLowerCase()
  const types: Record<string, string[]> = { pdf: ['application/pdf'], docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/zip'], txt: ['text/plain'] }
  if (!extension || !Object.hasOwn(types, extension) || (file.type && file.type !== 'application/octet-stream' && !types[extension].includes(file.type))) return 'Choose a PDF, DOCX or UTF-8 TXT file.'
  if (!file.size) return 'This file is empty. Choose a CV with readable text.'
  if (file.size > MAX_CV_FILE_BYTES) return 'Choose a CV no larger than 5 MB.'
  return ''
}
export function cvDocumentName(filename: string) { const name = filename.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '').trim().slice(0, 80) || ''; return name.length >= 2 ? name : 'My CV' }
