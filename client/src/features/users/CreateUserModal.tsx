import { App as AntdApp, Alert, Form, Input, Modal, Select } from 'antd';
import { ROLES, ROLE_LABELS, type CreateUserInput } from '@pqr/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ApiError } from '../../shared/api/http';
import { usersApi } from '../../shared/api/users.api';

interface CreateUserModalProps {
  open: boolean;
  onClose(): void;
}

export function CreateUserModal({ open, onClose }: CreateUserModalProps) {
  const [form] = Form.useForm<CreateUserInput>();
  const [error, setError] = useState<string | null>(null);
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (open) {
      form.resetFields();
      setError(null);
    }
  }, [open, form]);

  const mutation = useMutation({
    mutationFn: (input: CreateUserInput) => usersApi.create(input),
    onSuccess: async () => {
      message.success('Usuario creado correctamente');
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      onClose();
    },
    onError: (caught) => {
      setError(caught instanceof ApiError ? caught.message : 'No se pudo crear el usuario');
    },
  });

  return (
    <Modal
      title="Nuevo usuario"
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText="Crear usuario"
      cancelText="Cancelar"
      confirmLoading={mutation.isPending}
      width={520}
    >
      <p style={{ marginTop: 0, color: '#475569' }}>
        La contraseña temporal debe entregarse por un canal seguro. El usuario podrá iniciar sesión
        de inmediato.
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

      <Form<CreateUserInput>
        form={form}
        layout="vertical"
        requiredMark={false}
        initialValues={{ role: 'AUXILIAR' }}
        onFinish={(values) => {
          mutation.mutate(values);
        }}
      >
        <Form.Item
          label="Nombre completo"
          name="fullName"
          rules={[
            { required: true, message: 'Ingresa el nombre completo' },
            { min: 3, message: 'El nombre debe tener al menos 3 caracteres' },
            { max: 160, message: 'El nombre no puede superar 160 caracteres' },
          ]}
        >
          <Input placeholder="Nombre y apellidos" autoComplete="off" />
        </Form.Item>

        <Form.Item
          label="Correo electrónico"
          name="email"
          rules={[
            { required: true, message: 'Ingresa el correo electrónico' },
            { type: 'email', message: 'Ingresa un correo válido' },
          ]}
        >
          <Input placeholder="nombre@discol.com" autoComplete="off" />
        </Form.Item>

        <Form.Item label="Rol" name="role" rules={[{ required: true }]}>
          <Select options={ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))} />
        </Form.Item>

        <Form.Item
          label="Contraseña temporal"
          name="temporaryPassword"
          rules={[
            { required: true, message: 'Define una contraseña temporal' },
            { min: 12, message: 'Debe tener al menos 12 caracteres' },
            { max: 128, message: 'No puede superar 128 caracteres' },
          ]}
        >
          <Input.Password placeholder="Mínimo 12 caracteres" autoComplete="new-password" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
