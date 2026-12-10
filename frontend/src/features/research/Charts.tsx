import { useEffect, useRef } from 'react'
import { init, use as registerCharts } from 'echarts/core'
import { BarChart, HeatmapChart } from 'echarts/charts'
import { GridComponent, VisualMapComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import type { EChartsCoreOption } from 'echarts/core'
import type { ChartData } from './ChartPanel'
import { researchCopy } from './copy'
import type { Lang } from '../../lib/lang'

registerCharts([BarChart, HeatmapChart, GridComponent, VisualMapComponent, SVGRenderer])
export default function Charts({ data, title, lang = 'vi' }: { data: ChartData; title: string; lang?: Lang }) {
  const t = researchCopy[lang].chart
  const element = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!element.current) return
    const style = getComputedStyle(element.current)
    const ink = style.getPropertyValue('--text').trim()
    const muted = style.getPropertyValue('--muted').trim()
    const brand = style.getPropertyValue('--brand').trim()
    const surface = style.getPropertyValue('--surface').trim()
    const chart = init(element.current, undefined, { renderer: 'svg' })
    const axis = { axisLabel: { color: muted, fontFamily: 'Be Vietnam Pro', fontSize: 12 }, nameTextStyle: { color: ink }, axisLine: { lineStyle: { color: muted } } }
    const option: EChartsCoreOption = { animation: false, textStyle: { fontFamily: 'Be Vietnam Pro', color: ink } }
    if (data.kind === 'bars') {
      Object.assign(option, {
        grid: { left: 16, right: 64, top: 40, bottom: 24, containLabel: true },
        xAxis: { ...axis, type: 'value', min: 0, max: data.maximum, minInterval: data.integer ? 1 : undefined, name: data.unit, nameLocation: 'middle', nameGap: 28 },
        yAxis: { ...axis, type: 'category', inverse: true, data: data.labels, axisLabel: { ...axis.axisLabel, width: 140, overflow: 'truncate' } },
        series: [{ type: 'bar', data: data.values, barMaxWidth: 28, itemStyle: { color: brand }, label: { show: true, position: 'right', color: ink } }],
      })
    } else {
      const max = Math.max(1, ...data.counts.flat())
      Object.assign(option, {
        grid: { left: 24, right: 24, top: 56, bottom: 88, containLabel: true },
        xAxis: { ...axis, type: 'category', data: data.labels, name: t.predicted, nameLocation: 'middle', nameGap: 36, axisLabel: { ...axis.axisLabel, interval: 0, width: 90, overflow: 'truncate' } },
        yAxis: { ...axis, type: 'category', inverse: true, data: data.labels, name: t.actual, axisLabel: { ...axis.axisLabel, width: 90, overflow: 'truncate' } },
        visualMap: { min: 0, max, calculable: false, orient: 'horizontal', left: 'center', bottom: 0, text: [String(max), '0'], textStyle: { color: ink }, inRange: { color: [style.getPropertyValue('--hover').trim(), brand] } },
        series: [{ type: 'heatmap', data: data.counts.flatMap((row, y) => row.map((value, x) => [x, y, value])), label: { show: true, color: ink, backgroundColor: surface, padding: [2, 4] }, itemStyle: { borderWidth: 1, borderColor: surface } }],
      })
    }
    chart.setOption(option)
    const observer = new ResizeObserver(() => chart.resize())
    observer.observe(element.current)
    return () => { observer.disconnect(); chart.dispose() }
  }, [data, t])
  return <figure className="research-chart"><figcaption>{title}<span>{data.kind === 'matrix' ? t.matrixNote : t.axisNote(data.unit)} {t.fullLabels}</span></figcaption><div ref={element} aria-hidden="true" data-testid="research-chart" style={{ height: data.kind === 'matrix' ? 420 : Math.max(260, data.labels.length * 40 + 90) }} /></figure>
}
