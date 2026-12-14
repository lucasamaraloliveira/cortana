import { getBrasiliaClock } from './brasiliaTime';
import { pickPersonalizedGreeting } from './greetings';

export interface LocalChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

const KNOWN_SITES: Record<string, string> = {
  google: 'https://www.google.com',
  youtube: 'https://www.youtube.com',
  gmail: 'https://mail.google.com',
  outlook: 'https://outlook.live.com',
  hotmail: 'https://outlook.live.com',
  drive: 'https://drive.google.com',
  'google drive': 'https://drive.google.com',
  docs: 'https://docs.google.com',
  'google docs': 'https://docs.google.com',
  sheets: 'https://sheets.google.com',
  'google sheets': 'https://sheets.google.com',
  meet: 'https://meet.google.com',
  'google meet': 'https://meet.google.com',
  'agenda google': 'https://calendar.google.com',
  'google calendar': 'https://calendar.google.com',
  github: 'https://github.com',
  gitlab: 'https://gitlab.com',
  chatgpt: 'https://chatgpt.com',
  claude: 'https://claude.ai',
  gemini: 'https://gemini.google.com',
  whatsapp: 'https://web.whatsapp.com',
  'whatsapp web': 'https://web.whatsapp.com',
  instagram: 'https://www.instagram.com',
  facebook: 'https://www.facebook.com',
  linkedin: 'https://www.linkedin.com',
  x: 'https://x.com',
  twitter: 'https://x.com',
  tiktok: 'https://www.tiktok.com',
  reddit: 'https://www.reddit.com',
  netflix: 'https://www.netflix.com',
  'prime video': 'https://www.primevideo.com',
  disney: 'https://www.disneyplus.com',
  'disney+': 'https://www.disneyplus.com',
  'spotify web': 'https://open.spotify.com',
  twitch: 'https://www.twitch.tv',
  'mercado livre': 'https://www.mercadolivre.com.br',
  amazon: 'https://www.amazon.com.br',
  shopee: 'https://shopee.com.br',
  magalu: 'https://www.magazineluiza.com.br',
  g1: 'https://g1.globo.com',
  globo: 'https://www.globo.com',
  uol: 'https://www.uol.com.br',
  wikipedia: 'https://pt.wikipedia.org',
  stackoverflow: 'https://stackoverflow.com',
  'stack overflow': 'https://stackoverflow.com',
  vercel: 'https://vercel.com',
  supabase: 'https://supabase.com',
  figma: 'https://www.figma.com',
  canva: 'https://www.canva.com',
  notion: 'https://www.notion.so',
  trello: 'https://trello.com',
  jira: 'https://www.atlassian.com/software/jira',
  'gov.br': 'https://www.gov.br',
  gov: 'https://www.gov.br',
};

