import fs from 'node:fs';
import { execFile } from 'node:child_process';
import {
  chromeAbrir,
  chromeClicar,
  chromeEscrever,
  chromeLer,
  closeCortanaChrome,
} from './chromeService';
import {
  cancelPendingConfirmation,
  evaluateUserVoiceTranscript,
  executePendingConfirmation,
  requireConfirmation,
} from './safetyGate';
import { abrirPrograma, listPidsByProcessName, salvarArquivoDesktop } from './systemService';

function closeSpecificPids(pids: number[]): Promise<void> {
  return Promise.all(
    pids.map(
      (pid) =>
        new Promise<void>((resolve) => {
          execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () =>
            resolve(),
          );
        }),
    ),
  ).then(() => {});
}

export async function runCortanaSelfTest(): Promise<void> {
  const report: Record<string, unknown> = {};
  const notepadPidsBefore = new Set(await listPidsByProcessName('notepad'));
  let createdDesktopFile: string | null = null;
  let newNotepadPids: number[] = [];

  try {
    // 1. Abrir pagina real no Chrome da Cortana
    const openRes = await chromeAbrir('https://www.wikipedia.org');
    const elements = (openRes.elementos as Array<{
      numero: number;
      tipo: string;
      texto: string;
      placeholder?: string;
      href?: string;
    }>) ?? [];

    report.chromeAbrir = {
      ok: openRes.ok,
      url: openRes.url,
      titulo: openRes.titulo,
      totalElementos: elements.length,
    };

    // 2. Ler a pagina
    const readRes = await chromeLer();
    const readElements = (readRes.elementos as Array<{
      numero: number;
      tipo: string;
      texto: string;
      placeholder?: string;
      href?: string;
    }>) ?? [];
    report.chromeLer = {
      ok: readRes.ok,
      tamanhoTexto: String(readRes.textoPagina ?? '').length,
      totalElementos: readElements.length,
    };

    // 3. Escrever num campo pelo numero
    const searchField = readElements.find(
      (el) => el.tipo === 'search' || el.tipo === 'text' || el.tipo === 'textarea',
    );
    if (searchField) {
      const writeRes = await chromeEscrever(searchField.numero, 'Inteligência artificial', false);
      report.chromeEscrever = {
        ok: writeRes.ok,
        campoNumero: searchField.numero,
      };
    } else {
      report.chromeEscrever = { ok: false, erro: 'Campo de busca não encontrado' };
    }

    // 4. Clicar num link pelo numero
    const readAfterWrite = await chromeLer();
    const afterElements = (readAfterWrite.elementos as Array<{
      numero: number;
      tipo: string;
      texto: string;
      href?: string;
      sensivel?: boolean;
    }>) ?? [];
    const linkEl = afterElements.find(
      (el) => el.tipo === 'a' && el.href && !el.sensivel && el.texto.length > 0,
    );
    if (linkEl) {
      const clickRes = await chromeClicar(linkEl.numero);
      report.chromeClicar = {
        ok: clickRes.ok,
        clicadoNumero: linkEl.numero,
        clicadoTexto: linkEl.texto,
        novaUrl: clickRes.url,
      };
    } else {
      report.chromeClicar = { ok: false, erro: 'Link seguro não encontrado' };
    }

    // 5. Verificar freio de seguranca no codigo
    requireConfirmation('Enviar formulário de teste', async () => ({ ok: true, executado: true }));
    const blockedBeforeYes = await executePendingConfirmation();
    const evalUncertain = evaluateUserVoiceTranscript('talvez depois');
    const blockedOnUncertain = await executePendingConfirmation();
    const evalYes = evaluateUserVoiceTranscript('sim, pode enviar');
    const executedAfterYes = await executePendingConfirmation();
    cancelPendingConfirmation();

    report.freioSeguranca = {
      bloqueouSemSim: blockedBeforeYes.blockedBySafetyGate === true,
      incertezaDetectada: evalUncertain === 'uncertain',
      bloqueouNaIncerteza: blockedOnUncertain.blockedBySafetyGate === true,
      simClaroDetectado: evalYes === 'approved',
      executouAposSim: executedAfterYes.ok === true && executedAfterYes.executado === true,
    };

    // 6. Abrir Bloco de Notas (sem rodar operador de mouse!)
    const notepadRes = await abrirPrograma('bloco de notas');
    await new Promise((r) => setTimeout(r, 800));
    const notepadPidsAfter = await listPidsByProcessName('notepad');
    newNotepadPids = notepadPidsAfter.filter((id) => !notepadPidsBefore.has(id));
    if (typeof notepadRes.pid === 'number' && !notepadPidsBefore.has(notepadRes.pid)) {
      if (!newNotepadPids.includes(notepadRes.pid)) {
        newNotepadPids.push(notepadRes.pid);
      }
    }
    report.blocoDeNotas = {
      ok: notepadRes.ok,
      movidoParaTelaPrincipal: notepadRes.movidoParaTelaPrincipal,
      pidsAbertosNoTeste: newNotepadPids,
    };

    // 7. Salvar arquivo de teste na Area de Trabalho e conferir
    const saveRes = await salvarArquivoDesktop(
      'cortana-teste-verificacao.txt',
      'Teste automatizado da Cortana - tudo funcionando.',
    );
    createdDesktopFile = typeof saveRes.caminho === 'string' ? saveRes.caminho : null;
    const existsOnDisk = Boolean(createdDesktopFile && fs.existsSync(createdDesktopFile));
    const diskContent =
      existsOnDisk && createdDesktopFile ? fs.readFileSync(createdDesktopFile, 'utf-8') : '';

    report.salvarArquivoDesktop = {
      ok: saveRes.ok === true && existsOnDisk,
      caminho: createdDesktopFile,
      conteudoConferido: diskContent.includes('Cortana'),
    };
  } catch (err) {
    report.erroGeral = err instanceof Error ? err.message : String(err);
  } finally {
    // Fechar tudo que foi aberto no teste e apagar arquivo de teste
    await closeCortanaChrome().catch(() => {});
    if (newNotepadPids.length > 0) {
      await closeSpecificPids(newNotepadPids);
    }
    if (createdDesktopFile && fs.existsSync(createdDesktopFile)) {
      fs.unlinkSync(createdDesktopFile);
    }
    report.limpeza = {
      chromeCortanaFechado: true,
      notepadPidsEncerrados: newNotepadPids,
      arquivoTesteApagado: createdDesktopFile ? !fs.existsSync(createdDesktopFile) : true,
    };
  }

  console.log(`[cortana-self-test] ${JSON.stringify(report)}`);
}
