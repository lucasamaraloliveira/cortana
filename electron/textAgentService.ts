import {
  GoogleGenAI,
  Type,
  type Content,
  type FunctionCall,
  type FunctionDeclaration,
  type GenerateContentResponse,
  type Part,
} from '@google/genai';
import type { BrowserWindow } from 'electron';
import { getBrasiliaClock } from './brasiliaTime';
import {
  analisarTela,
  extrairTextoTela,
  operarPrograma,
  tirarPrint,
} from './computerUseService';
import { getAvailableKeys, markKeyCooldown, recordKeyUsage } from './keyPoolService';
import {
  cancelPendingConfirmation,
  executePendingConfirmation,
  getAbortSignal,
  getPendingConfirmation,
} from './safetyGate';
import {
  agendaCriarEvento,
  agendaListarEventos,
  agendaRemoverEvento,
  gmailEnviarEmail,
  gmailListarEmails,
  meetCriarReuniao,
} from './googleIntegrationService';
import { readNote, readSkill, saveNote } from './skillsNotesService';
import {
  addMemory,
  getMemories,
  getSettings,
  getWorkModes,
  searchPermanentMemory,
} from './storageService';
import {
  abrirNoNavegadorPadrao,
  abrirPasta,
  abrirPrograma,
  abrirSolucao,
  ajustarVolume,
  controlarMidia,
  copiarParaClipboard,
  lerClipboard,
  lerTextoSelecionado,
  minimizarTudo,
} from './systemService';
import { resolveGeminiApiKey } from './tokenService';
import { pesquisarWeb } from './webSearchService';
import { controlWindowByName, type WindowControlAction } from './winInput';

const TEXT_AGENT_MODEL_CHAIN = [
  'gemini-2.5-flash',
  'gemini-3-flash-preview',
  'gemini-3.8-flash',
];

let cachedTextModelIdx = 0;
const MAX_AGENT_STEPS = 8;

