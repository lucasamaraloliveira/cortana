import { desktopCapturer, screen } from 'electron';
import { Environment, GoogleGenAI, type Content, type FunctionCall, type Part } from '@google/genai';
import { getAbortSignal, isSensitiveText, requireConfirmation } from './safetyGate';
import { abrirPrograma } from './systemService';
import { resolveGeminiApiKey } from './tokenService';
import {
  getPrimaryPhysicalBounds,
  winClickAt,
  winDragAndDrop,
  winHoverAt,
  winKeyCombination,
  winScrollAt,
  winTypeTextAt,
} from './winInput';

const PRIMARY_COMPUTER_USE_MODEL = 'gemini-2.5-computer-use-preview-10-2025';
const FALLBACK_COMPUTER_USE_MODEL = 'gemini-3.8-flash';
const MAX_STEPS = 14;

async function capturePrimaryScreenPngBase64(): Promise<string> {
  const primary = screen.getPrimaryDisplay();
  const scale = primary.scaleFactor || 1;
  const width = Math.min(1280, Math.round(primary.bounds.width * scale));
  const height = Math.min(800, Math.round(primary.bounds.height * scale));

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width, height },
  });

  if (!sources || sources.length === 0) {
    throw new Error('Não foi possível capturar a tela principal para o operador.');
  }

  const chosen = sources.find((s) => s.display_id === String(primary.id)) ?? sources[0];
  return chosen.thumbnail.toPNG().toString('base64');
}

function normToPhysicalX(normX: number): number {
  const bounds = getPrimaryPhysicalBounds();
  const clamped = Math.max(0, Math.min(999, Number(normX) || 0));
  return bounds.x + Math.round((clamped / 1000) * bounds.width);
}

function normToPhysicalY(normY: number): number {
  const bounds = getPrimaryPhysicalBounds();
  const clamped = Math.max(0, Math.min(999, Number(normY) || 0));
  return bounds.y + Math.round((clamped / 1000) * bounds.height);
}

function assertNotAborted(): void {
  if (getAbortSignal().aborted) {
    throw new Error('EMERGENCY_STOP');
  }
}

async function executeComputerUseCall(call: FunctionCall): Promise<string> {
  assertNotAborted();
  const args = (call.args ?? {}) as Record<string, unknown>;
  const name = call.name ?? '';

  if (name === 'click_at') {
    const x = normToPhysicalX(Number(args.x));
    const y = normToPhysicalY(Number(args.y));
    await winClickAt(x, y, false);
    return `Clique em (${x}, ${y})`;
  }

  if (name === 'double_click_at') {
    const x = normToPhysicalX(Number(args.x));
    const y = normToPhysicalY(Number(args.y));
    await winClickAt(x, y, true);
    return `Duplo clique em (${x}, ${y})`;
  }

  if (name === 'hover_at') {
    const x = normToPhysicalX(Number(args.x));
    const y = normToPhysicalY(Number(args.y));
    await winHoverAt(x, y);
    return `Cursor movido para (${x}, ${y})`;
  }

  if (name === 'type_text_at') {
    const x = normToPhysicalX(Number(args.x));
    const y = normToPhysicalY(Number(args.y));
    const text = String(args.text ?? '');
    const pressEnter = Boolean(args.press_enter);
    const clearBefore = Boolean(args.clear_before_typing);
    await winTypeTextAt(x, y, text, pressEnter, clearBefore);
    return `Texto digitado em (${x}, ${y})`;
  }

  if (name === 'key_combination') {
    const rawKeys = args.keys;
    const keys = Array.isArray(rawKeys)
      ? rawKeys.map((k) => String(k))
      : typeof rawKeys === 'string'
        ? rawKeys.split('+').map((s) => s.trim())
        : [];
    await winKeyCombination(keys);
    return `Teclas pressionadas: ${keys.join('+')}`;
  }

  if (name === 'scroll_at' || name === 'scroll_document') {
    const x = args.x !== undefined ? normToPhysicalX(Number(args.x)) : normToPhysicalX(500);
    const y = args.y !== undefined ? normToPhysicalY(Number(args.y)) : normToPhysicalY(500);
    const dir = String(args.direction ?? 'down').toLowerCase() === 'up' ? 'up' : 'down';
    const mag = Number(args.magnitude ?? 400);
    await winScrollAt(x, y, dir, mag);
    return `Rolagem para ${dir === 'up' ? 'cima' : 'baixo'}`;
  }

  if (name === 'drag_and_drop') {
    const x1 = normToPhysicalX(Number(args.x));
    const y1 = normToPhysicalY(Number(args.y));
    const x2 = normToPhysicalX(Number(args.destination_x));
    const y2 = normToPhysicalY(Number(args.destination_y));
    await winDragAndDrop(x1, y1, x2, y2);
    return `Arrastado de (${x1}, ${y1}) para (${x2}, ${y2})`;
  }

  if (name === 'wait_5_seconds') {
    await new Promise((r) => setTimeout(r, 2500));
    return 'Aguardou interface estabilizar';
  }

  return `Ação ${name} executada`;
}

