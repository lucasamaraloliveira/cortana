import crypto from 'node:crypto';

export const SENSITIVE_ACTION_REGEX =
  /\b(enviar|envie|mandar|mande|send|submit|publicar|publique|postar|poste|post|responder|responda|reply|comprar|compre|buy|finalizar\s+(?:compra|pedido)|checkout|pagar|pague|pay|confirmar\s+(?:pedido|pagamento|compra)|apagar|apague|excluir|exclua|deletar|delete|remover|remova|remove|descartar|descarte|discard|lixeira|trash|cancelar\s+assinatura|transferir|pix)\b/i;

const REJECTION_REGEX =
  /\b(n[aã]o|cancela(?:r)?|para(?:r)?|esquece|deixa\s+(?:pra|para)\s+l[aá]|nunca|jamais|negativo)\b/i;

const UNCERTAIN_REGEX =
  /\b(talvez|n[aã]o\s+sei|acho\s+que|depende|calma|espera(?:r)?|ser[aá]|quem\s+sabe|sei\s+l[aá])\b/i;

const CLEAR_YES_REGEX =
  /\b(sim|pode|pode\s+sim|pode\s+fazer|pode\s+enviar|pode\s+ir|pode\s+mandar|pode\s+continuar|autorizo|confirmo|vai\s+em\s+frente|manda\s+ver|claro|com\s+certeza|afirmativo)\b/i;

export interface PendingConfirmation {
  id: string;
  description: string;
  createdAt: number;
  approved: boolean;
  approvedTranscript?: string;
  execute: () => Promise<Record<string, unknown>>;
}

export type VoiceEvaluation = 'none' | 'approved' | 'rejected' | 'uncertain' | 'ignored';

const CONFIRMATION_TTL_MS = 90_000;

let activeAbortController = new AbortController();
let pendingConfirmation: PendingConfirmation | null = null;
const emergencyListeners = new Set<() => void>();

export function isSensitiveText(text?: string | null): boolean {
  if (!text) return false;
  return SENSITIVE_ACTION_REGEX.test(text);
}

export function getAbortSignal(): AbortSignal {
  return activeAbortController.signal;
}

export function resetAbortSignal(): AbortSignal {
  if (activeAbortController.signal.aborted) {
    activeAbortController = new AbortController();
  }
  return activeAbortController.signal;
}

export function onEmergencyStop(listener: () => void): () => void {
  emergencyListeners.add(listener);
  return () => {
    emergencyListeners.delete(listener);
  };
}

export function triggerEmergencyStop(): void {
  pendingConfirmation = null;
  if (!activeAbortController.signal.aborted) {
    activeAbortController.abort(new Error('EMERGENCY_STOP'));
  }
  for (const listener of emergencyListeners) {
    try {
      listener();
    } catch {
      // Ignora erro de listener
    }
  }
}

export function clearExpiredPending(): void {
  if (pendingConfirmation && Date.now() - pendingConfirmation.createdAt > CONFIRMATION_TTL_MS) {
    pendingConfirmation = null;
  }
}

export function getPendingConfirmation(): PendingConfirmation | null {
  clearExpiredPending();
  return pendingConfirmation;
}

export function requireConfirmation(
  description: string,
  execute: () => Promise<Record<string, unknown>>,
): {
  ok: false;
  blockedBySafetyGate: true;
  pendingId: string;
  acaoPendente: string;
  motivo: string;
} {
  const id = crypto.randomUUID();
  pendingConfirmation = {
    id,
    description,
    createdAt: Date.now(),
    approved: false,
    execute,
  };

  return {
    ok: false,
    blockedBySafetyGate: true,
    pendingId: id,
    acaoPendente: description,
    motivo:
      `Ação sensível bloqueada pelo freio de segurança: "${description}". ` +
      'Pergunte claramente por voz ao usuário se ele autoriza e só chame executar_acao_confirmada após receber um "sim" claro.',
  };
}

export function evaluateUserVoiceTranscript(transcript: string): VoiceEvaluation {
  clearExpiredPending();
  if (!pendingConfirmation) {
    return 'none';
  }

  const text = transcript.trim();
  if (!text) {
    return 'ignored';
  }

  if (REJECTION_REGEX.test(text)) {
    pendingConfirmation = null;
    return 'rejected';
  }

  if (UNCERTAIN_REGEX.test(text)) {
    pendingConfirmation.approved = false;
    pendingConfirmation.approvedTranscript = undefined;
    return 'uncertain';
  }

  if (CLEAR_YES_REGEX.test(text)) {
    pendingConfirmation.approved = true;
    pendingConfirmation.approvedTranscript = text;
    return 'approved';
  }

  // Fala ambigua ou sem "sim" claro: mantem bloqueado
  pendingConfirmation.approved = false;
  pendingConfirmation.approvedTranscript = undefined;
  return 'uncertain';
}

export async function executePendingConfirmation(): Promise<Record<string, unknown>> {
  clearExpiredPending();
  if (!pendingConfirmation) {
    return {
      ok: false,
      blockedBySafetyGate: true,
      motivo: 'Não há nenhuma ação pendente aguardando confirmação.',
    };
  }

  if (!pendingConfirmation.approved) {
    return {
      ok: false,
      blockedBySafetyGate: true,
      acaoPendente: pendingConfirmation.description,
      motivo:
        'Execução recusada pelo freio de segurança no código: ainda não foi detectado um "sim" claro na fala do usuário. Pergunte novamente e aguarde confirmação clara.',
    };
  }

  const current = pendingConfirmation;
  pendingConfirmation = null;
  return await current.execute();
}

export function cancelPendingConfirmation(): { ok: true; cancelado: boolean; acao?: string } {
  const previous = pendingConfirmation;
  pendingConfirmation = null;
  return {
    ok: true,
    cancelado: Boolean(previous),
    acao: previous?.description,
  };
}
