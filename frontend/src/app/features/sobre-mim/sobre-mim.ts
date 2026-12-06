import { Component, OnInit, OnDestroy, ChangeDetectorRef } from '@angular/core';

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
export class SobreMim implements OnInit, OnDestroy {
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

  constructor(private cdr: ChangeDetectorRef) {}

  private intervalId?: number;

  ngOnInit(): void {
    this.startCarousel();
  }

  ngOnDestroy(): void {
    this.stopCarousel();
  }

  private startCarousel(): void {
    this.stopCarousel();

    this.intervalId = window.setInterval(() => {
      this.nextSlide();
      this.cdr.detectChanges();
    }, 6000);
  }

  private stopCarousel(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = undefined;
    }
  }

  pauseCarousel(): void {
    this.stopCarousel();
  }

  resumeCarousel(): void {
    this.startCarousel();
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
  }

  prevSlide(): void {
    this.currentSlide = this.currentSlide === 0 ? this.carouselItems.length - 1 : this.currentSlide - 1;
  }

  goToSlide(index: number): void {
    this.currentSlide = index;
  }

  selectCategory(categoryId: string): void {
    this.selectedCategory = categoryId;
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
    this.pauseCarousel();
  }

  onTouchEnd(event: TouchEvent): void {
    if (!this.isMobileViewport() || !event.changedTouches.length) return;

    const distanceX = event.changedTouches[0].clientX - this.touchStartX;
    const distanceY = event.changedTouches[0].clientY - this.touchStartY;
    const minimumSwipeDistance = 45;

    if (Math.abs(distanceX) >= minimumSwipeDistance && Math.abs(distanceX) > Math.abs(distanceY)) {
      distanceX < 0 ? this.nextSlide() : this.prevSlide();
    }

    this.resumeCarousel();
  }

  onTouchCancel(): void {
    if (this.isMobileViewport()) this.resumeCarousel();
  }

  private isMobileViewport(): boolean {
    return window.matchMedia('(max-width: 768px)').matches;
  }
}
