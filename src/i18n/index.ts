// Idioma da interface: qual está em uso e acesso aos textos dele.
//
// Para criar outro idioma: um arquivo como en.ts (tipo Messages) e uma entrada
// em LANGUAGES. A opção aparece sozinha nas configurações.
import { pt, type Messages } from './pt.ts';
import { en } from './en.ts';

interface Language {
  /** nome no próprio idioma, para a escolha nas configurações */
  name: string;
  /** formato de números e horas, e atributo lang da página */
  locale: string;
  messages: Messages;
}

export type Lang = 'pt' | 'en';

export const LANGUAGES: Readonly<Record<Lang, Language>> = {
  pt: { name: 'Português', locale: 'pt-BR', messages: pt },
  en: { name: 'English', locale: 'en-US', messages: en },
};
const FALLBACK: Lang = 'en'; // navegador em um idioma que o jogo não tem

export const isLang = (v: unknown): v is Lang => typeof v === 'string' && Object.hasOwn(LANGUAGES, v);

/** Primeiro idioma da preferência do navegador que o jogo tem ("pt-PT" vale como "pt"). */
export function detectLang(preferred: readonly string[] = navigator.languages): Lang {
  return preferred.map((l) => l.toLowerCase().split('-')[0]).find(isLang) ?? FALLBACK;
}

let current: Lang = FALLBACK;

export const getLang = (): Lang => current;
/** Textos do idioma em uso. Chamar na hora de mostrar, sem guardar o resultado. */
export const msg = (): Messages => LANGUAGES[current].messages;

export const formatNumber = (n: number, options?: Intl.NumberFormatOptions): string =>
  n.toLocaleString(LANGUAGES[current].locale, options);
export const formatTime = (d: Date): string =>
  d.toLocaleTimeString(LANGUAGES[current].locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function htmlText(key: string | undefined): string {
  const texts: Record<string, string> = msg().html;
  if (!key || !Object.hasOwn(texts, key)) {
    throw new Error(`Texto "${key}" do index.html não existe em i18n`);
  }
  return texts[key];
}

/** Troca o idioma e preenche os textos fixos do index.html. O resto da tela quem redesenha é a interface. */
export function setLang(lang: Lang): void {
  current = lang;
  document.documentElement.lang = LANGUAGES[lang].locale;
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    el.innerHTML = htmlText(el.dataset.i18n); // textos do próprio jogo, podem ter HTML
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-label]')) {
    el.title = htmlText(el.dataset.i18nLabel);
    el.setAttribute('aria-label', el.title);
  }
}

/** Erro mostrado ao jogador: o texto acompanha o idioma mesmo se ele mudar depois. */
export class UserError extends Error {
  readonly text: () => string;

  constructor(text: () => string, options?: ErrorOptions) {
    super(text(), options);
    this.text = text;
  }
}

/** Mensagem de um erro qualquer, no idioma em uso se for um UserError. */
export function errorText(err: unknown): string {
  if (err instanceof UserError) {
    return err.text();
  }
  return err instanceof Error ? err.message : String(err);
}
