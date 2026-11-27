import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import './styles.css'
import App from './App.vue'
import router from './router'
import i18n from './i18n'
import { useAuthStore } from './stores/auth'

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)
// 登录前用默认星云紫；已登录则立即替换为本地资料中的用户方案。
useAuthStore(pinia).restoreFavicon()
app.use(router)
app.use(i18n)
app.use(ElementPlus)
app.mount('#app')
