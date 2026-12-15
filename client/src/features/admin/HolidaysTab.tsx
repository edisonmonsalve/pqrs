import { DeleteOutlined, EditOutlined, PlusOutlined, UploadOutlined } from '@ant-design/icons';
import type { HolidayDto, ImportHolidaysInput } from '@pqr/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App as AntdApp,
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Table,
  Tooltip,
  type TableProps,
} from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { ApiError } from '../../shared/api/http';
import { termsApi } from '../../shared/api/terms.api';
import { formatCalendarDate, isCalendarDate, todayCalendarDate, weekdayLabel } from './date-utils';

interface HolidayFormValues {
  date: string;
  name: string;
}

interface HolidayFormModalProps {
  open: boolean;
  holiday: HolidayDto | null;
  onClose(): void;
}

function HolidayFormModal({ open, holiday, onClose }: HolidayFormModalProps) {
  const [form] = Form.useForm<HolidayFormValues>();
  const [error, setError] = useState<string | null>(null);
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (holiday) {
      form.setFieldsValue({ date: holiday.date, name: holiday.name });
    } else {
      form.resetFields();
    }
  }, [open, holiday, form]);

  const mutation = useMutation({
    mutationFn: (values: HolidayFormValues) => {
      if (holiday) {
        return termsApi.updateHoliday(holiday.date, { name: values.name });
      }
      return termsApi.createHoliday({ date: values.date, name: values.name });
    },
    onSuccess: async () => {
      message.success(
        holiday ? 'Festivo actualizado correctamente' : 'Festivo creado correctamente',
      );
      await queryClient.invalidateQueries({ queryKey: ['terms', 'holidays'] });
      onClose();
    },
    onError: (caught) => {
      setError(caught instanceof ApiError ? caught.message : 'No se pudo guardar el festivo');
    },
  });

  return (
    <Modal
      title={holiday ? 'Editar festivo' : 'Nuevo festivo'}
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText={holiday ? 'Guardar cambios' : 'Crear festivo'}
      cancelText="Cancelar"
      confirmLoading={mutation.isPending}
      width={500}
    >
      <p style={{ marginTop: 0, color: '#94A3B8' }}>
        Los festivos se excluyen del conteo de días hábiles para plazos y metas internas.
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

      <Form<HolidayFormValues>
        form={form}
        layout="vertical"
        requiredMark={false}
        onFinish={(values) => mutation.mutate(values)}
      >
        <Form.Item
          label="Fecha"
          name="date"
          extra={holiday ? 'La fecha que identifica el festivo no se puede cambiar.' : undefined}
          rules={[
            { required: true, message: 'Selecciona la fecha del festivo' },
            {
              validator: (_, value) => {
                if (!value) return Promise.resolve();
                return isCalendarDate(value)
                  ? Promise.resolve()
                  : Promise.reject(new Error('Ingresa una fecha válida (AAAA-MM-DD)'));
              },
            },
          ]}
        >
          <Input type="date" disabled={holiday !== null} />
        </Form.Item>

        <Form.Item
          label="Nombre"
          name="name"
          rules={[
            { required: true, message: 'Ingresa el nombre del festivo' },
            { min: 3, message: 'El nombre debe tener al menos 3 caracteres' },
            { max: 120, message: 'El nombre no puede superar 120 caracteres' },
          ]}
        >
          <Input placeholder="Por ejemplo Año Nuevo" autoComplete="off" />
        </Form.Item>
      </Form>
    </Modal>
  );
}

interface ImportFormValues {
  year: number;
  lines: string;
}

interface ParsedHoliday {
  date: string;
  name: string;
}

function parseHolidayLines(text: string): { holidays: ParsedHoliday[]; error: string | null } {
  const holidays: ParsedHoliday[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!.trim();
    if (!line) continue;

    const match = line.match(/^(\d{4}-\d{2}-\d{2})\s*[;,\t]\s*(.+)$/);
    if (!match) {
      return {
        holidays: [],
        error: `Línea ${index + 1}: usa el formato AAAA-MM-DD; Nombre del festivo`,
      };
    }

    const date = match[1]!;
    const name = match[2]!.trim();

    if (!isCalendarDate(date)) {
      return { holidays: [], error: `Línea ${index + 1}: la fecha ${date} no es válida` };
    }
    if (name.length < 3) {
      return {
        holidays: [],
        error: `Línea ${index + 1}: el nombre debe tener al menos 3 caracteres`,
      };
    }
    if (name.length > 120) {
      return { holidays: [], error: `Línea ${index + 1}: el nombre supera 120 caracteres` };
    }
    if (seen.has(date)) {
      return { holidays: [], error: `Línea ${index + 1}: la fecha ${date} está repetida` };
    }

    seen.add(date);
    holidays.push({ date, name });
  }

  if (holidays.length > 100) {
    return { holidays: [], error: 'El máximo es 100 festivos por importación' };
  }
  if (holidays.length === 0) {
    return { holidays: [], error: 'Ingresa al menos un festivo para importar' };
  }

  return { holidays, error: null };
}

