// Montagem de HTML a partir de texto.

const HTML_ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
/** Escapa texto para pôr dentro de HTML. */
export const esc = (t: unknown): string => String(t).replace(/[&<>"]/g, (c) => HTML_ESCAPES[c]);
