import { describe, expect, it } from 'vitest';
import {
  classificationParamsSchema,
  classificationPreviewSchema,
  DEFAULT_CLASSIFICATION_PARAMS,
} from './classification.js';

describe('classificationParamsSchema', () => {
  it('accepts the defaults and normalizes codes, brands and domains', () => {
    const parsed = classificationParamsSchema.parse({
      ...DEFAULT_CLASSIFICATION_PARAMS,
      brands: [{ code: ' acu ', brand: ' Acuacar ', domains: ['ACUACAR.COM'] }],
    });

    expect(parsed.brands[0]).toEqual({
      code: 'ACU',
      brand: 'acuacar',
      domains: ['acuacar.com'],
    });
  });

  it('rejects invalid domains, empty brands and out-of-range thresholds', () => {
    const base = structuredClone(DEFAULT_CLASSIFICATION_PARAMS);

    expect(
      classificationParamsSchema.safeParse({
        ...base,
        brands: [{ code: 'ACU', brand: 'acuacar', domains: ['sin-punto'] }],
      }).success,
    ).toBe(false);

    expect(classificationParamsSchema.safeParse({ ...base, brands: [] }).success).toBe(false);

    expect(classificationParamsSchema.safeParse({ ...base, clientMinScore: 0 }).success).toBe(
      false,
    );
  });

  it('validates the preview payload', () => {
    expect(
      classificationPreviewSchema.safeParse({
        params: DEFAULT_CLASSIFICATION_PARAMS,
        sample: {
          subject: 'Hola',
          bodyText: 'Queja por el servicio',
          fromEmail: 'a@acuacar.com',
          hasPolicyForm: true,
        },
      }).success,
    ).toBe(true);
  });
});