const TEXT_AGENT_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'abrir_programa',
    description:
      'Abre um programa do Windows ou foca a janela existente se já estiver aberto.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        programa: { type: Type.STRING, description: 'Nome do programa (ex.: chrome, spotify, vscode).' },
      },
      required: ['programa'],
    },
  },
  {
    name: 'operar_programa',
    description:
      'Foca/abre um programa do Windows e executa interações na interface (selecionar perfil do Chrome, clicar em botões, digitar em campos, usar guias já abertas).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        programa: {
          type: Type.STRING,
          description: 'Nome do aplicativo alvo (opcional se já estiver visível).',
        },
        tarefa: {
          type: Type.STRING,
          description: 'Descrição completa e clara do que fazer dentro do aplicativo.',
        },
      },
      required: ['tarefa'],
    },
  },
  {
    name: 'controlar_janela',
    description: 'Minimiza, maximiza, restaura ou foca uma janela aberta pelo título/nome.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        janela: { type: Type.STRING },
        acao: { type: Type.STRING, description: '"minimizar", "maximizar", "restaurar" ou "focar".' },
      },
      required: ['janela', 'acao'],
    },
  },
  {
    name: 'abrir_pasta',
    description: 'Abre uma pasta local no Explorador de Arquivos (ex.: downloads, documentos, desktop).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        pasta: { type: Type.STRING },
      },
      required: ['pasta'],
    },
  },
  {
    name: 'abrir_no_navegador_padrao',
    description: 'Abre uma URL no navegador padrão ou em navegador específico.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: { type: Type.STRING },
        navegador: { type: Type.STRING },
      },
      required: ['url'],
    },
  },
  {
    name: 'abrir_solucao',
    description: 'Abre um projeto, solução (.sln/.code-workspace) ou ferramenta do computador.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        alvo: { type: Type.STRING },
      },
      required: ['alvo'],
    },
  },
  {
    name: 'pesquisar_web',
    description: 'Pesquisa informações atuais na web e retorna links e trechos.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        consulta: { type: Type.STRING },
      },
      required: ['consulta'],
    },
  },
  {
    name: 'controlar_midia',
    description: 'Controla reprodução de mídia: "play_pause", "proxima", "anterior" ou "parar".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        acao: { type: Type.STRING },
      },
      required: ['acao'],
    },
  },
  {
    name: 'ajustar_volume',
    description: 'Controla o volume do Windows: "aumentar", "diminuir" ou "mutar".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        acao: { type: Type.STRING },
        passos: { type: Type.INTEGER },
      },
      required: ['acao'],
    },
  },
  {
    name: 'ler_clipboard',
    description: 'Lê o texto atual da área de transferência (Ctrl+C).',
  },
  {
    name: 'copiar_clipboard',
    description: 'Copia um texto para a área de transferência (Ctrl+C).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        texto: { type: Type.STRING },
      },
      required: ['texto'],
    },
  },
  {
    name: 'ler_texto_selecionado',
    description: 'Copia (Ctrl+C) e lê o texto atualmente selecionado em qualquer aplicativo.',
  },
  {
    name: 'minimizar_tudo',
    description: 'Minimiza todas as janelas e mostra a Área de Trabalho (Win+D).',
  },
  {
    name: 'tirar_print',
    description: 'Captura um print da tela, salva na Área de Trabalho e/ou copia para Ctrl+V.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        salvar_desktop: { type: Type.BOOLEAN },
        copiar_clipboard: { type: Type.BOOLEAN },
      },
    },
  },
  {
    name: 'extrair_texto_tela',
    description: 'Extrai texto ou erro visível na tela via OCR e copia para o Ctrl+C.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        alvo: { type: Type.STRING },
        copiar_clipboard: { type: Type.BOOLEAN },
      },
    },
  },
  {
    name: 'ver_tela',
    description: 'Analisa visualmente o que está na tela atual do usuário.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        pergunta: { type: Type.STRING },
      },
    },
  },
  {
    name: 'listar_modos',
    description: 'Lista os modos de trabalho rápidos configurados pelo usuário.',
  },
  {
    name: 'ativar_modo',
    description: 'Ativa um modo de trabalho rápido pelo nome ou ID.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        nome: { type: Type.STRING },
      },
      required: ['nome'],
    },
  },
  {
    name: 'ler_nota',
    description: 'Lê o conteúdo de uma nota (ex.: agenda).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        nome: { type: Type.STRING },
      },
      required: ['nome'],
    },
  },
  {
    name: 'salvar_nota',
    description: 'Cria ou atualiza uma nota.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        nome: { type: Type.STRING },
        conteudo: { type: Type.STRING },
        modo: { type: Type.STRING, description: '"substituir" ou "anexar".' },
      },
      required: ['nome', 'conteudo'],
    },
  },
  {
    name: 'ler_skill',
    description: 'Lê as instruções de uma skill pelo nome.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        nome: { type: Type.STRING },
      },
      required: ['nome'],
    },
  },
  {
    name: 'salvar_memoria',
    description: 'Salva uma informação permanente na memória da assistente.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        conteudo: { type: Type.STRING },
      },
      required: ['conteudo'],
    },
  },
  {
    name: 'consultar_memoria',
    description: 'Busca informações nas memórias e conversas passadas.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        consulta: { type: Type.STRING },
        limite: { type: Type.INTEGER },
      },
    },
  },
  {
    name: 'executar_acao_confirmada',
    description: 'Executa a ação pendente que aguardava confirmação ("sim") do usuário.',
  },
  {
    name: 'cancelar_acao_pendente',
    description: 'Cancela a ação pendente caso o usuário diga "não" ou "cancelar".',
  },
  {
    name: 'pedir_claude_code',
    description: 'Aciona o Claude Code em segundo plano para criar um site ou app.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        nome_projeto: { type: Type.STRING },
        pedido: { type: Type.STRING },
      },
      required: ['nome_projeto', 'pedido'],
    },
  },
  {
    name: 'aguardar_segundos',
    description: 'Aguarda alguns segundos entre duas etapas encadeadas (máximo 15s).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        segundos: { type: Type.NUMBER },
      },
      required: ['segundos'],
    },
  },
  {
    name: 'gmail_listar_emails',
    description: 'Lista e-mails recentes do Gmail conectado em segundo plano e retorna totalNaCaixa (padrão 25).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        consulta: { type: Type.STRING },
        limite: { type: Type.INTEGER },
      },
    },
  },
  {
    name: 'gmail_enviar_email',
    description: 'Envia um e-mail pelo Gmail conectado (passa por confirmação antes de enviar).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        para: { type: Type.STRING },
        assunto: { type: Type.STRING },
        corpo: { type: Type.STRING },
      },
      required: ['para', 'assunto', 'corpo'],
    },
  },
  {
    name: 'agenda_listar_eventos',
    description: 'Lista próximos compromissos no Google Agenda conectado.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        dias: { type: Type.INTEGER },
        limite: { type: Type.INTEGER },
      },
    },
  },
  {
    name: 'agenda_criar_evento',
    description: 'Cria um evento no Google Agenda conectado (opcionalmente com link Google Meet).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        titulo: { type: Type.STRING },
        inicio_iso: { type: Type.STRING },
        fim_iso: { type: Type.STRING },
        descricao: { type: Type.STRING },
        criar_meet: { type: Type.BOOLEAN },
      },
      required: ['titulo', 'inicio_iso'],
    },
  },
  {
    name: 'agenda_remover_evento',
    description:
      'Remove/exclui um evento específico do Google Agenda conectado em segundo plano (passa por confirmação antes de apagar).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        titulo_ou_id: { type: Type.STRING },
        data: { type: Type.STRING },
      },
      required: ['titulo_ou_id'],
    },
  },
  {
    name: 'meet_criar_reuniao',
    description: 'Cria uma reunião no Google Meet e copia o link para o Ctrl+C.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        titulo: { type: Type.STRING },
        inicio_iso: { type: Type.STRING },
        duracao_minutos: { type: Type.INTEGER },
      },
    },
  },
];

