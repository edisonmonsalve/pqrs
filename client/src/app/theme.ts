import type { ThemeConfig } from 'antd';

export const themeTokens = {
  background: '#F6F7F9',
  surface: '#FFFFFF',
  border: '#E2E8F0',
  tableHeader: '#F1F5F9',
  text: '#0F172A',
  textSecondary: '#475569',
  primary: '#0B5CAD',
  primaryDark: '#083F78',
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
    colorSuccess: themeTokens.successText,
    colorWarning: themeTokens.warningText,
    colorError: themeTokens.dangerText,
    colorBgLayout: themeTokens.background,
    colorBgContainer: themeTokens.surface,
    colorText: themeTokens.text,
    colorTextSecondary: themeTokens.textSecondary,
    colorBorder: themeTokens.border,
    colorBorderSecondary: themeTokens.border,
    borderRadius: 8,
    controlHeight: 40,
    fontFamily:
      "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    fontSize: 15,
  },
  components: {
    Layout: {
      headerBg: themeTokens.surface,
      bodyBg: themeTokens.background,
      headerHeight: 64,
      headerPadding: '0 32px',
    },
    Card: {
      borderRadiusLG: 12,
    },
    Table: {
      headerBg: themeTokens.tableHeader,
      headerColor: themeTokens.textSecondary,
      rowHoverBg: '#F8FAFC',
    },
    Button: {
      fontWeight: 600,
      primaryShadow: 'none',
    },
  },
};
