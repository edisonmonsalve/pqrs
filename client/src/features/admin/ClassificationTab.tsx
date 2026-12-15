import {
  DeleteOutlined,
  ExperimentOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import {
  DEFAULT_CLASSIFICATION_PARAMS,
  type ClassificationParams,
  type ClassificationPreviewResult,
} from '@pqr/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Divider,
  Form,
  Input,
  InputNumber,
  Popconfirm,
  Space,
  Switch,
  Tag,
  Typography,
} from 'antd';
import { useEffect, useState } from 'react';
import { casesApi } from '../../shared/api/cases.api';
import { ApiError } from '../../shared/api/http';

interface BrandFormValue {
  code: string;
  brand: string;
  domainsText: string;
}

interface TypeFormValue {
  code: string;
  strongText: string;
  mediumText: string;
}

interface ClassificationFormValues {
  clientMinScore: number;
  typeMinScore: number;
  weights: { domain: number; form: number; mailbox: number; mentionCap: number };
  formSignalEnabled: boolean;
  autoAssignEnabled: boolean;
  autoCloseOnSend: boolean;
  brands: BrandFormValue[];
  types: TypeFormValue[];
}

interface PreviewFormValues {
  subject: string;
  bodyText: string;
  fromEmail: string;
  hasPolicyForm: boolean;
}

function splitWords(text: string): string[] {
  return text
    .split(/[\n,;]+/)
    .map((word) => word.trim())
    .filter(Boolean);
}

function toFormValues(params: ClassificationParams): ClassificationFormValues {
  return {
    clientMinScore: params.clientMinScore,
    typeMinScore: params.typeMinScore,
    weights: params.weights,
    formSignalEnabled: params.formSignalEnabled,
    autoAssignEnabled: params.autoAssignEnabled,
    autoCloseOnSend: params.autoCloseOnSend,
    brands: params.brands.map((brand) => ({
      code: brand.code,
      brand: brand.brand,
      domainsText: brand.domains.join(', '),
    })),
    types: params.types.map((type) => ({
      code: type.code,
      strongText: type.strong.join('\n'),
      mediumText: type.medium.join('\n'),
    })),
  };
}

function toParams(values: ClassificationFormValues): ClassificationParams {
  return {
    clientMinScore: values.clientMinScore,
    typeMinScore: values.typeMinScore,
    weights: values.weights,
    formSignalEnabled: values.formSignalEnabled,
    autoAssignEnabled: values.autoAssignEnabled,
    autoCloseOnSend: values.autoCloseOnSend,
    brands: values.brands.map((brand) => ({
      code: brand.code.trim().toUpperCase(),
      brand: brand.brand.trim().toLowerCase(),
      domains: splitWords(brand.domainsText).map((domain) => domain.toLowerCase()),
    })),
    types: values.types.map((type) => ({
      code: type.code.trim().toUpperCase(),
      strong: splitWords(type.strongText),
      medium: splitWords(type.mediumText),
    })),
  };
}