interface CandidateKey {
  id: string;
  key: string;
}

function getCandidateKeys(): CandidateKey[] {
  const available = getAvailableKeys();
  if (available.length > 0) {
    return available.map((item) => ({ id: item.id, key: item.key }));
  }
  const fallback = resolveGeminiApiKey();
  return fallback ? [{ id: '', key: fallback }] : [];
}

function classifyError(err: unknown): {
  isQuota: boolean;
  isAuth: boolean;
  isModelError: boolean;
  message: string;
} {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : undefined;

  const isAuth =
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated') ||
    lower.includes('unauthorized');

  const isQuota =
    !isAuth &&
    (status === 429 ||
      lower.includes('resource_exhausted') ||
      lower.includes('quota') ||
      lower.includes('limit: 0') ||
      lower.includes('rate limit') ||
      lower.includes('too many requests'));

  const isModelError =
    !isAuth &&
    !isQuota &&
    (status === 404 ||
      status === 400 ||
      lower.includes('not_found') ||
      lower.includes('not found') ||
      lower.includes('unsupported') ||
      lower.includes('not supported') ||
      lower.includes('invalid argument'));

  return { isQuota, isAuth, isModelError, message: raw };
}

async function generateWithFallback(
  candidateKeys: CandidateKey[],
  startKeyIdx: number,
  startModelIdx: number,
  contents: Content[],
  systemInstruction: string,
): Promise<{
  response: GenerateContentResponse;
  keyIdx: number;
  modelIdx: number;
}> {
  let lastErr: unknown = new Error('Nenhuma chave Gemini disponível.');

  for (let kIdx = startKeyIdx; kIdx < candidateKeys.length; kIdx += 1) {
    const candidate = candidateKeys[kIdx];
    const ai = new GoogleGenAI({ apiKey: candidate.key });
    const firstModel = kIdx === startKeyIdx ? startModelIdx : 0;
    let keyQuotaBlocked = false;

    for (let mIdx = firstModel; mIdx < TEXT_AGENT_MODEL_CHAIN.length; mIdx += 1) {
      if (getAbortSignal().aborted) {
        throw new Error('EMERGENCY_STOP');
      }
      const model = TEXT_AGENT_MODEL_CHAIN[mIdx];
      try {
        const response = await ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
            tools: [{ functionDeclarations: TEXT_AGENT_DECLARATIONS }],
          },
        });
        recordKeyUsage(candidate.id, 'computer_use');
        return { response, keyIdx: kIdx, modelIdx: mIdx };
      } catch (err) {
        lastErr = err;
        const info = classifyError(err);
        if (info.isAuth) {
          if (candidate.id) markKeyCooldown(candidate.id, info.message, 'auth');
          break;
        }
        if (info.isQuota) {
          if (candidate.id) markKeyCooldown(candidate.id, info.message, 'quota');
          keyQuotaBlocked = true;
          break;
        }
        if (info.isModelError) {
          continue;
        }
        throw err;
      }
    }

    if (keyQuotaBlocked) continue;
  }

  throw lastErr;
}

export interface TextAgentOptions {
  prompt: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  onStep: (stepText: string) => void;
  anchorWindow?: BrowserWindow | null;
  activateWorkMode: (nameOrId: string) => Promise<Record<string, unknown>>;
  startClaudeCode: (nomeProjeto: string, pedido: string) => Promise<Record<string, unknown>>;
}

