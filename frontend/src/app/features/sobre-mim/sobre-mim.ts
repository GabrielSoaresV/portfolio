import { Component, OnDestroy, ChangeDetectorRef, ViewChild, ElementRef } from '@angular/core';
import { Avatar, type Gesto } from '../../shared/avatar/avatar';
import { type FalaRoteiro, RoteiroAvatarService } from '../../core/services/roteiro-avatar.service';

interface CarouselItem {
  image: string;
  descricao: string;
}

interface AboutCategory {
  id: string;
  label: string;
  icon: string;
  title: string;
  paragraphs: string[];
}

@Component({
  standalone: false,
  selector: 'app-sobre-mim',
  templateUrl: './sobre-mim.html',
  styleUrl: './sobre-mim.css',
})
export class SobreMim implements OnDestroy {
  currentSlide = 0;
  private touchStartX = 0;
  private touchStartY = 0;
  expandido = false;
  selectedCategory = 'profissional';

  readonly categories: AboutCategory[] = [
    {
      id: 'profissional', label: 'Profissional', icon: '</>',
      title: 'Engenharia de Software Orientada a Resultados',
      paragraphs: [
        'Sou desenvolvedor de software com foco em Backend, especializado nos ecossistemas Java e C#. Atuo na CGDF e também no desenvolvimento voluntário de sistemas para organizações sem fins lucrativos.',
        'Tenho conhecimentos em arquitetura de software, padrões de projeto, APIs REST, metodologias ágeis e boas práticas de engenharia. Também utilizo Angular para desenvolvimento de interfaces quando necessário.',
        'Busco construir aplicações robustas, escaláveis e de fácil manutenção, aplicando princípios de arquitetura moderna para resolver problemas reais.'
      ]
    },
    {
      id: 'trajetoria', label: 'Trajetória', icon: '◷',
      title: 'Uma curiosidade que virou profissão.',
      paragraphs: ['Minha curiosidade por tecnologia começou ainda na infância, explorando eletrônicos e tentando entender como as coisas funcionavam.', 'Com o tempo, esse interesse genuíno evoluiu para a paixão por programação e desenvolvimento de software.', 'O que começou como curiosidade se tornou uma trajetória de aprendizado contínuo e desenvolvimento profissional.']
    },
    {
      id: 'formacao', label: 'Formação', icon: '▣',
      title: 'Aprendizado contínuo.',
      paragraphs: ['Atualmente, curso Análise e Desenvolvimento de Sistemas (ADS) e Engenharia de Software.', 'Minha formação acadêmica complementa minha experiência prática, permitindo aprofundar conhecimentos em engenharia de software, arquitetura de sistemas e desenvolvimento Backend.']
    },
    {
      id: 'estudos', label: 'Estudos', icon: '⌘',
      title: 'Sempre explorando novas possibilidades.',
      paragraphs: ['Tenho direcionado meus estudos ao desenvolvimento Backend, arquiteturas de software e metodologias que tornam aplicações mais eficientes e sustentáveis.', 'Também tenho interesse em integrações com Inteligência Artificial e novas tecnologias que ampliem as possibilidades de desenvolvimento de software.', 'Meu objetivo é dominar soluções modernas sem deixar de lado os fundamentos da engenharia de software.']
    },
    {
      id: 'proposito', label: 'Propósito', icon: '◎',
      title: 'Tecnologia para resolver problemas reais.',
      paragraphs: ['Mais do que dominar ferramentas, meu propósito é desenvolver soluções que resolvam problemas reais de negócios.', 'Acredito que um bom software deve simplificar processos, automatizar tarefas repetitivas e permitir que as pessoas foquem no que realmente importa.', 'Meu objetivo é evoluir continuamente, conquistar certificações reconhecidas internacionalmente e construir uma carreira em grandes empresas globais de tecnologia, contribuindo para projetos de alta complexidade e impacto.']
    }
  ];

  get activeCategory(): AboutCategory {
    return this.categories.find(category => category.id === this.selectedCategory) ?? this.categories[0];
  }

  constructor(
    private cdr: ChangeDetectorRef,
    private roteiroService: RoteiroAvatarService,
  ) {}

