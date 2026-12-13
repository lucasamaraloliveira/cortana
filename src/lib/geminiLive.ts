import {
  Behavior,
  FunctionResponseScheduling,
  GoogleGenAI,
  Modality,
  Type,
  type FunctionCall,
  type FunctionDeclaration,
  type GroundingChunk,
  type LiveServerMessage,
  type Session,
  type Tool,
} from '@google/genai';
import type {
  BrasiliaClockInfo,
  ClaudeCodeDonePayload,
  CortanaSettings,
  CortanaState,
  HistoryItem,
  MarkdownDocItem,
  MemoryItem,
  RoutineExecutionPayload,
  SourceCitation,
  TokenResponse,
  TranscriptState,
} from '../types';
import { MicCaptureEngine, PcmPlaybackEngine } from './audio';
import { formatBrasiliaDateTime, getBrasiliaClock } from './brasiliaTime';
import { translateCortanaError } from './errors';
import { pickPersonalizedGreeting } from './greetings';
import { sanitizeSvg } from './sanitizeSvg';

const LIVE_MODEL_CHAIN = [
  'gemini-2.5-flash-native-audio-latest',
  'gemini-3.1-flash-live-preview',
  'gemini-4-live',
  'gemini-3.8-live',
];
const LAST_MODEL_STORAGE_KEY = 'cortana:lastWorkingLiveModel';
const RECONNECT_DELAYS_MS = [800, 1600, 3200, 5000];
const VISION_INTERVAL_MS = 1000;
const SETUP_TIMEOUT_MS = 6500;

function getPreferredModelStartIndex(): number {
  try {
    const saved = window.localStorage?.getItem(LAST_MODEL_STORAGE_KEY);
    if (saved) {
      const idx = LIVE_MODEL_CHAIN.indexOf(saved);
      if (idx >= 0) return idx;
    }
  } catch {
    // Ignora acesso ao localStorage
  }
  return 0;
}

function savePreferredModel(model: string): void {
  try {
    window.localStorage?.setItem(LAST_MODEL_STORAGE_KEY, model);
  } catch {
    // Ignora acesso ao localStorage
  }
}

const FATAL_TOKEN_CODES = new Set([
  'MISSING_KEY',
  'AUTH_REJECTED',
]);

class LiveSetupError extends Error {
  readonly closeCode?: number;
  readonly rawError: unknown;

  constructor(rawError: unknown, closeCode?: number) {
    const msg = rawError instanceof Error ? rawError.message : String(rawError ?? 'Live setup failed');
    super(msg);
    this.name = 'LiveSetupError';
    this.closeCode = closeCode;
    this.rawError = rawError;
  }
}