export interface TextAgentResult {
  ok: boolean;
  reply?: string;
  usedAi?: boolean;
  stepsExecuted?: number;
  fallbackToLocal?: boolean;
  erro?: string;
}

export async function runTextAgent(options: TextAgentOptions): Promise<TextAgentResult> {
  const candidateKeys = getCandidateKeys();
  if (candidateKeys.length === 0) {
    return {
      ok: false,
      fallbackToLocal: true,
      erro: 'Nenhuma chave Gemini ativa para o Modo Texto com IA.',
    };
  }

  const settings = getSettings();
  const clock = getBrasiliaClock();
  const memories = getMemories().slice(0, 15);
  const pending = getPendingConfirmation();

  const systemInstruction = [
    `Você é ${settings.assistantName || 'Cortana'}, assistente desktop pessoal no Windows.`,
    settings.userName
      ? `O usuário se chama "${settings.userName}". Use o nome dele naturalmente quando apropriado.`
      : '',
    `Horário oficial de Brasília: ${clock.timeHM} (${clock.weekday}, ${clock.dateBR}).`,
    'Você está no Modo Texto (chat rápido com integração total ao sistema).',
    'COMANDOS ENCADEADOS E COMPLEXOS: Quando o usuário pedir várias ações em sequência (ex.: "abre o chrome e seleciona o perfil Lucas", "lê o texto selecionado, traduz e copia", "ativa modo foco e pausa a música"), planeje e execute todas as etapas usando as ferramentas disponíveis até completar tudo.',
    'INTEGRAÇÕES GOOGLE SILENCIOSAS: Gmail, Google Agenda e Google Meet rodam internamente em segundo plano sem abrir navegador. Nunca abra navegador para confirmar agendamento/e-mail; responda direto ao usuário usando totalNaCaixa para contagem de e-mails e devolvendo o link no Meet sem abrir a janela (salvo se o usuário pedir para abrir ou salvar em arquivo/nota).',
    'INTERAÇÕES DENTRO DE APPS: Para selecionar perfil do Chrome, clicar em botões, preencher campos ou interagir com uma janela/guia já aberta, use operar_programa(programa, tarefa) — ele foca a janela existente sem abrir outra instância.',
    pending
      ? `HÁ UMA AÇÃO AGUARDANDO CONFIRMAÇÃO: "${pending.description}". Se o usuário responder confirmando ("sim", "pode", "confirmo"), chame executar_acao_confirmada. Se recusar, chame cancelar_acao_pendente.`
      : '',
    'SEGURANÇA: Se uma ferramenta retornar blockedBySafetyGate=true, PARE imediatamente e peça confirmação clara ao usuário.',
    'VERACIDADE: Nunca diga que uma ação foi executada antes de receber ok=true da ferramenta. Se alguma etapa falhar, informe o erro real de forma direta e curta em português do Brasil.',
    memories.length > 0
      ? `Memórias do usuário: ${memories.map((m) => m.content).join(' | ')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const contents: Content[] = options.history.slice(-8).map((item) => ({
    role: item.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: item.text }],
  }));
  contents.push({
    role: 'user',
    parts: [{ text: options.prompt }],
  });

  let activeKeyIdx = 0;
  let activeModelIdx = cachedTextModelIdx;
  let stepsExecuted = 0;

  try {
    for (let step = 0; step < MAX_AGENT_STEPS; step += 1) {
      const res = await generateWithFallback(
        candidateKeys,
        activeKeyIdx,
        activeModelIdx,
        contents,
        systemInstruction,
      );
      activeKeyIdx = res.keyIdx;
      activeModelIdx = res.modelIdx;
      cachedTextModelIdx = res.modelIdx;

      const candidateContent = res.response.candidates?.[0]?.content;
      if (candidateContent) {
        contents.push(candidateContent);
      }

      const calls = res.response.functionCalls;
      if (!calls || calls.length === 0) {
        const reply = res.response.text?.trim() || 'Pronto!';
        return {
          ok: true,
          reply,
          usedAi: true,
          stepsExecuted,
        };
      }

      const responseParts: Part[] = [];
      for (const call of calls) {
        if (getAbortSignal().aborted) {
          return { ok: false, erro: 'Ação interrompida (Ctrl+Alt+P).' };
        }
        const toolResult = await executeSingleTextTool(call, options);
        stepsExecuted += 1;
        responseParts.push({
          functionResponse: {
            id: call.id,
            name: call.name,
            response: toolResult,
          },
        });
      }

      contents.push({
        role: 'user',
        parts: responseParts,
      });
    }

    return {
      ok: true,
      reply: 'Concluí o máximo de etapas encadeadas para este pedido.',
      usedAi: true,
      stepsExecuted,
    };
  } catch (err) {
    const info = classifyError(err);
    if (info.isQuota || info.isAuth) {
      return {
        ok: false,
        fallbackToLocal: true,
        erro: info.message,
      };
    }
    return {
      ok: false,
      fallbackToLocal: true,
      erro: info.message || 'Falha no agente de texto.',
    };
  }
}

async function executeSingleTextTool(
  call: FunctionCall,
  options: TextAgentOptions,
): Promise<Record<string, unknown>> {
  const args = (call.args ?? {}) as Record<string, unknown>;
  const stepNotify = (msg: string) => options.onStep(msg);

  switch (call.name) {
    case 'abrir_programa': {
      const prog = String(args.programa ?? '');
      stepNotify(`Abrindo "${prog}"...`);
      return abrirPrograma(prog, stepNotify);
    }

    case 'operar_programa': {
      const prog = typeof args.programa === 'string' ? args.programa : undefined;
      const tarefa = String(args.tarefa ?? '');
      stepNotify(`Operando ${prog || 'janela'}: ${tarefa.slice(0, 42)}...`);
      return operarPrograma(prog, tarefa, stepNotify);
    }

    case 'controlar_janela': {
      const janela = String(args.janela ?? '');
      const rawAcao = String(args.acao ?? 'focar').toLowerCase();
      const acao: WindowControlAction =
        rawAcao === 'minimizar' ||
        rawAcao === 'maximizar' ||
        rawAcao === 'restaurar' ||
        rawAcao === 'focar'
          ? rawAcao
          : 'focar';
      stepNotify(`${acao} janela "${janela}"...`);
      return controlWindowByName(janela, acao);
    }

    case 'abrir_pasta': {
      const pasta = String(args.pasta ?? '');
      stepNotify(`Abrindo pasta "${pasta}"...`);
      return abrirPasta(pasta, stepNotify);
    }

    case 'abrir_no_navegador_padrao': {
      const url = String(args.url ?? '');
      const nav = typeof args.navegador === 'string' ? args.navegador : undefined;
      stepNotify(`Abrindo ${url}...`);
      return abrirNoNavegadorPadrao(url, nav);
    }

    case 'abrir_solucao': {
      const alvo = String(args.alvo ?? '');
      stepNotify(`Abrindo solução "${alvo}"...`);
      return abrirSolucao(alvo);
    }

    case 'pesquisar_web': {
      const q = String(args.consulta ?? '');
      stepNotify(`Pesquisando "${q.slice(0, 40)}"...`);
      return pesquisarWeb(q);
    }

    case 'controlar_midia': {
      const raw = String(args.acao ?? 'play_pause').toLowerCase();
      const acao =
        raw === 'proxima' || raw === 'anterior' || raw === 'parar' ? raw : 'play_pause';
      stepNotify(`Controlando mídia (${acao})...`);
      return controlarMidia(acao);
    }

    case 'ajustar_volume': {
      const raw = String(args.acao ?? 'mutar').toLowerCase();
      const acao = raw === 'aumentar' || raw === 'diminuir' ? raw : 'mutar';
      const passos = typeof args.passos === 'number' ? args.passos : 3;
      stepNotify(`Ajustando volume (${acao})...`);
      return ajustarVolume(acao, passos);
    }

    case 'ler_clipboard':
      stepNotify('Lendo área de transferência...');
      return lerClipboard();

    case 'copiar_clipboard':
      stepNotify('Copiando para área de transferência...');
      return copiarParaClipboard(String(args.texto ?? ''));

    case 'ler_texto_selecionado':
      stepNotify('Copiando e lendo texto selecionado...');
      return lerTextoSelecionado();

    case 'minimizar_tudo':
      stepNotify('Minimizando janelas...');
      return minimizarTudo();

    case 'tirar_print':
      stepNotify('Capturando print da tela...');
      return tirarPrint(
        args.salvar_desktop !== false,
        args.copiar_clipboard !== false,
        options.anchorWindow,
      );

    case 'extrair_texto_tela':
      stepNotify('Extraindo texto da tela...');
      return extrairTextoTela(
        typeof args.alvo === 'string' ? args.alvo : undefined,
        args.copiar_clipboard !== false,
        options.anchorWindow,
      );

    case 'ver_tela':
      stepNotify('Analisando tela...');
      return analisarTela(
        typeof args.pergunta === 'string' ? args.pergunta : undefined,
        options.anchorWindow,
      );

    case 'listar_modos': {
      const modos = getWorkModes();
      return { ok: true, modos };
    }

    case 'ativar_modo': {
      const nome = String(args.nome ?? '');
      stepNotify(`Ativando modo "${nome}"...`);
      return options.activateWorkMode(nome);
    }

    case 'ler_nota': {
      const nome = String(args.nome ?? 'agenda');
      const doc = readNote(nome);
      if (!doc) return { ok: false, vazia: true, erro: `Nota "${nome}" não encontrada.` };
      return { ok: true, titulo: doc.title, conteudo: doc.content };
    }

    case 'salvar_nota': {
      const nome = String(args.nome ?? 'nota');
      const conteudo = String(args.conteudo ?? '');
      const modo = args.modo === 'anexar' ? 'anexar' : 'substituir';
      const doc = saveNote(nome, conteudo, modo);
      return { ok: true, titulo: doc.title, arquivo: doc.filename };
    }

    case 'ler_skill': {
      const nome = String(args.nome ?? '');
      const doc = readSkill(nome);
      if (!doc) return { ok: false, erro: `Skill "${nome}" não encontrada.` };
      return { ok: true, titulo: doc.title, conteudo: doc.content };
    }

    case 'salvar_memoria': {
      const item = addMemory(String(args.conteudo ?? ''));
      return { ok: true, item };
    }

    case 'consultar_memoria':
      return searchPermanentMemory(
        typeof args.consulta === 'string' ? args.consulta : '',
        typeof args.limite === 'number' ? args.limite : 20,
      ) as unknown as Record<string, unknown>;

    case 'executar_acao_confirmada':
      return executePendingConfirmation();

    case 'cancelar_acao_pendente':
      return cancelPendingConfirmation();

    case 'pedir_claude_code':
      stepNotify('Acionando Claude Code...');
      return options.startClaudeCode(
        String(args.nome_projeto ?? 'site-cortana'),
        String(args.pedido ?? ''),
      );

    case 'aguardar_segundos': {
      const sec = Math.max(0.2, Math.min(15, Number(args.segundos ?? 1)));
      stepNotify(`Aguardando ${sec}s...`);
      await new Promise((r) => setTimeout(r, Math.round(sec * 1000)));
      return { ok: true, aguardouSegundos: sec };
    }

    case 'gmail_listar_emails':
      stepNotify('Consultando Gmail...');
      return gmailListarEmails(
        typeof args.consulta === 'string' ? args.consulta : undefined,
        typeof args.limite === 'number' ? args.limite : 25,
      );

    case 'gmail_enviar_email':
      stepNotify(`Preparando e-mail para ${String(args.para ?? '')}...`);
      return gmailEnviarEmail(
        String(args.para ?? ''),
        String(args.assunto ?? ''),
        String(args.corpo ?? ''),
      );

    case 'agenda_listar_eventos':
      stepNotify('Consultando Google Agenda...');
      return agendaListarEventos(
        typeof args.dias === 'number' ? args.dias : 7,
        typeof args.limite === 'number' ? args.limite : 10,
      );

    case 'agenda_criar_evento':
      stepNotify(`Agendando "${String(args.titulo ?? '')}" no Google Agenda...`);
      return agendaCriarEvento(
        String(args.titulo ?? ''),
        String(args.inicio_iso ?? ''),
        typeof args.fim_iso === 'string' ? args.fim_iso : undefined,
        typeof args.descricao === 'string' ? args.descricao : undefined,
        Boolean(args.criar_meet),
      );

    case 'agenda_remover_evento':
      stepNotify(`Removendo "${String(args.titulo_ou_id ?? '')}" do Google Agenda...`);
      return agendaRemoverEvento(
        String(args.titulo_ou_id ?? ''),
        typeof args.data === 'string' ? args.data : undefined,
      );

    case 'meet_criar_reuniao':
      stepNotify('Criando reunião no Google Meet...');
      return meetCriarReuniao(
        typeof args.titulo === 'string' ? args.titulo : undefined,
        typeof args.inicio_iso === 'string' ? args.inicio_iso : undefined,
        typeof args.duracao_minutos === 'number' ? args.duracao_minutos : 30,
      );

    default:
      return { ok: false, erro: `Ferramenta desconhecida: ${call.name}` };
  }
}
