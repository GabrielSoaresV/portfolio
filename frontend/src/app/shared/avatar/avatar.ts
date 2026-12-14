import {
  Component,
  DestroyRef,
  type ElementRef,
  afterNextRender,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  type VRM,
  type VRMExpressionPresetName,
  type VRMHumanBoneName,
  VRMLoaderPlugin,
  VRMUtils,
} from '@pixiv/three-vrm';

/** Gestos feitos com os ossos do modelo. */
export type Gesto = 'acenar' | 'comemorar' | 'inclinar' | 'concordar' | 'piscadinha';

/** Visemas (formas da boca) do VRM, usados na fala. */
type Visema = 'aa' | 'ih' | 'ou' | 'ee' | 'oh';

const DURACAO_GESTO: Record<Gesto, number> = {
  acenar: 2.6,
  comemorar: 2.2,
  inclinar: 2.0,
  concordar: 1.6,
  piscadinha: 1.4,
};

/** Gestos sorteados ao clicar e os que ele faz sozinho quando está à toa. */
const GESTOS_CLIQUE: Gesto[] = ['acenar', 'comemorar', 'inclinar', 'concordar', 'piscadinha'];
const GESTOS_OCIOSOS: Gesto[] = ['inclinar', 'concordar', 'piscadinha'];

const VISEMAS: Visema[] = ['aa', 'ih', 'ou', 'ee', 'oh'];
const VOGAL_PARA_VISEMA: Record<string, Visema> = { a: 'aa', e: 'ee', i: 'ih', o: 'oh', u: 'ou' };

/** Segundos por letra na animação da boca. */
const TEMPO_POR_LETRA = 0.075;
/** Segundos sem mexer o mouse até ele ficar sonolento. */
const TEMPO_ATE_SONO = 15;

/**
 * Avatar 3D (VRM) que:
 *  - segue o mouse com a cabeça
 *  - respira, pisca, abana o rabo e fica sonolento se ninguém mexer o mouse
 *  - acena ao carregar e faz gestos (acenar, comemorar, inclinar a cabeça,
 *    concordar, piscadinha), sozinho de vez em quando ou ao ser clicado
 *  - mostra um balão de fala e mexe a boca com os visemas do modelo
 *  - ao clicar, fala em voz alta (Web Speech API, pt-BR)
 *
 * Uso: <app-avatar modelUrl="/gato-vinyl.vrm"></app-avatar>
 * O arquivo .vrm fica em public/. Se ele não carregar, o componente se esconde.
 * Expressões e ossos que o modelo não tiver são simplesmente ignorados.
 */
@Component({
  standalone: false,
  selector: 'app-avatar',
  templateUrl: './avatar.html',
  styleUrl: './avatar.css',
  host: { '[class.avatar-3d--erro]': 'erro()' },
})
export class Avatar {
  /** Caminho do modelo .vrm (relativo a public/). */
  readonly modelUrl = input('/gato-vinyl.vrm');

  /** Frases que ele diz ao carregar e ao ser clicado. */
  readonly frases = input<string[]>([
    'Olá! Tudo bem? 👋',
    'Oii! Seja bem-vindo ao meu portfólio!',
    'E aí, tudo certo? Fica à vontade!',
  ]);

  readonly fala = signal<string | null>(null);
  readonly carregando = signal(true);
  readonly erro = signal(false);

  private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly destroyRef = inject(DestroyRef);

  // three.js
  private renderer?: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
  private readonly timer = new THREE.Timer();
  private vrm?: VRM;
  private readonly alvoOlhar = new THREE.Object3D();
  private alturaCabeca = 1.4;
  private quadrilY0 = 0;
  private destruido = false;
  private visivel = true;

  // estado da animação
  private mouseX = 0;
  private mouseY = 0;
  private suaveX = 0;
  private suaveY = 0;
  private ultimoMovimento = 0;
  private proximaPiscada = 2;
  private piscadaInicio = -1;
  private timerBalao?: ReturnType<typeof setTimeout>;

  // gestos
  private gesto: Gesto | null = null;
  private gestoInicio = 0;
  private proximoGestoOcioso = 10;

