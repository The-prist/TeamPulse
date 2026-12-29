<template>
  <main class="login-page">
    <header class="login-top">
      <div class="brand-lockup"><PulseMark aria-hidden="true"/>TeamPulse</div>
      <nav aria-label="显示选项">
        <button class="weather-toggle" type="button" @click="weatherOpen = true">
          <el-icon aria-hidden="true"><PartlyCloudy /></el-icon>天气
        </button>
        <button class="theme-btn" type="button" :aria-label="themeLabel" :title="themeLabel" @click="toggleTheme">
          <el-icon aria-hidden="true"><component :is="dark ? Sunny : Moon" /></el-icon>
        </button>
      </nav>
    </header>

    <section class="brand" aria-label="TeamPulse 文件与知识工作台">
      <div class="brand-content">
        <h2>文件与知识工作台</h2>
        <p>整理团队文件，通过知识图谱发现资料之间的联系，从回答直接回到原文。</p>
        <!-- 一组文件沿着图谱汇入同一个文件夹。 -->
        <svg class="paper-graph" viewBox="0 0 510 340" fill="none" aria-hidden="true">
          <defs>
            <pattern id="tp-dots" width="22" height="22" patternUnits="userSpaceOnUse">
              <circle cx="11" cy="11" r="1" fill="#b1e8d5" opacity=".23"/>
            </pattern>
            <linearGradient id="tp-folder" x1="174" y1="166" x2="316" y2="299" gradientUnits="userSpaceOnUse">
              <stop stop-color="#36b69d"/><stop offset="1" stop-color="#0a806e"/>
            </linearGradient>
            <linearGradient id="tp-sheet" x1="186" y1="73" x2="283" y2="212" gradientUnits="userSpaceOnUse">
              <stop stop-color="#fbfffb"/><stop offset="1" stop-color="#b7e8d8"/>
            </linearGradient>
          </defs>
          <rect x="0" y="0" width="510" height="340" fill="url(#tp-dots)"/>
          <g stroke="#7cdcc1" stroke-width="1.6" stroke-linejoin="round">
            <path d="M56 102h43c20 0 16 42 39 42h45M48 251h21c30 0 27-41 56-41h38M341 116h27c21 0 17-53 43-53h28M331 224h42c27 0 25 47 52 47h22"/>
            <path d="M119 128V69c0-22 16-22 30-22h25M392 90v48c0 22 13 23 31 23h36M371 224v53c0 19-8 26-31 26h-30" stroke-dasharray="4 6" opacity=".7"/>
            <g fill="#103f3b">
              <circle cx="119" cy="123" r="6"/><circle cx="393" cy="90" r="6"/>
              <circle cx="371" cy="224" r="6"/><circle cx="92" cy="234" r="5"/>
              <circle cx="174" cy="47" r="5"/><circle cx="459" cy="161" r="5"/>
            </g>
          </g>
          <g fill="#f6bf72"><circle cx="48" cy="251" r="7"/><circle cx="310" cy="303" r="4"/><circle cx="119" cy="123" r="3"/></g>
          <g transform="translate(29 75)" stroke="#bcf5de" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect width="54" height="54" rx="15" fill="#16544f" stroke="#488779" stroke-width="1.5"/>
            <path d="M17 14h14l6 6v20H17zM30 14v8h7M22 28h10M22 33h7"/>
          </g>
          <g transform="translate(413 36)" stroke="#ffe0ac" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect width="54" height="54" rx="15" fill="#234c42" stroke="#bfa574" stroke-width="1.5"/>
            <path d="M26 12c-1 10-4 13-13 15 9 1 12 4 13 14 2-10 5-13 14-14-9-2-12-5-14-15ZM38 12v7m-3-3h6"/>
          </g>
          <g transform="translate(420 244)" stroke="#bcf5de" stroke-width="2" stroke-linecap="round">
            <rect width="54" height="54" rx="15" fill="#16544f" stroke="#488779" stroke-width="1.5"/>
            <path d="M17 34l9-14 10 14H17"/><g fill="#16544f"><circle cx="17" cy="34" r="4"/><circle cx="37" cy="34" r="4"/><circle cx="26" cy="19" r="4"/></g>
          </g>
          <path d="M139 126q0-11 11-11h64l18 17h114q11 0 11 11v115H139z" fill="#087969" stroke="#61cfb0" stroke-width="1.6"/>
          <g transform="rotate(12 265 144)">
            <rect x="204" y="62" width="127" height="155" rx="8" fill="#eeb36e"/>
            <path d="M229 84h77m-77 13h49" stroke="#fff3d3" stroke-width="5" stroke-linecap="round"/>
          </g>
          <g transform="rotate(-9 233 143)">
            <path d="M171 61q0-9 9-9h102l27 27v142H171z" fill="url(#tp-sheet)"/>
            <path d="M282 52v22q0 5 5 5h22" fill="#73c6b3"/>
            <path d="M192 85h55" stroke="#117967" stroke-width="7" stroke-linecap="round"/>
            <path d="M192 108h94m-94 14h69m-69 14h82" stroke="#80bdb2" stroke-width="5" stroke-linecap="round"/>
          </g>
          <path d="M129 166q-2-13 12-13h70q7 0 14 7l10 10h109q10 0 13 10l15 80q2 13-12 13H160q-10 0-12-11z" fill="url(#tp-folder)" stroke="#88e7ce" stroke-width="1.7"/>
          <path d="M154 168h50" stroke="#e2fff3" stroke-width="4.5" stroke-linecap="round"/>
          <path d="M220 223h18l7-14 9 28 10-22 4 8h14" stroke="#eafff7" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </div>
    </section>

    <section class="form-side" aria-labelledby="login-title">
      <div class="form-card">
        <h1 id="login-title">登录 TeamPulse</h1>
        <p class="form-subtitle">使用团队分配的账号进入工作空间。</p>
        <el-form ref="formRef" :model="form" :rules="rules" label-position="top" @submit.prevent="handleLogin">
          <el-form-item label="用户名" prop="username">
            <el-input ref="usernameRef" v-model="form.username" size="large" placeholder="请输入用户名" clearable
              :prefix-icon="User" autocomplete="username" name="username" autocapitalize="none" spellcheck="false"
              :readonly="loading" @input="loginError = ''" />
          </el-form-item>
          <div class="password-group">
            <el-form-item label="密码" prop="password">
              <el-input ref="passwordRef" v-model="form.password" type="password" size="large" placeholder="请输入密码"
                show-password :prefix-icon="Lock" autocomplete="current-password" name="password" :readonly="loading"
                @input="loginError = ''" @keydown="syncCaps" @keyup="syncCaps" @blur="capsOn = false" />
            </el-form-item>
            <button type="button" class="link-btn forgot" @click="helpOpen = true">忘记密码？</button>
          </div>
          <div class="notices" aria-live="polite">
            <p v-if="capsOn" class="notice">大写锁定已开启，请检查密码大小写。</p>
            <p v-if="isBlocked" class="notice error">登录尝试过于频繁，请在 {{ blockedMinutes }} 分钟后重试。</p>
            <template v-else>
              <p v-if="loginError" class="notice error">{{ loginError }}</p>
              <p v-if="guard.ipFailures > 0" class="notice">当前网络已连续失败 {{ guard.ipFailures }} 次，达到 10 次将暂停登录 10 分钟。</p>
            </template>
          </div>
          <el-button ref="loginBtnRef" type="primary" native-type="submit" size="large" class="submit-btn"
            :class="{ 'is-failed': loginFailed }" :loading="loading" :disabled="isBlocked">
            {{ loading ? '登录中…' : '登录' }}
          </el-button>
        </el-form>
        <div class="form-footer">还没有账号？<button type="button" class="link-btn" @click="helpOpen = true">如何获取账号</button></div>
      </div>
    </section>

    <el-dialog v-model="helpOpen" title="账号与密码帮助" width="min(400px, 92vw)" align-center append-to-body>
      <div class="help-copy">
        <h3>获取账号</h3>
        <p>请联系团队管理员创建账号并分配权限。登录时填写管理员提供的用户名。</p>
        <h3>忘记密码</h3>
        <p>请联系主管或管理员重置密码。登录后，在用户工作台的「个人信息」中修改密码。</p>
      </div>
      <template #footer><el-button type="primary" @click="helpOpen = false">返回登录</el-button></template>
    </el-dialog>

    <el-dialog v-model="captchaOpen" title="安全验证" width="min(392px, 100vw)" align-center append-to-body
      destroy-on-close class="captcha-dialog" @open="onCaptchaOpen">
      <p class="captcha-tip">请拖动滑块完成验证，再登录。</p>
      <p class="captcha-tip">当前网络已连续失败 {{ guard.ipFailures }} 次，达到 10 次将暂停登录 10 分钟。</p>
      <div class="captcha-body"><CaptchaSlider ref="captchaRef" @verified="onCaptchaVerified" /></div>
    </el-dialog>

    <el-dialog v-model="weatherOpen" title="天气与天空" fullscreen append-to-body destroy-on-close
      :show-close="false" class="weather-view">
      <template #header><span class="sr-weather">天气与天空</span></template>
      <LoginSky/>
      <button type="button" class="weather-back" @click="weatherOpen = false"><el-icon><Close /></el-icon>返回登录</button>
      <div class="weather-panel login-panel">
        <div class="weather-report">
          <el-icon aria-hidden="true"><component :is="weatherIcon" /></el-icon>
          <strong>{{ temperature === null ? '--' : temperature }} °C</strong>
          {{ sky.bucketLabel }}<span v-if="sky.cloudCover !== null">云量 {{ sky.cloudCover }}%</span>
        </div>
        <div>{{ sky.placeLabel }} <button type="button" @click="openRegion">更换城市</button></div>
        <div v-if="sky.isManual"><button type="button" @click="resetRegion">恢复自动定位</button></div>
        <div v-else>{{ sky.ipCity ? '网络定位到' + sky.ipCity : '未获取到位置，按默认城市展示' }}</div>
      </div>
    </el-dialog>
    <el-dialog v-model="regionOpen" title="选择城市" width="min(420px, 92vw)" align-center append-to-body class="region-dialog">
      <p class="captcha-tip">选择用于显示天气的城市，偏好保存在当前浏览器。</p>
      <el-cascader v-model="regionPath" :options="regionOptions" :props="{ expandTrigger: 'click' }"
        filterable clearable separator=" / " placeholder="省 / 市 / 区" style="width: 100%" />
      <template #footer>
        <el-button @click="regionOpen = false">取消</el-button>
        <el-button type="primary" :loading="sky.loading" :disabled="!regionPath?.[1]" @click="applyRegion">确定</el-button>
      </template>
    </el-dialog>
  </main>
