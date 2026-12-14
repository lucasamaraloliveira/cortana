import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { playVoicePreview } from '../lib/voicePreview';
import { VOICE_OPTIONS } from '../lib/voices';
import { CustomSelect } from './CustomSelect';

type NameChoiceMode = 'default' | 'custom';

function validateCustomName(value: string): string | null {
  const trimmed = value.replace(/\s+/g, ' ').trim();
  if (!trimmed) {
    return 'Digite um nome personalizado para continuar ou mantenha Cortana como padrão.';
  }
  if (trimmed.length < 2) {
    return 'O nome precisa ter pelo menos 2 caracteres (ex.: Athena, Jarvis, Luna).';
  }
  return null;
}

export function OnboardingApp() {
  const titleId = useId();
  const radioDefaultId = useId();
  const radioCustomId = useId();
  const customNameId = useId();
  const nameHelpId = useId();
  const nameErrorId = useId();
  const voiceSelectId = useId();
  const voiceHelpId = useId();
  const userNameId = useId();
  const userNameHelpId = useId();

  const customInputRef = useRef<HTMLInputElement | null>(null);

  const [nameMode, setNameMode] = useState<NameChoiceMode>('default');
  const [customName, setCustomName] = useState('');
  const [userName, setUserName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [voiceName, setVoiceName] = useState('Aoede');
  const [testingVoice, setTestingVoice] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    void window.cortana?.getSettings().then((loaded) => {
      if (!active || !loaded) return;
      if (loaded.voiceName) {
        setVoiceName(loaded.voiceName);
      }
      if (loaded.userName) {
        setUserName(loaded.userName);
      }
      if (loaded.assistantName && loaded.assistantName.toLowerCase() !== 'cortana') {
        setNameMode('custom');
        setCustomName(loaded.assistantName);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const effectivePreviewName =
    nameMode === 'default'
      ? 'Cortana'
      : customName.replace(/\s+/g, ' ').trim() || 'sua assistente';

  const selectedVoice = VOICE_OPTIONS.find((v) => v.value === voiceName) ?? VOICE_OPTIONS[0];

  const handleModeChange = (mode: NameChoiceMode) => {
    setNameMode(mode);
    if (mode === 'default') {
      setNameError(null);
    } else {
      requestAnimationFrame(() => customInputRef.current?.focus());
    }
  };

  const handleCustomNameChange = (value: string) => {
    setCustomName(value);
    if (nameError && validateCustomName(value) === null) {
      setNameError(null);
    }
  };

  const handleCustomNameBlur = () => {
    if (nameMode !== 'custom') return;
    if (!nameTouched && !customName.trim()) return;
    setNameTouched(true);
    setNameError(validateCustomName(customName));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (nameMode === 'custom') {
      const validationError = validateCustomName(customName);
      if (validationError) {
        setNameTouched(true);
        setNameError(validationError);
        customInputRef.current?.focus();
        return;
      }
    }

    const chosenName =
      nameMode === 'default'
        ? 'Cortana'
        : customName.replace(/\s+/g, ' ').trim().slice(0, 40);

    const chosenUserName = userName.replace(/\s+/g, ' ').trim().slice(0, 40);

    setSubmitting(true);
    try {
      await window.cortana.completeOnboarding({
        assistantName: chosenName,
        userName: chosenUserName,
        voiceName,
      });
    } catch {
      setSubmitting(false);
      setNameError('Não foi possível salvar suas preferências. Tente novamente.');
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col justify-between overflow-y-auto bg-[#090d16] px-6 py-5 text-slate-100 select-text">
      <div>
        <header className="flex items-center gap-3 border-b border-white/10 pb-4">
          <span
            aria-hidden="true"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-cyan-400 via-sky-500 to-violet-500 shadow-[0_0_20px_rgba(34,211,238,0.45)]"
          >
            <span className="h-4 w-4 rounded-full bg-white/85" />
          </span>
          <div>
            <h1 id={titleId} className="text-base font-semibold tracking-wide text-slate-50">
              Primeiro acesso — Identidade e voz da IA
            </h1>
            <p className="mt-0.5 text-xs text-slate-400">
              Escolha se deseja manter o nome padrão <strong>Cortana</strong> ou dar um novo nome e
              definir a voz da sua assistente.
            </p>
          </div>
        </header>

        <form
          aria-labelledby={titleId}
          noValidate
          onSubmit={(e) => void handleSubmit(e)}
          className="cortana-form mt-4 space-y-4"
        >
          <fieldset className="space-y-2.5 rounded-2xl border border-white/10 bg-slate-900/70 p-4">
            <legend className="px-1 text-xs font-semibold tracking-wide text-cyan-200">
              1. Nome da assistente de IA
            </legend>

            <label
              htmlFor={radioDefaultId}
              className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-2.5 transition-colors ${
                nameMode === 'default'
                  ? 'border-cyan-400/60 bg-cyan-500/12 text-slate-50'
                  : 'border-white/10 bg-slate-950/60 text-slate-300 hover:bg-white/5'
              }`}
            >
              <input
                id={radioDefaultId}
                type="radio"
                name="nameMode"
                value="default"
                checked={nameMode === 'default'}
                onChange={() => handleModeChange('default')}
                className="cortana-radio mt-0.5 h-4 w-4 shrink-0 cursor-pointer"
              />
              <span className="flex flex-col">
                <strong className="text-xs font-semibold">Manter &ldquo;Cortana&rdquo; (Padrão)</strong>
                <small className="mt-0.5 text-[11px] text-slate-400">
                  Continua respondendo e se apresentando como Cortana.
                </small>
              </span>
            </label>

            <label
              htmlFor={radioCustomId}
              className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-2.5 transition-colors ${
                nameMode === 'custom'
                  ? 'border-cyan-400/60 bg-cyan-500/12 text-slate-50'
                  : 'border-white/10 bg-slate-950/60 text-slate-300 hover:bg-white/5'
              }`}
            >
              <input
                id={radioCustomId}
                type="radio"
                name="nameMode"
                value="custom"
                checked={nameMode === 'custom'}
                onChange={() => handleModeChange('custom')}
                className="cortana-radio mt-0.5 h-4 w-4 shrink-0 cursor-pointer"
              />
              <span className="flex flex-col">
                <strong className="text-xs font-semibold">Trocar para outro nome</strong>
                <small className="mt-0.5 text-[11px] text-slate-400">
                  Escolha o nome que preferir (ex.: Jarvis, Athena, Luna, Sexta-Feira).
                </small>
              </span>
            </label>

            <div hidden={nameMode !== 'custom'} className="pt-1">
              <label
                htmlFor={customNameId}
                className="block text-xs font-medium text-slate-200"
              >
                Nome escolhido para a IA <span aria-hidden="true" className="text-cyan-300">*</span>
              </label>
              <input
                ref={customInputRef}
                id={customNameId}
                name="customName"
                type="text"
                required={nameMode === 'custom'}
                minLength={2}
                maxLength={40}
                autoComplete="off"
                enterKeyHint="done"
                placeholder="Ex.: Athena, Jarvis, Maya..."
                value={customName}
                aria-invalid={nameError ? 'true' : 'false'}
                aria-describedby={nameError ? `${nameHelpId} ${nameErrorId}` : nameHelpId}
                onChange={(e) => {
                  if (!nameTouched) setNameTouched(true);
                  handleCustomNameChange(e.target.value);
                }}
                onBlur={handleCustomNameBlur}
                className={`mt-1.5 w-full rounded-xl border bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 outline-none ${
                  nameError
                    ? 'border-red-400/80 focus:border-red-400'
                    : 'border-white/15 focus:border-cyan-400'
                }`}
              />
              <p id={nameHelpId} className="mt-1 text-[11px] text-slate-400">
                De 2 a 40 caracteres. A assistente responderá e se apresentará com este nome.
              </p>
              <p
                id={nameErrorId}
                role="status"
                aria-live="polite"
                className={`mt-1 min-h-[1rem] text-[11px] font-medium text-red-300 ${
                  nameError ? 'visible' : 'invisible'
                }`}
              >
                {nameError ?? ' '}
              </p>
            </div>
          </fieldset>

          <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4">
            <label
              htmlFor={userNameId}
              className="block text-xs font-semibold tracking-wide text-cyan-200"
            >
              2. Seu nome (como {effectivePreviewName} deve te chamar)
            </label>
            <input
              id={userNameId}
              name="userName"
              type="text"
              maxLength={40}
              autoComplete="given-name"
              placeholder="Ex.: Lucas, Ana, Chefe..."
              value={userName}
              aria-describedby={userNameHelpId}
              onChange={(e) => setUserName(e.target.value)}
              className="mt-2 w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
            />
            <p id={userNameHelpId} className="mt-1.5 text-[11px] text-slate-400">
              {effectivePreviewName} usará seu nome em saudações (&ldquo;Bom dia, {userName.trim() || 'Lucas'}!&rdquo;) e conversas.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4">
            <label
              htmlFor={voiceSelectId}
              className="block text-xs font-semibold tracking-wide text-cyan-200"
            >
              3. Escolha a voz de {effectivePreviewName}
            </label>
            <div className="mt-2 flex items-center gap-2">
              <CustomSelect
                id={voiceSelectId}
                name="voiceName"
                value={voiceName}
                options={VOICE_OPTIONS.map((v) => ({ value: v.value, label: v.label }))}
                ariaDescribedBy={voiceHelpId}
                onChange={(val) => setVoiceName(val)}
                className="flex-1"
              />
              <button
                type="button"
                disabled={testingVoice}
                onClick={async () => {
                  setTestingVoice(true);
                  try {
                    await playVoicePreview(voiceName, effectivePreviewName, userName);
                  } finally {
                    setTestingVoice(false);
                  }
                }}
                className="shrink-0 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-3 py-2.5 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25 disabled:opacity-60 cursor-pointer"
              >
                {testingVoice ? 'Ouvindo...' : 'Testar voz'}
              </button>
            </div>
            <p id={voiceHelpId} className="mt-1.5 text-[11px] text-slate-400">
              Perfil selecionado: <span className="text-slate-200">{selectedVoice.profile}</span>. Você
              poderá ajustar nome e voz depois em Painel → Ajustes.
            </p>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl border border-cyan-400/50 bg-gradient-to-r from-cyan-500/30 to-sky-500/30 px-4 py-2.5 text-sm font-semibold text-white shadow-lg transition-colors hover:from-cyan-500/45 hover:to-sky-500/45 disabled:opacity-60 cursor-pointer"
          >
            {submitting ? 'Iniciando assistente...' : `Confirmar e iniciar ${effectivePreviewName}`}
          </button>
        </form>
      </div>
    </div>
  );
}
