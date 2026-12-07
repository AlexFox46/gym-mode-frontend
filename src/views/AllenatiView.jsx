import React, { useState, useEffect, useRef } from 'react';
import { Button, Stepper, Card, Modal, Toast } from '../components/UI';
import { BookOpen, Repeat2, Play, CheckCircle2, XCircle, Clock, Dumbbell, ArrowLeft, Plus, Info, Pencil, Sparkles, X } from 'lucide-react';
import { fetchExerciseAlternatives } from '../services/supabaseServices';
import { ExerciseDetailModal } from '../components/ExerciseDetailModal';
import { useBackHandler } from '../hooks/useBackStack';

// ============================================================================
// HELPER: Timer Orologio iPhone via Comandi Rapidi (Shortcuts)
// Richiede un comando rapido chiamato esattamente come SHORTCUT_TIMER_NAME che
// riceve in ingresso i secondi (testo) e li usa nell'azione "Avvia timer".
// ============================================================================
const SHORTCUT_TIMER_NAME = 'Timer Recupero';

const isIOSDevice = () =>
  typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

const startIosClockTimer = (seconds) => {
  if (!isIOSDevice() || !seconds || seconds <= 0) return;
  try {
    window.location.href =
      `shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT_TIMER_NAME)}` +
      `&input=text&text=${seconds}`;
  } catch (e) {
    console.warn('Impossibile avviare il timer iOS:', e);
  }
};

// ============================================================================
// HELPER: Persistenza Allenamento in Corso via localStorage
// ============================================================================
const WORKOUT_STORAGE_KEY = 'gym_active_workout';

const saveWorkoutState = (state) => {
  try {
    localStorage.setItem(WORKOUT_STORAGE_KEY, JSON.stringify({
      ...state,
      savedAt: Date.now()
    }));
  } catch (e) {
    console.warn('Errore salvataggio workout state:', e);
  }
};

