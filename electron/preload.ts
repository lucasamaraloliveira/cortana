import { contextBridge, ipcRenderer } from 'electron';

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
  startWithWindows: boolean;
  wakeWordEnabled: boolean;
  updateSource: string;
  onboardingCompleted: boolean;
}

export interface UpdateCheckResult {
  ok: boolean;
  available: boolean;
  currentVersion: string;
  installerPath?: string;
  updatedAt?: string;
  sourceLabel?: string;
  erro?: string;
}

export interface TextAgentResponse {
  ok: boolean;
  reply?: string;
  usedAi?: boolean;
  stepsExecuted?: number;
  fallbackToLocal?: boolean;
  erro?: string;
}

export interface GoogleIntegrationStatus {
  connected: boolean;
  authMode?: 'browser' | 'oauth';
  hasClientCredentials: boolean;
  clientIdPreview?: string;
  email?: string;
  name?: string;
  connectedAt?: string;
  encryptionActive?: boolean;
  apps: {
    gmail: boolean;
    calendar: boolean;
    meet: boolean;
  };
}

export interface WorkModeItem {
  id: string;
  name: string;
  apps: string[];
  urls: string[];
  folders: string[];
  minimizeOthers: boolean;
  muteAudio: boolean;
}

export interface VoicePreviewResult {
  ok: boolean;
  audioBase64?: string;
  mimeType?: string;
  sampleRate?: number;
  fallbackText?: string;
  erro?: string;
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

export type TokenResultPayload =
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
}

export interface CortanaBridge {
  createToken: (preferredKeyId?: string) => Promise<TokenResultPayload>;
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
  captureScreen: () => Promise<
    { ok: true; data: string; mimeType: 'image/jpeg' } | { ok: false; erro?: string }
  >;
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
  saveSkill: (
    nome: string,
    conteudo: string,
  ) => Promise<{ ok: boolean; list: MarkdownDocItem[]; erro?: string }>;
  deleteSkill: (id: string) => Promise<{ ok: boolean; list: MarkdownDocItem[]; erro?: string }>;
  openSkillsFolder: () => Promise<Record<string, unknown>>;
  onSkillsUpdated: (callback: (items: MarkdownDocItem[]) => void) => () => void;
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
  updateRoutine: (
    id: string,
    patch: {
      title?: string;
      prompt?: string;
      time?: string;
      scheduleType?: 'daily' | 'once';
      skillName?: string;
      noteName?: string;
    },
  ) => Promise<{ ok: boolean; list: RoutineItem[]; erro?: string }>;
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
  lerTextoSelecionado: () => Promise<Record<string, unknown>>;
  tirarPrint: (
    salvarDesktop?: boolean,
    copiarClipboard?: boolean,
  ) => Promise<Record<string, unknown>>;
  extrairTextoTela: (
    alvo?: string,
    copiarClipboard?: boolean,
  ) => Promise<Record<string, unknown>>;
  minimizarTudo: () => Promise<Record<string, unknown>>;
  previewVoice: (
    voiceName: string,
    assistantName?: string,
    userName?: string,
  ) => Promise<VoicePreviewResult>;
  listWorkModes: () => Promise<WorkModeItem[]>;
  saveWorkMode: (mode: Omit<WorkModeItem, 'id'> & { id?: string }) => Promise<WorkModeItem[]>;
  deleteWorkMode: (id: string) => Promise<WorkModeItem[]>;
  activateWorkMode: (nameOrId: string) => Promise<Record<string, unknown>>;
  onWorkModesUpdated: (callback: (items: WorkModeItem[]) => void) => () => void;
  runTextAgent: (
    prompt: string,
    history: Array<{ role: 'user' | 'assistant'; text: string }>,
  ) => Promise<TextAgentResponse>;
  checkForUpdates: (updateSource?: string) => Promise<UpdateCheckResult>;
  installUpdate: (installerPath: string, silent?: boolean) => Promise<{ ok: boolean; erro?: string }>;
  onUpdateAvailable: (callback: (info: UpdateCheckResult) => void) => () => void;
  getGoogleIntegrationStatus: () => Promise<GoogleIntegrationStatus>;
  saveGoogleCredentials: (
    clientId: string,
    clientSecret?: string,
  ) => Promise<{ ok: boolean; status: GoogleIntegrationStatus; erro?: string }>;
  connectGoogleAccount: () => Promise<{
    ok: boolean;
    status: GoogleIntegrationStatus;
    erro?: string;
  }>;
  connectGoogleBrowser: () => Promise<{
    ok: boolean;
    status: GoogleIntegrationStatus;
    erro?: string;
  }>;
  cancelGoogleConnect: () => Promise<void>;
  disconnectGoogleAccount: () => Promise<{ ok: boolean; status: GoogleIntegrationStatus }>;
  setGoogleAppToggle: (
    appKey: 'gmail' | 'calendar' | 'meet',
    enabled: boolean,
  ) => Promise<{ ok: boolean; status: GoogleIntegrationStatus; erro?: string }>;
  onGoogleIntegrationUpdated: (callback: (status: GoogleIntegrationStatus) => void) => () => void;
  gmailListarEmails: (consulta?: string, limite?: number) => Promise<Record<string, unknown>>;
  gmailEnviarEmail: (
    para: string,
    assunto: string,
    corpo: string,
  ) => Promise<Record<string, unknown>>;
  agendaListarEventos: (dias?: number, limite?: number) => Promise<Record<string, unknown>>;
  agendaCriarEvento: (input: {
    titulo: string;
    inicioIso: string;
    fimIso?: string;
    descricao?: string;
    criarMeet?: boolean;
  }) => Promise<Record<string, unknown>>;
  agendaRemoverEvento: (input: {
    tituloOuId: string;
    data?: string;
  }) => Promise<Record<string, unknown>>;
  meetCriarReuniao: (input?: {
    titulo?: string;
    inicioIso?: string;
    duracaoMinutos?: number;
  }) => Promise<Record<string, unknown>>;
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
    tab?:
      | 'memories'
      | 'history'
      | 'actions'
      | 'skills'
      | 'notes'
      | 'routines'
      | 'modes'
      | 'integrations'
      | 'settings',
  ) => void;
  onPanelTab: (
    callback: (
      tab:
        | 'memories'
        | 'history'
        | 'actions'
        | 'skills'
        | 'notes'
        | 'routines'
        | 'modes'
        | 'integrations'
        | 'settings',
    ) => void,
  ) => () => void;
}

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

