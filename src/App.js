import React, { useState, useEffect, useRef } from 'react';
import { supabase } from './supabaseClient';
import { LoginView } from './views/LoginView';
import { ResetPasswordView } from './views/ResetPasswordView';
import { AllenatiView } from './views/AllenatiView';
import { SchedeView } from './views/SchedeView';
import { ProgressiView } from './views/ProgressiView';
import { SpotterView } from './views/SpotterView';
import { Dumbbell, BookOpen, TrendingUp, Sparkles } from 'lucide-react';
import { 
  fetchEsercizi, 
  createProfileIfNotExists, 
  fetchSchede, 
  setupSchedeListener,
  saveWorkoutLog,
  fetchWorkoutLogs
} from './services/supabaseServices';
import { Toast } from './components/UI';
import { BackStackProvider, useBackStack } from './hooks/useBackStack';
import { useSwipeBack } from './hooks/useSwipeBack';

// Aggancia il gesto swipe-back (da sinistra a destra) allo stack di back handler
const SwipeBackListener = () => {
  const backStack = useBackStack();
  const targetRef = useRef(null);
  useEffect(() => { targetRef.current = document.getElementById('app-main'); }, []);
  useSwipeBack(() => backStack?.goBack(), {
    canGoBack: () => backStack?.canGoBack(),
    targetRef,
  });
  return null;
};

// Logger che si silenzia in produzione — nessuna info nei DevTools in prod
const devLog = process.env.NODE_ENV === 'development' ? console.log : () => {};

/**
 * Legge e parsa in sicurezza un valore dal localStorage.
 * Se il valore è corrotto o mancante restituisce il fallback
 * e ripulisce la chiave dal localStorage per evitare loop di errori.
 */
const safeParseLocalStorage = (key, fallback = []) => {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw);
  } catch {
    localStorage.removeItem(key); // rimuove il dato corrotto
    return fallback;
  }
};