  /** O avatar que apresenta a seção (narra o roteiro durante o tour). */
  @ViewChild(Avatar) private avatar?: Avatar;

  /** 'sobre' mostra o texto com as categorias; 'galeria' mostra o carrossel de fotos. */
  fase: 'sobre' | 'galeria' = 'sobre';
  /** true durante o fade-out entre uma fase e outra. */
  trocandoFase = false;
  /** true enquanto o avatar está apresentando a seção. */
  tourAtivo = false;
  /** true se o roteiro não pôde ser carregado. */
  erroTour = false;
  /** true quando a pessoa pausou o tour para ler com calma. */
  tourPausado = false;
  /**
   * O que o avatar está falando agora, para destacar no lado esquerdo:
   * o título (abertura), a seção inteira (aba + título, texto todo à mostra),
   * um parágrafo da seção ou o botão "Ver minhas fotos" (transição).
   */
  destaque: 'titulo' | 'secao' | 'paragrafo' | 'ver-fotos' | null = null;
  /** Índice do parágrafo destacado quando destaque === 'paragrafo'. */
  paragrafoFalado = -1;

  @ViewChild('conteudoCategoria') private conteudoCategoria?: ElementRef<HTMLElement>;

  /** Duração (ms) do fade-out da troca de fase (igual ao CSS). */
  private readonly tempoTransicao = 400;
  private transicaoId?: number;
  private fimTransicao?: () => void;
  /** Muda a cada tour iniciado/parado; um tour antigo para quando o número não bate mais. */
  private execucaoTour = 0;
  /** Libera o tour quando a pessoa clica em "Continuar". */
  private liberarPausa?: () => void;

  /** Enquanto true, o texto que não está sendo falado fica apagado. */
  get esmaecerTexto(): boolean {
    return this.tourAtivo && !this.tourPausado && (this.destaque === 'titulo' || this.destaque === 'paragrafo' || this.destaque === 'ver-fotos');
  }

  ngOnDestroy(): void {
    this.execucaoTour++;
    this.liberarPausa?.();
    if (this.transicaoId !== undefined) clearTimeout(this.transicaoId);
    this.fimTransicao?.();
  }

  /** Botão "Iniciar tour" / "Parar tour". */
  alternarTour(): void {
    if (this.tourAtivo) {
      this.pararTour();
    } else {
      // Ainda dentro do clique: libera o áudio no navegador antes de carregar o roteiro.
      this.avatar?.prepararAudio();
      void this.iniciarTour();
    }
  }

  /**
   * Botão "Pausar" / "Continuar". Pausar cala o avatar na hora; ao continuar,
   * ele repete a fala interrompida e segue o roteiro.
   */
  alternarPausa(): void {
    if (!this.tourAtivo) return;
    if (this.tourPausado) {
      this.tourPausado = false;
      this.avatar?.prepararAudio(); // garante o áudio liberado depois de um tempo parado
      this.liberarPausa?.();
      this.liberarPausa = undefined;
    } else {
      this.tourPausado = true;
      this.avatar?.encerrarNarracao();
    }
    this.cdr.detectChanges();
  }

  private aguardarContinuar(): Promise<void> {
    if (!this.tourPausado) return Promise.resolve();
    return new Promise(resolve => (this.liberarPausa = resolve));
  }

