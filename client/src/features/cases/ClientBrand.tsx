import { FireOutlined, GlobalOutlined } from '@ant-design/icons';
import { useState } from 'react';

export const CLIENT_LOGO_SOURCES: Record<'acuacar' | 'surtigas', string> = {
  acuacar: '/brands/acuacar-logo.jpg',
  surtigas: '/brands/surtigas-logo.png',
};

const LOGO_SOURCES = CLIENT_LOGO_SOURCES;

export type ClientBrandKey = 'acuacar' | 'surtigas' | 'generic';

export function clientBrandKeyFor(value: string | null | undefined): ClientBrandKey {
  if (!value) return 'generic';
  const normalized = value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (normalized.includes('acuacar')) return 'acuacar';
  if (normalized.includes('surtigas')) return 'surtigas';
  return 'generic';
}

function DropletIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2.7s6.5 7.1 6.5 11.1a6.5 6.5 0 1 1-13 0C5.5 9.8 12 2.7 12 2.7Z" />
    </svg>
  );
}

const BRAND_STYLES: Record<ClientBrandKey, { background: string; label: string }> = {
  acuacar: { background: '#0F766E', label: 'Acuacar' },
  surtigas: { background: '#EA580C', label: 'Surtigas' },
  generic: { background: '#475569', label: 'Cliente' },
};

/** Icono de marca (gota Acuacar, flama Surtigas) para chips y avatares. */
export function ClientBrandIcon({ brand, size = 12 }: { brand: ClientBrandKey; size?: number }) {
  if (brand === 'acuacar') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 2.7s6.5 7.1 6.5 11.1a6.5 6.5 0 1 1-13 0C5.5 9.8 12 2.7 12 2.7Z" />
      </svg>
    );
  }
  if (brand === 'surtigas') {
    return <FireOutlined style={{ fontSize: size }} aria-hidden="true" />;
  }
  return <GlobalOutlined style={{ fontSize: size }} aria-hidden="true" />;
}

interface ClientBrandProps {
  clientName?: string | null;
  clientCode?: string | null;
  showLabel?: boolean;
}

/** Chip de marca del cliente: logo oficial en tile blanco (o icono si no hay logo/falla). Sin cliente identificado no renderiza nada (en blanco). */
export function ClientBrand({ clientName, clientCode, showLabel = true }: ClientBrandProps) {
  const [imgError, setImgError] = useState(false);
  if (!clientName && !clientCode) return null;
  const key =
    clientBrandKeyFor(clientCode ?? clientName) === 'generic'
      ? clientBrandKeyFor(clientName)
      : clientBrandKeyFor(clientCode);
  const style = BRAND_STYLES[key];
  const label = clientName ?? style.label;
  const logoSrc = key === 'generic' ? null : LOGO_SOURCES[key];

  return (
    <span className="client-brand" title={label}>
      {logoSrc && !imgError ? (
        <span className="client-brand__badge client-brand__badge--logo" aria-hidden="true">
          <img
            src={logoSrc}
            alt=""
            className="client-brand__logo-img"
            onError={() => setImgError(true)}
          />
        </span>
      ) : (
        <span
          className="client-brand__badge"
          style={{ background: style.background }}
          aria-hidden="true"
        >
          <ClientBrandIcon brand={key} />
        </span>
      )}
      {showLabel ? <span>{label}</span> : null}
    </span>
  );
}

/**
 * Avatar del visor de correo: logo oficial sobre tile blanco si el dominio
 * corresponde a Acuacar/Surtigas; si no, icono de marca o iniciales.
 */
export function ClientBrandAvatar({
  brand,
  initialsText,
}: {
  brand: ClientBrandKey;
  initialsText: string;
}) {
  const [imgError, setImgError] = useState(false);
  const logoSrc = brand === 'generic' ? null : LOGO_SOURCES[brand];

  if (logoSrc && !imgError) {
    return (
      <span className="email-viewer__brand-logo" aria-hidden="true">
        <img src={logoSrc} alt="" onError={() => setImgError(true)} />
      </span>
    );
  }

  return (
    <span
      className="email-viewer__brand-logo email-viewer__brand-logo--initials"
      style={{ background: BRAND_STYLES[brand].background }}
      aria-hidden="true"
    >
      {brand === 'generic' ? initialsText : <ClientBrandIcon brand={brand} size={20} />}
    </span>
  );
}

export function DropletMark() {
  return <DropletIcon />;
}
