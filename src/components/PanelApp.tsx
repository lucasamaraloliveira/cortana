import { useEffect, useState, type FormEvent } from 'react';
import { formatBrasiliaDateTime } from '../lib/brasiliaTime';
import { playVoicePreview } from '../lib/voicePreview';
import { VOICE_OPTIONS } from '../lib/voices';
import { CustomSelect } from './CustomSelect';
import type {
  ActionLogItem,
  ActionStatus,
  ApiKeySummary,
  CortanaSettings,
  GoogleIntegrationStatus,
  HistoryItem,
  MarkdownDocItem,
  MemoryItem,
  OrbColorTheme,
  OrbSizeOption,
  RoutineItem,
  UpdateCheckResult,
  WorkModeItem,
} from '../types';

type PanelTab =
  | 'memories'
  | 'history'
  | 'actions'
  | 'skills'
  | 'notes'
  | 'routines'
  | 'modes'
  | 'integrations'
  | 'settings';

const ACTION_BADGE: Record<ActionStatus, { label: string; classes: string }> = {
  running: {
    label: 'Em andamento',
    classes: 'border-cyan-400/35 bg-cyan-500/15 text-cyan-200',
  },
  success: {
    label: 'Concluído',
    classes: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200',
  },
  waiting_confirmation: {
    label: 'Aguardando confirmação',
    classes: 'border-amber-400/35 bg-amber-500/15 text-amber-200',
  },
  cancelled: {
    label: 'Cancelado',
    classes: 'border-slate-400/30 bg-slate-500/15 text-slate-300',
  },
  error: {
    label: 'Erro',
    classes: 'border-red-400/35 bg-red-500/15 text-red-200',
  },
};

const COLOR_OPTIONS: Array<{ value: OrbColorTheme; label: string; swatch: string }> = [
  { value: 'cyan', label: 'Azul Cortana', swatch: 'bg-sky-400 shadow-[0_0_12px_#38bdf8]' },
  { value: 'violet', label: 'Violeta Neon', swatch: 'bg-purple-400 shadow-[0_0_12px_#c084fc]' },
  { value: 'emerald', label: 'Esmeralda', swatch: 'bg-emerald-400 shadow-[0_0_12px_#34d399]' },
  { value: 'amber', label: 'Âmbar Solar', swatch: 'bg-amber-400 shadow-[0_0_12px_#fbbf24]' },
];

const SIZE_OPTIONS: Array<{ value: OrbSizeOption; label: string; hint: string }> = [
  { value: 'small', label: 'Pequena', hint: '118 px' },
  { value: 'medium', label: 'Média', hint: '156 px' },
  { value: 'large', label: 'Grande', hint: '192 px' },
];

function formatTimestamp(iso: string): string {
  return formatBrasiliaDateTime(iso);
}

function normalizeFilterText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function getInitialPanelTab(): PanelTab {
  const hash = window.location.hash;
  const queryIndex = hash.indexOf('?');
  if (queryIndex === -1) return 'memories';
  const params = new URLSearchParams(hash.slice(queryIndex + 1));
  const requested = params.get('tab');
  if (
    requested === 'memories' ||
    requested === 'history' ||
    requested === 'actions' ||
    requested === 'skills' ||
    requested === 'notes' ||
    requested === 'routines' ||
    requested === 'modes' ||
    requested === 'integrations' ||
    requested === 'settings'
  ) {
    return requested;
  }
  return 'memories';
}

