export function translateCortanaError(
  err: unknown,
  closeCode?: number,
  modelName = 'Live API',
): string {
  if (typeof err === 'string' && err.trim().length > 0 && isLikelyPortugueseMessage(err)) {
    return err;
  }

  const name =
    typeof err === 'object' && err !== null && 'name' in err
      ? String((err as { name?: unknown }).name)
      : '';
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Permissão de microfone negada. Libere o microfone no Windows para conversar com a Cortana.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Nenhum microfone foi encontrado neste computador.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Não consegui acessar o microfone. Ele pode estar em uso por outro programa.';
  }
  if (raw === 'MICROPHONE_UNSUPPORTED') {
    return 'A captura de áudio não está disponível neste ambiente.';
  }

  if (
    closeCode === 4029 ||
    lower.includes('quota') ||
    lower.includes('billing') ||
    lower.includes('credit') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    return 'Sua conta Gemini está sem crédito ou atingiu o limite de uso. Verifique o faturamento da sua chave.';
  }

  if (
    closeCode === 4001 ||
    closeCode === 4003 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('unauthenticated') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthorized') ||
    lower.includes('forbidden')
  ) {
    return 'A chave do Gemini foi recusada. Confira sua chave em Ajustes ou no arquivo .env.';
  }

  if (
    closeCode === 1008 ||
    lower.includes('not_found') ||
    lower.includes('not found') ||
    lower.includes('not supported') ||
    lower.includes('no longer available') ||
    (lower.includes('model') && lower.includes('not'))
  ) {
    return `O modelo ${modelName} foi recusado ou não está disponível para esta chave.`;
  }

  if (
    closeCode === 1006 ||
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('websocket') ||
    lower.includes('connection') ||
    lower.includes('offline')
  ) {
    return 'A conexão com o Gemini caiu ou não pôde ser aberta. Verifique sua internet.';
  }

  return 'Ocorreu um problema na conversa com a Cortana. Tente ligar novamente.';
}

function isLikelyPortugueseMessage(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes('chave') ||
    lower.includes('microfone') ||
    lower.includes('conexão') ||
    lower.includes('crédito') ||
    lower.includes('modelo') ||
    lower.includes('faturamento') ||
    lower.includes('internet') ||
    lower.includes('cortana')
  );
}
