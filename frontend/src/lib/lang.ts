// Language is chosen per engine, never globally: SmishX (Lab03) copy is English to match the
// English explanations the backend returns; ViGuard and shared chrome stay Vietnamese.
export type Lang = 'vi' | 'en'
export const langForEngine = (engineId?: string): Lang => engineId === 'smishx-agent' ? 'en' : 'vi'
export const locale = (lang: Lang) => lang === 'en' ? 'en-US' : 'vi-VN'
// Only English islands inside the Vietnamese page need a lang attribute.
export const langProps = (lang: Lang) => lang === 'en' ? { lang: 'en' } : {}
