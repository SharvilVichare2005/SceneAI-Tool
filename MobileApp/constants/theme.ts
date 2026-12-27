/**
 * Enhanced color theme for dark and light modes
 * Premium design with modern color palette
 */

import { Platform } from 'react-native';

const tintColorLight = '#2456cb'; // Indigo
const tintColorDark = '#92b6ff';  // Light indigo

export const Colors = {
  light: {
    text: '#14213b',
    textSecondary: '#596b83',
    background: '#f4f7fb',
    backgroundSecondary: '#f4f7fb',
    card: '#FFFFFF',
    cardBorder: '#dce3ee',
    tint: tintColorLight,
    icon: '#596b83',
    tabIconDefault: '#94A3B8',
    tabIconSelected: tintColorLight,
    primary: '#2456cb',
    primaryLight: '#9bbaff',
    success: '#059e94',
    warning: '#F59E0B',
    error: '#EF4444',
    border: '#dce3ee',
    shadow: 'rgba(0, 0, 0, 0.1)',
    buttonBackground: '#2456cb',
    buttonText: '#FFFFFF',
    overlay: 'rgba(0, 0, 0, 0.5)',
  },
  dark: {
    text: '#ebf2ff',
    textSecondary: '#94A3B8',
    background: '#0c1426',
    backgroundSecondary: '#152137',
    card: '#152137',
    cardBorder: '#293852',
    tint: tintColorDark,
    icon: '#94A3B8',
    tabIconDefault: '#64748B',
    tabIconSelected: tintColorDark,
    primary: '#92b6ff',
    primaryLight: '#2456cb',
    success: '#34D399',
    warning: '#FBBF24',
    error: '#F87171',
    border: '#293852',
    shadow: 'rgba(0, 0, 0, 0.3)',
    buttonBackground: '#92b6ff',
    buttonText: '#0c1426',
    overlay: 'rgba(0, 0, 0, 0.7)',
  },
};

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    serif: "Georgia, 'Times New Roman', serif",
    rounded: "'SF Pro Rounded', 'Hiragino Maru Gothic ProN', Meiryo, 'MS PGothic', sans-serif",
    mono: "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  },
});
