import type { ThemeConfig } from 'antd';

// Tokens del sistema de diseño persistido en
// design-system/plataforma-pqr-discol/MASTER.md (ui-ux-pro-max), adaptados a
// la identidad vigente (ADR-008): cuerpo en Inter; titulares en Archivo
// (ver regla de tipografía en styles/global.css).
export const themeTokens = {
  background: '#F2F7F9',
  surface: '#FFFFFF',
  border: '#E2E8F0',
  tableHeader: '#F1F5F9',
  text: '#0F172A',
  textStrong: '#020617',
  textSecondary: '#475569',
  primary: '#0D9488',
  navy: '#0B1220',
  navySoft: '#16233A',
  successBg: '#DCFCE7',
  successText: '#166534',
  warningBg: '#FEF3C7',
  warningText: '#92400E',
  dangerBg: '#FEE2E2',
  dangerText: '#991B1B',
} as const;

export const antdTheme: ThemeConfig = {
  token: {
    colorPrimary: themeTokens.primary,
    colorInfo: themeTokens.primary,
    colorLink: themeTokens.primary,
    colorSuccess: themeTokens.successText,
    colorWarning: themeTokens.warningText,
    colorError: themeTokens.dangerText,
    colorBgLayout: themeTokens.background,
    colorBgContainer: themeTokens.surface,
    colorText: themeTokens.text,
    colorTextHeading: themeTokens.textStrong,
    colorTextSecondary: themeTokens.textSecondary,
    colorBorder: themeTokens.border,
    colorBorderSecondary: themeTokens.border,
    colorFillAlter: '#F8FAFC',
    borderRadius: 12,
    borderRadiusLG: 16,
    controlHeight: 44,
    fontFamily:
      "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    fontSize: 16,
    lineHeight: 1.5,
    boxShadowTertiary: '0 1px 2px rgba(15, 23, 42, 0.05), 0 8px 24px rgba(15, 23, 42, 0.06)',
    motionDurationMid: '0.2s',
  },
  components: {
    Layout: {
      headerBg: themeTokens.surface,
      bodyBg: themeTokens.background,
      siderBg: themeTokens.navy,
      triggerBg: themeTokens.navySoft,
      headerHeight: 64,
      headerPadding: '0 32px',
    },
    Menu: {
      darkItemBg: themeTokens.navy,
      darkItemColor: '#CBD5E1',
      darkItemHoverBg: themeTokens.navySoft,
      darkItemSelectedBg: themeTokens.primary,
      darkItemSelectedColor: '#FFFFFF',
      itemBorderRadius: 10,
      itemMarginInline: 12,
      itemHeight: 44,
      fontSize: 15,
      fontWeightStrong: 600,
    },
    Card: {
      borderRadiusLG: 14,
      headerFontSize: 16,
    },
    Table: {
      headerBg: themeTokens.tableHeader,
      headerColor: themeTokens.textSecondary,
      rowHoverBg: '#F0F9FF',
      cellPaddingBlock: 12,
      cellPaddingInline: 16,
      fontSize: 15,
    },
    Button: {
      fontWeight: 600,
      primaryShadow: 'none',
      defaultShadow: 'none',
      dangerShadow: 'none',
    },
    Input: {
      controlHeightLG: 48,
    },
    Select: {
      controlHeightLG: 48,
    },
    Tabs: {
      inkBarColor: themeTokens.primary,
      titleFontSize: 15,
    },
    Tag: {
      borderRadiusSM: 999,
    },
    Modal: {
      borderRadiusLG: 16,
    },
    Drawer: {
      paddingLG: 24,
    },
  },
};
