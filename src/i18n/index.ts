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

export type LanguageCode = 'pt' | 'en';

export const LANGUAGES: Readonly<Record<LanguageCode, Language>> = {
  pt: { name: 'Português', locale: 'pt-BR', messages: pt },
  en: { name: 'English', locale: 'en-US', messages: en },
};
const FALLBACK: LanguageCode = 'en'; // navegador em um idioma que o jogo não tem

export const isLanguageCode = (value: unknown): value is LanguageCode =>
  typeof value === 'string' && Object.hasOwn(LANGUAGES, value);

/** Primeiro idioma da preferência do navegador que o jogo tem ("pt-PT" vale como "pt"). */
export function detectLanguage(preferred: readonly string[] = navigator.languages): LanguageCode {
  return preferred.map((language) => language.toLowerCase().split('-')[0]).find(isLanguageCode) ?? FALLBACK;
}

let current: LanguageCode = FALLBACK;

export const getLanguage = (): LanguageCode => current;
/** Textos do idioma em uso. Chamar na hora de mostrar, sem guardar o resultado. */
export const messages = (): Messages => LANGUAGES[current].messages;

export const formatNumber = (value: number, options?: Intl.NumberFormatOptions): string =>
  value.toLocaleString(LANGUAGES[current].locale, options);
export const formatTime = (date: Date): string =>
  date.toLocaleTimeString(LANGUAGES[current].locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function htmlText(key: string | undefined): string {
  const texts: Record<string, string> = messages().html;
  if (!key || !Object.hasOwn(texts, key)) {
    throw new Error(`Texto "${key}" do index.html não existe em i18n`);
  }
  return texts[key];
}

/** Troca o idioma e preenche os textos fixos do index.html. O resto da tela quem redesenha é a interface. */
export function setLanguage(language: LanguageCode): void {
  current = language;
  document.documentElement.lang = LANGUAGES[language].locale;
  for (const element of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    element.innerHTML = htmlText(element.dataset.i18n); // textos do próprio jogo, podem ter HTML
  }
  for (const element of document.querySelectorAll<HTMLElement>('[data-i18n-label]')) {
    element.title = htmlText(element.dataset.i18nLabel);
    element.setAttribute('aria-label', element.title);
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
export function errorText(error: unknown): string {
  if (error instanceof UserError) {
    return error.text();
  }
  return error instanceof Error ? error.message : String(error);
}
