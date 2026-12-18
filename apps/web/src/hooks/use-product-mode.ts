import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'

export type ProductMode = 'basic' | 'expert'

const PRODUCT_MODE_STORAGE_KEY = 'arduconfig:product-mode'

function readStoredProductMode(): ProductMode {
  if (typeof window === 'undefined') {
    return 'basic'
  }

  try {
    // localStorage, so the choice survives a restart (sessionStorage was
    // cleared each time the app or tab closed). An older session value still counts.
    const stored =
      window.localStorage.getItem(PRODUCT_MODE_STORAGE_KEY) ?? window.sessionStorage.getItem(PRODUCT_MODE_STORAGE_KEY)
    return stored === 'expert' ? 'expert' : 'basic'
  } catch {
    return 'basic'
  }
}

/**
 * Owns the product-mode (basic / expert) state plus its localStorage
 * persistence. Extracted verbatim from App.tsx; the returned tuple matches
 * the previous `useState` signature so every consumer is unchanged.
 */
export function useProductMode(): [ProductMode, Dispatch<SetStateAction<ProductMode>>] {
  const [productMode, setProductMode] = useState<ProductMode>(readStoredProductMode)

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    try {
      window.localStorage.setItem(PRODUCT_MODE_STORAGE_KEY, productMode)
    } catch {
      // Ignore storage failures; the mode still applies for the current render tree.
    }
  }, [productMode])

  return [productMode, setProductMode]
}
