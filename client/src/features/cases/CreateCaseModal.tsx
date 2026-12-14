import { App as AntdApp, Alert, DatePicker, Form, Input, Modal, Select } from 'antd';
import type { CreateCaseInput } from '@pqr/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Dayjs } from 'dayjs';
import { useEffect, useState } from 'react';
import { ApiError } from '../../shared/api/http';
import { casesApi } from '../../shared/api/cases.api';

interface CreateCaseModalProps {
  open: boolean;
  onClose(): void;
}

type CreateCaseFormValues = Omit<CreateCaseInput, 'receivedAt'> & {
  receivedAt?: Dayjs;
};

export function CreateCaseModal({ open, onClose }: CreateCaseModalProps) {
  const [form] = Form.useForm<CreateCaseFormValues>();
  const [error, setError] = useState<string | null>(null);
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();

  const clientsQuery = useQuery({
    queryKey: ['clients'],
    queryFn: () => casesApi.clients(),
    enabled: open,
  });
  const typesQuery = useQuery({
    queryKey: ['pqr-types'],
    queryFn: () => casesApi.pqrTypes(),
    enabled: open,
  });

  useEffect(() => {
    if (open) {
      form.resetFields();
      setError(null);
    }
  }, [open, form]);

  const mutation = useMutation({
    mutationFn: (values: CreateCaseFormValues) => {
      const input: CreateCaseInput = {
        clientId: values.clientId,
        pqrTypeId: values.pqrTypeId,
        subject: values.subject,
        senderEmail: values.senderEmail,
        ...(values.senderName ? { senderName: values.senderName } : {}),
        ...(values.receivedAt ? { receivedAt: values.receivedAt.toISOString() } : {}),
        ...(values.description ? { description: values.description } : {}),
      };
      return casesApi.create(input);
    },
    onSuccess: async (response) => {
      message.success(`Caso radicado correctamente: ${response.data.radicado ?? ''}`.trim());
      await queryClient.invalidateQueries({ queryKey: ['cases'] });
      onClose();
    },
    onError: (caught) => {
      setError(caught instanceof ApiError ? caught.message : 'No se pudo radicar el caso');
    },
  });

  return (
    <Modal
      title="Radicar caso"
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText="Radicar caso"
      cancelText="Cancelar"
      confirmLoading={mutation.isPending}
      width={640}
      destroyOnHidden
    >
      <p style={{ marginTop: 0, color: '#475569' }}>
        Radicación manual provisional. El plazo y la meta interna se calculan con las reglas
        parametrizadas vigentes (días hábiles, sin festivos cargados hasta validarlos con Discol).
      </p>

      {error ? (
        <Alert
          type="error"
          showIcon
          message={error}
          closable
          onClose={() => setError(null)}
          style={{ marginBottom: 16 }}
        />
      ) : null}

      <Form<CreateCaseFormValues>
        form={form}
        layout="vertical"
        requiredMark={false}
        onFinish={(values) => mutation.mutate(values)}
      >
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <Form.Item
            label="Cliente"
            name="clientId"
            rules={[{ required: true, message: 'Selecciona el cliente' }]}
          >
            <Select
              placeholder="Selecciona el cliente"
              loading={clientsQuery.isFetching}
              options={(clientsQuery.data?.data ?? []).map((client) => ({
                value: client.id,
                label: client.name,
              }))}
            />
          </Form.Item>

          <Form.Item
            label="Tipo de PQR"
            name="pqrTypeId"
            rules={[{ required: true, message: 'Selecciona el tipo de PQR' }]}
          >
            <Select
              placeholder="Selecciona el tipo"
              loading={typesQuery.isFetching}
              options={(typesQuery.data?.data ?? []).map((type) => ({
                value: type.id,
                label: type.name,
              }))}
            />
          </Form.Item>
        </div>

        <Form.Item
          label="Asunto"
          name="subject"
          rules={[
            { required: true, message: 'Ingresa el asunto' },
            { min: 5, message: 'El asunto debe tener al menos 5 caracteres' },
            { max: 500, message: 'El asunto no puede superar 500 caracteres' },
          ]}
        >
          <Input placeholder="Asunto de la solicitud" />
        </Form.Item>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <Form.Item
            label="Correo del peticionario"
            name="senderEmail"
            rules={[
              { required: true, message: 'Ingresa el correo del peticionario' },
              { type: 'email', message: 'Ingresa un correo válido' },
            ]}
          >
            <Input placeholder="nombre@correo.com" />
          </Form.Item>

          <Form.Item
            label="Nombre del peticionario"
            name="senderName"
            rules={[{ max: 160, message: 'El nombre no puede superar 160 caracteres' }]}
          >
            <Input placeholder="Nombre y apellidos (opcional)" />
          </Form.Item>
        </div>

        <Form.Item label="Fecha de recepción" name="receivedAt">
          <DatePicker showTime style={{ width: '100%' }} placeholder="Ahora, si se omite" />
        </Form.Item>

        <Form.Item
          label="Descripción"
          name="description"
          rules={[{ max: 20000, message: 'La descripción no puede superar 20000 caracteres' }]}
        >
          <Input.TextArea rows={5} placeholder="Detalle de la solicitud (opcional)" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
