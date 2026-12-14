import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, clipboard, desktopCapturer, nativeImage, screen } from 'electron';
import {
  Environment,
  GoogleGenAI,
  type Content,
  type FunctionCall,
  type GenerateContentResponse,
  type Part,
} from '@google/genai';
import { getAvailableKeys, markKeyCooldown, recordKeyUsage } from './keyPoolService';
import { getAbortSignal, isSensitiveText, requireConfirmation } from './safetyGate';
import { abrirPrograma } from './systemService';
import { resolveGeminiApiKey } from './tokenService';
import {
  controlWindowByName,
  focusWindowByName,
  getPrimaryPhysicalBounds,
  listVisibleWindows,
  winClickAt,
  winDragAndDrop,
  winHoverAt,
  winKeyCombination,
  winRightClickAt,
  winScrollAt,
  winTypeTextAt,
  winTypeTextFocused,
} from './winInput';

const COMPUTER_USE_MODEL_CHAIN = [
  'gemini-3-flash-preview',
  'gemini-3.8-flash',
  'gemini-2.5-flash',
  'gemini-2.5-computer-use-preview-10-2025',
];

const SCREEN_VISION_MODEL_CHAIN = [
  'gemini-3.8-flash',
  'gemini-3-flash-preview',
  'gemini-2.5-flash',
];

let cachedComputerUseModelIdx = 0;
let cachedVisionModelIdx = 0;

const MAX_STEPS = 14;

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

function resolveDisplayForWindow(anchorWindow?: BrowserWindow | null): Electron.Display {
  if (anchorWindow && !anchorWindow.isDestroyed()) {
    const bounds = anchorWindow.getBounds();
    return screen.getDisplayNearestPoint({ x: bounds.x, y: bounds.y });
  }
  return screen.getPrimaryDisplay();
}

async function captureDisplayImageBase64(
  targetDisplay: Electron.Display,
  format: 'png' | 'jpeg',
): Promise<{ base64: string; label: string; resolution: string }> {
  const scale = targetDisplay.scaleFactor || 1;
  const physW = Math.max(1, Math.round(targetDisplay.size.width * scale));
  const physH = Math.max(1, Math.round(targetDisplay.size.height * scale));
  const ratio = Math.min(1, 1280 / physW, 800 / physH);
  const width = Math.max(1, Math.round(physW * ratio));
  const height = Math.max(1, Math.round(physH * ratio));

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width, height },
  });

  if (!sources || sources.length === 0) {
    throw new Error('Não foi possível capturar a tela para visualização.');
  }

  const chosen = sources.find((s) => s.display_id === String(targetDisplay.id)) ?? sources[0];
  const buffer = format === 'png' ? chosen.thumbnail.toPNG() : chosen.thumbnail.toJPEG(82);
  if (!buffer || buffer.length === 0) {
    throw new Error('Falha ao codificar imagem da tela.');
  }

  const all = screen.getAllDisplays();
  const idx = all.findIndex((d) => d.id === targetDisplay.id);
  const num = idx >= 0 ? idx + 1 : 1;
  const isPrimary = targetDisplay.id === screen.getPrimaryDisplay().id;

  return {
    base64: buffer.toString('base64'),
    label: isPrimary ? `Monitor ${num} (Principal)` : `Monitor ${num}`,
    resolution: `${physW}×${physH}`,
  };
}

async function capturePrimaryScreenJpegBase64(): Promise<string> {
  const capture = await captureDisplayImageBase64(screen.getPrimaryDisplay(), 'jpeg');
  return capture.base64;
}

function classifyGenAiError(err: unknown): {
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
      lower.includes('no longer available') ||
      lower.includes('invalid argument'));

  return { isQuota, isAuth, isModelError, message: raw };
}

