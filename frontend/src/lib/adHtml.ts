const HAS_TAG = /<[a-z][\s\S]*>/i;

/**
 * Ads saved before the rich-text editor (or pasted as plain text) contain
 * literal "\n" characters, which HTML collapses into a single space. Wrap
 * those in <br> so every entered line break shows in the popup.
 */
export function adDescriptionHtml(raw: string): string {
  if (HAS_TAG.test(raw)) return raw;
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
}
