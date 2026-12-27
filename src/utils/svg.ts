// Ajuda para SVGs postos direto na página (tela de carregamento e cenas).

/**
 * Prefixa os ids e as classes do SVG, nos atributos, nas referências `url(#…)`
 * e nos seletores do `<style>`. Um SVG posto direto na página divide os ids e o
 * CSS com ela, e nomes como `grade`, `luz` ou `on` poderiam pegar os do jogo.
 * `extraClasses`: classes que o código põe depois, e que o `<style>` usa.
 */
export function scopeSvg(source: string, prefix: string, extraClasses: string[] = []): string {
  const ids = [...source.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  const classes = new Set(
    [...source.matchAll(/\bclass="([^"]+)"/g)].flatMap((match) => match[1].split(/\s+/)),
  );
  for (const className of extraClasses) {
    classes.add(className);
  }
  const name = (original: string): string => `${prefix}-${original}`;
  const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');

  let scoped = source
    .replace(/\bid="([^"]+)"/g, (_match, id: string) => `id="${name(id)}"`)
    .replace(/\bclass="([^"]+)"/g, (_match, list: string) =>
      `class="${list.split(/\s+/).map(name).join(' ')}"`)
    .replace(/url\(#([^)]+)\)/g, (_match, id: string) => `url(#${name(id)})`);

  // seletores dentro do <style>: #id e .classe, sem pegar cores (#fff0dc) nem
  // números (.6) nem nomes que só começam igual (#luz em #luz-g)
  scoped = scoped.replace(/<style>([\s\S]*?)<\/style>/, (_match, css: string) => {
    let result = css;
    for (const id of ids) {
      result = result.replace(new RegExp(`#${escape(id)}(?![\\w-])`, 'g'), `#${name(id)}`);
    }
    for (const className of classes) {
      result = result.replace(new RegExp(`\\.${escape(className)}(?![\\w-])`, 'g'), `.${name(className)}`);
    }
    // os @keyframes também são globais
    result = result.replace(/@keyframes ([\w-]+)/g, (_keyframesMatch, keyframes: string) => `@keyframes ${name(keyframes)}`)
      .replace(/animation:([\w-]+)/g, (_animationMatch, keyframes: string) => `animation:${name(keyframes)}`);
    return `<style>${result}</style>`;
  });
  return scoped;
}
