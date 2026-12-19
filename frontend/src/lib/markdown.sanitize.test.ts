import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './markdown';

describe('renderMarkdown DOMPurify pass', () => {
  it('strips script, iframe and event handler payloads', () => {
    const out = renderMarkdown(
      '<script>alert(1)</script> <iframe src="x"></iframe> <img src=x onerror=alert(1)>',
    );
    expect(out).not.toMatch(/<script|<iframe|<img|onerror=/i);
  });

  it('keeps standard formatting', () => {
    expect(renderMarkdown('**bold**')).toBe('<p><strong>bold</strong></p>');
  });
});