function subscribeVoid(channel: string, callback: () => void): () => void {
  const listener = () => callback();
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const bridge: CortanaBridge = {
  createToken: (preferredKeyId?: string) => ipcRenderer.invoke('cortana:create-token', preferredKeyId),
  setIgnoreMouseEvents: (ignore: boolean) => {
    ipcRenderer.send('cortana:set-ignore-mouse-events', ignore);
  },
  dragStart: () => {
    ipcRenderer.send('cortana:drag-start');
  },
  dragMove: (dx: number, dy: number) => {
    ipcRenderer.send('cortana:drag-move', { dx, dy });
  },
  dragEnd: () => {
    ipcRenderer.send('cortana:drag-end');
  },
  quit: () => {
    ipcRenderer.send('cortana:quit');
  },
  notifyReady: () => {
    ipcRenderer.send('cortana:renderer-ready');
  },
  onToggleConversation: (callback: () => void) =>
    subscribeVoid('cortana:toggle-conversation', callback),
  onActivateWithGreeting: (callback: (clock: BrasiliaClockInfo) => void) =>
    subscribe('cortana:activate-with-greeting', callback),
  onToggleVision: (callback: () => void) => subscribeVoid('cortana:toggle-vision', callback),
  onEmergencyStop: (callback: () => void) => subscribeVoid('cortana:emergency-stop', callback),
  captureScreen: () => ipcRenderer.invoke('cortana:capture-screen'),
  getBrasiliaTime: () => ipcRenderer.invoke('cortana:get-brasilia-time'),
  searchMemory: (query?: string, limit?: number) =>
    ipcRenderer.invoke('cortana:search-memory', { query, limit }),
  getMemories: () => ipcRenderer.invoke('cortana:get-memories'),
  addMemory: (content: string) => ipcRenderer.invoke('cortana:add-memory', content),
  deleteMemory: (id: string) => ipcRenderer.invoke('cortana:delete-memory', id),
  onMemoriesUpdated: (callback: (items: MemoryItem[]) => void) =>
    subscribe('cortana:memories-updated', callback),
  getHistory: () => ipcRenderer.invoke('cortana:get-history'),
  appendHistory: (entry) => ipcRenderer.invoke('cortana:append-history', entry),
  clearHistory: () => ipcRenderer.invoke('cortana:clear-history'),
  onHistoryUpdated: (callback: (items: HistoryItem[]) => void) =>
    subscribe('cortana:history-updated', callback),
  getActions: () => ipcRenderer.invoke('cortana:get-actions'),
  clearActions: () => ipcRenderer.invoke('cortana:clear-actions'),
  onActionsUpdated: (callback: (items: ActionLogItem[]) => void) =>
    subscribe('cortana:actions-updated', callback),
  onCurrentAction: (callback: (live: LiveActionStatus | null) => void) =>
    subscribe('cortana:current-action', callback),
  listSkills: () => ipcRenderer.invoke('cortana:list-skills'),
  readSkill: (name: string) => ipcRenderer.invoke('cortana:read-skill', name),
  saveSkill: (nome: string, conteudo: string) =>
    ipcRenderer.invoke('cortana:save-skill', { nome, conteudo }),
  deleteSkill: (id: string) => ipcRenderer.invoke('cortana:delete-skill', id),
  openSkillsFolder: () => ipcRenderer.invoke('cortana:open-skills-folder'),
  onSkillsUpdated: (callback: (items: MarkdownDocItem[]) => void) =>
    subscribe('cortana:skills-updated', callback),
  listNotes: () => ipcRenderer.invoke('cortana:list-notes'),
  readNote: (name: string) => ipcRenderer.invoke('cortana:read-note', name),
  saveNote: (nome: string, conteudo: string, modo = 'substituir') =>
    ipcRenderer.invoke('cortana:save-note', { nome, conteudo, modo }),
  openNotesFolder: () => ipcRenderer.invoke('cortana:open-notes-folder'),
  onNotesUpdated: (callback: (items: MarkdownDocItem[]) => void) =>
    subscribe('cortana:notes-updated', callback),
  listRoutines: () => ipcRenderer.invoke('cortana:list-routines'),
  createRoutine: (input) => ipcRenderer.invoke('cortana:create-routine', input),
  updateRoutine: (id, patch) => ipcRenderer.invoke('cortana:update-routine', { id, patch }),
  toggleRoutine: (idOrTitle: string, enabled?: boolean) =>
    ipcRenderer.invoke('cortana:toggle-routine', { idOrTitle, enabled }),
  deleteRoutine: (idOrTitle: string) => ipcRenderer.invoke('cortana:delete-routine', idOrTitle),
  testRoutineNow: (id: string) => ipcRenderer.invoke('cortana:test-routine-now', id),
  onRoutinesUpdated: (callback: (items: RoutineItem[]) => void) =>
    subscribe('cortana:routines-updated', callback),
  onRunRoutine: (callback: (payload: RoutineExecutionPayload) => void) =>
    subscribe('cortana:run-routine', callback),
  ackRoutine: (routineId: string) => {
    ipcRenderer.send('cortana:routine-ack', routineId);
  },
  getSettings: () => ipcRenderer.invoke('cortana:get-settings'),
  updateSettings: (patch: Partial<CortanaSettings>) =>
    ipcRenderer.invoke('cortana:update-settings', patch),
  completeOnboarding: (input: { assistantName: string; userName?: string; voiceName: string }) =>
    ipcRenderer.invoke('cortana:complete-onboarding', input),
  onSettingsUpdated: (callback: (settings: CortanaSettings) => void) =>
    subscribe('cortana:settings-updated', callback),
  startClaudeCode: (nomeProjeto: string, pedido: string) =>
    ipcRenderer.invoke('cortana:claude-code-start', { nomeProjeto, pedido }),
  getClaudeCodeStatus: () => ipcRenderer.invoke('cortana:claude-code-status'),
  onClaudeCodeDone: (callback: (payload: ClaudeCodeDonePayload) => void) =>
    subscribe('cortana:claude-code-done', callback),
  listApiKeys: () => ipcRenderer.invoke('cortana:list-api-keys'),
  addApiKey: (key: string, label?: string) =>
    ipcRenderer.invoke('cortana:add-api-key', { key, label }),
  removeApiKey: (id: string) => ipcRenderer.invoke('cortana:remove-api-key', id),
  setPreferredApiKey: (id: string) => ipcRenderer.invoke('cortana:set-preferred-api-key', id),
  resetKeyCooldowns: () => ipcRenderer.invoke('cortana:reset-key-cooldowns'),
  setKeyDailyLimit: (keyId: string, limit: number | null) =>
    ipcRenderer.invoke('cortana:set-key-daily-limit', { keyId, limit }),
  resetKeyUsage: (keyId?: string) => ipcRenderer.invoke('cortana:reset-key-usage', keyId),
  reportKeyQuota: (keyId: string, reason: string, kind?: 'quota' | 'auth') =>
    ipcRenderer.invoke('cortana:report-key-quota', { keyId, reason, kind }),
  onApiKeysUpdated: (callback: (items: ApiKeySummary[]) => void) =>
    subscribe('cortana:api-keys-updated', callback),
  openCortanaChrome: (url?: string) => ipcRenderer.invoke('cortana:open-chrome', url),
  chromeAbrir: (url: string) => ipcRenderer.invoke('cortana:chrome-abrir', url),
  chromeLer: () => ipcRenderer.invoke('cortana:chrome-ler'),
  chromeClicar: (numero: number) => ipcRenderer.invoke('cortana:chrome-clicar', numero),
  chromeEscrever: (numero: number, texto: string, enviar = false) =>
    ipcRenderer.invoke('cortana:chrome-escrever', { numero, texto, enviar }),
  chromeTecla: (tecla: string) => ipcRenderer.invoke('cortana:chrome-tecla', tecla),
  chromeRolar: (direcao = 'baixo', quantidade?: number) =>
    ipcRenderer.invoke('cortana:chrome-rolar', { direcao, quantidade }),
  chromeVoltar: () => ipcRenderer.invoke('cortana:chrome-voltar'),
  abrirPrograma: (programa: string) => ipcRenderer.invoke('cortana:abrir-programa', programa),
  operarPrograma: (programa: string | undefined, tarefa: string) =>
    ipcRenderer.invoke('cortana:operar-programa', { programa, tarefa }),
  analisarTela: (pergunta?: string) => ipcRenderer.invoke('cortana:analisar-tela', pergunta),
  controlarJanela: (
    janela: string,
    acao: 'minimizar' | 'maximizar' | 'restaurar' | 'focar',
  ) => ipcRenderer.invoke('cortana:controlar-janela', { janela, acao }),
  controlarMidia: (acao: 'play_pause' | 'proxima' | 'anterior' | 'parar') =>
    ipcRenderer.invoke('cortana:controlar-midia', acao),
  ajustarVolume: (acao: 'aumentar' | 'diminuir' | 'mutar', passos?: number) =>
    ipcRenderer.invoke('cortana:ajustar-volume', { acao, passos }),
  lerClipboard: () => ipcRenderer.invoke('cortana:ler-clipboard'),
  copiarClipboard: (texto: string) => ipcRenderer.invoke('cortana:copiar-clipboard', texto),
  lerTextoSelecionado: () => ipcRenderer.invoke('cortana:ler-texto-selecionado'),
  tirarPrint: (salvarDesktop = true, copiarClipboard = true) =>
    ipcRenderer.invoke('cortana:tirar-print', { salvarDesktop, copiarClipboard }),
  extrairTextoTela: (alvo?: string, copiarClipboard = true) =>
    ipcRenderer.invoke('cortana:extrair-texto-tela', { alvo, copiarClipboard }),
  minimizarTudo: () => ipcRenderer.invoke('cortana:minimizar-tudo'),
  previewVoice: (voiceName: string, assistantName?: string, userName?: string) =>
    ipcRenderer.invoke('cortana:preview-voice', { voiceName, assistantName, userName }),
  listWorkModes: () => ipcRenderer.invoke('cortana:list-work-modes'),
  saveWorkMode: (mode: Omit<WorkModeItem, 'id'> & { id?: string }) =>
    ipcRenderer.invoke('cortana:save-work-mode', mode),
  deleteWorkMode: (id: string) => ipcRenderer.invoke('cortana:delete-work-mode', id),
  activateWorkMode: (nameOrId: string) =>
    ipcRenderer.invoke('cortana:activate-work-mode', nameOrId),
  onWorkModesUpdated: (callback: (items: WorkModeItem[]) => void) =>
    subscribe('cortana:work-modes-updated', callback),
  runTextAgent: (
    prompt: string,
    history: Array<{ role: 'user' | 'assistant'; text: string }>,
  ) => ipcRenderer.invoke('cortana:run-text-agent', { prompt, history }),
  checkForUpdates: (updateSource?: string) =>
    ipcRenderer.invoke('cortana:check-for-updates', updateSource),
  installUpdate: (installerPath: string, silent = true) =>
    ipcRenderer.invoke('cortana:install-update', { installerPath, silent }),
  onUpdateAvailable: (callback: (info: UpdateCheckResult) => void) =>
    subscribe('cortana:update-available', callback),
  getGoogleIntegrationStatus: () => ipcRenderer.invoke('cortana:google-status'),
  saveGoogleCredentials: (clientId: string, clientSecret?: string) =>
    ipcRenderer.invoke('cortana:google-save-credentials', { clientId, clientSecret }),
  connectGoogleAccount: () => ipcRenderer.invoke('cortana:google-connect'),
  connectGoogleBrowser: () => ipcRenderer.invoke('cortana:google-connect-browser'),
  cancelGoogleConnect: () => ipcRenderer.invoke('cortana:google-cancel-connect'),
  disconnectGoogleAccount: () => ipcRenderer.invoke('cortana:google-disconnect'),
  setGoogleAppToggle: (appKey: 'gmail' | 'calendar' | 'meet', enabled: boolean) =>
    ipcRenderer.invoke('cortana:google-toggle-app', { appKey, enabled }),
  onGoogleIntegrationUpdated: (callback: (status: GoogleIntegrationStatus) => void) =>
    subscribe('cortana:google-integration-updated', callback),
  gmailListarEmails: (consulta?: string, limite = 6) =>
    ipcRenderer.invoke('cortana:gmail-listar-emails', { consulta, limite }),
  gmailEnviarEmail: (para: string, assunto: string, corpo: string) =>
    ipcRenderer.invoke('cortana:gmail-enviar-email', { para, assunto, corpo }),
  agendaListarEventos: (dias = 7, limite = 10) =>
    ipcRenderer.invoke('cortana:agenda-listar-eventos', { dias, limite }),
  agendaCriarEvento: (input: {
    titulo: string;
    inicioIso: string;
    fimIso?: string;
    descricao?: string;
    criarMeet?: boolean;
  }) => ipcRenderer.invoke('cortana:agenda-criar-evento', input),
  agendaRemoverEvento: (input: { tituloOuId: string; data?: string }) =>
    ipcRenderer.invoke('cortana:agenda-remover-evento', input),
  meetCriarReuniao: (input?: {
    titulo?: string;
    inicioIso?: string;
    duracaoMinutos?: number;
  }) => ipcRenderer.invoke('cortana:meet-criar-reuniao', input ?? {}),
  abrirPasta: (pasta: string) => ipcRenderer.invoke('cortana:abrir-pasta', pasta),
  abrirNoNavegadorPadrao: (url: string, navegador?: string) =>
    ipcRenderer.invoke('cortana:abrir-navegador-padrao', navegador ? { url, navegador } : url),
  abrirSolucao: (alvo: string) => ipcRenderer.invoke('cortana:abrir-solucao', alvo),
  pesquisarWeb: (consulta: string) => ipcRenderer.invoke('cortana:pesquisar-web', consulta),
  salvarArquivoDesktop: (nomeArquivo: string, conteudo: string) =>
    ipcRenderer.invoke('cortana:salvar-arquivo-desktop', { nomeArquivo, conteudo }),
  reportUserSpeech: (transcript: string) =>
    ipcRenderer.invoke('cortana:report-user-speech', transcript),
  executeConfirmedAction: () => ipcRenderer.invoke('cortana:execute-confirmed-action'),
  cancelPendingAction: () => ipcRenderer.invoke('cortana:cancel-pending-action'),
  showDiagram: (payload: DiagramPayload) => {
    ipcRenderer.send('cortana:show-diagram', payload);
  },
  hideDiagram: () => {
    ipcRenderer.send('cortana:hide-diagram');
  },
  onDiagramData: (callback: (payload: DiagramPayload) => void) =>
    subscribe('cortana:diagram-data', callback),
  setVisionState: (enabled: boolean, fullScreen = false) => {
    ipcRenderer.send('cortana:set-vision-state', { enabled, fullScreen });
  },
  onOverlayState: (callback: (payload: OverlayStatePayload) => void) =>
    subscribe('cortana:overlay-state', callback),
  openPanel: (tab?: string) => {
    ipcRenderer.send('cortana:open-panel', tab);
  },
  onPanelTab: (callback) => subscribe('cortana:panel-set-tab', callback),
};

contextBridge.exposeInMainWorld('cortana', bridge);
