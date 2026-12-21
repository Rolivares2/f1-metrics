import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/google-sans-flex'
import './index.css'
import { load } from './data'
import App from './App.tsx'

const chosen = load<string | null>('theme', null)
if (chosen === 'light' || chosen === 'dark') document.documentElement.dataset.theme = chosen

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