</template>

<script setup>
import CaptchaSlider from '@/components/CaptchaSlider.vue'
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Close, Lock, User } from '@element-plus/icons-vue'
import { Cloudy, Drizzling, Lightning, Moon, MostlyCloudy, PartlyCloudy, Pouring, Sunny } from '@element-plus/icons-vue'
import { useAuthStore } from '@/stores/auth'
import { loginGuardApi } from '@/api'
import { useSkyStore } from '@/stores/sky'
import { applyTimeBasedTheme, currentTheme, markThemeManual, setTheme } from '@/utils/theme'
import { circleTransition } from '@/utils/pageTransition'

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()

const dark = ref(currentTheme() === 'dark')
const themeLabel = computed(() => dark.value ? '切换到浅色模式' : '切换到深色模式')
function toggleTheme() {
  dark.value = !dark.value
  markThemeManual()
  setTheme(dark.value ? 'dark' : 'light')
}

const usernameRef = ref(null)
const passwordRef = ref(null)
const helpOpen = ref(false)
const weatherOpen = ref(false)
const capsOn = ref(false)
const loginError = ref('')
function syncCaps(event) {
  capsOn.value = Boolean(event.getModifierState?.('CapsLock'))
}

const LoginSky = defineAsyncComponent(() => import('@/components/LoginSky.vue'))
const sky = useSkyStore()
const regionOpen = ref(false)
const regionPath = ref([])
const regionOptions = ref([])

