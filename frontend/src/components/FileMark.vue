<script setup>
import { computed } from 'vue'
const props=defineProps({kind:String})
const badge=computed(()=>({
 docx:['W','#3064c5'],pdf:['PDF','#c74a46'],md:['M↓','#15786e'],txt:['TXT','#506787'],
 png:['IMG','#8657ad'],jpg:['IMG','#8657ad'],jpeg:['IMG','#8657ad']
}[props.kind]||['…','#506787']))
</script>
<template>
 <svg v-if="kind==='folder'" class="mark" viewBox="0 0 32 32" aria-hidden="true">
  <path fill="#dc8e1b" d="M2 7.5A2.5 2.5 0 0 1 4.5 5H12l3.5 3H27a2 2 0 0 1 2 2v14H2z"/>
  <rect x="5" y="10" width="22" height="10" rx="1.5" fill="#fff6de"/>
  <path fill="#f6bd51" d="M2 14a2 2 0 0 1 2-2h24a2 2 0 0 1 2 2l-1.2 10a3 3 0 0 1-3 2.7H6a3 3 0 0 1-3-2.7z"/>
 </svg>
 <svg v-else class="mark" viewBox="0 0 32 32" aria-hidden="true" :style="{color:badge[1]}">
  <path fill="currentColor" opacity=".14" d="M7 2h12l7 7v19a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z"/>
  <path fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" d="M7 2h12l7 7v19a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM19 2v7h7"/>
  <rect x="2" y="13" width="22" height="12" rx="2.5" fill="currentColor"/>
  <text x="13" y="21.8" text-anchor="middle" fill="white" font-family="Arial, sans-serif" font-weight="bold" :font-size="badge[0].length===3?8:9">{{badge[0]}}</text>
 </svg>
</template>
<style scoped>
.mark{width:30px;height:30px;flex:none;vertical-align:middle}
html.dark .mark{filter:brightness(1.25) saturate(.8)}
</style>
