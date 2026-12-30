import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { useAuthStore } from './auth'

// Only the preference is persisted. The server advertises available models after login.
export const useLibraryModel = defineStore('libraryModel', () => {
  const auth = useAuthStore()
  const primary = ref(''), local = ref(''), preference = ref('')
  const assistantBusy = ref(false), libraryBusy = ref(false)
  const storageKey = () => 'tp_model_' + auth.userId
  watch(() => auth.userId, () => {
    primary.value = local.value = preference.value = ''
    try { preference.value = localStorage.getItem(storageKey()) || '' } catch { /* session only */ }
  }, { immediate: true })
  const selected = computed(() => preference.value === 'local' && local.value ? local.value : primary.value)
  function configure(data) {
    primary.value = data.model || ''
    local.value = data.localModel || ''
  }
  function choose(value) {
    if (assistantBusy.value || libraryBusy.value || !local.value) return
    preference.value = value === local.value ? 'local' : 'auto'
    try { localStorage.setItem(storageKey(), preference.value) } catch { /* session only */ }
  }
  return { primary, local, selected, configure, choose, assistantBusy, libraryBusy }
})