/** 天气图标：用 Element Plus 图标，避免 emoji 在不同系统上渲染不一致 */
const WEATHER_ICON = {
  clear: Sunny,
  'mostly-clear': PartlyCloudy,
  partly: MostlyCloudy,
  overcast: Cloudy,
  rain: Pouring,
  snow: Drizzling,
  fog: Cloudy,
  thunder: Lightning,
}
const weatherIcon = computed(() => WEATHER_ICON[sky.bucket] || MostlyCloudy)
const temperature = computed(() => sky.temperature)

async function openRegion() {
  regionOpen.value = true
  regionOptions.value = await sky.loadRegions()
  regionPath.value = sky.manual
    ? [sky.manual.province, sky.manual.city, sky.manual.district].filter(Boolean)
    : [sky.province, sky.city, sky.district].filter(Boolean)
}

async function applyRegion() {
  const [province, city, district] = regionPath.value || []
  if (!city && !district) {
    regionOpen.value = false
    return
  }
  await sky.setManual({ province, city, district })
  regionOpen.value = false
  ElMessage.success(`已切换到 ${district || city}`)
}

async function resetRegion() {
  await sky.resetManual()
  regionPath.value = []
  ElMessage.success('已恢复按 IP 定位')
}

const formRef = ref(null)
const loginBtnRef = ref(null)
/** 登录失败时按钮短暂变红 */
const loginFailed = ref(false)

