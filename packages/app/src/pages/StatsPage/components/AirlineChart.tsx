import type { StatsRankItem } from '../stats';
import RankPieChart from './RankPieChart';

interface Props {
  data: StatsRankItem[];
}

export default function AirlineChart({ data }: Props) {
  return <RankPieChart data={data} emptyText="暂无航司数据" />;
}
