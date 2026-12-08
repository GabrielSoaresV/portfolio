import {
  type AfterViewInit,
  Component,
  type ElementRef,
  type OnDestroy,
  type QueryList,
  ViewChild,
  ViewChildren,
  signal,
  type WritableSignal,
} from '@angular/core';

interface CartaoHero {
  /** Centro da peça, em px, relativo ao mosaico. */
  x: number;
  y: number;
  mostrarGato: WritableSignal<boolean>;
  /** Deslocamento do feixe de luz (sheen) no início e no fim da passagem, em px, relativo à peça. */
  brilhoInicio: number;
  brilhoFim: number;
}

interface LayoutMosaico {
  larguraPeca: number;
  alturaPeca: number;
  larguraFeixe: number;
  cartoes: CartaoHero[];
}

// Proporção largura/altura de cada hexágono (a mesma do public/img/sketch.svg).
const PROPORCAO_PECA = 451.1 / 424.3;

// Fração da largura ocupada pela aresta inclinada do hexágono.
// Precisa bater com o `clip-path: polygon(29% 0, 71% 0, ...)` de hero.css.
const INCLINACAO_ARESTA = 0.29;

// Espaço entre peças vizinhas (igual na vertical e nas diagonais), relativo à altura da peça.
const ESPACO_RELATIVO = 28 / 424.3;

// Altura desejada de cada peça: uma fração do menor lado da tela, dentro de um limite em px.
// O valor final é ajustado para que as colunas preencham exatamente a altura disponível.
const DIVISOR_ALTURA_PECA = 5.2;
const ALTURA_MINIMA_PECA = 100;
const ALTURA_MAXIMA_PECA = 220;

// Feixe de luz (sheen): largura relativa à tela e inclinação.
// A inclinação precisa bater com o `skewX(-24deg)` de `@keyframes hero-sheen` em hero.css.
const LARGURA_RELATIVA_FEIXE = 0.22;
const TANGENTE_INCLINACAO_FEIXE = Math.tan((24 * Math.PI) / 180);

/**
 * Monta uma grade de hexágonos (colunas alternando N-1 e N peças) que preenche
 * toda a área `largura` x `altura`: a altura é preenchida exatamente e as colunas
 * são centralizadas na horizontal (a sobra ou o corte nas laterais é de no máximo meia coluna).
 */
