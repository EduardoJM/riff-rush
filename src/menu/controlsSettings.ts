// Configurações de controles: trocar a tecla de cada pista e o botão do controle de cada ação.
import { DEFAULT_KEYS, LANE_COLORS, RESERVED_CODES } from '../config.ts';
import { $ } from '../dom.ts';
import { DEFAULT_PAD, assignPadButton, getPadSlot, padButtonLabel, padName, padStyle, type PadSlot } from '../gamepad.ts';
import { messages } from '../i18n/index.ts';
import { keyLabel } from '../input.ts';
import type { Settings } from '../settings.ts';
import { toast } from '../toast.ts';
import { escapeHtml } from '../utils/html.ts';

const PAD_ACTIONS = ['energy', 'pause', 'confirm', 'back'] as const satisfies readonly PadSlot[];

/** Nome de uma ação, para as mensagens. */
function padSlotName(slot: PadSlot): string {
  const action = PAD_ACTIONS.find((action) => action === slot);
  return action ? messages().controls[action].toLowerCase() : messages().controls.lane(Number(slot.slice(5)) + 1);
}

export interface ControlsSettingsOptions {
  settings: Settings;
  save: () => void;
  /** controle conectado, ou null */
  getPad: () => Gamepad | null;
}

export class ControlsSettings {
  private readonly settings: Settings;
  private readonly save: () => void;
  private readonly getPad: () => Gamepad | null;
  capturing = -1; // pista aguardando nova tecla, ou -1
  /** ação esperando o novo botão do controle, ou null */
  padCapturing: PadSlot | null = null;

  constructor({ settings, save, getPad }: ControlsSettingsOptions) {
    this.settings = settings;
    this.save = save;
    this.getPad = getPad;

    $('keys').addEventListener('click', (event) => {
      const button = (event.target as Element).closest<HTMLElement>('.keybind');
      if (!button) {
        return;
      }
      const lane = Number(button.dataset.lane);
      this.capturing = this.capturing === lane ? -1 : lane;
      this.padCapturing = null;
      this.renderKeys();
      this.renderPad();
    });

    $('resetKeys').addEventListener('click', () => {
      this.settings.keys = DEFAULT_KEYS.map((binding) => ({ ...binding }));
      this.capturing = -1;
      this.save();
      this.renderKeys();
    });

    $('padSettings').addEventListener('click', (event) => {
      const button = (event.target as Element).closest<HTMLElement>('.padbind');
      if (!button) {
        return;
      }
      const slot = button.dataset.slot as PadSlot;
      this.capturing = -1;
      this.padCapturing = this.padCapturing === slot ? null : slot;
      this.renderKeys();
      this.renderPad();
    });

    $('resetPad').addEventListener('click', () => {
      this.settings.pad = { ...DEFAULT_PAD, lanes: [...DEFAULT_PAD.lanes] };
      this.padCapturing = null;
      this.save();
      this.renderPad();
    });
  }

  /** Esperando uma tecla ou um botão do controle? */
  get isCapturing(): boolean {
    return this.capturing >= 0 || this.padCapturing !== null;
  }

  /** Desiste de esperar a tecla/botão. */
  cancelCapture(): void {
    this.capturing = -1;
    this.padCapturing = null;
    this.renderKeys();
    this.renderPad();
  }

  renderKeys(): void {
    const { settings, capturing } = this;
    $('keys').innerHTML = settings.keys
      .map((binding, i) =>
        `<button class="keybind${capturing === i ? ' capturing' : ''}" data-lane="${i}" style="--c:${LANE_COLORS[i]}"
          title="${escapeHtml(messages().controls.changeKey(i + 1))}">${capturing === i ? '…' : escapeHtml(binding.label)}</button>`)
      .join('');
    $('homeKeys').innerHTML = settings.keys
      .map((binding, i) => `<span style="--c:${LANE_COLORS[i]}">${escapeHtml(binding.label)}</span>`)
      .join('');
    const custom = settings.keys.some((binding, i) => binding.code !== DEFAULT_KEYS[i].code);
    $('resetKeys').classList.toggle('hidden', !custom);
    $('keysHint').textContent = capturing >= 0
      ? messages().controls.pressKey(capturing + 1)
      : messages().controls.keysHint;
  }