async function callWithModelAndKeyFallback(
  candidateKeys: CandidateKey[],
  modelChain: string[],
  startKeyIdx: number,
  startModelIdx: number,
  contents: Content[],
  config?: Record<string, unknown>,
): Promise<{
  response: GenerateContentResponse;
  keyIdx: number;
  modelIdx: number;
}> {
  let lastErr: unknown = new Error('Nenhuma chave Gemini disponível.');

  for (let kIdx = startKeyIdx; kIdx < candidateKeys.length; kIdx += 1) {
    assertNotAborted();
    const candidate = candidateKeys[kIdx];
    const ai = new GoogleGenAI({ apiKey: candidate.key });
    const firstModel = kIdx === startKeyIdx ? startModelIdx : 0;
    let keyExhaustedQuota = false;

    for (let mIdx = firstModel; mIdx < modelChain.length; mIdx += 1) {
      assertNotAborted();
      const model = modelChain[mIdx];
      try {
        const response = await ai.models.generateContent({
          model,
          contents,
          config,
        });
        if (candidate.id) {
          recordKeyUsage(candidate.id, 'computer_use');
        }
        return { response, keyIdx: kIdx, modelIdx: mIdx };
      } catch (err) {
        lastErr = err;
        const info = classifyGenAiError(err);
        if (info.isAuth) {
          if (candidate.id) {
            markKeyCooldown(candidate.id, 'Chave recusada pelo Gemini.', 'auth');
          }
          break;
        }
        if (info.isQuota) {
          keyExhaustedQuota = true;
          continue;
        }
        if (info.isModelError) {
          continue;
        }
        throw err;
      }
    }

    if (keyExhaustedQuota && candidate.id) {
      markKeyCooldown(candidate.id, 'Cota atingida no operador/visão.', 'quota');
    }
  }

  throw lastErr;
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

  if (name === 'click_at' || name === 'click' || name === 'left_click') {
    const x = normToPhysicalX(Number(args.x));
    const y = normToPhysicalY(Number(args.y));
    await winClickAt(x, y, false);
    return `Clique em (${x}, ${y})`;
  }

  if (name === 'double_click_at' || name === 'double_click') {
    const x = normToPhysicalX(Number(args.x));
    const y = normToPhysicalY(Number(args.y));
    await winClickAt(x, y, true);
    return `Duplo clique em (${x}, ${y})`;
  }

  if (name === 'right_click_at' || name === 'right_click' || name === 'context_click') {
    const x = normToPhysicalX(Number(args.x));
    const y = normToPhysicalY(Number(args.y));
    await winRightClickAt(x, y);
    return `Clique direito em (${x}, ${y})`;
  }

  if (name === 'hover_at' || name === 'hover' || name === 'mouse_move' || name === 'move_mouse') {
    const x = normToPhysicalX(Number(args.x));
    const y = normToPhysicalY(Number(args.y));
    await winHoverAt(x, y);
    return `Cursor movido para (${x}, ${y})`;
  }

  if (name === 'type_text_at' || name === 'type_text' || name === 'type') {
    const text = String(args.text ?? '');
    const pressEnter = Boolean(args.press_enter ?? args.pressEnter);
    const clearBefore = Boolean(args.clear_before_typing ?? args.clearBeforeTyping);
    if (args.x !== undefined && args.y !== undefined) {
      const x = normToPhysicalX(Number(args.x));
      const y = normToPhysicalY(Number(args.y));
      await winTypeTextAt(x, y, text, pressEnter, clearBefore);
      return `Texto digitado em (${x}, ${y})`;
    }
    await winTypeTextFocused(text, pressEnter, clearBefore);
    return 'Texto digitado no campo em foco';
  }

  if (name === 'key_combination' || name === 'press_key' || name === 'key') {
    const rawKeys = args.keys ?? args.key;
    const keys = Array.isArray(rawKeys)
      ? rawKeys.map((k) => String(k))
      : typeof rawKeys === 'string'
        ? rawKeys.split('+').map((s) => s.trim())
        : [];
    await winKeyCombination(keys);
    return `Teclas pressionadas: ${keys.join('+')}`;
  }

  if (name === 'scroll_at' || name === 'scroll_document' || name === 'scroll') {
    const x = args.x !== undefined ? normToPhysicalX(Number(args.x)) : normToPhysicalX(500);
    const y = args.y !== undefined ? normToPhysicalY(Number(args.y)) : normToPhysicalY(500);
    const dir = String(args.direction ?? 'down').toLowerCase() === 'up' ? 'up' : 'down';
    const mag = Number(args.magnitude ?? 400);
    await winScrollAt(x, y, dir, mag);
    return `Rolagem para ${dir === 'up' ? 'cima' : 'baixo'}`;
  }

  if (name === 'drag_and_drop' || name === 'drag') {
    const x1 = normToPhysicalX(Number(args.x ?? args.start_x));
    const y1 = normToPhysicalY(Number(args.y ?? args.start_y));
    const x2 = normToPhysicalX(Number(args.destination_x ?? args.end_x));
    const y2 = normToPhysicalY(Number(args.destination_y ?? args.end_y));
    await winDragAndDrop(x1, y1, x2, y2);
    return `Arrastado de (${x1}, ${y1}) para (${x2}, ${y2})`;
  }

  if (name === 'wait_5_seconds' || name === 'wait') {
    const waitMs = Math.min(2500, Math.max(500, Number(args.seconds ?? 2.5) * 1000));
    await new Promise((r) => setTimeout(r, waitMs));
    return 'Aguardou interface estabilizar';
  }

  console.warn(`[cortana] Ação Computer Use não suportada: ${name}`);
  return `Ação não suportada (${name})`;
}

