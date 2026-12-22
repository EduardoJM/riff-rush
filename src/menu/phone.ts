// Celular (com a mão) que entra e sai da tela levando o menu.
import { $ } from '../dom.ts';

export class Phone {
  /** o celular está descendo */
  leaving = false;
  /** depois de descer: o celular volta? (a partida não começou) */
  private readonly shouldComeBack: () => boolean;

  constructor(shouldComeBack: () => boolean) {
    this.shouldComeBack = shouldComeBack;
  }

  /** O celular (com a mão) sobe do pé da tela. */
  phoneIn(): void {
    const rig = $('phoneRig');
    this.leaving = false;
    $('menu').classList.remove('leaving');
    rig.classList.remove('enter', 'leave');
    void rig.offsetWidth; // reinicia a animação
    rig.classList.add('enter');
  }

  /** O celular desce e sai da tela; depois chama `then`. */
  phoneOut(then: () => void): void {
    if (this.leaving) {
      return;
    }
    if ($('menu').classList.contains('hidden')) {
      then();
      return;
    }
    this.leaving = true;
    const rig = $('phoneRig');
    $('menu').classList.add('leaving');
    rig.classList.remove('enter');
    rig.classList.add('leave');
    setTimeout(() => {
      if (!this.leaving) {
        return;
      } // voltou para o menu no meio da animação
      this.leaving = false;
      then();
      if (this.shouldComeBack()) {
        this.phoneIn();
      } // a partida não começou: o celular volta
    }, 420);
  }
}