  /** Tecla apertada: se uma pista espera a nova tecla, fica com ela. */
  captureKey(event: KeyboardEvent): boolean {
    const { settings } = this;
    // esperando um botão do controle: Esc cancela
    if (this.padCapturing && event.code === 'Escape') {
      this.padCapturing = null;
      this.renderPad();
      return true;
    }
    if (this.capturing < 0) {
      return false;
    }
    if (event.code === 'Escape') {
      this.capturing = -1;
      this.renderKeys();
      return true;
    }
    if (RESERVED_CODES.includes(event.code)) {
      toast(messages().controls.reservedKey);
      return true;
    }
    const next = { code: event.code, label: keyLabel(event) };
    // se a tecla já estava em outra pista, as duas trocam de lugar
    const other = settings.keys.findIndex((binding) => binding.code === event.code);
    if (other >= 0 && other !== this.capturing) {
      settings.keys[other] = settings.keys[this.capturing];
    }
    settings.keys[this.capturing] = next;
    this.capturing = -1;
    this.save();
    this.renderKeys();
    return true;
  }

  renderPad(): void {
    const { settings, padCapturing } = this;
    const pad = this.getPad();
    const style = padStyle(pad);
    const label = (slot: PadSlot): string => padCapturing === slot ? '…' : escapeHtml(padButtonLabel(getPadSlot(settings.pad, slot), style));
    const buttonClass = (slot: PadSlot): string => `keybind padbind${padCapturing === slot ? ' capturing' : ''}`;
    $('padStatus').textContent = pad ? messages().controls.padConnected(padName(pad)) : messages().controls.padNone;
    $('padStatus').classList.toggle('on', !!pad);
    $('padKeys').innerHTML = settings.pad.lanes
      .map((_, i) => {
        const slot: PadSlot = `lane:${i}`;
        return `<button class="${buttonClass(slot)}" data-slot="${slot}" style="--c:${LANE_COLORS[i]}"
          title="${escapeHtml(messages().controls.padChangeLane(i + 1))}">${label(slot)}</button>`;
      })
      .join('');
    $('padActions').innerHTML = PAD_ACTIONS
      .map((slot) => `<div class="pad-row"><span>${escapeHtml(messages().controls[slot])}</span>
        <button class="${buttonClass(slot)}" data-slot="${slot}" title="${escapeHtml(messages().controls.padChange)}">${label(slot)}</button></div>`)
      .join('');
    const custom = JSON.stringify(settings.pad) !== JSON.stringify(DEFAULT_PAD);
    $('resetPad').classList.toggle('hidden', !custom);
    $('padHint').textContent = padCapturing
      ? messages().controls.padPress(padSlotName(padCapturing))
      : messages().controls.padHint;
  }

  /** Botão apertado enquanto uma ação espera o novo botão. */
  capturePadButton(button: number): boolean {
    const { settings } = this;
    const slot = this.padCapturing;
    if (!slot) {
      return false;
    }
    const assignment = assignPadButton(settings.pad, slot, button);
    if (!assignment.ok) {
      // ações que já usam o botão (trocar com elas deixaria outro botão repetido)
      const slots: PadSlot[] = [...settings.pad.lanes.map((_, i): PadSlot => `lane:${i}`), ...PAD_ACTIONS];
      const users = slots.filter((otherSlot) => otherSlot !== slot && getPadSlot(settings.pad, otherSlot) === button).map(padSlotName);
      toast(assignment.conflict
        ? messages().controls.padConflict(users)
        : messages().controls.padReserved, 4000);
      return true;
    }
    settings.pad = assignment.bindings;
    this.padCapturing = null;
    this.save();
    this.renderPad();
    // devolve o foco para a ação, para seguir navegando pelo controle
    $('padSettings').querySelector<HTMLElement>(`[data-slot="${slot}"]`)?.focus();
    return true;
  }
}