interface ImportHolidaysModalProps {
  open: boolean;
  defaultYear: number;
  onClose(): void;
  onImported(year: number): void;
}

function ImportHolidaysModal({ open, defaultYear, onClose, onImported }: ImportHolidaysModalProps) {
  const [form] = Form.useForm<ImportFormValues>();
  const [error, setError] = useState<string | null>(null);
  const { message: toast } = AntdApp.useApp();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!open) return;
    setError(null);
    form.setFieldsValue({ year: defaultYear, lines: '' });
  }, [open, defaultYear, form]);

  const mutation = useMutation({
    mutationFn: (input: ImportHolidaysInput) => termsApi.importHolidays(input),
    onSuccess: async (response, input) => {
      const result = response.data;
      toast.success(
        `Importación completada: ${result.total} festivos (${result.created} nuevos, ${result.updated} actualizados)`,
      );
      await queryClient.invalidateQueries({ queryKey: ['terms', 'holidays'] });
      onImported(input.year);
      onClose();
    },
    onError: (caught) => {
      setError(caught instanceof ApiError ? caught.message : 'No se pudo importar el calendario');
    },
  });

  return (
    <Modal
      title="Importar festivos"
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText="Importar"
      cancelText="Cancelar"
      confirmLoading={mutation.isPending}
      width={640}
    >
      <p style={{ marginTop: 0, color: '#94A3B8' }}>
        Escribe una fecha por línea con el formato <code>AAAA-MM-DD; Nombre</code> (también se
        aceptan coma o tabulación como separador, por ejemplo al pegar desde una hoja de cálculo).
        Las fechas que ya existan actualizan su nombre; los demás festivos del año se conservan.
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

      <Form<ImportFormValues>
        form={form}
        layout="vertical"
        requiredMark={false}
        onFinish={(values) => {
          setError(null);
          const parsed = parseHolidayLines(values.lines);
          if (parsed.error) {
            setError(parsed.error);
            return;
          }
          const wrongYear = parsed.holidays.find(
            (holiday) => !holiday.date.startsWith(`${values.year}-`),
          );
          if (wrongYear) {
            setError(`La fecha ${wrongYear.date} no pertenece al año ${values.year}`);
            return;
          }
          mutation.mutate({ year: values.year, holidays: parsed.holidays });
        }}
      >
        <Form.Item
          label="Año"
          name="year"
          rules={[{ required: true, message: 'Ingresa el año de los festivos' }]}
        >
          <InputNumber
            min={2000}
            max={2100}
            precision={0}
            style={{ width: 160 }}
            aria-label="Año de los festivos"
          />
        </Form.Item>

        <Form.Item
          label="Festivos"
          name="lines"
          rules={[{ required: true, message: 'Ingresa al menos un festivo' }]}
        >
          <Input.TextArea
            rows={10}
            placeholder={`${defaultYear}-01-01; Año Nuevo\n${defaultYear}-01-12; Reyes Magos`}
            style={{ fontFamily: 'monospace' }}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}

