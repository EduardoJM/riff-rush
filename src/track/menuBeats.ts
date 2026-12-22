// Linhas de batida da pista fora da partida (tela inicial e menu).
import type { Beat } from '../chart/parseChart.ts';

const MENU_BEAT_SECONDS = 0.5;
const MENU_BEATS_BEHIND = 8;  // batidas antes do tempo atual (o pulso usa a última que passou)
const MENU_BEATS_AHEAD = 32;  // batidas à frente: mais do que a pista mostra
let menuBeats: Beat[] = [];
let menuBeatsFrom = Number.NaN;
/** Batidas em volta do tempo `time`, geradas a partir dele: a pista do menu nunca fica sem linhas. */
export function menuBeatsAround(time: number): Beat[] {
  const from = Math.floor(time / MENU_BEAT_SECONDS) - MENU_BEATS_BEHIND;
  if (from !== menuBeatsFrom) {
    menuBeatsFrom = from;
    menuBeats = Array.from({ length: MENU_BEATS_BEHIND + MENU_BEATS_AHEAD }, (_, i) => {
      const index = from + i;
      return { time: index * MENU_BEAT_SECONDS, strong: index % 4 === 0 };
    });
  }
  return menuBeats;
}
