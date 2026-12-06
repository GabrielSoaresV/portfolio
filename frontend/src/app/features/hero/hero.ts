import { Component, signal, type WritableSignal } from '@angular/core';

interface CartaoHero {
  esquerda: number;
  topo: number;
  recorteEsquerda: number;
  recorteTopo: number;
  mostrarGato: WritableSignal<boolean>;
}

// Centros das 15 peças, mapeados a partir do viewBox do sketch(17).svg.
const POSICOES_CARTOES: ReadonlyArray<readonly [number, number]> = [
  [10.173, 65.469], [10.322, 32.544], [41.931, 66.124],
  [42.080, 33.199], [26.120, 49.357], [26.275, 16.330],
  [58.038, 17.010], [73.702, 66.717], [73.851, 33.792],
  [57.891, 49.949], [89.661, 50.717], [25.988, 82.337],
  [89.625, 83.644], [57.890, 83.157], [89.849, 17.621],
];

@Component({
  standalone: false,
  selector: 'app-hero',
  templateUrl: './hero.html',
  styleUrl: './hero.css',
})
export class Hero {
  readonly cartoes: CartaoHero[] = POSICOES_CARTOES.map(([esquerda, topo]) => ({
    esquerda,
    topo,
    recorteEsquerda: 9.82 - esquerda,
    recorteTopo: 16.2 - topo,
    mostrarGato: signal(false),
  }));

  alternarFace(cartao: CartaoHero): void {
    cartao.mostrarGato.update((mostrarGato) => !mostrarGato);
  }
}
