import { createElement } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

function safeLink(value: string) {
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : ''
  } catch { return '' }
}

// Keep the stored message untouched; formatting is only a presentation concern.
export default function CareerMessageContent({ role, content }: { role: 'user' | 'assistant'; content: string }) {
  if (role === 'user') return createElement('p', null, content)
  return createElement('div', { className: 'career-markdown' }, createElement(Markdown, {
    remarkPlugins: [remarkGfm],
    skipHtml: true,
    urlTransform: safeLink,
    components: {
      a: ({ href, children }) => href
        ? createElement('a', { href, target: '_blank', rel: 'noopener noreferrer' }, children)
        : createElement('span', null, children),
      // Coach responses do not load remote tracking images.
      img: ({ alt }) => createElement('span', null, alt),
      table: ({ children }) => createElement('div', { className: 'career-markdown-table', tabIndex: 0, role: 'region', 'aria-label': 'Scrollable table' }, createElement('table', null, children)),
    },
  }, content))
}
