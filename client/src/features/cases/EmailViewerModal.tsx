import { DownloadOutlined, PaperClipOutlined } from '@ant-design/icons';
import type { CaseEmailDto } from '@pqr/shared';
import { findEmailInlineAssetIds, replaceEmailInlineAssetUrls } from '@pqr/shared';
import {
  App as AntdApp,
  Button,
  Descriptions,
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
import { formatBytes, formatDateTime } from '../../shared/utils/format';

interface EmailViewerModalProps {
  caseId: string | null;
  email: CaseEmailDto | null;
  onClose(): void;
}

export function EmailViewerModal({ caseId, email, onClose }: EmailViewerModalProps) {
  const { message } = AntdApp.useApp();
  const [activeTabState, setActiveTabState] = useState<{
    emailId: string;
    tab: 'text' | 'html';
  } | null>(null);
  const activeTab =
    activeTabState && activeTabState.emailId === email?.id ? activeTabState.tab : 'text';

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
  const sanitizedHtml = useMemo(() => (bodyHtml ? DOMPurify.sanitize(bodyHtml) : ''), [bodyHtml]);
  const emailId = email?.id ?? null;
  const assetIds = useMemo(() => {
    if (!email || !sanitizedHtml) return [];
    const allowed = new Set(email.attachments.map((attachment) => attachment.id.toLowerCase()));
    return findEmailInlineAssetIds(sanitizedHtml).filter((id) => allowed.has(id));
  }, [email, sanitizedHtml]);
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
          sanitizedHtml,
          (attachmentId) => urls.get(attachmentId) ?? null,
        );
        setAssetRender({ key: assetKey, html, failed: false });
      } catch {
        if (!cancelled) {
          setAssetRender({ key: assetKey, html: sanitizedHtml, failed: true });
        }
      }
    };

    void loadAssets();
    return () => {
      cancelled = true;
      for (const url of objectUrls) URL.revokeObjectURL(url);
    };
  }, [assetKey, assetIds, caseId, emailId, sanitizedHtml]);

  const assetsPending = Boolean(assetKey) && assetRender?.key !== assetKey;
  const assetsFailed = Boolean(assetKey) && assetRender?.key === assetKey && assetRender.failed;
  const displayHtml = assetKey && assetRender?.key === assetKey ? assetRender.html : sanitizedHtml;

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
          <div className="email-viewer__band">
            <span>
              {email.fromName ? `${email.fromName} · ` : ''}
              {email.fromEmail}
            </span>
            <Tag color={email.direction === 'INBOUND' ? 'blue' : 'success'}>
              {email.direction === 'INBOUND' ? 'Entrante' : 'Enviada'}
            </Tag>
          </div>
          <Descriptions bordered size="small" column={2} style={{ marginBottom: 16 }}>
            <Descriptions.Item label="De">
              {email.fromName ? `${email.fromName} · ` : ''}
              {email.fromEmail}
            </Descriptions.Item>
            <Descriptions.Item label="Para">{email.to.join(', ') || '—'}</Descriptions.Item>
            {email.cc.length > 0 ? (
              <Descriptions.Item label="Cc">{email.cc.join(', ')}</Descriptions.Item>
            ) : null}
            <Descriptions.Item label="Fecha de envío">
              {formatDateTime(email.sentAt)}
            </Descriptions.Item>
            <Descriptions.Item label="Fecha de recepción">
              {formatDateTime(email.receivedAt)}
            </Descriptions.Item>
            <Descriptions.Item label="Message-ID" span={2}>
              {email.messageId ?? '—'}
            </Descriptions.Item>
            {email.inReplyTo ? (
              <Descriptions.Item label="En respuesta a" span={2}>
                {email.inReplyTo}
              </Descriptions.Item>
            ) : null}
          </Descriptions>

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
                label: 'Texto plano',
                children: (
                  <Typography.Paragraph style={{ whiteSpace: 'pre-wrap', marginBottom: 0 }}>
                    {email.bodyText ?? '(sin versión de texto plano)'}
                  </Typography.Paragraph>
                ),
              },
              {
                key: 'html',
                label: 'HTML',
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
                    <iframe
                      title="Contenido HTML del correo"
                      sandbox=""
                      srcDoc={displayHtml}
                      style={{
                        width: '100%',
                        height: 420,
                        border: '1px solid var(--pqr-border)',
                        background: '#FFFFFF',
                      }}
                    />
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
            {email.attachments.map((attachment) => (
              <Button
                key={attachment.id}
                type="link"
                size="small"
                icon={<PaperClipOutlined />}
                style={{ paddingLeft: 0 }}
                onClick={() => {
                  casesApi
                    .downloadAttachment(caseId, email.id, attachment.id, attachment.filename)
                    .catch(handleDownloadError);
                }}
              >
                {attachment.filename} ({formatBytes(attachment.sizeBytes)})
                <DownloadOutlined style={{ marginLeft: 4 }} />
              </Button>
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
