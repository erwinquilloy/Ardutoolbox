import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { renderNotes } from './WhatsNewDialog'

const html = (markdown: string) => renderToStaticMarkup(<>{renderNotes(markdown)}</>)

describe('renderNotes', () => {
  it('drops the repeated title and renders headings, bullets, bold and code', () => {
    const out = html('## Ardutoolbox 0.1.3\n\nChanges since 0.1.2.\n\n**Desktop**\n- Update check on `start-up`.\n- **Complete Wizard** closes it.\n')
    expect(out).not.toContain('Ardutoolbox 0.1.3')
    expect(out).toContain('<p>Changes since 0.1.2.</p>')
    expect(out).toContain('<h3>Desktop</h3>')
    expect(out).toContain('<li>Update check on <code>start-up</code>.</li>')
    expect(out).toContain('<li><strong>Complete Wizard</strong> closes it.</li>')
  })

  it('keeps links to http(s) only', () => {
    expect(html('See [notes](https://example.com/a).')).toContain('<a href="https://example.com/a"')
    expect(html('See [x](javascript:alert(1)).')).not.toContain('<a')
  })
})
