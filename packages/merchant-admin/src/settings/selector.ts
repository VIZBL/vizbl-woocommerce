/**
 * Whether the browser can parse a CSS selector. The storefront ignores a selector it cannot parse
 * and falls back to its default, so the form says so before saving.
 */
export function isValidSelector(selector: string): boolean {
  try {
    document.createDocumentFragment().querySelector(selector);
    return true;
  } catch (error) {
    // An unparsable selector throws a SyntaxError: that is the answer, not a failure.
    if (error instanceof DOMException && error.name === 'SyntaxError') return false;
    throw error;
  }
}
