import { useMemo } from 'react';
import EChart from '../../../utils/echarts';
import type { StatsRankItem } from '../stats';
import { useChartTheme } from './chartTheme';

interface Props {
  data: StatsRankItem[];
  emptyText: string;
}

/** 排名类环形饼图 (车型/车次类型/航司共用) */
export default function RankPieChart({ data, emptyText }: Props) {
  const theme = useChartTheme();

  const option = useMemo(() => ({
      tooltip: {
        trigger: 'item' as const,
        backgroundColor: theme.tooltipBg,
        borderColor: 'transparent',
        textStyle: { color: theme.tooltipText, fontSize: 12 },
        formatter: '{b}: {c} 次 ({d}%)',
      },
      legend: {
        orient: 'vertical' as const,
        right: 8,
        top: 'center' as const,
        textStyle: { color: theme.legendText, fontSize: 11 },
        itemWidth: 10,
        itemHeight: 10,
        itemGap: 8,
      },
      series: [
        {
          type: 'pie',
          radius: ['42%', '70%'],
          center: ['35%', '50%'],
          avoidLabelOverlap: false,
          label: { show: false },
          emphasis: {
            label: { show: true, fontSize: 14, fontWeight: 'bold' as const },
            itemStyle: { shadowBlur: 10, shadowOffsetX: 0, shadowColor: 'rgba(0,0,0,0.2)' },
          },
          data: data.map((item) => ({
            name: item.label,
            value: item.count,
            itemStyle: { color: item.color },
          })),
        },
      ],
  }), [data, theme]);

  if (data.length === 0) {
    return <p className="stats-chart-empty">{emptyText}</p>;
  }

  return <EChart option={option} style={{ height: 240 }} />;
}