function checkCallSafety(call: FunctionCall): { sensitive: boolean; description: string } {
  const args = (call.args ?? {}) as Record<string, unknown>;
  const safety = args.safety_decision as { decision?: string; explanation?: string } | undefined;
  const intent = typeof args.intent === 'string' ? args.intent : '';
  const text = typeof args.text === 'string' ? args.text : '';

  if (safety?.decision === 'require_confirmation') {
    return {
      sensitive: true,
      description: safety.explanation || intent || `Executar ${call.name} no programa`,
    };
  }

  if (isSensitiveText(intent) || (call.name === 'key_combination' && isSensitiveText(String(args.keys ?? '')))) {
    return {
      sensitive: true,
      description: intent || `Executar ${call.name} (${text})`,
    };
  }

  return { sensitive: false, description: '' };
}

export async function operarPrograma(
  programa: string | undefined,
  tarefa: string,
  onStep: (summary: string) => void,
): Promise<Record<string, unknown>> {
  assertNotAborted();

  const apiKey = resolveGeminiApiKey();
  if (!apiKey) {
    return {
      ok: false,
      erro: 'GEMINI_API_KEY não configurada para o operador de computador.',
    };
  }

  if (programa && programa.trim()) {
    onStep(`Abrindo ${programa} na tela principal...`);
    const openResult = await abrirPrograma(programa.trim());
    if (!openResult.ok) {
      return openResult;
    }
    await new Promise((r) => setTimeout(r, 500));
  }

  const ai = new GoogleGenAI({ apiKey });
  let model = PRIMARY_COMPUTER_USE_MODEL;
  let initialScreenshot = await capturePrimaryScreenPngBase64();

  const contents: Content[] = [
    {
      role: 'user',
      parts: [
        {
          text:
            `Você está operando a tela principal do Windows para o usuário. Tarefa: ${tarefa}\n` +
            'Regras: aja passo a passo usando as ferramentas de clique, digitação e teclado. ' +
            'Não tente enviar formulários, publicar, comprar, pagar, responder ou apagar arquivos sem marcar confirmação. ' +
            'Quando concluir a tarefa, responda em português do Brasil com um resumo curto do resultado.',
        },
        {
          inlineData: {
            mimeType: 'image/png',
            data: initialScreenshot,
          },
        },
      ],
    },
  ];

  const config = {
    tools: [
      {
        computerUse: {
          environment: Environment.ENVIRONMENT_BROWSER,
          excludedPredefinedFunctions: [
            'open_web_browser',
            'navigate',
            'search',
            'go_back',
            'go_forward',
          ],
        },
      },
    ],
  };

  let executedSteps = 0;

  for (let step = 0; step < MAX_STEPS; step += 1) {
    assertNotAborted();

    let response;
    try {
      response = await ai.models.generateContent({
        model,
        contents,
        config,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (model === PRIMARY_COMPUTER_USE_MODEL && (msg.includes('404') || msg.includes('not found'))) {
        model = FALLBACK_COMPUTER_USE_MODEL;
        response = await ai.models.generateContent({
          model,
          contents,
          config,
        });
      } else {
        throw err;
      }
    }

    const candidateContent = response.candidates?.[0]?.content;
    if (candidateContent) {
      contents.push(candidateContent);
    }

    const calls = response.functionCalls;
    if (!calls || calls.length === 0) {
      const finalText = response.text?.trim() || 'Tarefa concluída no programa.';
      return {
        ok: true,
        passosExecutados: executedSteps,
        resultado: finalText,
      };
    }

    const responseParts: Part[] = [];

    for (const call of calls) {
      assertNotAborted();
      const safetyCheck = checkCallSafety(call);

      if (safetyCheck.sensitive) {
        return requireConfirmation(safetyCheck.description, async () => {
          const actionSummary = await executeComputerUseCall(call);
          onStep(actionSummary);
          await new Promise((r) => setTimeout(r, 350));
          return {
            ok: true,
            executado: actionSummary,
          };
        });
      }

      const stepSummary = await executeComputerUseCall(call);
      executedSteps += 1;
      onStep(stepSummary);
      await new Promise((r) => setTimeout(r, 350));

      initialScreenshot = await capturePrimaryScreenPngBase64();
      responseParts.push({
        functionResponse: {
          id: call.id,
          name: call.name,
          response: { ok: true, resultado: stepSummary },
          parts: [
            {
              inlineData: {
                mimeType: 'image/png',
                data: initialScreenshot,
              },
            },
          ],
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
    passosExecutados: executedSteps,
    resultado: 'Limite de passos do operador atingido. Confira o estado atual na tela.',
  };
}