function calcularLayout(
  largura: number,
  altura: number,
  anterior: readonly CartaoHero[],
): LayoutMosaico {
  const alturaAlvo = Math.min(
    ALTURA_MAXIMA_PECA,
    Math.max(ALTURA_MINIMA_PECA, Math.min(largura, altura) / DIVISOR_ALTURA_PECA),
  );

  // Altura ocupada por uma coluna de N peças: h * ((N - 1) * (1 + espaço) + 1).
  const fatorPasso = 1 + ESPACO_RELATIVO;
  const pecasColunaLonga = Math.max(2, Math.round((altura / alturaAlvo - 1) / fatorPasso + 1));

  const alturaPeca = altura / ((pecasColunaLonga - 1) * fatorPasso + 1);
  const larguraPeca = alturaPeca * PROPORCAO_PECA;
  const espaco = alturaPeca * ESPACO_RELATIVO;
  const passoVertical = alturaPeca + espaco;

  // Passo entre colunas para que a distância perpendicular entre as arestas
  // inclinadas de colunas vizinhas também seja `espaco`.
  const a = INCLINACAO_ARESTA * larguraPeca;
  const b = alturaPeca / 2;
  const passoHorizontal = larguraPeca + (espaco * Math.hypot(a, b) - (a * passoVertical) / 2) / b;

  const totalColunas = Math.max(1, Math.round((largura - larguraPeca) / passoHorizontal) + 1);
  const larguraGrade = (totalColunas - 1) * passoHorizontal + larguraPeca;
  const inicioX = (largura - larguraGrade) / 2 + larguraPeca / 2;

  // O feixe atravessa o mosaico inteiro, da esquerda para a direita. Cada peça anima só um
  // feixe do tamanho dela, mas com início e fim calculados em coordenadas do mosaico, para
  // que todas mostrem o mesmo feixe contínuo. A sobra diagonal garante que ele entre e saia
  // por completo, e o ajuste por altura mantém a linha reta entre peças de alturas diferentes.
  const larguraFeixe = Math.max(larguraPeca, largura * LARGURA_RELATIVA_FEIXE);
  const sobraDiagonal = (TANGENTE_INCLINACAO_FEIXE * altura) / 2;
  const inicioFeixe = -larguraFeixe - sobraDiagonal;
  const fimFeixe = largura + sobraDiagonal;

  const cartoes: CartaoHero[] = [];
  for (let coluna = 0; coluna < totalColunas; coluna++) {
    // Colunas pares são curtas e deslocadas meia linha para baixo.
    const curta = coluna % 2 === 0;
    const quantidade = curta ? pecasColunaLonga - 1 : pecasColunaLonga;
    const x = inicioX + coluna * passoHorizontal;
    const yInicial = alturaPeca / 2 + (curta ? passoVertical / 2 : 0);

    for (let linha = 0; linha < quantidade; linha++) {
      const y = yInicial + linha * passoVertical;
      const esquerdaPeca = x - larguraPeca / 2;
      const ajusteDiagonal = -TANGENTE_INCLINACAO_FEIXE * (y - altura / 2);
      cartoes.push({
        x,
        y,
        brilhoInicio: inicioFeixe - esquerdaPeca + ajusteDiagonal,
        brilhoFim: fimFeixe - esquerdaPeca + ajusteDiagonal,
        // Mantém a face virada das peças que já existiam.
        mostrarGato: anterior[cartoes.length]?.mostrarGato ?? signal(false),
      });
    }
  }

  return { larguraPeca, alturaPeca, larguraFeixe, cartoes };
}

@Component({
  standalone: false,
  selector: 'app-hero',
  templateUrl: './hero.html',
  styleUrl: './hero.css',
})
export class Hero implements AfterViewInit, OnDestroy {
  @ViewChild('figura') private figura?: ElementRef<HTMLElement>;
  @ViewChild('videoFundo') private videoFundo?: ElementRef<HTMLVideoElement>;
  @ViewChildren('quadroPeca') private quadrosPecas?: QueryList<ElementRef<HTMLCanvasElement>>;

  private quadroAnimacao = 0;
  private quadroVideo = 0;
  private observadorVisibilidade?: IntersectionObserver;
  private observadorTamanho?: ResizeObserver;

  /** Pausa as animações CSS (feixe de luz) enquanto a hero está fora da tela. */
  readonly pausado = signal(false);

  readonly layout = signal<LayoutMosaico>({ larguraPeca: 0, alturaPeca: 0, larguraFeixe: 0, cartoes: [] });

  alternarFace(cartao: CartaoHero): void {
    cartao.mostrarGato.update((mostrarGato) => !mostrarGato);
  }

  ngAfterViewInit(): void {
    const video = this.videoFundo?.nativeElement;
    const figura = this.figura?.nativeElement;
    if (!video || !figura) {
      return;
    }

    // Recalcula a grade sempre que a área da hero muda de tamanho.
    this.observadorTamanho = new ResizeObserver(() => this.atualizarLayout(figura));
    this.observadorTamanho.observe(figura);
    this.atualizarLayout(figura);

    // O atributo `muted` do template nem sempre vira propriedade, e sem ela o autoplay é bloqueado.
    video.muted = true;

    // Só toca e desenha enquanto o mosaico está visível.
    this.observadorVisibilidade = new IntersectionObserver(([entrada]) => {
      const visivel = !!entrada?.isIntersecting;
      this.pausado.set(!visivel);
      if (visivel) {
        video.play().catch(() => undefined);
        this.iniciarDesenho();
      } else {
        video.pause();
        this.pararDesenho();
      }
    });
    this.observadorVisibilidade.observe(figura);
  }

  ngOnDestroy(): void {
    this.observadorTamanho?.disconnect();
    this.observadorVisibilidade?.disconnect();
    this.pararDesenho();
  }

