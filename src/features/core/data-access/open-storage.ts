import { createMMKV, type MMKV } from 'react-native-mmkv'

/**
 * Opens an on-device store. If the app saved data under an earlier name (`legacyId`), anything
 * the new store does not have yet is copied across first, so a rename never loses saved data.
 * The old store is left untouched.
 */
export function openStorage(id: string, legacyId?: string): MMKV {
  const storage = createMMKV({ id })
  if (legacyId) {
    try {
      const legacy = createMMKV({ id: legacyId })
      for (const key of legacy.getAllKeys()) {
        const value = legacy.getString(key)
        if (value !== undefined && !storage.contains(key)) {
          storage.set(key, value)
        }
      }
    } catch {
      // Nothing to bring over, or the old store is unreadable: start from the new one.
    }
  }
  return storage
}
