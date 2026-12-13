export type CortanaState = 'idle' | 'connecting' | 'listening' | 'speaking' | 'error';

export interface SourceCitation {
  title: string;
  uri: string;
}

export interface MemoryItem {
  id: string;
  content: string;
  createdAt: string;
}

export type BrasiliaGreeting = 'Bom dia' | 'Boa tarde' | 'Boa noite';

export interface BrasiliaClockInfo {
  timezone: 'America/Sao_Paulo';
  iso: string;
  dateKey: string;
  dateBR: string;
  timeHM: string;
  timeHMS: string;
  dateTimeBR: string;
  weekday: string;
  hour: number;
  minute: number;
  greeting: BrasiliaGreeting;
}

export interface MemorySearchMatch {
  kind: 'memory' | 'conversation';
  id: string;
  role?: 'user' | 'assistant';
  text: string;
  brasiliaDateTime: string;
  contextBefore?: string;
  contextAfter?: string;
}

export interface MemorySearchResult {
  ok: true;
  query: string;
  totalMemories: number;
  totalHistoryItems: number;
  matches: MemorySearchMatch[];
}

export interface HistoryItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  sources?: SourceCitation[];
  timestamp: string;
  brasiliaDateTime?: string;
}

export type ActionStatus =
  | 'running'
  | 'success'
  | 'error'
  | 'waiting_confirmation'
  | 'cancelled';

export interface ActionLogItem {
  id: string;
  tool: string;
  summary: string;
  detail?: string;
  status: ActionStatus;
  timestamp: string;
}

export interface LiveActionStatus {
  summary: string;
  status: ActionStatus;
}

export interface DiagramPayload {
  titulo: string;
  svg: string;
  legenda?: string;
}

export interface OverlayTargetRect {
  x: number;
  y: number;
  width: number;
  height: number;
  appName: string;
  windowTitle: string;
}

export interface OverlayStatePayload {
  mode: 'none' | 'watching' | 'acting';
  watching: boolean;
  acting: boolean;
  fullScreenHighlight?: boolean;
  assistantName?: string;
  monitorLabel: string;
  monitorResolution: string;
  actionSummary?: string;
  targetApp?: OverlayTargetRect | null;
}

export interface MarkdownDocItem {
  id: string;
  filename: string;
  title: string;
  summary: string;
  content: string;
  updatedAt: string;
  filePath: string;
}

export interface RoutineItem {
  id: string;
  title: string;
  prompt: string;
  scheduleType: 'daily' | 'once';
  time: string;
  onceDate?: string;
  skillName?: string;
  noteName?: string;
  enabled: boolean;
  lastRunKey?: string;
  lastRunAt?: string;
  createdAt: string;
}

export interface RoutineExecutionPayload {
  routine: RoutineItem;
  skillContent?: string;
  noteContent?: string;
  trigger: 'scheduled' | 'manual';
  verifyOnly?: boolean;
}

export type OrbColorTheme = 'cyan' | 'violet' | 'emerald' | 'amber';
export type OrbSizeOption = 'small' | 'medium' | 'large';

export interface CortanaSettings {
  assistantName: string;
  userName: string;
  voiceName: string;
  orbColor: OrbColorTheme;
  orbSize: OrbSizeOption;
  showCaptions: boolean;
  onboardingCompleted: boolean;
}

export interface ClaudeCodeDonePayload {
  ok: boolean;
  jobId: string;
  projeto: string;
  pasta: string;
  url?: string;
  resumo?: string;
  erro?: string;
}

export interface ClaudeCodeStatus {
  ativo: boolean;
  jobId?: string;
  projeto?: string;
  pasta?: string;
  ultimoPasso?: string;
}

export interface TranscriptState {
  userText: string;
  assistantText: string;
  sources: SourceCitation[];
}

export type TokenResponse =
  | {
      ok: true;
      token: string;
      apiVersion: 'v1alpha';
      keyId: string;
      keyLabel: string;
      keyMasked: string;
    }
  | {
      ok: false;
      code: string;
      message: string;
      allKeysExhausted?: boolean;
    };

export interface KeyUsageStats {
  dateKey: string;
  requestsToday: number;
  liveSessionsToday: number;
  computerUseCallsToday: number;
  quotaHitsToday: number;
  totalRequests: number;
  lastUsedAt?: string;
  dailyLimit?: number;
}

