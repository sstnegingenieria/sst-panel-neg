import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { registrarAvisoVersionNueva } from './utils/cargaPerezosa'

// Chunk perezoso que ya no existe tras un deploy → aviso accionable (sin
// recarga automática). La envoltura importarModulo cubre el import() mismo;
// este listener cubre los preloads de Vite.
registrarAvisoVersionNueva()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
