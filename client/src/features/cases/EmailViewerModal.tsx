import {
  CodeOutlined,
  CopyOutlined,
  DownloadOutlined,
  FileTextOutlined,
  GlobalOutlined,
  PaperClipOutlined,
} from '@ant-design/icons';
import type { CaseAttachmentDto, CaseEmailDto } from '@pqr/shared';
import {
  findEmailInlineAssetIds,
  prepareEmailHtmlImages,
  replaceEmailInlineAssetUrls,
  splitEmailFooter,
  startsWithEmailFooterMarker,
} from '@pqr/shared';
import {
  App as AntdApp,
  Avatar,
  Button,
  Collapse,
  Image,
  Modal,
  Space,
  Spin,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import DOMPurify from 'dompurify';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { casesApi } from '../../shared/api/cases.api';
import { ApiError } from '../../shared/api/http';
import { ClientBrandIcon, clientBrandKeyFor } from './ClientBrand';
import { formatBytes, formatDateTime } from '../../shared/utils/format';

interface EmailViewerModalProps {
  caseId: string | null;
  email: CaseEmailDto | null;
  onClose(): void;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

/**
 * Estilo base inyectado en el HTML del correo (ADR-028): los clientes de
 * correo reales leen el HTML con fuentes del sistema; sin esto, el contenido
 * se ve con la fuente del tema oscuro y proporciones distintas a las del
 * envío original. No trae scripts (el iframe va con sandbox sin allow-scripts).
 */
const EMAIL_HTML_BASE_STYLE = `<style>
html,body{margin:0;padding:18px 22px;background:#ffffff;color:#1f2937;font-family:Arial,Helvetica,'Segoe UI',sans-serif;font-size:15px;line-height:1.65}
img{max-width:100%;height:auto;border-radius:4px}
table{border-collapse:collapse;max-width:100%}
td,th{padding:4px 8px;vertical-align:top}
a{color:#0f766e}
blockquote{border-left:3px solid #99f6e4;margin:12px 0;padding:4px 14px;color:#4b5563}
hr{border:0;border-top:1px solid #d1d5db;margin:16px 0}
body>hr~*{opacity:.55;font-size:.85em;color:#6b7280}
</style>`;

/** Miniatura autenticada para adjuntos-imagen; clic abre el preview de AntD. */
function AttachmentThumb({
  caseId,
  emailId,
  attachment,
}: {
  caseId: string;
  emailId: string;
  attachment: CaseAttachmentDto;
}) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    casesApi
      .attachmentBlob(caseId, emailId, attachment.id)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setUrl(null);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [caseId, emailId, attachment.id]);

  if (!url) {
    return (
      <span className="email-attachment-thumb email-attachment-thumb--loading" aria-hidden="true">
        <PaperClipOutlined />
      </span>
    );
  }

  return (
    <Image
      src={url}
      alt={attachment.filename}
      width={56}
      height={56}
      className="email-attachment-thumb"
      style={{ objectFit: 'cover', borderRadius: 8, flex: '0 0 auto' }}
      preview={{ mask: 'Ampliar' }}
    />
  );
}