  // fala (texto sem acentos, para escolher os visemas)
  private falaTexto = '';
  private falaInicio = 0;
  private falandoAte = 0;

  // narração do tour (ver narrar())
  private narrando = false;
  private fimNarracao?: () => void;

  // áudio pré-gerado do roteiro e análise de volume para a boca
  private audio?: HTMLAudioElement;
  private contextoAudio?: AudioContext;
  private analisador?: AnalyserNode;
  private fonteAudio?: MediaElementAudioSourceNode;
  private amostrasVolume?: Uint8Array<ArrayBuffer>;

  // expressões suavizadas
  private readonly expressoes: Partial<Record<VRMExpressionPresetName, number>> = {};

  constructor() {
    // Só roda no navegador e depois que o canvas existe.
    afterNextRender(() => void this.iniciar());
  }

  /** Mostra o balão, faz um gesto e (se veioDeClique) fala em voz alta. */
  cumprimentar(veioDeClique = false): void {
    // Durante o tour o avatar está narrando o roteiro: clique não interrompe.
    if (!this.vrm || this.narrando) return;
    const lista = this.frases();
    if (!lista.length) return;
    const texto = sortear(lista);

    this.mostrarFala(texto, veioDeClique ? sortear(GESTOS_CLIQUE) : 'acenar');

    clearTimeout(this.timerBalao);
    this.timerBalao = setTimeout(() => this.fala.set(null), 4500);

    // O navegador só permite áudio depois de uma interação do usuário.
    if (veioDeClique && 'speechSynthesis' in window) {
      speechSynthesis.cancel();
      const voz = this.criarVoz(texto);
      voz.onend = () => (this.falandoAte = 0);
      speechSynthesis.speak(voz);
    }
  }

  /**
   * Prepara o áudio do tour. Chame dentro do clique que inicia o tour: o navegador só libera
   * o AudioContext (usado para mexer a boca pelo volume da voz) a partir de uma interação.
   */
  prepararAudio(): void {
    try {
      this.contextoAudio ??= new AudioContext();
      if (this.contextoAudio.state === 'suspended') void this.contextoAudio.resume();
      if (!this.analisador) {
        this.analisador = this.contextoAudio.createAnalyser();
        this.analisador.fftSize = 512;
        this.analisador.connect(this.contextoAudio.destination);
        this.amostrasVolume = new Uint8Array(this.analisador.fftSize);
      }
    } catch {
      // Sem Web Audio: o áudio toca normalmente e a boca usa a estimativa pelo texto.
    }
  }

  /**
   * Narra um trecho do roteiro: mostra o balão, faz um gesto, mexe a boca e fala.
   * Com audioUrl, toca o .mp3 pré-gerado (voz neural); sem ele, ou se o arquivo falhar,
   * usa a melhor voz pt-BR do navegador.
   * A Promise resolve quando a fala termina ou é interrompida (outra narrar() ou encerrarNarracao()).
   * Deve ser chamada a partir de um clique (ou depois de um), senão o navegador bloqueia o áudio.
   */
  narrar(texto: string, gesto?: Gesto, audioUrl?: string): Promise<void> {
    this.fimNarracao?.(); // termina a fala anterior, se houver
    this.pararSom();
    clearTimeout(this.timerBalao);
    this.narrando = true;
    this.mostrarFala(texto, gesto);

    // Sem voz nenhuma, o balão fica o tempo estimado de leitura.
    const estimativaMs = Math.max(2500, texto.length * 70);

    return new Promise<void>((resolve) => {
      let seguranca: ReturnType<typeof setTimeout> | undefined;
      const terminar = () => {
        if (this.fimNarracao !== terminar) return resolve(); // já foi substituída por outra fala
        this.fimNarracao = undefined;
        clearTimeout(seguranca);
        this.pararSom();
        this.falandoAte = 0;
        resolve();
      };
      this.fimNarracao = terminar;

      const usarVozDoNavegador = () => {
        if (this.fimNarracao !== terminar) return;
        clearTimeout(seguranca);
        if (!('speechSynthesis' in window)) {
          seguranca = setTimeout(terminar, estimativaMs);
          return;
        }
        // Margem de segurança: alguns navegadores às vezes não disparam o onend.
        seguranca = setTimeout(terminar, estimativaMs * 2 + 4000);
        const voz = this.criarVoz(texto);
        voz.onend = terminar;
        voz.onerror = terminar;
        speechSynthesis.speak(voz);
      };

      if (audioUrl) {
        // Margem maior: inclui o download do arquivo.
        seguranca = setTimeout(terminar, estimativaMs * 2 + 8000);
        this.tocarAudio(audioUrl, terminar, usarVozDoNavegador);
      } else {
        usarVozDoNavegador();
      }
    });
  }

