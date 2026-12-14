import { App as AntdApp, Alert, Form, Input, Modal, Select, Switch } from 'antd';
import { ROLES, ROLE_LABELS, type Role, type UpdateUserInput, type UserDto } from '@pqr/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ApiError } from '../../shared/api/http';
import { usersApi } from '../../shared/api/users.api';

interface EditUserModalProps {
  user: UserDto | null;
  onClose(): void;
}

interface EditUserFormValues {
  fullName: string;
  role: Role;
  active: boolean;
}

export function EditUserModal({ user, onClose }: EditUserModalProps) {
  const [form] = Form.useForm<EditUserFormValues>();
  const [error, setError] = useState<string | null>(null);
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (user) {
      form.setFieldsValue({
        fullName: user.fullName,
        role: user.role,
        active: user.active,
      });
      setError(null);
    }
  }, [user, form]);

  const mutation = useMutation({
    mutationFn: (input: UpdateUserInput) => {
      if (!user) {
        throw new Error('No hay usuario seleccionado');
      }
      return usersApi.update(user.id, input);
    },
    onSuccess: async () => {
      message.success('Usuario actualizado correctamente');
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      onClose();
    },
    onError: (caught) => {
      setError(caught instanceof ApiError ? caught.message : 'No se pudo actualizar el usuario');
    },
  });

  return (
    <Modal
      title="Editar usuario"
      open={user !== null}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText="Guardar cambios"
      cancelText="Cancelar"
      confirmLoading={mutation.isPending}
      width={520}
    >
      {user ? (
        <p style={{ marginTop: 0, color: '#475569' }}>
          {user.email}
          <br />
          {user.active
            ? 'Los cambios de rol o estado cierran las sesiones activas del usuario.'
            : 'El usuario está inactivo y no puede iniciar sesión.'}
        </p>
      ) : null}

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

      <Form<EditUserFormValues>
        form={form}
        layout="vertical"
        requiredMark={false}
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
          <Input autoComplete="off" />
        </Form.Item>

        <Form.Item label="Rol" name="role" rules={[{ required: true }]}>
          <Select options={ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))} />
        </Form.Item>

        <Form.Item
          label="Usuario activo"
          name="active"
          valuePropName="checked"
          extra="Un usuario inactivo conserva su historial pero no puede iniciar sesión."
        >
          <Switch />
        </Form.Item>
      </Form>
    </Modal>
  );
}
