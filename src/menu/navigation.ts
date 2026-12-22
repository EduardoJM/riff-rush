// Navegar pelo menu com teclado/controle.
// ↑/↓ (ou ←/→) andam pelos botões da tela, Enter/A aperta, Backspace/B volta.
// Vale no celular do menu (inclusive no relatório do fim da música) e na pausa.
import { $ } from '../dom.ts';

/** Telas que dá para navegar. */
export type NavigableScreen = 'home' | 'menu' | 'pause';

export interface NavigationOptions {
  /** Tela que dá para navegar agora, se houver. */
  currentScreen: () => NavigableScreen | null;
  /** Elemento com os botões da tela. */
  screenRoot: (where: NavigableScreen) => HTMLElement;
  /** Botão principal da tela, onde o foco começa. */
  defaultControl: (where: NavigableScreen) => HTMLElement | null;
  /** Volta uma tela/página. */
  back: (where: NavigableScreen) => void;
}

export class MenuNavigation {
  private readonly options: NavigationOptions;

  constructor(options: NavigationOptions) {
    this.options = options;
    window.addEventListener('pointerdown', () => document.body.classList.remove('nav-input'));
    window.addEventListener('keydown', (event) => {
      const where = this.options.currentScreen();
      // tecla já usada (troca de tecla da pista) ou nada para navegar
      if (event.defaultPrevented || !where || event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }
      if (event.code === 'ArrowDown' || event.code === 'ArrowUp' || event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
        event.preventDefault();
        this.moveFocus(where, event.code === 'ArrowDown' || event.code === 'ArrowRight' ? 1 : -1);
      } else if (event.code === 'Enter' || event.code === 'NumpadEnter') {
        event.preventDefault();
        if (!event.repeat) {
          this.activateFocused(where);
        }
      } else if (event.code === 'Backspace') {
        event.preventDefault();
        this.options.back(where);
      }
    });
  }

  /** Botões da tela, na ordem em que aparecem. */
  private screenControls(where: NavigableScreen): HTMLElement[] {
    return [...this.options.screenRoot(where).querySelectorAll<HTMLElement>('button:not(:disabled)')]
      .filter((button) => button.getClientRects().length > 0);
  }

  /** Botão da tela que está com o foco, ou o principal dela. */
  private focusedControl(where: NavigableScreen): HTMLElement | null {
    const element = document.activeElement;
    if (element instanceof HTMLElement && this.screenControls(where).includes(element)) {
      return element;
    }
    return this.options.defaultControl(where);
  }

  /** Usuário navegando por teclado/controle: mostra o anel de foco. Um clique esconde. */
  private markNavigationInput(): void {
    document.body.classList.add('nav-input');
  }

  moveFocus(where: NavigableScreen, step: 1 | -1): void {
    this.markNavigationInput();
    const items = this.screenControls(where);
    const current = this.focusedControl(where);
    const i = current ? items.indexOf(current) : -1;
    const next = items[Math.min(items.length - 1, Math.max(0, i + step))];
    if (!next) {
      return;
    }
    next.focus();
    // na tela de dificuldade, passar por uma dificuldade já seleciona
    if (next.closest('#difficulty')) {
      next.click();
    }
  }

  activateFocused(where: NavigableScreen): void {
    this.markNavigationInput();
    const target = this.focusedControl(where);
    // Enter/A numa dificuldade já começa a partida
    (target?.closest('#difficulty') ? $('playBtn') : target)?.click();
  }

  back(where: NavigableScreen): void {
    this.options.back(where);
  }
}
