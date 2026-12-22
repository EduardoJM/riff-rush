// Navegar pelo menu com teclado/controle.
// ↑/↓ (ou ←/→) andam pelos botões da tela, Enter/A aperta, Backspace/B volta.
// Vale no celular do menu (inclusive no relatório do fim da música) e na pausa.
import { $ } from '../dom.ts';

/** Telas que dá para navegar. */
export type NavScreen = 'home' | 'menu' | 'pause';

export interface NavigationOptions {
  /** Tela que dá para navegar agora, se houver. */
  currentScreen: () => NavScreen | null;
  /** Elemento com os botões da tela. */
  screenRoot: (where: NavScreen) => HTMLElement;
  /** Botão principal da tela, onde o foco começa. */
  defaultControl: (where: NavScreen) => HTMLElement | null;
  /** Volta uma tela/página. */
  back: (where: NavScreen) => void;
}

export class MenuNavigation {
  private readonly options: NavigationOptions;

  constructor(options: NavigationOptions) {
    this.options = options;
    window.addEventListener('pointerdown', () => document.body.classList.remove('nav-input'));
    window.addEventListener('keydown', (e) => {
      const where = this.options.currentScreen();
      // tecla já usada (troca de tecla da pista) ou nada para navegar
      if (e.defaultPrevented || !where || e.altKey || e.ctrlKey || e.metaKey) {
        return;
      }
      if (e.code === 'ArrowDown' || e.code === 'ArrowUp' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
        this.moveFocus(where, e.code === 'ArrowDown' || e.code === 'ArrowRight' ? 1 : -1);
      } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        if (!e.repeat) {
          this.activateFocused(where);
        }
      } else if (e.code === 'Backspace') {
        e.preventDefault();
        this.options.back(where);
      }
    });
  }

  /** Botões da tela, na ordem em que aparecem. */
  private screenControls(where: NavScreen): HTMLElement[] {
    return [...this.options.screenRoot(where).querySelectorAll<HTMLElement>('button:not(:disabled)')]
      .filter((b) => b.getClientRects().length > 0);
  }

  /** Botão da tela que está com o foco, ou o principal dela. */
  private focusedControl(where: NavScreen): HTMLElement | null {
    const el = document.activeElement;
    if (el instanceof HTMLElement && this.screenControls(where).includes(el)) {
      return el;
    }
    return this.options.defaultControl(where);
  }

  /** Usuário navegando por teclado/controle: mostra o anel de foco. Um clique esconde. */
  private markNavInput(): void {
    document.body.classList.add('nav-input');
  }

  moveFocus(where: NavScreen, step: 1 | -1): void {
    this.markNavInput();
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

  activateFocused(where: NavScreen): void {
    this.markNavInput();
    const target = this.focusedControl(where);
    // Enter/A numa dificuldade já começa a partida
    (target?.closest('#difficulty') ? $('playBtn') : target)?.click();
  }

  back(where: NavScreen): void {
    this.options.back(where);
  }
}
