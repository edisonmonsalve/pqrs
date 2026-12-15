import {
  DEFAULT_CLASSIFICATION_PARAMS,
  type ClassificationParams,
  type StoredMailFields,
} from '@pqr/shared';

// Clasificación automática conservadora (RF-07): solo se sugiere cliente y/o
// tipo de PQR cuando hay señales explícitas y sin ambigüedad; en cualquier
// otro caso el campo queda nulo y el caso espera clasificación manual. Los
// parámetros (marcas, léxico, pesos y umbrales) son editables desde la
// interfaz (ADR-019) y llegan por `params`; sin parámetros se usan los
// valores por defecto calibrados contra el corpus histórico local:
// - El formulario de Acuacar (tabla etiquetada, RF-03) y el dominio
//   acuacar.com son señales fuertes de cliente; «surtigas» casi no aparece
//   en el corpus, así que sus reglas quedan simétricas pero sin datos reales.
// - «solicitud»/«información» quedan fuera del léxico por defecto: son
//   boilerplate del formulario y clasificarían todo como petición.

export interface ClassificationSuggestionInput {
  subject: string;
  bodyText: string | null;
  html: string | null;
  fromEmail: string;
  mailboxEmail: string | null;
  mailFields: StoredMailFields | null;
}

export interface ClassificationSuggestion {
  clientCode: string | null;
  pqrTypeCode: string | null;
  signals: string[];
}

function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function stripTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&');
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) return count;
    count += 1;
    from = at + needle.length;
  }
}

function suggestClient(
  input: ClassificationSuggestionInput,
  params: ClassificationParams,
  subjectNorm: string,
  bodyNorm: string,
  signals: string[],
): string | null {
  const scores = new Map<string, number>();
  const domain = input.fromEmail.split('@')[1]?.toLowerCase() ?? '';
  const mailbox = (input.mailboxEmail ?? '').toLowerCase();

  for (const rule of params.brands) {
    let score = 0;
    const brand = normalize(rule.brand);

    if (
      params.weights.domain > 0 &&
      rule.domains.some((candidate) => domain === candidate || domain.endsWith(`.${candidate}`))
    ) {
      score += params.weights.domain;
      signals.push(`dominio-remitente:${domain}`);
    }
    if (params.weights.mailbox > 0 && mailbox.includes(brand)) {
      score += params.weights.mailbox;
      signals.push(`buzon:${brand}`);
    }

    const subjectHits = countOccurrences(subjectNorm, brand);
    const bodyHits = countOccurrences(bodyNorm, brand);
    const brandScore = Math.min(params.weights.mentionCap, subjectHits * 2 + bodyHits);
    if (brandScore > 0) {
      score += brandScore;
      signals.push(`marca:${brand}x${subjectHits + bodyHits}`);
    }

    scores.set(rule.code, (scores.get(rule.code) ?? 0) + score);
  }

  // El formulario etiquetado detectado (RF-03) es el de Acuacar.
  if (params.formSignalEnabled && params.weights.form > 0 && input.mailFields?.poliza) {
    scores.set('ACU', (scores.get('ACU') ?? 0) + params.weights.form);
    signals.push('formulario:poliza');
  }

  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]);
  const [top, second] = ranked;
  if (!top || top[1] < params.clientMinScore) return null;
  if (second && top[1] <= second[1]) return null;
  return top[0]!;
}

function suggestType(
  params: ClassificationParams,
  subjectNorm: string,
  bodyNorm: string,
  signals: string[],
): string | null {
  const scores = new Map<string, number>();

  for (const rule of params.types) {
    let score = 0;
    for (const word of rule.strong) {
      const normalizedWord = normalize(word);
      if (!normalizedWord) continue;
      if (subjectNorm.includes(normalizedWord)) {
        score += 3;
        signals.push(`tipo:${rule.code}(fuerte:${normalizedWord} en asunto)`);
      } else if (bodyNorm.includes(normalizedWord)) {
        score += 3;
        signals.push(`tipo:${rule.code}(fuerte:${normalizedWord} en cuerpo)`);
      }
    }
    for (const word of rule.medium) {
      const normalizedWord = normalize(word);
      if (!normalizedWord) continue;
      if (subjectNorm.includes(normalizedWord)) {
        score += 2;
        signals.push(`tipo:${rule.code}(media:${normalizedWord} en asunto)`);
      } else if (bodyNorm.includes(normalizedWord)) {
        score += 1;
        signals.push(`tipo:${rule.code}(media:${normalizedWord} en cuerpo)`);
      }
    }
    scores.set(rule.code, (scores.get(rule.code) ?? 0) + score);
  }

  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]);
  const [top, second] = ranked;
  if (!top || top[1] < params.typeMinScore) return null;
  if (second && top[1] <= second[1]) return null;
  return top[0]!;
}

export function suggestClassification(
  input: ClassificationSuggestionInput,
  params: ClassificationParams = DEFAULT_CLASSIFICATION_PARAMS,
): ClassificationSuggestion {
  const subjectNorm = normalize(input.subject);
  const bodyNorm = normalize(`${input.bodyText ?? ''}\n${input.html ? stripTags(input.html) : ''}`);

  const signals: string[] = [];
  const clientCode = suggestClient(input, params, subjectNorm, bodyNorm, signals);
  const pqrTypeCode = suggestType(params, subjectNorm, bodyNorm, signals);

  return { clientCode, pqrTypeCode, signals };
}
