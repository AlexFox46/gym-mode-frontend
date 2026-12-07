import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';

/**
 * Stack di "back handler".
 * Ogni sotto-schermata (builder, impostazioni, modali...) registra una funzione
 * che la chiude. `goBack()` esegue quella in cima allo stack.
 * Se lo stack è vuoto non fa nulla (radice di una tab).
 */
const BackStackContext = createContext(null);

export const BackStackProvider = ({ children }) => {
  const stackRef = useRef([]);

  const push = useCallback((entry) => {
    stackRef.current.push(entry);
  }, []);

  const remove = useCallback((entry) => {
    stackRef.current = stackRef.current.filter((e) => e !== entry);
  }, []);

  // Restituisce true se un handler ha gestito il "back".
  const goBack = useCallback(() => {
    const top = stackRef.current[stackRef.current.length - 1];
    if (!top) return false;
    top.handlerRef.current?.();
    return true;
  }, []);

  const canGoBack = useCallback(() => stackRef.current.length > 0, []);

  const value = useMemo(() => ({ push, remove, goBack, canGoBack }), [push, remove, goBack, canGoBack]);
  return <BackStackContext.Provider value={value}>{children}</BackStackContext.Provider>;
};

export const useBackStack = () => useContext(BackStackContext);

/**
 * Registra `onBack` nello stack finché `isActive` è true.
 * L'handler è sempre l'ultima versione passata (nessuna closure obsoleta).
 */
export const useBackHandler = (isActive, onBack) => {
  const ctx = useContext(BackStackContext);
  const handlerRef = useRef(onBack);
  handlerRef.current = onBack;

  useEffect(() => {
    if (!ctx || !isActive) return undefined;
    const entry = { handlerRef };
    ctx.push(entry);
    return () => ctx.remove(entry);
  }, [ctx, isActive]);
};
