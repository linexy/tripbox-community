import { useMemo } from 'react';
import EChart from '../../../utils/echarts';
import type { HourlyStatsItem } from '../stats';
import { useChartTheme } from './chartTheme';

interface Props {
  data: HourlyStatsItem[];
}

export default function HourlyChart({ data }: Props) {
  const theme = useChartTheme();

  const option = useMemo(() => ({
    tooltip: {
      trigger: 'axis' as const,
      backgroundColor: theme.tooltipBg,
      borderColor: 'transparent',
      textStyle: { color: theme.tooltipText, fontSize: 12 },
      formatter: (params: { value: number; name: string }[]) => {
        const p = params[0];
        return p ? `${p.name}:00 ~ ${p.name}:59<br/><b>${p.value}</b> 次出行` : '';
      },
    },
    grid: { top: 16, right: 12, bottom: 24, left: 36, containLabel: false },
    xAxis: {
      type: 'category' as const,
      data: data.map((d) => `${d.hour}`),
      axisLine: { lineStyle: { color: theme.axisLine } },
      axisTick: { show: false },
      axisLabel: {
        color: theme.axisText,
        fontSize: 10,
        interval: 1,
        formatter: (v: string) => `${v}h`,
      },
    },
    yAxis: {
      type: 'value' as const,
      minInterval: 1,
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { lineStyle: { color: theme.splitLine } },
      axisLabel: { color: theme.axisMuted, fontSize: 11 },
    },
    series: [
      {
        type: 'bar',
        data: data.map((d) => d.count),
        barWidth: 8,
        itemStyle: {
          color: {
            type: 'linear',
            x: 0, y: 0, x2: 0, y2: 1,
            colorStops: [
              { offset: 0, color: '#8b5cf6' },
              { offset: 1, color: '#c4b5fd' },
            ],
          },
          borderRadius: [3, 3, 0, 0],
        },
      },
    ],
  }), [data, theme]);

  return <EChart option={option} style={{ height: 220 }} />;
}
