import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'app.panda.mobile',
  appName: 'Panda',
  webDir: 'dist',
  backgroundColor: '#fbf6f0',
  plugins: {
    LocalNotifications: { smallIcon: 'ic_stat_panda', iconColor: '#557446' },
    Keyboard: { resize: 'native', resizeOnFullScreen: true }
  },
  android: { allowMixedContent: false },
  ios: { contentInset: 'never' }
}

export default config
