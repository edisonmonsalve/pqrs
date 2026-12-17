import { HomeOutlined, ReloadOutlined } from '@ant-design/icons';
import { Button, Result, Space, Typography } from 'antd';
import { isRouteErrorResponse, Link, useRouteError } from 'react-router-dom';

function errorMessage(error: unknown): string {
  if (isRouteErrorResponse(error)) {
    const data = error.data;
    if (typeof data === 'string' && data.trim()) return data;
    if (data && typeof data === 'object' && 'message' in data) {
      const message = (data as { message?: unknown }).message;
      if (typeof message === 'string' && message.trim()) return message;
    }
    return `${error.status} ${error.statusText}`.trim();
  }
  if (error instanceof Error && error.message.trim()) return error.message;
  if (typeof error === 'string' && error.trim()) return error;
  return 'Ocurrió un error inesperado al cargar esta vista.';
}

export function RouteErrorPage() {
  const error = useRouteError();
  const routeResponse = isRouteErrorResponse(error) ? error : null;
  const status =
    routeResponse?.status === 404 ? '404' : routeResponse?.status === 403 ? '403' : 'error';
  const title =
    status === '404'
      ? 'Esta página no existe'
      : status === '403'
        ? 'No tienes acceso a esta vista'
        : 'Algo salió mal';
  const subTitle =
    status === '404'
      ? 'La ruta solicitada no existe o fue movida.'
      : status === '403'
        ? 'Tu cuenta no tiene permisos para ver este contenido.'
        : 'No pudimos mostrar esta pantalla. Puedes reintentar o volver a la bandeja.';

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
      }}
    >
      <Result
        status={status}
        title={title}
        subTitle={subTitle}
        extra={
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Space wrap style={{ justifyContent: 'center' }}>
              <Button
                type="primary"
                icon={<ReloadOutlined />}
                onClick={() => {
                  window.location.reload();
                }}
              >
                Reintentar
              </Button>
              <Link to="/casos">
                <Button icon={<HomeOutlined />}>Ir a la bandeja</Button>
              </Link>
            </Space>
            {status === 'error' ? (
              <Typography.Paragraph
                type="secondary"
                style={{ margin: 0, fontSize: 12, textAlign: 'center' }}
              >
                <Typography.Text type="secondary" code>
                  {errorMessage(error)}
                </Typography.Text>
              </Typography.Paragraph>
            ) : null}
          </Space>
        }
      />
    </div>
  );
}
