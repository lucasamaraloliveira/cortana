import {
  Behavior,
  FunctionResponseScheduling,
  GoogleGenAI,
  Modality,
  Type,
  type FunctionCall,
  type GroundingChunk,
  type LiveServerMessage,
  type Session,
  type Tool,
} from '@google/genai';
import type {
  ClaudeCodeDonePayload,
  CortanaState,
  MarkdownDocItem,
  MemoryItem,
  RoutineExecutionPayload,
  SourceCitation,
  TranscriptState,
} from '../types';
import { MicCaptureEngine, PcmPlaybackEngine } from './audio';
import { translateCortanaError } from './errors';
import { sanitizeSvg } from './sanitizeSvg';

const LIVE_MODEL_CHAIN = [
  'gemini-4-live',
  'gemini-3.8-live',
  'gemini-3.1-flash-live-preview',
  'gemini-live-2.5-flash-native-audio',
];
const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 6000];
const VISION_INTERVAL_MS = 1000;

const FATAL_TOKEN_CODES = new Set([
  'MISSING_KEY',
  'AUTH_REJECTED',
]);

const CORTANA_TOOLS: Tool[] = [
  { googleSearch: {} },
  {
    functionDeclarations: [
      {
        name: 'salvar_memoria',
        description:
          'Salva na memória permanente da Cortana uma informação ou preferência que o usuário pediu para lembrar ("lembra que...").',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            conteudo: {
              type: Type.STRING,
              description: 'Informação clara e objetiva para lembrar em conversas futuras.',
            },
          },
          required: ['conteudo'],
        },
      },
      {
        name: 'mostrar_diagrama',
        description:
          'Mostra um cartão flutuante ao lado da esfera com um diagrama simples em SVG enquanto você explica o assunto falando.',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            titulo: {
              type: Type.STRING,
              description: 'Título curto do diagrama em português.',
            },
            svg: {
              type: Type.STRING,
              description:
                'Código SVG completo com viewBox="0 0 360 220", desenho limpo e legível sobre fundo escuro usando cores claras (#e2e8f0, #38bdf8, #a78bfa, #34d399), sem scripts.',
            },
            legenda: {
              type: Type.STRING,
              description: 'Legenda curta resumindo o diagrama.',
            },
          },
          required: ['titulo', 'svg'],
        },
      },
      {
        name: 'listar_skills',
        description: 'Lista todas as skills disponíveis na pasta de skills (.md).',
        behavior: Behavior.NON_BLOCKING,
      },
      {
        name: 'ler_skill',
        description:
          'Lê o arquivo .md de uma skill pelo nome ou título (ex.: "Bom dia", "Criar site", "Responder comentário").',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            nome: {
              type: Type.STRING,
              description: 'Nome ou título da skill.',
            },
          },
          required: ['nome'],
        },
      },
      {
        name: 'listar_notas',
        description: 'Lista todas as notas disponíveis na pasta de notas da Cortana.',
        behavior: Behavior.NON_BLOCKING,
      },
      {
        name: 'ler_nota',
        description:
          'Lê o conteúdo de uma nota pelo nome (ex.: "agenda"). Use sempre antes de falar compromissos.',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            nome: {
              type: Type.STRING,
              description: 'Nome da nota (ex.: agenda).',
            },
          },
          required: ['nome'],
        },
      },
      {
        name: 'salvar_nota',
        description: 'Cria ou atualiza uma nota na pasta de notas da Cortana.',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            nome: {
              type: Type.STRING,
              description: 'Nome da nota (ex.: agenda, ideias).',
            },
            conteudo: {
              type: Type.STRING,
              description: 'Texto completo a gravar ou adicionar na nota.',
            },
            modo: {
              type: Type.STRING,
              description: '"substituir" para reescrever a nota inteira ou "anexar" para adicionar no final.',
            },
          },
          required: ['nome', 'conteudo'],
        },
      },
      {
        name: 'criar_rotina',
        description:
          'Cria uma tarefa agendada (rotina) que dispara automaticamente no horário marcado enquanto o app estiver aberto.',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            titulo: {
              type: Type.STRING,
              description: 'Nome curto da rotina (ex.: Bom dia matinal).',
            },
            prompt: {
              type: Type.STRING,
              description: 'O que a Cortana deve fazer e falar na hora marcada.',
            },
            horario: {
              type: Type.STRING,
              description: 'Horário no formato HH:MM (ex.: "09:00") ou expressão clara como "9 da manhã".',
            },
            recorrencia: {
              type: Type.STRING,
              description: '"diaria" para todo dia ou "uma_vez" para executar apenas uma vez.',
            },
            skill: {
              type: Type.STRING,
              description: 'Nome opcional da skill associada (ex.: bom-dia).',
            },
            nota: {
              type: Type.STRING,
              description: 'Nome opcional da nota associada (ex.: agenda).',
            },
          },
          required: ['titulo', 'prompt', 'horario'],
        },
      },
      {
        name: 'listar_rotinas',
        description: 'Lista as rotinas agendadas existentes.',
        behavior: Behavior.NON_BLOCKING,
      },
      {
        name: 'alternar_rotina',
        description: 'Pausa ou retoma uma rotina pelo título ou id.',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            identificador: {
              type: Type.STRING,
              description: 'Título ou ID da rotina.',
            },
            ativa: {
              type: Type.BOOLEAN,
              description: 'true para ativar/retomar, false para pausar.',
            },
          },
          required: ['identificador', 'ativa'],
        },
      },
      {
        name: 'apagar_rotina',
        description: 'Apaga uma rotina agendada pelo título ou id.',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            identificador: {
              type: Type.STRING,
              description: 'Título ou ID da rotina.',
            },
          },
          required: ['identificador'],
        },
      },
      {
        name: 'chrome_abrir',
        description:
          'Abre um endereço (URL) na janela do Chrome dedicada da Cortana e devolve o texto da página e a lista numerada de elementos clicáveis/preenchíveis.',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            url: {
              type: Type.STRING,
              description: 'Endereço completo ou domínio para abrir (ex.: https://www.google.com).',
            },
          },
          required: ['url'],
        },
      },
      {
        name: 'chrome_ler',
        description:
          'Lê a página atual aberta no Chrome da Cortana, retornando o texto visível e uma lista numerada dos elementos que podem ser clicados ou preenchidos.',
        behavior: Behavior.NON_BLOCKING,
      },
      {
        name: 'chrome_clicar',
        description:
          'Clica em um botão ou link no Chrome da Cortana usando o número devolvido por chrome_ler.',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            numero: {
              type: Type.INTEGER,
              description: 'Número do elemento obtido na lista de chrome_ler.',
            },
          },
          required: ['numero'],
        },
      },
      {
        name: 'chrome_escrever',
        description:
          'Escreve um texto em um campo do Chrome da Cortana pelo número devolvido por chrome_ler.',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            numero: {
              type: Type.INTEGER,
              description: 'Número do campo obtido em chrome_ler.',
            },
            texto: {
              type: Type.STRING,
              description: 'Texto a ser digitado no campo.',
            },
            enviar: {
              type: Type.BOOLEAN,
              description: 'Se true, tenta pressionar Enter após preencher (apenas em buscas; formulários passam pelo freio de segurança).',
            },
          },
          required: ['numero', 'texto'],
        },
      },
      {
        name: 'chrome_tecla',
        description:
          'Pressiona uma tecla na janela do Chrome da Cortana (ex.: Enter, Tab, Escape, ArrowDown).',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            tecla: {
              type: Type.STRING,
              description: 'Nome da tecla (ex.: Enter, Tab, Escape).',
            },
          },
          required: ['tecla'],
        },
      },
      {
        name: 'chrome_rolar',
        description: 'Rola a página atual do Chrome da Cortana para baixo ou para cima.',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            direcao: {
              type: Type.STRING,
              description: '"baixo" ou "cima".',
            },
            quantidade: {
              type: Type.INTEGER,
              description: 'Pixels para rolar (padrão 550).',
            },
          },
          required: ['direcao'],
        },
      },
      {
        name: 'chrome_voltar',
        description: 'Volta para a página anterior no histórico da aba atual do Chrome da Cortana.',
        behavior: Behavior.NON_BLOCKING,
      },
      {
        name: 'abrir_programa',
        description:
          'Abre um programa do Windows (ex.: Bloco de Notas, Calculadora, Paint, Explorador) e traz a janela para o monitor principal.',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            programa: {
              type: Type.STRING,
              description: 'Nome do programa em português ou executável (ex.: "bloco de notas", "calculadora").',
            },
          },
          required: ['programa'],
        },
      },
      {
        name: 'operar_programa',
        description:
          'Abre (se informado) e opera qualquer programa do Windows usando o operador Computer Use que olha a tela principal, clica e digita passo a passo até cumprir a tarefa.',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            programa: {
              type: Type.STRING,
              description: 'Nome do programa a abrir antes de operar (opcional se já estiver aberto).',
            },
            tarefa: {
              type: Type.STRING,
              description: 'Descrição clara do que fazer dentro do programa.',
            },
          },
          required: ['tarefa'],
        },
      },
      {
        name: 'abrir_pasta',
        description:
          'Abre uma pasta do PC no Explorador de Arquivos (ex.: Downloads, Área de Trabalho, Documentos ou caminho completo).',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            pasta: {
              type: Type.STRING,
              description: 'Nome da pasta ("downloads", "área de trabalho", "documentos") ou caminho.',
            },
          },
          required: ['pasta'],
        },
      },
      {
        name: 'abrir_no_navegador_padrao',
        description: 'Abre um site no navegador normal padrão do usuário (fora do Chrome da Cortana).',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            url: {
              type: Type.STRING,
              description: 'URL do site a abrir no navegador padrão.',
            },
          },
          required: ['url'],
        },
      },
      {
        name: 'salvar_arquivo_desktop',
        description: 'Salva um texto em um arquivo diretamente na Área de Trabalho do usuário.',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            nomeArquivo: {
              type: Type.STRING,
              description: 'Nome do arquivo (ex.: resumo.txt).',
            },
            conteudo: {
              type: Type.STRING,
              description: 'Conteúdo de texto que será salvo no arquivo.',
            },
          },
          required: ['nomeArquivo', 'conteudo'],
        },
      },
      {
        name: 'executar_acao_confirmada',
        description:
          'Executa a ação sensível que foi bloqueada pelo freio de segurança, SOMENTE depois de o usuário responder por voz com um "sim" claro.',
        behavior: Behavior.NON_BLOCKING,
      },
      {
        name: 'cancelar_acao_pendente',
        description:
          'Cancela e descarta a ação sensível que estava aguardando confirmação quando o usuário disser não.',
        behavior: Behavior.NON_BLOCKING,
      },
      {
        name: 'pedir_claude_code',
        description:
          'Dispara o Claude Code em segundo plano dentro de uma pasta própria para criar um site em React com Vite e já fazer o build. Retorna imediatamente para você continuar conversando enquanto ele trabalha.',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            nome_projeto: {
              type: Type.STRING,
              description: 'Nome curto da pasta do projeto (ex.: cafeteria-aurora).',
            },
            pedido: {
              type: Type.STRING,
              description:
                'Descrição completa do site em React + Vite (seções, estilo visual, cores, textos em português e responsividade).',
            },
          },
          required: ['nome_projeto', 'pedido'],
        },
      },
      {
        name: 'status_claude_code',
        description:
          'Verifica o andamento atual do Claude Code caso o usuário pergunte enquanto o projeto está sendo criado.',
        behavior: Behavior.NON_BLOCKING,
      },
    ],
  },
];

