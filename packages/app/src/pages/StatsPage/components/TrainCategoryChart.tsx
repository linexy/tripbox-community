import type { StatsRankItem } from '../stats';
import RankPieChart from './RankPieChart';

interface Props {
  data: StatsRankItem[];
}

export default function TrainCategoryChart({ data }: Props) {
  return <RankPieChart data={data} emptyText="暂无车次数据" />;
}
