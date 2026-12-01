import { useMemo, useState } from 'react';
import EChart from '../../../utils/echarts';
import { formatPrice } from '@tripbox/shared';
import type { MonthlyStatsItem, YearlyStatsItem } from '../stats';
import { useChartTheme } from './chartTheme';

interface Props {
  data: MonthlyStatsItem[] | YearlyStatsItem[];
  mode?: 'month' | 'year';
}

type LegendSelectedState = Record<'火车' | '飞机' | '消费', boolean>;

const DEFAULT_SELECTED: LegendSelectedState = {
  火车: true,
  飞机: true,
  消费: true,
};

export default function TravelPatternChart({ data, mode = 'month' }: Props) {
  const theme = useChartTheme();
  const [legendSelected, setLegendSelected] = useState<LegendSelectedState>(DEFAULT_SELECTED);

  const totalPrices = useMemo(
    () =>
      data.map((item) => {
        let total = 0;
        if (legendSelected['火车']) {
          total += item.trainPrice;
        }
        if (legendSelected['飞机']) {
          total += item.flightPrice;
        }
        return total;
      }),
    [data, legendSelected],
  );

  const option = useMemo(() => {
    const labels = data.map((item) => (
      mode === 'year'
        ? `${(item as YearlyStatsItem).year}年`
        : `${(item as MonthlyStatsItem).month}月`
    ));

    return {
    tooltip: {
      trigger: 'axis' as const,
      backgroundColor: theme.tooltipBg,
      borderColor: 'transparent',
      textStyle: { color: theme.tooltipText, fontSize: 12 },
      axisPointer: {
        type: 'cross' as const,
        crossStyle: { color: theme.axisLine },
      },
      formatter: (params: Array<{ seriesName: string; value: number; marker: string; axisValue?: string }>) => {
        let result = params[0]?.axisValue ? `<b>${params[0].axisValue}</b><br/>` : '';
        for (const item of params) {
          const suffix = item.seriesName === '消费' ? formatPrice(item.value) : `${item.value} 次`;
          result += `${item.marker} ${item.seriesName}: ${suffix}<br/>`;
        }
        return result;
      },
    },
    legend: {
      data: ['火车', '飞机', '消费'],
      selected: legendSelected,
      bottom: 0,
      textStyle: { color: theme.legendText, fontSize: 12 },
      itemWidth: 12,
      itemHeight: 12,
      itemGap: 16,
    },
    grid: { top: 18, right: 18, bottom: 40, left: 18, containLabel: true },
    xAxis: {
      type: 'category' as const,
      data: labels,
      axisLine: { lineStyle: { color: theme.axisLine } },
      axisTick: { show: false },
      axisLabel: { color: theme.axisText, fontSize: 11 },
    },
    yAxis: [
      {
        type: 'value' as const,
        minInterval: 1,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: theme.splitLine } },
        axisLabel: { color: theme.axisMuted, fontSize: 11 },
      },
      {
        type: 'value' as const,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: {
          color: theme.axisMuted,
          fontSize: 11,
          formatter: (value: number) => `¥${(value / 100).toFixed(0)}`,
        },
      },
    ],
    series: [
      {
        name: '火车',
        type: 'bar',
        stack: 'count',
        yAxisIndex: 0,
        barWidth: 16,
        data: data.map((item) => item.trainCount),
        itemStyle: {
          color: '#3b82f6',
          borderRadius: [0, 0, 0, 0],
        },
      },
      {
        name: '飞机',
        type: 'bar',
        stack: 'count',
        yAxisIndex: 0,
        barWidth: 16,
        data: data.map((item) => item.flightCount),
        itemStyle: {
          color: '#f43f5e',
          borderRadius: [4, 4, 0, 0],
        },
      },
      {
        name: '消费',
        type: 'line',
        yAxisIndex: 1,
        smooth: true,
        showSymbol: false,
        data: totalPrices,
        lineStyle: {
          color: '#8b5cf6',
          width: 2.5,
        },
        itemStyle: {
          color: '#8b5cf6',
        },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0, y: 0, x2: 0, y2: 1,
            colorStops: [
              { offset: 0, color: 'rgba(139, 92, 246, 0.22)' },
              { offset: 1, color: 'rgba(139, 92, 246, 0.02)' },
            ],
          },
        },
      },
    ],
    };
  }, [data, mode, legendSelected, totalPrices, theme]);

  const chartEvents = useMemo(() => ({
    legendselectchanged: (event: { selected?: Partial<LegendSelectedState> }) => {
      if (!event.selected) {
        return;
      }

      setLegendSelected((current) => ({
        火车: event.selected?.火车 ?? current['火车'],
        飞机: event.selected?.飞机 ?? current['飞机'],
        消费: event.selected?.消费 ?? current['消费'],
      }));
    },
  }), []);

  return (
    <EChart
      option={option}
      style={{ height: 280 }}
      onEvents={chartEvents}
    />
  );
}
