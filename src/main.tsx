import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import LoginGate from './components/LoginGate.tsx'
import { finishLogin } from './api/wclAuth.ts'

finishLogin().then(loginError => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <LoginGate initialError={loginError}>
        <App />
      </LoginGate>
    </StrictMode>,
  )
})
