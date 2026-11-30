// The bridge goes first: Panda's shared components read window.panda when they load.
import './bridge.ts'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import '../../src/renderer/src/styles/tokens.css'
import '../../src/renderer/src/styles/scrollbar.css'
import '../../src/renderer/src/companion/companion.css'
import '../../src/renderer/src/island/island.css'
import './ui/mobile.css'

createRoot(document.getElementById('root')!).render(<App />)
