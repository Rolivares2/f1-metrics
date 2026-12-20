import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Onda al pulsar, como en Material Design.
document.addEventListener('pointerdown', (e) => {
  const el = (e.target as Element).closest<HTMLElement>('.btn, .link, .tab, .pick, .segmented button, .icon-button')
  if (!el) return
  const box = el.getBoundingClientRect()
  const size = Math.max(box.width, box.height) * 2
  const wave = document.createElement('span')
  wave.className = 'ripple'
  wave.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - box.left - size / 2}px;top:${e.clientY - box.top - size / 2}px`
  el.append(wave)
  setTimeout(() => wave.remove(), 500)
})