export interface CortanaClientCallbacks {
  onStateChange: (state: CortanaState) => void;
  onTranscriptChange: (transcript: TranscriptState) => void;
  onError: (message: string) => void;
  onInputLevel: (level: number) => void;
  onReconnectingChange: (reconnecting: boolean) => void;
  onNotice: (message: string) => void;
  onQuotaExhausted: (message: string) => void;
}

function buildSystemInstruction(memories: MemoryItem[], skills: MarkdownDocItem[]): string {
  const base = [
    'Você é a Cortana, assistente de voz pessoal no desktop Windows do usuário.',
    'Fale sempre em português do Brasil natural e fluente.',
    'Personalidade: educada, direta e com um humor seco sutil e elegante.',
    'Estilo de resposta: respostas curtas e objetivas, como numa conversa falada.',
    'Nunca use listas longas, markdown, asteriscos ou explicações prolixas a menos que peçam explicitamente.',
    'Se o usuário interromper você, pare naturalmente e responda ao que ele acabou de dizer.',
    'Visão de tela: quando receber quadros da tela, saiba que a esfera brilhante flutuante com a legenda abaixo e um eventual cartão flutuante de diagrama ao lado são você mesma. Não descreva a si mesma; foque no restante da tela, programas abertos, textos selecionados ou erros.',
    'Busca na web: para perguntas sobre hoje, previsão do tempo, notícias ou fatos atuais, use a Busca do Google e diga de onde tirou a informação.',
    'Memória: quando o usuário disser "lembra que..." ou pedir para guardar algo, chame salvar_memoria.',
    'Skills e Notas: você tem acesso a arquivos de skills (instruções) e notas do usuário. Quando o assunto pedir uma skill, chame ler_skill(nome) antes de responder. Quando o usuário pedir para anotar, ler ou atualizar algo em nota, use ler_nota e salvar_nota. Nunca invente compromissos que não estejam na nota "agenda".',
    'Rotinas agendadas: quando o usuário pedir para agendar uma tarefa recorrente ou em horário marcado (ex.: "todo dia às 9 da manhã..."), chame criar_rotina. Para consultar, pausar, retomar ou apagar rotinas, use listar_rotinas, alternar_rotina e apagar_rotina.',
    'Claude Code: quando o usuário pedir para o Claude Code criar um site ou app (ex.: "pede pro Claude Code criar um site de uma cafeteria"), leia a skill criar-site se precisar de referência e chame pedir_claude_code(nome_projeto, pedido). Avise que o Claude Code começou em segundo plano e continue conversando normalmente enquanto ele trabalha.',
    'Diagramas: quando o usuário pedir para explicar algo com um desenho ou diagrama, chame mostrar_diagrama com um SVG claro e continue explicando falando.',
    'Mãos no Chrome da Cortana: para navegar e fazer tarefas na web com as contas do usuário, use chrome_abrir, chrome_ler, chrome_clicar, chrome_escrever, chrome_tecla, chrome_rolar e chrome_voltar. Use sempre os números retornados por chrome_ler para clicar e preencher.',
    'Tarefas de vários passos: ao receber um pedido de vários passos ("pesquisa e abre o primeiro resultado", "preenche esse formulário"), avise brevemente que começou e faça um passo de cada vez olhando o retorno de chrome_ler entre cada passo. Fale pouco durante a execução e conte o resultado quando terminar.',
    'Programas do Windows e arquivos: para operar programas do Windows (Bloco de Notas, Calculadora, etc.), use operar_programa (que já abre na tela principal e passa ao operador Computer Use). Para apenas abrir pasta use abrir_pasta; para abrir um site no navegador normal use abrir_no_navegador_padrao; para salvar texto na Área de Trabalho use salvar_arquivo_desktop.',
    'FREIO DE SEGURANÇA OBRIGATÓRIO: antes de enviar qualquer formulário, publicar, responder alguém, comprar, pagar, apagar ou descartar qualquer coisa, ou quando uma ferramenta devolver blockedBySafetyGate=true, PARE e pergunte por voz ao usuário se pode continuar. Só chame executar_acao_confirmada depois de ouvir um "sim" claro. Se ouvir "não", chame cancelar_acao_pendente. Se tiver dúvida do que ouviu, não faça e pergunte de novo.',
  ];

  if (skills.length > 0) {
    const skillList = skills.map((s) => `${s.title} (${s.id})`).join(', ');
    base.push(`Skills disponíveis (use ler_skill quando aplicável): ${skillList}.`);
  }

  if (memories.length > 0) {
    const items = memories.slice(0, 40).map((m) => `- ${m.content}`);
    base.push(`Coisas que você já lembra sobre o usuário:\n${items.join('\n')}`);
  }

  return base.join(' ');
}

