// Text put into markup. A translation may hold markup of its own (`<b>{name}</b>`, shown as HTML by both apps); what
// the user typed (an observatory's name) goes into it escaped, so it shows as typed and never as markup.

/** `text` with the characters that mean something in HTML written as entities. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
