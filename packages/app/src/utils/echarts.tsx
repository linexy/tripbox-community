import * as echarts from 'echarts/core';
import {
  BarChart,
  EffectScatterChart,
  HeatmapChart,
  LineChart,
  LinesChart,
  MapChart,
  PieChart,
  RadarChart,
  ScatterChart,
} from 'echarts/charts';
import {
  GeoComponent,
  GridComponent,
  LegendComponent,
  RadarComponent,
  TooltipComponent,
  VisualMapComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import type { EChartsInstance, EChartsReactProps } from 'echarts-for-react/lib/types';

echarts.use([
  BarChart,
  LineChart,
  PieChart,
  RadarChart,
  MapChart,
  HeatmapChart,
  ScatterChart,
  EffectScatterChart,
  LinesChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  RadarComponent,
  GeoComponent,
  VisualMapComponent,
  CanvasRenderer,
]);

export { echarts, type EChartsInstance };

export default function EChart(props: Omit<EChartsReactProps, 'echarts'>) {
  return <ReactEChartsCore {...props} echarts={echarts} />;
}