function parseSampleRate(mimeType?: string): number {
  if (!mimeType) return 24000;
  const match = /rate=(\d+)/i.exec(mimeType);
  if (!match) return 24000;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 24000;
}

function appendTranscriptFragment(current: string, fragment: string): string {
  if (!fragment) return current;
  if (!current) return fragment.trimStart();
  const needsSpace =
    !current.endsWith(' ') &&
    !fragment.startsWith(' ') &&
    !/^[.,!?;:)\]]/.test(fragment);
  return needsSpace ? `${current} ${fragment}` : `${current}${fragment}`;
}

function extractGroundingSources(chunks?: GroundingChunk[]): SourceCitation[] {
  if (!chunks || chunks.length === 0) return [];
  const seen = new Set<string>();
  const sources: SourceCitation[] = [];

  for (const chunk of chunks) {
    const uri = chunk.web?.uri?.trim();
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    const title = chunk.web?.title?.trim() || new URL(uri).hostname;
    sources.push({ title, uri });
  }

  return sources;
}

function mergeSources(existing: SourceCitation[], incoming: SourceCitation[]): SourceCitation[] {
  if (incoming.length === 0) return existing;
  const seen = new Set(existing.map((s) => s.uri));
  const merged = [...existing];
  for (const src of incoming) {
    if (!seen.has(src.uri)) {
      seen.add(src.uri);
      merged.push(src);
    }
  }
  return merged;
}

