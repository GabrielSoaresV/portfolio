import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild } from '@angular/core';

type Ponto = [number, number];

interface Caixa {
  direita: number;
  base: number;
}

const MASCARAS = ['--mask-imagem', '--mask-produto'] as const;

@Component({
  standalone: false,
  selector: 'app-hero',
  templateUrl: './hero.html',
  styleUrl: './hero.css',
})
export class Hero implements AfterViewInit, OnDestroy {
  @ViewChild('stage') private stageRef?: ElementRef<HTMLElement>;

  private readonly comRecortes = window.matchMedia('(min-width: 768px)');
  private observador?: ResizeObserver;
  private readonly aoMudarBreakpoint = () => this.atualizarRecortes();

  ngAfterViewInit(): void {
    const stage = this.stageRef?.nativeElement;
    if (!stage) {
      return;
    }

    // Recalcula quando o stage muda de tamanho ou quando o texto muda de tamanho
    // (ex.: carregamento da fonte Inter).
    this.observador = new ResizeObserver(() => this.atualizarRecortes());
    this.observador.observe(stage);
    const conteudo = stage.querySelector<HTMLElement>('.hero-content');
    if (conteudo) {
      this.observador.observe(conteudo);
    }

    this.comRecortes.addEventListener('change', this.aoMudarBreakpoint);
    this.atualizarRecortes();
  }

  ngOnDestroy(): void {
    this.observador?.disconnect();
    this.comRecortes.removeEventListener('change', this.aoMudarBreakpoint);
  }

  /**
   * Tablet e desktop: as máscaras da Imagem (peça em "L") e do Product são geradas
   * em pixels a partir do tamanho real do stage e da posição real do texto, então
   * as diagonais vizinhas ficam paralelas, o gap é constante e o texto nunca é
   * cortado. No mobile as peças são empilhadas, sem recortes.
   */
  private atualizarRecortes(): void {
    const stage = this.stageRef?.nativeElement;
    if (!stage) {
      return;
    }

    if (!this.comRecortes.matches) {
      MASCARAS.forEach((propriedade) => stage.style.removeProperty(propriedade));
      return;
    }

    const W = stage.clientWidth;
    const H = stage.clientHeight;
    if (!W || !H) {
      return;
    }

    const medir = (seletor: string): Caixa[] =>
      Array.from(stage.querySelectorAll<HTMLElement>(seletor)).map((el) => this.caixa(el, stage));

    const topo = medir('.hero-badge, .hero-title, .hero-image, .hero-subtitle');
    const subtitulo = medir('.hero-subtitle');
    const inferiores = medir('.hero-buttons .btn, .hero-image');
    if (!topo.length || !subtitulo.length || !inferiores.length) {
      return;
    }

    const direitaTopo = Math.max(...topo.map((c) => c.direita));
    const baseSubtitulo = Math.max(...subtitulo.map((c) => c.base));
    const direitaBotoes = Math.max(...inferiores.map((c) => c.direita));
    const baseConteudo = Math.max(...inferiores.map((c) => c.base));

    const g = Math.min(16, Math.max(10, W * 0.009)); // gap entre as peças
    const folga = 2 * g; // distância mínima entre o texto e um corte

    // Corte "/" entre o bloco Title e a Imagem
    const xs = direitaTopo + folga * 1.5; // borda esquerda da parte superior da Imagem
    const ys = baseSubtitulo; // onde o corte começa
    const kLimite = (xs - direitaBotoes - folga) / Math.max(1, baseConteudo - ys);
    const k = Math.max(0.3, Math.min(0.76, kLimite)); // dx por dy do corte
    const yB = baseConteudo + folga; // topo da parte inferior da Imagem
    const xb = Math.max(g, xs - (yB - ys) * k);

    // Product: triângulo no canto inferior direito, com a diagonal subindo para a direita
    const xp = W * 0.68;
    const yp = Math.max(yB + 2 * folga, H * 0.6);

    // A Imagem acompanha a diagonal do Product, deslocada de g
    const comprimento = Math.hypot(W - xp, H - yp);
    const nx = (-(H - yp) / comprimento) * g;
    const ny = (-(W - xp) / comprimento) * g;
    const a: Ponto = [xp + nx, H + ny];
    const b: Ponto = [W + nx, yp + ny];
    const yR = a[1] + ((W - a[0]) * (b[1] - a[1])) / (b[0] - a[0]); // cruza a borda direita
    const xq = a[0] + ((H - a[1]) * (b[0] - a[0])) / (b[1] - a[1]); // cruza a borda inferior

    const imagem: Ponto[] = [
      [xs, 0], [W, 0], [W, yR], [xq, H], [0, H], [0, yB], [xb, yB], [xs, ys],
    ];
    const produto: Ponto[] = [[xp, H], [W, yp], [W, H]];

    const raio = 26;
    stage.style.setProperty('--mask-imagem', this.mascara(W, H, imagem, raio));
    stage.style.setProperty('--mask-produto', this.mascara(W, H, produto, raio));
  }

  /** Posição do elemento relativa ao stage (ignora transforms das animações). */
  private caixa(el: HTMLElement, stage: HTMLElement): Caixa {
    let x = 0;
    let y = 0;
    let atual: HTMLElement | null = el;
    while (atual && atual !== stage) {
      x += atual.offsetLeft;
      y += atual.offsetTop;
      atual = atual.offsetParent as HTMLElement | null;
    }
    return { direita: x + el.offsetWidth, base: y + el.offsetHeight };
  }

  private mascara(W: number, H: number, poligono: Ponto[], raio: number): string {
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">` +
      `<path d="${this.caminhoArredondado(poligono, raio)}"/></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  }

  /** Polígono com cantos arredondados (curva quadrática em cada vértice). */
  private caminhoArredondado(poligono: Ponto[], raio: number): string {
    const n = poligono.length;
    let area = 0;
    for (let i = 0; i < n; i++) {
      const [a, b] = poligono[i];
      const [c, d] = poligono[(i + 1) % n];
      area += a * d - c * b;
    }

    const cantos = poligono.map((v, i) => {
      const anterior = poligono[(i - 1 + n) % n];
      const proximo = poligono[(i + 1) % n];
      const ax = anterior[0] - v[0];
      const ay = anterior[1] - v[1];
      const bx = proximo[0] - v[0];
      const by = proximo[1] - v[1];
      const la = Math.hypot(ax, ay);
      const lb = Math.hypot(bx, by);
      const cos = (ax * bx + ay * by) / (la * lb);
      const angulo = Math.acos(Math.max(-1, Math.min(1, cos)));
      const cruz = (v[0] - anterior[0]) * (proximo[1] - v[1]) - (v[1] - anterior[1]) * (proximo[0] - v[0]);
      const convexo = Math.sign(cruz) === Math.sign(area);
      const r = convexo ? raio : raio * 0.5;
      const t = Math.min(r / Math.tan(angulo / 2), la * 0.45, lb * 0.45);
      return {
        inicio: [v[0] + (ax / la) * t, v[1] + (ay / la) * t] as Ponto,
        controle: v,
        fim: [v[0] + (bx / lb) * t, v[1] + (by / lb) * t] as Ponto,
      };
    });

    const f = (p: Ponto) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
    let caminho = `M${f(cantos[0].fim)}`;
    for (let i = 1; i <= n; i++) {
      const canto = cantos[i % n];
      caminho += `L${f(canto.inicio)}Q${f(canto.controle)} ${f(canto.fim)}`;
    }
    return `${caminho}Z`;
  }
}
