// Acesso aos elementos do index.html.

/** Elemento da página pelo id; falha logo se ele não existir no index.html. */
export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Elemento #${id} não encontrado`);
  }
  return element as T;
}

/** Primeiro elemento dentro de `root` que casa com o seletor; falha se não houver. */
export function find<T extends HTMLElement = HTMLElement>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Elemento "${selector}" não encontrado`);
  }
  return element;
}
