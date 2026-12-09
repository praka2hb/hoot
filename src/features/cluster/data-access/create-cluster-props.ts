import { createClusterStore, type ClusterStore } from '@/features/cluster/data-access/cluster-store'
import { openStorage } from '@/features/core/data-access/open-storage'
import { createMmkvCache } from '@/features/cluster/data-access/mmkv-cache'

export const APP_CLUSTER_STORAGE_KEY = 'wallet-ui:cluster'
export const APP_STORAGE_ID = 'hoot'

const storage = openStorage(APP_STORAGE_ID, 'seeker-swarm')

export interface ClusterProviderConfig {
  store: ClusterStore
}

export function createClusterProps(): ClusterProviderConfig {
  const store = createClusterStore({
    cache: createMmkvCache({ storage, storageKey: APP_CLUSTER_STORAGE_KEY }),
  })
  return { store }
}
