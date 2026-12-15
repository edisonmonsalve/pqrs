import { Segmented } from 'antd';
import { useMemo } from 'react';
import { addDays, bogotaToday } from '../../shared/api/reports.api';
import { formatCalendarDate } from '../admin/date-utils';

export interface ReportPeriod {
  from: string;
  to: string;
  preset: string;
}

const PRESETS = [
  { value: '7', label: '7 días', days: 7 },
  { value: '30', label: '30 días', days: 30 },
  { value: '90', label: '90 días', days: 90 },
  { value: '365', label: 'Año', days: 365 },
] as const;

interface PeriodSelectorProps {
  value: ReportPeriod;
  onChange(period: ReportPeriod): void;
}

/** Selector de período para tablero/informes; el servidor resuelve las fechas. */
export function PeriodSelector({ value, onChange }: PeriodSelectorProps) {
  const options = useMemo(
    () => PRESETS.map((preset) => ({ value: preset.value, label: preset.label })),
    [],
  );

  return (
    <div className="period-selector">
      <Segmented
        aria-label="Período del informe"
        options={options}
        value={value.preset}
        onChange={(preset) => {
          const found = PRESETS.find((item) => item.value === preset);
          if (!found) return;
          const to = bogotaToday();
          onChange({ from: addDays(to, -(found.days - 1)), to, preset: found.value });
        }}
      />
      <span className="period-selector__range" aria-live="polite">
        {formatCalendarDate(value.from)} – {formatCalendarDate(value.to)}
      </span>
    </div>
  );
}

export function defaultPeriod(): ReportPeriod {
  const to = bogotaToday();
  return { from: addDays(to, -29), to, preset: '30' };
}
