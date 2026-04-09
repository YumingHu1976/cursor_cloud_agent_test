import { useEffect, useState } from 'react'

export function useLocalStorageJsonState<T>(
  key: string,
  defaultValue: T,
): [T, (next: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key)
      if (!raw) return defaultValue
      return JSON.parse(raw) as T
    } catch {
      return defaultValue
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      // ignore quota / serialization errors in MVP
    }
  }, [key, value])

  const set: (next: T | ((prev: T) => T)) => void = (next) => {
    setValue((prev) => (typeof next === 'function' ? (next as any)(prev) : next))
  }

  return [value, set]
}

