import {
  DownloadOutlined,
  EyeOutlined,
  LinkOutlined,
  MailOutlined,
  PaperClipOutlined,
  SendOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import {
  App as AntdApp,
  Button,
  Checkbox,
  Descriptions,
  Divider,
  Drawer,
  Empty,
  Input,
  List,
  Popconfirm,
  Select,
  Space,
  Tag,
  Typography,
  Upload,
} from 'antd';
import {
  CASE_RISK_LABELS,
  CASE_STATUS_LABELS,
  CASE_TRANSITIONS,
  isClosedStatus,
  renderResponseTemplateText,
  type CaseEmailDto,
  type CaseResponseDto,
  type CaseRisk,
  type CaseStatus,
  type MailFieldKey,
  type ResponseTemplateDto,
  type ResponseTemplateVariables,
  type ResponseUploadDto,
  type TransitionCaseInput,
} from '@pqr/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../app/AuthProvider';
import { BrandedEmpty } from '../../components/BrandedEmpty';
import { EmailViewerModal } from './EmailViewerModal';
import { casesApi } from '../../shared/api/cases.api';
import { ApiError } from '../../shared/api/http';
import {
  deadlineCountdown,
  formatBytes,
  formatDateTime,
  formatTime,
} from '../../shared/utils/format';

interface CaseDetailDrawerProps {
  caseId: string | null;
  onClose(): void;
}

const RISK_COLORS: Record<CaseRisk, string> = {
  AT_RISK: 'gold',
  GOAL_BREACHED: 'orange',
  OVERDUE: 'error',
};

type ThreadItem =
  | { kind: 'INBOUND'; key: string; date: string; email: CaseEmailDto }
  | { kind: 'OUTBOUND'; key: string; date: string; response: CaseResponseDto };

const bogotaDayKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Bogota',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const bogotaDayLabelFormatter = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const bogotaShortDayLabelFormatter = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

function bogotaDayKey(date: Date): string {
  const parts = bogotaDayKeyFormatter.formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function threadDayLabel(isoDate: string, now = Date.now()): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return 'Sin fecha';
  const key = bogotaDayKey(date);
  const today = new Date(now);
  const todayKey = bogotaDayKey(today);
  const yesterdayKey = bogotaDayKey(new Date(now - 86_400_000));
  if (key === todayKey) return 'Hoy';
  if (key === yesterdayKey) return 'Ayer';
  const sameYear = key.slice(0, 4) === todayKey.slice(0, 4);
  const label = (sameYear ? bogotaShortDayLabelFormatter : bogotaDayLabelFormatter).format(date);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function threadInitials(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
  return letters || '?';
}

function newEmailsLabel(count: number): string {
  return count === 1 ? '1 correo nuevo' : `${count} correos nuevos`;
}

function messageCountLabel(count: number): string {
  return count === 1 ? '1 mensaje' : `${count} mensajes`;
}

const MAIL_FIELD_ITEMS: Array<{ key: MailFieldKey; label: string; span?: number }> = [
  { key: 'poliza', label: 'Póliza' },
  { key: 'documento', label: 'Documento' },
  { key: 'nombre', label: 'Nombre completo' },
  { key: 'correo', label: 'Correo electrónico' },
  { key: 'telefono', label: 'Teléfono' },
  { key: 'direccion', label: 'Dirección' },
  { key: 'descripcion', label: 'Descripción de la solicitud', span: 2 },
];

const STATUS_COLORS: Record<CaseStatus, string> = {
  RADICADA: 'blue',
  ASIGNADA: 'purple',
  EN_GESTION: 'cyan',
  RESPONDIDA: 'success',
  CERRADA: 'default',
  REABIERTA: 'warning',
};

export function CaseDetailDrawer({ caseId, onClose }: CaseDetailDrawerProps) {
  const { message } = AntdApp.useApp();
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [assigneeId, setAssigneeId] = useState<string | undefined>(undefined);
  const [noteBody, setNoteBody] = useState('');
  const [responseSubject, setResponseSubject] = useState('');
  const [responseBody, setResponseBody] = useState('');
  const [responseRecipients, setResponseRecipients] = useState('');
  const [responseCc, setResponseCc] = useState('');
  const [selectedAttachmentKeys, setSelectedAttachmentKeys] = useState<string[]>([]);
  const [uploadedRefs, setUploadedRefs] = useState<ResponseUploadDto[]>([]);
  const [assignReason, setAssignReason] = useState('');
  const [transitionNote, setTransitionNote] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | undefined>(undefined);
  const [appliedSnapshot, setAppliedSnapshot] = useState<{ subject: string; body: string } | null>(
    null,
  );
  const [classifyClientId, setClassifyClientId] = useState<string | undefined>(undefined);
  const [classifyTypeId, setClassifyTypeId] = useState<string | undefined>(undefined);
  const [viewingEmailId, setViewingEmailId] = useState<string | null>(null);
  const [viewingOutbound, setViewingOutbound] = useState<CaseEmailDto | null>(null);

  const detailQuery = useQuery({
    queryKey: ['case', caseId],
    queryFn: () => casesApi.detail(caseId as string),
    enabled: caseId !== null,
  });

  const canAssign = hasPermission('cases:assign');
  const assignableQuery = useQuery({
    queryKey: ['assignable-users'],
    queryFn: () => casesApi.assignableUsers(),
    enabled: caseId !== null && canAssign,
  });

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['cases'] }),
      queryClient.invalidateQueries({ queryKey: ['cases-new-emails-count'] }),
      queryClient.invalidateQueries({ queryKey: ['cases-pending-count'] }),
      queryClient.invalidateQueries({ queryKey: ['cases-unassigned-count'] }),
      queryClient.invalidateQueries({ queryKey: ['cases-overdue-count'] }),
      queryClient.invalidateQueries({ queryKey: ['case', caseId] }),
    ]);
  };

  // Abrir el detalle marca el caso como leído y los correos nuevos como vistos:
  // refresca la bandeja y su KPI de «Correo nuevo» sin cerrar el cajón.
  const loadedCaseId = detailQuery.data?.data?.id;
  useEffect(() => {
    if (!loadedCaseId) return;
    void queryClient.invalidateQueries({ queryKey: ['cases'] });
    void queryClient.invalidateQueries({ queryKey: ['cases-new-emails-count'] });
  }, [loadedCaseId, queryClient]);

  const assignMutation = useMutation({
    mutationFn: (id: string) =>
      casesApi.assign(caseId as string, {
        assigneeId: id,
        ...(assignReason.trim() ? { reason: assignReason.trim() } : {}),
      }),
    onSuccess: async () => {
      message.success('Caso asignado correctamente');
      setAssigneeId(undefined);
      setAssignReason('');
      await invalidate();
    },
    onError: (caught) => {
      message.error(caught instanceof ApiError ? caught.message : 'No se pudo asignar el caso');
    },
  });

  const transitionMutation = useMutation({
    mutationFn: (input: TransitionCaseInput) => casesApi.transition(caseId as string, input),
    onSuccess: async () => {
      message.success('Estado del caso actualizado');
      setTransitionNote('');
      await invalidate();
    },
    onError: (caught) => {
      message.error(caught instanceof ApiError ? caught.message : 'No se pudo cambiar el estado');
    },
  });

  const noteMutation = useMutation({
    mutationFn: () => casesApi.addNote(caseId as string, { body: noteBody.trim() }),
    onSuccess: async () => {
      message.success('Nota agregada');
      setNoteBody('');
      await invalidate();
    },
    onError: (caught) => {
      message.error(caught instanceof ApiError ? caught.message : 'No se pudo agregar la nota');
    },
  });

  const responseMutation = useMutation({
    mutationFn: () => {
      const current = detailQuery.data?.data;
      const recipients = responseRecipients
        .split(',')
        .map((email) => email.trim())
        .filter(Boolean);
      const cc = responseCc
        .split(',')
        .map((email) => email.trim())
        .filter(Boolean);
      const attachments = [
        ...selectedAttachmentKeys.map((key) => {
          const [emailId, attachmentId] = key.split('|');
          return { emailId: emailId!, attachmentId: attachmentId! };
        }),
        ...uploadedRefs.map((upload) => ({
          storageKey: upload.storageKey,
          filename: upload.filename,
          contentType: upload.contentType,
        })),
      ];
      return casesApi.createResponse(caseId as string, {
        ...(selectedTemplateId ? { templateId: selectedTemplateId } : {}),
        subject: responseSubject.trim() || `Re: ${current?.subject ?? 'Su solicitud'}`,
        bodyText: responseBody.trim(),
        recipients: recipients.length > 0 ? recipients : [current?.senderEmail ?? ''],
        ...(cc.length > 0 ? { cc } : {}),
        ...(attachments.length > 0 ? { attachments } : {}),
      });
    },
    onSuccess: async () => {
      message.success('Borrador guardado');
      setResponseBody('');
      setResponseSubject('');
      setResponseCc('');
      setSelectedAttachmentKeys([]);
      setUploadedRefs([]);
      setSelectedTemplateId(undefined);
      setAppliedSnapshot(null);
      await invalidate();
    },
    onError: (caught) => {
      message.error(
        caught instanceof ApiError ? caught.message : 'No se pudo registrar la respuesta',
      );
    },
  });

  const sendMutation = useMutation({
    mutationFn: (responseId: string) => casesApi.sendResponse(caseId as string, responseId),
    onSuccess: async () => {
      message.success('Respuesta enviada por correo');
      await invalidate();
    },
    onError: (caught) => {
      message.error(caught instanceof ApiError ? caught.message : 'No se pudo enviar la respuesta');
    },
  });

  const classifyMutation = useMutation({
    mutationFn: () =>
      casesApi.classify(caseId as string, {
        clientId: classifyClientId as string,
        pqrTypeId: classifyTypeId as string,
      }),
    onSuccess: async () => {
      message.success('Caso clasificado y radicado');
      await invalidate();
    },
    onError: (caught) => {
      message.error(caught instanceof ApiError ? caught.message : 'No se pudo clasificar el caso');
    },
  });

  const clientsQuery = useQuery({
    queryKey: ['clients'],
    queryFn: () => casesApi.clients(),
    enabled: caseId !== null,
  });
  const typesQuery = useQuery({
    queryKey: ['pqr-types'],
    queryFn: () => casesApi.pqrTypes(),
    enabled: caseId !== null,
  });
  const templatesQuery = useQuery({
    queryKey: ['response-templates', caseId],
    queryFn: () => casesApi.responseTemplates(caseId as string),
    enabled: caseId !== null && hasPermission('cases:reply'),
  });

  useEffect(() => {
    setSelectedTemplateId(undefined);
    setAppliedSnapshot(null);
  }, [caseId]);

  // Precarga la sugerencia de clasificación automática (RF-07) en los
  // selectores manuales, una sola vez por caso y solo si está pendiente.
  const suggestionAppliedForRef = useRef<string | null>(null);
  const suggestion = detailQuery.data?.data?.classificationSuggestion;
  const suggestionCaseId = detailQuery.data?.data?.id;
  useEffect(() => {
    if (!suggestionCaseId || suggestionAppliedForRef.current === suggestionCaseId) return;
    if (detailQuery.data?.data?.classificationStatus !== 'PENDING') return;
    if (!suggestion) return;

    const clients = clientsQuery.data?.data ?? [];
    const types = typesQuery.data?.data ?? [];
    if (clients.length === 0 || types.length === 0) return;

    if (suggestion.clientCode) {
      const match = clients.find((client) => client.code === suggestion.clientCode);
      if (match) setClassifyClientId(match.id);
    }
    if (suggestion.pqrTypeCode) {
      const match = types.find((type) => type.code === suggestion.pqrTypeCode);
      if (match) setClassifyTypeId(match.id);
    }
    suggestionAppliedForRef.current = suggestionCaseId;
  }, [suggestion, suggestionCaseId, clientsQuery.data, typesQuery.data, detailQuery.data]);

  function detachTemplateIfEdited(subject: string, body: string): void {
    if (!appliedSnapshot) return;
    if (subject !== appliedSnapshot.subject || body !== appliedSnapshot.body) {
      setSelectedTemplateId(undefined);
      setAppliedSnapshot(null);
    }
  }

  function handleTemplateChange(templateId: string | undefined): void {
    const current = detailQuery.data?.data;
    if (!templateId || !current) {
      setSelectedTemplateId(undefined);
      setAppliedSnapshot(null);
      return;
    }
    const template = (templatesQuery.data?.data ?? []).find((item) => item.id === templateId);
    if (!template) return;

    const variables: ResponseTemplateVariables = {
      radicado: current.radicado ?? '',
      nombre: current.senderName ?? current.senderEmail,
      correo: current.senderEmail,
      cliente: current.clientName ?? '',
      tipo: current.pqrTypeName ?? '',
      asunto: current.subject,
      fecha: current.receivedAt.slice(0, 10),
      fechaLimite: current.deadlineAt?.slice(0, 10) ?? '',
      poliza: current.mailFields?.poliza ?? '',
      documento: current.mailFields?.documento ?? '',
      telefono: current.mailFields?.telefono ?? '',
      direccion: current.mailFields?.direccion ?? '',
    };
    const subject = renderResponseTemplateText(template.subject, variables).trim();
    const body = renderResponseTemplateText(template.body, variables).trim();
    setSelectedTemplateId(template.id);
    setAppliedSnapshot({ subject, body });
    setResponseSubject(subject);
    setResponseBody(body);
  }

  const appliedTemplate: ResponseTemplateDto | undefined = selectedTemplateId
    ? (templatesQuery.data?.data ?? []).find((item) => item.id === selectedTemplateId)
    : undefined;

  const detail = detailQuery.data?.data;

  const threadItems: ThreadItem[] = detail
    ? [
        ...detail.emails.map((email): ThreadItem => ({
          kind: 'INBOUND',
          key: `email-${email.id}`,
          date: email.receivedAt ?? email.sentAt ?? '',
          email,
        })),
        ...detail.responses
          .filter((response) => response.status === 'SENT')
          .map((response): ThreadItem => ({
            kind: 'OUTBOUND',
            key: `response-${response.id}`,
            date: response.sentAt ?? response.createdAt,
            response,
          })),
      ].sort((a, b) => b.date.localeCompare(a.date))
    : [];

  const pendingResponses = detail
    ? detail.responses.filter((response) => response.status !== 'SENT')
    : [];

  // Último correo nuevo en orden de lectura (más reciente primero): debajo de
  // él se separa el bloque de «Mensajes anteriores» (ADR-038).
  const lastNewThreadIndex = threadItems.reduce(
    (last, item, index) => (item.kind === 'INBOUND' && item.email.isNew ? index : last),
    -1,
  );

  const threadDayKeyOf = (item: ThreadItem): string => {
    const date = new Date(item.date);
    return Number.isNaN(date.getTime()) ? '' : bogotaDayKey(date);
  };

  const syntheticOutboundEmail = (response: CaseResponseDto): CaseEmailDto => ({
    id: response.id,
    direction: 'OUTBOUND',
    fromEmail: 'Plataforma PQR',
    fromName: response.authorName,
    to: response.recipients,
    cc: response.cc,
    subject: response.subject,
    bodyText: response.bodyText,
    hasHtml: false,
    messageId: response.providerMessageId,
    inReplyTo: detail?.emails[0]?.messageId ?? null,
    sentAt: response.sentAt,
    receivedAt: null,
    attachmentCount: 0,
    attachments: [],
  });
  const canTransition = hasPermission('cases:transition');
  const nextStatuses = detail
    ? CASE_TRANSITIONS[detail.status].filter((status) => {
        if (status === 'ASIGNADA') return false; // Se cubre con la asignación.
        if (status === 'REABIERTA') return hasPermission('cases:reopen');
        return true;
      })
    : [];

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const heroCountdown = detail ? deadlineCountdown(detail.deadlineAt) : null;

  return (
    <Drawer
      title="Detalle del caso"
      open={caseId !== null}
      onClose={onClose}
      width="min(640px, 100vw)"
      loading={detailQuery.isLoading}
      destroyOnHidden
      footer={
        detail ? (
          <div className="drawer-actions">
            <span
              className={`drawer-actions__countdown${heroCountdown?.overdue ? ' drawer-actions__countdown--overdue' : ''}`}
              aria-live="polite"
            >
              {heroCountdown?.text ?? 'Sin plazo calculado'}
            </span>
            <Space>
              {canAssign && !isClosedStatus(detail.status) ? (
                <Button onClick={() => scrollToSection('case-section-assign')}>Asignar</Button>
              ) : null}
              {hasPermission('cases:reply') && detail.status !== 'CERRADA' ? (
                <Button type="primary" onClick={() => scrollToSection('case-section-reply')}>
                  Responder
                </Button>
              ) : null}
            </Space>
          </div>
        ) : undefined
      }
    >
      {detailQuery.isError ? (
        <Empty description="No se pudo cargar el detalle del caso" />
      ) : !detail ? null : (
        <div>
          <div className="case-hero">
            <div className="case-hero__radicado">{detail.radicado ?? 'Sin radicar'}</div>
            <div className="case-hero__subject">{detail.subject}</div>
            <Space wrap style={{ marginTop: 10 }}>
              <Tag color={STATUS_COLORS[detail.status]}>{CASE_STATUS_LABELS[detail.status]}</Tag>
              {detail.risk ? (
                <Tag color={RISK_COLORS[detail.risk]}>{CASE_RISK_LABELS[detail.risk]}</Tag>
              ) : null}
              {detail.classificationStatus === 'PENDING' ? (
                <Tag color="warning">Por clasificar</Tag>
              ) : null}
              {detail.thread && detail.thread.messageCount > 0 ? (
                <Button
                  size="small"
                  icon={<MailOutlined />}
                  className={`case-hero__thread-btn${detail.thread.newEmailCount > 0 ? ' case-hero__thread-btn--new' : ''}`}
                  aria-label={`Ir al hilo del caso: ${messageCountLabel(detail.thread.messageCount)}${
                    detail.thread.newEmailCount > 0
                      ? `, ${newEmailsLabel(detail.thread.newEmailCount)}`
                      : ''
                  }`}
                  onClick={() => scrollToSection('case-section-thread')}
                >
                  {messageCountLabel(detail.thread.messageCount)}
                  {detail.thread.newEmailCount > 0
                    ? ` · ${newEmailsLabel(detail.thread.newEmailCount)}`
                    : ''}
                </Button>
              ) : null}
              <Button
                size="small"
                icon={<LinkOutlined />}
                onClick={() => {
                  void navigator.clipboard
                    .writeText(window.location.href)
                    .then(() => message.success('Enlace al caso copiado'))
                    .catch(() => message.error('No se pudo copiar el enlace'));
                }}
              >
                Copiar enlace
              </Button>
            </Space>
          </div>
          <Descriptions bordered size="small" column={2}>
            <Descriptions.Item label="Estado">
              <Tag color={STATUS_COLORS[detail.status]}>{CASE_STATUS_LABELS[detail.status]}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="Clasificación">
              {detail.classificationStatus === 'CLASSIFIED' ? 'Clasificado' : 'Por clasificar'}
            </Descriptions.Item>
            <Descriptions.Item label="Cliente">{detail.clientName ?? '—'}</Descriptions.Item>
            <Descriptions.Item label="Tipo de PQR">{detail.pqrTypeName ?? '—'}</Descriptions.Item>
            <Descriptions.Item label="Peticionario" span={2}>
              {detail.senderName ? `${detail.senderName} · ` : ''}
              {detail.senderEmail}
            </Descriptions.Item>
            <Descriptions.Item label="Responsable">
              {detail.assigneeName ?? 'Sin asignar'}
            </Descriptions.Item>
            <Descriptions.Item label="Origen">{detail.origin}</Descriptions.Item>
            <Descriptions.Item label="Recibido">
              {formatDateTime(detail.receivedAt)}
            </Descriptions.Item>
            <Descriptions.Item label="Vencimiento">
              {formatDateTime(detail.deadlineAt)}
            </Descriptions.Item>
            <Descriptions.Item label="Meta interna">
              {formatDateTime(detail.internalGoalAt)}
            </Descriptions.Item>
            <Descriptions.Item label="Riesgo">
              {detail.risk ? (
                <Tag color={RISK_COLORS[detail.risk]}>{CASE_RISK_LABELS[detail.risk]}</Tag>
              ) : (
                'Sin riesgo'
              )}
            </Descriptions.Item>
            <Descriptions.Item label="Radicado">{detail.radicado ?? '—'}</Descriptions.Item>
          </Descriptions>

          {detail.mailFields ? (
            <>
              <Typography.Title level={5} style={{ marginTop: 20 }}>
                Datos extraídos del correo
              </Typography.Title>
              <Typography.Text type="secondary">
                Campos etiquetados detectados en el mensaje que originó el caso (RF-03). Los campos
                vacíos se marcan como faltantes.
              </Typography.Text>
              <Descriptions bordered size="small" column={2} style={{ marginTop: 12 }}>
                {MAIL_FIELD_ITEMS.map((item) => {
                  const value = detail.mailFields?.[item.key];
                  return (
                    <Descriptions.Item key={item.key} label={item.label} span={item.span}>
                      {value ? value : <Tag color="warning">Faltante</Tag>}
                    </Descriptions.Item>
                  );
                })}
              </Descriptions>
            </>
          ) : null}

          <Typography.Title level={5} style={{ marginTop: 20 }}>
            {detail.subject}
          </Typography.Title>

          {detail.classificationStatus === 'PENDING' && hasPermission('cases:create') ? (
            <>
              <Divider />
              <Typography.Title level={5}>Clasificar caso</Typography.Title>
              {detail.classificationSuggestion?.clientCode ||
              detail.classificationSuggestion?.pqrTypeCode ? (
                <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>
                  Sugerencia automática (RF-07):{' '}
                  {detail.classificationSuggestion.clientCode
                    ? `cliente ${detail.classificationSuggestion.clientCode}`
                    : ''}
                  {detail.classificationSuggestion.clientCode &&
                  detail.classificationSuggestion.pqrTypeCode
                    ? ' · '
                    : ''}
                  {detail.classificationSuggestion.pqrTypeCode
                    ? `tipo ${detail.classificationSuggestion.pqrTypeCode}`
                    : ''}{' '}
                  — se precargó en los selectores; ajústala si no aplica.
                </Typography.Text>
              ) : null}
              <Space direction="vertical" style={{ width: '100%' }}>
                <Select
                  style={{ width: '100%' }}
                  placeholder="Cliente"
                  value={classifyClientId}
                  onChange={setClassifyClientId}
                  loading={clientsQuery.isFetching}
                  options={(clientsQuery.data?.data ?? []).map((client) => ({
                    value: client.id,
                    label: client.name,
                  }))}
                />
                <Select
                  style={{ width: '100%' }}
                  placeholder="Tipo de PQR"
                  value={classifyTypeId}
                  onChange={setClassifyTypeId}
                  loading={typesQuery.isFetching}
                  options={(typesQuery.data?.data ?? []).map((type) => ({
                    value: type.id,
                    label: type.name,
                  }))}
                />
                <Button
                  type="primary"
                  disabled={!classifyClientId || !classifyTypeId}
                  loading={classifyMutation.isPending}
                  onClick={() => classifyMutation.mutate()}
                >
                  Clasificar y radicar
                </Button>
              </Space>
            </>
          ) : null}

          {canAssign && !isClosedStatus(detail.status) ? (
            <div id="case-section-assign">
              <Divider />
              <Typography.Title level={5}>Asignar responsable</Typography.Title>
              <Space.Compact style={{ width: '100%' }}>
                <Select
                  style={{ flex: 1 }}
                  placeholder="Selecciona un usuario activo"
                  value={assigneeId}
                  onChange={setAssigneeId}
                  loading={assignableQuery.isFetching}
                  options={(assignableQuery.data?.data ?? []).map((user) => ({
                    value: user.id,
                    label: `${user.fullName} (${user.email})`,
                  }))}
                />
                <Button
                  type="primary"
                  disabled={!assigneeId}
                  loading={assignMutation.isPending}
                  onClick={() => {
                    if (assigneeId) assignMutation.mutate(assigneeId);
                  }}
                >
                  Asignar
                </Button>
              </Space.Compact>
              <Input
                style={{ marginTop: 8 }}
                placeholder="Motivo de la asignación (opcional)"
                value={assignReason}
                onChange={(event) => setAssignReason(event.target.value)}
                maxLength={500}
              />
            </div>
          ) : null}

          {canTransition && nextStatuses.length > 0 ? (
            <>
              <Divider />
              <Typography.Title level={5}>Cambiar estado</Typography.Title>
              <Input
                style={{ marginBottom: 10 }}
                placeholder="Motivo del cambio (obligatorio para reabrir)"
                value={transitionNote}
                onChange={(event) => setTransitionNote(event.target.value)}
                maxLength={500}
              />
              <Space wrap>
                {nextStatuses.map((status) => (
                  <Popconfirm
                    key={status}
                    title={`¿Pasar a ${CASE_STATUS_LABELS[status]}?`}
                    okText="Sí, cambiar"
                    cancelText="Cancelar"
                    onConfirm={() =>
                      transitionMutation.mutate({
                        toStatus: status,
                        ...(transitionNote.trim() ? { note: transitionNote.trim() } : {}),
                      })
                    }
                  >
                    <Button
                      loading={transitionMutation.isPending}
                      disabled={status === 'REABIERTA' && transitionNote.trim().length < 3}
                    >
                      {CASE_STATUS_LABELS[status]}
                    </Button>
                  </Popconfirm>
                ))}
              </Space>
            </>
          ) : null}

          <Divider />
          <section id="case-section-thread" aria-labelledby="case-section-thread-title">
            <div className="thread-section__head">
              <div>
                <Typography.Title id="case-section-thread-title" level={5} style={{ margin: 0 }}>
                  Hilo del caso
                </Typography.Title>
                {detail.thread && detail.thread.messageCount > 0 ? (
                  <span className="thread-section__summary">
                    {messageCountLabel(detail.thread.messageCount)} · {detail.thread.emailCount}{' '}
                    {detail.thread.emailCount === 1 ? 'entrante' : 'entrantes'}
                    {detail.thread.sentResponseCount > 0
                      ? ` · ${detail.thread.sentResponseCount} ${
                          detail.thread.sentResponseCount === 1
                            ? 'respuesta enviada'
                            : 'respuestas enviadas'
                        }`
                      : ''}
                  </span>
                ) : (
                  <span className="thread-section__summary">
                    Conversación del caso, del mensaje más reciente al más antiguo.
                  </span>
                )}
              </div>
              {detail.thread && detail.thread.newEmailCount > 0 ? (
                <span className="thread-section__new-badge" role="status" aria-atomic="true">
                  <MailOutlined aria-hidden="true" />
                  {newEmailsLabel(detail.thread.newEmailCount)}
                </span>
              ) : null}
            </div>

            {threadItems.length === 0 ? (
              <BrandedEmpty
                compact
                title="Sin correos en el hilo"
                description="Cuando el peticionario responda o se envíe una respuesta, los mensajes aparecerán aquí."
              />
            ) : (
              <ol className="thread-timeline" aria-label="Hilo de correo del caso">
                {threadItems.map((item, index) => {
                  const email =
                    item.kind === 'INBOUND' ? item.email : syntheticOutboundEmail(item.response);
                  const dayKey = threadDayKeyOf(item);
                  const prevItem = index > 0 ? threadItems[index - 1] : undefined;
                  const showDay = !prevItem || threadDayKeyOf(prevItem) !== dayKey;
                  const openEmail = () => {
                    if (item.kind === 'INBOUND') setViewingEmailId(email.id);
                    else setViewingOutbound(email);
                  };
                  const senderLabel =
                    item.kind === 'INBOUND'
                      ? `${email.fromName ?? email.fromEmail}`
                      : 'Plataforma PQR';
                  const senderDetail =
                    item.kind === 'INBOUND'
                      ? email.fromName
                        ? email.fromEmail
                        : null
                      : email.fromName
                        ? `Enviada por ${email.fromName}`
                        : null;

                  return (
                    <Fragment key={item.key}>
                      {showDay ? (
                        <li
                          className="thread-day-sep"
                          role="separator"
                          aria-label={threadDayLabel(item.date)}
                        >
                          {threadDayLabel(item.date)}
                        </li>
                      ) : null}
                      <li
                        className={`thread-msg thread-msg--${item.kind === 'INBOUND' ? 'inbound' : 'outbound'}${email.isNew ? ' thread-msg--new' : ''}`}
                      >
                        <span className="thread-msg__avatar" aria-hidden="true">
                          {item.kind === 'INBOUND' ? (
                            threadInitials(email.fromName ?? email.fromEmail)
                          ) : (
                            <SendOutlined />
                          )}
                        </span>
                        <div className="thread-msg__card">
                          <div className="thread-msg__head">
                            <div className="thread-msg__who">
                              <span className="thread-msg__name">
                                {senderLabel}
                                {email.isNew ? (
                                  <Tag color="cyan" className="thread-msg__new-tag">
                                    Nuevo
                                  </Tag>
                                ) : null}
                              </span>
                              <span className="thread-msg__meta">
                                <span className="thread-msg__dir">
                                  {item.kind === 'INBOUND'
                                    ? 'Correo recibido'
                                    : 'Respuesta enviada'}
                                </span>
                                {senderDetail ? ` · ${senderDetail}` : ''} ·{' '}
                                <time dateTime={item.date} title={formatDateTime(item.date)}>
                                  {formatTime(item.date)}
                                </time>
                              </span>
                            </div>
                            <Button
                              size="small"
                              icon={<EyeOutlined />}
                              className="thread-msg__view-btn"
                              aria-label={`Ver correo: ${email.subject}`}
                              onClick={openEmail}
                            >
                              Ver correo
                            </Button>
                          </div>

                          <div className="thread-msg__subject">{email.subject}</div>
                          {item.kind === 'OUTBOUND' && email.to.length > 0 ? (
                            <div className="thread-msg__recipients">
                              Para: {email.to.join(', ')}
                              {email.cc.length > 0 ? ` · CC: ${email.cc.join(', ')}` : ''}
                            </div>
                          ) : null}

                          {email.bodyText ? (
                            <Typography.Paragraph
                              className="thread-msg__body"
                              ellipsis={{ rows: 5, expandable: true, symbol: 'ver más' }}
                            >
                              {email.bodyText}
                            </Typography.Paragraph>
                          ) : (
                            <span className="thread-msg__empty">(sin texto)</span>
                          )}

                          {item.kind === 'INBOUND' && email.attachments.length > 0 ? (
                            <div
                              className="thread-msg__attachments"
                              role="group"
                              aria-label={`Adjuntos de ${email.subject}`}
                            >
                              {email.attachments.map((attachment) => (
                                <button
                                  key={attachment.id}
                                  type="button"
                                  className="thread-attachment"
                                  title={`Descargar ${attachment.filename}`}
                                  aria-label={`Descargar ${attachment.filename} (${formatBytes(attachment.sizeBytes)})`}
                                  onClick={() => {
                                    casesApi
                                      .downloadAttachment(
                                        detail.id,
                                        email.id,
                                        attachment.id,
                                        attachment.filename,
                                      )
                                      .catch((caught: unknown) => {
                                        message.error(
                                          caught instanceof ApiError
                                            ? caught.message
                                            : 'No se pudo descargar el adjunto',
                                        );
                                      });
                                  }}
                                >
                                  <PaperClipOutlined aria-hidden="true" />
                                  <span className="thread-attachment__name">
                                    {attachment.filename}
                                  </span>
                                  <span className="thread-attachment__size">
                                    {formatBytes(attachment.sizeBytes)}
                                  </span>
                                  <DownloadOutlined aria-hidden="true" />
                                </button>
                              ))}
                            </div>
                          ) : null}

                          {item.kind === 'OUTBOUND' && item.response.attachments.length > 0 ? (
                            <div
                              className="thread-msg__attachments"
                              role="group"
                              aria-label={`Adjuntos de ${email.subject}`}
                            >
                              {item.response.attachments.map((attachment, attachmentIndex) => (
                                <span
                                  key={`${attachment.filename}-${attachmentIndex}`}
                                  className="thread-attachment thread-attachment--static"
                                  title={attachment.filename}
                                >
                                  <PaperClipOutlined aria-hidden="true" />
                                  <span className="thread-attachment__name">
                                    {attachment.filename}
                                  </span>
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </li>
                      {index === lastNewThreadIndex &&
                      lastNewThreadIndex < threadItems.length - 1 ? (
                        <li
                          className="thread-older-sep"
                          role="separator"
                          aria-label="Mensajes anteriores"
                        >
                          Mensajes anteriores
                        </li>
                      ) : null}
                    </Fragment>
                  );
                })}
              </ol>
            )}
          </section>

          <Divider />
          <Typography.Title level={5}>Respuestas (borradores y fallidas)</Typography.Title>
          {pendingResponses.length === 0 ? (
            <Typography.Text type="secondary">
              No hay borradores ni respuestas fallidas.
            </Typography.Text>
          ) : (
            <List
              dataSource={pendingResponses}
              renderItem={(response) => (
                <List.Item
                  actions={
                    response.status === 'DRAFT' || response.status === 'FAILED'
                      ? [
                          <Popconfirm
                            key="send"
                            title="¿Enviar esta respuesta por correo?"
                            okText="Sí, enviar"
                            cancelText="Cancelar"
                            onConfirm={() => sendMutation.mutate(response.id)}
                          >
                            <Button
                              type="primary"
                              size="small"
                              loading={sendMutation.isPending}
                              disabled={!hasPermission('cases:reply')}
                            >
                              {response.status === 'FAILED' ? 'Reintentar envío' : 'Enviar'}
                            </Button>
                          </Popconfirm>,
                        ]
                      : undefined
                  }
                >
                  <List.Item.Meta
                    title={
                      <Space>
                        <span>{response.subject}</span>
                        <Tag
                          color={
                            response.status === 'SENT'
                              ? 'success'
                              : response.status === 'FAILED'
                                ? 'error'
                                : 'default'
                          }
                        >
                          {response.status === 'SENT'
                            ? 'Enviada'
                            : response.status === 'FAILED'
                              ? 'Fallida'
                              : response.status === 'PENDING_APPROVAL'
                                ? 'Pendiente de aprobación'
                                : 'Borrador'}
                        </Tag>
                      </Space>
                    }
                    description={`${response.authorName ?? 'Usuario'} · ${formatDateTime(response.sentAt)} · Para: ${response.recipients.join(', ')}${response.attachments.length > 0 ? ` · Adjuntos: ${response.attachments.map((a) => a.filename).join(', ')}` : ''}${response.failureReason ? ` · Error: ${response.failureReason}` : ''}`}
                  />
                  <Typography.Paragraph style={{ marginBottom: 0, whiteSpace: 'pre-wrap' }}>
                    {response.bodyText}
                  </Typography.Paragraph>
                </List.Item>
              )}
            />
          )}

          {hasPermission('cases:reply') && detail.status !== 'CERRADA' ? (
            <div id="case-section-reply">
              <Space direction="vertical" style={{ width: '100%', marginTop: 12 }}>
                <Select
                  allowClear
                  placeholder="Usar plantilla de respuesta (opcional)"
                  value={selectedTemplateId}
                  loading={templatesQuery.isFetching}
                  onChange={(value) => handleTemplateChange(value)}
                  options={(templatesQuery.data?.data ?? []).map((template) => ({
                    value: template.id,
                    label: template.name,
                  }))}
                />
                {appliedTemplate ? (
                  <Typography.Text type="secondary">
                    Plantilla aplicada: {appliedTemplate.name}. Si editas el asunto o el texto, el
                    borrador se guardará como respuesta libre.
                  </Typography.Text>
                ) : null}
                <Input
                  placeholder={`Asunto (predeterminado: Re: ${detail.subject})`}
                  value={responseSubject}
                  onChange={(event) => {
                    setResponseSubject(event.target.value);
                    detachTemplateIfEdited(event.target.value, responseBody);
                  }}
                />
                <Input
                  placeholder={`Destinatarios separados por coma (predeterminado: ${detail.senderEmail})`}
                  value={responseRecipients}
                  onChange={(event) => setResponseRecipients(event.target.value)}
                />
                <Input
                  placeholder="CC (opcional, separados por coma)"
                  value={responseCc}
                  onChange={(event) => setResponseCc(event.target.value)}
                />
                {(detail.emails ?? []).some((email) => email.attachments.length > 0) ? (
                  <div>
                    <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>
                      <PaperClipOutlined /> Adjuntar archivos del hilo (opcional)
                    </Typography.Text>
                    <Checkbox.Group
                      value={selectedAttachmentKeys}
                      onChange={(values) => setSelectedAttachmentKeys(values.map(String))}
                    >
                      <Space direction="vertical">
                        {(detail.emails ?? []).flatMap((email) =>
                          email.attachments.map((attachment) => (
                            <Checkbox
                              key={`${email.id}|${attachment.id}`}
                              value={`${email.id}|${attachment.id}`}
                            >
                              {attachment.filename}
                            </Checkbox>
                          )),
                        )}
                      </Space>
                    </Checkbox.Group>
                  </div>
                ) : null}
                <div>
                  <Upload
                    multiple
                    showUploadList={false}
                    customRequest={async (options) => {
                      try {
                        const response = await casesApi.uploadResponseAttachment(
                          detail.id,
                          options.file as File,
                        );
                        setUploadedRefs((current) => [...current, response.data]);
                        options.onSuccess?.(response.data as never);
                      } catch (caught) {
                        options.onError?.(
                          caught instanceof Error
                            ? caught
                            : new Error('No se pudo subir el archivo'),
                        );
                        message.error(
                          caught instanceof ApiError
                            ? caught.message
                            : 'No se pudo subir el archivo',
                        );
                      }
                    }}
                  >
                    <Button icon={<UploadOutlined />}>Adjuntar archivo nuevo</Button>
                  </Upload>
                  {uploadedRefs.length > 0 ? (
                    <Space wrap style={{ marginTop: 8 }}>
                      {uploadedRefs.map((upload) => (
                        <Tag
                          key={upload.storageKey}
                          closable
                          onClose={() =>
                            setUploadedRefs((current) =>
                              current.filter((entry) => entry.storageKey !== upload.storageKey),
                            )
                          }
                        >
                          {upload.filename} ({formatBytes(upload.sizeBytes)})
                        </Tag>
                      ))}
                    </Space>
                  ) : null}
                  <Typography.Text type="secondary" style={{ display: 'block', marginTop: 4 }}>
                    Máx. 10 MB por archivo. Se guardan como blobs y viajan con el envío.
                  </Typography.Text>
                </div>
                <Input.TextArea
                  rows={4}
                  placeholder="Texto de la respuesta"
                  value={responseBody}
                  onChange={(event) => {
                    setResponseBody(event.target.value);
                    detachTemplateIfEdited(responseSubject, event.target.value);
                  }}
                />
                <Button
                  type="primary"
                  disabled={!responseBody.trim()}
                  loading={responseMutation.isPending}
                  onClick={() => responseMutation.mutate()}
                >
                  Guardar borrador
                </Button>
                <Typography.Text type="secondary">
                  El envío por SMTP se hace desde el botón Enviar de cada borrador.
                </Typography.Text>
              </Space>
            </div>
          ) : null}

          <Divider />
          <Typography.Title level={5}>Notas y descripción</Typography.Title>
          {detail.notes.length === 0 ? (
            <Typography.Text type="secondary">Sin notas registradas.</Typography.Text>
          ) : (
            <List
              dataSource={detail.notes}
              renderItem={(note) => (
                <List.Item>
                  <List.Item.Meta
                    title={note.authorName ?? 'Usuario'}
                    description={formatDateTime(note.createdAt)}
                  />
                  <Typography.Paragraph style={{ marginBottom: 0 }}>
                    {note.body}
                  </Typography.Paragraph>
                </List.Item>
              )}
            />
          )}

          {hasPermission('cases:note') && detail.status !== 'CERRADA' ? (
            <Space direction="vertical" style={{ width: '100%', marginTop: 12 }}>
              <Input.TextArea
                rows={3}
                placeholder="Agregar una nota interna"
                value={noteBody}
                onChange={(event) => setNoteBody(event.target.value)}
              />
              <Button
                disabled={!noteBody.trim()}
                loading={noteMutation.isPending}
                onClick={() => noteMutation.mutate()}
              >
                Agregar nota
              </Button>
            </Space>
          ) : null}

          <Divider />
          <Typography.Title level={5}>Historial</Typography.Title>
          <List
            dataSource={detail.events}
            renderItem={(event) => (
              <List.Item>
                <List.Item.Meta
                  title={event.eventType}
                  description={`${formatDateTime(event.occurredAt)}${event.actorRole ? ` · ${event.actorRole}` : ''}`}
                />
              </List.Item>
            )}
          />

          <EmailViewerModal
            caseId={detail.id}
            email={detail.emails.find((email) => email.id === viewingEmailId) ?? viewingOutbound}
            onClose={() => {
              setViewingEmailId(null);
              setViewingOutbound(null);
            }}
          />
        </div>
      )}
    </Drawer>
  );
}