  /** Para a narração do tour, cala a voz e esconde o balão. */
  encerrarNarracao(): void {
    this.narrando = false;
    this.fimNarracao?.();
    this.pararSom();
    clearTimeout(this.timerBalao);
    this.falandoAte = 0;
    this.fala.set(null);
  }

  /** Toca o .mp3 da fala. A boca acompanha o progresso e o volume do áudio. */
  private tocarAudio(url: string, aoTerminar: () => void, aoFalhar: () => void): void {
    const audio = new Audio(url);
    this.audio = audio;
    this.falandoAte = 0; // a boca só mexe quando o som começar

    const falhou = () => {
      if (this.audio !== audio) return; // já foi trocado/parado
      this.pararSom();
      aoFalhar();
    };
    audio.onended = aoTerminar;
    audio.onerror = falhou;
    audio.onplaying = () => {
      this.falaInicio = this.timer.getElapsed();
      this.falandoAte = this.falaInicio + 60; // até o onended
    };

    // Liga o áudio ao analisador (para o volume) só se o AudioContext já estiver tocando;
    // senão o som sairia mudo.
    if (this.contextoAudio?.state === 'running' && this.analisador) {
      try {
        this.fonteAudio = this.contextoAudio.createMediaElementSource(audio);
        this.fonteAudio.connect(this.analisador);
      } catch {
        this.fonteAudio = undefined;
      }
    }

    audio.play().catch(falhou);
  }

  /** Para o .mp3 e a voz do navegador que estiverem tocando. */
  private pararSom(): void {
    if (this.audio) {
      const audio = this.audio;
      this.audio = undefined;
      audio.onended = audio.onerror = audio.onplaying = null;
      audio.pause();
    }
    this.fonteAudio?.disconnect();
    this.fonteAudio = undefined;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }

  /** Volume atual da voz (0..1), ou null se o áudio não passa pelo analisador. */
  private volumeDaVoz(): number | null {
    if (!this.audio || !this.fonteAudio || !this.analisador || !this.amostrasVolume) return null;
    this.analisador.getByteTimeDomainData(this.amostrasVolume);
    let soma = 0;
    for (const amostra of this.amostrasVolume) {
      const v = (amostra - 128) / 128;
      soma += v * v;
    }
    const rms = Math.sqrt(soma / this.amostrasVolume.length);
    return THREE.MathUtils.clamp((rms - 0.02) * 7, 0, 1);
  }

  /** Mostra o texto no balão, faz o gesto e começa a mexer a boca (estimativa pelo tamanho do texto). */
  private mostrarFala(texto: string, gesto?: Gesto): void {
    const agora = this.timer.getElapsed();
    this.ultimoMovimento = agora; // acorda se estiver sonolento
    if (gesto && this.vrm) this.iniciarGesto(gesto, agora);

    this.fala.set(texto);
    this.falaTexto = texto
      .normalize('NFD')
      .replace(/[^a-zA-Z\s]/g, '')
      .toLowerCase();
    this.falaInicio = agora;
    this.falandoAte = agora + Math.max(1.2, this.falaTexto.length * TEMPO_POR_LETRA);
  }