function App() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [activeTab, setActiveTab] = useState('allenati');
  
  const [settings, setSettings] = useState({
    theme_preference: 'Dark', 
    step_increment: 1, 
    vibration: true, 
    prep_sound: true
  });

  const [leMieSchede, setLeMieSchede] = useState([]);
  const [schedaAttiva, setSchedaAttiva] = useState(null);
  const [storicoAllenamenti, setStoricoAllenamenti] = useState([]);
  const [esercizi, setEsercizi] = useState([]);
  const [editDay, setEditDay] = useState(null);

  // Fetch esercizi da Supabase all'avvio
  useEffect(() => {
    fetchEsercizi().then(data => {
      setEsercizi(data);
      devLog(`✅ Caricati ${data.length} esercizi da Supabase`);
    });
  }, []);

  // Handler unificato per la sessione utente
  const handleUserSession = async (session) => {
    if (session?.user) {
      setUser(session.user);
      await createProfileIfNotExists(session.user.id);
      const schede = await fetchSchede(session.user.id);
      setLeMieSchede(schede);
      setSchedaAttiva(schede.find(s => s.isActive) || null);
      // Carica storico allenamenti da Supabase
      const logs = await fetchWorkoutLogs(session.user.id);
      // Merge con eventuali log in localStorage non sincronizzati
      const localLogs = safeParseLocalStorage('gym_workout_history');
      const mergedLogs = [...logs];
      localLogs.forEach(ll => {
        if (!mergedLogs.find(ml => ml.date === ll.date && ml.dayName === ll.dayName)) {
          mergedLogs.push(ll);
        }
      });
      setStoricoAllenamenti(mergedLogs);
      // Pulisci localStorage dopo la sync
      localStorage.removeItem('gym_workout_history');
    } else {
      setUser(null);
      setLeMieSchede([]);
      setSchedaAttiva(null);
    }
    setAuthLoading(false);
  };

  // Setup Auth Listener e Real-time Schede
  useEffect(() => {
    let unsubscribeSchedeListener = null;

    supabase.auth.getSession().then(({ data: { session } }) => {
      handleUserSession(session);
      if (session?.user) {
        unsubscribeSchedeListener = setupSchedeListener(session.user.id, async () => {
          const schede = await fetchSchede(session.user.id);
          setLeMieSchede(schede);
          setSchedaAttiva(schede.find(s => s.isActive) || null);
        });
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setRecoveryMode(true);
      handleUserSession(session);
    });

    return () => {
      subscription?.unsubscribe();
      if (typeof unsubscribeSchedeListener === 'function') {
        unsubscribeSchedeListener();
      }
    };
  }, []);

  // Gestione Tema Light / Dark
  useEffect(() => {
    const root = window.document.documentElement;
    if (settings.theme_preference === 'Dark') root.classList.add('dark');
    else if (settings.theme_preference === 'Light') root.classList.remove('dark');
  }, [settings.theme_preference]);

  const handleSettingsChange = (updatedSettings) => setSettings(updatedSettings);

  const handleLogout = async () => {
    if (window.confirm("Sei sicuro di voler uscire?")) {
      await supabase.auth.signOut();
      setUser(null);
      setLeMieSchede([]);
      setSchedaAttiva(null);
    }
  };

  const [toast, setToast] = useState(null);

  const handleWorkoutComplete = async (logEntry) => {
    setStoricoAllenamenti(prev => [...prev, logEntry]);
    // Salva su localStorage come fallback immediato
    const currentLogs = safeParseLocalStorage('gym_workout_history');
    localStorage.setItem('gym_workout_history', JSON.stringify([...currentLogs, logEntry]));
    
    setToast({ message: 'Allenamento completato! Sincronizzazione in corso...', type: 'info' });

    // Salva su Supabase in background
    if (user?.id) {
      const isSaved = await saveWorkoutLog(user.id, logEntry);
      // Se salvato con successo, rimuovi da localStorage
      if (isSaved) {
        localStorage.removeItem('gym_workout_history');
        setToast({ message: 'Allenamento salvato nel Cloud con successo! 💪', type: 'success' });
      } else {
        setToast({ message: 'Salvato in locale (Modalità Offline) 📱', type: 'info' });
      }
    }
    setActiveTab('progressi');
  };

  const handleNavigateToSchede = (dayToEdit = null) => {
    setEditDay(dayToEdit);
    setActiveTab('schede');
  };

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (recoveryMode) return <ResetPasswordView onDone={() => { window.history.replaceState({}, '', window.location.pathname); setRecoveryMode(false); }} />;

  if (!user) return <LoginView onLoginSuccess={(loggedInUser) => setUser(loggedInUser)} />;

  return (
    <BackStackProvider>
    <SwipeBackListener />
    <div className="app-container">
      {toast && (
        <Toast 
          message={toast.message} 
          type={toast.type} 
          onClose={() => setToast(null)} 
        />
      )}
      <main id="app-main" className="flex-1 overflow-y-auto pb-[calc(5rem+env(safe-area-inset-bottom,0px))]">
        <div className={activeTab === 'allenati' ? 'block' : 'hidden'}>
          <AllenatiView 
            settings={settings} 
            schedaAttiva={schedaAttiva}
            onWorkoutComplete={handleWorkoutComplete}
            onNavigateToSchede={handleNavigateToSchede}
            userId={user?.id}
            storico={storicoAllenamenti}
            isActiveTab={activeTab === 'allenati'}
          />
        </div>
        <div className={activeTab === 'schede' ? 'block' : 'hidden'}>
          <SchedeView 
            schede={leMieSchede}
            setSchede={setLeMieSchede}
            schedaAttiva={schedaAttiva}
            setSchedaAttiva={setSchedaAttiva}
            esercizi={esercizi}
            userId={user?.id}
            editDay={editDay}
            setEditDay={setEditDay}
            isActiveTab={activeTab === 'schede'}
          />
        </div>
        <div className={activeTab === 'spotter' ? 'block' : 'hidden'}>
          <SpotterView 
            schedaAttiva={schedaAttiva}
          />
        </div>
        <div className={activeTab === 'progressi' ? 'block' : 'hidden'}>
          <ProgressiView 
            storico={storicoAllenamenti} 
            user={user}
            settings={settings}
            onSettingsChange={handleSettingsChange}
            onLogout={handleLogout}
            onNavigateToSpotter={() => setActiveTab('spotter')}
            schedaAttiva={schedaAttiva}
            setSchede={setLeMieSchede}
            setSchedaAttiva={setSchedaAttiva}
            onShowToast={(msg, type) => setToast({ message: msg, type })}
            isActiveTab={activeTab === 'progressi'}
          />
        </div>
      </main>

      {/* Nav Bar Inferiore con 4 voci (Supporto PWA Safe Area per iOS Home Indicator) */}
      <nav className="fixed bottom-0 left-0 right-0 max-w-[420px] mx-auto bg-surface-secondary border-t border-surface-tertiary flex justify-around items-center z-40 px-2 shadow-2xl pb-[env(safe-area-inset-bottom,0px)] h-[calc(4rem+env(safe-area-inset-bottom,0px))]">
        <button 
          onClick={() => setActiveTab('allenati')} 
          className={`flex flex-col items-center justify-center w-16 h-full transition-all ${
            activeTab === 'allenati' ? 'text-primary scale-105' : 'text-neutral-400 hover:text-neutral-200'
          }`}
        >
          <Dumbbell 
            size={22} 
            strokeWidth={activeTab === 'allenati' ? 2.5 : 1.8} 
            fill={activeTab === 'allenati' ? 'currentColor' : 'none'} 
          />
          <span className={`font-sans text-xs uppercase mt-1 tracking-wider ${
            activeTab === 'allenati' ? 'font-black text-primary' : 'font-semibold text-neutral-400'
          }`}>
            Allenati
          </span>
        </button>

        <button 
          onClick={() => setActiveTab('schede')} 
          className={`flex flex-col items-center justify-center w-16 h-full transition-all ${
            activeTab === 'schede' ? 'text-primary scale-105' : 'text-neutral-400 hover:text-neutral-200'
          }`}
        >
          <BookOpen 
            size={22} 
            strokeWidth={activeTab === 'schede' ? 2.5 : 1.8} 
            fill={activeTab === 'schede' ? 'currentColor' : 'none'} 
          />
          <span className={`font-sans text-xs uppercase mt-1 tracking-wider ${
            activeTab === 'schede' ? 'font-black text-primary' : 'font-semibold text-neutral-400'
          }`}>
            Schede
          </span>
        </button>

        <button 
          onClick={() => setActiveTab('spotter')} 
          className={`flex flex-col items-center justify-center w-16 h-full transition-all ${
            activeTab === 'spotter' ? 'text-spotter scale-105' : 'text-neutral-400 hover:text-neutral-200'
          }`}
        >
          <Sparkles 
            size={22} 
            strokeWidth={activeTab === 'spotter' ? 2.5 : 1.8} 
            className={activeTab === 'spotter' ? 'animate-pulse' : ''}
          />
          <span className={`font-sans text-xs uppercase mt-1 tracking-wider ${
            activeTab === 'spotter' ? 'font-black text-spotter' : 'font-semibold text-neutral-400'
          }`}>
            Spotter
          </span>
        </button>

        <button 
          onClick={() => setActiveTab('progressi')} 
          className={`flex flex-col items-center justify-center w-16 h-full transition-all ${
            activeTab === 'progressi' ? 'text-primary scale-105' : 'text-neutral-400 hover:text-neutral-200'
          }`}
        >
          <TrendingUp 
            size={22} 
            strokeWidth={activeTab === 'progressi' ? 2.5 : 1.8} 
            fill={activeTab === 'progressi' ? 'currentColor' : 'none'} 
          />
          <span className={`font-sans text-xs uppercase mt-1 tracking-wider ${
            activeTab === 'progressi' ? 'font-black text-primary' : 'font-semibold text-neutral-400'
          }`}>
            Progressi
          </span>
        </button>
      </nav>
    </div>
    </BackStackProvider>
  );
}

export default App;
