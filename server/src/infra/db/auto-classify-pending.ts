import { randomUUID } from 'node:crypto';
import { createContainer } from '../../container.js';
import { closeDb } from './client.js';

// Backfill de clasificación automática (RF-07) para casos pendientes
// históricos. Por defecto es dry-run: solo reporta cuántos casos tienen
// sugerencia completa. Con --apply aplica `classifyAutomatically` (actor de
// sistema, classificationOrigin AUTO) únicamente cuando cliente y tipo
// fueron sugeridos sin ambigüedad; el resto queda pendiente con sugerencia
// visible en el detalle. Sin datos personales en el log: solo conteos.

const apply = process.argv.includes('--apply');

try {
  const { caseService } = createContainer();

  // 1) Recolectar los IDs pendientes sin mutar (la paginación cambiaría al aplicar).
  const pendingIds: string[] = [];
  for (let page = 1; ; page += 1) {
    const result = await caseService.list({
      page,
      pageSize: 100,
      classificationStatus: 'PENDING',
    });
    pendingIds.push(...result.items.map((item) => item.id));
    if (page >= Math.max(1, Math.ceil(result.total / 100))) break;
  }

  // 2) Detalle de cada caso (sugerencia del servidor) en orden de recepción,
  //    para que los radicados asignados sigan el orden cronológico.
  const details = [];
  for (const id of pendingIds) {
    const detail = await caseService.detail(id);
    details.push(detail);
  }
  details.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));

  const completePairs = new Map<string, number>();
  let onlyClient = 0;
  let onlyType = 0;
  let none = 0;
  let applied = 0;
  let notApplied = 0;

  for (const detail of details) {
    const suggestion = detail.classificationSuggestion;
    const { clientCode, pqrTypeCode } = suggestion;

    if (clientCode && pqrTypeCode) {
      const pair = `${clientCode}/${pqrTypeCode}`;
      completePairs.set(pair, (completePairs.get(pair) ?? 0) + 1);

      if (apply) {
        const ok = await caseService.classifyAutomatically(
          detail.id,
          { clientCode, pqrTypeCode, signals: suggestion.signals },
          {
            requestId: `auto-classify-backfill-${randomUUID()}`,
            userAgent: 'pqr-auto-classify-backfill',
            ip: null,
          },
        );
        if (ok) applied += 1;
        else notApplied += 1;
      }
    } else if (clientCode) {
      onlyClient += 1;
    } else if (pqrTypeCode) {
      onlyType += 1;
    } else {
      none += 1;
    }
  }

  const completeTotal = [...completePairs.values()].reduce((sum, n) => sum + n, 0);
  console.log(
    `Modo: ${apply ? 'APLICAR (--apply)' : 'dry-run (sin cambios; usa --apply para escribir)'}`,
  );
  console.log(
    `Pendientes revisados: ${details.length}; sugerencia completa: ${completeTotal}; ` +
      `solo cliente: ${onlyClient}; solo tipo: ${onlyType}; sin señal: ${none}.`,
  );
  console.log(`Distribución completa: ${JSON.stringify(Object.fromEntries(completePairs))}`);
  if (apply) {
    console.log(`Clasificados automáticamente: ${applied}; no aplicados: ${notApplied}.`);
  }
} catch (error) {
  console.error('No fue posible ejecutar la clasificación automática histórica', error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