/** 连续失败次数（存在 sessionStorage，刷新页面不会清零） */
const FAIL_KEY = 'tp_login_fail_count'
const CAPTCHA_THRESHOLD = 5
const failCount = ref(Number(sessionStorage.getItem(FAIL_KEY) || 0))
const captchaOpen = ref(false)
/** 服务端发放的一次性票据（一次性，用掉就要重新验） */
const captchaTicket = ref('')
/** 服务端返回的防护状态（失败计数 / 是否拉黑 / 剩余秒数） */
const guard = ref({ userFailures: 0, ipFailures: 0, captchaRequired: false, blocked: false, blockedRemainingSeconds: 0 })

/** 按服务端数据同步本地状态；拿不到就保留原值 */
async function refreshGuard() {
  try {
    const data = await loginGuardApi.status(form.username.trim() || '')
    guard.value = data
    if (data?.blocked) {
      blockedUntil.value = Date.now() + (data.blockedRemainingSeconds || 600) * 1000
    }
  } catch {
    /* 拿不到就静默，不影响登录 */
  }
}

/** IP 被拉黑时的解封时间戳（0 表示未拉黑） */
const blockedUntil = ref(0)
const nowTick = ref(Date.now())

/** 拉黑剩余秒数 */
const blockedSeconds = computed(() => Math.max(0, Math.ceil((blockedUntil.value - nowTick.value) / 1000)))
/** 展示用分钟数：四舍五入，避免 600.4s 被算成 11 分钟 */
const blockedMinutes = computed(() => Math.max(1, Math.round(blockedSeconds.value / 60)))
const isBlocked = computed(() => blockedSeconds.value > 0)
const captchaRef = ref(null)

let tickTimer
let flashTimer
onMounted(() => {
  refreshGuard()
  tickTimer = window.setInterval(() => { nowTick.value = Date.now() }, 1000)
})
onBeforeUnmount(() => {
  window.clearInterval(tickTimer)
  window.clearTimeout(flashTimer)
})

// 票据只供下一次登录使用，每次重开验证都换新题。
function onCaptchaOpen() {
  captchaTicket.value = ''
  nextTick(() => captchaRef.value?.reload?.())
}

function bumpFail() {
  failCount.value += 1
  try {
    sessionStorage.setItem(FAIL_KEY, String(failCount.value))
  } catch {
    /* ignore */
  }
}

function resetFail() {
  failCount.value = 0
  try {
    sessionStorage.removeItem(FAIL_KEY)
  } catch {
    /* ignore */
  }
}