function checkCallSafety(call: FunctionCall): { sensitive: boolean; description: string } {
  const args = (call.args ?? {}) as Record<string, unknown>;
  const safety = args.safety_decision as { decision?: string; explanation?: string } | undefined;
  const intent = typeof args.intent === 'string' ? args.intent : '';
  const text = typeof args.text === 'string' ? args.text : '';
  const name = call.name ?? '';

  if (safety?.decision === 'require_confirmation') {
    return {
      sensitive: true,
      description: safety.explanation || intent || `Executar ${name} no programa`,
    };
  }

  const isTypeCall = name === 'type_text_at' || name === 'type_text' || name === 'type';
  const isKeyCall = name === 'key_combination' || name === 'press_key' || name === 'key';
  const pressEnter = Boolean(args.press_enter ?? args.pressEnter);

  if (
    isSensitiveText(intent) ||
    (isTypeCall && pressEnter && isSensitiveText(text)) ||
    (isKeyCall && isSensitiveText(String(args.keys ?? args.key ?? '')))
  ) {
    return {
      sensitive: true,
      description: intent || `Executar ${name} (${text})`,
    };
  }

  return { sensitive: false, description: '' };
}

export async function analisarTela(
  pergunta?: string,
  anchorWindow?: BrowserWindow | null,
): Promise<Record<string, unknown>> {
  const candidateKeys = getCandidateKeys();
  if (candidateKeys.length === 0) {
    return {
      ok: false,
      erro: 'Nenhuma chave Gemini disponível para analisar a tela.',
    };
  }

  const targetDisplay = resolveDisplayForWindow(anchorWindow);
  const capture = await captureDisplayImageBase64(targetDisplay, 'jpeg');

  const prompt = pergunta?.trim()
    ? `Analise esta captura de tela atual do Windows do usuário e responda diretamente em português do Brasil à seguinte pergunta: "${pergunta.trim()}". ` +
      'Cite com precisão janelas abertas, textos visíveis, mensagens de erro, caixas de diálogo ou botões relevantes. Ignore a esfera flutuante da própria Cortana.'
    : 'Descreva de forma objetiva em português do Brasil o que está aberto e visível nesta captura de tela do Windows (programas, janelas em foco, caixas de diálogo, textos principais e eventuais erros). Ignore a esfera flutuante da própria Cortana.';

  const contents: Content[] = [
    {
      role: 'user',
      parts: [
        { text: prompt },
        {
          inlineData: {
            mimeType: 'image/jpeg',
            data: capture.base64,
          },
        },
      ],
    },
  ];

  try {
    const callRes = await callWithModelAndKeyFallback(
      candidateKeys,
      SCREEN_VISION_MODEL_CHAIN,
      0,
      cachedVisionModelIdx,
      contents,
    );
    cachedVisionModelIdx = callRes.modelIdx;
    const response = callRes.response;
    const descricao = response.text?.trim() || 'Não foi possível extrair detalhes visuais da tela.';
    return {
      ok: true,
      monitor: capture.label,
      resolucao: capture.resolution,
      descricao,
    };
  } catch (err) {
    const info = classifyGenAiError(err);
    return {
      ok: false,
      erro: info.message || 'Falha ao analisar a tela.',
    };
  }
}

