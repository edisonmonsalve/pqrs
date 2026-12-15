import { theme as antdThemeAlgo, type ThemeConfig } from 'antd';

// Tokens del sistema de diseño persistido en
// design-system/plataforma-pqr-discol/MASTER.md (ui-ux-pro-max), adaptados a
// la identidad vigente (ADR-008): cuerpo en Inter; titulares en Archivo
// (ver regla de tipografía en styles/global.css).
export const themeTokens = {
  background: '#062026',
  surface: '#0C2B33',
  border: 'rgba(94, 234, 212, 0.16)',
  tableHeader: '#0C2B33',
  text: '#D7E6E2',
  textStrong: '#F0FDF9',
  textSecondary: '#8FB3AD',
  primary: '#0F766E',
  navy: '#04222B',
  navySoft: '#0C2B33',
  successBg: 'rgba(74, 222, 128, 0.14)',
  successText: '#4ADE80',
  warningBg: 'rgba(251, 191, 36, 0.14)',
  warningText: '#FBBF24',
  dangerBg: 'rgba(248, 113, 113, 0.14)',
  dangerText: '#F87171',
} as const;

export const antdTheme: ThemeConfig = {
  algorithm: antdThemeAlgo.darkAlgorithm,
  token: {
    colorPrimary: themeTokens.primary,
    colorInfo: '#2DD4BF',
    colorLink: '#5EEAD4',
    colorTextLightSolid: '#FFFFFF',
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
    colorBgElevated: '#0C2B33',
    colorFillAlter: '#0B2E36',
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
      headerBg: themeTokens.background,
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
      rowHoverBg: 'rgba(163, 230, 53, 0.08)',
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