function onCaptchaVerified(ticket) {
  captchaTicket.value = ticket || ''
  captchaOpen.value = false
  loginError.value = ''
  // 刻意不重置失败计数：票据一次性，验证只对紧接着这一次登录有效，
  // 再错一次就要重新验（符合「触发之后每错一次验一次」的要求）
  ElMessage.success('验证通过，请重新登录')
}
const loading = ref(false)
const form = reactive({ username: '', password: '' })

const rules = {
  username: [{ required: true, whitespace: true, message: '请输入用户名', trigger: 'blur' }],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }],
}

/** 登录成功后要去哪 */
function targetAfterLogin() {
  const back = route.query.redirect
  const redirect = typeof back === 'string' && back.startsWith('/u/') ? back : ''
  if (!auth.canUseAdminPanel) return redirect || '/u/home'
  const preferred = localStorage.getItem('preferredPanel')
  if (!preferred) return '/entry'
  return preferred === 'user' ? '/u/home' : '/dashboard'
}

/** 失败反馈：按钮变红（560ms 后复原）。没有抖动。 */
function flashLoginError() {
  loginFailed.value = false
  nextTick(() => {
    loginFailed.value = true
    window.clearTimeout(flashTimer)
    flashTimer = window.setTimeout(() => {
      loginFailed.value = false
    }, 560)
  })
}

/**
 * 登录成功转场：从登录按钮升起一个顶层圆 → 扩张铺满 → 切路由 → 再缩回。
 * 用的是 Web Animations 的 clip-path 动画，等价于「圆形揭开」。
 */
async function playLoginTransition(target) {
  const btn = loginBtnRef.value?.$el ?? loginBtnRef.value
  const navigate = () => router.replace(target)
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return navigate()
  await circleTransition({ origin: btn, navigate, expandMs: 230, shrinkMs: 180 })
}

let submitting = false
async function handleLogin() {
  if (submitting) return
  submitting = true
  try {
    await login()
  } finally {
    submitting = false
  }
}

