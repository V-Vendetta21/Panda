import { createRoot } from 'react-dom/client'
import { Buddy } from './Buddy.tsx'
import './buddy.css'
import './stunts.css'

createRoot(document.getElementById('root')!).render(<Buddy />)
