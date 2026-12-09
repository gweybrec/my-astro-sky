import { describe, expect, it } from 'vitest';
import { escapeHtml } from '@myastrosky/core/html';

describe('escapeHtml', () => {
  it('writes the characters that mean something in HTML as entities', () => {
    expect(escapeHtml(`<b>Tom & Jerry's "sky"</b>`)).toBe(
      '&lt;b&gt;Tom &amp; Jerry&#39;s &quot;sky&quot;&lt;/b&gt;',
    );
  });

  it('leaves plain text as it is', () => {
    expect(escapeHtml('Jardin, Strasbourg')).toBe('Jardin, Strasbourg');
  });
});