export function ClassificationTab() {
  const [form] = Form.useForm<ClassificationFormValues>();
  const [previewForm] = Form.useForm<PreviewFormValues>();
  const [error, setError] = useState<string | null>(null);
  const [previewResult, setPreviewResult] = useState<ClassificationPreviewResult | null>(null);
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();

  const paramsQuery = useQuery({
    queryKey: ['classification-params'],
    queryFn: () => casesApi.classificationParams(),
  });

  useEffect(() => {
    if (paramsQuery.data?.data) {
      form.setFieldsValue(toFormValues(paramsQuery.data.data));
      setError(null);
    }
  }, [paramsQuery.data, form]);

  const saveMutation = useMutation({
    mutationFn: (params: ClassificationParams) => casesApi.updateClassificationParams(params),
    onSuccess: async () => {
      message.success('Parámetros de clasificación guardados');
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['classification-params'] });
    },
    onError: (caught) => {
      setError(
        caught instanceof ApiError ? caught.message : 'No se pudieron guardar los parámetros',
      );
    },
  });

  const previewMutation = useMutation({
    mutationFn: (input: { params: ClassificationParams; sample: PreviewFormValues }) =>
      casesApi.previewClassification(input),
    onSuccess: (response) => setPreviewResult(response.data),
    onError: (caught) => {
      setPreviewResult(null);
      message.error(
        caught instanceof ApiError ? caught.message : 'No se pudo ejecutar la vista previa',
      );
    },
  });

  async function handleSave(): Promise<void> {
    const values = await form.validateFields();
    saveMutation.mutate(toParams(values));
  }

  async function handlePreview(): Promise<void> {
    const values = await form.validateFields();
    const sample = await previewForm.validateFields();
    previewMutation.mutate({ params: toParams(values), sample });
  }

  return (
    <div>
      <Alert
        type="info"
        showIcon
        message="Clasificación automática asistida (RF-07)"
        description="Estos parámetros definen cuándo un correo nuevo se clasifica solo (cliente + tipo sin ambigüedad). Los cambios aplican a correos nuevos y a la sugerencia que precarga el detalle; no reclasifican casos ya radicados."
        style={{ marginBottom: 16 }}
      />

      {paramsQuery.isError ? (
        <Alert
          type="error"
          showIcon
          message="No se pudieron cargar los parámetros vigentes"
          description={paramsQuery.error instanceof Error ? paramsQuery.error.message : undefined}
          action={
            <Button size="small" onClick={() => void paramsQuery.refetch()}>
              Reintentar
            </Button>
          }
          style={{ marginBottom: 16 }}
        />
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

      <Form<ClassificationFormValues>
        form={form}
        layout="vertical"
        requiredMark={false}
        initialValues={toFormValues(DEFAULT_CLASSIFICATION_PARAMS)}
      >
        <Card title="Umbrales y pesos de las señales" style={{ marginBottom: 16 }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: 16,
            }}
          >
            <Form.Item
              label="Puntaje mínimo de cliente"
              name="clientMinScore"
              rules={[{ required: true, message: 'Ingresa el umbral' }]}
              extra="Gana la marca con más puntaje si supera este valor sin empate."
            >
              <InputNumber min={1} max={20} precision={0} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item
              label="Puntaje mínimo de tipo"
              name="typeMinScore"
              rules={[{ required: true, message: 'Ingresa el umbral' }]}
              extra="Una palabra fuerte vale 3; una media en cuerpo vale 1."
            >
              <InputNumber min={1} max={20} precision={0} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item
              label="Peso: dominio del remitente"
              name={['weights', 'domain']}
              rules={[{ required: true }]}
            >
              <InputNumber min={0} max={20} precision={0} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item
              label="Peso: formulario con póliza"
              name={['weights', 'form']}
              rules={[{ required: true }]}
            >
              <InputNumber min={0} max={20} precision={0} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item
              label="Peso: buzón destino"
              name={['weights', 'mailbox']}
              rules={[{ required: true }]}
            >
              <InputNumber min={0} max={20} precision={0} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item
              label="Tope por menciones de marca"
              name={['weights', 'mentionCap']}
              rules={[{ required: true }]}
              extra="Asunto cuenta doble (×2) hasta este tope."
            >
              <InputNumber min={0} max={20} precision={0} style={{ width: '100%' }} />
            </Form.Item>
          </div>
          <Form.Item
            label="Señal de formulario (póliza extraída suma a Acuacar)"
            name="formSignalEnabled"
            valuePropName="checked"
          >
            <Switch />
          </Form.Item>
          <Form.Item
            label="Asignación automática por menor carga al clasificar"
            name="autoAssignEnabled"
            valuePropName="checked"
            extra="Tras clasificar un caso sin responsable, lo asigna al usuario activo asignable con menos casos abiertos."
          >
            <Switch />
          </Form.Item>
          <Form.Item
            label="Cierre automático al enviar la respuesta"
            name="autoCloseOnSend"
            valuePropName="checked"
            extra="Al enviar con éxito, el caso pasa a Cerrada sin gesto manual (RF-22). Si el ciudadano responde, el caso se reabre solo."
          >
            <Switch />
          </Form.Item>
        </Card>

        <Card title="Marcas por cliente" style={{ marginBottom: 16 }}>
          <Form.List name="brands">
            {(fields, { add, remove }) => (
              <>
                {fields.map((field) => (
                  <div
                    key={field.key}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '110px 1fr 2fr 40px',
                      gap: 12,
                      alignItems: 'start',
                    }}
                  >
                    <Form.Item
                      {...field}
                      label="Código"
                      name={[field.name, 'code']}
                      rules={[{ required: true, message: 'Código (ej. ACU)' }]}
                    >
                      <Input placeholder="ACU" />
                    </Form.Item>
                    <Form.Item
                      {...field}
                      label="Marca"
                      name={[field.name, 'brand']}
                      rules={[{ required: true, message: 'Marca en minúsculas' }]}
                    >
                      <Input placeholder="acuacar" />
                    </Form.Item>
                    <Form.Item
                      {...field}
                      label="Dominios (separados por coma)"
                      name={[field.name, 'domainsText']}
                    >
                      <Input placeholder="acuacar.com, correo.acuacar.com" />
                    </Form.Item>
                    <Button
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      aria-label="Quitar marca"
                      style={{ marginTop: 30 }}
                      onClick={() => remove(field.name)}
                    />
                  </div>
                ))}
                <Button
                  type="dashed"
                  icon={<PlusOutlined />}
                  onClick={() => add({ code: '', brand: '', domainsText: '' })}
                >
                  Agregar marca
                </Button>
              </>
            )}
          </Form.List>
        </Card>

        <Card title="Léxico por tipo de PQR" style={{ marginBottom: 16 }}>
          <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
            Una palabra o frase por línea. Las **fuertes** nombran el proceso («queja», «reclamo»);
            las **medias** solo corroboran. Evita palabras de plantilla («solicitud»,
            «información»): clasificarían todo el correo entrante.
          </Typography.Text>
          <Form.List name="types">
            {(fields) => (
              <>
                {fields.map((field) => (
                  <div key={field.key}>
                    <Form.Item name={[field.name, 'code']} hidden>
                      <Input />
                    </Form.Item>
                    <Typography.Text strong style={{ color: '#F0FDF9' }}>
                      Tipo {form.getFieldValue(['types', field.name, 'code'])}
                    </Typography.Text>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr',
                        gap: 16,
                        marginTop: 8,
                      }}
                    >
                      <Form.Item
                        label="Palabras fuertes"
                        name={[field.name, 'strongText']}
                        extra="Valen 3 en asunto o cuerpo."
                      >
                        <Input.TextArea rows={4} placeholder={'queja\ninconformidad'} />
                      </Form.Item>
                      <Form.Item
                        label="Palabras medias"
                        name={[field.name, 'mediumText']}
                        extra="Valen 2 en asunto y 1 en cuerpo; nunca bastan solas en el cuerpo."
                      >
                        <Input.TextArea rows={4} placeholder={'mal servicio\nmala atencion'} />
                      </Form.Item>
                    </div>
                    <Divider />
                  </div>
                ))}
              </>
            )}
          </Form.List>
        </Card>
      </Form>

      <Space wrap style={{ marginBottom: 16 }}>
        <Button type="primary" loading={saveMutation.isPending} onClick={() => void handleSave()}>
          Guardar parámetros
        </Button>
        <Popconfirm
          title="¿Restablecer los valores por defecto?"
          description="Se perderán los ajustes actuales (deberás guardar para aplicarlos)."
          okText="Restablecer"
          cancelText="Cancelar"
          onConfirm={() => {
            form.setFieldsValue(toFormValues(DEFAULT_CLASSIFICATION_PARAMS));
            setPreviewResult(null);
          }}
        >
          <Button icon={<ReloadOutlined />}>Restablecer valores por defecto</Button>
        </Popconfirm>
      </Space>

      <Card title="Vista previa asistida">
        <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
          Prueba los parámetros actuales (sin guardar) contra un correo de ejemplo.
        </Typography.Text>
        <Form<PreviewFormValues>
          form={previewForm}
          layout="vertical"
          requiredMark={false}
          initialValues={{ hasPolicyForm: false }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <Form.Item label="Asunto" name="subject">
              <Input placeholder="Queja por el servicio" />
            </Form.Item>
            <Form.Item label="Remitente" name="fromEmail">
              <Input placeholder="formularios@acuacar.com" />
            </Form.Item>
          </div>
          <Form.Item label="Cuerpo del mensaje" name="bodyText">
            <Input.TextArea rows={4} placeholder="Presento una queja por la atención recibida…" />
          </Form.Item>
          <Form.Item
            label="Trae formulario con póliza (RF-03)"
            name="hasPolicyForm"
            valuePropName="checked"
          >
            <Switch />
          </Form.Item>
        </Form>

        <Button
          icon={<ExperimentOutlined />}
          loading={previewMutation.isPending}
          onClick={() => void handlePreview()}
        >
          Probar sugerencia
        </Button>

        {previewResult ? (
          <div style={{ marginTop: 16 }}>
            <Space wrap>
              <Tag color={previewResult.clientCode ? 'success' : 'default'}>
                Cliente: {previewResult.clientCode ?? 'sin sugerencia'}
              </Tag>
              <Tag color={previewResult.pqrTypeCode ? 'success' : 'default'}>
                Tipo: {previewResult.pqrTypeCode ?? 'sin sugerencia'}
              </Tag>
            </Space>
            {previewResult.signals.length > 0 ? (
              <ul style={{ margin: '10px 0 0', paddingLeft: 18, color: '#D7E6E2' }}>
                {previewResult.signals.map((signal) => (
                  <li key={signal}>{signal}</li>
                ))}
              </ul>
            ) : (
              <Typography.Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
                Sin señales suficientes con estos parámetros.
              </Typography.Text>
            )}
          </div>
        ) : null}
      </Card>
    </div>
  );
}
