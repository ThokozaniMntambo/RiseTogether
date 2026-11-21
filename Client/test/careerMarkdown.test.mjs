import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import CareerMessageContent from '../src/CareerMessageContent.ts'

const render = (content, role = 'assistant') => renderToStaticMarkup(createElement(CareerMessageContent, { role, content }))

test('assistant Technical problem-solving renders as bold without literal asterisks', () => {
  const html = render('**Technical problem-solving**')
  assert.ok(html.includes('<strong>Technical problem-solving</strong>'))
  assert.ok(!html.includes('**'))
})

test('headings, emphasis, lists, paragraphs, code and GFM tables render semantically', () => {
  const html = render('### Next steps\n\n*Practise* daily.\nKeep learning.\n\n1. First\n2. Second\n\n- Build\n- Review\n\n```js\nconst value = 1\n```\n\n| Skill | Action |\n| --- | --- |\n| SQL | Practise |')
  for (const tag of ['<h3>Next steps</h3>', '<em>Practise</em>', '<ol>', '<ul>', '<li>', '<pre>', '<code class="language-js">', '<table>', '<th>Skill</th>']) assert.ok(html.includes(tag), tag)
  assert.ok(html.includes('daily.\nKeep learning.'))
})

test('user messages remain plain text, including Markdown and HTML', () => {
  const html = render('**Technical problem-solving**\n### heading\n<script>alert(1)</script>', 'user')
  assert.ok(html.includes('**Technical problem-solving**'))
  assert.ok(!html.includes('<strong>'))
  assert.ok(html.includes('&lt;script&gt;'))
})

test('raw HTML, unsafe links and remote image requests are not enabled', () => {
  const html = render('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[bad](javascript:alert%281%29) [data](data:text/html,test) [credentials](https://user:secret@example.com)\n\n[official](https://example.com/path)\n\n![tracking](https://example.com/tracker.png)')
  for (const unsafe of ['<script', '<img', 'onerror=', 'javascript:', 'data:text', 'user:secret']) assert.ok(!html.includes(unsafe), unsafe)
  assert.ok(html.includes('href="https://example.com/path"'))
  assert.ok(html.includes('rel="noopener noreferrer"'))
})