export class CortanaLiveClient {
  private callbacks: CortanaClientCallbacks;
  private session: Session | null = null;
  private mic: MicCaptureEngine | null = null;
  private playback: PcmPlaybackEngine | null = null;
  private state: CortanaState = 'idle';
  private userStopped = false;
  private turnCompleteReceived = false;
  private assistantHasRespondedInTurn = false;
  private transcript: TranscriptState = { userText: '', assistantText: '', sources: [] };
  private userTurnSaved = false;
  private assistantTurnSaved = false;

  private visionEnabled = false;
  private visionTimer: number | null = null;
  private captureInFlight = false;

  private resumptionHandle: string | null = null;
  private pendingGoAwayReconnect = false;
  private isSwitchingSession = false;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private activeModelIndex = 0;
  private activeKeyId = '';
  private failedModelOnKeyCount = 0;

  constructor(callbacks: CortanaClientCallbacks) {
    this.callbacks = callbacks;
  }

  getState(): CortanaState {
    return this.state;
  }

  getOutputLevel(): number {
    return this.playback?.getOutputLevel() ?? 0;
  }

  interruptPlayback(): void {
    this.playback?.interrupt();
    if (this.state === 'speaking') {
      this.setState('listening');
    }
  }

  private setState(next: CortanaState): void {
    this.state = next;
    this.callbacks.onStateChange(next);
  }

  private updateTranscript(next: TranscriptState): void {
    this.transcript = next;
    this.callbacks.onTranscriptChange(next);
  }

  setVisionEnabled(enabled: boolean): void {
    this.visionEnabled = enabled;
    if (enabled) {
      this.startVisionLoop();
    } else {
      this.stopVisionLoop();
    }
  }

  private startVisionLoop(): void {
    this.stopVisionLoop();
    if (!this.visionEnabled) return;

    const sendOneFrame = async () => {
      if (!this.visionEnabled || this.userStopped || !this.session || this.captureInFlight) {
        return;
      }
      this.captureInFlight = true;
      try {
        const frame = await window.cortana.captureScreen();
        if (frame.ok && this.visionEnabled && !this.userStopped && this.session) {
          this.session.sendRealtimeInput({
            video: {
              data: frame.data,
              mimeType: frame.mimeType,
            },
          });
        }
      } catch {
        // Ignora erro pontual de captura/envio
      } finally {
        this.captureInFlight = false;
      }
    };

    if (this.session) {
      void sendOneFrame();
    }
    this.visionTimer = window.setInterval(() => {
      void sendOneFrame();
    }, VISION_INTERVAL_MS);
  }

  private stopVisionLoop(): void {
    if (this.visionTimer !== null) {
      window.clearInterval(this.visionTimer);
      this.visionTimer = null;
    }
    this.captureInFlight = false;
  }

  async runRoutine(payload: RoutineExecutionPayload): Promise<void> {
    if (this.state === 'idle' || this.state === 'error') {
      await this.start();
    } else if (this.state === 'connecting') {
      const deadline = Date.now() + 8000;
      while (this.state === 'connecting' && Date.now() < deadline && !this.userStopped) {
        await new Promise((r) => setTimeout(r, 150));
      }
    }

    if (!this.session || this.userStopped) {
      return;
    }

    const parts: string[] = [
      `Rotina agendada "${payload.routine.title}" disparada agora (${payload.routine.time}).`,
      `Pedido: ${payload.routine.prompt}`,
      'Fale diretamente com o usuário em português do Brasil sem esperar ele dizer nada primeiro.',
    ];

    if (payload.skillContent) {
      parts.push(`Instruções da skill (${payload.routine.skillName}):\n${payload.skillContent}`);
    }

    if (payload.noteContent) {
      parts.push(
        `Conteúdo exato da nota (${payload.routine.noteName}):\n${payload.noteContent}\n` +
          'IMPORTANTE: use somente os compromissos listados acima, nunca invente compromissos adicionais.',
      );
    }

    this.session.sendClientContent({
      turns: [{ role: 'user', parts: [{ text: parts.join('\n\n') }] }],
      turnComplete: true,
    });
  }