export function EmailViewerModal({ caseId, email, onClose }: EmailViewerModalProps) {
  const { message } = AntdApp.useApp();
  const [activeTabState, setActiveTabState] = useState<{
    emailId: string;
    tab: 'text' | 'html';
  } | null>(null);
  // Por defecto se ve el HTML tal como viene en el .eml (ADR-030); el texto
  // plano queda a un clic. Sin HTML disponible, arranca en texto.
  const activeTab =
    activeTabState && activeTabState.emailId === email?.id
      ? activeTabState.tab
      : email?.hasHtml
        ? 'html'
        : 'text';

  // El HTML se guarda como archivo ligero fuera de la base y solo se descarga
  // cuando el usuario abre la pestaña HTML; las imágenes embebidas se resuelven
  // como adjuntos autenticados del mismo correo.
  const htmlQuery = useQuery({
    queryKey: ['case-email-html', caseId, email?.id],
    queryFn: () => casesApi.emailHtml(caseId as string, email?.id as string),
    enabled: Boolean(caseId && email?.id && email.hasHtml && activeTab === 'html'),
    staleTime: 5 * 60_000,
  });

  const bodyHtml = htmlQuery.data?.data.html ?? null;
  // Se conservan los <style> del remitente (iframe sandbox sin scripts):
  // el correo se ve como viene en el .eml, no despojado de su CSS.
  const sanitizedHtml = useMemo(
    () => (bodyHtml ? DOMPurify.sanitize(bodyHtml, { ADD_TAGS: ['style'] }) : ''),
    [bodyHtml],
  );
  // Imágenes listas para verse: data-src diferido, protocolos y cid huérfanos
  // (ADR-029), antes de resolver los blobs internos autenticados.
  const preparedHtml = useMemo(() => prepareEmailHtmlImages(sanitizedHtml), [sanitizedHtml]);
  const emailId = email?.id ?? null;
  const assetIds = useMemo(() => {
    if (!email || !preparedHtml) return [];
    const allowed = new Set(email.attachments.map((attachment) => attachment.id.toLowerCase()));
    return findEmailInlineAssetIds(preparedHtml).filter((id) => allowed.has(id));
  }, [email, preparedHtml]);
  const assetKey = emailId && assetIds.length > 0 ? `${emailId}:${assetIds.join(',')}` : '';
  const [assetRender, setAssetRender] = useState<{
    key: string;
    html: string;
    failed: boolean;
  } | null>(null);

  // Las imágenes embebidas viven como adjuntos autenticados. Se descargan
  // como blobs y se reemplazan las URLs internas del HTML por object URLs;
  // así el iframe no necesita llevar el token Bearer en cada <img>.
  useEffect(() => {
    if (!assetKey || !caseId || !emailId) {
      setAssetRender(null);
      return;
    }
    let cancelled = false;
    const objectUrls: string[] = [];

    const loadAssets = async () => {
      try {
        const loaded = await Promise.all(
          assetIds.map(
            async (attachmentId) =>
              [attachmentId, await casesApi.attachmentBlob(caseId, emailId, attachmentId)] as const,
          ),
        );
        if (cancelled) return;
        const urls = new Map<string, string>();
        for (const [attachmentId, blob] of loaded) {
          const url = URL.createObjectURL(blob);
          objectUrls.push(url);
          urls.set(attachmentId, url);
        }
        const html = replaceEmailInlineAssetUrls(
          preparedHtml,
          (attachmentId) => urls.get(attachmentId) ?? null,
        );
        setAssetRender({ key: assetKey, html, failed: false });
      } catch {
        if (!cancelled) {
          setAssetRender({ key: assetKey, html: preparedHtml, failed: true });
        }
      }
    };

    void loadAssets();
    return () => {
      cancelled = true;
      for (const url of objectUrls) URL.revokeObjectURL(url);
    };
  }, [assetKey, assetIds, caseId, emailId, preparedHtml]);

  const textParts = useMemo(() => splitEmailFooter(email?.bodyText ?? ''), [email?.bodyText]);

  const assetsPending = Boolean(assetKey) && assetRender?.key !== assetKey;
  const assetsFailed = Boolean(assetKey) && assetRender?.key === assetKey && assetRender.failed;
  const displayHtml = assetKey && assetRender?.key === assetKey ? assetRender.html : preparedHtml;

  // El pie corporativo del remitente se atenúa (opacidad/color) para que no
  // compita con el cuerpo del mensaje (ADR-030).
  const displayHtmlDimmed = useMemo(() => {
    if (!displayHtml) return displayHtml;
    const doc = new DOMParser().parseFromString(displayHtml, 'text/html');
    const elements = [...doc.body.querySelectorAll('*')];
    const found = elements.find((element) =>
      startsWithEmailFooterMarker(element.textContent ?? ''),
    );
    if (!found) return displayHtml;

    let target: Element = found;
    for (let i = 0; i < 3; i += 1) {
      const parent = target.parentElement;
      if (!parent || parent === doc.body) break;
      const parentText = (parent.textContent ?? '').trim();
      const targetText = (target.textContent ?? '').trim();
      if (parent.children.length <= 3 && parentText.startsWith(targetText.slice(0, 40))) {
        target = parent;
      } else {
        break;
      }
    }

    const currentStyle = target.getAttribute('style') ?? '';
    target.setAttribute('style', `${currentStyle};opacity:.55;font-size:.85em;color:#6b7280`);
    return doc.body.innerHTML;
  }, [displayHtml]);

  const handleDownloadError = (caught: unknown) => {
    message.error(caught instanceof ApiError ? caught.message : 'No se pudo descargar el archivo');
  };

  return (
    <Modal
      title={email?.subject ?? 'Correo'}
      open={email !== null}
      onCancel={onClose}
      footer={null}
      width={880}
      destroyOnHidden
    >
      {email && caseId ? (
        <div>
          <div className="email-viewer__head">
            <Avatar
              size={44}
              className="email-viewer__avatar"
              style={{
                background:
                  clientBrandKeyFor(email.fromEmail) === 'acuacar'
                    ? '#0F766E'
                    : clientBrandKeyFor(email.fromEmail) === 'surtigas'
                      ? '#EA580C'
                      : undefined,
              }}
            >
              {clientBrandKeyFor(email.fromEmail) !== 'generic' ? (
                <ClientBrandIcon brand={clientBrandKeyFor(email.fromEmail)} size={20} />
              ) : (
                initials(email.fromName ?? email.fromEmail)
              )}
            </Avatar>
            <div className="email-viewer__who">
              <div className="email-viewer__name">{email.fromName ?? email.fromEmail}</div>
              <div className="email-viewer__addr">{email.fromEmail}</div>
            </div>
            <div className="email-viewer__when">
              <Tag color={email.direction === 'INBOUND' ? 'blue' : 'success'}>
                {email.direction === 'INBOUND' ? 'Entrante' : 'Enviada'}
              </Tag>
              <div style={{ marginTop: 6 }}>{formatDateTime(email.receivedAt ?? email.sentAt)}</div>
            </div>
          </div>

          <div className="email-viewer__meta">
            <span>
              <strong>Para:</strong> {email.to.join(', ') || '—'}
            </span>
            {email.cc.length > 0 ? (
              <span>
                <strong>Cc:</strong> {email.cc.join(', ')}
              </span>
            ) : null}
          </div>

          <Tabs
            activeKey={activeTab}
            onChange={(key) => {
              if (email) {
                setActiveTabState({ emailId: email.id, tab: key as 'text' | 'html' });
              }
            }}
            items={[
              {
                key: 'text',
                label: (
                  <span>
                    <FileTextOutlined /> Texto plano
                  </span>
                ),
                children: (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
                      <Button
                        size="small"
                        icon={<CopyOutlined />}
                        disabled={!email.bodyText}
                        onClick={() => {
                          void navigator.clipboard
                            .writeText(email.bodyText ?? '')
                            .then(() => message.success('Texto copiado'))
                            .catch(() => message.error('No se pudo copiar el texto'));
                        }}
                      >
                        Copiar texto
                      </Button>
                    </div>
                    <div className="email-body-text">
                      {email.bodyText ? textParts.body : '(sin versión de texto plano)'}
                    </div>
                    {textParts.footer ? (
                      <Collapse
                        className="email-footer-collapse"
                        ghost
                        items={[
                          {
                            key: 'footer',
                            label: 'Información adicional del remitente',
                            children: <div className="email-footer-text">{textParts.footer}</div>,
                          },
                        ]}
                      />
                    ) : null}
                  </div>
                ),
              },
              {
                key: 'html',
                label: (
                  <span>
                    <CodeOutlined /> HTML
                  </span>
                ),
                children: !email.hasHtml ? (
                  <Typography.Text type="secondary">
                    Este correo no trae versión HTML.
                  </Typography.Text>
                ) : htmlQuery.isError ? (
                  <Typography.Text type="danger">
                    No se pudo cargar la versión HTML del correo.
                  </Typography.Text>
                ) : !htmlQuery.data || assetsPending ? (
                  <div style={{ display: 'flex', justifyContent: 'center', padding: 24 }}>
                    <Spin />
                  </div>
                ) : displayHtml ? (
                  <>
                    <div className="email-html-frame">
                      <div className="email-html-bar">
                        <GlobalOutlined /> Vista previa HTML · contenido externo aislado
                      </div>
                      <iframe
                        title="Contenido HTML del correo"
                        sandbox=""
                        srcDoc={`${EMAIL_HTML_BASE_STYLE}\n${displayHtmlDimmed}`}
                        style={{
                          width: '100%',
                          height: 480,
                          border: 0,
                          display: 'block',
                          background: '#FFFFFF',
                        }}
                      />
                    </div>
                    {assetsFailed ? (
                      <Typography.Text type="warning" style={{ display: 'block', marginTop: 8 }}>
                        Algunas imágenes del correo no se pudieron cargar.
                      </Typography.Text>
                    ) : null}
                  </>
                ) : (
                  <Typography.Text type="secondary">
                    Este correo no trae versión HTML.
                  </Typography.Text>
                ),
              },
            ]}
          />

          <Space direction="vertical" style={{ width: '100%', marginTop: 16 }}>
            {email.attachments.length > 0 ? (
              <Typography.Text strong style={{ color: '#F0FDF9' }}>
                Adjuntos ({email.attachments.length})
              </Typography.Text>
            ) : null}
            {email.attachments.map((attachment) => (
              <div key={attachment.id} className="email-attachment-row">
                {attachment.contentType.startsWith('image/') ? (
                  <AttachmentThumb caseId={caseId} emailId={email.id} attachment={attachment} />
                ) : (
                  <PaperClipOutlined style={{ color: '#2DD4BF', flex: '0 0 auto' }} />
                )}
                <span className="email-attachment-row__name" title={attachment.filename}>
                  {attachment.filename}
                </span>
                <Typography.Text type="secondary" style={{ flex: '0 0 auto' }}>
                  {formatBytes(attachment.sizeBytes)}
                </Typography.Text>
                <Button
                  type="text"
                  size="small"
                  icon={<DownloadOutlined />}
                  aria-label={`Descargar ${attachment.filename}`}
                  onClick={() => {
                    casesApi
                      .downloadAttachment(caseId, email.id, attachment.id, attachment.filename)
                      .catch(handleDownloadError);
                  }}
                />
              </div>
            ))}
            {email.direction === 'INBOUND' ? (
              <Button
                size="small"
                icon={<DownloadOutlined />}
                onClick={() => {
                  casesApi.downloadRawEmail(caseId, email.id).catch(handleDownloadError);
                }}
              >
                Descargar correo original (.eml)
              </Button>
            ) : null}
          </Space>
        </div>
      ) : null}
    </Modal>
  );
}
