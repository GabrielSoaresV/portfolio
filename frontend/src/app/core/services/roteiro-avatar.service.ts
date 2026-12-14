import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

/** Um balão de fala do roteiro. */
export interface FalaRoteiro {
  texto: string;
  /** Parágrafo da categoria que essa fala comenta (base 0), vindo do prefixo `[n]` no .md. */
  paragrafo?: number;
  /** Áudio pré-gerado (edge-tts) da fala. Sem ele, o avatar usa a voz do navegador. */
  audio?: string;
}

/** Gerado por `npm run audios:avatar`: texto da fala → caminho do .mp3. */
interface ManifestoAudio {
  voz: string;
  falas: Record<string, string>;
}

/** Roteiro que o avatar narra no tour da seção "Sobre mim". */
export interface RoteiroAvatar {
  /** Falas por etapa (`abertura`, ids das categorias, `transicao-galeria`, `encerramento`...). */
  etapas: Record<string, FalaRoteiro[]>;
  /** Falas por foto do carrossel, pelo nome do arquivo sem extensão (`foto_1`...). */
  fotos: Record<string, FalaRoteiro[]>;
}

/**
 * Carrega o roteiro de `public/avatar/roteiro-sobre-mim.md`.
 *
 * Formato do arquivo:
 *  - `## nome` abre uma etapa;
 *  - dentro de `## galeria`, `### foto_x` abre as falas de uma foto;
 *  - cada item `- texto` é um balão de fala;
 *  - `- [n] texto` destaca o parágrafo n (a partir de 1) da categoria; sem `[n]`, a fala é sobre a seção toda;
 *  - qualquer coisa antes do primeiro `##` é ignorada (instruções do arquivo).
 */
@Injectable({ providedIn: 'root' })
export class RoteiroAvatarService {
  private readonly url = 'avatar/roteiro-sobre-mim.md';
  private readonly urlManifesto = 'avatar/audio/manifest.json';
  private cache?: Promise<RoteiroAvatar>;

  constructor(private http: HttpClient) {}

  carregar(): Promise<RoteiroAvatar> {
    this.cache ??= Promise.all([
      firstValueFrom(this.http.get(this.url, { responseType: 'text' })),
      this.carregarManifesto(),
    ])
      .then(([texto, manifesto]) => this.interpretar(texto, manifesto))
      .catch(erro => {
        this.cache = undefined; // permite tentar de novo
        throw erro;
      });
    return this.cache;
  }

  /** Os áudios são opcionais: se o manifesto não existir, o tour segue com a voz do navegador. */
  private carregarManifesto(): Promise<ManifestoAudio | null> {
    return firstValueFrom(this.http.get<ManifestoAudio>(this.urlManifesto)).catch(() => null);
  }

  private interpretar(markdown: string, manifesto: ManifestoAudio | null): RoteiroAvatar {
    const roteiro: RoteiroAvatar = { etapas: {}, fotos: {} };
    let etapa: string | null = null;
    let foto: string | null = null;

    for (const linhaBruta of markdown.split(/\r?\n/)) {
      const linha = linhaBruta.trim();

      if (linha.startsWith('### ')) {
        foto = etapa === 'galeria' ? linha.slice(4).trim() : null;
      } else if (linha.startsWith('## ')) {
        etapa = linha.slice(3).trim();
        foto = null;
      } else if (linha.startsWith('- ') && etapa) {
        const fala = this.interpretarFala(linha.slice(2).trim());
        if (!fala.texto) continue;
        const audio = manifesto?.falas[fala.texto];
        if (audio) fala.audio = audio;
        if (etapa === 'galeria') {
          if (foto) (roteiro.fotos[foto] ??= []).push(fala);
        } else {
          (roteiro.etapas[etapa] ??= []).push(fala);
        }
      }
    }

    return roteiro;
  }

  /** "[2] Texto" → { texto: 'Texto', paragrafo: 1 }. Sem prefixo, só o texto. */
  private interpretarFala(item: string): FalaRoteiro {
    const marcado = /^\[(\d+)\]\s*(.*)$/.exec(item);
    if (!marcado) return { texto: item };
    return { texto: marcado[2].trim(), paragrafo: Math.max(0, Number(marcado[1]) - 1) };
  }
}
