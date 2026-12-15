import {
  CalendarOutlined,
  FieldTimeOutlined,
  FileTextOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import type { Permission } from '@pqr/shared';
import { Card, Result, Tabs, Typography } from 'antd';
import { useState, type ReactNode } from 'react';
import { useAuth } from '../app/AuthProvider';
import { ClientsTab } from '../features/admin/ClientsTab';
import { HolidaysTab } from '../features/admin/HolidaysTab';
import { PqrTypesTab } from '../features/admin/PqrTypesTab';
import { SlaRulesTab } from '../features/admin/SlaRulesTab';

type CatalogTabKey = 'clients' | 'pqr-types' | 'sla-rules' | 'holidays';

const TAB_CONFIG: ReadonlyArray<{
  key: CatalogTabKey;
  label: string;
  permission: Permission;
  icon: ReactNode;
  content: ReactNode;
}> = [
  {
    key: 'clients',
    label: 'Clientes',
    permission: 'admin:clients',
    icon: <TeamOutlined />,
    content: <ClientsTab />,
  },
  {
    key: 'pqr-types',
    label: 'Tipos de PQR',
    permission: 'admin:types',
    icon: <FileTextOutlined />,
    content: <PqrTypesTab />,
  },
  {
    key: 'sla-rules',
    label: 'Plazos SLA',
    permission: 'admin:sla',
    icon: <FieldTimeOutlined />,
    content: <SlaRulesTab />,
  },
  {
    key: 'holidays',
    label: 'Festivos',
    permission: 'admin:holidays',
    icon: <CalendarOutlined />,
    content: <HolidaysTab />,
  },
];

export function AdminCatalogsPage() {
  const { hasPermission } = useAuth();
  const [selectedKey, setSelectedKey] = useState<CatalogTabKey | null>(null);

  const allowedTabs = TAB_CONFIG.filter((tab) => hasPermission(tab.permission));

  if (allowedTabs.length === 0) {
    return (
      <Result
        status="403"
        title="Acceso restringido"
        subTitle="Tu rol no tiene permiso para administrar catálogos, plazos ni festivos."
      />
    );
  }

  const activeKey =
    selectedKey && allowedTabs.some((tab) => tab.key === selectedKey)
      ? selectedKey
      : allowedTabs[0]!.key;

  return (
    <div>
      <div className="page-head">
        <span className="page-eyebrow">Administración</span>
        <Typography.Title level={2} className="page-title">
          Catálogos y plazos
        </Typography.Title>
        <Typography.Paragraph className="page-subtitle">
          Administra clientes, tipos de PQR, plazos por cliente y calendario de festivos sin cambios
          de código.
        </Typography.Paragraph>
      </div>

      <Card>
        <Tabs
          activeKey={activeKey}
          onChange={(key) => setSelectedKey(key as CatalogTabKey)}
          items={allowedTabs.map((tab) => ({
            key: tab.key,
            label: (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                {tab.icon}
                {tab.label}
              </span>
            ),
            children: tab.content,
          }))}
        />
      </Card>
    </div>
  );
}
