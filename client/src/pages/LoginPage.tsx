import { LockOutlined, MailOutlined } from '@ant-design/icons';
import type { LoginInput } from '@pqr/shared';
import { Alert, Button, Form, Input, Spin, Typography } from 'antd';
import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../app/AuthProvider';
import { ApiError } from '../shared/api/http';

interface LocationState {
  from?: string;
}

export function LoginPage() {
  const { status, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const state = location.state as LocationState | null;
  const requestedPath = state?.from ?? '';
  const from =
    requestedPath.startsWith('/') && !requestedPath.startsWith('//') ? requestedPath : '/casos';

  if (status === 'loading') {
    return (
      <div className="route-loader">
        <Spin size="large" />
      </div>
    );
  }

  if (status === 'authenticated') {
    return <Navigate to={from} replace />;
  }

  async function handleFinish(values: LoginInput): Promise<void> {
    setSubmitting(true);
    setError(null);

    try {
      await login(values);
      navigate(from, { replace: true });
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'No se pudo iniciar sesión. Inténtalo de nuevo.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-page">
      <section className="login-brand" aria-label="Presentación de la plataforma">
        <div className="login-brand__mark">Discol · PQR</div>

        <div className="login-brand__content">
          <h1>Gestión de PQR con términos claros y trazabilidad verificable.</h1>
          <p>
            Radica, asigna y responde las solicitudes de Acuacar y Surtigas desde un solo lugar, con
            evidencia de cada decisión.
          </p>
          <ul className="login-brand__list">
            <li>Radicación y plazos automáticos en días hábiles.</li>
            <li>Respuesta desde la plataforma, dentro del mismo hilo.</li>
            <li>Historial auditable de cada caso y cada envío.</li>
          </ul>
        </div>

        <div className="login-brand__footer">Acuacar · Surtigas</div>
      </section>

      <main className="login-panel">
        <div
          className="login-card"
          style={{
            background: '#FFFFFF',
            padding: 40,
            borderRadius: 16,
            border: '1px solid #E2E8F0',
            boxShadow: '0 18px 50px rgba(15, 23, 42, 0.08)',
          }}
        >
          <Typography.Title level={2} style={{ margin: 0 }}>
            Iniciar sesión
          </Typography.Title>
          <Typography.Paragraph className="login-card__subtitle">
            Ingresa con la cuenta asignada por el administrador.
          </Typography.Paragraph>

          {error ? (
            <Alert
              type="error"
              showIcon
              message={error}
              style={{ marginBottom: 20 }}
              closable
              onClose={() => setError(null)}
            />
          ) : null}

          <Form<LoginInput>
            layout="vertical"
            requiredMark={false}
            onFinish={(values) => {
              void handleFinish(values);
            }}
          >
            <Form.Item
              label="Correo electrónico"
              name="email"
              rules={[
                { required: true, message: 'Ingresa tu correo electrónico' },
                { type: 'email', message: 'Ingresa un correo válido' },
              ]}
            >
              <Input
                size="large"
                prefix={<MailOutlined style={{ color: '#94A3B8' }} />}
                placeholder="nombre@discol.com"
                autoComplete="email"
              />
            </Form.Item>

            <Form.Item
              label="Contraseña"
              name="password"
              rules={[
                { required: true, message: 'Ingresa tu contraseña' },
                { min: 12, message: 'La contraseña debe tener al menos 12 caracteres' },
              ]}
            >
              <Input.Password
                size="large"
                prefix={<LockOutlined style={{ color: '#94A3B8' }} />}
                placeholder="Tu contraseña"
                autoComplete="current-password"
              />
            </Form.Item>

            <Button
              type="primary"
              htmlType="submit"
              size="large"
              block
              loading={submitting}
              style={{ marginTop: 8 }}
            >
              Entrar
            </Button>
          </Form>

          <div className="login-card__footer">Acceso restringido a personal autorizado.</div>
        </div>
      </main>
    </div>
  );
}
