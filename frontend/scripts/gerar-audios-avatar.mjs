/**
 * Gera os áudios do roteiro do avatar com as vozes neurais do Microsoft Edge (edge-tts).
 *
 * Uso (dentro de frontend/):  npm run audios:avatar
 *
 * - Lê public/avatar/roteiro-sobre-mim.md (mesmas regras do RoteiroAvatarService).
 * - Gera um .mp3 por fala em public/avatar/audio/, com nome tirado de um hash da voz + texto.
 *   Só gera o que mudou; falas que não existem mais têm o áudio apagado.
 * - Escreve public/avatar/audio/manifest.json (texto da fala → arquivo), que o site usa
 *   para achar o áudio de cada fala. Fala sem áudio usa a voz do navegador.
 *
 * Rode de novo sempre que editar o roteiro.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EdgeTTS } from 'node-edge-tts';

const VOZ = 'pt-BR-AntonioNeural';
const VELOCIDADE = '+5%';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const arquivoRoteiro = join(raiz, 'public', 'avatar', 'roteiro-sobre-mim.md');
const pastaAudio = join(raiz, 'public', 'avatar', 'audio');
const arquivoManifesto = join(pastaAudio, 'manifest.json');

/** Mesmas regras do RoteiroAvatarService: só itens "- " depois do primeiro "##". */
function lerFalas(markdown) {
  const falas = new Set();
  let dentroDeEtapa = false;
  for (const linhaBruta of markdown.split(/\r?\n/)) {
    const linha = linhaBruta.trim();
    if (linha.startsWith('## ')) dentroDeEtapa = true;
    else if (dentroDeEtapa && linha.startsWith('- ')) {
      const texto = linha.slice(2).trim().replace(/^\[\d+\]\s*/, '').trim();
      if (texto) falas.add(texto);
    }
  }
  return [...falas];
}

/** Tira emojis: aparecem no balão, mas não devem ser lidos. */
function textoParaVoz(texto) {
  return texto
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** O serviço limita requisições seguidas (HTTP 429): pausa entre falas e novas tentativas com espera crescente. */
const PAUSA_ENTRE_FALAS_MS = 1500;
const TENTATIVAS = 5;

const esperar = ms => new Promise(resolve => setTimeout(resolve, ms));

async function gerarComNovasTentativas(tts, texto, caminho) {
  for (let tentativa = 1; ; tentativa++) {
    try {
      await tts.ttsPromise(texto, caminho);
      return;
    } catch (erro) {
      if (existsSync(caminho)) unlinkSync(caminho); // não deixa arquivo pela metade
      if (tentativa >= TENTATIVAS) throw erro;
      const espera = 3000 * 2 ** (tentativa - 1);
      console.warn(`  … ${erro?.message ?? erro}; tentando de novo em ${espera / 1000}s`);
      await esperar(espera);
    }
  }
}

function nomeDoArquivo(texto) {
  const hash = createHash('sha1').update(`${VOZ}|${VELOCIDADE}|${texto}`).digest('hex').slice(0, 12);
  return `${hash}.mp3`;
}

async function main() {
  const falas = lerFalas(readFileSync(arquivoRoteiro, 'utf8'));
  mkdirSync(pastaAudio, { recursive: true });

  const tts = new EdgeTTS({ voice: VOZ, lang: 'pt-BR', rate: VELOCIDADE, timeout: 30000 });
  const manifesto = { voz: VOZ, falas: {} };
  let gerados = 0;
  const falhas = [];

  for (const texto of falas) {
    const arquivo = nomeDoArquivo(texto);
    const caminho = join(pastaAudio, arquivo);
    if (!existsSync(caminho)) {
      try {
        await gerarComNovasTentativas(tts, textoParaVoz(texto), caminho);
        gerados++;
        console.log(`✔ ${arquivo}  ${texto}`);
        await esperar(PAUSA_ENTRE_FALAS_MS);
      } catch (erro) {
        falhas.push(texto);
        console.error(`✘ ${texto}\n  ${erro?.message ?? erro}`);
        continue;
      }
    }
    manifesto.falas[texto] = `avatar/audio/${arquivo}`;
  }

  // Apaga áudios de falas que saíram do roteiro.
  const usados = new Set(Object.values(manifesto.falas).map(c => c.split('/').pop()));
  let removidos = 0;
  for (const arquivo of readdirSync(pastaAudio)) {
    if (arquivo.endsWith('.mp3') && !usados.has(arquivo)) {
      unlinkSync(join(pastaAudio, arquivo));
      removidos++;
    }
  }

  writeFileSync(arquivoManifesto, JSON.stringify(manifesto, null, 2) + '\n', 'utf8');
  console.log(`\n${falas.length} falas · ${gerados} geradas · ${removidos} removidas · ${falhas.length} falhas`);
  if (falhas.length) process.exitCode = 1;
}

main();
