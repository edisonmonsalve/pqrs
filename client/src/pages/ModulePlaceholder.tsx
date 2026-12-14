import { Card, Empty, Tag, Typography } from 'antd';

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
      <Card>
        <div style={{ padding: '48px 0' }}>
          <Empty
            description={
              <span>
                Este módulo se habilita en <Tag color="blue">{version}</Tag>
              </span>
            }
          />
        </div>
      </Card>
    </div>
  );
}