export async function operarPrograma(
  programa: string | undefined,
  tarefa: string,
  onStep: (summary: string) => void,
): Promise<Record<string, unknown>> {
  assertNotAborted();

  const candidateKeys = getCandidateKeys();
  if (candidateKeys.length === 0) {
    return {
      ok: false,
      erro: 'GEMINI_API_KEY não configurada para o operador de computador.',
    };
  }

  onStep('Analisando janelas já abertas no Windows...');
  const openWindows = await listVisibleWindows();
  let focusedExistingApp = false;

  if (programa && programa.trim()) {
    const targetName = programa.trim();
    const alreadyFocused = await focusWindowByName(targetName);
    if (alreadyFocused) {
      focusedExistingApp = true;
      onStep(`Focando "${targetName}" que já está aberto...`);
      await new Promise((r) => setTimeout(r, 250));
    } else {
      onStep(`Abrindo ${targetName} na tela principal...`);
      const openResult = await abrirPrograma(targetName, onStep);
      if (openResult.blockedBySafetyGate) {
        return openResult;
      }
      focusedExistingApp = Boolean(openResult.jaEstavaAberto);
      await new Promise((r) => setTimeout(r, focusedExistingApp ? 250 : 500));
    }
  } else if (openWindows.length > 0) {
    // Mesmo sem parametro "programa", tenta identificar qual janela aberta a tarefa menciona
    const normTask = tarefa
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const matchedWindow = openWindows.find((w) => {
      const proc = w.processName.toLowerCase().replace(/\.exe$/, '');
      const titleFirstWord = w.title
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .split(/[\s\-–—|]+/)[0];
      return (
        (proc.length >= 3 && normTask.includes(proc)) ||
        (titleFirstWord.length >= 4 && normTask.includes(titleFirstWord))
      );
    });
    if (matchedWindow) {
      const res = await controlWindowByName(matchedWindow.processName || matchedWindow.title, 'focar');
      if (res.ok) {
        focusedExistingApp = true;
        onStep(`Focando "${matchedWindow.title || matchedWindow.processName}" já aberto...`);
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  }

  const openWindowsSummary =
    openWindows.length > 0
      ? openWindows
          .slice(0, 15)
          .map((w) => `${w.title} (${w.processName})`)
          .join(' | ')
      : 'nenhuma outra janela visível';

  let initialScreenshot = await capturePrimaryScreenJpegBase64();

  const isBrowserTarget =
    /\b(chrome|google chrome|edge|msedge|firefox|brave|opera|navegador)\b/i.test(
      `${programa ?? ''} ${tarefa}`,
    );

  const contents: Content[] = [
    {
      role: 'user',
      parts: [
        {
          text:
            `Você está operando a tela principal do Windows para o usuário. Tarefa: ${tarefa}\n` +
            `Janelas já abertas no Windows neste momento: ${openWindowsSummary}.\n` +
            (focusedExistingApp
              ? 'O aplicativo já está aberto e focado na tela; interaja diretamente com essa janela e NUNCA abra uma nova instância ou clique em atalhos da Área de Trabalho/Menu Iniciar para reabri-lo.\n'
              : 'REGRA CRÍTICA: Analise o que já está aberto na tela e na barra de tarefas. Se o aplicativo já estiver aberto, clique na janela ou no ícone da barra de tarefas para usá-lo diretamente — NUNCA abra uma nova instância.\n') +
            (isBrowserTarget
              ? 'REGRA DE GUIAS DO NAVEGADOR: Analise TODAS as guias/abas já abertas na barra superior do navegador. Se o site pedido (ex.: WhatsApp, Gmail, YouTube) já estiver em uma guia aberta, CLIQUE nessa guia existente. NUNCA abra uma nova guia ("+" / Ctrl+T) nem digite a URL na barra de endereço se a guia já existir.\n'
              : '') +
            'Regras: aja passo a passo usando as ferramentas de clique, digitação e teclado. ' +
            'Não tente enviar formulários, publicar, comprar, pagar, responder ou apagar arquivos sem marcar confirmação. ' +
            'Quando concluir a tarefa, responda em português do Brasil com um resumo curto do resultado.',
        },
        {
          inlineData: {
            mimeType: 'image/jpeg',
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
  let activeKeyIdx = 0;
  let activeModelIdx = cachedComputerUseModelIdx;

  for (let step = 0; step < MAX_STEPS; step += 1) {
    assertNotAborted();

    const callRes = await callWithModelAndKeyFallback(
      candidateKeys,
      COMPUTER_USE_MODEL_CHAIN,
      activeKeyIdx,
      activeModelIdx,
      contents,
      config,
    );
    activeKeyIdx = callRes.keyIdx;
    activeModelIdx = callRes.modelIdx;
    cachedComputerUseModelIdx = callRes.modelIdx;
    const response = callRes.response;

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
      await new Promise((r) => setTimeout(r, 240));

      initialScreenshot = await capturePrimaryScreenJpegBase64();
      responseParts.push({
        functionResponse: {
          id: call.id,
          name: call.name,
          response: { ok: true, resultado: stepSummary },
          parts: [
            {
              inlineData: {
                mimeType: 'image/jpeg',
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

export async function tirarPrint(
  salvarDesktop = true,
  copiarClipboard = true,
  anchorWindow?: BrowserWindow | null,
): Promise<Record<string, unknown>> {
  const targetDisplay = resolveDisplayForWindow(anchorWindow);
  const scale = targetDisplay.scaleFactor || 1;
  const physW = Math.max(1, Math.round(targetDisplay.size.width * scale));
  const physH = Math.max(1, Math.round(targetDisplay.size.height * scale));

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: physW, height: physH },
  });
  if (!sources || sources.length === 0) {
    return { ok: false, erro: 'Não consegui capturar a tela.' };
  }

  const chosen = sources.find((s) => s.display_id === String(targetDisplay.id)) ?? sources[0];
  const pngBuffer = chosen.thumbnail.toPNG();
  if (!pngBuffer || pngBuffer.length === 0) {
    return { ok: false, erro: 'Falha ao gerar imagem do print.' };
  }

  if (copiarClipboard) {
    clipboard.writeImage(nativeImage.createFromBuffer(pngBuffer));
  }

  let savedPath: string | undefined;
  if (salvarDesktop) {
    const now = new Date();
    const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate(),
    ).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}-${String(
      now.getMinutes(),
    ).padStart(2, '0')}-${String(now.getSeconds()).padStart(2, '0')}`;
    const filename = `print-cortana-${stamp}.png`;
    savedPath = path.join(app.getPath('desktop'), filename);
    fs.writeFileSync(savedPath, pngBuffer);
  }

  return {
    ok: true,
    caminho: savedPath,
    copiadoParaClipboard: copiarClipboard,
  };
}

export async function extrairTextoTela(
  alvo?: string,
  copiarClipboard = true,
  anchorWindow?: BrowserWindow | null,
): Promise<Record<string, unknown>> {
  const candidateKeys = getCandidateKeys();
  if (candidateKeys.length === 0) {
    return { ok: false, erro: 'Nenhuma chave Gemini configurada para ler texto da tela.' };
  }

  const targetDisplay = resolveDisplayForWindow(anchorWindow);
  const capture = await captureDisplayImageBase64(targetDisplay, 'jpeg');

  const prompt = alvo?.trim()
    ? `Extraia e transcreva APENAS o texto exato referente a "${alvo.trim()}" visível nesta captura de tela, sem comentários extras nem markdown.`
    : 'Extraia e transcreva o texto principal (ou mensagem de erro/código) visível na janela em foco desta captura de tela, de forma fiel e sem comentários extras.';

  try {
    const callRes = await callWithModelAndKeyFallback(
      candidateKeys,
      SCREEN_VISION_MODEL_CHAIN,
      0,
      cachedVisionModelIdx,
      [
        {
          role: 'user',
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: 'image/jpeg',
                data: capture.base64,
              },
            },
          ],
        },
      ],
    );
    cachedVisionModelIdx = callRes.modelIdx;
    const texto = callRes.response.text?.trim() ?? '';
    if (!texto) {
      return { ok: false, erro: 'Não encontrei texto legível na tela.' };
    }
    if (copiarClipboard) {
      clipboard.writeText(texto);
    }
    return {
      ok: true,
      texto: texto.slice(0, 8000),
      copiadoParaClipboard: copiarClipboard,
    };
  } catch (err) {
    const info = classifyGenAiError(err);
    return { ok: false, erro: info.message || 'Falha ao extrair texto da tela.' };
  }
}