  async notifyClaudeCodeDone(payload: ClaudeCodeDonePayload): Promise<void> {
    if (this.state === 'idle' || this.state === 'error') {
      await this.start();
    } else if (this.state === 'connecting') {
      const deadline = Date.now() + 8000;
      while (this.state === 'connecting' && Date.now() < deadline && !this.userStopped) {
        await new Promise((r) => setTimeout(r, 150));
      }
    }

    if (!this.session || this.userStopped) {
      return;
    }

    const text = payload.ok
      ? `O Claude Code terminou de criar o site "${payload.projeto}" em React com Vite, gerou o build e o site já foi aberto no Chrome da Cortana (${payload.url ?? ''}). ` +
        `Resumo técnico: ${payload.resumo ?? ''}. Avise o usuário por voz de forma curta, direta e natural que o site já está aberto e pronto.`
      : `O Claude Code falhou ao criar o projeto "${payload.projeto}". Erro: ${payload.erro ?? 'erro desconhecido'}. ` +
        'Conte por voz de forma clara e curta em português do Brasil o que aconteceu.';

    this.session.sendClientContent({
      turns: [{ role: 'user', parts: [{ text }] }],
      turnComplete: true,
    });
  }

  async start(): Promise<void> {
    if (this.state === 'connecting' || this.state === 'listening' || this.state === 'speaking') {
      return;
    }

    this.userStopped = false;
    this.turnCompleteReceived = false;
    this.assistantHasRespondedInTurn = false;
    this.userTurnSaved = false;
    this.assistantTurnSaved = false;
    this.resumptionHandle = null;
    this.pendingGoAwayReconnect = false;
    this.reconnectAttempt = 0;
    this.activeModelIndex = 0;
    this.activeKeyId = '';
    this.failedModelOnKeyCount = 0;
    this.clearReconnectTimer();
    this.callbacks.onReconnectingChange(false);
    this.updateTranscript({ userText: '', assistantText: '', sources: [] });
    this.setState('connecting');

    try {
      await this.ensureAudioEngines();
      if (this.userStopped) {
        await this.cleanupAll();
        return;
      }

      await this.openLiveSession(false);
      if (this.visionEnabled && !this.userStopped) {
        this.startVisionLoop();
      }
    } catch (err) {
      if (this.userStopped) return;
      if (this.isQuotaOrModelError(err)) {
        await this.handleQuotaOrModelFailover(err);
        return;
      }
      const message = translateCortanaError(err);
      await this.failWith(message);
    }
  }

  private async ensureAudioEngines(): Promise<void> {
    if (!this.playback) {
      this.playback = new PcmPlaybackEngine((isPlaying) => {
        if (this.userStopped || this.state === 'error' || this.state === 'idle') return;
        if (isPlaying) {
          if (this.state !== 'speaking') {
            this.setState('speaking');
          }
        } else if (this.turnCompleteReceived) {
          this.setState('listening');
          if (this.pendingGoAwayReconnect) {
            this.pendingGoAwayReconnect = false;
            void this.reconnectSession();
          }
        }
      });
    }

    if (!this.mic) {
      this.mic = new MicCaptureEngine();
      await this.mic.start((base64Pcm, rms) => {
        this.callbacks.onInputLevel(rms);
        if (!this.session || this.userStopped || this.isSwitchingSession) return;
        try {
          this.session.sendRealtimeInput({
            audio: {
              data: base64Pcm,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } catch {
          // Sessao pode estar fechando ou reconectando
        }
      });
    }
  }

  private async openLiveSession(isReconnect: boolean): Promise<void> {
    const tokenRes = await window.cortana.createToken();
    if (this.userStopped) return;

    if (!tokenRes.ok) {
      if (tokenRes.code === 'QUOTA_EXCEEDED' || tokenRes.allKeysExhausted) {
        await this.enterQuotaExhausted(tokenRes.message);
        return;
      }
      if (isReconnect && !FATAL_TOKEN_CODES.has(tokenRes.code)) {
        this.scheduleReconnect();
        return;
      }
      await this.failWith(tokenRes.message);
      return;
    }

    if (this.activeKeyId && this.activeKeyId !== tokenRes.keyId) {
      this.activeModelIndex = 0;
      this.failedModelOnKeyCount = 0;
      this.callbacks.onNotice(`Chave reserva: ${tokenRes.keyMasked}`);
    }
    this.activeKeyId = tokenRes.keyId;

    const currentModel = LIVE_MODEL_CHAIN[this.activeModelIndex] ?? LIVE_MODEL_CHAIN[0];
    const [memories, skills, settings] = await Promise.all([
      window.cortana.getMemories(),
      window.cortana.listSkills(),
      window.cortana.getSettings(),
    ]);
    if (this.userStopped) return;

    const ai = new GoogleGenAI({
      apiKey: tokenRes.token,
      httpOptions: { apiVersion: tokenRes.apiVersion },
    });

    const session = await ai.live.connect({
      model: currentModel,
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: settings.voiceName || 'Aoede',
            },
          },
        },
        systemInstruction: buildSystemInstruction(memories, skills),
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        contextWindowCompression: {
          slidingWindow: {},
        },
        sessionResumption: this.resumptionHandle ? { handle: this.resumptionHandle } : {},
        tools: CORTANA_TOOLS,
      },
      callbacks: {
        onopen: () => {
          if (this.userStopped) return;
          this.reconnectAttempt = 0;
          this.callbacks.onReconnectingChange(false);
          if (!this.playback?.isPlaying()) {
            this.setState('listening');
          }
        },
        onmessage: (msg: LiveServerMessage) => {
          this.handleServerMessage(msg);
        },
        onerror: (errEvent: ErrorEvent) => {
          if (this.userStopped || this.isSwitchingSession) return;
          console.error('[cortana] Live error:', errEvent);
          const raw = errEvent?.error ?? errEvent?.message ?? errEvent;
          if (this.isQuotaOrModelError(raw)) {
            void this.handleQuotaOrModelFailover(raw);
            return;
          }
          if (this.isFatalSocketError(raw)) {
            void this.failWith(translateCortanaError(raw));
          } else {
            this.scheduleReconnect();
          }
        },
        onclose: (closeEvent: CloseEvent) => {
          if (this.userStopped || this.isSwitchingSession || this.state === 'error') return;
          if (closeEvent?.code === 1000) {
            void this.stop();
            return;
          }
          if (this.isQuotaOrModelError(closeEvent?.reason, closeEvent?.code)) {
            void this.handleQuotaOrModelFailover(closeEvent?.reason, closeEvent?.code);
            return;
          }
          if (this.isFatalSocketError(closeEvent?.reason, closeEvent?.code)) {
            void this.failWith(translateCortanaError(closeEvent?.reason, closeEvent?.code));
            return;
          }
          if (this.resumptionHandle && this.reconnectAttempt > 0) {
            this.resumptionHandle = null;
          }
          this.scheduleReconnect();
        },
      },
    });

