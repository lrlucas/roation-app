import StatsAnalyzerPanel from './components/StatsAnalyzerPanel';
import { authMode, logout } from './api/wclAuth';

/**
 * La app muestra solo el Analizador de Stats. El resto de vistas y su menú
 * siguen en `FullApp.tsx`, fuera del build: para recuperarlas, basta importar
 * ese archivo en `main.tsx`.
 */
export default function App() {
  return (
    <div style={{
      minHeight: '100vh',
      backgroundColor: '#0d1117',
      color: '#e2e8f0',
      fontFamily: '"Inter", "Segoe UI", Arial, sans-serif',
      padding: '24px 32px',
      display: 'flex',
      flexDirection: 'column',
      gap: 20,
    }}>
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <img
            src="https://wow.zamimg.com/images/wow/icons/large/achievement_boss_archaedas.jpg"
            alt=""
            style={{ width: 36, height: 36, borderRadius: 6 }}
            onError={e => { e.currentTarget.style.display = 'none'; }}
          />
          <div>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: '#f1f5f9' }}>
              WoW Timeline Analyzer
            </h1>
            <p style={{ margin: 0, fontSize: 12, color: '#4b5563' }}>
              Powered by WarcraftLogs API v2
            </p>
          </div>
        </div>

        {authMode === 'user' && (
          <button
            onClick={logout}
            style={{
              background: 'transparent',
              border: '1px solid #2a2f3e',
              borderRadius: 6,
              color: '#94a3b8',
              cursor: 'pointer',
              fontSize: 13,
              padding: '8px 12px',
            }}
          >
            Salir de Warcraft Logs
          </button>
        )}
      </header>

      <StatsAnalyzerPanel />
    </div>
  );
}
