import { Empty, Typography } from 'antd';

interface ModulePlaceholderProps {
  title: string;
  version: string;
  description: string;
}

export function ModulePlaceholder({ title, version, description }: ModulePlaceholderProps) {
  return (
    <div>
      <div className="page-head">
        <span className="page-eyebrow">Módulo · {version}</span>
        <Typography.Title level={2} className="page-title">
          {title}
        </Typography.Title>
        <Typography.Paragraph className="page-subtitle">{description}</Typography.Paragraph>
      </div>
      <div className="module-placeholder">
        <Empty description="Este módulo se habilita en una próxima versión." />
      </div>
    </div>
  );
}
