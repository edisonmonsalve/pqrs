import { Empty, Tag, Typography } from 'antd';

interface ModulePlaceholderProps {
  title: string;
  version: string;
  description: string;
}

export function ModulePlaceholder({ title, version, description }: ModulePlaceholderProps) {
  return (
    <div>
      <Typography.Title level={2} className="page-title">
        {title}
      </Typography.Title>
      <Typography.Paragraph className="page-subtitle">{description}</Typography.Paragraph>
      <div className="module-placeholder">
        <Empty
          description={
            <span>
              Este módulo se habilita en <Tag color="blue">{version}</Tag>
            </span>
          }
        />
      </div>
    </div>
  );
}