  /**
   * O avatar apresenta a seção: abertura, cada categoria (o texto da esquerda acompanha
   * a fala), a galeria foto a foto e o encerramento. Cada passo espera a fala terminar.
   */
  private async iniciarTour(): Promise<void> {
    const execucao = ++this.execucaoTour;
    const ativo = () => execucao === this.execucaoTour;
    this.tourAtivo = true;
    this.erroTour = false;
    this.cdr.detectChanges();

    try {
      const roteiro = await this.roteiroService.carregar();
      if (!ativo()) return;

      if (this.fase !== 'sobre') await this.trocarFase('sobre');
      if (!ativo()) return;
      this.mostrarCategoria(this.categories[0].id);

      // Abertura: destaca "Prazer, eu sou Gabriel".
      this.destacar('titulo');
      await this.narrar(roteiro.etapas['abertura'], ativo, 'acenar');

      // Em cada seção: fala com [n] destaca aquele parágrafo; sem [n], destaca a seção toda.
      for (const categoria of this.categories) {
        if (!ativo()) return;
        this.mostrarCategoria(categoria.id);
        const total = categoria.paragraphs.length;
        await this.narrar(roteiro.etapas[categoria.id], ativo, 'concordar', fala =>
          fala.paragrafo === undefined
            ? this.destacarSecao()
            : this.destacarParagrafo(Math.min(fala.paragrafo, total - 1)),
        );
      }

      // Transição: destaca o botão "Ver minhas fotos" e então troca para a galeria.
      this.destacar('ver-fotos');
      await this.narrar(roteiro.etapas['transicao-galeria'], ativo, 'comemorar');
      if (!ativo()) return;
      this.destacar(null);
      await this.trocarFase('galeria');

      for (let i = 0; i < this.carouselItems.length; i++) {
        if (!ativo()) return;
        this.currentSlide = i;
        this.cdr.detectChanges();
        await this.narrar(roteiro.fotos[this.nomeDaFoto(this.carouselItems[i])], ativo, 'inclinar');
      }

      await this.narrar(roteiro.etapas['encerramento'], ativo, 'acenar');
    } catch (erro) {
      console.error('Não foi possível carregar o roteiro do avatar', erro);
      if (ativo()) this.erroTour = true;
    } finally {
      if (ativo()) {
        this.tourAtivo = false;
        this.tourPausado = false;
        this.destaque = null;
        this.avatar?.encerrarNarracao();
        this.cdr.detectChanges();
      }
    }
  }

  /** Encerra o tour (botão "Parar tour" ou quando a pessoa mexe na seção). */
  private pararTour(): void {
    if (!this.tourAtivo) return;
    this.execucaoTour++;
    this.tourAtivo = false;
    this.tourPausado = false;
    this.liberarPausa?.(); // solta o tour se estava esperando o "Continuar"; ele vê que acabou e sai
    this.liberarPausa = undefined;
    this.destaque = null;
    this.avatar?.encerrarNarracao();
    this.cdr.detectChanges();
  }

  /**
   * O avatar fala cada trecho em sequência; o primeiro trecho vem com um gesto.
   * antesDeFalar roda logo antes de cada fala (usado para sincronizar o lado esquerdo).
   */
  private async narrar(
    falas: FalaRoteiro[] | undefined,
    ativo: () => boolean,
    gesto?: Gesto,
    antesDeFalar?: (fala: FalaRoteiro, indice: number) => void,
  ): Promise<void> {
    if (!falas?.length || !this.avatar) return;
    for (let i = 0; i < falas.length; ) {
      await this.aguardarContinuar();
      if (!ativo()) return;
      antesDeFalar?.(falas[i], i);
      await this.avatar.narrar(falas[i].texto, i === 0 ? gesto : undefined, falas[i].audio);
      // Se a fala foi cortada pela pausa, ela é repetida quando a pessoa continuar.
      if (!this.tourPausado) i++;
    }
  }

  private mostrarCategoria(id: string): void {
    this.selectedCategory = id;
    this.paragrafoFalado = -1;
    this.cdr.detectChanges();
    this.conteudoCategoria?.nativeElement.scrollTo({ top: 0 });
  }

  private destacar(destaque: 'titulo' | 'ver-fotos' | null): void {
    this.destaque = destaque;
    this.paragrafoFalado = -1;
    this.cdr.detectChanges();
  }

