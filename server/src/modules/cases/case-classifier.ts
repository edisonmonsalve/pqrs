import type { StoredMailFields } from '@pqr/shared';

// Clasificación automática conservadora (RF-07): solo se sugiere cliente y/o
// tipo de PQR cuando hay señales explícitas y sin ambigüedad; en cualquier
// otro caso el campo queda nulo y el caso espera clasificación manual. Las
// reglas se calibraron contra el corpus histórico local (411 correos):
// - El formulario de Acuacar (tabla etiquetada, RF-03) y el dominio
//   acuacar.com son señales fuertes de cliente; «surtigas» casi no aparece
//   en el corpus, así que sus reglas quedan simétricas pero sin datos reales.
// - «solicitud»/«información» se excluyen a propósito: son boilerplate del
//   formulario y clasificarían todo como petición.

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

interface BrandRule {
  code: string;
  brand: string;
  domains: string[];
}

const BRAND_RULES: BrandRule[] = [
  { code: 'ACU', brand: 'acuacar', domains: ['acuacar.com'] },
  { code: 'SUR', brand: 'surtigas', domains: ['surtigas.com', 'surtigas.co'] },
];

const TYPE_CODES = ['PET', 'QUE', 'REC', 'SUG', 'DEN'] as const;
type TypeCode = (typeof TYPE_CODES)[number];

// Palabras explícitas del proceso (alta precisión): nombrar el tipo casi
// siempre lo es definitivamente.
const STRONG_TYPE_WORDS: Record<TypeCode, string[]> = {
  PET: ['peticion'],
  QUE: ['queja', 'quejas', 'inconformidad'],
  REC: ['reclamo', 'reclamar'],
  SUG: ['sugerencia', 'sugiero'],
  DEN: ['denuncia', 'denuncio', 'corrupcion', 'irregularidad', 'fraude'],
};

// Corroborantes: solo suman y nunca bastan por sí solos en el cuerpo.
const MEDIUM_TYPE_WORDS: Record<TypeCode, string[]> = {
  PET: ['solicito'],
  QUE: ['mal servicio', 'mala atencion', 'pesimo servicio'],
  REC: ['cobro', 'me cobraron', 'cobro indebido'],
  SUG: ['recomiendo', 'propuesta'],
  DEN: [],
};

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
  subjectNorm: string,
  bodyNorm: string,
  signals: string[],
): string | null {
  const scores = new Map<string, number>();
  const domain = input.fromEmail.split('@')[1]?.toLowerCase() ?? '';
  const mailbox = (input.mailboxEmail ?? '').toLowerCase();

  for (const rule of BRAND_RULES) {
    let score = 0;

    if (
      rule.domains.some((candidate) => domain === candidate || domain.endsWith(`.${candidate}`))
    ) {
      score += 4;
      signals.push(`dominio-remitente:${domain}`);
    }
    if (mailbox.includes(rule.brand)) {
      score += 3;
      signals.push(`buzon:${rule.brand}`);
    }

    const subjectHits = countOccurrences(subjectNorm, rule.brand);
    const bodyHits = countOccurrences(bodyNorm, rule.brand);
    const brandScore = Math.min(4, subjectHits * 2 + bodyHits);
    if (brandScore > 0) {
      score += brandScore;
      signals.push(`marca:${rule.brand}x${subjectHits + bodyHits}`);
    }

    scores.set(rule.code, score);
  }

  // El formulario etiquetado detectado (RF-03) es el de Acuacar.
  if (input.mailFields?.poliza) {
    scores.set('ACU', (scores.get('ACU') ?? 0) + 4);
    signals.push('formulario:poliza');
  }

  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]);
  const [top, second] = ranked;
  if (!top || top[1] < 4) return null;
  if (second && top[1] <= second[1]) return null;
  return top[0]!;
}

function suggestType(subjectNorm: string, bodyNorm: string, signals: string[]): string | null {
  const scores = new Map<TypeCode, number>();

  for (const code of TYPE_CODES) {
    let score = 0;
    for (const word of STRONG_TYPE_WORDS[code]) {
      if (subjectNorm.includes(word)) {
        score += 3;
        signals.push(`tipo:${code}(fuerte:${word} en asunto)`);
      } else if (bodyNorm.includes(word)) {
        score += 3;
        signals.push(`tipo:${code}(fuerte:${word} en cuerpo)`);
      }
    }
    for (const word of MEDIUM_TYPE_WORDS[code]) {
      if (subjectNorm.includes(word)) {
        score += 2;
        signals.push(`tipo:${code}(media:${word} en asunto)`);
      } else if (bodyNorm.includes(word)) {
        score += 1;
        signals.push(`tipo:${code}(media:${word} en cuerpo)`);
      }
    }
    scores.set(code, score);
  }

  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]);
  const [top, second] = ranked;
  if (!top || top[1] < 3) return null;
  if (second && top[1] <= second[1]) return null;
  return top[0];
}

export function suggestClassification(
  input: ClassificationSuggestionInput,
): ClassificationSuggestion {
  const subjectNorm = normalize(input.subject);
  const bodyNorm = normalize(`${input.bodyText ?? ''}\n${input.html ? stripTags(input.html) : ''}`);

  const signals: string[] = [];
  const clientCode = suggestClient(input, subjectNorm, bodyNorm, signals);
  const pqrTypeCode = suggestType(subjectNorm, bodyNorm, signals);

  return { clientCode, pqrTypeCode, signals };
}