const loadWorkoutState = () => {
  try {
    const raw = localStorage.getItem(WORKOUT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    console.warn('Errore caricamento workout state:', e);
    return null;
  }
};

const clearWorkoutState = () => {
  try {
    localStorage.removeItem(WORKOUT_STORAGE_KEY);
  } catch (e) {
    console.warn('Errore pulizia workout state:', e);
  }
};

// ============================================================================
// COMPONENTE PRINCIPALE
// ============================================================================
export const AllenatiView = ({ settings, schedaAttiva, onWorkoutComplete, onNavigateToSchede, userId, storico = [], isActiveTab = true }) => {
  // Caricamento sincrono immediato dallo stato salvato su localStorage
  const savedStateRef = useRef(null);
  if (savedStateRef.current === null && typeof window !== 'undefined') {
    savedStateRef.current = loadWorkoutState();
  }
  const saved = savedStateRef.current;
  const isSavedActive = saved && saved.isWorkoutStarted && schedaAttiva && saved.schedaId === schedaAttiva.id;

  const [activeDay, setActiveDay] = useState(() => isSavedActive ? saved.activeDay : 'G1');
  const schemaDays = schedaAttiva ? Array.from({ length: schedaAttiva.daysCount }, (_, i) => `G${i + 1}`) : [];

  // Stato per la modalità di allenamento attiva (Pre-allenamento vs In corso)
  const [isWorkoutStarted, setIsWorkoutStarted] = useState(() => isSavedActive ? true : false);
  const isWorkoutStartedRef = useRef(isWorkoutStarted);
  useEffect(() => {
    isWorkoutStartedRef.current = isWorkoutStarted;
  }, [isWorkoutStarted]);

  const [workoutStartTime, setWorkoutStartTime] = useState(() => isSavedActive ? saved.workoutStartTime : null);
  const [elapsedWorkoutSeconds, setElapsedWorkoutSeconds] = useState(() => {
    if (isSavedActive && saved.savedAt) {
      const timeSinceSave = Math.floor((Date.now() - saved.savedAt) / 1000);
      return (saved.elapsedWorkoutSeconds || 0) + Math.max(0, timeSinceSave);
    }
    return 0;
  });

  const [exerciseIndex, setExerciseIndex] = useState(() => isSavedActive ? (saved.exerciseIndex || 0) : 0);
  const [currentSet, setCurrentSet] = useState(() => isSavedActive ? (saved.currentSet || 1) : 1);
  const [pendingNextExercise, setPendingNextExercise] = useState(() => isSavedActive ? (saved.pendingNextExercise || false) : false);
  const [totalTonnage, setTotalTonnage] = useState(() => isSavedActive ? (saved.totalTonnage || 0) : 0);

  const [localRoutine, setLocalRoutine] = useState(() => {
    if (isSavedActive && saved.localRoutine && saved.localRoutine.length > 0) {
      return saved.localRoutine;
    }
    return schedaAttiva?.routine?.[activeDay] ? JSON.parse(JSON.stringify(schedaAttiva.routine[activeDay])) : [];
  });

  const currentExercise = localRoutine[exerciseIndex];
  const [currentWeight, setCurrentWeight] = useState(() => {
    if (isSavedActive && saved.currentWeight !== undefined) return saved.currentWeight;
    return currentExercise?.weight ? Number(currentExercise.weight) : 0;
  });
  const [currentReps, setCurrentReps] = useState(() => {
    if (isSavedActive && saved.currentReps !== undefined) return saved.currentReps;
    return currentExercise?.reps ? Number(currentExercise.reps) : 0;
  });

  // Calcolo rest time residuo se l'app è stata messa in background durante il recupero
  const initialRestCalc = (() => {
    if (isSavedActive && saved.isRestActive && saved.restTime > 0 && saved.savedAt) {
      const restElapsed = Math.floor((Date.now() - saved.savedAt) / 1000);
      const remainingRest = Math.max(0, saved.restTime - restElapsed);
      return { isRestActive: remainingRest > 0, restTime: remainingRest };
    }
    return { isRestActive: false, restTime: 90 };
  })();

  const [restTime, setRestTime] = useState(initialRestCalc.restTime);
  const [isRestActive, setIsRestActive] = useState(initialRestCalc.isRestActive);

  // Stato per Modale Dettaglio Esercizio Tooltip (i)
  const [detailModalExercise, setDetailModalExercise] = useState(null);

  // Stato per Modal Feedback Spotter a fine allenamento
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [showOverwriteModal, setShowOverwriteModal] = useState(false);
  const [completedWorkoutPayload, setCompletedWorkoutPayload] = useState(null);
  const [feedbackFatigue, setFeedbackFatigue] = useState(2);
  const [selectedJoints, setSelectedJoints] = useState([]);
  const [feedbackHardestExerciseId, setFeedbackHardestExerciseId] = useState('');
  const [showExercisePicker, setShowExercisePicker] = useState(false);

  const toggleJoint = (jointName) => {
    setSelectedJoints(prev =>
      prev.includes(jointName)
        ? prev.filter(j => j !== jointName)
        : [...prev, jointName]
    );
  };
  
  // Riferimento al contenitore per lo slide
  const scrollContainerRef = useRef(null);

  // Stato per la schermata dettaglio full-screen
  const [detailDay, setDetailDay] = useState(null);

  // PROTEZIONE ANTI-RESET 1: Quando cambia schedaAttiva o activeDay, resetta SOLO SE L'ALLENAMENTO NON È IN CORSO!
  useEffect(() => {
    if (isWorkoutStartedRef.current) return;
    if (schedaAttiva?.routine?.[activeDay]) {
      setLocalRoutine(JSON.parse(JSON.stringify(schedaAttiva.routine[activeDay])));
      setExerciseIndex(0);
    } else {
      setLocalRoutine([]);
      setExerciseIndex(0);
    }
  }, [schedaAttiva, activeDay]);

  const exerciseRest = currentExercise?.rest ? Number(currentExercise.rest) : 90;

  // Stato per il bottom sheet delle alternative
  const [showAlternatives, setShowAlternatives] = useState(false);
  const [alternatives, setAlternatives] = useState({});
  const [loadingAlternatives, setLoadingAlternatives] = useState(false);

  // Helper per Feedback Aptico & Sonoro
  const triggerHaptic = (pattern = 100) => {
    if (settings?.vibration && typeof window !== 'undefined' && window.navigator?.vibrate) {
      try {
        window.navigator.vibrate(pattern);
      } catch (e) {
        console.log('Vibration error', e);
      }
    }
  };

  const playTimerSound = () => {
    if (!settings?.prep_sound) return;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start();
      osc.stop(ctx.currentTime + 0.6);
    } catch (e) {
      console.log('Audio Context error', e);
    }
  };

  // Gestione Swipe e Cambio Giorno tramite scroll orizzontale
  const handleScroll = () => {
    if (!scrollContainerRef.current) return;
    const scrollLeft = scrollContainerRef.current.scrollLeft;
    const containerWidth = scrollContainerRef.current.offsetWidth;
    const itemWidth = (containerWidth * 0.72) + 12;
    const index = Math.round(scrollLeft / itemWidth);
    
    if (schemaDays[index] && schemaDays[index] !== activeDay) {
      setActiveDay(schemaDays[index]);
      triggerHaptic(10);
    }
  };

  const scrollToDay = (day) => {
    setActiveDay(day);
    const index = schemaDays.indexOf(day);
    if (scrollContainerRef.current && index !== -1) {
       const containerWidth = scrollContainerRef.current.offsetWidth;
       const itemWidth = (containerWidth * 0.72) + 12;
       scrollContainerRef.current.scrollTo({ left: index * itemWidth, behavior: 'smooth' });
    }
  };

  useEffect(() => {
    if (currentExercise && !isWorkoutStartedRef.current) {
      setCurrentWeight(Number(currentExercise.weight) || 0);
      setCurrentReps(Number(currentExercise.reps) || 0);
      setCurrentSet(1);
      setRestTime(exerciseRest);
      setIsRestActive(false);
    }
  }, [exerciseIndex, currentExercise?.name]);

  // Gestione Timer Recupero con Suono e Vibrazione alla fine
  // Il conteggio si basa sull'orario di fine (non sui tick) così resta corretto
  // anche se il browser sospende il JS quando l'app va in background.
  const restEndAtRef = useRef(null);
  useEffect(() => {
    let interval = null;
    let onVisible = null;
    if (isRestActive && restTime > 0) {
      if (!restEndAtRef.current) restEndAtRef.current = Date.now() + restTime * 1000;
      const tick = () => {
        const remaining = Math.max(0, Math.ceil((restEndAtRef.current - Date.now()) / 1000));
        setRestTime(prev => (prev === remaining ? prev : remaining));
      };
      interval = setInterval(tick, 500);
      onVisible = () => { if (document.visibilityState === 'visible') tick(); };
      document.addEventListener('visibilitychange', onVisible);
    } else if (restTime <= 0 && isRestActive) {
      restEndAtRef.current = null;
      setIsRestActive(false);
      playTimerSound();
      triggerHaptic([200, 100, 200, 100, 200]);
      
      // Se c'è un esercizio in attesa (recupero tra esercizi), avanza ora
      if (pendingNextExercise) {
        setExerciseIndex(prev => prev + 1);
        setCurrentSet(1);
        setPendingNextExercise(false);
      } else {
        setRestTime(exerciseRest);
      }
    } else {
      restEndAtRef.current = null;
    }
    return () => {
      clearInterval(interval);
      if (onVisible) document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isRestActive, restTime, exerciseRest, pendingNextExercise]);

  // Timer della durata totale dell'allenamento
  // Basato sull'orario reale (non sui tick) così non perde tempo se l'app va in background.
  const elapsedRef = useRef(elapsedWorkoutSeconds);
  elapsedRef.current = elapsedWorkoutSeconds;
  useEffect(() => {
    let timer = null;
    let onVisible = null;
    if (isWorkoutStarted) {
      const anchor = Date.now() - elapsedRef.current * 1000;
      const tick = () => {
        const secs = Math.max(0, Math.floor((Date.now() - anchor) / 1000));
        setElapsedWorkoutSeconds(prev => (prev === secs ? prev : secs));
      };
      timer = setInterval(tick, 500);
      onVisible = () => { if (document.visibilityState === 'visible') tick(); };
      document.addEventListener('visibilitychange', onVisible);
    } else {
      setElapsedWorkoutSeconds(0);
    }
    return () => {
      clearInterval(timer);
      if (onVisible) document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isWorkoutStarted]);

  // =========================================================================
  // SALVATAGGIO PERIODICO STATO ALLENAMENTO SU LOCALSTORAGE
  // =========================================================================
  useEffect(() => {
    if (!isWorkoutStarted) return;
    
    const saveState = () => {
      saveWorkoutState({
        isWorkoutStarted,
        activeDay,
        exerciseIndex,
        currentSet,
        currentWeight,
        currentReps,
        localRoutine,
        workoutStartTime,
        elapsedWorkoutSeconds,
        isRestActive,
        restTime,
        pendingNextExercise,
        totalTonnage,
        schedaId: schedaAttiva?.id,
        schedaName: schedaAttiva?.name
      });
    };

    // Salva immediatamente
    saveState();

    // Salva ogni 5 secondi
    const interval = setInterval(saveState, 5000);
    return () => clearInterval(interval);
  }, [isWorkoutStarted, activeDay, exerciseIndex, currentSet, currentWeight, currentReps, 
      isRestActive, restTime, pendingNextExercise, totalTonnage, elapsedWorkoutSeconds]);

  // Avvio allenamento
  const handleStartWorkout = (day = null) => {
    const startDay = day || activeDay;
    if (day) setActiveDay(startDay);
    
    // Inizializza la routine per il giorno selezionato
    if (schedaAttiva?.routine?.[startDay]) {
      setLocalRoutine(JSON.parse(JSON.stringify(schedaAttiva.routine[startDay])));
    }
    
    triggerHaptic(150);
    setIsWorkoutStarted(true);
    setWorkoutStartTime(Date.now());
    setExerciseIndex(0);
    setCurrentSet(1);
    setIsRestActive(false);
    setTotalTonnage(0);
    setPendingNextExercise(false);
    setDetailDay(null);
  };

  // Annulla allenamento
  const [showCancelModal, setShowCancelModal] = useState(false);

  const confirmCancelWorkout = () => {
    setIsWorkoutStarted(false);
    setIsRestActive(false);
    setPendingNextExercise(false);
    setTotalTonnage(0);
    clearWorkoutState();
    setShowCancelModal(false);
  };

  const handleCancelWorkout = () => {
    setShowCancelModal(true);
  };

  // Swipe-back: l'ordine di dichiarazione conta solo all'avvio; di norma vince l'ultima schermata aperta.
  // Durante l'allenamento lo swipe apre la conferma di annullamento (mai annulla direttamente).
  useBackHandler(isActiveTab && isWorkoutStarted, handleCancelWorkout);
  useBackHandler(isActiveTab && !!detailDay, () => setDetailDay(null));
  useBackHandler(isActiveTab && showExercisePicker, () => setShowExercisePicker(false));
  useBackHandler(isActiveTab && showAlternatives, () => setShowAlternatives(false));
  useBackHandler(isActiveTab && !!detailModalExercise, () => setDetailModalExercise(null));
  useBackHandler(isActiveTab && showFeedbackModal, () => setShowFeedbackModal(false));
  useBackHandler(isActiveTab && showOverwriteModal, () => setShowOverwriteModal(false));
  useBackHandler(isActiveTab && showCancelModal, () => setShowCancelModal(false));

  // Fetch alternative da Supabase con Fallback
  const handleOpenAlternatives = async () => {
    if (!currentExercise) return;
    setShowAlternatives(true);
    setLoadingAlternatives(true);

    try {
      const result = await fetchExerciseAlternatives(
        currentExercise.id,
        currentExercise.muscle,
        currentExercise.movement_pattern
      );
      setAlternatives(result);
    } catch (err) {
      console.error('Errore nel recupero delle alternative:', err);
      setAlternatives({});
    } finally {
      setLoadingAlternatives(false);
    }
  };

  const handleSelectAlternative = (alternativeExercise) => {
    const updatedExercise = {
      ...currentExercise,
      id: alternativeExercise.id,
      name: alternativeExercise.name,
      muscle: alternativeExercise.muscle,
      equipment: alternativeExercise.equipment
    };
    
    const updatedRoutine = [...localRoutine];
    updatedRoutine[exerciseIndex] = updatedExercise;
    setLocalRoutine(updatedRoutine);
    setShowAlternatives(false);
    triggerHaptic(50);
  };

  // REGISTRAZIONE SET O SALTA RECUPERO
  const handleRegisterSet = () => {
    triggerHaptic([80, 40, 80]);

    if (isRestActive) {
      // Se l'utente clicca mentre è in corso il recupero, lo salta
      setIsRestActive(false);
      setRestTime(exerciseRest);
      
      // Se stava aspettando il passaggio al prossimo esercizio, avanza ora
      if (pendingNextExercise) {
        setExerciseIndex(prev => prev + 1);
        setCurrentSet(1);
        setPendingNextExercise(false);
      }
      return;
    }

    // Aggiorna la routine locale con il peso ed il carico effettivo utilizzato per questo set
    const updatedRoutine = [...localRoutine];
    if (updatedRoutine[exerciseIndex]) {
      updatedRoutine[exerciseIndex] = {
        ...updatedRoutine[exerciseIndex],
        weight: currentWeight,
        reps: currentReps
      };
      setLocalRoutine(updatedRoutine);
    }

    // Accumula tonnage per questo set
    const setTonnage = currentWeight * currentReps;
    setTotalTonnage(prev => prev + setTonnage);

    const targetSets = Number(currentExercise.sets) || 1;
    
    if (currentSet < targetSets) {
      // Avanza al set successivo dell'esercizio corrente ed avvia il recupero
      setCurrentSet(prev => prev + 1);
      setRestTime(exerciseRest);
      setIsRestActive(true);
      startIosClockTimer(exerciseRest);
    } else if (exerciseIndex < localRoutine.length - 1) {
      // Esercizio completato — avvia il recupero PRIMA di passare al prossimo
      const completedExerciseRest = exerciseRest;
      setRestTime(completedExerciseRest);
      setIsRestActive(true);
      setPendingNextExercise(true);
      startIosClockTimer(completedExerciseRest);
    } else {
      // Tutti gli esercizi della giornata completati!
      triggerHaptic([300, 100, 300]);

      // Auto-detect dell'esercizio con tonnellaggio/impatto maggiore
      let detectedHardest = localRoutine[0]?.id || localRoutine[0]?.name || '';
      let maxTonnage = 0;
      localRoutine.forEach(ex => {
        const exSets = Number(ex.sets) || 1;
        const exReps = Number(ex.reps) || 10;
        const exWeight = Number(ex.weight) || 0;
        const exTonnage = exSets * exReps * exWeight;
        if (exTonnage >= maxTonnage) {
          maxTonnage = exTonnage;
          detectedHardest = ex.id || ex.name;
        }
      });
      setFeedbackHardestExerciseId(detectedHardest);

      const basePayload = { 
        id: Date.now(), 
        schemeId: schedaAttiva.id,
        date: new Date().toISOString(), 
        schedaName: schedaAttiva.name, 
        dayName: activeDay, 
        durationMinutes: Math.ceil(elapsedWorkoutSeconds / 60),
        tonnage: Math.round(totalTonnage + setTonnage),
        exercisesData: localRoutine
      };

      setCompletedWorkoutPayload(basePayload);
      setShowFeedbackModal(true);
    }
  };

  const handleFinalizeWorkout = () => {
    if (!completedWorkoutPayload) return;

    // Controllo se esiste già un log registrato per la data odierna
    const todayStr = new Date().toISOString().split('T')[0];
    const existingTodayLog = (storico || []).find(log => {
      if (!log.date) return false;
      const logDateStr = new Date(log.date).toISOString().split('T')[0];
      return logDateStr === todayStr;
    });

    if (existingTodayLog) {
      setShowOverwriteModal(true);
      return;
    }

    executeFinalizeWorkout();
  };

  const executeFinalizeWorkout = () => {
    const finalPayload = {
      ...completedWorkoutPayload,
      fatigueLevel: feedbackFatigue,
      jointDiscomfort: selectedJoints,
      hardestExerciseId: feedbackHardestExerciseId || localRoutine[0]?.id || null
    };

    setIsWorkoutStarted(false);
    clearWorkoutState();
    setShowFeedbackModal(false);
    setShowOverwriteModal(false);
    onWorkoutComplete(finalPayload);
  };

  const formatTime = (totalSeconds) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  // -------------------------------------------------------------------------
  // STATO 1: Se non c'è scheda attiva
  // -------------------------------------------------------------------------
  if (!schedaAttiva) {
    return (
      <div className="max-w-[420px] mx-auto min-h-screen bg-surface text-text-primary p-4 pb-32 flex flex-col items-center justify-center">
        <div className="text-center space-y-6">
          <div className="w-20 h-20 rounded-3xl bg-surface-secondary flex items-center justify-center border-2 border-surface-tertiary mx-auto">
            <BookOpen size={40} className="text-text-tertiary" />
          </div>
          <div>
            <h2 className="text-2xl font-black text-text-primary mb-2">Nessuna Scheda Attiva</h2>
            <p className="text-text-secondary text-sm leading-relaxed">
              Imposta prima le tue schede di esercizi per iniziare ad allenarti!
            </p>
          </div>
          <Button 
            variant="primary" 
            size="large" 
            fullWidth 
            onClick={() => onNavigateToSchede()}
            className="flex items-center justify-center gap-2"
          >
            <BookOpen size={16} />
            VAI ALLE SCHEDE
          </Button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // SCHERMATA DETTAGLIO FULL-SCREEN (quando detailDay !== null)
  // =========================================================================
  if (detailDay !== null) {
    const detailRoutine = schedaAttiva?.routine?.[detailDay] || [];
    
    return (
      <div className="max-w-[420px] mx-auto min-h-screen bg-surface text-text-primary pt-4 pb-32 select-none">
        {/* Header con freccia indietro */}
        <div className="flex items-center gap-3 px-4 mb-6">
          <button 
            onClick={() => setDetailDay(null)}
            className="w-10 h-10 rounded-xl bg-surface-secondary border border-surface-tertiary flex items-center justify-center text-text-secondary hover:text-white transition-colors"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="flex-1">
            <span className="text-xs font-black uppercase tracking-widest text-primary">{schedaAttiva.name}</span>
            <h1 className="text-xl font-black text-white">Allenamento {detailDay}</h1>
          </div>
        </div>

        <div className="px-4 space-y-5">
          {/* Bottone Avvia Allenamento */}
          <Button 
            size="large" 
            fullWidth 
            onClick={() => handleStartWorkout(detailDay)}
            className="text-black bg-primary font-black py-5 text-base flex items-center justify-center gap-3 shadow-xl hover:opacity-95 transition-all w-full"
          >
            <Play size={20} fill="black" />
            AVVIA ALLENAMENTO
          </Button>

          {/* Header lista esercizi con matita per modifica */}
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-black uppercase tracking-widest text-text-secondary">
              Esercizi in programma ({detailRoutine.length})
            </h2>
            <button 
              onClick={() => onNavigateToSchede(detailDay)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-secondary border border-surface-tertiary text-text-secondary hover:text-primary text-xs font-bold transition-colors"
            >
              <Pencil size={12} />
              Modifica
            </button>
          </div>

          {/* Lista completa esercizi */}
          <div className="space-y-2.5">
            {detailRoutine.map((ex, idx) => (
              <div key={ex.instanceId || idx} className="p-3 rounded-2xl bg-surface-secondary border border-surface-tertiary flex items-center justify-between">
                <div className="flex items-center gap-3 flex-1">
                  <div className="w-8 h-8 rounded-lg bg-surface-tertiary flex items-center justify-center font-bold text-xs text-primary">#{idx + 1}</div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-white text-sm leading-tight">{ex.name}</h3>
                      <button
                        onClick={() => setDetailModalExercise(ex)}
                        className="p-1 text-text-secondary hover:text-primary active:scale-95 transition-transform"
                        title="Dettaglio Esercizio"
                      >
                        <Info size={14} />
                      </button>
                    </div>
                    <p className="text-xs text-text-secondary mt-0.5">{ex.sets} set × {ex.reps} rip @ {ex.weight}kg</p>
                  </div>
                </div>
                <span className="text-xs text-text-tertiary font-mono bg-surface-tertiary/50 px-2 py-1 rounded-md ml-2">{ex.rest || 90}s</span>
              </div>
            ))}
          </div>
        </div>

        {/* Modale Dettaglio Esercizio Tooltip (i) */}
        {detailModalExercise && (
          <ExerciseDetailModal
            exercise={detailModalExercise}
            onClose={() => setDetailModalExercise(null)}
            allExercises={detailRoutine}
            onSelectSimilar={(simEx) => setDetailModalExercise(simEx)}
          />
        )}
      </div>
    );
  }

  // =========================================================================
  // FASE A: PRE-ALLENAMENTO CAROUSEL SWIPEABLE ("AVVIA ALLENAMENTO" / "GIORNO VUOTO")
  // =========================================================================
  if (!isWorkoutStarted) {
    return (
      <div className="max-w-[420px] mx-auto min-h-screen bg-surface text-text-primary pt-4 pb-32 select-none overflow-hidden">
        {/* Selettore Giorno */}
        <div className="flex gap-2 overflow-x-auto mb-3 px-4 hide-scrollbar">
          {schemaDays.map(day => (
            <button 
              key={day} 
              onClick={() => scrollToDay(day)} 
              className={`px-5 py-2 rounded-xl text-xs font-black uppercase tracking-widest whitespace-nowrap transition-all ${activeDay === day ? 'bg-primary text-black shadow-md scale-105' : 'bg-surface-secondary text-text-secondary'}`}
            >
              {day}
            </button>
          ))}
        </div>

        {/* Indicatore Swipe tra Tab e Card */}
        <div className="px-4 mb-4 text-center">
          <p className="text-xs text-text-secondary">
            <span className="text-primary font-bold">Scorri col dito</span> per cambiare giorno
          </p>
        </div>

        {/* CONTAINER CAROUSEL SWIPEABLE */}
        <div 
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="flex overflow-x-auto snap-x snap-mandatory gap-3 pb-8 hide-scrollbar -mx-4 items-stretch"
          style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
        >
          {/* Spacer iniziale per centrare perfettamente G1 */}
          <div className="w-[14%] shrink-0 snap-none" />

          {schemaDays.map(day => {
            const isActive = day === activeDay;
            const dayRoutine = schedaAttiva?.routine?.[day] || [];
            const previewExercises = dayRoutine.slice(0, 3);
            const hasMore = dayRoutine.length > 3;
            
            return (
              <div 
                key={day} 
                className={`w-[72%] snap-center shrink-0 transition-all duration-300 ${isActive ? 'scale-100 opacity-100' : 'scale-[0.92] opacity-40'}`}
              >
                {dayRoutine.length === 0 ? (
                  /* CARD GIORNO VUOTO */
                  <div className="text-center bg-surface-secondary border-2 border-surface-tertiary rounded-3xl p-8 space-y-6">
                    <div className="w-16 h-16 rounded-2xl bg-surface/50 flex items-center justify-center border border-surface-tertiary mx-auto">
                      <Dumbbell size={32} className="text-text-tertiary" />
                    </div>
                    <div>
                      <h2 className="text-lg font-black text-white mb-1">Allenamento {day} Vuoto</h2>
                      <p className="text-text-secondary text-xs">Questo giorno non ha esercizi configurati.</p>
                    </div>
                    <div className="space-y-3 pt-4">
                      <Button variant="primary" fullWidth onClick={() => onNavigateToSchede(day)} className="flex items-center justify-center gap-2 py-4">
                        <Plus size={18} /> AGGIUNGI ESERCIZI
                      </Button>
                      <Button variant="secondary" fullWidth onClick={() => scrollToDay(schemaDays[0] || 'G1')} className="flex items-center justify-center gap-2 py-4 border border-surface-tertiary">
                        <ArrowLeft size={18} /> VAI A G1
                      </Button>
                    </div>
                  </div>
                ) : (
                  /* CARD PRE-ALLENAMENTO COMPATTA */
                  <div className="flex flex-col h-full space-y-3">
                    <Card className="flex-1 bg-surface-secondary border-2 border-surface-tertiary p-4 overflow-hidden">
                      <div className="flex items-center justify-between border-b border-surface-tertiary pb-2">
                        <span className="text-xs font-black uppercase tracking-widest text-primary bg-primary/10 px-3 py-1 rounded-full">
                          {schedaAttiva.name}
                        </span>
                        <span className="text-xs font-bold text-text-secondary uppercase bg-surface-tertiary px-2.5 py-1 rounded-lg">
                          {dayRoutine.length} Esercizi
                        </span>
                      </div>

                      <div className="mt-3 mb-3 flex items-center justify-between">
                        <div>
                          <h1 className="text-xl font-black text-white">Allenamento {day}</h1>
                          <p className="text-xs text-text-secondary mt-0.5">
                            Lista degli esercizi in programma.
                          </p>
                        </div>
                        {/* Bottone Info per schermata dettaglio */}
                        <button
                          onClick={() => setDetailDay(day)}
                          className="w-9 h-9 rounded-xl bg-surface-tertiary/80 flex items-center justify-center text-text-secondary hover:text-primary hover:bg-primary/10 transition-all shrink-0"
                          title="Vedi dettagli"
                        >
                          <Info size={18} />
                        </button>
                      </div>

                      {/* Lista esercizi limitata a 3 con gradient fade */}
                      <div className="relative">
                        <div className="space-y-2">
                          {previewExercises.map((ex, idx) => (
                            <div key={ex.instanceId || idx} className="p-2.5 rounded-xl bg-surface/80 border border-surface-tertiary flex items-center justify-between">
                              <div className="flex items-center gap-2.5">
                                <div className="w-6 h-6 rounded-md bg-surface-tertiary flex items-center justify-center font-bold text-xs text-primary">#{idx + 1}</div>
                                <div>
                                  <h3 className="font-bold text-white text-xs leading-tight">{ex.name}</h3>
                                  <p className="text-xs text-text-secondary mt-0.5">{ex.sets}s × {ex.reps}r @ {ex.weight}kg</p>
                                </div>
                              </div>
                              <span className="text-xs text-text-tertiary font-mono bg-surface-tertiary/50 px-1.5 py-0.5 rounded">{ex.rest || 90}s</span>
                            </div>
                          ))}
                        </div>
                        
                        {/* Gradient fade se ci sono più di 3 esercizi */}
                        {hasMore && (
                          <div className="relative mt-1">
                            {/* 4° esercizio parzialmente visibile */}
                            <div className="p-2.5 rounded-xl bg-surface/80 border border-surface-tertiary flex items-center justify-between">
                              <div className="flex items-center gap-2.5">
                                <div className="w-6 h-6 rounded-md bg-surface-tertiary flex items-center justify-center font-bold text-xs text-primary">#4</div>
                                <div>
                                  <h3 className="font-bold text-white text-xs leading-tight">{dayRoutine[3].name}</h3>
                                  <p className="text-xs text-text-secondary mt-0.5">{dayRoutine[3].sets}s × {dayRoutine[3].reps}r @ {dayRoutine[3].weight}kg</p>
                                </div>
                              </div>
                            </div>
                            {/* Gradient overlay nero */}
                            <div 
                              className="absolute inset-0 rounded-xl pointer-events-none"
                              style={{ background: 'linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(28,28,30,0.8) 70%, rgba(28,28,30,1) 100%)' }}
                            />
                          </div>
                        )}

                        {hasMore && (
                          <button 
                            onClick={() => setDetailDay(day)}
                            className="w-full text-center text-xs text-primary font-bold mt-2 py-1 hover:underline"
                          >
                            Vedi tutti i {dayRoutine.length} esercizi →
                          </button>
                        )}
                      </div>
                    </Card>

                    <Button 
                      size="large" 
                      fullWidth 
                      onClick={() => handleStartWorkout(day)}
                      className="text-black bg-primary font-black py-4 text-sm flex items-center justify-center gap-3 shadow-xl hover:opacity-95 transition-all w-full"
                    >
                      <Play size={18} fill="black" />
                      AVVIA ALLENAMENTO
                    </Button>
                  </div>
                )}
              </div>
            );
          })}

          {/* Spacer finale per centrare l'ultima card */}
          <div className="w-[14%] shrink-0 snap-none" />
        </div>

        {/* Modale Dettaglio Esercizio Tooltip (i) */}
        {detailModalExercise && (
          <ExerciseDetailModal
            exercise={detailModalExercise}
            onClose={() => setDetailModalExercise(null)}
            allExercises={schedaAttiva?.routine?.[activeDay] || []}
            onSelectSimilar={(simEx) => setDetailModalExercise(simEx)}
          />
        )}
      </div>
    );
  }

  // =========================================================================
  // FASE B: ALLENAMENTO IN CORSO (ALLENAMENTO ATTIVO)
  // =========================================================================
  const targetSets = Number(currentExercise?.sets) || 1;
  const nextExercise = pendingNextExercise && localRoutine[exerciseIndex + 1] ? localRoutine[exerciseIndex + 1] : null;

  return (
    <div className="max-w-[420px] mx-auto min-h-screen bg-surface text-text-primary p-4 pb-32">
      {/* Header Allenamento in Corso con Durata Totale e Tasto Annulla */}
      <div className="flex items-center justify-between mb-4 bg-surface-secondary p-3 rounded-2xl border border-surface-tertiary">
        <div className="flex items-center gap-2">
          <Clock size={16} className="text-primary animate-pulse" />
          <span className="text-xs font-mono font-bold text-white">{formatTime(elapsedWorkoutSeconds)}</span>
          <span className="text-xs text-text-secondary uppercase font-bold ml-1">• {activeDay}</span>
        </div>
        <button 
          onClick={handleCancelWorkout}
          className="text-xs font-bold text-red-400 hover:text-red-300 flex items-center gap-1 uppercase tracking-wider"
        >
          <XCircle size={14} /> Termina
        </button>
      </div>

      <div className="space-y-6">
        {/* CARD ESERCIZIO DINAMICA (Si trasforma in 'Prossimo Esercizio' durante il recupero tra esercizi) */}
        {pendingNextExercise && nextExercise ? (
          /* STATUS B: CARD PROSSIMO ESERCIZIO (Attiva durante il recupero tra esercizi differenti) */
          <Card className="relative overflow-hidden border-2 border-dashed border-primary/70 bg-surface-secondary shadow-primary-glow/20 transition-all">
            <div className="flex items-start justify-between gap-2 mb-2">
              <div className="flex-1">
                <span className="text-xs font-black uppercase tracking-widest text-primary bg-primary/10 px-2.5 py-1 rounded-full border border-primary/30 inline-flex items-center gap-1.5 animate-pulse mb-1.5">
                  <span>🔄</span> PROSSIMO ESERCIZIO (in arrivo)
                </span>
                <h2 className="text-xl font-black text-white leading-tight mt-1">{nextExercise.name}</h2>
                <p className="text-text-secondary text-xs font-bold uppercase tracking-widest mt-1">
                  {nextExercise.sets} set • {nextExercise.reps} rip @ {nextExercise.weight}kg
                </p>
              </div>

              {/* BOTTONE INFO PROSSIMO ESERCIZIO */}
              <button 
                onClick={() => setDetailModalExercise(nextExercise)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-surface border border-surface-tertiary text-text-secondary hover:text-primary text-xs font-bold transition-colors shrink-0"
                title="Dettagli ed Esercizi Simili"
              >
                <Info size={14} />
                <span>Info</span>
              </button>
            </div>
            
            {/* Indicatore Set con Pallini Arancioni Primary Lampeggianti */}
            <div className="flex gap-2 mt-5">
              {Array.from({ length: Number(nextExercise.sets) || 1 }).map((_, i) => (
                <div 
                  key={i} 
                  className={`h-2.5 flex-1 rounded-full transition-all ${
                    i === 0 ? 'bg-primary shadow-primary-glow animate-pulse' : 'bg-surface-tertiary'
                  }`} 
                />
              ))}
            </div>
          </Card>
        ) : (
          /* STATUS A: CARD ESERCIZIO CLASSICA (Esecuzione Set o Recupero tra Set dello stesso esercizio) */
          <Card className="relative overflow-hidden border-2 border-surface-tertiary transition-all">
            <div className="flex items-start justify-between gap-2 mb-2">
              <div className="flex-1">
                <span className="text-xs font-bold uppercase tracking-widest text-text-secondary">Esercizio {exerciseIndex + 1} di {localRoutine.length}</span>
                <h2 className="text-xl font-black text-white leading-tight mt-0.5">{currentExercise.name}</h2>
                <p className="text-text-secondary text-xs font-bold uppercase tracking-widest mt-1">
                  {currentExercise.sets} set • {currentExercise.reps} rip
                </p>
              </div>

              {/* BOTTONI INFO E SOSTITUISCI NELL'HEADER */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button 
                  onClick={() => setDetailModalExercise(currentExercise)}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-surface-secondary border border-surface-tertiary text-text-secondary hover:text-primary text-xs font-bold transition-colors"
                  title="Dettagli ed Esercizi Simili"
                >
                  <Info size={14} />
                  <span>Info</span>
                </button>
                <button 
                  onClick={handleOpenAlternatives}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-surface-secondary border border-surface-tertiary text-primary text-xs font-bold hover:bg-primary/10 transition-colors"
                  title="Sostituisci esercizio"
                >
                  <Repeat2 size={14} />
                  <span>Sostituisci</span>
                </button>
              </div>
            </div>
            
            {/* Indicatore Set con Pallini Arancioni Primary */}
            <div className="flex gap-2 mt-5">
              {Array.from({ length: targetSets }).map((_, i) => (
                <div 
                  key={i} 
                  className={`h-2.5 flex-1 rounded-full transition-all ${
                    i < currentSet - 1 
                      ? 'bg-primary' 
                      : i === currentSet - 1 
                        ? isRestActive ? 'bg-amber-400 animate-pulse' : 'bg-primary shadow-primary-glow animate-pulse' 
                        : 'bg-surface-tertiary'
                  }`} 
                />
              ))}
            </div>
          </Card>
        )}

        {/* CONTENITORE TIMER GIGANTE — MAIN ACTION & ELEMENTO SOVRANO */}
        <div 
          onClick={handleRegisterSet}
          className={`w-full p-6 rounded-3xl border-2 transition-all text-center cursor-pointer select-none active:scale-[0.98] ${
            isRestActive 
              ? pendingNextExercise
                ? 'border-primary border-dashed bg-primary/10 shadow-primary-glow animate-pulse'
                : 'border-amber-400 bg-amber-400/10 shadow-[0_0_25px_rgba(251,191,36,0.25)] animate-pulse' 
              : 'border-primary bg-primary/10 shadow-primary-glow hover:bg-primary/15'
          }`}
        >
          {isRestActive ? (
            <>
              <div className={`text-6xl font-mono font-black ${pendingNextExercise ? 'text-primary' : 'text-amber-400'}`}>
                {formatTime(restTime)}
              </div>
              <p className="text-xs font-black uppercase mt-3 tracking-widest text-white flex items-center justify-center gap-1.5">
                <span>⚡</span>
                <span>
                  {pendingNextExercise 
                    ? `SALTA RECUPERO ➔ INIZIA ${nextExercise?.name?.substring(0, 18) || 'PROSSIMO'}`
                    : `SALTA RECUPERO ➔ INIZIA SET #${currentSet}`
                  }
                </span>
              </p>
            </>
          ) : (
            <>
              <div className="text-3xl font-mono font-black text-primary uppercase tracking-wider flex items-center justify-center gap-2 py-1">
                <span>✓</span>
                <span>COMPLETA SET #{currentSet}</span>
              </div>
              <p className="text-xs font-black uppercase tracking-widest text-text-secondary mt-1">
                Tocca qui per registrare la serie ed avviare il timer
              </p>
            </>
          )}
        </div>

        {/* INPUT PESO E RIPETIZIONI (Accessibile prima del set) */}
        <Card className={`space-y-4 transition-all ${isRestActive ? 'opacity-50 pointer-events-none' : 'opacity-100'}`}>
          <Stepper label="Carico (kg)" value={currentWeight} onChange={setCurrentWeight} step={2.5} unit="kg" />
          <Stepper label="Ripetizioni" value={currentReps} onChange={setCurrentReps} step={1} unit="rip" />
        </Card>
      </div>

      {/* BOTTOM SHEET ALTERNATIVE */}
      {showAlternatives && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50" onClick={() => setShowAlternatives(false)}>
          <div 
            className="fixed inset-x-0 bottom-0 bg-surface border-t border-surface-tertiary rounded-t-3xl max-w-[420px] mx-auto z-50 max-h-[80vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-6 space-y-6">
              <div className="flex justify-between items-center">
                <div>
                  <h2 className="text-xl font-black text-white">Sostituisci Esercizio</h2>
                  <p className="text-xs text-text-secondary mt-0.5">Sostituto consigliato per: <span className="text-primary font-bold">{currentExercise?.name}</span></p>
                </div>
                <button 
                  onClick={() => setShowAlternatives(false)}
                  className="text-text-secondary hover:text-text-primary text-2xl font-bold p-1"
                >
                  ✕
                </button>
              </div>

              {loadingAlternatives ? (
                <div className="text-center py-12 space-y-2">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
                  <p className="text-text-secondary text-sm">Ricerca delle migliori alternative su Supabase...</p>
                </div>
              ) : Object.keys(alternatives).length === 0 ? (
                <div className="text-center py-12">
                  <p className="text-text-secondary text-sm">Nessun esercizio alternativo trovato per questo gruppo muscolare.</p>
                </div>
              ) : (
                Object.entries(alternatives).map(([tierName, exercises]) => (
                  <div key={tierName} className="space-y-3">
                    <h3 className="text-xs font-black uppercase tracking-widest text-primary bg-primary/10 px-3 py-1 rounded-md inline-block">{tierName}</h3>
                    <div className="space-y-2">
                      {exercises.map((ex) => (
                        <button
                          key={ex.id}
                          onClick={() => handleSelectAlternative(ex)}
                          className="w-full text-left bg-surface-secondary p-4 rounded-2xl border border-surface-tertiary hover:border-primary transition-all flex justify-between items-center group"
                        >
                          <div>
                            <p className="font-bold text-white text-sm group-hover:text-primary transition-colors">{ex.name}</p>
                            <p className="text-xs text-text-secondary mt-1">{ex.muscle} • {ex.equipment}</p>
                          </div>
                          <span className="text-xs font-bold text-primary opacity-0 group-hover:opacity-100 transition-opacity">Seleziona ➔</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL FEEDBACK SPOTTER A FINE ALLENAMENTO (ULTRA-SNELLO & FAST) */}
      {showFeedbackModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="bg-surface-secondary border border-spotter/40 rounded-3xl p-6 w-full max-w-[380px] space-y-5 shadow-spotter-glow relative overflow-hidden text-left">
            {/* Pulsante chiusura (X) per uscire senza salvare */}
            <button
              onClick={() => {
                setShowFeedbackModal(false);
                setIsWorkoutStarted(false);
                clearWorkoutState();
              }}
              className="absolute top-4 right-4 p-2 text-text-tertiary hover:text-white rounded-xl hover:bg-surface-tertiary transition-colors z-10"
              title="Esci senza salvare"
            >
              <X size={20} />
            </button>

            {/* Bagliore decorativo Spotter */}
            <div className="absolute -top-12 -right-12 w-32 h-32 bg-spotter/20 rounded-full blur-2xl pointer-events-none" />

            <div className="text-center space-y-1.5">
              <div className="w-12 h-12 rounded-2xl bg-spotter/10 border border-spotter/30 flex items-center justify-center mx-auto text-spotter shadow-spotter-subtle">
                <Sparkles size={24} className="animate-pulse" />
              </div>
              <h3 className="text-xl font-black text-white tracking-tight">Allenamento Completato! 🎉</h3>
              <p className="text-xs text-text-secondary">
                1-2 toccate rapide per addestrare lo <strong className="text-spotter">Spotter AI</strong>
              </p>
            </div>

            {/* DOMANDA 1: Fatica Percepita (sRPE) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-black text-white uppercase tracking-wider block">
                  1. Fatica Percepita (sRPE)
                </label>
                <span className="text-xs font-bold text-spotter bg-spotter/10 px-2 py-0.5 rounded-md border border-spotter/20">
                  {feedbackFatigue === 1 && 'RPE 6 • Leggero'}
                  {feedbackFatigue === 2 && 'RPE 7-8 • Ideale'}
                  {feedbackFatigue === 3 && 'RPE 9 • Molto Duro'}
                  {feedbackFatigue === 4 && 'RPE 10 • Estremo'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { val: 1, label: 'Leggero 🟢', desc: 'Sotto target' },
                  { val: 2, label: 'Giusto 🟡', desc: 'Stimolo perfetto' },
                  { val: 3, label: 'Molto Duro 🟠', desc: 'Fatica elevata' },
                  { val: 4, label: 'Estremo 🔴', desc: 'Al limite' }
                ].map(opt => (
                  <button
                    key={opt.val}
                    type="button"
                    onClick={() => {
                      setFeedbackFatigue(opt.val);
                      triggerHaptic(30);
                    }}
                    className={`py-2.5 px-3 rounded-xl border text-left transition-all active:scale-95 flex flex-col justify-between ${
                      feedbackFatigue === opt.val
                        ? 'bg-spotter/20 border-spotter text-spotter shadow-spotter-subtle'
                        : 'bg-surface border-surface-tertiary text-text-secondary hover:border-surface-tertiary/80'
                    }`}
                  >
                    <span className="text-xs font-black">{opt.label}</span>
                    <span className="text-xs opacity-75 font-medium">{opt.desc}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* DOMANDA 2: Fastidi o Dolori Articolari */}
            <div className="space-y-2">
              <label className="text-xs font-black text-white uppercase tracking-wider block">
                2. Fastidi Articolari (Facoltativo)
              </label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedJoints([]);
                    triggerHaptic(20);
                  }}
                  className={`py-1.5 px-3 rounded-xl border text-xs font-bold transition-all active:scale-95 ${
                    selectedJoints.length === 0
                      ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400 font-black shadow-sm'
                      : 'bg-surface border-surface-tertiary text-text-secondary'
                  }`}
                >
                  Nessun fastidio 👍
                </button>
                {[
                  { id: 'Spalle', label: '🦾 Spalle' },
                  { id: 'Gomiti', label: '💪 Gomiti' },
                  { id: 'Schiena', label: '🩻 Schiena' },
                  { id: 'Ginocchia', label: '🦵 Ginocchia' },
                  { id: 'Polsi', label: '🖐️ Polsi' }
                ].map(joint => {
                  const isSelected = selectedJoints.includes(joint.id);
                  return (
                    <button
                      key={joint.id}
                      type="button"
                      onClick={() => {
                        toggleJoint(joint.id);
                        triggerHaptic(30);
                      }}
                      className={`py-1.5 px-2.5 rounded-xl border text-xs font-bold transition-all active:scale-95 ${
                        isSelected
                          ? 'bg-amber-500/20 border-amber-500 text-amber-300 font-black shadow-sm'
                          : 'bg-surface border-surface-tertiary text-text-secondary'
                      }`}
                    >
                      {joint.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* RILEVAMENTO AUTOMATICO ESERCIZIO CRITICO */}
            <div className="bg-surface p-3 rounded-2xl border border-surface-tertiary/70 space-y-1 text-left">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-spotter font-bold text-xs">
                  <Sparkles size={12} />
                  <span>Auto-Rilevamento Spotter</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowExercisePicker(!showExercisePicker)}
                  className="text-xs text-text-tertiary hover:text-white underline font-semibold"
                >
                  {showExercisePicker ? 'Chiudi' : 'Modifica'}
                </button>
              </div>
              
              {!showExercisePicker ? (
                <p className="text-xs font-bold text-white">
                  Esercizio più impegnativo: <span className="text-spotter">{localRoutine.find(e => e.id === feedbackHardestExerciseId)?.name || localRoutine[0]?.name || 'Nessuno'}</span>
                </p>
              ) : (
                <select
                  value={feedbackHardestExerciseId}
                  onChange={(e) => setFeedbackHardestExerciseId(e.target.value)}
                  className="w-full bg-surface-secondary mt-1 p-2 rounded-xl border border-spotter/40 text-xs text-white focus:border-spotter outline-none font-medium"
                >
                  {localRoutine.map(ex => (
                    <option key={ex.instanceId || ex.id} value={ex.id}>{ex.name}</option>
                  ))}
                </select>
              )}
            </div>

            {/* BOTTONE FINALE DI REGISTRAZIONE */}
            <button
              type="button"
              onClick={handleFinalizeWorkout}
              className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-spotter to-spotter-dark text-black font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-spotter-glow hover:opacity-95 active:scale-95 transition-all"
            >
              <Sparkles size={16} />
              Salva e Registra Allenamento
            </button>
          </div>
        </div>
      )}

      {/* Modal di Conferma Sovrascrittura Allenamento */}
      <Modal 
        isOpen={showOverwriteModal} 
        onClose={() => setShowOverwriteModal(false)}
        title="Sessione già registrata oggi"
      >
        <div className="space-y-4 text-center">
          <p className="text-xs text-text-secondary leading-relaxed">
            Hai già registrato una sessione di allenamento per oggi. Vuoi sovrascriverla con questo nuovo allenamento?
          </p>
          <div className="flex gap-2 pt-2">
            <Button 
              variant="tertiary" 
              fullWidth 
              onClick={() => {
                setShowOverwriteModal(false);
                setShowFeedbackModal(false);
                setIsWorkoutStarted(false);
                clearWorkoutState();
              }}
            >
              ANNULLA
            </Button>
            <Button variant="primary" fullWidth onClick={executeFinalizeWorkout}>
              SOVRASCRIVI
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal di Conferma Annullamento Allenamento */}
      <Modal 
        isOpen={showCancelModal} 
        onClose={() => setShowCancelModal(false)}
        title="Interrompere Allenamento?"
      >
        <div className="space-y-4 text-center">
          <p className="text-xs text-text-secondary leading-relaxed">
            Sei sicuro di voler uscire? I progressi dell'allenamento corrente andranno persi.
          </p>
          <div className="flex gap-2 pt-2">
            <Button variant="tertiary" fullWidth onClick={() => setShowCancelModal(false)}>
              CONTINUA
            </Button>
            <Button variant="destructive" fullWidth onClick={confirmCancelWorkout}>
              INTERROMPI
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modale Dettaglio Esercizio Tooltip (i) */}
      {detailModalExercise && (
        <ExerciseDetailModal
          exercise={detailModalExercise}
          onClose={() => setDetailModalExercise(null)}
          allExercises={localRoutine}
          onSelectSimilar={(simEx) => setDetailModalExercise(simEx)}
        />
      )}
    </div>
  );
};