  /** A fala é sobre a seção toda: destaca a aba e o título e volta o texto para o começo. */
  private destacarSecao(): void {
    this.destaque = 'secao';
    this.paragrafoFalado = -1;
    this.cdr.detectChanges();
    this.conteudoCategoria?.nativeElement.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /** Destaca o parágrafo que o avatar está comentando e rola a caixa de texto até ele. */
  private destacarParagrafo(indice: number): void {
    this.destaque = 'paragrafo';
    this.paragrafoFalado = indice;
    this.cdr.detectChanges();

    const caixa = this.conteudoCategoria?.nativeElement;
    const paragrafo = caixa?.querySelectorAll<HTMLElement>('p')[indice];
    if (caixa && paragrafo) {
      caixa.scrollTo({ top: Math.max(0, paragrafo.offsetTop - 8), behavior: 'smooth' });
    }
  }

  /** 'img-sobre-mim-carrossel/foto_1.png' → 'foto_1' (chave da foto no roteiro). */
  private nomeDaFoto(item: CarouselItem): string {
    return (item.image.split('/').pop() ?? '').replace(/\.[^.]+$/, '');
  }

  /** Faz o fade-out e troca de fase. Resolve quando a nova fase já está na tela. */
  private trocarFase(novaFase: 'sobre' | 'galeria'): Promise<void> {
    if (this.trocandoFase) return Promise.resolve();

    this.trocandoFase = true;
    this.cdr.detectChanges();

    return new Promise<void>(resolve => {
      this.fimTransicao = resolve;
      this.transicaoId = window.setTimeout(() => {
        this.transicaoId = undefined;
        this.fimTransicao = undefined;
        this.fase = novaFase;
        if (novaFase === 'galeria') {
          this.currentSlide = 0;
        } else {
          this.selectedCategory = this.categories[0].id;
        }
        this.trocandoFase = false;
        this.cdr.detectChanges();
        resolve();
      }, this.tempoTransicao);
    });
  }

  irParaGaleria(): void {
    this.pararTour();
    void this.trocarFase('galeria');
  }

  voltarAoSobre(): void {
    this.pararTour();
    void this.trocarFase('sobre');
  }

  /** Quando a pessoa mexe nas categorias ou no carrossel, o tour para e ela assume o controle. */
  private interagiu(): void {
    this.pararTour();
  }

  carouselItems: CarouselItem[] = [
    {
      image: 'img-sobre-mim-carrossel/foto_1.png',
      descricao: ''
    },
    {
      image: 'img-sobre-mim-carrossel/foto_2.png',
      descricao: ''
    },
    {
      image: 'img-sobre-mim-carrossel/foto_3.png',
      descricao: ''
    },
    {
      image: 'img-sobre-mim-carrossel/foto_4.png',
      descricao: ''
    },
    {
      image: 'img-sobre-mim-carrossel/foto_5.png',
      descricao: ''
    },
  ];

  nextSlide(): void {
    this.currentSlide = (this.currentSlide + 1) % this.carouselItems.length;
    this.interagiu();
  }

  prevSlide(): void {
    this.currentSlide = this.currentSlide === 0 ? this.carouselItems.length - 1 : this.currentSlide - 1;
    this.interagiu();
  }

  goToSlide(index: number): void {
    this.currentSlide = index;
    this.interagiu();
  }

  selectCategory(categoryId: string): void {
    this.selectedCategory = categoryId;
    this.interagiu();
  }

  onCategoryKeydown(event: KeyboardEvent, index: number): void {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const nextIndex = (index + (event.key === 'ArrowRight' ? 1 : -1) + this.categories.length) % this.categories.length;
    const category = this.categories[nextIndex];
    this.selectCategory(category.id);
    (event.currentTarget as HTMLElement).parentElement?.querySelectorAll<HTMLElement>('[role="tab"]')[nextIndex]?.focus();
  }

  toggle(): void {
    this.expandido = !this.expandido;
  }

  onTouchStart(event: TouchEvent): void {
    if (!this.isMobileViewport() || event.touches.length !== 1) return;

    this.touchStartX = event.touches[0].clientX;
    this.touchStartY = event.touches[0].clientY;
  }

  onTouchEnd(event: TouchEvent): void {
    if (!this.isMobileViewport() || !event.changedTouches.length) return;

    const distanceX = event.changedTouches[0].clientX - this.touchStartX;
    const distanceY = event.changedTouches[0].clientY - this.touchStartY;
    const minimumSwipeDistance = 45;

    if (Math.abs(distanceX) >= minimumSwipeDistance && Math.abs(distanceX) > Math.abs(distanceY)) {
      distanceX < 0 ? this.nextSlide() : this.prevSlide();
    }
  }

  private isMobileViewport(): boolean {
    return window.matchMedia('(max-width: 768px)').matches;
  }
}
