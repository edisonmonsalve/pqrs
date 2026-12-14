import { Button, Result } from 'antd';
import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'transparent',
        padding: 24,
      }}
    >
      <Result
        status="404"
        title="404"
        subTitle="La página que buscas no existe o fue movida."
        extra={
          <Link to="/">
            <Button type="primary">Volver al inicio</Button>
          </Link>
        }
      />
    </div>
  );
}