const CORTANA_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
      {
        name: 'salvar_memoria',
        description:
          'Salva na memória permanente da Cortana uma informação ou preferência que o usuário pediu para lembrar ("lembra que...").',
        behavior: Behavior.BLOCKING,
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
        name: 'consultar_memoria',
        description:
          'Consulta a memória permanente completa da Cortana (todas as conversas passadas e memórias salvas). Use sempre que precisar resgatar algo conversado antes, datas, nomes, decisões ou contexto anterior.',
        behavior: Behavior.BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            consulta: {
              type: Type.STRING,
              description:
                'Palavras-chave, assunto, nome ou data (DD/MM/AAAA) para buscar. Deixe vazio para obter as memórias e conversas mais recentes.',
            },
            limite: {
              type: Type.INTEGER,
              description: 'Quantidade máxima de resultados (padrão 20).',
            },
          },
        },
      },
      {
        name: 'consultar_horario_brasilia',
        description:
          'Consulta silenciosamente a data, dia da semana, hora exata atual no fuso horário oficial de Brasília (America/Sao_Paulo) e a saudação adequada (Bom dia, Boa tarde ou Boa noite), sem exibir qualquer highlight na tela.',
        behavior: Behavior.BLOCKING,
      },
      {
        name: 'mostrar_diagrama',
        description:
          'Mostra um cartão flutuante ao lado da esfera com um diagrama simples em SVG enquanto você explica o assunto falando.',
        behavior: Behavior.BLOCKING,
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
        behavior: Behavior.BLOCKING,
      },
      {
        name: 'ler_skill',
        description:
          'Lê o arquivo .md de uma skill pelo nome ou título (ex.: "Bom dia", "Criar site", "Responder comentário").',
        behavior: Behavior.BLOCKING,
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
        behavior: Behavior.BLOCKING,
      },
      {
        name: 'ler_nota',
        description:
          'Lê o conteúdo de uma nota pelo nome (ex.: "agenda"). Use sempre antes de falar compromissos.',
        behavior: Behavior.BLOCKING,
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
        behavior: Behavior.BLOCKING,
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
        behavior: Behavior.BLOCKING,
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
        behavior: Behavior.BLOCKING,
      },
      {
        name: 'alternar_rotina',
        description: 'Pausa ou retoma uma rotina pelo título ou id.',
        behavior: Behavior.BLOCKING,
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
        behavior: Behavior.BLOCKING,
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
          'Abre um endereço (URL) no Chrome dedicado da Cortana (ou foca e reutiliza a aba já aberta se esse site/aplicativo já estiver aberto, sem abrir nova aba) e devolve o texto da página e a lista numerada de elementos clicáveis/preenchíveis.',
        behavior: Behavior.BLOCKING,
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
        behavior: Behavior.BLOCKING,
      },
      {
        name: 'chrome_clicar',
        description:
          'Clica em um botão ou link no Chrome da Cortana usando o número devolvido por chrome_ler.',
        behavior: Behavior.BLOCKING,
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
        behavior: Behavior.BLOCKING,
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
        behavior: Behavior.BLOCKING,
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
        behavior: Behavior.BLOCKING,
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
        behavior: Behavior.BLOCKING,
      },
      {
        name: 'abrir_programa',
        description:
          'Abre um programa do Windows (ex.: Spotify, Bloco de Notas, Calculadora, Paint) — ou apenas foca a janela existente caso ele já esteja aberto em execução na barra de tarefas, sem abrir uma nova instância.',
        behavior: Behavior.BLOCKING,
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
          'Foca um programa já aberto no Windows (ou abre se ainda não estiver em execução) e opera dentro dessa mesma janela usando o operador Computer Use.',
        behavior: Behavior.BLOCKING,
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
        behavior: Behavior.BLOCKING,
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
        description:
          'Abre um site no navegador normal padrão do usuário (fora do Chrome da Cortana). NUNCA use quando você precisa interagir com a página ou quando o aplicativo já estiver aberto em uma aba do Chrome da Cortana.',
        behavior: Behavior.BLOCKING,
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
        behavior: Behavior.BLOCKING,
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
        behavior: Behavior.BLOCKING,
      },
      {
        name: 'cancelar_acao_pendente',
        description:
          'Cancela e descarta a ação sensível que estava aguardando confirmação quando o usuário disser não.',
        behavior: Behavior.BLOCKING,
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
        name: 'pesquisar_web',
        description:
          'Pesquisa na web em tempo real (previsão do tempo, notícias, cotações e fatos atuais) e retorna resultados com links de fontes.',
        behavior: Behavior.BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            consulta: {
              type: Type.STRING,
              description: 'Termo de busca claro em português (ex.: "previsão do tempo São Paulo hoje").',
            },
          },
          required: ['consulta'],
        },
      },
      {
        name: 'ver_tela',
        description:
          'Captura e analisa o que está aparecendo na tela do usuário agora (janelas abertas, textos, mensagens de erro, botões ou modais). Use sempre que o usuário perguntar sobre algo na tela ou quando precisar enxergar a tela sem visão contínua ligada.',
        behavior: Behavior.BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            pergunta: {
              type: Type.STRING,
              description: 'Foco específico do que observar ou responder sobre a tela (opcional).',
            },
          },
        },
      },
      {
        name: 'alternar_visao_tela',
        description:
          'Liga ou desliga o compartilhamento contínuo da tela em tempo real com a Cortana. O highlight visual acompanha apenas a janela ativa, a menos que tela_inteira=true seja explicitamente pedido.',
        behavior: Behavior.BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            ativa: {
              type: Type.BOOLEAN,
              description: 'true para ligar a visão contínua da tela, false para desligar.',
            },
            tela_inteira: {
              type: Type.BOOLEAN,
              description:
                'true SOMENTE quando o usuário pedir explicitamente para destacar/ver a tela inteira do computador; false (padrão) mantém o highlight apenas nas janelas ativas.',
            },
          },
          required: ['ativa'],
        },
      },
      {
        name: 'controlar_janela',
        description:
          'Minimiza, maximiza, restaura ou traz para frente uma janela aberta no Windows pelo título ou nome do programa (ex.: "Segurança do Windows", "Chrome", "Toongas").',
        behavior: Behavior.BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            janela: {
              type: Type.STRING,
              description: 'Título ou nome da janela/programa.',
            },
            acao: {
              type: Type.STRING,
              description: '"minimizar", "maximizar", "restaurar" ou "focar".',
            },
          },
          required: ['janela', 'acao'],
        },
      },
      {
        name: 'status_claude_code',
        description:
          'Verifica o andamento atual do Claude Code caso o usuário pergunte enquanto o projeto está sendo criado.',
        behavior: Behavior.BLOCKING,
      },
      {
        name: 'controlar_midia',
        description:
          'Controla instantaneamente a reprodução de mídia/música no Windows (play/pause, próxima faixa, faixa anterior, parar) sem abrir nenhum programa.',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            acao: {
              type: Type.STRING,
              description: '"play_pause", "proxima", "anterior" ou "parar".',
            },
          },
          required: ['acao'],
        },
      },
      {
        name: 'ajustar_volume',
        description:
          'Aumenta, diminui ou silencia/muta instantaneamente o volume do Windows.',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            acao: {
              type: Type.STRING,
              description: '"aumentar", "diminuir" ou "mutar".',
            },
            passos: {
              type: Type.INTEGER,
              description: 'Quantidade de passos ao aumentar ou diminuir (padrão 3).',
            },
          },
          required: ['acao'],
        },
      },
      {
        name: 'ler_clipboard',
        description:
          'Lê instantaneamente o texto que está na área de transferência (Ctrl+C) do usuário.',
        behavior: Behavior.NON_BLOCKING,
      },
      {
        name: 'copiar_clipboard',
        description:
          'Copia um texto diretamente para a área de transferência (Ctrl+C) do Windows.',
        behavior: Behavior.NON_BLOCKING,
        parameters: {
          type: Type.OBJECT,
          properties: {
            texto: {
              type: Type.STRING,
              description: 'Texto a ser copiado para a área de transferência.',
            },
          },
          required: ['texto'],
        },
      },
      {
        name: 'minimizar_tudo',
        description:
          'Minimiza todas as janelas e mostra a Área de Trabalho instantaneamente (Win+D).',
        behavior: Behavior.NON_BLOCKING,
      },
];

function buildCortanaTools(includeGoogleSearch: boolean): Tool[] {
  if (includeGoogleSearch) {
    return [
      { googleSearch: {} },
      { functionDeclarations: CORTANA_FUNCTION_DECLARATIONS },
    ];
  }
  return [{ functionDeclarations: CORTANA_FUNCTION_DECLARATIONS }];
}

export interface CortanaClientCallbacks {
  onStateChange: (state: CortanaState) => void;
  onTranscriptChange: (transcript: TranscriptState) => void;
  onError: (message: string) => void;
  onInputLevel: (level: number) => void;
  onReconnectingChange: (reconnecting: boolean) => void;
  onNotice: (message: string) => void;
  onVisionChange?: (enabled: boolean, fullScreen?: boolean) => void;
  onQuotaExhausted: (message: string) => void;
}

