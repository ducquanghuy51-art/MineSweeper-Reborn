import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ducquanghuy51.minesweeperreborn',
  appName: 'MineSweeper Reborn',
  webDir: 'dist',
  backgroundColor: '#0b1120',
  plugins: { SystemBars: { style: 'DARK' } },
};

export default config;