  /** Cria a fala em pt-BR com a voz do navegador. Enquanto a voz toca, a boca continua mexendo. */
  private criarVoz(texto: string): SpeechSynthesisUtterance {
    const voz = new SpeechSynthesisUtterance(texto.replace(/[^\p{L}\p{N}\s!?.,]/gu, ''));
    voz.lang = 'pt-BR';
    voz.rate = 1.05;
    const melhor = this.melhorVozDoNavegador();
    if (melhor) voz.voice = melhor;
    voz.onstart = () => {
      this.falaInicio = this.timer.getElapsed();
      this.falandoAte = this.falaInicio + 30;
    };
    return voz;
  }

  /**
   * A voz pt-BR mais natural que o navegador tiver: o Antonio (mesma voz dos .mp3),
   * depois vozes neurais/online (Edge: "Natural"), depois a do Google (Chrome).
   */
  private melhorVozDoNavegador(): SpeechSynthesisVoice | undefined {
    const nota = (v: SpeechSynthesisVoice) =>
      (/antonio/i.test(v.name) ? 4 : 0) + (/natural|online|neural/i.test(v.name) ? 2 : 0) + (/google/i.test(v.name) ? 1 : 0);
    return speechSynthesis
      .getVoices()
      .filter((v) => v.lang.replace('_', '-').toLowerCase().startsWith('pt-br'))
      .sort((a, b) => nota(b) - nota(a))[0];
  }

  private async iniciar(): Promise<void> {
    const canvas = this.canvasRef().nativeElement;

    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    } catch (e) {
      // Sem WebGL: esconde o avatar.
      console.error('WebGL indisponível para o avatar', e);
      this.carregando.set(false);
      this.erro.set(true);
      return;
    }
    const renderer = this.renderer;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.timer.connect(document);

    // Luz principal branca + um contraluz vermelho combinando com o tema
    const luz = new THREE.DirectionalLight(0xffffff, Math.PI);
    luz.position.set(1, 1.5, 2);
    const contraluz = new THREE.DirectionalLight(0xc8102e, 1.2);
    contraluz.position.set(-1.5, 1, -1);
    this.scene.add(luz, contraluz, new THREE.AmbientLight(0xffffff, 0.4), this.alvoOlhar);

    // Ajusta o tamanho do canvas ao container
    const ajustar = () => {
      const { clientWidth: w, clientHeight: h } = canvas;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      if (this.vrm) this.enquadrar(this.vrm);
    };
    const observadorTamanho = new ResizeObserver(ajustar);
    observadorTamanho.observe(canvas);
    ajustar();

    // Só anima enquanto o avatar está visível na tela.
    const observadorVisibilidade = new IntersectionObserver(([entrada]) => {
      this.visivel = !!entrada?.isIntersecting;
      this.atualizarLoop();
    });
    observadorVisibilidade.observe(canvas);

