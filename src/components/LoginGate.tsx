import { useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { isLoggedIn, startLogin, subscribeAuth } from '../api/wclAuth';

interface LoginGateProps {
  /** Error de la vuelta del login, si lo hubo. */
  initialError: string | null;
  children: ReactNode;
}

/** Muestra la app solo con sesión de WarcraftLogs: sin ella no hay datos que pedir. */
export default function LoginGate({ initialError, children }: LoginGateProps) {
  const loggedIn = useSyncExternalStore(subscribeAuth, isLoggedIn);
  const [error, setError] = useState(initialError);

  if (loggedIn) return children;

  const handleLogin = () => {
    setError(null);
    startLogin().catch(err => setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión.'));
  };

  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 20 }}>
      <div style={{
        maxWidth: 420,
        backgroundColor: '#131720',
        border: '1px solid #2a2f3e',
        borderRadius: 12,
        padding: 28,
        textAlign: 'center',
      }}>
        <h1 style={{ margin: '0 0 8px', fontSize: 20, color: '#f1f5f9' }}>WoW Timeline Analyzer</h1>
        <p style={{ margin: '0 0 20px', fontSize: 14, lineHeight: 1.6, color: '#94a3b8' }}>
          Entra con tu cuenta de Warcraft Logs para consultar rankings y reportes.
          Las consultas cuentan para el límite de tu cuenta.
        </p>
        {error && (
          <p role="alert" style={{ margin: '0 0 16px', fontSize: 13, color: '#f87171', overflowWrap: 'anywhere' }}>
            {error}
          </p>
        )}
        <button
          onClick={handleLogin}
          style={{
            backgroundColor: '#0369a1',
            border: 'none',
            borderRadius: 6,
            color: '#fff',
            cursor: 'pointer',
            fontSize: 14,
            fontWeight: 600,
            padding: '10px 18px',
          }}
        >
          Entrar con Warcraft Logs
        </button>
      </div>
    </main>
  );
}
