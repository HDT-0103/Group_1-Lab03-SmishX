import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router'
import { AppShell } from '../components/layout/AppShell'
import { Home } from '../pages/Home'
import { Placeholder } from '../pages/Placeholder'
import { ScannerFoundation } from '../pages/ScannerFoundation'

const MotionPlayground = import.meta.env.DEV ? lazy(() => import('../pages/MotionPlayground')) : null
const Investigation = lazy(() => import('../features/investigation/Investigation'))
const Research = lazy(() => import('../features/research/Research'))

export function App() {
  return <Routes><Route element={<AppShell />}>
    <Route index element={<Home />} />
    <Route path="scanner" element={<ScannerFoundation />} />
    <Route path="investigation" element={<Suspense fallback={<p className="vg-container section-space">Đang mở Investigation…</p>}><Investigation /></Suspense>} />
    <Route path="research/:projectId?" element={<Suspense fallback={<p className="vg-container section-space" role="status">Đang mở Research…</p>}><Research /></Suspense>} />
    {MotionPlayground && <Route path="__motion" element={<Suspense fallback={<p className="vg-container section-space">Đang mở playground…</p>}><MotionPlayground /></Suspense>} />}
    <Route path="*" element={<Placeholder title="Không tìm thấy trang" description="Đường dẫn này không có trong bản frontend hiện tại." />} />
  </Route></Routes>
}
