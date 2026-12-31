<script setup lang="ts">
import type { ChartData, ChartOptions } from 'chart.js'
import type { SeriesPoint } from '#admin/app/utils/stats'

/** Interfaces */
interface IProps {
  points?: SeriesPoint[]
  label?: string
  height?: string
  isLoading?: boolean | null
}

/** Props */
const props = withDefaults(defineProps<IProps>(), {
  points: () => [],
  label: 'Visitors',
  height: '18rem',
  isLoading: false
})

/** Composables */
const colorMode = useColorMode()
const { formatCompactNumber } = useStatsFormat()

/** Data */
const chartData = ref<ChartData<'line'>>({ labels: [], datasets: [] })
const chartOptions = ref<ChartOptions<'line'>>({})

/** Computed */
const unit = computed(() => seriesUnit(props.points.map(point => point.date)))
const peakLabel = computed(() => {
  const peak = props.points.reduce<SeriesPoint | null>((top, point) => !top || point.value > top.value
    ? point
    : top, null)
  if (!peak?.value)
    return ''
  const preposition = { hour: 'at', day: 'on', month: 'in' }[unit.value]
  return `Peak ${formatCount(peak.value)} ${preposition} ${formatSeriesDate(peak.date, unit.value)}`
})

/** Watch */
watch([
  () => props.points,
  () => colorMode.value
], drawChart, { flush: 'post' })

/** Lifecycle */
onMounted(drawChart)

/** Methods */
function drawChart(): void {
  // Canvas draws light-dark() values as black, so an element resolves each color first
  const probe = document.body.appendChild(document.createElement('span'))
  const color = (value: string) => {
    probe.style.color = value
    return getComputedStyle(probe).color
  }
  const line = color('var(--cffy-secondary-base)')
  const surface = color('var(--cffy-surface-body-pane)')
  const muted = color('var(--cffy-muted-a10)')
  const text = color('var(--cffy-on-background)')
  const grid = color('color-mix(in oklab, var(--cffy-outline-surface) 45%, transparent)')
  const font = { family: getComputedStyle(probe).fontFamily, size: 11 }
  probe.remove()

  const last = props.points.length - 1

  chartData.value = {
    labels: props.points.map(point => formatSeriesDate(point.date, unit.value)),
    datasets: [
      {
        label: props.label,
        data: props.points.map(point => point.value),
        fill: true,
        borderWidth: 2,
        borderJoinStyle: 'round',
        borderColor: line,
        backgroundColor: `rgb(from ${line} r g b / 0.1)`,
        clip: false,
        pointRadius: props.points.map((_, index) => index === last
          ? 5
          : 0),
        pointHoverRadius: 5,
        pointBackgroundColor: line,
        pointBorderColor: surface,
        pointBorderWidth: 2,
        pointHoverBackgroundColor: line,
        pointHoverBorderColor: surface,
        pointHoverBorderWidth: 2
      }
    ]
  }
  chartOptions.value = {
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    layout: {
      padding: { top: 8, right: 8 }
    },
    plugins: {
      legend: { display: false },
      tooltip: {
        displayColors: false,
        backgroundColor: text,
        titleColor: surface,
        bodyColor: surface,
        titleFont: font,
        bodyFont: font,
        padding: 10,
        cornerRadius: 8,
        callbacks: {
          label: ({ parsed }) => `${props.label}: ${formatCount(parsed.y ?? 0)}`
        }
      }
    },
    scales: {
      x: {
        border: { display: false },
        grid: { display: false },
        ticks: {
          color: muted,
          font,
          maxTicksLimit: 6,
          maxRotation: 0
        }
      },
      y: {
        beginAtZero: true,
        border: { display: false },
        grid: {
          color: grid
        },
        ticks: {
          color: muted,
          font,
          maxTicksLimit: 4,
          precision: 0,
          callback: value => formatCompactNumber(Number(value))
        }
      }
    }
  }
}
</script>

<template>
  <UiCard variant="pane">
    <template #body>
      <!-- Header -->
      <div class="stats-card-header">
        <h3 class="stats-card-title">
          {{ props.label }} per {{ unit }}
        </h3>
        <span class="fs-3xs text-muted">{{ peakLabel }}</span>
      </div>

      <!-- Loading -->
      <UiBaseSkeleton
        v-if="props.isLoading"
        variant="thumbnail"
        width="100%"
        :height="props.height"
      />

      <!-- Empty -->
      <UiEmpty
        v-else-if="!props.points.length"
        :title="`No ${props.label.toLowerCase()} data yet`"
        subtitle="Traffic metrics will appear once analytics collects activity."
        icon-code="&#xe01d;"
      />

      <!-- Chart -->
      <ClientOnly v-else>
        <IncludeChartCanvas
          type="line"
          :data="chartData"
          :options="chartOptions"
          :aria-label="`${props.label} per ${unit}. ${peakLabel}`"
          :style="{ '--chart-height': props.height }"
        />
        <template #fallback>
          <div
            class="chart-canvas"
            :style="{ '--chart-height': props.height }"
          />
        </template>
      </ClientOnly>
    </template>
  </UiCard>
</template>