function normalizeText(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function stripConversationalFillers(raw: string): string {
  let cleaned = raw.trim().replace(/[?!.]+$/g, '').trim();

  const leadingPatterns = [
    /^(?:oi|ol[aá]|hey|ei)\s*,?\s+/i,
    /^cortana\s*,?\s+/i,
    /^por favor\s*,?\s+/i,
    /^(?:voc[eê]\s+)?(?:pode|poderia|consegue)\s+(?:por favor\s+)?/i,
    /^(?:eu\s+)?(?:quero|queria|preciso)\s+(?:que\s+voc[eê]\s+)?/i,
    /^(?:tem como|faz favor de|faz o favor de)\s+/i,
    /^me\s+(?=abre|abra|abrir|mostra|mostrar|l[eê]|ler|diz|dizer|fala|falar)/i,
  ];

  let changed = true;
  while (changed) {
    changed = false;
    for (const pattern of leadingPatterns) {
      const next = cleaned.replace(pattern, '').trim();
      if (next !== cleaned && next.length > 0) {
        cleaned = next;
        changed = true;
      }
    }
  }

  const trailingPatterns = [
    /\s*,?\s*(?:por favor|pra mim|para mim|agora|fazendo favor|pfv)$/i,
  ];
  for (const pattern of trailingPatterns) {
    cleaned = cleaned.replace(pattern, '').trim();
  }

  return cleaned;
}

function stripArticleAndNounPrefix(target: string, extraNouns: string[] = []): string {
  let result = target.trim();
  for (const noun of extraNouns) {
    const rx = new RegExp(`^(?:o|a)?\\s*${noun}\\s+(?:do|da|de)?\\s*`, 'i');
    result = result.replace(rx, '').trim();
  }
  result = result.replace(/^(?:o|a|os|as|um|uma)\s+/i, '').trim();
  return result;
}

function resolveSiteUrl(rawTarget: string): string | null {
  const cleaned = stripArticleAndNounPrefix(rawTarget, ['site', 'p[aá]gina', 'portal', 'link']);
  const norm = normalizeText(cleaned);

  if (KNOWN_SITES[norm]) {
    return KNOWN_SITES[norm];
  }

  if (/^(?:https?:\/\/)?localhost(?::\d+)?(?:\/\S*)?$/i.test(cleaned)) {
    return /^https?:\/\//i.test(cleaned) ? cleaned : `http://${cleaned}`;
  }

  if (/^(?:https?:\/\/)?(?:127\.0\.0\.1|\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?(?:\/\S*)?$/i.test(cleaned)) {
    return /^https?:\/\//i.test(cleaned) ? cleaned : `http://${cleaned}`;
  }

  if (/^(?:https?:\/\/)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?$/i.test(cleaned)) {
    return /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
  }

  return null;
}

function evaluateSafeMath(rawInput: string): number | null {
  const expr = rawInput
    .replace(/[x×]/gi, '*')
    .replace(/[÷]/g, '/')
    .replace(/,/g, '.')
    .trim();

  if (!expr || !/\d/.test(expr) || !/[+\-*/]/.test(expr)) {
    return null;
  }
  if (!/^[\d+\-*/().\s]+$/.test(expr)) {
    return null;
  }

  const tokens = expr.match(/\d+(?:\.\d+)?|[+\-*/()]/g);
  if (!tokens || tokens.length === 0) return null;

  let pos = 0;

  const parseExpression = (): number => {
    let left = parseTerm();
    while (pos < tokens.length && (tokens[pos] === '+' || tokens[pos] === '-')) {
      const op = tokens[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parseFactor();
    while (pos < tokens.length && (tokens[pos] === '*' || tokens[pos] === '/')) {
      const op = tokens[pos++];
      const right = parseFactor();
      if (op === '/') {
        if (right === 0) throw new Error('DIVISION_BY_ZERO');
        left /= right;
      } else {
        left *= right;
      }
    }
    return left;
  };

  const parseFactor = (): number => {
    const token = tokens[pos];
    if (token === undefined) throw new Error('UNEXPECTED_END');
    if (token === '+') {
      pos++;
      return parseFactor();
    }
    if (token === '-') {
      pos++;
      return -parseFactor();
    }
    if (token === '(') {
      pos++;
      const val = parseExpression();
      if (tokens[pos] !== ')') throw new Error('MISMATCHED_PAREN');
      pos++;
      return val;
    }
    const num = Number(token);
    if (!Number.isFinite(num)) throw new Error('INVALID_NUMBER');
    pos++;
    return num;
  };

  try {
    const value = parseExpression();
    if (pos !== tokens.length || !Number.isFinite(value)) {
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

const CHAIN_ACTION_VERBS =
  '(?:abre|abra|abrir|fecha|fechar|minimiza|minimizar|maximiza|maximizar|foca|focar|restaura|restaurar|pausa|pausar|toca|tocar|proxima|anterior|aumenta|aumentar|abaixa|abaixar|diminui|diminuir|muta|mutar|silencia|silenciar|pesquisa|pesquisar|busca|buscar|anota|anotar|salva|salvar|copia|copiar|tira|tirar|ativa|ativar|le|ler|espera|esperar|aguarda|aguardar|clica|clicar|seleciona|selecionar|escolhe|escolher|digita|digitar|escreve|escrever|manda|mandar|envia|enviar|entra|entrar|vai|ir)';

const UI_INTERACTION_RE =
  /\b(seleciona|selecionar|escolhe|escolher|clica|clicar|digita|digitar|escreve|escrever|preenche|preencher|manda|mandar|envia|enviar|perfil|login|logar|entra na conta|fecha modal|fecha popup|aperta|apertar|pressiona|pressionar|marca|marcar|desmarca|desmarcar|rola|rolar|busca dentro|procura dentro)\b/i;

export function splitChainedCommands(raw: string): string[] {
  const cleaned = raw.trim();
  if (!cleaned) return [];

  // 1. Separadores explícitos (;, &&, ->, e depois, depois, então)
  const primaryParts = cleaned
    .split(/\s*(?:;|&&|->|\be\s+depois\b|\bdepois\b|\bent[aã]o\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);

  // 2. Quebra " e <verbo de ação>" quando houver outra ação encadeada
  const splitRegex = new RegExp(`\\s+e\\s+(?=${CHAIN_ACTION_VERBS}\\b)`, 'i');
  const result: string[] = [];
  for (const part of primaryParts) {
    const sub = part
      .split(splitRegex)
      .map((s) => s.trim())
      .filter(Boolean);
    result.push(...sub);
  }
  return result;
}

function extractOpenAppName(rawStep: string): string | null {
  const cleaned = stripConversationalFillers(rawStep);
  const m =
    /^(?:abre|abra|abrir|inicia|iniciar|foca|focar|vai\s+para)\s+(.+)$/i.exec(cleaned);
  if (!m) return null;
  const candidate = stripArticleAndNounPrefix(m[1].trim(), [
    'programa',
    'aplicativo',
    'app',
    'navegador',
    'browser',
    'janela',
  ]);
  if (!candidate || resolveSiteUrl(candidate)) return null;
  return candidate;
}

function isTrivialFastCommand(norm: string): boolean {
  if (
    /^(oi|ola|e ai|eai|bom dia|boa tarde|boa noite|tudo bem|como vai|hello|hi|obrigado|obrigada|valeu|brigadao|show|perfeito|beleza|top)$/.test(
      norm,
    )
  ) {
    return true;
  }
  if (/^(sim|confirmo|pode fazer|autorizo|nao|cancela|cancelar)$/.test(norm)) {
    return true;
  }
  if (/\b(que horas|horario|hora atual|que dia|data de hoje|qual a data)\b/.test(norm)) {
    return true;
  }
  if (
    /^(?:pausa|pausar|toca|tocar|play|pause|retoma|continua)\s*(?:a\s+)?(?:musica|som|midia|video)?$/.test(
      norm,
    ) ||
    /\b(proxima musica|proxima faixa|pula musica|musica anterior|faixa anterior|aumenta o volume|abaixa o volume|diminui o volume|muta o som|silencia o som|minimiza tudo)\b/.test(
      norm,
    )
  ) {
    return true;
  }
  return false;
}

export async function executeLocalCommand(
  rawText: string,
  assistantName = 'Cortana',
  userName = '',
): Promise<{ reply: string; actionDone: boolean }> {
  const original = rawText.trim();
  if (!original) {
    return { reply: 'Digite uma mensagem ou comando para eu executar por aqui.', actionDone: false };
  }

  const text = stripConversationalFillers(original);
  const lower = text.toLowerCase();
  const norm = normalizeText(text);

  // 1. Saudacoes, agradecimentos e ajuda
  if (
    /^(oi|ola|e ai|eai|bom dia|boa tarde|boa noite|tudo bem|como vai|hello|hi)$/.test(norm)
  ) {
    const clock = getBrasiliaClock();
    const greetingLine = pickPersonalizedGreeting(clock, userName, assistantName);
    return {
      reply: `${greetingLine} (Modo Texto Local — horário de Brasília: ${clock.timeHM}. Posso abrir programas, pastas, sites, soluções e notas.)`,
      actionDone: true,
    };
  }

  if (/^(?:sim|confirmo|pode fazer|autorizo)$/.test(norm)) {
    const res = await window.cortana.executeConfirmedAction();
    if (res.ok) {
      return { reply: `Ação confirmada e executada.`, actionDone: true };
    }
    return {
      reply: String(res.erro ?? 'Não há nenhuma ação pendente aguardando confirmação.'),
      actionDone: false,
    };
  }

  if (/^(?:nao|cancela|cancelar)$/.test(norm)) {
    const res = await window.cortana.cancelPendingAction();
    return {
      reply: res.cancelado
        ? 'Ação pendente cancelada.'
        : 'Não havia nenhuma ação pendente para cancelar.',
      actionDone: Boolean(res.cancelado),
    };
  }

  const waitMatch = /^(?:espera|esperar|aguarda|aguardar)\s+(\d+(?:[.,]\d+)?)\s*(?:s|seg|segundos?)?$/i.exec(
    norm,
  );
  if (waitMatch) {
    const sec = Math.max(0.2, Math.min(15, Number(waitMatch[1].replace(',', '.'))));
    await new Promise((r) => setTimeout(r, Math.round(sec * 1000)));
    return { reply: `Aguardei ${sec}s.`, actionDone: true };
  }

  const winCtrlMatch = /^(minimiza|minimizar|maximiza|maximizar|restaura|restaurar|foca|focar)\s+(?:a\s+janela\s+(?:do|da|de)\s+|o\s+|a\s+)?(.+)$/i.exec(
    norm,
  );
  if (winCtrlMatch && !norm.includes('tudo')) {
    const verb = winCtrlMatch[1];
    const targetWin = winCtrlMatch[2].trim();
    const acao = verb.startsWith('min')
      ? 'minimizar'
      : verb.startsWith('max')
        ? 'maximizar'
        : verb.startsWith('rest')
          ? 'restaurar'
          : 'focar';
    const res = await window.cortana.controlarJanela(targetWin, acao);
    return {
      reply: res.ok
        ? `Janela "${String(res.janela ?? targetWin)}" (${acao}) concluído.`
        : String(res.erro ?? `Não encontrei janela "${targetWin}".`),
      actionDone: Boolean(res.ok),
    };
  }

  if (/\b(extrai o texto|extrair texto|le o erro|ler erro|copia o texto da tela)\b/.test(norm)) {
    const res = await window.cortana.extrairTextoTela(undefined, true);
    if (res.ok && typeof res.texto === 'string') {
      return {
        reply: `Texto extraído da tela (copiado para Ctrl+C):\n${res.texto.slice(0, 500)}`,
        actionDone: true,
      };
    }
    return { reply: String(res.erro ?? 'Não consegui extrair o texto da tela.'), actionDone: false };
  }

  if (/\b(meus emails|ler emails|ultimos emails|caixa de entrada|checar gmail|ver gmail|quantos emails)\b/.test(norm)) {
    const res = await window.cortana.gmailListarEmails(undefined, 25);
    if (!res.ok) {
      return { reply: String(res.erro ?? 'Não consegui ler seus e-mails.'), actionDone: false };
    }
    const emails = Array.isArray(res.emails)
      ? (res.emails as Array<{ de?: string; assunto?: string }>)
      : [];
    const totalNaCaixa =
      typeof res.totalNaCaixa === 'number' ? res.totalNaCaixa : emails.length;
    const naoLidos = typeof res.naoLidos === 'number' ? res.naoLidos : undefined;
    if (emails.length === 0) {
      return { reply: 'Nenhum e-mail encontrado na caixa de entrada do Gmail.', actionDone: true };
    }
    const header =
      `Encontrei ${totalNaCaixa} e-mail(s) na caixa de entrada` +
      (naoLidos !== undefined ? ` (${naoLidos} não lido(s))` : '') +
      `:`;
    return {
      reply:
        `${header}\n` +
        emails
          .slice(0, 10)
          .map((e, i) => `${i + 1}. ${e.assunto ?? '(sem assunto)'} — ${e.de ?? ''}`)
          .join('\n'),
      actionDone: true,
    };
  }

  if (/\b(eventos do google agenda|proximos eventos|minha agenda google|compromissos do google)\b/.test(norm)) {
    const res = await window.cortana.agendaListarEventos(7, 6);
    if (!res.ok) {
      return { reply: String(res.erro ?? 'Não consegui consultar o Google Agenda.'), actionDone: false };
    }
    const eventos = Array.isArray(res.eventos)
      ? (res.eventos as Array<{ titulo?: string; inicio?: string }>)
      : [];
    if (eventos.length === 0) {
      return { reply: 'Nenhum compromisso encontrado nos próximos 7 dias.', actionDone: true };
    }
    return {
      reply: eventos
        .map((ev, i) => `${i + 1}. ${ev.titulo ?? 'Evento'} (${ev.inicio ?? ''})`)
        .join('\n'),
      actionDone: true,
    };
  }

  const removeCalMatch =
    /^(?:cortana\s+)?(?:remov(?:er|a)|apag(?:ar|ue)|exclu(?:ir|a)|delet(?:ar|e)|cancel(?:ar|e))\s+(?:o\s+|a\s+)?(?:evento|compromisso|reuniao)\s+["']?(.+?)["']?(?:\s+(?:do|na|da)\s+(?:google\s+)?agenda)?$/i.exec(
      norm,
    );
  if (removeCalMatch) {
    const targetTitle = removeCalMatch[1]
      .replace(/\s+(?:do|na|da)\s+(?:google\s+)?agenda$/i, '')
      .trim();
    const res = await window.cortana.agendaRemoverEvento({ tituloOuId: targetTitle });
    if (res.blockedBySafetyGate) {
      return {
        reply: `Confirme para remover: ${String(res.acaoPendente ?? targetTitle)}. Responda "sim" ou "não".`,
        actionDone: true,
      };
    }
    if (!res.ok) {
      return { reply: String(res.erro ?? 'Não consegui remover o evento.'), actionDone: false };
    }
    return {
      reply: `Evento removido do Google Agenda: ${String(res.titulo ?? targetTitle)}.`,
      actionDone: true,
    };
  }

  if (/\b(cria um meet|criar meet|criar reuniao meet|nova reuniao no meet|gera um meet)\b/.test(norm)) {
    const res = await window.cortana.meetCriarReuniao({ titulo: 'Reunião Google Meet' });
    if (!res.ok) {
      return { reply: String(res.erro ?? 'Não consegui criar a reunião do Meet.'), actionDone: false };
    }
    return {
      reply: `Reunião criada! Link (copiado para Ctrl+C): ${String(res.linkMeet ?? '')}`,
      actionDone: true,
    };
  }

  const inAppUiMatch = /^(?:no|na|em)\s+([a-z0-9çãõáéíóúâêô\s._-]{2,30}?)\s+((?:seleciona|selecionar|escolhe|escolher|clica|clicar|digita|digitar|escreve|escrever|manda|mandar|envia|enviar|fecha|fechar|preenche|preencher).+)$/i.exec(
    text,
  );
  if (inAppUiMatch) {
    const appName = inAppUiMatch[1].trim();
    const uiTask = inAppUiMatch[2].trim();
    const res = await window.cortana.operarPrograma(appName, uiTask);
    if (res.blockedBySafetyGate) {
      return {
        reply: `Confirme para continuar: ${String(res.acaoPendente ?? uiTask)}. Responda "sim" ou "não".`,
        actionDone: true,
      };
    }
    return {
      reply: res.ok
        ? String(res.resultado ?? `Executei "${uiTask}" em ${appName}.`)
        : String(res.erro ?? `Não consegui operar ${appName}.`),
      actionDone: Boolean(res.ok),
    };
  }

  if (/^(obrigado|obrigada|valeu|brigadao|show|perfeito|beleza|top)$/.test(norm)) {
    return {
      reply: 'Por nada! Se precisar abrir mais alguma solução, programa ou site, é só mandar aqui.',
      actionDone: true,
    };
  }

  if (/\b(ajuda|comandos|o que voce faz)\b/.test(norm)) {
    return {
      reply:
        'Sem IA eu continuo executando ações locais: "abre o chrome", "abre youtube", "pausa a música", "aumenta o volume", "muta o som", "lê o que eu copiei", "minimiza tudo", "abre a calculadora", "pesquisa previsão do tempo", "agenda", "anota ...", "abre downloads".',
      actionDone: true,
    };
  }

  // 1.5. Comandos instantaneos de sistema (midia, volume, clipboard, minimizar tudo)
  if (/^(?:pausa|pausar|toca|tocar|play|pause|retoma|continua)\s*(?:a\s+)?(?:musica|som|midia|video)?$/.test(norm)) {
    await window.cortana.controlarMidia('play_pause');
    return { reply: 'Feito! Alternei play/pause da mídia.', actionDone: true };
  }

  if (/\b(proxima musica|proxima faixa|pula musica|pular musica|avanca musica)\b/.test(norm)) {
    await window.cortana.controlarMidia('proxima');
    return { reply: 'Pulando para a próxima faixa.', actionDone: true };
  }

  if (/\b(musica anterior|faixa anterior|volta musica|voltar musica)\b/.test(norm)) {
    await window.cortana.controlarMidia('anterior');
    return { reply: 'Voltando para a faixa anterior.', actionDone: true };
  }

  if (/\b(aumenta|aumentar|sobe|subir)\s+(?:o\s+)?volume\b/.test(norm)) {
    await window.cortana.ajustarVolume('aumentar', 4);
    return { reply: 'Volume aumentado.', actionDone: true };
  }

  if (/\b(abaixa|abaixar|diminui|diminuir|reduz|reduzir)\s+(?:o\s+)?volume\b/.test(norm)) {
    await window.cortana.ajustarVolume('diminuir', 4);
    return { reply: 'Volume diminuído.', actionDone: true };
  }

  if (/\b(muta|mutar|silencia|silenciar|desmuta|desmutar|tira o som)\b/.test(norm)) {
    await window.cortana.ajustarVolume('mutar', 1);
    return { reply: 'Áudio alternado (mudo/ativo).', actionDone: true };
  }

  if (/\b(minimiza tudo|minimizar tudo|mostra a area de trabalho|mostrar area de trabalho)\b/.test(norm)) {
    await window.cortana.minimizarTudo();
    return { reply: 'Todas as janelas minimizadas.', actionDone: true };
  }

  if (/\b(le o que eu copiei|ler clipboard|area de transferencia|o que eu copiei)\b/.test(norm)) {
    const res = await window.cortana.lerClipboard();
    const txt = typeof res.texto === 'string' ? res.texto : '';
    return {
      reply: txt ? `Na área de transferência: "${txt.slice(0, 300)}"` : 'A área de transferência está vazia.',
      actionDone: true,
    };
  }

  const copyMatch = /^(?:copia|copiar)\s+(?:isso|isto|o texto)?\s*:?\s*(.+)$/i.exec(text);
  if (copyMatch && copyMatch[1].trim()) {
    await window.cortana.copiarClipboard(copyMatch[1].trim());
    return { reply: 'Texto copiado para a área de transferência.', actionDone: true };
  }

  if (/\b(le o texto selecionado|texto selecionado|copia selecionado)\b/.test(norm)) {
    const res = await window.cortana.lerTextoSelecionado();
    const txt = typeof res.texto === 'string' ? res.texto : '';
    return {
      reply: txt ? `Texto selecionado: "${txt.slice(0, 350)}"` : 'Nenhum texto selecionado encontrado.',
      actionDone: true,
    };
  }

  if (/\b(tira um print|tirar print|captura a tela|screenshot|print da tela)\b/.test(norm)) {
    const res = await window.cortana.tirarPrint(true, true);
    if (res.ok) {
      return {
        reply: `Print salvo na Área de Trabalho${res.caminho ? ` (${String(res.caminho)})` : ''} e copiado para o Ctrl+V!`,
        actionDone: true,
      };
    }
    return { reply: String(res.erro ?? 'Não consegui tirar o print.'), actionDone: true };
  }

  const modeMatch = /^(?:ativa|ativar|inicia|iniciar|liga|ligar)?\s*(?:o\s+)?modo\s+(.+)$/i.exec(norm);
  if (modeMatch && modeMatch[1].trim()) {
    const res = await window.cortana.activateWorkMode(modeMatch[1].trim());
    if (res.ok) {
      return { reply: `Modo "${String(res.modo)}" ativado!`, actionDone: true };
    }
    return { reply: String(res.erro ?? 'Modo não encontrado.'), actionDone: true };
  }

  // 2. Hora, data e calculo matematico simples
  if (/\b(que horas|horario|hora atual)\b/.test(norm)) {
    const clock = getBrasiliaClock();
    return {
      reply: `Agora são ${clock.timeHM} (horário oficial de Brasília).`,
      actionDone: true,
    };
  }

  if (/\b(que dia|data de hoje|qual a data)\b/.test(norm) && !norm.includes('agenda')) {
    const clock = getBrasiliaClock();
    return {
      reply: `Hoje é ${clock.weekday}, ${clock.dateBR} (horário de Brasília).`,
      actionDone: true,
    };
  }

  const mathMatch = /^(?:quanto\s+[eé]|calcula|calcular|resolve|resolver)?\s*([\d+\-*/().,\sx×÷]+)$/i.exec(
    text,
  );
  if (mathMatch) {
    const calculated = evaluateSafeMath(mathMatch[1]);
    if (calculated !== null) {
      const formatted = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 6 }).format(
        calculated,
      );
      return { reply: `O resultado é ${formatted}.`, actionDone: true };
    }
  }

  // 3. Painel, Memorias, Notas, Agenda, Skills e Rotinas
  if (/^(?:abre|abra|abrir)?\s*(?:o\s+)?painel$/.test(norm)) {
    window.cortana.openPanel();
    return { reply: 'Painel da Cortana aberto.', actionDone: true };
  }

  if (/^(?:minhas memorias|listar memorias|ver memorias|o que voce lembra)$/.test(norm)) {
    const items = await window.cortana.getMemories();
    if (items.length === 0) {
      return { reply: 'Ainda não há memórias salvas.', actionDone: true };
    }
    return {
      reply: `Suas memórias: ${items.map((m) => m.content).join('; ')}.`,
      actionDone: true,
    };
  }

  const searchMemMatch =
    /^(?:buscar|procurar|consultar|pesquisar)\s+(?:na\s+|no\s+)?(?:memoria|historico)(?:\s+(?:sobre|por))?\s+(.+)$/i.exec(
      text,
    );
  if (searchMemMatch) {
    const query = searchMemMatch[1].trim();
    const res = await window.cortana.searchMemory(query, 5);
    if (res.matches.length === 0) {
      return {
        reply: `Não encontrei nada sobre "${query}" nas ${res.totalHistoryItems} mensagens e ${res.totalMemories} memórias salvas.`,
        actionDone: true,
      };
    }
    const snippets = res.matches
      .map(
        (m) =>
          `[${m.brasiliaDateTime}] ${m.role === 'user' ? 'Você' : m.role === 'assistant' ? assistantName : 'Memória'}: ${m.text}`,
      )
      .join(' | ');
    return {
      reply: `Encontrei ${res.matches.length} registro(s): ${snippets}`,
      actionDone: true,
    };
  }

  const rememberMatch = /^(?:lembra|lembrar)\s+(?:que\s+)?(.+)/i.exec(text);
  if (rememberMatch) {
    await window.cortana.addMemory(rememberMatch[1].trim());
    return { reply: 'Guardado na sua memória.', actionDone: true };
  }

  if (/^(?:abre|abra|abrir)?\s*(?:a\s+)?pasta\s+(?:de\s+)?notas$/.test(norm)) {
    const res = await window.cortana.openNotesFolder();
    return {
      reply: res.ok ? 'Pasta de notas aberta.' : String(res.erro ?? 'Não consegui abrir a pasta de notas.'),
      actionDone: Boolean(res.ok),
    };
  }

  if (/^(?:listar notas|minhas notas|ver notas)$/.test(norm)) {
    const notes = await window.cortana.listNotes();
    if (notes.length === 0) {
      return { reply: 'Você ainda não tem notas salvas.', actionDone: true };
    }
    return {
      reply: `Notas disponíveis: ${notes.map((n) => n.title).join(', ')}.`,
      actionDone: true,
    };
  }

  const saveNoteMatch = /^(?:anota|anotar|salva nota|salvar nota)\s+([^:]+):\s*(.+)$/i.exec(text);
  if (saveNoteMatch) {
    const nome = saveNoteMatch[1].trim();
    const conteudo = saveNoteMatch[2].trim();
    await window.cortana.saveNote(nome, conteudo, 'anexar');
    return { reply: `Anotado em ${nome}.`, actionDone: true };
  }

  if (/^(?:anota|anotar)\s+(.+)/i.test(lower)) {
    const content = text.replace(/^(?:anota|anotar)\s+/i, '').trim();
    await window.cortana.saveNote('agenda', content, 'anexar');
    return { reply: 'Anotado na sua nota agenda.', actionDone: true };
  }

  const readNoteMatch = /^(?:l[eê]|ler|mostra|mostrar|abre|abra|abrir)\s+(?:a\s+)?nota\s+(.+)$/i.exec(
    text,
  );
  if (readNoteMatch) {
    const noteName = readNoteMatch[1].trim();
    const res = await window.cortana.readNote(noteName);
    if (res.ok && typeof res.conteudo === 'string') {
      return { reply: `Nota ${noteName}: ${res.conteudo.trim()}`, actionDone: true };
    }
    return { reply: String(res.erro ?? `Nota "${noteName}" não encontrada.`), actionDone: false };
  }

  if (/\b(agenda|compromissos)\b/.test(norm)) {
    const res = await window.cortana.readNote('agenda');
    if (res.ok && typeof res.conteudo === 'string') {
      const lines = res.conteudo
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#'));
      if (lines.length === 0) {
        return { reply: 'Sua nota de agenda está vazia no momento.', actionDone: true };
      }
      return {
        reply: `Seus compromissos na agenda: ${lines.join('; ')}.`,
        actionDone: true,
      };
    }
    return { reply: 'Ainda não há compromissos na nota agenda.', actionDone: true };
  }

  if (/^(?:abre|abra|abrir)?\s*(?:a\s+)?pasta\s+(?:de\s+)?skills$/.test(norm)) {
    const res = await window.cortana.openSkillsFolder();
    return {
      reply: res.ok ? 'Pasta de skills aberta.' : String(res.erro ?? 'Não consegui abrir a pasta de skills.'),
      actionDone: Boolean(res.ok),
    };
  }

  if (/^(?:listar skills|minhas skills|ver skills)$/.test(norm)) {
    const skills = await window.cortana.listSkills();
    if (skills.length === 0) {
      return { reply: 'Nenhuma skill encontrada.', actionDone: true };
    }
    return {
      reply: `Skills disponíveis: ${skills.map((s) => s.title).join(', ')}.`,
      actionDone: true,
    };
  }

  const readSkillMatch = /^(?:l[eê]|ler|mostra|mostrar|abre|abra|abrir)\s+(?:a\s+)?skill\s+(.+)$/i.exec(
    text,
  );
  if (readSkillMatch) {
    const skillName = readSkillMatch[1].trim();
    const res = await window.cortana.readSkill(skillName);
    if (res.ok && typeof res.conteudo === 'string') {
      return { reply: `Skill ${skillName}: ${res.conteudo.trim()}`, actionDone: true };
    }
    return { reply: String(res.erro ?? `Skill "${skillName}" não encontrada.`), actionDone: false };
  }

  if (/^(?:listar rotinas|minhas rotinas|ver rotinas)$/.test(norm)) {
    const routines = await window.cortana.listRoutines();
    if (routines.length === 0) {
      return { reply: 'Você não tem rotinas agendadas.', actionDone: true };
    }
    const summary = routines
      .map((r) => `${r.title} (${r.time}, ${r.enabled ? 'ativa' : 'pausada'})`)
      .join('; ');
    return { reply: `Rotinas: ${summary}.`, actionDone: true };
  }

  const toggleRoutineMatch = /^(pausar|desativar|ativar|retomar)\s+(?:a\s+)?rotina\s+(.+)$/i.exec(
    text,
  );
  if (toggleRoutineMatch) {
    const enable = /^(ativar|retomar)$/i.test(toggleRoutineMatch[1]);
    const identifier = toggleRoutineMatch[2].trim();
    const res = await window.cortana.toggleRoutine(identifier, enable);
    if (res.ok) {
      return {
        reply: `Rotina "${identifier}" ${enable ? 'ativada' : 'pausada'}.`,
        actionDone: true,
      };
    }
    return { reply: String(res.erro ?? `Não encontrei a rotina "${identifier}".`), actionDone: false };
  }

  // 4. Salvar arquivo na Area de Trabalho e Claude Code
  const desktopFileMatch =
    /^(?:salva|salvar)\s+(?:na\s+[aá]rea de trabalho|no\s+desktop)\s+([^:]+):\s*(.+)$/i.exec(text);
  if (desktopFileMatch) {
    const nomeArquivo = desktopFileMatch[1].trim();
    const conteudo = desktopFileMatch[2].trim();
    const res = await window.cortana.salvarArquivoDesktop(nomeArquivo, conteudo);
    if (res.ok) {
      return {
        reply: `Arquivo ${String(res.nomeArquivo)} salvo na Área de Trabalho.`,
        actionDone: true,
      };
    }
    return { reply: String(res.erro ?? 'Não consegui salvar o arquivo.'), actionDone: false };
  }

  if (/^(?:status\s+(?:do\s+)?claude(?:\s+code)?|claude(?:\s+code)?\s+status)$/.test(norm)) {
    const st = await window.cortana.getClaudeCodeStatus();
    if (st.ativo) {
      return {
        reply: `Claude Code ativo no projeto "${st.projeto}" (${st.ultimoPasso ?? 'em andamento'}).`,
        actionDone: true,
      };
    }
    return { reply: 'O Claude Code não está executando nenhuma tarefa no momento.', actionDone: true };
  }

  const claudeMatch =
    /^(?:claude code|pede pro claude(?: code)?|cria(?:r)?(?:\s+um)?\s+site)\s+(.+)/i.exec(text);
  if (claudeMatch) {
    const pedido = claudeMatch[1].trim();
    const slug =
      pedido
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 28) || 'site-cortana';
    const res = await window.cortana.startClaudeCode(slug, pedido);
    if (res.ok) {
      return {
        reply: `Claude Code iniciado em segundo plano no projeto ${String(res.projeto)}.`,
        actionDone: true,
      };
    }
    return { reply: String(res.erro ?? 'Não consegui iniciar o Claude Code.'), actionDone: false };
  }

  // 5. Pesquisas na web
  const youtubeSearchMatch =
    /^(?:pesquisa|pesquisar|busca|buscar|procura|procurar)\s+(?:por\s+)?(.+?)\s+no\s+youtube$/i.exec(
      text,
    );
  if (youtubeSearchMatch) {
    const query = youtubeSearchMatch[1].trim();
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    const res = await window.cortana.abrirNoNavegadorPadrao(url);
    return {
      reply: res.ok
        ? `Abri a pesquisa "${query}" no YouTube.`
        : String(res.erro ?? 'Não consegui abrir a pesquisa no YouTube.'),
      actionDone: Boolean(res.ok),
    };
  }

  const googleSearchMatch =
    /^(?:pesquisa|pesquisar|busca|buscar|procura|procurar)\s+(?:por\s+|sobre\s+)?(.+?)(?:\s+no\s+google)?$/i.exec(
      text,
    );
  if (googleSearchMatch) {
    const query = googleSearchMatch[1].trim();
    const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
    const res = await window.cortana.abrirNoNavegadorPadrao(url);
    return {
      reply: res.ok
        ? `Abri a pesquisa "${query}" no Google.`
        : String(res.erro ?? 'Não consegui abrir a pesquisa no Google.'),
      actionDone: Boolean(res.ok),
    };
  }

  // 6. Chrome da Cortana
  if (/^(?:abre|abra|abrir)?\s*(?:o\s+)?chrome\s+da\s+cortana$/.test(norm)) {
    const res = await window.cortana.openCortanaChrome();
    return {
      reply: res.ok ? 'Chrome da Cortana aberto.' : String(res.erro ?? 'Falha ao abrir Chrome da Cortana.'),
      actionDone: Boolean(res.ok),
    };
  }

  const cortanaChromeSiteMatch =
    /^(?:abre|abra|abrir)\s+(.+?)\s+no\s+chrome\s+da\s+cortana$/i.exec(text) ??
    /^chrome\s+(.+)$/i.exec(text);
  if (cortanaChromeSiteMatch) {
    const rawTarget = cortanaChromeSiteMatch[1].trim();
    const siteUrl = resolveSiteUrl(rawTarget);
    if (siteUrl) {
      const res = await window.cortana.chromeAbrir(siteUrl);
      return {
        reply: res.ok ? `Abri ${siteUrl} no Chrome da Cortana.` : String(res.erro ?? 'Falha ao abrir site.'),
        actionDone: Boolean(res.ok),
      };
    }
  }

  // 7. Abrir site em navegador especifico
  const siteInBrowserMatch =
    /^(?:abre|abra|abrir|acessa|acessar|entra(?:\s+no|\s+na)?|vai\s+para|ir\s+para)\s+(.+?)\s+no\s+(google chrome|chrome|microsoft edge|edge|mozilla firefox|firefox|mozilla|brave browser|brave|opera gx|opera|navegador(?:\s+padr[aã]o)?)$/i.exec(
      text,
    );
  if (siteInBrowserMatch) {
    const rawSite = siteInBrowserMatch[1].trim();
    const browser = siteInBrowserMatch[2].trim();
    const siteUrl = resolveSiteUrl(rawSite);
    const finalUrl =
      siteUrl ?? `https://www.google.com/search?q=${encodeURIComponent(stripArticleAndNounPrefix(rawSite, ['site']))}`;
    const res = await window.cortana.abrirNoNavegadorPadrao(finalUrl, browser);
    return {
      reply: res.ok
        ? siteUrl
          ? `Abri ${siteUrl} no ${browser}.`
          : `Pesquisei "${rawSite}" no ${browser}.`
        : String(res.erro ?? `Não consegui abrir no ${browser}.`),
      actionDone: Boolean(res.ok),
    };
  }

  // 8. Abrir pasta conhecida ou caminho de pasta
  const knownFolderMatch =
    /^(?:abre|abra|abrir)\s+(?:a\s+pasta\s+)?(downloads|transfer[eê]ncias|[aá]rea de trabalho|desktop|documentos|imagens|fotos|m[uú]sicas|v[ií]deos|usu[aá]rio|home)$/i.exec(
      text,
    );
  if (knownFolderMatch) {
    const folder = knownFolderMatch[1].trim();
    const res = await window.cortana.abrirPasta(folder);
    return {
      reply: res.ok ? `Abri a pasta ${folder}.` : String(res.erro ?? 'Não consegui abrir a pasta.'),
      actionDone: Boolean(res.ok),
    };
  }

  const diskFolderMatch = /^(?:abre|abra|abrir)\s+(?:a\s+pasta\s+)?([a-zA-Z]:\\.+)$/i.exec(text);
  if (
    diskFolderMatch &&
    !/\.(sln|slnx|code-workspace|exe|lnk)$/i.test(diskFolderMatch[1].trim())
  ) {
    const folder = diskFolderMatch[1].trim();
    const res = await window.cortana.abrirPasta(folder);
    return {
      reply: res.ok ? `Abri a pasta ${folder}.` : String(res.erro ?? 'Não consegui abrir a pasta.'),
      actionDone: Boolean(res.ok),
    };
  }

  // 9. Abrir solucao ou projeto
  const solutionMatch =
    /^(?:abre|abra|abrir|carrega|carregar|inicia|iniciar)\s+(?:a\s+|o\s+)?(?:solu[çc][ãa]o|projeto|reposit[óo]rio|workspace)\s+(.+)$/i.exec(
      text,
    ) ??
    /^(?:abre|abra|abrir|carrega|carregar)\s+(.+\.(?:sln|slnx|code-workspace))$/i.exec(text);
  if (solutionMatch) {
    const alvo = stripArticleAndNounPrefix(solutionMatch[1]);
    const res = await window.cortana.abrirSolucao(alvo);
    if (res.ok) {
      return {
        reply: `Abri ${String(res.nome ?? alvo)} (${String(res.caminho ?? 'sucesso')}).`,
        actionDone: true,
      };
    }
    return {
      reply: String(res.erro ?? `Não encontrei a solução ou projeto "${alvo}".`),
      actionDone: false,
    };
  }

  // 10. Abrir site (URL, localhost ou site conhecido)
  const openVerbMatch =
    /^(?:abre|abra|abrir|acessa|acessar|entra(?:\s+no|\s+na)?|vai\s+para|ir\s+para|inicia|iniciar|executa|executar|roda|rodar|lan[çc]a|lan[çc]ar)\s+(.+)$/i.exec(
      text,
    );
  const rawActionTarget = openVerbMatch ? openVerbMatch[1].trim() : text;
  const resolvedSite = resolveSiteUrl(rawActionTarget);
  if (resolvedSite) {
    const res = await window.cortana.abrirNoNavegadorPadrao(resolvedSite);
    return {
      reply: res.ok ? `Abri ${resolvedSite} no navegador.` : String(res.erro ?? 'Falha ao abrir o site.'),
      actionDone: Boolean(res.ok),
    };
  }

  if (openVerbMatch && /\bsite\b/i.test(rawActionTarget)) {
    const siteQuery = stripArticleAndNounPrefix(rawActionTarget, ['site', 'p[aá]gina', 'portal']);
    const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(siteQuery)}`;
    const res = await window.cortana.abrirNoNavegadorPadrao(searchUrl);
    return {
      reply: res.ok
        ? `Não tinha o endereço direto de "${siteQuery}", então abri a busca no Google.`
        : String(res.erro ?? 'Não consegui abrir o navegador.'),
      actionDone: Boolean(res.ok),
    };
  }

  // 11. Abrir navegador ou programa
  if (openVerbMatch) {
    const normRaw = normalizeText(rawActionTarget);
    const appTarget =
      normRaw === 'o navegador padrao' || normRaw === 'navegador padrao'
        ? 'navegador padrao'
        : stripArticleAndNounPrefix(rawActionTarget, [
            'programa',
            'aplicativo',
            'app',
            'navegador',
            'browser',
          ]);
    const res = await window.cortana.abrirPrograma(appTarget);
    if (res.ok) {
      return {
        reply: `Abri ${appTarget}.`,
        actionDone: true,
      };
    }
    return {
      reply: String(res.erro ?? `Não encontrei "${appTarget}" para abrir.`),
      actionDone: false,
    };
  }

  // 11.5. Interacao direta na tela atual se pedir clique/selecao/digitacao sem nome de app
  if (UI_INTERACTION_RE.test(norm)) {
    const res = await window.cortana.operarPrograma(undefined, text);
    if (res.blockedBySafetyGate) {
      return {
        reply: `Confirme para continuar: ${String(res.acaoPendente ?? text)}. Responda "sim" ou "não".`,
        actionDone: true,
      };
    }
    return {
      reply: res.ok
        ? String(res.resultado ?? 'Ação concluída na tela.')
        : String(res.erro ?? 'Não consegui executar a interação na tela.'),
      actionDone: Boolean(res.ok),
    };
  }

  // 12. Fallback amigavel em texto
  return {
    reply:
      'Não consegui interpretar localmente sem IA. Tente comandos como "abre o chrome e seleciona o perfil ...", "abre o spotify e pausa a música", "ativa modo foco", "tira um print" ou "lê o texto selecionado".',
    actionDone: false,
  };
}

export async function executeChainedLocalCommand(
  rawText: string,
  assistantName = 'Cortana',
  userName = '',
): Promise<{ reply: string; actionDone: boolean }> {
  const steps = splitChainedCommands(rawText);
  if (steps.length <= 1) {
    return executeLocalCommand(rawText, assistantName, userName);
  }

  // Caso clássico: "abre o chrome e seleciona o perfil X (e ...)"
  const firstApp = extractOpenAppName(steps[0]);
  const restText = steps.slice(1).join(' e depois ');
  if (firstApp && UI_INTERACTION_RE.test(normalizeText(restText))) {
    const res = await window.cortana.operarPrograma(firstApp, restText);
    if (res.blockedBySafetyGate) {
      return {
        reply: `Confirme para continuar em ${firstApp}: ${String(res.acaoPendente ?? restText)}. Responda "sim" ou "não".`,
        actionDone: true,
      };
    }
    return {
      reply: res.ok
        ? String(res.resultado ?? `Abri/foquei ${firstApp} e executei: ${restText}.`)
        : String(res.erro ?? `Falha ao operar ${firstApp}.`),
      actionDone: Boolean(res.ok),
    };
  }

  const summaries: string[] = [];
  let anyDone = false;
  for (let i = 0; i < steps.length; i += 1) {
    const stepRes = await executeLocalCommand(steps[i], assistantName, userName);
    if (stepRes.actionDone) anyDone = true;
    summaries.push(`${i + 1}. ${stepRes.reply}`);
  }

  return {
    reply: summaries.join('\n'),
    actionDone: anyDone,
  };
}

export async function executeTextModeCommand(
  rawText: string,
  history: Array<{ role: 'user' | 'assistant'; text: string }>,
  assistantName = 'Cortana',
  userName = '',
): Promise<{ reply: string; actionDone: boolean; usedAi: boolean }> {
  const original = rawText.trim();
  if (!original) {
    return {
      reply: 'Digite uma mensagem ou comando para eu executar por aqui.',
      actionDone: false,
      usedAi: false,
    };
  }

  const steps = splitChainedCommands(original);
  const normSingle = normalizeText(stripConversationalFillers(original));

  // Comandos determinísticos simples rodam localmente em 0ms sem gastar cota
  if (steps.length <= 1 && isTrivialFastCommand(normSingle)) {
    const local = await executeLocalCommand(original, assistantName, userName);
    return { ...local, usedAi: false };
  }

  // Para comandos encadeados, perguntas ou ações complexas, tenta primeiro o Agente IA de Texto
  if (window.cortana?.runTextAgent) {
    try {
      const aiRes = await window.cortana.runTextAgent(original, history);
      if (aiRes.ok && aiRes.reply) {
        return { reply: aiRes.reply, actionDone: true, usedAi: true };
      }
      if (!aiRes.fallbackToLocal && aiRes.erro) {
        return { reply: aiRes.erro, actionDone: false, usedAi: true };
      }
    } catch {
      // Cai para motor encadeado local abaixo
    }
  }

  const chained = await executeChainedLocalCommand(original, assistantName, userName);
  return { ...chained, usedAi: false };
}