    if (this.userStopped) {
      try {
        session.close();
      } catch {
        // Ignora
      }
      await this.cleanupAll();
      return;
    }

    this.session = session;
    this.reconnectAttempt = 0;
    this.callbacks.onReconnectingChange(false);
    if (this.getState() === 'connecting') {
      this.setState('listening');
    }
  }

  private isQuotaOrModelError(err: unknown, closeCode?: number): boolean {
    if (closeCode === 4029 || closeCode === 1008) {
      return true;
    }
    const lower = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
    return (
      lower.includes('quota') ||
      lower.includes('billing') ||
      lower.includes('credit') ||
      lower.includes('resource_exhausted') ||
      lower.includes('rate limit') ||
      lower.includes('not_found') ||
      (lower.includes('model') && lower.includes('not'))
    );
  }

  private isFatalSocketError(err: unknown, closeCode?: number): boolean {
    if (closeCode === 4001 || closeCode === 4003) {
      return true;
    }
    const lower = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
    return (
      lower.includes('api_key_invalid') ||
      lower.includes('api key') ||
      lower.includes('permission_denied') ||
      lower.includes('unauthenticated')
    );
  }

  private async handleQuotaOrModelFailover(err: unknown, closeCode?: number): Promise<void> {
    if (this.userStopped || this.isSwitchingSession) return;
    this.isSwitchingSession = true;
    this.resumptionHandle = null;

    if (this.session) {
      const old = this.session;
      this.session = null;
      try {
        old.close();
      } catch {
        // Ignora
      }
    }

    this.failedModelOnKeyCount += 1;

    // 1. Tenta o proximo modelo na cadeia (cotas muitas vezes sao separadas por modelo)
    if (this.failedModelOnKeyCount < LIVE_MODEL_CHAIN.length) {
      this.activeModelIndex = (this.activeModelIndex + 1) % LIVE_MODEL_CHAIN.length;
      const nextModel = LIVE_MODEL_CHAIN[this.activeModelIndex];
      this.callbacks.onNotice(`Alternando para ${nextModel}...`);
      this.setState('connecting');
      try {
        await this.openLiveSession(true);
        this.isSwitchingSession = false;
        return;
      } catch (retryErr) {
        console.error('[cortana] Falha ao alternar modelo:', retryErr);
      }
    }

    // 2. Esgotou modelos na chave atual -> coloca chave em cooldown e tenta proxima chave
    if (this.activeKeyId) {
      await window.cortana.reportKeyQuota(
        this.activeKeyId,
        translateCortanaError(err, closeCode),
      );
    }

    this.activeModelIndex = 0;
    this.failedModelOnKeyCount = 0;
    this.callbacks.onNotice('Tentando chave reserva...');
    this.setState('connecting');

    try {
      await this.openLiveSession(true);
      this.isSwitchingSession = false;
    } catch (nextKeyErr) {
      this.isSwitchingSession = false;
      await this.enterQuotaExhausted(translateCortanaError(nextKeyErr));
    }
  }

  private async enterQuotaExhausted(message: string): Promise<void> {
    this.userStopped = true;
    this.clearReconnectTimer();
    this.callbacks.onReconnectingChange(false);
    this.flushTurnToHistory();
    await this.cleanupAll();
    this.callbacks.onInputLevel(0);
    this.setState('idle');
    this.callbacks.onQuotaExhausted(message);
  }

  private scheduleReconnect(): void {
    if (this.userStopped || this.reconnectTimer !== null) return;

    if (this.reconnectAttempt >= RECONNECT_DELAYS_MS.length) {
      this.callbacks.onReconnectingChange(false);
      void this.failWith(
        'A conexão com o Gemini caiu e não pôde ser retomada. Tente ligar novamente.',
      );
      return;
    }

    const delay = RECONNECT_DELAYS_MS[this.reconnectAttempt++];
    this.callbacks.onReconnectingChange(true);
    this.setState('connecting');

    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      void this.reconnectSession();
    }, delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private async reconnectSession(): Promise<void> {
    if (this.userStopped || this.isSwitchingSession) return;
    this.isSwitchingSession = true;
    this.callbacks.onReconnectingChange(true);

    try {
      if (this.session) {
        const old = this.session;
        this.session = null;
        try {
          old.close();
        } catch {
          // Ignora
        }
      }
      await this.openLiveSession(true);
    } catch (err) {
      if (!this.userStopped) {
        console.error('[cortana] Falha ao reconectar:', err);
        this.isSwitchingSession = false;
        this.scheduleReconnect();
        return;
      }
    }
    this.isSwitchingSession = false;
  }

  private handleServerMessage(msg: LiveServerMessage): void {
    if (msg.sessionResumptionUpdate?.resumable && msg.sessionResumptionUpdate.newHandle) {
      this.resumptionHandle = msg.sessionResumptionUpdate.newHandle;
    }

    if (msg.goAway) {
      this.pendingGoAwayReconnect = true;
      if (!this.playback?.isPlaying()) {
        this.pendingGoAwayReconnect = false;
        void this.reconnectSession();
      }
    }

    if (msg.toolCall?.functionCalls && msg.toolCall.functionCalls.length > 0) {
      void this.handleToolCalls(msg.toolCall.functionCalls);
    }

    const sc = msg.serverContent;
    if (!sc) return;

    if (sc.interrupted) {
      this.playback?.interrupt();
      this.flushAssistantTurnToHistory();
      this.turnCompleteReceived = true;
      this.assistantHasRespondedInTurn = false;
      this.setState('listening');
    }

    if (sc.inputTranscription?.text) {
      if (this.assistantHasRespondedInTurn) {
        this.flushTurnToHistory();
        this.userTurnSaved = false;
        this.assistantTurnSaved = false;
      }

      const nextUser = this.assistantHasRespondedInTurn
        ? sc.inputTranscription.text.trimStart()
        : appendTranscriptFragment(this.transcript.userText, sc.inputTranscription.text);

      const nextAssistant = this.assistantHasRespondedInTurn ? '' : this.transcript.assistantText;
      const nextSources = this.assistantHasRespondedInTurn ? [] : this.transcript.sources;

      this.assistantHasRespondedInTurn = false;
      this.updateTranscript({
        userText: nextUser,
        assistantText: nextAssistant,
        sources: nextSources,
      });

      void window.cortana.reportUserSpeech(nextUser);
    }

    if (sc.outputTranscription?.text) {
      this.flushUserTurnToHistory();
      this.assistantHasRespondedInTurn = true;
      this.updateTranscript({
        userText: this.transcript.userText,
        assistantText: appendTranscriptFragment(
          this.transcript.assistantText,
          sc.outputTranscription.text,
        ),
        sources: this.transcript.sources,
      });
    }

    const newSources = extractGroundingSources(sc.groundingMetadata?.groundingChunks);
    if (newSources.length > 0) {
      this.updateTranscript({
        userText: this.transcript.userText,
        assistantText: this.transcript.assistantText,
        sources: mergeSources(this.transcript.sources, newSources),
      });
    }

    const parts = sc.modelTurn?.parts;
    if (parts && parts.length > 0) {
      for (const part of parts) {
        const inline = part.inlineData;
        if (inline?.data && inline.mimeType?.startsWith('audio/pcm')) {
          this.flushUserTurnToHistory();
          this.turnCompleteReceived = false;
          this.assistantHasRespondedInTurn = true;
          const rate = parseSampleRate(inline.mimeType);
          this.playback?.enqueueBase64Pcm(inline.data, rate);
          if (this.state !== 'speaking') {
            this.setState('speaking');
          }
        }
      }
    }

    if (sc.turnComplete) {
      this.turnCompleteReceived = true;
      this.flushTurnToHistory();
      if (!this.playback?.isPlaying()) {
        this.setState('listening');
        if (this.pendingGoAwayReconnect) {
          this.pendingGoAwayReconnect = false;
          void this.reconnectSession();
        }
      }
    }
  }

  private async runSingleToolCall(call: FunctionCall): Promise<Record<string, unknown>> {
    const args = (call.args ?? {}) as Record<string, unknown>;

    switch (call.name) {
      case 'salvar_memoria': {
        const conteudo = String(args.conteudo ?? '').trim();
        if (conteudo) {
          await window.cortana.addMemory(conteudo);
          this.callbacks.onNotice('Memória salva');
        }
        return { ok: Boolean(conteudo), salvo: conteudo };
      }

      case 'mostrar_diagrama': {
        const titulo = String(args.titulo ?? 'Diagrama').trim() || 'Diagrama';
        const rawSvg = String(args.svg ?? '');
        const legenda = typeof args.legenda === 'string' ? args.legenda.trim() : undefined;
        const cleanSvg = sanitizeSvg(rawSvg);
        window.cortana.showDiagram({ titulo, svg: cleanSvg, legenda });
        return { ok: true, exibido: true };
      }

      case 'listar_skills': {
        const items = await window.cortana.listSkills();
        return {
          ok: true,
          skills: items.map((s) => ({ id: s.id, titulo: s.title, resumo: s.summary })),
        };
      }

      case 'ler_skill':
        return window.cortana.readSkill(String(args.nome ?? ''));

      case 'listar_notas': {
        const items = await window.cortana.listNotes();
        return {
          ok: true,
          notas: items.map((n) => ({ id: n.id, titulo: n.title, resumo: n.summary })),
        };
      }

      case 'ler_nota':
        return window.cortana.readNote(String(args.nome ?? ''));

      case 'salvar_nota': {
        const res = await window.cortana.saveNote(
          String(args.nome ?? 'nota'),
          String(args.conteudo ?? ''),
          String(args.modo ?? 'substituir') === 'anexar' ? 'anexar' : 'substituir',
        );
        this.callbacks.onNotice('Nota atualizada');
        return res;
      }

      case 'criar_rotina': {
        const res = await window.cortana.createRoutine({
          title: String(args.titulo ?? 'Rotina'),
          prompt: String(args.prompt ?? ''),
          time: String(args.horario ?? ''),
          scheduleType: String(args.recorrencia ?? 'diaria') === 'uma_vez' ? 'once' : 'daily',
          skillName: args.skill ? String(args.skill) : undefined,
          noteName: args.nota ? String(args.nota) : undefined,
        });
        if (res.ok) {
          this.callbacks.onNotice('Rotina agendada');
        }
        return res;
      }

      case 'listar_rotinas': {
        const items = await window.cortana.listRoutines();
        return { ok: true, rotinas: items };
      }

      case 'alternar_rotina':
        return window.cortana.toggleRoutine(
          String(args.identificador ?? ''),
          Boolean(args.ativa),
        );

      case 'apagar_rotina':
        return window.cortana.deleteRoutine(String(args.identificador ?? ''));

      case 'chrome_abrir':
        return window.cortana.chromeAbrir(String(args.url ?? ''));

      case 'chrome_ler':
        return window.cortana.chromeLer();

      case 'chrome_clicar':
        return window.cortana.chromeClicar(Number(args.numero));

      case 'chrome_escrever':
        return window.cortana.chromeEscrever(
          Number(args.numero),
          String(args.texto ?? ''),
          Boolean(args.enviar),
        );

      case 'chrome_tecla':
        return window.cortana.chromeTecla(String(args.tecla ?? 'Enter'));

      case 'chrome_rolar':
        return window.cortana.chromeRolar(
          String(args.direcao ?? 'baixo') === 'cima' ? 'cima' : 'baixo',
          args.quantidade !== undefined ? Number(args.quantidade) : undefined,
        );

      case 'chrome_voltar':
        return window.cortana.chromeVoltar();

      case 'abrir_programa':
        return window.cortana.abrirPrograma(String(args.programa ?? ''));

      case 'operar_programa':
        return window.cortana.operarPrograma(
          args.programa ? String(args.programa) : undefined,
          String(args.tarefa ?? ''),
        );

      case 'abrir_pasta':
        return window.cortana.abrirPasta(String(args.pasta ?? ''));

      case 'abrir_no_navegador_padrao':
        return window.cortana.abrirNoNavegadorPadrao(String(args.url ?? ''));

      case 'salvar_arquivo_desktop':
        return window.cortana.salvarArquivoDesktop(
          String(args.nomeArquivo ?? 'nota-cortana.txt'),
          String(args.conteudo ?? ''),
        );

      case 'executar_acao_confirmada':
        return window.cortana.executeConfirmedAction();

      case 'cancelar_acao_pendente':
        return window.cortana.cancelPendingAction();

      case 'pedir_claude_code': {
        const res = await window.cortana.startClaudeCode(
          String(args.nome_projeto ?? 'site-cortana'),
          String(args.pedido ?? ''),
        );
        if (res.ok) {
          this.callbacks.onNotice('Claude Code trabalhando...');
        }
        return res;
      }

      case 'status_claude_code':
        return (await window.cortana.getClaudeCodeStatus()) as unknown as Record<string, unknown>;

      default:
        return { ok: false, erro: `Ferramenta desconhecida: ${call.name}` };
    }
  }

  private async handleToolCalls(calls: FunctionCall[]): Promise<void> {
    const responses = [];

    for (const call of calls) {
      let responsePayload: Record<string, unknown>;
      try {
        responsePayload = await this.runSingleToolCall(call);
      } catch (err) {
        responsePayload = {
          ok: false,
          erro: err instanceof Error ? err.message : String(err),
        };
      }

      responses.push({
        id: call.id,
        name: call.name,
        response: responsePayload,
        scheduling: FunctionResponseScheduling.WHEN_IDLE,
      });
    }

    if (responses.length > 0 && this.session && !this.userStopped) {
      try {
        this.session.sendToolResponse({ functionResponses: responses });
      } catch (err) {
        console.error('[cortana] Erro ao enviar resposta de ferramenta:', err);
      }
    }
  }

  private flushUserTurnToHistory(): void {
    const userText = this.transcript.userText.trim();
    if (!this.userTurnSaved && userText) {
      this.userTurnSaved = true;
      void window.cortana.appendHistory({ role: 'user', text: userText });
    }
  }

  private flushAssistantTurnToHistory(): void {
    const assistantText = this.transcript.assistantText.trim();
    if (!this.assistantTurnSaved && assistantText) {
      this.assistantTurnSaved = true;
      void window.cortana.appendHistory({
        role: 'assistant',
        text: assistantText,
        sources: this.transcript.sources,
      });
    }
  }

  private flushTurnToHistory(): void {
    this.flushUserTurnToHistory();
    this.flushAssistantTurnToHistory();
  }

  private async failWith(message: string): Promise<void> {
    this.userStopped = true;
    this.clearReconnectTimer();
    this.callbacks.onReconnectingChange(false);
    this.flushTurnToHistory();
    await this.cleanupAll();
    this.setState('error');
    this.callbacks.onError(message);
  }

  async stop(): Promise<void> {
    this.userStopped = true;
    this.clearReconnectTimer();
    this.callbacks.onReconnectingChange(false);
    this.flushTurnToHistory();
    await this.cleanupAll();
    this.callbacks.onInputLevel(0);
    this.setState('idle');
  }

  private async cleanupAll(): Promise<void> {
    this.stopVisionLoop();
    if (this.session) {
      const activeSession = this.session;
      this.session = null;
      try {
        activeSession.close();
      } catch {
        // Ignora erro ao fechar
      }
    }
    if (this.mic) {
      const activeMic = this.mic;
      this.mic = null;
      await activeMic.stop();
    }
    if (this.playback) {
      const activePlayback = this.playback;
      this.playback = null;
      await activePlayback.dispose();
    }
  }
}
