import { Typography } from 'antd';
import type { ReactNode } from 'react';

/**
 * Estado vacío con identidad Discol: gota y olas Aqua Ink en trazo lineal.
 * Reemplaza los textos de «sin datos» genéricos en bandeja, auditoría e
 * informes (ADR-034).
 */
export function BrandedEmpty({
  title,
  description,
  action,
  compact = false,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={`branded-empty${compact ? ' branded-empty--compact' : ''}`}>
      <svg
        className="branded-empty__art"
        viewBox="0 0 160 96"
        fill="none"
        role="img"
        aria-hidden="true"
      >
        <circle cx="80" cy="38" r="26" stroke="#0F766E" strokeWidth="2.5" />
        <path
          d="M80 24c3.2 3.8 7.5 8.4 7.5 12a7.5 7.5 0 1 1-15 0c0-3.6 4.3-8.2 7.5-12Z"
          fill="#2DD4BF"
          opacity="0.85"
        />
        <path
          d="M14 78c10-7 20-7 30 0s20 7 30 0 20-7 30 0 20 7 30 0 12-4 12-4"
          stroke="#2DD4BF"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d="M30 88c9-6 18-6 27 0s18 6 27 0 18-6 27 0 15-4 19-6"
          stroke="#0F766E"
          strokeWidth="2.5"
          strokeLinecap="round"
          opacity="0.65"
        />
        <path
          d="M128 18l2.2 4.6 5 .7-3.6 3.5.8 5-4.4-2.3-4.4 2.3.8-5-3.6-3.5 5-.7L128 18Z"
          stroke="#FBBF24"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
      <Typography.Title level={compact ? 5 : 4} style={{ margin: '10px 0 4px' }}>
        {title}
      </Typography.Title>
      {description ? <Typography.Text type="secondary">{description}</Typography.Text> : null}
      {action ? <div style={{ marginTop: compact ? 8 : 14 }}>{action}</div> : null}
    </div>
  );
}