    // Posição do mouse relativa ao centro do avatar (-1..1)
    const aoMover = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height * 0.3; // altura aproximada do rosto
      this.mouseX = THREE.MathUtils.clamp(((e.clientX - cx) / window.innerWidth) * 2, -1, 1);
      this.mouseY = THREE.MathUtils.clamp(((e.clientY - cy) / window.innerHeight) * 2, -1, 1);
      this.ultimoMovimento = this.timer.getElapsed();
    };
    window.addEventListener('pointermove', aoMover, { passive: true });

    this.destroyRef.onDestroy(() => {
      this.destruido = true;
      window.removeEventListener('pointermove', aoMover);
      observadorTamanho.disconnect();
      observadorVisibilidade.disconnect();
      clearTimeout(this.timerBalao);
      this.fimNarracao?.(); // libera quem estiver esperando a narração terminar
      this.pararSom();
      void this.contextoAudio?.close();
      renderer.setAnimationLoop(null);
      this.timer.dispose();
      if (this.vrm) VRMUtils.deepDispose(this.vrm.scene);
      renderer.dispose();
    });

    // Carrega o modelo VRM
    try {
      const loader = new GLTFLoader();
      loader.register((parser) => new VRMLoaderPlugin(parser));
      const gltf = await loader.loadAsync(this.modelUrl());
      const vrm = gltf.userData['vrm'] as VRM | undefined;
      if (!vrm) throw new Error('O arquivo não é um modelo VRM.');

      // O componente pode ter sido destruído durante o download.
      if (this.destruido) {
        VRMUtils.deepDispose(vrm.scene);
        return;
      }

      VRMUtils.removeUnnecessaryVertices(gltf.scene);
      VRMUtils.combineSkeletons(gltf.scene);
      VRMUtils.rotateVRM0(vrm); // modelos VRM 0.x vêm virados de costas
      vrm.scene.traverse((o) => (o.frustumCulled = false));

      this.scene.add(vrm.scene);
      this.vrm = vrm;
      if (vrm.lookAt) vrm.lookAt.target = this.alvoOlhar;

      vrm.scene.updateMatrixWorld(true);
      const cabeca = vrm.humanoid.getRawBoneNode('head');
      if (cabeca) this.alturaCabeca = cabeca.getWorldPosition(new THREE.Vector3()).y;
      this.quadrilY0 = vrm.humanoid.getNormalizedBoneNode('hips')?.position.y ?? 0;

      // O rabo (spring bone) balança com uma "gravidade" lateral que vai e volta.
      vrm.springBoneManager?.joints.forEach((junta) => junta.settings.gravityDir.set(1, 0, 0));

      this.enquadrar(vrm);
      this.carregando.set(false);
      this.atualizarLoop();
      this.cumprimentar(false); // acena e mostra o balão (sem som)
    } catch (e) {
      if (this.destruido) return;
      console.error('Erro ao carregar o avatar', e);
      this.carregando.set(false);
      this.erro.set(true);
    }
  }

  /**
   * Posiciona a câmera para mostrar o modelo inteiro, seja qual for o tamanho dele,
   * deixando espaço no topo para o balão de fala.
   */
  private enquadrar(vrm: VRM): void {
    const caixa = new THREE.Box3().setFromObject(vrm.scene);
    if (caixa.isEmpty()) return;
    const tamanho = caixa.getSize(new THREE.Vector3());
    const centro = caixa.getCenter(new THREE.Vector3());

    // Centraliza no eixo do corpo (x = 0), não na caixa: um rabo ou acessório
    // de um lado só deixaria o personagem torto na tela.
    const largura = 2 * Math.max(Math.abs(caixa.min.x), Math.abs(caixa.max.x));
    const alturaVisivel = Math.max(tamanho.y, largura / this.camera.aspect) * 1.35;
    const distancia = alturaVisivel / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const alvoY = centro.y + tamanho.y * 0.12; // empurra o modelo para baixo, longe do balão

    this.camera.position.set(0, alvoY, caixa.max.z + distancia);
    this.camera.lookAt(0, alvoY, centro.z);
    this.camera.near = distancia / 20;
    this.camera.far = distancia * 20;
    this.camera.updateProjectionMatrix();
  }

  /** Liga o loop de animação só quando o modelo carregou e o avatar está na tela. */
  private atualizarLoop(): void {
    if (!this.renderer || this.destruido) return;
    if (this.vrm && this.visivel) {
      this.timer.reset(); // evita um salto de tempo ao voltar para a tela
      this.renderer.setAnimationLoop(() => this.quadro());
    } else {
      this.renderer.setAnimationLoop(null);
    }
  }

  private iniciarGesto(gesto: Gesto, agora: number): void {
    this.gesto = gesto;
    this.gestoInicio = agora;
    this.proximoGestoOcioso = agora + DURACAO_GESTO[gesto] + 8 + Math.random() * 6;
  }

  /** Peso (0..1) do gesto atual, com entrada e saída suaves. */
  private pesoGesto(gesto: Gesto, t: number): number {
    if (this.gesto !== gesto) return 0;
    const decorrido = t - this.gestoInicio;
    const restante = DURACAO_GESTO[gesto] - decorrido;
    return THREE.MathUtils.smoothstep(Math.min(decorrido, restante), 0, 0.3);
  }

  /** Chamado a cada frame. */
  private quadro(): void {
    const vrm = this.vrm;
    if (!vrm || !this.renderer) return;
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.1);
    const t = this.timer.getElapsed();
    const osso = (nome: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(nome);

    // --- Gestos: termina o atual e, se estiver à toa, puxa um novo de vez em quando ---
    if (this.gesto && t - this.gestoInicio > DURACAO_GESTO[this.gesto]) this.gesto = null;
    const falando = t < this.falandoAte;
    const sonolento = t - this.ultimoMovimento > TEMPO_ATE_SONO && !this.gesto && !falando;
    if (!this.gesto && !falando && !sonolento && t > this.proximoGestoOcioso) {
      this.iniciarGesto(sortear(GESTOS_OCIOSOS), t);
    }

    const acenar = this.pesoGesto('acenar', t);
    const comemorar = this.pesoGesto('comemorar', t);
    const inclinar = this.pesoGesto('inclinar', t);
    const concordar = this.pesoGesto('concordar', t);
    const piscadinha = this.pesoGesto('piscadinha', t);

    // --- Para onde olhar: mouse, ou olhar "à toa" se o mouse ficou parado ---
    let alvoX = this.mouseX;
    let alvoY = this.mouseY;
    if (t - this.ultimoMovimento > 4) {
      alvoX = Math.sin(t * 0.4) * 0.35;
      alvoY = Math.sin(t * 0.27) * 0.15;
    }
    const k = 1 - Math.exp(-dt * 6); // suavização independente do FPS
    this.suaveX += (alvoX - this.suaveX) * k;
    this.suaveY += (alvoY - this.suaveY) * k;
    const sono = this.suavizar('relaxed', sonolento ? 1 : 0, dt, 1.5);

    // Olhos (só faz efeito em modelos com olhos controlados por osso/expressão de olhar)
    this.alvoOlhar.position.set(this.suaveX * 0.9, this.alturaCabeca - this.suaveY * 0.6, 1.5);

    // Cabeça e pescoço (divide o giro entre os dois para ficar natural) + gestos de cabeça
    const giro = this.suaveX * 0.6;
    const incl =
      this.suaveY * 0.3 + sono * 0.25 + concordar * Math.sin((t - this.gestoInicio) * 11) * 0.18;
    const tombo = -this.suaveX * 0.05 + inclinar * 0.35 + piscadinha * 0.15 - comemorar * 0.1;
    const pescoco = osso('neck');
    const cabeca = osso('head');
    if (pescoco) pescoco.rotation.set(incl * 0.5, giro * 0.5, 0);
    if (cabeca) cabeca.rotation.set(incl * 0.5, giro * 0.5, tombo);

    // Corpo acompanha um pouco + respiração (mais lenta quando está com sono)
    const respira = Math.sin(t * (1.6 - sono * 0.6));
    const peito = osso('chest') ?? osso('spine');
    if (peito) peito.rotation.set(respira * 0.015 + sono * 0.05, this.suaveX * 0.12, 0);
    const ombroE = osso('leftShoulder');
    const ombroD = osso('rightShoulder');
    if (ombroE) ombroE.rotation.z = respira * 0.012;
    if (ombroD) ombroD.rotation.z = -respira * 0.012;

    // Pulinhos ao comemorar
    const quadril = osso('hips');
    if (quadril) quadril.position.y = this.quadrilY0 + comemorar * Math.abs(Math.sin(t * 9)) * 0.02;

    // --- Braços: repouso (tira da pose em T), aceno no direito, os dois para cima ao comemorar ---
    // Só um gesto roda por vez, então cada um soma o seu desvio em relação ao repouso.
    // O braço direito usa os mesmos ângulos do esquerdo, espelhados (sinal invertido).
    const repouso = 1.05 - respira * 0.02;
    const festa = 0.9 + Math.sin(t * 9) * 0.25;

    const bracoE = osso('leftUpperArm');
    const antebracoE = osso('leftLowerArm');
    if (bracoE) bracoE.rotation.z = -repouso + comemorar * (festa + repouso);
    if (antebracoE) antebracoE.rotation.z = -0.15 + comemorar * 0.45;

    const bracoD = osso('rightUpperArm');
    const antebracoD = osso('rightLowerArm');
    const maoD = osso('rightHand');
    if (bracoD) {
      bracoD.rotation.z = repouso + acenar * (-0.6 - repouso) + comemorar * (-festa - repouso);
    }
    if (antebracoD) {
      const aceno = -0.9 + Math.sin(t * 9) * 0.35;
      antebracoD.rotation.z = 0.15 + acenar * (aceno - 0.15) - comemorar * 0.45;
    }
    if (maoD) maoD.rotation.z = acenar * Math.sin(t * 9 + 0.6) * 0.2;

    // --- Rabo: abana devagar à toa, rápido quando está feliz ---
    const animado = Math.max(comemorar, acenar);
    const forcaRabo = THREE.MathUtils.lerp(0.5, 2.2, animado) * (1 - sono * 0.8);
    const ritmoRabo = THREE.MathUtils.lerp(1.6, 7, animado);
    vrm.springBoneManager?.joints.forEach(
      (junta) => (junta.settings.gravityPower = Math.sin(t * ritmoRabo) * forcaRabo),
    );

    // --- Expressões ---
    const exp = vrm.expressionManager;
    if (exp) {
      // Piscar de tempos em tempos
      if (t > this.proximaPiscada && this.piscadaInicio < 0) this.piscadaInicio = t;
      let piscar = 0;
      if (this.piscadaInicio >= 0) {
        const p = (t - this.piscadaInicio) / 0.16;
        piscar = p < 1 ? 1 - Math.abs(p * 2 - 1) : 0;
        if (p >= 1) {
          this.piscadaInicio = -1;
          this.proximaPiscada = t + 2 + Math.random() * 4;
        }
      }
      exp.setValue('blink', piscar);
      exp.setValue('blinkRight', piscadinha);

      // Feliz ao comemorar/acenar/falar. "happy" e "relaxed" bloqueiam o piscar,
      // então ficam em zero durante a piscadinha.
      const feliz = piscadinha > 0 ? 0 : Math.max(comemorar, acenar * 0.6, falando ? 0.35 : 0);
      exp.setValue('happy', this.suavizar('happy', feliz, dt, 8));
      exp.setValue('relaxed', piscadinha > 0 ? 0 : sono);

      // Boca: visema da vogal atual do texto; consoantes fecham um pouco a boca
      let visema: Visema | null = null;
      let abertura = 0;
      if (falando && this.falaTexto) {
        // Com o .mp3, a letra da vez segue o progresso real do áudio; sem ele, um ritmo fixo.
        const total = this.falaTexto.length;
        const duracao = this.audio?.duration;
        const indice =
          this.audio && duracao && Number.isFinite(duracao)
            ? Math.min(total - 1, Math.floor((this.audio.currentTime / duracao) * total))
            : Math.floor((t - this.falaInicio) / TEMPO_POR_LETRA) % total;
        const letra = this.falaTexto[indice];
        visema = VOGAL_PARA_VISEMA[letra] ?? null;
        abertura = visema ? 1 : letra === ' ' ? 0 : 0.25;
        visema ??= 'ih';
        // O volume real da voz abre/fecha a boca (pausas e respiração ficam com a boca fechada).
        const volume = this.volumeDaVoz();
        if (volume !== null) abertura = Math.max(abertura * volume, volume * 0.4);
      } else if (inclinar > 0) {
        visema = 'ou'; // "hm?"
        abertura = inclinar * 0.5;
      } else if (piscadinha > 0) {
        visema = 'ee'; // sorrisinho
        abertura = piscadinha * 0.4;
      }
      for (const v of VISEMAS) {
        exp.setValue(v, this.suavizar(v, v === visema ? abertura : 0, dt, 25));
      }
    }

    vrm.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  /** Aproxima o valor de uma expressão do alvo, zerando de vez quando fica muito pequeno. */
  private suavizar(nome: VRMExpressionPresetName, alvo: number, dt: number, velocidade: number): number {
    const atual = this.expressoes[nome] ?? 0;
    let novo = atual + (alvo - atual) * (1 - Math.exp(-dt * velocidade));
    if (alvo === 0 && novo < 0.01) novo = 0;
    this.expressoes[nome] = novo;
    return novo;
  }
}

function sortear<T>(lista: readonly T[]): T {
  return lista[Math.floor(Math.random() * lista.length)];
}