  private atualizarLayout(figura: HTMLElement): void {
    const largura = figura.clientWidth;
    const altura = figura.clientHeight;
    if (!largura || !altura) {
      return;
    }
    this.layout.set(calcularLayout(largura, altura, this.layout().cartoes));
    // Os canvases novos nascem vazios: desenha o quadro atual assim que o template atualizar,
    // sem esperar o próximo quadro do vídeo.
    requestAnimationFrame(() => this.desenharPecas());
  }

  // Redesenha só quando o vídeo apresenta um quadro novo (requestVideoFrameCallback).
  // Um vídeo de 30 fps passa a custar 30 desenhos por segundo, e não 60+ como no
  // requestAnimationFrame. Navegadores sem suporte usam requestAnimationFrame.
  private iniciarDesenho(): void {
    const video = this.videoFundo?.nativeElement;
    if (!video || this.quadroAnimacao || this.quadroVideo) {
      return;
    }

    if (typeof video.requestVideoFrameCallback === 'function') {
      const desenharQuadro = () => {
        this.desenharPecas();
        this.quadroVideo = video.requestVideoFrameCallback(desenharQuadro);
      };
      this.quadroVideo = video.requestVideoFrameCallback(desenharQuadro);
      return;
    }

    const desenhar = () => {
      this.desenharPecas();
      this.quadroAnimacao = requestAnimationFrame(desenhar);
    };
    this.quadroAnimacao = requestAnimationFrame(desenhar);
  }

  private pararDesenho(): void {
    if (this.quadroVideo) {
      this.videoFundo?.nativeElement.cancelVideoFrameCallback(this.quadroVideo);
      this.quadroVideo = 0;
    }
    cancelAnimationFrame(this.quadroAnimacao);
    this.quadroAnimacao = 0;
  }

  // Desenha em cada canvas a parte do vídeo que fica atrás da peça, como se o vídeo
  // cobrisse o mosaico inteiro com `object-fit: cover`.
  private desenharPecas(): void {
    const video = this.videoFundo?.nativeElement;
    const figura = this.figura?.nativeElement;
    const quadros = this.quadrosPecas?.toArray();
    if (!video || !figura || !quadros || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      return;
    }

    const larguraFigura = figura.clientWidth;
    const alturaFigura = figura.clientHeight;
    const larguraVideo = video.videoWidth;
    const alturaVideo = video.videoHeight;
    if (!larguraFigura || !alturaFigura || !larguraVideo || !alturaVideo) {
      return;
    }

    const { larguraPeca, alturaPeca, cartoes } = this.layout();
    const escala = Math.max(larguraFigura / larguraVideo, alturaFigura / alturaVideo);
    const sobraX = (larguraFigura - larguraVideo * escala) / 2;
    const sobraY = (alturaFigura - alturaVideo * escala) / 2;
    // Resolução 1:1 com o CSS: o vídeo já é esticado para cobrir a tela, então dobrar os
    // pixels em telas retina não acrescenta detalhe e quadruplica o custo de desenho.
    const larguraCanvas = Math.round(larguraPeca);
    const alturaCanvas = Math.round(alturaPeca);

    quadros.forEach(({ nativeElement: canvas }, indice) => {
      const cartao = cartoes[indice];
      const contexto = canvas.getContext('2d', { alpha: false });
      if (!cartao || !contexto) {
        return;
      }

      if (canvas.width !== larguraCanvas || canvas.height !== alturaCanvas) {
        canvas.width = larguraCanvas;
        canvas.height = alturaCanvas;
      }

      const esquerdaPeca = cartao.x - larguraPeca / 2;
      const topoPeca = cartao.y - alturaPeca / 2;

      contexto.drawImage(
        video,
        (esquerdaPeca - sobraX) / escala,
        (topoPeca - sobraY) / escala,
        larguraPeca / escala,
        alturaPeca / escala,
        0,
        0,
        larguraCanvas,
        alturaCanvas,
      );
    });
  }
}
