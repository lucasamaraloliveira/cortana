import { GoogleGenAI } from '@google/genai';
import {
  getAllConfiguredKeys,
  getAvailableKeys,
  getPrimaryApiKeyForBackend,
  markKeyCooldown,
} from './keyPoolService';

export type TokenErrorCode =
  | 'MISSING_KEY'
  | 'QUOTA_EXCEEDED'
  | 'AUTH_REJECTED'
  | 'MODEL_UNAVAILABLE'
  | 'NETWORK_ERROR'
  | 'UNKNOWN';

export type TokenResult =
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
      code: TokenErrorCode;
      message: string;
      allKeysExhausted?: boolean;
    };

export function resolveGeminiApiKey(): string | undefined {
  return getPrimaryApiKeyForBackend();
}

function classifyTokenError(err: unknown): { code: TokenErrorCode; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  const lower = rawMessage.toLowerCase();
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : undefined;

  if (
    status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('billing') ||
    lower.includes('credit') ||
    lower.includes('rate limit')
  ) {
    return {
      code: 'QUOTA_EXCEEDED',
      message:
        'Sua conta Gemini está sem crédito ou atingiu o limite de uso. Verifique o faturamento da sua chave.',
    };
  }

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated') ||
    lower.includes('invalid api key') ||
    lower.includes('unauthorized')
  ) {
    return {
      code: 'AUTH_REJECTED',
      message:
        'A chave do Gemini foi recusada. Verifique se a GEMINI_API_KEY é válida e tem acesso à Live API.',
    };
  }

  if (status === 404 || lower.includes('not_found')) {
    return {
      code: 'MODEL_UNAVAILABLE',
      message: 'O modelo gemini-4-live não está disponível para esta chave no momento.',
    };
  }

  if (
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('etimedout') ||
    lower.includes('eai_again') ||
    lower.includes('fetch failed') ||
    lower.includes('network')
  ) {
    return {
      code: 'NETWORK_ERROR',
      message: 'Não consegui conectar ao Google. Verifique sua conexão com a internet.',
    };
  }

  return {
    code: 'UNKNOWN',
    message: 'Não foi possível autenticar com o Gemini agora. Tente novamente em instantes.',
  };
}

export async function createEphemeralToken(): Promise<TokenResult> {
  const allConfigured = getAllConfiguredKeys();
  if (allConfigured.length === 0) {
    return {
      ok: false,
      code: 'MISSING_KEY',
      message:
        'Chave do Gemini não configurada. Defina GEMINI_API_KEY no arquivo .env ou adicione uma chave em Ajustes.',
    };
  }

  const available = getAvailableKeys();
  if (available.length === 0) {
    return {
      ok: false,
      code: 'QUOTA_EXCEEDED',
      allKeysExhausted: true,
      message:
        'Todas as chaves Gemini configuradas excederam a cota no momento. Adicione outra chave em Ajustes ou use o Modo Local.',
    };
  }

  const apiVersion: 'v1alpha' = 'v1alpha';
  let lastError: { code: TokenErrorCode; message: string } = {
    code: 'UNKNOWN',
    message: 'Não foi possível autenticar com o Gemini agora.',
  };

  for (const candidate of available) {
    try {
      const client = new GoogleGenAI({
        apiKey: candidate.key,
        httpOptions: { apiVersion },
      });

      // Nao envia expireTime nem newSessionExpireTime: usa o padrao do Google
      const authToken = await client.authTokens.create({
        config: {
          uses: 1,
        },
      });

      if (!authToken?.name) {
        console.error(`[cortana] Resposta de token efêmero sem campo name (${candidate.masked}).`);
        continue;
      }

      return {
        ok: true,
        token: authToken.name,
        apiVersion,
        keyId: candidate.id,
        keyLabel: candidate.label,
        keyMasked: candidate.masked,
      };
    } catch (err) {
      console.error(`[cortana] Falha ao gerar token efêmero (${candidate.masked}):`, err);
      lastError = classifyTokenError(err);

      if (lastError.code === 'QUOTA_EXCEEDED' || lastError.code === 'AUTH_REJECTED') {
        markKeyCooldown(candidate.id, lastError.message);
        continue;
      }

      return {
        ok: false,
        code: lastError.code,
        message: lastError.message,
      };
    }
  }

  return {
    ok: false,
    code: lastError.code,
    allKeysExhausted: lastError.code === 'QUOTA_EXCEEDED',
    message: lastError.message,
  };
}
