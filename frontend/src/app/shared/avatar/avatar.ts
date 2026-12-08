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
import { type VRM, type VRMHumanBoneName, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';

/**
 * Avatar 3D (VRM) que:
 *  - segue o mouse com os olhos e a cabeça
 *  - respira, pisca e acena ao carregar
 *  - mostra um balão de fala e mexe a boca
 *  - ao clicar, fala em voz alta (Web Speech API, pt-BR)
 *
 * Uso: <app-avatar modelUrl="/avatar.vrm"></app-avatar>
 * O arquivo .vrm fica em public/. Se ele não carregar, o componente se esconde.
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
  readonly modelUrl = input('/avatar.vrm');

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
  private acenoAte = 0;
  private falandoAte = 0;
  private timerBalao?: ReturnType<typeof setTimeout>;

  constructor() {
    // Só roda no navegador e depois que o canvas existe.
    afterNextRender(() => void this.iniciar());
  }

  /** Mostra o balão, acena e (se veioDeClique) fala em voz alta. */
  cumprimentar(veioDeClique = false): void {
    if (!this.vrm) return;
    const lista = this.frases();
    if (!lista.length) return;
    const texto = lista[Math.floor(Math.random() * lista.length)];
    const agora = this.timer.getElapsed();

    this.fala.set(texto);
    this.acenoAte = agora + 2.6;
    this.falandoAte = agora + Math.max(1.2, texto.length * 0.07);

    clearTimeout(this.timerBalao);
    this.timerBalao = setTimeout(() => this.fala.set(null), 4500);

    // O navegador só permite áudio depois de uma interação do usuário.
    if (veioDeClique && 'speechSynthesis' in window) {
      speechSynthesis.cancel();
      const voz = new SpeechSynthesisUtterance(texto.replace(/[^\p{L}\p{N}\s!?.,]/gu, ''));
      voz.lang = 'pt-BR';
      voz.rate = 1.05;
      voz.onstart = () => (this.falandoAte = this.timer.getElapsed() + 30);
      voz.onend = () => (this.falandoAte = 0);
      speechSynthesis.speak(voz);
    }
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
      if ('speechSynthesis' in window) speechSynthesis.cancel();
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

      // Enquadra cabeça e tronco a partir da altura real do modelo
      vrm.scene.updateMatrixWorld(true);
      const cabeca = vrm.humanoid.getRawBoneNode('head');
      if (cabeca) this.alturaCabeca = cabeca.getWorldPosition(new THREE.Vector3()).y;
      this.camera.position.set(0, this.alturaCabeca - 0.12, 1.35);
      this.camera.lookAt(0, this.alturaCabeca - 0.2, 0);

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

  /** Chamado a cada frame. */
  private quadro(): void {
    const vrm = this.vrm;
    if (!vrm || !this.renderer) return;
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.1);
    const t = this.timer.getElapsed();
    const osso = (nome: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(nome);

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

    // Olhos
    this.alvoOlhar.position.set(this.suaveX * 0.9, this.alturaCabeca - this.suaveY * 0.6, 1.5);

    // Cabeça e pescoço (divide o giro entre os dois para ficar natural)
    const giro = this.suaveX * 0.6;
    const incl = this.suaveY * 0.3;
    const pescoco = osso('neck');
    const cabeca = osso('head');
    if (pescoco) pescoco.rotation.set(incl * 0.5, giro * 0.5, 0);
    if (cabeca) cabeca.rotation.set(incl * 0.5, giro * 0.5, -this.suaveX * 0.05);

    // Corpo acompanha um pouco + respiração
    const respira = Math.sin(t * 1.6);
    const peito = osso('chest') ?? osso('spine');
    if (peito) peito.rotation.set(respira * 0.015, this.suaveX * 0.12, 0);
    const ombroE = osso('leftShoulder');
    const ombroD = osso('rightShoulder');
    if (ombroE) ombroE.rotation.z = respira * 0.012;
    if (ombroD) ombroD.rotation.z = -respira * 0.012;

    // --- Braços: repouso (tira da pose em T) + aceno no braço direito ---
    const restante = this.acenoAte - t;
    const aceno = THREE.MathUtils.smoothstep(Math.min(2.6 - restante, restante), 0, 0.35);

    const bracoE = osso('leftUpperArm');
    const antebracoE = osso('leftLowerArm');
    if (bracoE) bracoE.rotation.z = -1.2 + respira * 0.02;
    if (antebracoE) antebracoE.rotation.z = -0.15;

    const bracoD = osso('rightUpperArm');
    const antebracoD = osso('rightLowerArm');
    const maoD = osso('rightHand');
    if (bracoD) bracoD.rotation.z = THREE.MathUtils.lerp(1.2 - respira * 0.02, -0.6, aceno);
    if (antebracoD) {
      antebracoD.rotation.z = THREE.MathUtils.lerp(0.15, -0.9 + Math.sin(t * 9) * 0.35, aceno);
    }
    if (maoD) maoD.rotation.z = aceno * Math.sin(t * 9 + 0.6) * 0.2;

    // --- Expressões: piscar e boca ---
    const exp = vrm.expressionManager;
    if (exp) {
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

      const falando = t < this.falandoAte;
      const boca = falando ? (Math.sin(t * 18) * 0.5 + 0.5) * (0.4 + Math.random() * 0.4) : 0;
      exp.setValue('aa', boca);
      exp.setValue('happy', falando ? 0.25 : 0);
    }

    vrm.update(dt);
    this.renderer.render(this.scene, this.camera);
  }
}
