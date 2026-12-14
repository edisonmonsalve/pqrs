import { DownloadOutlined, PaperClipOutlined } from '@ant-design/icons';
import type { CaseEmailDto } from '@pqr/shared';
import { App as AntdApp, Button, Descriptions, Modal, Space, Tabs, Tag, Typography } from 'antd';
import DOMPurify from 'dompurify';
import { useMemo } from 'react';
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

  const sanitizedHtml = useMemo(
    () => (email?.bodyHtml ? DOMPurify.sanitize(email.bodyHtml) : ''),
    [email?.bodyHtml],
  );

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
                children: sanitizedHtml ? (
                  <iframe
                    title="Contenido HTML del correo"
                    sandbox=""
                    srcDoc={sanitizedHtml}
                    style={{
                      width: '100%',
                      height: 420,
                      border: '1px solid var(--pqr-border)',
                      background: '#FFFFFF',
                    }}
                  />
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