async function login() {
  loginError.value = ''

  // ① IP 被拉黑中：直接提示，不发请求
  if (isBlocked.value) {
    flashLoginError()
    ElMessage.error(`登录尝试过于频繁，请 ${blockedMinutes.value} 分钟后再试`)
    return
  }

  // ② 已触发过验证码时不再本地拦截：照常发请求（可能没有 ticket），
  //    让后端把这次失败计入 IP 计数，否则 10 次拉黑永远触发不到。
  //    没有 ticket 时后端会返回 40101，前端收到后再弹新题。

  // ③ 表单没填/格式不对：同样算一次"点了没进去"，变红并计数
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) {
    flashLoginError()
    if (!form.username.trim()) usernameRef.value?.focus()
    else passwordRef.value?.focus()
    bumpFail()
    // 表单没填/格式不对时请求不会到认证接口，服务端统计不到，
    // 这里显式登记一次，保证「N/10」与服务端一致
    try {
      guard.value = await loginGuardApi.attempt(form.username.trim() || '')
      if (guard.value?.blocked) {
        blockedUntil.value = Date.now() + (guard.value.blockedRemainingSeconds || 600) * 1000
      }
    } catch {
      /* 登记失败不影响登录流程 */
    }
    if (failCount.value >= CAPTCHA_THRESHOLD) {
      captchaOpen.value = true
    }
    return
  }

  loading.value = true
  try {
    await auth.login(form.username.trim(), form.password, captchaTicket.value || undefined)
    resetFail()
    // 登录进来按当前时间决定白天/夜间（用户手动切过则以手动为准）
    applyTimeBasedTheme()
    await playLoginTransition(targetAfterLogin())
    ElMessage.success('登录成功')
  } catch (error) {
    flashLoginError()
    if (error?.code === 40100) {
      loginError.value = '登录失败，请核对用户名和密码。'
      passwordRef.value?.focus()
    }
    bumpFail()
    captchaTicket.value = ''
    // 40103 / HTTP 429：IP 被拉黑，设置倒计时
    if (error?.code === 40103 || error?.code === 429) {
      const minutes = Number((error?.message || '').match(/(\d+)\s*分钟/)?.[1] || 10)
      blockedUntil.value = Date.now() + minutes * 60 * 1000
      ElMessage.error(`登录尝试过于频繁，请 ${minutes} 分钟后再试`)
    } else if (error?.code === 40101 || error?.code === 423) {
      // 40101：只弹验证码，不额外提示（避免和拦截器重复）
      // 服务端要求验证码：被动弹出新题（说明这次请求已被计入失败次数）
      captchaOpen.value = true
    } else if (failCount.value >= CAPTCHA_THRESHOLD) {
      captchaOpen.value = true
      ElMessage.warning('连续输错 5 次，请完成安全验证')
    }
    refreshGuard()
    // 具体错误文案由 http 拦截器统一提示，这里只兜住未登录的边界情况
    if (!error?.code) ElMessage.error(error?.message || '登录失败，请稍后重试')
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.login-page {
  --edge: clamp(32px, 5vw, 100px);
  color: var(--tp-ink);
  background: var(--tp-surface);
  display: grid;
  grid-template-columns: 49% 1fr;
  min-height: 100vh;
  min-height: 100svh;
  position: relative;
  font-size: 14px;
}
.login-top, .login-top nav, .login-top button, .brand-lockup, .form-footer,
.weather-report, .weather-back { display: flex; align-items: center; }
.login-top {
  box-sizing: border-box;
  position: absolute;
  top: clamp(20px, 5vh, 56px);
  width: 100%;
  padding: 0 var(--edge);
  justify-content: space-between;
}
.login-top nav { gap: 12px; color: var(--tp-muted); }
.brand-lockup { color: #f6fffb; gap: 11px; font: 650 23px/1.2 'Segoe UI', sans-serif; letter-spacing: -.7px; }
.brand-lockup :deep(svg) { outline: 1px solid #80d9be70; border-radius: 10px; }
.login-top button, .link-btn, .weather-panel button, .weather-back {
  cursor: pointer;
  background: none;
  color: inherit;
  padding: 0;
  border: 0;
  font: inherit;
}
.login-top button { justify-content: center; border-radius: 8px; gap: 6px; min-height: 40px; padding-inline: 10px; }
.login-top button:hover { background: var(--tp-tint); color: var(--tp-accent); }
.login-top .el-icon { font-size: 18px; }
.login-page button:focus-visible, .weather-back:focus-visible, .weather-panel button:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 3px;
}
.brand {
  display: grid;
  align-items: center;
  padding: 112px var(--edge) 48px;
  background: #103f3b;
  color: #f1fffa;
}
.brand-content { max-width: 540px; margin: auto; width: 100%; }
.brand h2 { font-size: clamp(30px, 3vw, 46px); line-height: 1.35; font-weight: 650; margin: 0; }
.brand p { max-width: 26em; font-size: clamp(15px, 1.14vw, 18px); line-height: 1.85; color: #b8dcd1; margin: 18px 0 0; }
.paper-graph { display: block; width: 100%; max-height: 44vh; margin: clamp(32px, 6vh, 84px) auto 0; }
.form-side { display: grid; align-items: center; justify-items: center; padding: 110px var(--edge) 76px; min-width: 0; }
.form-card { width: min(100%, 388px); min-width: 0; }
.form-card h1 { margin: 0; font-size: clamp(26px, 2.2vw, 32px); letter-spacing: -.5px; line-height: 1.45; }
.form-subtitle { color: var(--tp-muted); margin: 9px 0 34px; line-height: 1.65; }
.form-card :deep(.el-form-item) { margin-bottom: 25px; }
.form-card :deep(.el-form-item__label) { font-size: 14px; color: var(--tp-ink); font-weight: 550; }
.form-card :deep(.el-form-item__error) { padding-top: 5px; }
.form-card :deep(.el-input__wrapper) { min-height: 45px; border-radius: 9px; }
.form-card :deep(.el-input__prefix) { color: var(--tp-muted); font-size: 17px; }
.form-card :deep(.el-input__inner) { font-size: 15px; }
.password-group { position: relative; }
.link-btn { color: var(--tp-accent); font-weight: 550; min-height: 32px; }
.link-btn:hover, .weather-panel button:hover { text-decoration: underline; text-underline-offset: 4px; }
.forgot { position: absolute; top: -5px; right: -5px; font-size: 13px; }
.notices { color: var(--el-color-warning); font-size: 13px; line-height: 1.6; }
.notice { margin: 0 0 8px; }
.notice.error { color: var(--el-color-danger); }
.form-card .submit-btn { width: 100%; min-height: 46px; font-size: 16px; font-weight: 600; border-radius: 9px; margin-top: 4px; }
.form-card .submit-btn.is-failed { background: var(--el-color-danger); border-color: var(--el-color-danger); color: white; }
.form-footer { margin-top: 24px; justify-content: center; gap: 4px; color: var(--tp-muted); }
.help-copy h3 { margin: 0 0 6px; font-size: 15px; color: var(--tp-ink); }
.help-copy p, .captcha-tip { line-height: 1.75; color: var(--tp-muted); margin: 0 0 14px; }
.captcha-body { display: grid; justify-content: center; }
.captcha-body :deep(.cap-track) { border-color: var(--tp-line); background: var(--tp-canvas); }
.captcha-body :deep(.cap-handle:not(.ok,.bad)) { background: var(--tp-action); }
.captcha-body :deep(.cap-fill:not(.ok,.bad)) { background: var(--tp-tint); }
.captcha-body :deep(.cap-hint), .captcha-body :deep(.cap-foot) { color: var(--tp-muted); }
.captcha-body :deep(.cap-refresh) { color: var(--tp-accent); min-height: 28px; }
.sr-weather { position: absolute; clip-path: inset(100%); }
:global(.weather-view.el-dialog.is-fullscreen) {
  max-width: none;
  overflow: hidden;
  background: #163e3b;
  margin: 0;
  border-radius: 0;
  padding: 0;
}
.weather-back, .weather-panel {
  position: fixed;
  z-index: 1;
  right: 24px;
  background: #0b2c2bd9;
  color: white;
  border: 1px solid #ffffff45;
}
.weather-back { top: 20px; border-radius: 8px; padding: 10px 14px; gap: 6px; }
.weather-panel { bottom: 24px; border-radius: 14px; padding: 16px 20px; line-height: 1.8; }
.weather-panel button { color: #9df4d8; }
.weather-report { gap: 10px; font-size: 15px; }
.weather-report strong, .weather-report .el-icon { font-size: 20px; }
@media (max-width: 780px) {
  .login-page { --edge: clamp(22px, 6vw, 44px); display: flex; flex-direction: column; }
  .login-top { position: static; padding-block: 20px; border-bottom: 1px solid var(--tp-line); }
  .login-top nav { gap: 2px; }
  .brand-lockup { color: var(--tp-ink); font-size: 20px; gap: 8px; }
  .brand-lockup :deep(svg) { outline: none; }
  .brand { display: none; }
  .form-side { padding-block: clamp(52px, 10vh, 112px) 52px; }
  .form-card :deep(.el-input__inner) { font-size: 16px; }
  .weather-back { right: 12px; }
  .weather-panel { bottom: 12px; right: 12px; }
}
@media (max-width: 360px) {
  .login-page { --edge: 16px; }
  .login-top button { padding-inline: 7px; }
  :global(.captcha-dialog.el-dialog) { max-width: 100vw; }
}
@media (min-width: 361px) and (max-width: 380px) {
  :global(.captcha-dialog.el-dialog) { max-width: calc(100vw - 8px); }
}
@media (max-height: 580px) {
  .form-side { padding-block: 85px 30px; }
  .form-subtitle { margin-bottom: 20px; }
}
@media (max-height: 580px) and (max-width: 780px) {
  .form-side { padding-block: 24px; }
  .login-top { padding-block: 10px; }
}
</style>