export function HolidaysTab() {
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const initialYear = Number(todayCalendarDate().slice(0, 4));
  const [year, setYear] = useState(Number.isFinite(initialYear) ? initialYear : 2026);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<HolidayDto | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const holidaysQuery = useQuery({
    queryKey: ['terms', 'holidays', year],
    queryFn: () => termsApi.listHolidays(year),
  });

  const holidays = useMemo(() => holidaysQuery.data?.data ?? [], [holidaysQuery.data]);

  const deleteMutation = useMutation({
    mutationFn: (date: string) => termsApi.deleteHoliday(date),
    onSuccess: async () => {
      message.success('Festivo eliminado correctamente');
      await queryClient.invalidateQueries({ queryKey: ['terms', 'holidays'] });
    },
    onError: (caught) => {
      message.error(caught instanceof ApiError ? caught.message : 'No se pudo eliminar el festivo');
    },
  });

  const columns: TableProps<HolidayDto>['columns'] = [
    {
      title: 'Fecha',
      dataIndex: 'date',
      key: 'date',
      width: 210,
      render: (value: string) => (
        <div>
          <div style={{ fontWeight: 600, color: '#F0FDF9' }}>{formatCalendarDate(value)}</div>
          <div style={{ fontSize: 13, color: '#8FB3AD' }}>{weekdayLabel(value)}</div>
        </div>
      ),
    },
    {
      title: 'Festivo',
      dataIndex: 'name',
      key: 'name',
      render: (value: string) => <span style={{ color: '#F0FDF9' }}>{value}</span>,
    },
    {
      title: <span style={{ paddingLeft: 8 }}>Acciones</span>,
      key: 'actions',
      width: 130,
      align: 'right',
      render: (_, record) => (
        <div style={{ display: 'inline-flex', gap: 4 }}>
          <Tooltip title="Editar festivo">
            <Button
              type="text"
              icon={<EditOutlined />}
              aria-label={`Editar ${record.name}`}
              onClick={() => setEditing(record)}
            />
          </Tooltip>
          <Popconfirm
            title="¿Eliminar festivo?"
            description={`Se quitará ${record.name} (${formatCalendarDate(record.date)}) del calendario.`}
            okText="Eliminar"
            cancelText="Cancelar"
            okButtonProps={{
              danger: true,
              loading: deleteMutation.isPending && deleteMutation.variables === record.date,
            }}
            onConfirm={() => deleteMutation.mutate(record.date)}
          >
            <Tooltip title="Eliminar festivo">
              <Button
                type="text"
                danger
                icon={<DeleteOutlined />}
                aria-label={`Eliminar ${record.name}`}
              />
            </Tooltip>
          </Popconfirm>
        </div>
      ),
    },
  ];

  return (
    <div>
      <Alert
        type="info"
        showIcon
        message="Calendario oficial pendiente de validación"
        description="La plataforma no incluye un calendario de festivos preconfeccionado. Registra o importa los festivos aprobados por Discol/Jurídico; se excluyen del cálculo de días hábiles de los casos nuevos."
        style={{ marginBottom: 16 }}
      />

      <div className="admin-toolbar">
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <label
            htmlFor="holidays-year"
            style={{ color: '#8FB3AD', fontSize: 14, fontWeight: 600 }}
          >
            Año
          </label>
          <InputNumber
            id="holidays-year"
            min={2000}
            max={2100}
            precision={0}
            value={year}
            style={{ width: 120 }}
            onChange={(value) => {
              if (typeof value === 'number' && Number.isInteger(value)) {
                setYear(value);
              }
            }}
          />
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <Button icon={<UploadOutlined />} onClick={() => setImportOpen(true)}>
            Importar festivos
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
            Nuevo festivo
          </Button>
        </div>
      </div>

      {holidaysQuery.isError ? (
        <Alert
          type="error"
          showIcon
          message="No se pudo cargar el calendario de festivos"
          description={
            holidaysQuery.error instanceof Error ? holidaysQuery.error.message : undefined
          }
          action={
            <Button size="small" onClick={() => void holidaysQuery.refetch()}>
              Reintentar
            </Button>
          }
          style={{ marginBottom: 16 }}
        />
      ) : null}

      <Table<HolidayDto>
        rowKey="date"
        columns={columns}
        dataSource={holidays}
        loading={holidaysQuery.isFetching}
        scroll={{ x: 560 }}
        locale={{ emptyText: 'No hay festivos registrados para este año' }}
        pagination={{
          pageSize: 20,
          showSizeChanger: false,
          showTotal: (total) => `${total} ${total === 1 ? 'festivo' : 'festivos'}`,
        }}
      />

      <HolidayFormModal
        open={createOpen || editing !== null}
        holiday={editing}
        onClose={() => {
          setCreateOpen(false);
          setEditing(null);
        }}
      />

      <ImportHolidaysModal
        open={importOpen}
        defaultYear={year}
        onClose={() => setImportOpen(false)}
        onImported={(importedYear) => setYear(importedYear)}
      />
    </div>
  );
}
