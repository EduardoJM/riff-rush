// Montagem de HTML a partir de texto.

const HTML_ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
/** Escapa texto para pôr dentro de HTML. */
export const escapeHtml = (text: unknown): string => String(text).replace(/[&<>"]/g, (character) => HTML_ESCAPES[character]);
