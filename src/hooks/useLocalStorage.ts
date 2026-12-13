import { useState, useEffect, useCallback } from 'react';

/** O que está guardado, ou o valor inicial quando é nulo, quebrado ou de outro tipo: uma lista que
 *  chega `null` (sincronização, versão antiga) derrubava a tela inteira do Ao vivo. */
function ler<T>(texto: string | null, inicial: T): T {
  if (!texto) return inicial;
  try {
    const v = JSON.parse(texto) as T | null;
    if (v === null || v === undefined) return inicial;
    return Array.isArray(inicial) && !Array.isArray(v) ? inicial : v;
  } catch {
    return inicial;
  }
}

export function useLocalStorage<T>(key: string, initialValue: T): [T, (value: T | ((prev: T) => T)) => void] {
  const [storedValue, setStoredValue] = useState<T>(() => {
    try {
      return ler(localStorage.getItem(key), initialValue);
    } catch {
      return initialValue;
    }
  });

  // O valor da primeira vez basta: quem usa passa sempre o mesmo ([] novo a cada desenho).
  const [inicial] = useState(initialValue);

  const setValue = useCallback((value: T | ((prev: T) => T)) => {
    setStoredValue((prev) => {
      const valueToStore = value instanceof Function ? value(prev) : value;
      localStorage.setItem(key, JSON.stringify(valueToStore));
      return valueToStore;
    });
  }, [key]);

  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === key && e.newValue) {
        setStoredValue(ler(e.newValue, inicial));
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, [key, inicial]);

  return [storedValue, setValue];
}