export interface ApiKeySummary {
  id: string;
  label: string;
  masked: string;
  source: 'env' | 'panel';
  status: 'active' | 'cooldown';
  cooldownKind?: 'quota' | 'auth';
  cooldownUntil?: string;
  reason?: string;
  isPreferred?: boolean;
  isCurrentSession?: boolean;
  usage?: KeyUsageStats;
}

export type ScreenCaptureResult =
  | {
      ok: true;
      data: string;
      mimeType: 'image/jpeg';
    }
  | {
      ok: false;
      erro?: string;
    };

export interface CortanaBridge {
  createToken: (preferredKeyId?: string) => Promise<TokenResponse>;
  setIgnoreMouseEvents: (ignore: boolean) => void;
  dragStart: () => void;
  dragMove: (dx: number, dy: number) => void;
  dragEnd: () => void;
  quit: () => void;
  notifyReady: () => void;
  onToggleConversation: (callback: () => void) => () => void;
  onActivateWithGreeting: (callback: (clock: BrasiliaClockInfo) => void) => () => void;
  onToggleVision: (callback: () => void) => () => void;
  onEmergencyStop: (callback: () => void) => () => void;
  captureScreen: () => Promise<ScreenCaptureResult>;
  getBrasiliaTime: () => Promise<BrasiliaClockInfo>;
  searchMemory: (query?: string, limit?: number) => Promise<MemorySearchResult>;
  getMemories: () => Promise<MemoryItem[]>;
  addMemory: (content: string) => Promise<MemoryItem>;
  deleteMemory: (id: string) => Promise<MemoryItem[]>;
  onMemoriesUpdated: (callback: (items: MemoryItem[]) => void) => () => void;
  getHistory: () => Promise<HistoryItem[]>;
  appendHistory: (entry: {
    role: 'user' | 'assistant';
    text: string;
    sources?: SourceCitation[];
  }) => Promise<HistoryItem>;
  clearHistory: () => Promise<HistoryItem[]>;
  onHistoryUpdated: (callback: (items: HistoryItem[]) => void) => () => void;
  getActions: () => Promise<ActionLogItem[]>;
  clearActions: () => Promise<ActionLogItem[]>;
  onActionsUpdated: (callback: (items: ActionLogItem[]) => void) => () => void;
  onCurrentAction: (callback: (live: LiveActionStatus | null) => void) => () => void;
  listSkills: () => Promise<MarkdownDocItem[]>;
  readSkill: (name: string) => Promise<Record<string, unknown>>;
  openSkillsFolder: () => Promise<Record<string, unknown>>;
  listNotes: () => Promise<MarkdownDocItem[]>;
  readNote: (name: string) => Promise<Record<string, unknown>>;
  saveNote: (
    nome: string,
    conteudo: string,
    modo?: 'substituir' | 'anexar',
  ) => Promise<Record<string, unknown>>;
  openNotesFolder: () => Promise<Record<string, unknown>>;
  onNotesUpdated: (callback: (items: MarkdownDocItem[]) => void) => () => void;
  listRoutines: () => Promise<RoutineItem[]>;
  createRoutine: (input: {
    title: string;
    prompt: string;
    time: string;
    scheduleType?: 'daily' | 'once';
    onceDate?: string;
    skillName?: string;
    noteName?: string;
  }) => Promise<Record<string, unknown>>;
  toggleRoutine: (idOrTitle: string, enabled?: boolean) => Promise<Record<string, unknown>>;
  deleteRoutine: (idOrTitle: string) => Promise<Record<string, unknown>>;
  testRoutineNow: (id: string) => Promise<Record<string, unknown>>;
  onRoutinesUpdated: (callback: (items: RoutineItem[]) => void) => () => void;
  onRunRoutine: (callback: (payload: RoutineExecutionPayload) => void) => () => void;
  ackRoutine: (routineId: string) => void;
  getSettings: () => Promise<CortanaSettings>;
  updateSettings: (patch: Partial<CortanaSettings>) => Promise<CortanaSettings>;
  completeOnboarding: (input: {
    assistantName: string;
    userName?: string;
    voiceName: string;
  }) => Promise<CortanaSettings>;
  onSettingsUpdated: (callback: (settings: CortanaSettings) => void) => () => void;
  startClaudeCode: (nomeProjeto: string, pedido: string) => Promise<Record<string, unknown>>;
  getClaudeCodeStatus: () => Promise<ClaudeCodeStatus>;
  onClaudeCodeDone: (callback: (payload: ClaudeCodeDonePayload) => void) => () => void;
  listApiKeys: () => Promise<ApiKeySummary[]>;
  addApiKey: (
    key: string,
    label?: string,
  ) => Promise<{ ok: boolean; list: ApiKeySummary[]; erro?: string }>;
  removeApiKey: (id: string) => Promise<ApiKeySummary[]>;
  setPreferredApiKey: (id: string) => Promise<ApiKeySummary[]>;
  resetKeyCooldowns: () => Promise<ApiKeySummary[]>;
  setKeyDailyLimit: (keyId: string, limit: number | null) => Promise<ApiKeySummary[]>;
  resetKeyUsage: (keyId?: string) => Promise<ApiKeySummary[]>;
  reportKeyQuota: (keyId: string, reason: string, kind?: 'quota' | 'auth') => Promise<void>;
  onApiKeysUpdated: (callback: (items: ApiKeySummary[]) => void) => () => void;
  openCortanaChrome: (url?: string) => Promise<Record<string, unknown>>;
  chromeAbrir: (url: string) => Promise<Record<string, unknown>>;
  chromeLer: () => Promise<Record<string, unknown>>;
  chromeClicar: (numero: number) => Promise<Record<string, unknown>>;
  chromeEscrever: (
    numero: number,
    texto: string,
    enviar?: boolean,
  ) => Promise<Record<string, unknown>>;
  chromeTecla: (tecla: string) => Promise<Record<string, unknown>>;
  chromeRolar: (direcao?: 'baixo' | 'cima', quantidade?: number) => Promise<Record<string, unknown>>;
  chromeVoltar: () => Promise<Record<string, unknown>>;
  abrirPrograma: (programa: string) => Promise<Record<string, unknown>>;
  operarPrograma: (
    programa: string | undefined,
    tarefa: string,
  ) => Promise<Record<string, unknown>>;
  analisarTela: (pergunta?: string) => Promise<Record<string, unknown>>;
  controlarJanela: (
    janela: string,
    acao: 'minimizar' | 'maximizar' | 'restaurar' | 'focar',
  ) => Promise<Record<string, unknown>>;
  controlarMidia: (
    acao: 'play_pause' | 'proxima' | 'anterior' | 'parar',
  ) => Promise<Record<string, unknown>>;
  ajustarVolume: (
    acao: 'aumentar' | 'diminuir' | 'mutar',
    passos?: number,
  ) => Promise<Record<string, unknown>>;
  lerClipboard: () => Promise<Record<string, unknown>>;
  copiarClipboard: (texto: string) => Promise<Record<string, unknown>>;
  minimizarTudo: () => Promise<Record<string, unknown>>;
  abrirPasta: (pasta: string) => Promise<Record<string, unknown>>;
  abrirNoNavegadorPadrao: (url: string, navegador?: string) => Promise<Record<string, unknown>>;
  abrirSolucao: (alvo: string) => Promise<Record<string, unknown>>;
  pesquisarWeb: (consulta: string) => Promise<Record<string, unknown>>;
  salvarArquivoDesktop: (
    nomeArquivo: string,
    conteudo: string,
  ) => Promise<Record<string, unknown>>;
  reportUserSpeech: (transcript: string) => Promise<string>;
  executeConfirmedAction: () => Promise<Record<string, unknown>>;
  cancelPendingAction: () => Promise<Record<string, unknown>>;
  showDiagram: (payload: DiagramPayload) => void;
  hideDiagram: () => void;
  onDiagramData: (callback: (payload: DiagramPayload) => void) => () => void;
  setVisionState: (enabled: boolean, fullScreen?: boolean) => void;
  onOverlayState: (callback: (payload: OverlayStatePayload) => void) => () => void;
  openPanel: (
    tab?: 'memories' | 'history' | 'actions' | 'skills' | 'notes' | 'routines' | 'settings',
  ) => void;
  onPanelTab: (
    callback: (
      tab: 'memories' | 'history' | 'actions' | 'skills' | 'notes' | 'routines' | 'settings',
    ) => void,
  ) => () => void;
}

declare global {
  interface Window {
    cortana: CortanaBridge;
  }
}