export function PanelApp() {
  const [tab, setTab] = useState<PanelTab>(getInitialPanelTab);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [actions, setActions] = useState<ActionLogItem[]>([]);
  const [skills, setSkills] = useState<MarkdownDocItem[]>([]);
  const [notes, setNotes] = useState<MarkdownDocItem[]>([]);
  const [routines, setRoutines] = useState<RoutineItem[]>([]);
  const [workModes, setWorkModes] = useState<WorkModeItem[]>([]);
  const [settings, setSettings] = useState<CortanaSettings>({
    assistantName: 'Cortana',
    userName: '',
    voiceName: 'Aoede',
    orbColor: 'cyan',
    orbSize: 'medium',
    showCaptions: false,
    startWithWindows: false,
    wakeWordEnabled: false,
    updateSource: '',
    onboardingCompleted: true,
  });
  const [nameDraft, setNameDraft] = useState('Cortana');
  const [nameSaveFeedback, setNameSaveFeedback] = useState<string | null>(null);
  const [userNameDraft, setUserNameDraft] = useState('');
  const [userNameSaveFeedback, setUserNameSaveFeedback] = useState<string | null>(null);
  const [updateSourceDraft, setUpdateSourceDraft] = useState('');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<UpdateCheckResult | null>(null);
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);
  const [testingVoice, setTestingVoice] = useState(false);
  const [voicePreviewMessage, setVoicePreviewMessage] = useState<string | null>(null);
  const [skillEditorOpen, setSkillEditorOpen] = useState(false);
  const [skillNameDraft, setSkillNameDraft] = useState('');
  const [skillContentDraft, setSkillContentDraft] = useState('');
  const [skillFeedback, setSkillFeedback] = useState<string | null>(null);
  const [editingRoutineId, setEditingRoutineId] = useState<string | null>(null);
  const [routineTitleDraft, setRoutineTitleDraft] = useState('');
  const [routineTimeDraft, setRoutineTimeDraft] = useState('');
  const [routinePromptDraft, setRoutinePromptDraft] = useState('');
  const [routineFeedback, setRoutineFeedback] = useState<string | null>(null);
  const [modeEditorOpen, setModeEditorOpen] = useState(false);
  const [editingModeId, setEditingModeId] = useState<string | undefined>(undefined);
  const [modeNameDraft, setModeNameDraft] = useState('');
  const [modeAppsDraft, setModeAppsDraft] = useState('');
  const [modeUrlsDraft, setModeUrlsDraft] = useState('');
  const [modeFoldersDraft, setModeFoldersDraft] = useState('');
  const [modeMinimizeDraft, setModeMinimizeDraft] = useState(false);
  const [modeMuteDraft, setModeMuteDraft] = useState(false);
  const [modeFeedback, setModeFeedback] = useState<string | null>(null);
  const [apiKeys, setApiKeys] = useState<ApiKeySummary[]>([]);
  const [newKeyInput, setNewKeyInput] = useState('');
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [keyError, setKeyError] = useState<string | null>(null);
  const [openingChrome, setOpeningChrome] = useState(false);
  const [historyFilter, setHistoryFilter] = useState('');
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [googleStatus, setGoogleStatus] = useState<GoogleIntegrationStatus>({
    connected: false,
    hasClientCredentials: false,
    apps: { gmail: false, calendar: false, meet: false },
  });
  const [googleClientIdDraft, setGoogleClientIdDraft] = useState('');
  const [googleClientSecretDraft, setGoogleClientSecretDraft] = useState('');
  const [googleConnecting, setGoogleConnecting] = useState(false);
  const [googleFeedback, setGoogleFeedback] = useState<string | null>(null);
  const [googleTestOutput, setGoogleTestOutput] = useState<string | null>(null);
  const [showGoogleGuide, setShowGoogleGuide] = useState(false);
  const [showAdvancedOAuth, setShowAdvancedOAuth] = useState(false);

  const refreshSkillsAndNotes = async () => {
    const [loadedSkills, loadedNotes] = await Promise.all([
      window.cortana.listSkills(),
      window.cortana.listNotes(),
    ]);
    setSkills(loadedSkills);
    setNotes(loadedNotes);
  };

  useEffect(() => {
    let active = true;
    void window.cortana.getMemories().then((items) => active && setMemories(items));
    void window.cortana.getHistory().then((items) => active && setHistory(items));
    void window.cortana.getActions().then((items) => active && setActions(items));
    void window.cortana.listSkills().then((items) => active && setSkills(items));
    void window.cortana.listNotes().then((items) => active && setNotes(items));
    void window.cortana.listRoutines().then((items) => active && setRoutines(items));
    void window.cortana.listWorkModes().then((items) => active && setWorkModes(items));
    void window.cortana.getSettings().then((s) => {
      if (!active) return;
      setSettings(s);
      setNameDraft(s.assistantName);
      setUserNameDraft(s.userName ?? '');
      setUpdateSourceDraft(s.updateSource ?? '');
    });
    void window.cortana.listApiKeys().then((items) => active && setApiKeys(items));
    void window.cortana.getGoogleIntegrationStatus().then((st) => active && setGoogleStatus(st));

    const unsubMemories = window.cortana.onMemoriesUpdated(setMemories);
    const unsubHistory = window.cortana.onHistoryUpdated(setHistory);
    const unsubActions = window.cortana.onActionsUpdated(setActions);
    const unsubNotes = window.cortana.onNotesUpdated(setNotes);
    const unsubSkills = window.cortana.onSkillsUpdated(setSkills);
    const unsubRoutines = window.cortana.onRoutinesUpdated(setRoutines);
    const unsubModes = window.cortana.onWorkModesUpdated(setWorkModes);
    const unsubSettings = window.cortana.onSettingsUpdated((s) => {
      setSettings(s);
      setNameDraft(s.assistantName);
      setUserNameDraft(s.userName ?? '');
      setUpdateSourceDraft(s.updateSource ?? '');
    });
    const unsubUpdate = window.cortana.onUpdateAvailable((info) => {
      setUpdateStatus(info);
      setUpdateMessage('Nova atualização encontrada pronta para instalar!');
    });
    const unsubGoogle = window.cortana.onGoogleIntegrationUpdated(setGoogleStatus);
    const unsubKeys = window.cortana.onApiKeysUpdated(setApiKeys);
    const unsubTab = window.cortana.onPanelTab(setTab);

    return () => {
      active = false;
      unsubMemories();
      unsubHistory();
      unsubActions();
      unsubNotes();
      unsubSkills();
      unsubRoutines();
      unsubModes();
      unsubSettings();
      unsubUpdate();
      unsubGoogle();
      unsubKeys();
      unsubTab();
    };
  }, []);

  const handleOpenChrome = async () => {
    setOpeningChrome(true);
    try {
      await window.cortana.openCortanaChrome();
    } finally {
      setOpeningChrome(false);
    }
  };

  const handleUpdateSettings = async (patch: Partial<CortanaSettings>) => {
    const updated = await window.cortana.updateSettings(patch);
    setSettings(updated);
    setNameDraft(updated.assistantName);
    setUserNameDraft(updated.userName ?? '');
  };

  const handleSaveAssistantName = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = nameDraft.replace(/\s+/g, ' ').trim();
    if (cleaned.length < 2) {
      setNameSaveFeedback('Digite um nome com pelo menos 2 caracteres.');
      return;
    }
    const updated = await window.cortana.updateSettings({ assistantName: cleaned });
    setSettings(updated);
    setNameDraft(updated.assistantName);
    setNameSaveFeedback(`Nome atualizado para ${updated.assistantName}.`);
  };

  const handleSaveUserName = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = userNameDraft.replace(/\s+/g, ' ').trim().slice(0, 40);
    const updated = await window.cortana.updateSettings({ userName: cleaned });
    setSettings(updated);
    setUserNameDraft(updated.userName ?? '');
    setUserNameSaveFeedback(
      updated.userName
        ? `Perfeito! ${updated.assistantName} agora te chama de ${updated.userName}.`
        : 'Nome do usuário removido.',
    );
  };

  const handleAddApiKey = async (e: FormEvent) => {
    e.preventDefault();
    setKeyError(null);
    const res = await window.cortana.addApiKey(newKeyInput, newKeyLabel);
    if (!res.ok) {
      setKeyError(res.erro ?? 'Não foi possível adicionar a chave.');
      return;
    }
    setApiKeys(res.list);
    setNewKeyInput('');
    setNewKeyLabel('');
  };

  return (
    <div className="flex h-screen w-screen flex-col bg-[#090d16] text-slate-100 select-text">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-slate-950/70 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-cyan-400 shadow-[0_0_10px_#22d3ee]" />
          <h1 className="text-sm font-semibold tracking-wide text-slate-50">
            {settings.assistantName} — Painel
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={openingChrome}
            onClick={() => void handleOpenChrome()}
            className="rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 transition-colors hover:bg-emerald-500/25 disabled:opacity-60 cursor-pointer"
          >
            {openingChrome ? 'Abrindo Chrome...' : 'Abrir Chrome da Cortana'}
          </button>

          <nav className="flex flex-wrap items-center gap-1" aria-label="Seções do painel">
            <button
              type="button"
              onClick={() => setTab('memories')}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                tab === 'memories'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/35'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'
              }`}
            >
              Memórias ({memories.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                tab === 'history'
                  ? 'bg-violet-500/20 text-violet-200 border border-violet-400/35'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'
              }`}
            >
              Histórico ({history.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('actions')}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                tab === 'actions'
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-400/35'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'
              }`}
            >
              Ações ({actions.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('skills');
                void refreshSkillsAndNotes();
              }}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                tab === 'skills'
                  ? 'bg-teal-500/20 text-teal-200 border border-teal-400/35'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'
              }`}
            >
              Skills ({skills.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('notes');
                void refreshSkillsAndNotes();
              }}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                tab === 'notes'
                  ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-400/35'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'
              }`}
            >
              Notas ({notes.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('routines')}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                tab === 'routines'
                  ? 'bg-amber-500/20 text-amber-200 border border-amber-400/35'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'
              }`}
            >
              Rotinas ({routines.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('modes')}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                tab === 'modes'
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'
              }`}
            >
              Modos ({workModes.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('integrations')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                tab === 'integrations'
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-400/35'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'
              }`}
            >
              <span
                className={`inline-block h-1.5 w-1.5 rounded-full ${
                  googleStatus.connected ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-slate-500'
                }`}
              />
              Integrações
            </button>
            <button
              type="button"
              onClick={() => setTab('settings')}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                tab === 'settings'
                  ? 'bg-white/15 text-white border border-white/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'
              }`}
            >
              Ajustes
            </button>
          </nav>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-5">
        {tab === 'memories' && (
          <section aria-label="Memórias salvas" className="mx-auto max-w-3xl space-y-2.5">
            {memories.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/15 bg-slate-900/40 p-8 text-center">
                <p className="text-sm font-medium text-slate-200">Nenhuma memória salva ainda</p>
                <p className="mt-1.5 text-xs text-slate-400">
                  Durante uma conversa, diga algo como &ldquo;lembra que eu prefiro respostas
                  diretas&rdquo; ou &ldquo;lembra que minha reunião é às 15h&rdquo;.
                </p>
              </div>
            ) : (
              memories.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start justify-between gap-4 rounded-xl border border-white/10 bg-slate-900/70 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm leading-relaxed text-slate-100">{item.content}</p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Salvo em {formatTimestamp(item.createdAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void window.cortana.deleteMemory(item.id).then(setMemories)}
                    className="shrink-0 rounded-lg border border-red-400/25 bg-red-500/10 px-2.5 py-1 text-xs font-medium text-red-200 transition-colors hover:bg-red-500/25 cursor-pointer"
                  >
                    Apagar
                  </button>
                </div>
              ))
            )}
          </section>
        )}

        {tab === 'history' && (() => {
          const normFilter = normalizeFilterText(historyFilter);
          const filteredHistory = normFilter
            ? history.filter((item) => {
                const when = item.brasiliaDateTime ?? formatTimestamp(item.timestamp);
                return (
                  normalizeFilterText(item.text).includes(normFilter) ||
                  normalizeFilterText(when).includes(normFilter)
                );
              })
            : history;
          const hiddenCount =
            !normFilter && !showAllHistory && filteredHistory.length > 200
              ? filteredHistory.length - 200
              : 0;
          const visibleHistory =
            hiddenCount > 0 ? filteredHistory.slice(-200) : filteredHistory;

          return (
            <section aria-label="Histórico da conversa" className="mx-auto max-w-3xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-400">
                  Memória permanente ({history.length} mensagens salvas · Horário de Brasília)
                </p>
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void window.cortana.clearHistory().then(setHistory)}
                    className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs text-slate-300 transition-colors hover:bg-red-500/20 hover:text-red-200 cursor-pointer"
                  >
                    Limpar histórico
                  </button>
                )}
              </div>

              {history.length > 0 && (
                <input
                  type="search"
                  value={historyFilter}
                  onChange={(e) => setHistoryFilter(e.target.value)}
                  placeholder="Pesquisar em todas as conversas salvas..."
                  className="w-full rounded-xl border border-white/15 bg-slate-950/75 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-violet-400"
                />
              )}

              {history.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/15 bg-slate-900/40 p-8 text-center">
                  <p className="text-sm font-medium text-slate-200">Histórico vazio</p>
                  <p className="mt-1.5 text-xs text-slate-400">
                    Tudo o que vocês conversarem daqui em diante ficará salvo permanentemente aqui.
                  </p>
                </div>
              ) : visibleHistory.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/15 bg-slate-900/40 p-6 text-center">
                  <p className="text-xs text-slate-300">
                    Nenhuma conversa encontrada para &ldquo;{historyFilter}&rdquo;.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {hiddenCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowAllHistory(true)}
                      className="w-full rounded-xl border border-violet-400/25 bg-violet-500/10 py-2 text-xs font-medium text-violet-200 transition-colors hover:bg-violet-500/20 cursor-pointer"
                    >
                      Mostrar todas as {hiddenCount} mensagens anteriores
                    </button>
                  )}
                  {visibleHistory.map((item) => (
                    <article
                      key={item.id}
                      className={`rounded-xl border px-4 py-3 ${
                        item.role === 'user'
                          ? 'border-cyan-500/20 bg-cyan-950/20'
                          : 'border-violet-500/20 bg-slate-900/75'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span
                          className={`font-semibold ${
                            item.role === 'user' ? 'text-cyan-300' : 'text-violet-300'
                          }`}
                        >
                          {item.role === 'user' ? 'Você' : settings.assistantName}
                        </span>
                        <span className="text-slate-500">
                          {item.brasiliaDateTime ?? formatTimestamp(item.timestamp)}
                        </span>
                      </div>
                      <p className="mt-1 text-sm leading-relaxed text-slate-100 whitespace-pre-wrap">
                        {item.text}
                      </p>
                      {item.sources && item.sources.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {item.sources.map((src) => (
                            <span
                              key={src.uri}
                              title={src.uri}
                              className="rounded-md border border-sky-400/20 bg-sky-500/10 px-2 py-0.5 text-[11px] text-sky-200"
                            >
                              {src.title}
                            </span>
                          ))}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          );
        })()}

        {tab === 'actions' && (
          <section aria-label="Ações executadas no PC" className="mx-auto max-w-3xl space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs text-slate-400">
                Passo a passo do que a Cortana executou no computador ({actions.length})
              </p>
              {actions.length > 0 && (
                <button
                  type="button"
                  onClick={() => void window.cortana.clearActions().then(setActions)}
                  className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs text-slate-300 transition-colors hover:bg-red-500/20 hover:text-red-200 cursor-pointer"
                >
                  Limpar ações
                </button>
              )}
            </div>

            {actions.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/15 bg-slate-900/40 p-8 text-center">
                <p className="text-sm font-medium text-slate-200">Nenhuma ação registrada ainda</p>
                <p className="mt-1.5 text-xs text-slate-400">
                  Peça para a Cortana abrir um site no Chrome dela, operar um programa ou salvar um
                  arquivo para acompanhar cada passo aqui.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {actions.map((item) => {
                  const badge = ACTION_BADGE[item.status] ?? ACTION_BADGE.running;
                  return (
                    <article
                      key={item.id}
                      className="rounded-xl border border-white/10 bg-slate-900/75 px-4 py-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.classes}`}
                          >
                            {badge.label}
                          </span>
                          <span className="text-[11px] font-mono text-slate-400">{item.tool}</span>
                        </div>
                        <span className="text-[11px] text-slate-500">
                          {formatTimestamp(item.timestamp)}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm font-medium text-slate-100">{item.summary}</p>
                      {item.detail && (
                        <p className="mt-1 text-xs leading-relaxed text-slate-300">{item.detail}</p>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {tab === 'skills' && (
          <section aria-label="Skills disponíveis" className="mx-auto max-w-3xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-400">
                Arquivos .md com instruções lidas automaticamente pela Cortana
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSkillNameDraft('');
                    setSkillContentDraft('# Nova skill\n\nDescreva aqui o que a assistente deve fazer:\n\n1. ');
                    setSkillFeedback(null);
                    setSkillEditorOpen(true);
                  }}
                  className="rounded-lg border border-cyan-400/40 bg-cyan-500/20 px-3 py-1 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 cursor-pointer"
                >
                  + Nova Skill
                </button>
                <button
                  type="button"
                  onClick={() => void refreshSkillsAndNotes()}
                  className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs text-slate-200 hover:bg-white/10 cursor-pointer"
                >
                  Atualizar
                </button>
                <button
                  type="button"
                  onClick={() => void window.cortana.openSkillsFolder()}
                  className="rounded-lg border border-teal-400/35 bg-teal-500/15 px-3 py-1 text-xs font-medium text-teal-200 hover:bg-teal-500/25 cursor-pointer"
                >
                  Abrir pasta de skills
                </button>
              </div>
            </div>

            {skillEditorOpen && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await window.cortana.saveSkill(skillNameDraft, skillContentDraft);
                  if (!res.ok) {
                    setSkillFeedback(res.erro ?? 'Não foi possível salvar a skill.');
                    return;
                  }
                  setSkills(res.list);
                  setSkillEditorOpen(false);
                  setSkillFeedback('Skill salva com sucesso.');
                }}
                className="space-y-3 rounded-2xl border border-teal-400/35 bg-slate-900/90 p-4"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-teal-200">Editor de Skill (.md)</h2>
                  <button
                    type="button"
                    onClick={() => setSkillEditorOpen(false)}
                    className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
                <input
                  type="text"
                  placeholder="Nome da skill (ex.: resumo-diario)"
                  value={skillNameDraft}
                  onChange={(e) => setSkillNameDraft(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-teal-400"
                />
                <textarea
                  rows={7}
                  placeholder="# Título da skill&#10;&#10;Instruções passo a passo..."
                  value={skillContentDraft}
                  onChange={(e) => setSkillContentDraft(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-slate-950 p-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-teal-400"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setSkillEditorOpen(false)}
                    className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg border border-teal-400/45 bg-teal-500/20 px-3.5 py-1.5 text-xs font-semibold text-teal-100 hover:bg-teal-500/30 cursor-pointer"
                  >
                    Salvar Skill
                  </button>
                </div>
              </form>
            )}

            {skillFeedback && (
              <p role="status" className="text-xs text-teal-200">
                {skillFeedback}
              </p>
            )}

            {skills.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/15 bg-slate-900/40 p-8 text-center">
                <p className="text-sm font-medium text-slate-200">Nenhuma skill encontrada</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {skills.map((skill) => (
                  <article
                    key={skill.id}
                    className="rounded-xl border border-white/10 bg-slate-900/75 px-4 py-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-teal-200">{skill.title}</h2>
                        <span className="text-[11px] font-mono text-slate-400">{skill.filename}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSkillNameDraft(skill.id);
                            setSkillContentDraft(skill.content.trim());
                            setSkillFeedback(null);
                            setSkillEditorOpen(true);
                          }}
                          className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs text-slate-200 hover:bg-white/10 cursor-pointer"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await window.cortana.deleteSkill(skill.id);
                            setSkills(res.list);
                            setSkillFeedback(res.ok ? `Skill "${skill.title}" apagada.` : (res.erro ?? null));
                          }}
                          className="rounded-lg border border-red-400/25 bg-red-500/10 px-2.5 py-1 text-xs text-red-200 hover:bg-red-500/25 cursor-pointer"
                        >
                          Apagar
                        </button>
                      </div>
                    </div>
                    <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-950/70 p-3 text-xs leading-relaxed text-slate-200 font-sans">
                      {skill.content.trim()}
                    </pre>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {tab === 'notes' && (
          <section aria-label="Notas da Cortana" className="mx-auto max-w-3xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-400">
                Arquivos .md que a Cortana consulta e atualiza por voz
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void refreshSkillsAndNotes()}
                  className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs text-slate-200 hover:bg-white/10 cursor-pointer"
                >
                  Atualizar
                </button>
                <button
                  type="button"
                  onClick={() => void window.cortana.openNotesFolder()}
                  className="rounded-lg border border-indigo-400/35 bg-indigo-500/15 px-3 py-1 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25 cursor-pointer"
                >
                  Abrir pasta de notas
                </button>
              </div>
            </div>

            {notes.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/15 bg-slate-900/40 p-8 text-center">
                <p className="text-sm font-medium text-slate-200">Nenhuma nota encontrada</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {notes.map((note) => (
                  <article
                    key={note.id}
                    className="rounded-xl border border-white/10 bg-slate-900/75 px-4 py-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-indigo-200">{note.title}</h2>
                      <div className="flex items-center gap-2 text-[11px] text-slate-400">
                        <span className="font-mono">{note.filename}</span>
                        <span>· {formatTimestamp(note.updatedAt)}</span>
                      </div>
                    </div>
                    <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-950/70 p-3 text-xs leading-relaxed text-slate-100 font-sans">
                      {note.content.trim()}
                    </pre>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {tab === 'routines' && (
          <section aria-label="Rotinas agendadas" className="mx-auto max-w-3xl space-y-3">
            <p className="text-xs text-slate-400">
              Tarefas agendadas por voz (disparam automaticamente enquanto a Cortana estiver aberta)
            </p>

            {editingRoutineId && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await window.cortana.updateRoutine(editingRoutineId, {
                    title: routineTitleDraft,
                    time: routineTimeDraft,
                    prompt: routinePromptDraft,
                  });
                  if (!res.ok) {
                    setRoutineFeedback(res.erro ?? 'Não foi possível atualizar a rotina.');
                    return;
                  }
                  setRoutines(res.list);
                  setEditingRoutineId(null);
                  setRoutineFeedback('Rotina atualizada.');
                }}
                className="space-y-3 rounded-2xl border border-amber-400/35 bg-slate-900/90 p-4"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-amber-200">Editar Rotina</h2>
                  <button
                    type="button"
                    onClick={() => setEditingRoutineId(null)}
                    className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    placeholder="Título da rotina"
                    value={routineTitleDraft}
                    onChange={(e) => setRoutineTitleDraft(e.target.value)}
                    className="sm:col-span-2 rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-slate-100 outline-none focus:border-amber-400"
                  />
                  <input
                    type="text"
                    placeholder="HH:MM (ex.: 09:00)"
                    value={routineTimeDraft}
                    onChange={(e) => setRoutineTimeDraft(e.target.value)}
                    className="rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-slate-100 outline-none focus:border-amber-400"
                  />
                </div>
                <textarea
                  rows={3}
                  placeholder="O que a assistente deve falar/fazer..."
                  value={routinePromptDraft}
                  onChange={(e) => setRoutinePromptDraft(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-slate-950 p-3 text-xs text-slate-100 outline-none focus:border-amber-400"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingRoutineId(null)}
                    className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg border border-amber-400/45 bg-amber-500/20 px-3.5 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/30 cursor-pointer"
                  >
                    Salvar Rotina
                  </button>
                </div>
              </form>
            )}

            {routineFeedback && (
              <p role="status" className="text-xs text-amber-200">
                {routineFeedback}
              </p>
            )}

            {routines.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/15 bg-slate-900/40 p-8 text-center">
                <p className="text-sm font-medium text-slate-200">Nenhuma rotina agendada</p>
                <p className="mt-1.5 text-xs text-slate-400">
                  Peça por voz algo como &ldquo;todo dia às 9 da manhã me fala a previsão do tempo
                  e os compromissos&rdquo;.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {routines.map((routine) => (
                  <article
                    key={routine.id}
                    className="rounded-xl border border-white/10 bg-slate-900/75 px-4 py-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                              routine.enabled
                                ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                                : 'border-slate-400/30 bg-slate-500/15 text-slate-300'
                            }`}
                          >
                            {routine.enabled ? 'Ativa' : 'Pausada'}
                          </span>
                          <span className="text-xs font-semibold text-amber-200">
                            {routine.scheduleType === 'daily'
                              ? `Todo dia às ${routine.time}`
                              : `Uma vez em ${routine.onceDate ?? ''} às ${routine.time}`}
                          </span>
                        </div>
                        <h2 className="mt-1.5 text-sm font-semibold text-slate-100">
                          {routine.title}
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-300">{routine.prompt}</p>
                        {(routine.skillName || routine.noteName || routine.lastRunAt) && (
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                            {routine.skillName && (
                              <span className="rounded bg-teal-500/10 px-2 py-0.5 text-teal-200">
                                Skill: {routine.skillName}
                              </span>
                            )}
                            {routine.noteName && (
                              <span className="rounded bg-indigo-500/10 px-2 py-0.5 text-indigo-200">
                                Nota: {routine.noteName}
                              </span>
                            )}
                            {routine.lastRunAt && (
                              <span>Último disparo: {formatTimestamp(routine.lastRunAt)}</span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingRoutineId(routine.id);
                            setRoutineTitleDraft(routine.title);
                            setRoutineTimeDraft(routine.time);
                            setRoutinePromptDraft(routine.prompt);
                            setRoutineFeedback(null);
                          }}
                          className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-white/10 cursor-pointer"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.cortana.testRoutineNow(routine.id)}
                          className="rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-1 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
                        >
                          Testar agora
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void window.cortana.toggleRoutine(routine.id, !routine.enabled)
                          }
                          className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-white/10 cursor-pointer"
                        >
                          {routine.enabled ? 'Pausar' : 'Retomar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.cortana.deleteRoutine(routine.id)}
                          className="rounded-lg border border-red-400/25 bg-red-500/10 px-2.5 py-1 text-xs font-medium text-red-200 hover:bg-red-500/25 cursor-pointer"
                        >
                          Apagar
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {tab === 'modes' && (
          <section aria-label="Modos rápidos" className="mx-auto max-w-3xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-400">
                Perfis de contexto acionáveis por voz (&ldquo;ativa modo foco&rdquo;) ou pela bandeja do sistema
              </p>
              <button
                type="button"
                onClick={() => {
                  setEditingModeId(undefined);
                  setModeNameDraft('');
                  setModeAppsDraft('');
                  setModeUrlsDraft('');
                  setModeFoldersDraft('');
                  setModeMinimizeDraft(false);
                  setModeMuteDraft(false);
                  setModeFeedback(null);
                  setModeEditorOpen(true);
                }}
                className="rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/30 cursor-pointer"
              >
                + Novo Modo
              </button>
            </div>

            {modeEditorOpen && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const splitCsv = (raw: string) =>
                    raw
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean);
                  const updated = await window.cortana.saveWorkMode({
                    id: editingModeId,
                    name: modeNameDraft.trim() || 'Novo Modo',
                    apps: splitCsv(modeAppsDraft),
                    urls: splitCsv(modeUrlsDraft),
                    folders: splitCsv(modeFoldersDraft),
                    minimizeOthers: modeMinimizeDraft,
                    muteAudio: modeMuteDraft,
                  });
                  setWorkModes(updated);
                  setModeEditorOpen(false);
                  setModeFeedback('Modo salvo com sucesso.');
                }}
                className="space-y-3 rounded-2xl border border-emerald-400/35 bg-slate-900/90 p-4"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-emerald-200">
                    {editingModeId ? 'Editar Modo' : 'Novo Modo Rápido'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setModeEditorOpen(false)}
                    className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
                <input
                  type="text"
                  placeholder="Nome do modo (ex.: Modo Reunião)"
                  value={modeNameDraft}
                  onChange={(e) => setModeNameDraft(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-slate-100 outline-none focus:border-emerald-400"
                />
                <input
                  type="text"
                  placeholder="Programas separados por vírgula (ex.: vscode, chrome, spotify)"
                  value={modeAppsDraft}
                  onChange={(e) => setModeAppsDraft(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-slate-100 outline-none focus:border-emerald-400"
                />
                <input
                  type="text"
                  placeholder="Sites separados por vírgula (ex.: https://github.com, https://calendar.google.com)"
                  value={modeUrlsDraft}
                  onChange={(e) => setModeUrlsDraft(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-slate-100 outline-none focus:border-emerald-400"
                />
                <input
                  type="text"
                  placeholder="Pastas separadas por vírgula (ex.: downloads, documentos)"
                  value={modeFoldersDraft}
                  onChange={(e) => setModeFoldersDraft(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-slate-100 outline-none focus:border-emerald-400"
                />
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-200">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={modeMinimizeDraft}
                      onChange={(e) => setModeMinimizeDraft(e.target.checked)}
                    />
                    <span>Minimizar janelas antes de abrir</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={modeMuteDraft}
                      onChange={(e) => setModeMuteDraft(e.target.checked)}
                    />
                    <span>Alternar áudio (mudo)</span>
                  </label>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setModeEditorOpen(false)}
                    className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg border border-emerald-400/45 bg-emerald-500/20 px-3.5 py-1.5 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/30 cursor-pointer"
                  >
                    Salvar Modo
                  </button>
                </div>
              </form>
            )}

            {modeFeedback && (
              <p role="status" className="text-xs text-emerald-200">
                {modeFeedback}
              </p>
            )}

            <div className="space-y-2.5">
              {workModes.map((mode) => (
                <article
                  key={mode.id}
                  className="rounded-xl border border-white/10 bg-slate-900/75 px-4 py-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <h2 className="text-sm font-semibold text-emerald-200">{mode.name}</h2>
                      <p className="text-xs text-slate-300">
                        {[
                          mode.apps.length > 0 ? `Apps: ${mode.apps.join(', ')}` : '',
                          mode.urls.length > 0 ? `Sites: ${mode.urls.join(', ')}` : '',
                          mode.folders.length > 0 ? `Pastas: ${mode.folders.join(', ')}` : '',
                          mode.minimizeOthers ? 'Minimiza janelas' : '',
                          mode.muteAudio ? 'Alterna mudo' : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Sem ações configuradas'}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await window.cortana.activateWorkMode(mode.id);
                          setModeFeedback(
                            res.ok
                              ? `Modo "${mode.name}" ativado!`
                              : String(res.erro ?? 'Erro ao ativar modo.'),
                          );
                        }}
                        className="rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                      >
                        Ativar agora
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingModeId(mode.id);
                          setModeNameDraft(mode.name);
                          setModeAppsDraft(mode.apps.join(', '));
                          setModeUrlsDraft(mode.urls.join(', '));
                          setModeFoldersDraft(mode.folders.join(', '));
                          setModeMinimizeDraft(mode.minimizeOthers);
                          setModeMuteDraft(mode.muteAudio);
                          setModeFeedback(null);
                          setModeEditorOpen(true);
                        }}
                        className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs text-slate-200 hover:bg-white/10 cursor-pointer"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const updated = await window.cortana.deleteWorkMode(mode.id);
                          setWorkModes(updated);
                          setModeFeedback(`Modo "${mode.name}" removido.`);
                        }}
                        className="rounded-lg border border-red-400/25 bg-red-500/10 px-2.5 py-1 text-xs text-red-200 hover:bg-red-500/25 cursor-pointer"
                      >
                        Apagar
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {tab === 'integrations' && (
          <section aria-label="Integrações Google" className="mx-auto max-w-2xl space-y-6">
            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    Conta Google (OAuth 2.0)
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Conecte sua conta Google para habilitar Gmail, Google Agenda e Google Meet por voz e texto.
                  </p>
                </div>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                    googleStatus.connected
                      ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                      : 'border-white/15 bg-slate-950 text-slate-300'
                  }`}
                >
                  {googleStatus.connected
                    ? `Conectada (${googleStatus.authMode === 'oauth' ? 'API OAuth' : 'Navegador'}): ${googleStatus.email}`
                    : 'Não conectada'}
                </span>
              </div>

              <div className="space-y-3 rounded-xl border border-cyan-400/25 bg-slate-950/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-cyan-200">
                      Login direto pelo navegador (Recomendado · Sem configurações extras)
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Abre o navegador para você fazer login na sua conta Google e volta conectado automaticamente.
                    </p>
                  </div>

                  {!googleStatus.connected ? (
                    <div className="flex items-center gap-2">
                      {googleConnecting && (
                        <button
                          type="button"
                          onClick={() => void window.cortana.cancelGoogleConnect()}
                          className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-slate-300 hover:bg-white/10 cursor-pointer"
                        >
                          Cancelar
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={googleConnecting}
                        onClick={async () => {
                          setGoogleConnecting(true);
                          setGoogleFeedback(
                            'Abrindo navegador... Faça login no Gmail e a Cortana detectará automaticamente.',
                          );
                          try {
                            const res = await window.cortana.connectGoogleBrowser();
                            setGoogleStatus(res.status);
                            setGoogleFeedback(
                              res.ok
                                ? `Conta ${res.status.email ?? ''} conectada pelo navegador!`
                                : (res.erro ?? 'Não foi possível concluir o login.'),
                            );
                          } finally {
                            setGoogleConnecting(false);
                          }
                        }}
                        className="rounded-xl border border-cyan-400/50 bg-cyan-500/25 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500/35 disabled:opacity-50 cursor-pointer"
                      >
                        {googleConnecting ? 'Aguardando login no navegador...' : 'Conectar Conta Google'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.cortana.disconnectGoogleAccount();
                        setGoogleStatus(res.status);
                        setGoogleTestOutput(null);
                        setGoogleFeedback('Conta Google desconectada.');
                      }}
                      className="rounded-xl border border-red-400/35 bg-red-500/15 px-3.5 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/25 cursor-pointer"
                    >
                      Desconectar conta
                    </button>
                  )}
                </div>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedOAuth((v) => !v)}
                  className="text-[11px] font-medium text-slate-400 hover:text-cyan-300 cursor-pointer"
                >
                  {showAdvancedOAuth
                    ? '▾ Ocultar modo avançado (API OAuth)'
                    : '▸ Modo Avançado: Conectar via API oficial OAuth (opcional)'}
                </button>
              </div>

              {showAdvancedOAuth && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setGoogleFeedback(null);
                  const res = await window.cortana.saveGoogleCredentials(
                    googleClientIdDraft,
                    googleClientSecretDraft || undefined,
                  );
                  setGoogleStatus(res.status);
                  setGoogleFeedback(
                    res.ok
                      ? 'Credenciais OAuth salvas. Agora clique em "Conectar via API OAuth".'
                      : (res.erro ?? 'Credenciais inválidas.'),
                  );
                }}
                className="space-y-2.5 rounded-xl border border-white/10 bg-slate-950/60 p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-sky-200">
                    Credenciais OAuth Desktop (Google Cloud)
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowGoogleGuide((v) => !v)}
                    className="text-[11px] text-cyan-300 hover:underline cursor-pointer"
                  >
                    {showGoogleGuide ? 'Ocultar guia' : 'Como obter grátis?'}
                  </button>
                </div>

                {showGoogleGuide && (
                  <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-slate-300">
                    <li>
                      Acesse <strong>console.cloud.google.com</strong> → crie um projeto → ative{' '}
                      <strong>Gmail API</strong> e <strong>Google Calendar API</strong>.
                    </li>
                    <li>
                      Em <strong>Tela de permissão OAuth</strong> (Externo), adicione seu e-mail em{' '}
                      <strong>Usuários de teste</strong>.
                    </li>
                    <li>
                      Em <strong>Credenciais → Criar credenciais → ID do cliente OAuth</strong>, escolha{' '}
                      <strong>App para computador (Desktop app)</strong> e cole o Client ID abaixo.
                    </li>
                  </ol>
                )}

                {googleStatus.hasClientCredentials && googleStatus.clientIdPreview && (
                  <p className="text-[11px] text-emerald-300">
                    Client ID ativo: <span className="font-mono">{googleStatus.clientIdPreview}</span>
                  </p>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    placeholder="Client ID (...apps.googleusercontent.com)"
                    value={googleClientIdDraft}
                    onChange={(e) => setGoogleClientIdDraft(e.target.value)}
                    className="rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
                  />
                  <input
                    type="password"
                    placeholder="Client Secret (opcional)"
                    value={googleClientSecretDraft}
                    onChange={(e) => setGoogleClientSecretDraft(e.target.value)}
                    className="rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="submit"
                    className="rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-white/15 cursor-pointer"
                  >
                    Salvar credenciais
                  </button>

                  {!googleStatus.connected && (
                    <button
                      type="button"
                      disabled={googleConnecting || !googleStatus.hasClientCredentials}
                      onClick={async () => {
                        setGoogleConnecting(true);
                        setGoogleFeedback('Abrindo navegador para login OAuth oficial no Google...');
                        try {
                          const res = await window.cortana.connectGoogleAccount();
                          setGoogleStatus(res.status);
                          setGoogleFeedback(
                            res.ok
                              ? `Conta ${res.status.email ?? ''} conectada via API OAuth!`
                              : (res.erro ?? 'Não foi possível concluir o login OAuth.'),
                          );
                        } finally {
                          setGoogleConnecting(false);
                        }
                      }}
                      className="rounded-xl border border-sky-400/50 bg-sky-500/20 px-3.5 py-1.5 text-xs font-semibold text-sky-100 hover:bg-sky-500/30 disabled:opacity-50 cursor-pointer"
                    >
                      {googleConnecting ? 'Aguardando...' : 'Conectar via API OAuth'}
                    </button>
                  )}
                </div>
              </form>
              )}

              {googleFeedback && (
                <p role="status" className="text-xs text-cyan-200">
                  {googleFeedback}
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4 space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  2. Aplicativos Google integrados
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  {googleStatus.connected
                    ? 'Ative ou teste os aplicativos que deseja usar por voz e texto.'
                    : 'Conecte sua Conta Google acima para liberar e ativar os aplicativos abaixo.'}
                </p>
              </div>

              {(
                [
                  {
                    key: 'gmail' as const,
                    title: 'Gmail',
                    desc: 'Ler caixa de entrada, filtrar e-mails e enviar mensagens (com confirmação antes de enviar).',
                    testLabel: 'Testar Gmail',
                    onTest: async () => {
                      const res = await window.cortana.gmailListarEmails(undefined, 10);
                      if (!res.ok) return String(res.erro ?? 'Erro no Gmail.');
                      const list = Array.isArray(res.emails)
                        ? (res.emails as Array<{ assunto?: string; de?: string }>)
                        : [];
                      const totalNaCaixa =
                        typeof res.totalNaCaixa === 'number' ? res.totalNaCaixa : list.length;
                      return list.length === 0
                        ? 'Gmail conectado! Caixa de entrada vazia.'
                        : `Gmail OK! Total na caixa: ${totalNaCaixa} e-mail(s). Mais recentes:\n${list
                            .slice(0, 5)
                            .map((m, i) => `${i + 1}. ${m.assunto ?? '(sem assunto)'} — ${m.de ?? ''}`)
                            .join('\n')}`;
                    },
                  },
                  {
                    key: 'calendar' as const,
                    title: 'Google Agenda',
                    desc: 'Consultar próximos compromissos, agendar e remover eventos diretamente em segundo plano.',
                    testLabel: 'Testar Agenda',
                    onTest: async () => {
                      const res = await window.cortana.agendaListarEventos(7, 5);
                      if (!res.ok) return String(res.erro ?? 'Erro na Agenda.');
                      const list = Array.isArray(res.eventos)
                        ? (res.eventos as Array<{ titulo?: string; inicio?: string }>)
                        : [];
                      return list.length === 0
                        ? 'Google Agenda conectado! Nenhum evento nos próximos 7 dias.'
                        : `Google Agenda OK! Próximos eventos:\n${list
                            .map((ev, i) => `${i + 1}. ${ev.titulo ?? ''} (${ev.inicio ?? ''})`)
                            .join('\n')}`;
                    },
                  },
                  {
                    key: 'meet' as const,
                    title: 'Google Meet',
                    desc: 'Criar salas e links do Google Meet instantaneamente e copiar para o Ctrl+C.',
                    testLabel: 'Criar Meet de teste',
                    onTest: async () => {
                      const res = await window.cortana.meetCriarReuniao({
                        titulo: 'Reunião rápida via Cortana',
                      });
                      if (!res.ok) return String(res.erro ?? 'Erro no Google Meet.');
                      return `Meet criado e copiado para Ctrl+C: ${String(res.linkMeet ?? '')}`;
                    },
                  },
                ] as const
              ).map((appItem) => {
                const enabled = googleStatus.apps[appItem.key];
                return (
                  <div
                    key={appItem.key}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/60 px-3.5 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <h3 className="text-xs font-semibold text-slate-100">{appItem.title}</h3>
                      <p className="mt-0.5 text-[11px] text-slate-400">{appItem.desc}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {googleStatus.connected && enabled && (
                        <button
                          type="button"
                          onClick={async () => {
                            setGoogleTestOutput('Testando integração...');
                            const out = await appItem.onTest();
                            setGoogleTestOutput(out);
                          }}
                          className="rounded-lg border border-sky-400/35 bg-sky-500/15 px-2.5 py-1.5 text-[11px] font-medium text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                        >
                          {appItem.testLabel}
                        </button>
                      )}
                      <button
                        type="button"
                        role="switch"
                        disabled={!googleStatus.connected}
                        aria-checked={enabled}
                        onClick={async () => {
                          const res = await window.cortana.setGoogleAppToggle(
                            appItem.key,
                            !enabled,
                          );
                          setGoogleStatus(res.status);
                          if (!res.ok && res.erro) setGoogleFeedback(res.erro);
                        }}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-45 cursor-pointer ${
                          enabled
                            ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-100'
                            : 'border-white/15 bg-slate-950 text-slate-300 hover:bg-white/5'
                        }`}
                      >
                        {enabled ? 'Ativo' : 'Desativado'}
                      </button>
                    </div>
                  </div>
                );
              })}

              {googleTestOutput && (
                <pre className="whitespace-pre-wrap rounded-xl border border-white/10 bg-slate-950 p-3 text-xs leading-relaxed text-slate-200 font-sans">
                  {googleTestOutput}
                </pre>
              )}
            </div>

            <div className="rounded-2xl border border-emerald-400/20 bg-emerald-950/20 p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-emerald-200">
                  Segurança & Privacidade da Integração
                </h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                    googleStatus.encryptionActive !== false
                      ? 'bg-emerald-500/20 text-emerald-200'
                      : 'bg-amber-500/20 text-amber-200'
                  }`}
                >
                  {googleStatus.encryptionActive !== false
                    ? 'DPAPI Ativo'
                    : 'Criptografia indisponível'}
                </span>
              </div>
              <ul className="space-y-1 text-xs leading-relaxed text-slate-300">
                <li>
                  • <strong>Armazenamento local criptografado:</strong> segredos e tokens ficam somente neste PC protegidos via Windows DPAPI, sem envio para servidores terceiros.
                </li>
                <li>
                  • <strong>Execução silenciosa em segundo plano:</strong> Gmail, Agenda e Meet operam em aba oculta local (127.0.0.1) encerrada automaticamente após 2 min sem uso.
                </li>
                <li>
                  • <strong>Confirmação antes de enviar:</strong> todo envio de e-mail passa pelo freio de segurança (Safety Gate) aguardando seu &quot;sim&quot;.
                </li>
                <li>
                  • <strong>Desconexão limpa:</strong> clicar em &quot;Desconectar conta&quot; revoga tokens OAuth e apaga cookies/sessão do perfil Google da Cortana.
                </li>
              </ul>
            </div>
          </section>
        )}

        {tab === 'settings' && (
          <section aria-label="Ajustes da assistente" className="mx-auto max-w-2xl space-y-6">
            <form
              onSubmit={(e) => void handleSaveAssistantName(e)}
              className="rounded-2xl border border-white/10 bg-slate-900/70 p-4"
            >
              <label
                htmlFor="cortana-name-input"
                className="block text-sm font-semibold text-slate-100"
              >
                Nome da assistente de IA
              </label>
              <p className="mt-1 text-xs text-slate-400">
                Mantenha Cortana como padrão ou escolha outro nome (de 2 a 40 caracteres). Aplicado
                imediatamente.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  id="cortana-name-input"
                  type="text"
                  minLength={2}
                  maxLength={40}
                  value={nameDraft}
                  onChange={(e) => {
                    setNameDraft(e.target.value);
                    if (nameSaveFeedback) setNameSaveFeedback(null);
                  }}
                  className="min-w-[200px] flex-1 rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-cyan-400"
                />
                <button
                  type="submit"
                  className="rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-3.5 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 cursor-pointer"
                >
                  Salvar nome
                </button>
                {settings.assistantName !== 'Cortana' && (
                  <button
                    type="button"
                    onClick={() => {
                      setNameSaveFeedback('Padrão restaurado para Cortana.');
                      void handleUpdateSettings({ assistantName: 'Cortana' });
                    }}
                    className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/10 cursor-pointer"
                  >
                    Restaurar Cortana
                  </button>
                )}
              </div>
              {nameSaveFeedback && (
                <p role="status" aria-live="polite" className="mt-2 text-xs text-cyan-200">
                  {nameSaveFeedback}
                </p>
              )}
            </form>

            <form
              onSubmit={(e) => void handleSaveUserName(e)}
              className="rounded-2xl border border-white/10 bg-slate-900/70 p-4"
            >
              <label
                htmlFor="cortana-username-input"
                className="block text-sm font-semibold text-slate-100"
              >
                Seu nome
              </label>
              <p className="mt-1 text-xs text-slate-400">
                Como {settings.assistantName} deve te chamar em saudações (&ldquo;Bom dia, {'{seu nome}'}!&rdquo;) e conversas.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  id="cortana-username-input"
                  type="text"
                  maxLength={40}
                  placeholder="Ex.: Lucas"
                  value={userNameDraft}
                  onChange={(e) => {
                    setUserNameDraft(e.target.value);
                    if (userNameSaveFeedback) setUserNameSaveFeedback(null);
                  }}
                  className="min-w-[200px] flex-1 rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
                />
                <button
                  type="submit"
                  className="rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-3.5 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 cursor-pointer"
                >
                  Salvar seu nome
                </button>
              </div>
              {userNameSaveFeedback && (
                <p role="status" aria-live="polite" className="mt-2 text-xs text-cyan-200">
                  {userNameSaveFeedback}
                </p>
              )}
            </form>

            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4">
              <label
                htmlFor="cortana-voice-select"
                className="block text-sm font-semibold text-slate-100"
              >
                Voz e estilo de áudio de {settings.assistantName}
              </label>
              <p className="mt-1 text-xs text-slate-400">
                A voz selecionada é aplicada na conversa em andamento ou na próxima ativação.
              </p>
              <div className="mt-3 flex items-center gap-2">
                <CustomSelect
                  id="cortana-voice-select"
                  value={settings.voiceName}
                  options={VOICE_OPTIONS.map((v) => ({ value: v.value, label: v.label }))}
                  onChange={(val) => void handleUpdateSettings({ voiceName: val })}
                  className="flex-1"
                />
                <button
                  type="button"
                  disabled={testingVoice}
                  onClick={async () => {
                    setTestingVoice(true);
                    setVoicePreviewMessage(null);
                    try {
                      const res = await playVoicePreview(
                        settings.voiceName,
                        settings.assistantName,
                        settings.userName,
                      );
                      if (res.message) setVoicePreviewMessage(res.message);
                    } finally {
                      setTestingVoice(false);
                    }
                  }}
                  className="shrink-0 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-3.5 py-2.5 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25 disabled:opacity-60 cursor-pointer"
                >
                  {testingVoice ? 'Ouvindo...' : 'Testar voz'}
                </button>
              </div>
              {voicePreviewMessage && (
                <p role="status" className="mt-2 text-xs text-slate-300">
                  {voicePreviewMessage}
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4">
              <h2 className="text-sm font-semibold text-slate-100">Cor da esfera</h2>
              <p className="mt-1 text-xs text-slate-400">Muda imediatamente na esfera flutuante.</p>
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {COLOR_OPTIONS.map((opt) => {
                  const selected = settings.orbColor === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => void handleUpdateSettings({ orbColor: opt.value })}
                      className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition-colors cursor-pointer ${
                        selected
                          ? 'border-cyan-400/60 bg-white/10 text-white'
                          : 'border-white/10 bg-slate-950/60 text-slate-300 hover:bg-white/5'
                      }`}
                    >
                      <span className={`inline-block h-3.5 w-3.5 shrink-0 rounded-full ${opt.swatch}`} />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4">
              <h2 className="text-sm font-semibold text-slate-100">Tamanho da esfera</h2>
              <p className="mt-1 text-xs text-slate-400">Muda imediatamente na tela.</p>
              <div className="mt-3 grid grid-cols-3 gap-2.5">
                {SIZE_OPTIONS.map((opt) => {
                  const selected = settings.orbSize === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => void handleUpdateSettings({ orbSize: opt.value })}
                      className={`flex flex-col items-center rounded-xl border px-3 py-2.5 text-xs transition-colors cursor-pointer ${
                        selected
                          ? 'border-cyan-400/60 bg-cyan-500/15 text-white'
                          : 'border-white/10 bg-slate-950/60 text-slate-300 hover:bg-white/5'
                      }`}
                    >
                      <span className="font-semibold">{opt.label}</span>
                      <span className="mt-0.5 text-[11px] text-slate-400">{opt.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    Legendas flutuantes (texto abaixo da esfera)
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Desativado por padrão para manter apenas a esfera e a voz. O histórico continua salvo na aba Histórico.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.showCaptions}
                  onClick={() => void handleUpdateSettings({ showCaptions: !settings.showCaptions })}
                  className={`shrink-0 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    settings.showCaptions
                      ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-100'
                      : 'border-white/15 bg-slate-950/70 text-slate-300 hover:bg-white/5'
                  }`}
                >
                  {settings.showCaptions ? 'Ativadas' : 'Desativadas'}
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    Iniciar junto com o Windows
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Abre {settings.assistantName} discretamente na bandeja do sistema assim que o PC ligar.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.startWithWindows}
                  onClick={() =>
                    void handleUpdateSettings({ startWithWindows: !settings.startWithWindows })
                  }
                  className={`shrink-0 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    settings.startWithWindows
                      ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-100'
                      : 'border-white/15 bg-slate-950/70 text-slate-300 hover:bg-white/5'
                  }`}
                >
                  {settings.startWithWindows ? 'Ativado' : 'Desativado'}
                </button>
              </div>

              <div className="border-t border-white/10 pt-4 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    Palavra de ativação por voz (Wake Word)
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Diga &ldquo;Ei, {settings.assistantName}&rdquo; para ativar por voz sem precisar clicar na esfera.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.wakeWordEnabled}
                  onClick={() =>
                    void handleUpdateSettings({ wakeWordEnabled: !settings.wakeWordEnabled })
                  }
                  className={`shrink-0 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    settings.wakeWordEnabled
                      ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-100'
                      : 'border-white/15 bg-slate-950/70 text-slate-300 hover:bg-white/5'
                  }`}
                >
                  {settings.wakeWordEnabled ? 'Ativada' : 'Desativada'}
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    Atualizações de {settings.assistantName}
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Aponte para a pasta/caminho onde o novo <code className="text-slate-200">Cortana-Setup.exe</code> é gerado (ou execute o novo instalador diretamente para atualizar no mesmo diretório).
                  </p>
                </div>
                <span className="rounded-full border border-white/10 bg-slate-950 px-2.5 py-0.5 text-[11px] font-mono text-slate-300">
                  v{updateStatus?.currentVersion ?? '1.0.0'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="Pasta ou caminho do Cortana-Setup.exe (opcional)"
                  value={updateSourceDraft}
                  onChange={(e) => setUpdateSourceDraft(e.target.value)}
                  className="min-w-[200px] flex-1 rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const updated = await window.cortana.updateSettings({
                      updateSource: updateSourceDraft.trim(),
                    });
                    setSettings(updated);
                    setCheckingUpdate(true);
                    setUpdateMessage(null);
                    try {
                      const res = await window.cortana.checkForUpdates(updated.updateSource);
                      setUpdateStatus(res);
                      if (!res.ok) {
                        setUpdateMessage(res.erro ?? 'Erro ao verificar atualização.');
                      } else if (res.available) {
                        setUpdateMessage('Nova versão disponível! Clique em Instalar atualização.');
                      } else {
                        setUpdateMessage('Você já está usando a versão mais recente.');
                      }
                    } finally {
                      setCheckingUpdate(false);
                    }
                  }}
                  disabled={checkingUpdate}
                  className="rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25 disabled:opacity-60 cursor-pointer"
                >
                  {checkingUpdate ? 'Verificando...' : 'Verificar atualizações'}
                </button>
              </div>

              {updateMessage && (
                <p role="status" className="text-xs text-slate-200">
                  {updateMessage}
                </p>
              )}

              {updateStatus?.available && updateStatus.installerPath && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/12 px-3 py-2.5">
                  <div className="text-xs text-emerald-100">
                    <p className="font-semibold">Atualização pronta para instalar</p>
                    <p className="text-[11px] text-emerald-200/80 truncate max-w-[360px]">
                      {updateStatus.installerPath}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void window.cortana.installUpdate(updateStatus.installerPath!, true)}
                    className="rounded-xl border border-emerald-400/50 bg-emerald-500/25 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500/35 cursor-pointer"
                  >
                    Instalar atualização agora
                  </button>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Integrações (Conta Google, Gmail, Agenda e Meet)
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  {googleStatus.connected
                    ? `Conectada como ${googleStatus.email}`
                    : 'Conecte sua conta Google na aba Integrações para ler/enviar e-mails, agendar eventos e criar reuniões Meet.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTab('integrations')}
                className="shrink-0 rounded-xl border border-sky-400/40 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-100 hover:bg-sky-500/25 cursor-pointer"
              >
                Abrir Integrações
              </button>
            </div>

            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4">
              <h2 className="text-sm font-semibold text-slate-100">Atalhos globais do teclado</h2>
              <p className="mt-1 text-xs text-slate-400">
                Funcionam em qualquer janela do Windows para acionar {settings.assistantName} rapidamente.
              </p>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2">
                  <span className="text-slate-300">Ativar / pausar voz</span>
                  <kbd className="rounded bg-white/10 px-2 py-0.5 font-mono text-[11px] text-cyan-200">
                    Ctrl+Alt+Espaço
                  </kbd>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2">
                  <span className="text-slate-300">Atalho alternativo de voz</span>
                  <kbd className="rounded bg-white/10 px-2 py-0.5 font-mono text-[11px] text-cyan-200">
                    Ctrl+Alt+J
                  </kbd>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2">
                  <span className="text-slate-300">Ligar / desligar visão de tela</span>
                  <kbd className="rounded bg-white/10 px-2 py-0.5 font-mono text-[11px] text-cyan-200">
                    Ctrl+Alt+V
                  </kbd>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2">
                  <span className="text-slate-300">Mostrar / ocultar esfera</span>
                  <kbd className="rounded bg-white/10 px-2 py-0.5 font-mono text-[11px] text-cyan-200">
                    Ctrl+Alt+H
                  </kbd>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 sm:col-span-2">
                  <span className="text-slate-300">Freio de emergência (interromper ação)</span>
                  <kbd className="rounded bg-white/10 px-2 py-0.5 font-mono text-[11px] text-amber-200">
                    Ctrl+Alt+P
                  </kbd>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    Controle de Cota e Chaves da API Gemini
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Acompanhe o consumo diário por chave. Quando uma cota terminar, a próxima chave assume automaticamente de forma silenciosa.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {apiKeys.some((k) => (k.usage?.requestsToday ?? 0) > 0 || (k.usage?.totalRequests ?? 0) > 0) && (
                    <button
                      type="button"
                      onClick={() => void window.cortana.resetKeyUsage().then(setApiKeys)}
                      className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs text-slate-300 hover:bg-white/10 cursor-pointer"
                    >
                      Zerar contadores
                    </button>
                  )}
                  {apiKeys.some((k) => k.status === 'cooldown') && (
                    <button
                      type="button"
                      onClick={() => void window.cortana.resetKeyCooldowns().then(setApiKeys)}
                      className="rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-1 text-xs text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
                    >
                      Liberar pausas
                    </button>
                  )}
                </div>
              </div>

              {apiKeys.length > 0 && (() => {
                const activeCount = apiKeys.filter((k) => k.status === 'active').length;
                const pausedCount = apiKeys.length - activeCount;
                const totalToday = apiKeys.reduce((acc, k) => acc + (k.usage?.requestsToday ?? 0), 0);
                const totalAllTime = apiKeys.reduce((acc, k) => acc + (k.usage?.totalRequests ?? 0), 0);
                return (
                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-slate-950/70 p-3 text-xs sm:grid-cols-4">
                    <div>
                      <span className="block text-[11px] text-slate-400">Consumo hoje</span>
                      <span className="font-semibold text-slate-100">{totalToday} req</span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-400">Histórico acumulado</span>
                      <span className="font-semibold text-slate-100">{totalAllTime} req</span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-400">Disponibilidade</span>
                      <span className="font-semibold text-emerald-300">
                        {activeCount} ativa{activeCount === 1 ? '' : 's'}
                        {pausedCount > 0 ? ` · ${pausedCount} em pausa` : ''}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-400">Failover</span>
                      <span className={`font-semibold ${apiKeys.length >= 2 ? 'text-cyan-300' : 'text-amber-300'}`}>
                        {apiKeys.length >= 2 ? 'Silencioso ativo' : 'Adicione 2ª chave'}
                      </span>
                    </div>
                  </div>
                );
              })()}

              <div className="mt-3 space-y-2.5">
                {apiKeys.map((k, idx) => {
                  const isAuthError = k.status === 'cooldown' && k.cooldownKind === 'auth';
                  const isPrimary = idx === 0 || Boolean(k.isPreferred);
                  const usage = k.usage;
                  const reqToday = usage?.requestsToday ?? 0;
                  const liveToday = usage?.liveSessionsToday ?? 0;
                  const compToday = usage?.computerUseCallsToday ?? 0;
                  const quotaHits = usage?.quotaHitsToday ?? 0;
                  const dailyLimit = usage?.dailyLimit;
                  const pct =
                    dailyLimit && dailyLimit > 0
                      ? Math.min(100, Math.round((reqToday / dailyLimit) * 100))
                      : null;
                  const cooldownEndLabel = k.cooldownUntil
                    ? formatBrasiliaDateTime(k.cooldownUntil)
                    : null;

                  return (
                    <div
                      key={k.id}
                      className={`rounded-xl border px-3 py-2.5 text-xs ${
                        k.isCurrentSession
                          ? 'border-cyan-400/45 bg-cyan-950/20'
                          : 'border-white/10 bg-slate-950/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                                k.isCurrentSession
                                  ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                                  : k.status === 'active'
                                    ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                                    : isAuthError
                                      ? 'border-red-400/35 bg-red-500/15 text-red-200'
                                      : 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                              }`}
                            >
                              {k.isCurrentSession
                                ? 'Em uso agora'
                                : k.status === 'active'
                                  ? isPrimary
                                    ? 'Principal · Pronta'
                                    : 'Reserva pronta'
                                  : isAuthError
                                    ? 'Chave recusada'
                                    : 'Em pausa por cota'}
                            </span>
                            <span className="font-medium text-slate-100">{k.label}</span>
                            <span className="font-mono text-[11px] text-slate-400">{k.masked}</span>
                          </div>

                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300">
                            <span>
                              Hoje: <strong className="text-slate-100">{reqToday}</strong> req
                              {(liveToday > 0 || compToday > 0) && (
                                <span className="text-slate-400">
                                  {' '}
                                  ({liveToday} voz · {compToday} visão/ações)
                                </span>
                              )}
                            </span>
                            <span className="text-slate-400">
                              Total: <strong className="text-slate-200">{usage?.totalRequests ?? 0}</strong>
                            </span>
                            {quotaHits > 0 && (
                              <span className="text-amber-300">
                                {quotaHits} {quotaHits === 1 ? 'pausa por cota' : 'pausas por cota'} hoje
                              </span>
                            )}
                            {usage?.lastUsedAt && (
                              <span className="text-slate-400">
                                Último uso: {formatBrasiliaDateTime(usage.lastUsedAt)}
                              </span>
                            )}
                          </div>

                          {pct !== null && dailyLimit && (
                            <div className="mt-2">
                              <div className="flex items-center justify-between text-[11px] text-slate-400">
                                <span>
                                  Meta diária: {reqToday} / {dailyLimit} req
                                </span>
                                <span
                                  className={
                                    pct >= 90
                                      ? 'text-red-300'
                                      : pct >= 70
                                        ? 'text-amber-300'
                                        : 'text-emerald-300'
                                  }
                                >
                                  {pct}%
                                </span>
                              </div>
                              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    pct >= 90
                                      ? 'bg-red-400'
                                      : pct >= 70
                                        ? 'bg-amber-400'
                                        : 'bg-emerald-400'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          )}

                          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                            <label htmlFor={`limit-${k.id}`}>Limite diário (opcional):</label>
                            <input
                              id={`limit-${k.id}`}
                              type="number"
                              min={0}
                              step={50}
                              placeholder="Sem limite"
                              defaultValue={dailyLimit ?? ''}
                              onBlur={(e) => {
                                const val = Number(e.target.value.trim());
                                const nextLimit = Number.isFinite(val) && val > 0 ? val : null;
                                if ((dailyLimit ?? null) !== nextLimit) {
                                  void window.cortana.setKeyDailyLimit(k.id, nextLimit).then(setApiKeys);
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  (e.currentTarget as HTMLInputElement).blur();
                                }
                              }}
                              className="w-24 rounded-lg border border-white/10 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
                            />
                          </div>

                          {k.status === 'cooldown' && (
                            <p className="mt-1.5 text-[11px] text-amber-300/90">
                              {k.reason || 'Cota atingida.'}
                              {cooldownEndLabel ? ` (Retorno automático: ${cooldownEndLabel})` : ''}
                            </p>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {(!isPrimary || k.status === 'cooldown') && (
                            <button
                              type="button"
                              onClick={() => void window.cortana.setPreferredApiKey(k.id).then(setApiKeys)}
                              className="rounded-lg border border-cyan-400/25 bg-cyan-500/10 px-2.5 py-1 text-xs text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
                            >
                              Usar agora
                            </button>
                          )}
                          {k.source === 'panel' && (
                            <button
                              type="button"
                              onClick={() => void window.cortana.removeApiKey(k.id).then(setApiKeys)}
                              className="rounded-lg border border-red-400/25 bg-red-500/10 px-2.5 py-1 text-xs text-red-200 hover:bg-red-500/25 cursor-pointer"
                            >
                              Remover
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <form onSubmit={(e) => void handleAddApiKey(e)} className="mt-3 space-y-2">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    value={newKeyLabel}
                    onChange={(e) => setNewKeyLabel(e.target.value)}
                    placeholder="Apelido (ex.: Conta 2)"
                    className="rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
                  />
                  <input
                    type="password"
                    value={newKeyInput}
                    onChange={(e) => setNewKeyInput(e.target.value)}
                    placeholder="Cole a chave reserva AIza..."
                    className="sm:col-span-2 rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
                  />
                </div>
                {keyError && <p className="text-xs text-amber-300">{keyError}</p>}
                <button
                  type="submit"
                  className="rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-3.5 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
                >
                  Adicionar chave reserva
                </button>
              </form>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
