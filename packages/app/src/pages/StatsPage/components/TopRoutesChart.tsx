import { useMemo } from 'react';
import EChart from '../../../utils/echarts';
import type { StatsRankItem } from '../stats';
import { useChartTheme } from './chartTheme';

interface Props {
  data: StatsRankItem[];
  title: string;
  limit?: number;
}

const BAR_COLORS = ['#3b82f6', '#60a5fa'];

export default function TopRoutesChart({ data, title, limit = 10 }: Props) {
  const theme = useChartTheme();
  const visibleData = useMemo(() => data.slice(0, limit), [data, limit]);

  const option = useMemo(() => {
    const labels = visibleData.map((d) => d.label).reverse();
    const values = visibleData.map((d) => d.count).reverse();

    return {
      tooltip: {
        trigger: 'axis' as const,
        backgroundColor: theme.tooltipBg,
        borderColor: 'transparent',
        textStyle: { color: theme.tooltipText, fontSize: 12 },
        axisPointer: { type: 'shadow' as const },
      },
      grid: { top: 8, right: 42, bottom: 8, left: 8, containLabel: true },
      xAxis: {
        type: 'value' as const,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { show: false },
        minInterval: 1,
      },
      yAxis: {
        type: 'category' as const,
        data: labels,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: theme.axisText,
          fontSize: 11,
          width: 120,
          overflow: 'truncate' as const,
        },
      },
      series: [
        {
          type: 'bar',
          data: values,
          barWidth: 14,
          label: {
            show: true,
            position: 'right' as const,
            color: theme.legendText,
            fontSize: 11,
            formatter: '{c} 次',
          },
          itemStyle: {
            color: {
              type: 'linear',
              x: 0, y: 0, x2: 1, y2: 0,
              colorStops: [
                { offset: 0, color: BAR_COLORS[1] },
                { offset: 1, color: BAR_COLORS[0] },
              ],
            },
            borderRadius: [0, 4, 4, 0],
          },
        },
      ],
    };
  }, [visibleData, theme]);

  if (data.length === 0) {
    return <p className="stats-chart-empty">暂无{title}数据</p>;
  }

  const height = Math.max(200, visibleData.length * 32 + 40);
  return <EChart option={option} style={{ height }} />;
}