function buildSystemInstruction(
  memories: MemoryItem[],
  skills: MarkdownDocItem[],
  history: HistoryItem[],
  clock: BrasiliaClockInfo,
  assistantName = 'Cortana',
  userName = '',
): string {
  const safeName = assistantName.trim() || 'Cortana';
  const safeUserName = userName.trim();
  const isDefaultCortana = safeName.toLowerCase() === 'cortana';

  const identityRule = isDefaultCortana
    ? 'Você é a Cortana, assistente de voz pessoal no desktop Windows do usuário.'
    : `Você é "${safeName}", assistente de voz pessoal de IA no desktop Windows do usuário. O usuário escolheu chamar você de "${safeName}"; atenda e apresente-se sempre como "${safeName}" e nunca se chame de Cortana.`;

  const userRule = safeUserName
    ? `Nome do usuário: "${safeUserName}". Respeite e use o nome "${safeUserName}" naturalmente em saudações ("Bom dia, ${safeUserName}", "Boa tarde, ${safeUserName}", "Boa noite, ${safeUserName}"), check-ins ("Como você está hoje, ${safeUserName}?") e ao atender pedidos como sua assistente pessoal dedicada.`
    : 'Trate o usuário de forma próxima, pessoal e acolhedora.';

  const base = [
    identityRule,
    userRule,
    'Fale sempre em português do Brasil natural e fluente.',
    'Personalidade: educada, direta, acolhedora e com um humor seco sutil e elegante.',
    'Estilo de resposta e VELOCIDADE: respostas extremamente rápidas, curtas e objetivas, como numa conversa falada ágil. Nunca enrole.',
    'Execução alinhada de ações: NUNCA diga que uma ação foi concluída, aberta, clicada, pesquisada ou executada antes de receber o retorno ok=true da ferramenta correspondente. Só confirme ou relate o resultado depois que a ferramenta terminar e devolver o resultado real. Se a ferramenta retornar ok=false ou blockedBySafetyGate=true, informe exatamente o que aconteceu sem fingir que deu certo.',
    'Nunca use listas longas, markdown, asteriscos ou explicações prolixas a menos que peçam explicitamente.',
    'Se o usuário interromper você, pare naturalmente e responda ao que ele acabou de dizer.',
    `Fuso horário oficial obrigatório: Horário de Brasília (America/Sao_Paulo). Horário oficial de Brasília validado no início desta sessão: ${clock.timeHM} de ${clock.weekday}, ${clock.dateBR} (saudação do período: ${clock.greeting}). Respeite rigorosamente o horário de Brasília em saudações (05:00-11:59 Bom dia, 12:00-17:59 Boa tarde, 18:00-04:59 Boa noite), horários, datas e rotinas. Em sessões longas ou sempre que precisar conferir o relógio, chame consultar_horario_brasilia silenciosamente.`,
    'Visão de tela: quando receber quadros da tela, saiba que a esfera brilhante flutuante (e um eventual cartão flutuante de diagrama ao lado) são você mesma. Não descreva a si mesma; foque no restante da tela, programas abertos, textos selecionados ou erros. Sempre que o usuário perguntar sobre algo que está na tela ("você consegue ver...", "como resolver esse erro aqui", "o que tem aberto") e você não tiver um quadro nítido e recente, chame ver_tela imediatamente. Se pedir para ligar ou desligar a visão contínua da tela, chame alternar_visao_tela (mantendo tela_inteira=false por padrão para destacar apenas a janela ativa, usando tela_inteira=true só se pedirem a tela inteira).',
    'Busca na web: para perguntas sobre hoje, previsão do tempo, notícias ou fatos atuais, use a ferramenta pesquisar_web (ou a Busca do Google se disponível) e diga de onde tirou a informação.',
    `Memória permanente de conversas: tudo o que é conversado com o usuário é salvo permanentemente (${history.length} mensagens arquivadas até este momento). Quando o usuário disser "lembra que..." ou pedir para guardar algo específico, chame salvar_memoria. Sempre que precisar relembrar ou verificar qualquer conversa anterior, decisão, nome ou assunto que não esteja no resumo recente abaixo, chame consultar_memoria(consulta) antes de responder.`,
    'Skills e Notas: você tem acesso a arquivos de skills (instruções) e notas do usuário. Quando o assunto pedir uma skill, chame ler_skill(nome) antes de responder. Quando o usuário pedir para anotar, ler ou atualizar algo em nota, use ler_nota e salvar_nota. Nunca invente compromissos que não estejam na nota "agenda".',
    'Rotinas agendadas: quando o usuário pedir para agendar uma tarefa recorrente ou em horário marcado (ex.: "todo dia às 9 da manhã..."), chame criar_rotina (horário de Brasília). Para consultar, pausar, retomar ou apagar rotinas, use listar_rotinas, alternar_rotina e apagar_rotina.',
    'Claude Code: quando o usuário pedir para o Claude Code criar um site ou app (ex.: "pede pro Claude Code criar um site de uma cafeteria"), leia a skill criar-site se precisar de referência e chame pedir_claude_code(nome_projeto, pedido). Avise que o Claude Code começou em segundo plano e continue conversando normalmente enquanto ele trabalha.',
    'Diagramas: quando o usuário pedir para explicar algo com um desenho ou diagrama, chame mostrar_diagrama com um SVG claro e continue explicando falando.',
    'Mãos no Chrome da Cortana: para navegar e fazer tarefas na web com as contas do usuário, use chrome_abrir, chrome_ler, chrome_clicar, chrome_escrever, chrome_tecla, chrome_rolar e chrome_voltar. Use sempre os números retornados por chrome_ler para clicar e preencher. REGRA DE ABA ÚNICA: se o usuário pedir para interagir com um site ou aplicativo web que você ou ele já abriu em uma aba, NUNCA abra outra aba nem chame abrir_no_navegador_padrao; chame chrome_ler para ler a aba atual (ou chrome_abrir apenas para focar a aba já aberta daquele site) e execute as tarefas diretamente nessa mesma aba.',
    'Tarefas de vários passos: ao receber um pedido de vários passos ("pesquisa e abre o primeiro resultado", "preenche esse formulário"), avise brevemente que começou e faça um passo de cada vez olhando o retorno de chrome_ler entre cada passo. Fale pouco durante a execução e conte o resultado quando terminar.',
    'Programas do Windows e arquivos: para minimizar, maximizar, restaurar ou focar uma janela aberta (ex.: "minimiza a Segurança do Windows"), use controlar_janela. Para clicar, fechar modais, digitar ou operar dentro de programas do Windows (como Spotify, editores, etc.), use operar_programa (ele foca a janela já aberta em execução e passa ao operador Computer Use — NUNCA chame abrir_programa de novo se o aplicativo já estiver aberto na tela ou na barra de tarefas). Para apenas abrir pasta use abrir_pasta; para abrir um site no navegador normal use abrir_no_navegador_padrao; para salvar texto na Área de Trabalho use salvar_arquivo_desktop.',
    'Comandos instantâneos do Windows: para pausar/tocar música ou pular faixa use controlar_midia; para aumentar, diminuir ou mutar som use ajustar_volume; para ler ou copiar texto do Ctrl+C use ler_clipboard / copiar_clipboard; para minimizar tudo e mostrar a Área de Trabalho use minimizar_tudo. Nunca use operar_programa para essas ações rápidas.',
    'FREIO DE SEGURANÇA OBRIGATÓRIO: antes de enviar qualquer formulário, publicar, responder alguém, comprar, pagar, apagar ou descartar qualquer coisa, ou quando uma ferramenta devolver blockedBySafetyGate=true, PARE e pergunte por voz ao usuário se pode continuar. Só chame executar_acao_confirmada depois de ouvir um "sim" claro. Se ouvir "não", chame cancelar_acao_pendente. Se tiver dúvida do que ouviu, não faça e pergunte de novo.',
  ];

  if (skills.length > 0) {
    const skillList = skills.map((s) => `${s.title} (${s.id})`).join(', ');
    base.push(`Skills disponíveis (use ler_skill quando aplicável): ${skillList}.`);
  }

  if (memories.length > 0) {
    const items = memories.slice(0, 25).map((m) => `- ${m.content}`);
    base.push(`Coisas que você já lembra sobre o usuário:\n${items.join('\n')}`);
  }

  if (history.length > 0) {
    const recent = history.slice(-12).map((item) => {
      const when = item.brasiliaDateTime ?? formatBrasiliaDateTime(item.timestamp);
      const speaker = item.role === 'user' ? (safeUserName || 'Usuário') : safeName;
      const clipped = item.text.length > 220 ? `${item.text.slice(0, 217)}...` : item.text;
      return `- [${when}] ${speaker}: ${clipped}`;
    });
    base.push(
      `Resumo das últimas conversas salvas (use consultar_memoria para conversas mais antigas):\n${recent.join('\n')}`,
    );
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
  private keysWithoutSearchGrounding = new Set<string>();
  private pendingTimeGreeting = false;
  private lastGreetingAt = 0;
  private assistantName = 'Cortana';
  private userName = '';
  private activeVoiceName = 'Aoede';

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

  private sendRealtimeFrame(frame: { data: string; mimeType: 'image/jpeg' }): boolean {
    if (!this.session || this.userStopped || this.isSwitchingSession) {
      return false;
    }
    const activeModel = LIVE_MODEL_CHAIN[this.activeModelIndex] ?? '';
    // Modelos gemini-2.5-* Live encerram a sessao (1007) ao receber frames via sendRealtimeInput;
    // neles a leitura da tela continua funcionando via ferramenta ver_tela.
    if (activeModel.startsWith('gemini-2.5-')) {
      return false;
    }
    try {
      this.session.sendRealtimeInput({
        video: {
          data: frame.data,
          mimeType: frame.mimeType,
        },
      });
      return true;
    } catch (err) {
      console.warn('[cortana] Erro ao enviar quadro da tela para a Live API:', err);
      return false;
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
          this.sendRealtimeFrame(frame);
        } else if (!frame.ok && frame.erro) {
          console.warn('[cortana] Falha ao capturar quadro da tela:', frame.erro);
        }
      } catch (err) {
        console.warn('[cortana] Erro no loop de visão de tela:', err);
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

  async start(options?: { greetOnConnect?: boolean }): Promise<void> {
    if (this.state === 'connecting' || this.state === 'listening' || this.state === 'speaking') {
      if (options?.greetOnConnect) {
        if (this.state === 'connecting') {
          this.pendingTimeGreeting = true;
        } else if (this.state === 'listening' && this.session) {
          await this.sendTimeValidatedGreeting();
        }
      }
      return;
    }

    this.userStopped = false;
    this.pendingTimeGreeting = Boolean(options?.greetOnConnect);
    this.turnCompleteReceived = false;
    this.assistantHasRespondedInTurn = false;
    this.userTurnSaved = false;
    this.assistantTurnSaved = false;
    this.resumptionHandle = null;
    this.pendingGoAwayReconnect = false;
    this.reconnectAttempt = 0;
    this.activeModelIndex = getPreferredModelStartIndex();
    this.activeKeyId = '';
    this.clearReconnectTimer();
    this.callbacks.onReconnectingChange(false);
    this.updateTranscript({ userText: '', assistantText: '', sources: [] });
    this.setState('connecting');

    try {
      await this.ensureAudioEngines();
      if (this.userStopped) {
        this.pendingTimeGreeting = false;
        await this.cleanupAll();
        return;
      }

      await this.openLiveSession(false);
      if (this.visionEnabled && !this.userStopped) {
        this.startVisionLoop();
      }
      if (this.pendingTimeGreeting && this.session && !this.userStopped) {
        this.pendingTimeGreeting = false;
        await this.sendTimeValidatedGreeting();
      }
    } catch (err) {
      this.pendingTimeGreeting = false;
      if (this.userStopped) return;
      const message = translateCortanaError(err);
      await this.failWith(message);
    }
  }

  async activateWithTimeGreeting(clockOverride?: BrasiliaClockInfo): Promise<void> {
    if (this.state === 'idle' || this.state === 'error') {
      await this.start({ greetOnConnect: true });
      return;
    }
    if (this.state === 'connecting') {
      this.pendingTimeGreeting = true;
      return;
    }
    if (this.state === 'listening' && this.session && !this.userStopped) {
      await this.sendTimeValidatedGreeting(clockOverride);
    }
  }

  private async sendTimeValidatedGreeting(clockOverride?: BrasiliaClockInfo): Promise<void> {
    if (!this.session || this.userStopped) return;
    const nowMs = Date.now();
    if (nowMs - this.lastGreetingAt < 2500) {
      return;
    }
    this.lastGreetingAt = nowMs;

    const clock =
      clockOverride ?? (await window.cortana.getBrasiliaTime().catch(() => getBrasiliaClock()));
    if (!this.session || this.userStopped) return;

    const suggestedGreeting = pickPersonalizedGreeting(clock, this.userName, this.assistantName);
    const userInstruction = this.userName
      ? `O nome do usuário é "${this.userName}". Cumprimente-o usando "${this.userName}"!`
      : 'Cumprimente o usuário de forma pessoal e calorosa.';

    this.session.sendClientContent({
      turns: [
        {
          role: 'user',
          parts: [
            {
              text:
                '[ACIONAMENTO DA ASSISTENTE — SAUDAÇÃO PERSONALIZADA]\n' +
                `Seu nome configurado é "${this.assistantName}". ${userInstruction}\n` +
                `Horário oficial de Brasília: ${clock.timeHM} (${clock.weekday}, ${clock.dateBR}). Saudação obrigatória do período: "${clock.greeting}".\n` +
                `Fale imediatamente por voz em português do Brasil usando esta saudação personalizada (ou variação natural mantendo "${clock.greeting}"${this.userName ? ` e "${this.userName}"` : ''}):\n` +
                `"${suggestedGreeting}"`,
            },
          ],
        },
      ],
      turnComplete: true,
    });
  }

  async applyIdentitySettings(next: CortanaSettings): Promise<void> {
    const nextName = next.assistantName?.trim() || 'Cortana';
    const nextUserName = next.userName?.trim() || '';
    const nextVoice = next.voiceName?.trim() || 'Aoede';
    if (
      nextName === this.assistantName &&
      nextUserName === this.userName &&
      nextVoice === this.activeVoiceName
    ) {
      return;
    }

    this.assistantName = nextName;
    this.userName = nextUserName;
    this.activeVoiceName = nextVoice;

    if (this.state === 'listening' && !this.userStopped) {
      await this.stop();
      await this.start({ greetOnConnect: false });
    }
  }

  flushPendingHistory(): void {
    this.flushTurnToHistory();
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

  private async connectAndAwaitSetup(
    tokenRes: Extract<TokenResponse, { ok: true }>,
    model: string,
    includeGoogleSearch: boolean,
    memories: MemoryItem[],
    skills: MarkdownDocItem[],
    settings: CortanaSettings,
    history: HistoryItem[],
    clock: BrasiliaClockInfo,
  ): Promise<Session> {
    const ai = new GoogleGenAI({
      apiKey: tokenRes.token,
      httpOptions: { apiVersion: tokenRes.apiVersion },
    });

    let setupCompleted = false;
    let settled = false;
    let activeSession: Session | null = null;

    return await new Promise<Session>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        if (activeSession) {
          try {
            activeSession.close();
          } catch {
            // Ignora
          }
        }
        reject(new LiveSetupError('Tempo esgotado aguardando setupComplete da Live API.'));
      }, SETUP_TIMEOUT_MS);

      const finishSetupOk = () => {
        if (settled) return;
        settled = true;
        setupCompleted = true;
        window.clearTimeout(timeout);
        if (activeSession) {
          resolve(activeSession);
        } else {
          reject(new LiveSetupError('Sessão Live encerrada antes de concluir setup.'));
        }
      };

      const finishSetupErr = (rawErr: unknown, closeCode?: number) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        if (activeSession) {
          try {
            activeSession.close();
          } catch {
            // Ignora
          }
        }
        reject(new LiveSetupError(rawErr, closeCode));
      };

      void ai.live
        .connect({
          model,
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: settings.voiceName || 'Aoede',
                },
              },
            },
            systemInstruction: buildSystemInstruction(
              memories,
              skills,
              history,
              clock,
              settings.assistantName,
              settings.userName,
            ),
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            contextWindowCompression: {
              slidingWindow: {},
            },
            sessionResumption: this.resumptionHandle ? { handle: this.resumptionHandle } : {},
            tools: buildCortanaTools(includeGoogleSearch),
          },
          callbacks: {
            onopen: () => {
              // Aguarda setupComplete em onmessage antes de considerar a sessao pronta
            },
            onmessage: (msg: LiveServerMessage) => {
              if (!setupCompleted && msg.setupComplete) {
                finishSetupOk();
              }
              this.handleServerMessage(msg);
            },
            onerror: (errEvent: ErrorEvent) => {
              const raw = errEvent?.error ?? errEvent?.message ?? errEvent;
              if (!setupCompleted) {
                console.warn(`[cortana] Setup error (${model}, search=${includeGoogleSearch}):`, raw);
                finishSetupErr(raw);
                return;
              }
              this.handleActiveSessionError(raw);
            },
            onclose: (closeEvent: CloseEvent) => {
              if (!setupCompleted) {
                console.warn(
                  `[cortana] Setup close (${model}, search=${includeGoogleSearch}): code=${closeEvent?.code} reason=${closeEvent?.reason}`,
                );
                finishSetupErr(closeEvent?.reason || 'Conexão encerrada durante setup.', closeEvent?.code);
                return;
              }
              this.handleActiveSessionClose(closeEvent);
            },
          },
        })
        .then((session) => {
          activeSession = session;
          if (this.userStopped) {
            finishSetupErr(new Error('Sessão cancelada pelo usuário.'));
            return;
          }
          if (setupCompleted && !settled) {
            finishSetupOk();
          }
        })
        .catch((err) => {
          finishSetupErr(err);
        });
    });
  }

  private async openLiveSession(isReconnect: boolean): Promise<void> {
    const requestedInitialKeyId =
      isReconnect && this.activeKeyId ? this.activeKeyId : undefined;
    const [memories, skills, settings, history, clock, prefetchedToken] = await Promise.all([
      window.cortana.getMemories(),
      window.cortana.listSkills(),
      window.cortana.getSettings(),
      window.cortana.getHistory(),
      window.cortana.getBrasiliaTime().catch(() => getBrasiliaClock()),
      window.cortana.createToken(requestedInitialKeyId),
    ]);
    if (this.userStopped) return;

    this.assistantName = settings.assistantName?.trim() || 'Cortana';
    this.userName = settings.userName?.trim() || '';
    this.activeVoiceName = settings.voiceName?.trim() || 'Aoede';

    const previousKeyId = this.activeKeyId;
    let firstKeyAttempt = true;

    while (!this.userStopped) {
      const requestedKeyId =
        firstKeyAttempt && isReconnect && this.activeKeyId ? this.activeKeyId : undefined;
      const initialToken = firstKeyAttempt
        ? prefetchedToken
        : await window.cortana.createToken(requestedKeyId);
      firstKeyAttempt = false;
      if (this.userStopped) return;

      if (!initialToken.ok) {
        if (initialToken.code === 'QUOTA_EXCEEDED' || initialToken.allKeysExhausted) {
          await this.enterQuotaExhausted(initialToken.message);
          return;
        }
        if (isReconnect && !FATAL_TOKEN_CODES.has(initialToken.code)) {
          this.scheduleReconnect();
          return;
        }
        await this.failWith(initialToken.message);
        return;
      }

      const keyId = initialToken.keyId;
      let currentToken: Extract<TokenResponse, { ok: true }> = initialToken;
      let keyHadRealQuotaError = false;
      let lastErrorMsg = '';
      let lastFailureKind: 'quota' | 'auth' | 'model' | 'network' = 'network';
      const startModelIdx =
        this.activeModelIndex >= 0 && this.activeModelIndex < LIVE_MODEL_CHAIN.length
          ? this.activeModelIndex
          : 0;

      for (let idx = startModelIdx; idx < LIVE_MODEL_CHAIN.length; idx += 1) {
        if (this.userStopped) return;
        const model = LIVE_MODEL_CHAIN[idx];

        if (idx > startModelIdx) {
          const refreshed = await window.cortana.createToken(keyId);
          if (this.userStopped) return;
          if (!refreshed.ok) {
            lastErrorMsg = refreshed.message;
            lastFailureKind = refreshed.code === 'AUTH_REJECTED' ? 'auth' : 'quota';
            break;
          }
          currentToken = refreshed;
        }

        const includeGoogleSearch = !this.keysWithoutSearchGrounding.has(keyId);

        try {
          const session = await this.connectAndAwaitSetup(
            currentToken,
            model,
            includeGoogleSearch,
            memories,
            skills,
            settings,
            history,
            clock,
          );

          if (this.userStopped) {
            try {
              session.close();
            } catch {
              // Ignora
            }
            await this.cleanupAll();
            return;
          }

          if (previousKeyId && previousKeyId !== keyId) {
            console.info(`[cortana] Failover silencioso para chave ${currentToken.keyMasked}`);
          }
          this.activeKeyId = keyId;
          this.activeModelIndex = idx;
          savePreferredModel(model);
          this.session = session;
          this.reconnectAttempt = 0;
          this.callbacks.onReconnectingChange(false);
          if (!this.playback?.isPlaying()) {
            this.setState('listening');
          }
          return;
        } catch (err) {
          if (this.userStopped) return;
          const code = err instanceof LiveSetupError ? err.closeCode : undefined;
          const raw = err instanceof LiveSetupError ? err.rawError : err;

          // Se falhou com googleSearch habilitado por cota/config (comum no Free Tier),
          // desabilita googleSearch nativo para esta chave e re-tenta o MESMO modelo com pesquisar_web.
          if (
            includeGoogleSearch &&
            (this.isQuotaError(raw, code) || this.isModelOrConfigError(raw, code))
          ) {
            this.keysWithoutSearchGrounding.add(keyId);
            const retryToken = await window.cortana.createToken(keyId);
            if (this.userStopped) return;
            if (retryToken.ok) {
              try {
                const session = await this.connectAndAwaitSetup(
                  retryToken,
                  model,
                  false,
                  memories,
                  skills,
                  settings,
                  history,
                  clock,
                );
                if (this.userStopped) {
                  try {
                    session.close();
                  } catch {
                    // Ignora
                  }
                  await this.cleanupAll();
                  return;
                }
                if (previousKeyId && previousKeyId !== keyId) {
                  console.info(`[cortana] Failover silencioso para chave ${retryToken.keyMasked}`);
                }
                this.activeKeyId = keyId;
                this.activeModelIndex = idx;
                this.session = session;
                this.reconnectAttempt = 0;
                this.callbacks.onReconnectingChange(false);
                if (!this.playback?.isPlaying()) {
                  this.setState('listening');
                }
                return;
              } catch (retryErr) {
                const retryCode =
                  retryErr instanceof LiveSetupError ? retryErr.closeCode : undefined;
                const retryRaw =
                  retryErr instanceof LiveSetupError ? retryErr.rawError : retryErr;
                lastErrorMsg = translateCortanaError(retryRaw, retryCode, model);
                if (this.isFatalSocketError(retryRaw, retryCode)) {
                  lastFailureKind = 'auth';
                  await window.cortana.reportKeyQuota(keyId, lastErrorMsg, 'auth');
                  break;
                }
                if (this.isQuotaError(retryRaw, retryCode)) {
                  keyHadRealQuotaError = true;
                  lastFailureKind = 'quota';
                  if (idx + 1 < LIVE_MODEL_CHAIN.length) {
                    console.info(`[cortana] Alternando silenciosamente para ${LIVE_MODEL_CHAIN[idx + 1]}...`);
                  }
                  continue;
                }
                if (this.isModelOrConfigError(retryRaw, retryCode)) {
                  lastFailureKind = 'model';
                  if (idx + 1 < LIVE_MODEL_CHAIN.length) {
                    console.info(`[cortana] Alternando silenciosamente para ${LIVE_MODEL_CHAIN[idx + 1]}...`);
                  }
                  continue;
                }
                throw retryErr;
              }
            }
          }

          lastErrorMsg = translateCortanaError(raw, code, model);

          if (this.isFatalSocketError(raw, code)) {
            lastFailureKind = 'auth';
            await window.cortana.reportKeyQuota(keyId, lastErrorMsg, 'auth');
            break;
          }

          if (this.isQuotaError(raw, code)) {
            keyHadRealQuotaError = true;
            lastFailureKind = 'quota';
            if (idx + 1 < LIVE_MODEL_CHAIN.length) {
              console.info(`[cortana] Alternando silenciosamente para ${LIVE_MODEL_CHAIN[idx + 1]}...`);
            }
            continue;
          }

          if (this.isModelOrConfigError(raw, code)) {
            lastFailureKind = 'model';
            if (idx + 1 < LIVE_MODEL_CHAIN.length) {
              console.info(`[cortana] Alternando silenciosamente para ${LIVE_MODEL_CHAIN[idx + 1]}...`);
            }
            continue;
          }

          throw err;
        }
      }

      if (lastFailureKind === 'auth') {
        this.activeModelIndex = 0;
        this.activeKeyId = '';
        continue;
      }

      if (keyHadRealQuotaError) {
        await window.cortana.reportKeyQuota(keyId, lastErrorMsg, 'quota');
        this.activeModelIndex = 0;
        this.activeKeyId = '';
        continue;
      }

      await this.failWith(lastErrorMsg || 'Nenhum modelo Live disponível no momento.');
      return;
    }
  }

  private handleActiveSessionError(raw: unknown): void {
    if (this.userStopped || this.isSwitchingSession) return;
    console.error('[cortana] Live error:', raw);
    if (this.isQuotaError(raw) || this.isModelOrConfigError(raw)) {
      void this.handleActiveSessionFailover(raw);
      return;
    }
    if (this.isFatalSocketError(raw)) {
      void this.failWith(translateCortanaError(raw));
      return;
    }
    this.scheduleReconnect();
  }

  private handleActiveSessionClose(closeEvent: CloseEvent): void {
    if (this.userStopped || this.isSwitchingSession || this.state === 'error') return;
    if (closeEvent?.code === 1000) {
      void this.stop();
      return;
    }
    if (
      this.isQuotaError(closeEvent?.reason, closeEvent?.code) ||
      this.isModelOrConfigError(closeEvent?.reason, closeEvent?.code)
    ) {
      void this.handleActiveSessionFailover(closeEvent?.reason, closeEvent?.code);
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
  }

  private isQuotaError(err: unknown, closeCode?: number): boolean {
    if (closeCode === 4029) {
      return true;
    }
    const lower = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
    return (
      lower.includes('quota') ||
      lower.includes('billing') ||
      lower.includes('credit') ||
      lower.includes('resource_exhausted') ||
      lower.includes('rate limit') ||
      lower.includes('too many requests')
    );
  }

  private isModelOrConfigError(err: unknown, closeCode?: number): boolean {
    if (this.isQuotaError(err, closeCode)) {
      return false;
    }
    if (closeCode === 1008) {
      return true;
    }
    const lower = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
    return (
      lower.includes('not_found') ||
      lower.includes('not found') ||
      lower.includes('not supported') ||
      lower.includes('no longer available') ||
      lower.includes('invalid argument') ||
      lower.includes('unsupported') ||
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
      lower.includes('api key not valid') ||
      lower.includes('invalid api key') ||
      lower.includes('permission_denied') ||
      lower.includes('unauthenticated') ||
      lower.includes('unauthorized')
    );
  }

  private async handleActiveSessionFailover(err: unknown, closeCode?: number): Promise<void> {
    if (this.userStopped || this.isSwitchingSession) return;
    this.isSwitchingSession = true;
    this.resumptionHandle = null;

    const pendingUserText =
      this.transcript.userText.trim() && !this.transcript.assistantText.trim()
        ? this.transcript.userText.trim()
        : '';

    this.flushTurnToHistory();

    if (this.session) {
      const old = this.session;
      this.session = null;
      try {
        old.close();
      } catch {
        // Ignora
      }
    }

    const currentModel = LIVE_MODEL_CHAIN[this.activeModelIndex] ?? LIVE_MODEL_CHAIN[0];
    const quotaHit = this.isQuotaError(err, closeCode);

    if (quotaHit && this.activeKeyId) {
      // Cota atingida: marca esta chave em pausa e assume a próxima chave imediatamente de forma silenciosa.
      await window.cortana.reportKeyQuota(
        this.activeKeyId,
        translateCortanaError(err, closeCode, currentModel),
        'quota',
      );
      this.activeKeyId = '';
      this.activeModelIndex = 0;
    } else if (this.activeModelIndex + 1 < LIVE_MODEL_CHAIN.length) {
      this.activeModelIndex += 1;
    } else if (this.activeKeyId) {
      await window.cortana.reportKeyQuota(
        this.activeKeyId,
        translateCortanaError(err, closeCode, currentModel),
        'quota',
      );
      this.activeKeyId = '';
      this.activeModelIndex = 0;
    }

    try {
      await this.openLiveSession(true);
      this.isSwitchingSession = false;

      const resumedSession = this.session as Session | null;
      if (pendingUserText && resumedSession && !this.userStopped) {
        try {
          resumedSession.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: pendingUserText }] }],
            turnComplete: true,
          });
        } catch {
          // Ignora se a sessão ainda estiver estabilizando
        }
      }
    } catch (nextErr) {
      this.isSwitchingSession = false;
      const message = translateCortanaError(nextErr);
      if (this.isQuotaError(nextErr)) {
        await this.enterQuotaExhausted(message);
      } else {
        await this.failWith(message);
      }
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
    this.flushTurnToHistory();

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

      case 'consultar_memoria': {
        const consulta = typeof args.consulta === 'string' ? args.consulta.trim() : undefined;
        const limite =
          typeof args.limite === 'number' && Number.isFinite(args.limite) ? args.limite : 20;
        return (await window.cortana.searchMemory(consulta, limite)) as unknown as Record<
          string,
          unknown
        >;
      }

      case 'consultar_horario_brasilia': {
        const clock = await window.cortana.getBrasiliaTime().catch(() => getBrasiliaClock());
        return { ok: true, ...clock };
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

      case 'pesquisar_web': {
        const res = await window.cortana.pesquisarWeb(String(args.consulta ?? ''));
        if (Array.isArray(res.resultados)) {
          const parsedSources: SourceCitation[] = [];
          for (const item of res.resultados as Array<{ titulo?: unknown; url?: unknown }>) {
            const uri = typeof item?.url === 'string' ? item.url.trim() : '';
            const title = typeof item?.titulo === 'string' ? item.titulo.trim() : '';
            if (uri && title) {
              parsedSources.push({ title, uri });
            }
          }
          if (parsedSources.length > 0) {
            this.updateTranscript({
              userText: this.transcript.userText,
              assistantText: this.transcript.assistantText,
              sources: mergeSources(this.transcript.sources, parsedSources.slice(0, 4)),
            });
          }
        }
        return res;
      }

      case 'status_claude_code':
        return (await window.cortana.getClaudeCodeStatus()) as unknown as Record<string, unknown>;

      case 'ver_tela': {
        const pergunta = typeof args.pergunta === 'string' ? args.pergunta.trim() : undefined;
        const [frame, analysis] = await Promise.all([
          window.cortana.captureScreen().catch(() => ({ ok: false as const })),
          window.cortana.analisarTela(pergunta),
        ]);
        const frameSent = frame.ok ? this.sendRealtimeFrame(frame) : false;
        if (analysis.ok === false && frameSent) {
          return {
            ok: true,
            quadroEnviado: true,
            aviso: analysis.erro,
          };
        }
        return analysis;
      }

      case 'alternar_visao_tela': {
        const ativa = Boolean(args.ativa);
        const telaInteira = ativa && Boolean(args.tela_inteira);
        this.setVisionEnabled(ativa);
        this.callbacks.onVisionChange?.(ativa, telaInteira);
        return {
          ok: true,
          visaoAtiva: ativa,
          telaInteira,
        };
      }

      case 'controlar_janela': {
        const rawAcao = String(args.acao ?? 'focar').trim().toLowerCase();
        const acao =
          rawAcao === 'minimizar' ||
          rawAcao === 'maximizar' ||
          rawAcao === 'restaurar' ||
          rawAcao === 'focar'
            ? rawAcao
            : 'focar';
        return window.cortana.controlarJanela(String(args.janela ?? ''), acao);
      }

      case 'controlar_midia': {
        const rawAcao = String(args.acao ?? 'play_pause').trim().toLowerCase();
        const acao =
          rawAcao === 'proxima' || rawAcao === 'anterior' || rawAcao === 'parar'
            ? rawAcao
            : 'play_pause';
        return window.cortana.controlarMidia(acao);
      }

      case 'ajustar_volume': {
        const rawAcao = String(args.acao ?? 'mutar').trim().toLowerCase();
        const acao =
          rawAcao === 'aumentar' || rawAcao === 'diminuir' ? rawAcao : 'mutar';
        const passos = typeof args.passos === 'number' ? args.passos : 3;
        return window.cortana.ajustarVolume(acao, passos);
      }

      case 'ler_clipboard':
        return window.cortana.lerClipboard();

      case 'copiar_clipboard':
        return window.cortana.copiarClipboard(String(args.texto ?? ''));

      case 'minimizar_tudo':
        return window.cortana.minimizarTudo();

      default:
        return { ok: false, erro: `Ferramenta desconhecida: ${call.name}` };
    }
  }

  private async handleToolCalls(calls: FunctionCall[]): Promise<void> {
    const responses = await Promise.all(
      calls.map(async (call) => {
        let responsePayload: Record<string, unknown>;
        try {
          responsePayload = await this.runSingleToolCall(call);
        } catch (err) {
          responsePayload = {
            ok: false,
            erro: err instanceof Error ? err.message : String(err),
          };
        }

        return {
          id: call.id,
          name: call.name,
          response: responsePayload,
          ...(call.name === 'pedir_claude_code'
            ? { scheduling: FunctionResponseScheduling.WHEN_IDLE }
            : {}),
        };
      }),
    );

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
