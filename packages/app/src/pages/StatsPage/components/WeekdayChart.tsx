import { useMemo } from 'react';
import EChart from '../../../utils/echarts';
import type { WeekdayStatsItem } from '../stats';
import { useChartTheme } from './chartTheme';

interface Props {
  data: WeekdayStatsItem[];
}

export default function WeekdayChart({ data }: Props) {
  const theme = useChartTheme();

  const option = useMemo(() => {
    // Reorder: Mon-Sun
    const reordered = [1, 2, 3, 4, 5, 6, 0].map((i) => data[i]);
    const labels = reordered.map((d) => d.label);
    const values = reordered.map((d) => d.count);
    const splitNumber = 4;
    const rawMax = Math.max(...values, 1);
    const interval = Math.max(1, Math.ceil(rawMax / splitNumber));
    const maxVal = interval * splitNumber;

    return {
    tooltip: {
      backgroundColor: theme.tooltipBg,
      borderColor: 'transparent',
      textStyle: { color: theme.tooltipText, fontSize: 12 },
    },
    radar: {
      indicator: labels.map((name) => ({ name, max: maxVal })),
      shape: 'polygon' as const,
      splitNumber,
      axisName: { color: theme.axisText, fontSize: 11 },
      splitLine: { lineStyle: { color: theme.axisLine } },
      splitArea: { areaStyle: { color: [theme.radarSplitAreaStart, theme.radarSplitAreaEnd] } },
      axisLine: { lineStyle: { color: theme.axisLine } },
    },
    series: [
      {
        type: 'radar',
        data: [
          {
            value: values,
            name: '出行次数',
            areaStyle: {
              color: {
                type: 'linear',
                x: 0, y: 0, x2: 0, y2: 1,
                colorStops: [
                  { offset: 0, color: 'rgba(99, 102, 241, 0.4)' },
                  { offset: 1, color: 'rgba(99, 102, 241, 0.05)' },
                ],
              },
            },
            lineStyle: { color: '#6366f1', width: 2 },
            itemStyle: { color: '#6366f1' },
          },
        ],
      },
    ],
    };
  }, [data, theme]);

  return <EChart option={option} style={{ height: 280 }} />;
}
