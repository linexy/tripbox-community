import type { TrainTicket, FlightTicket } from '@tripbox/shared';
import type { TrainStation, Airport } from '../../services/stationService';

// ── Types ──

export interface ProvinceData {
  name: string;
  value: number;
}

export interface CityHeatData {
  name: string;
  value: [number, number, number]; // [lng, lat, count]
}

export interface RouteData {
  coords: [[number, number], [number, number]];
  type: 'train' | 'flight';
}

export interface StationPointData {
  name: string;
  coord: [number, number];
  count: number;
  type: 'train' | 'flight';
}

export interface MapData {
  provinces: ProvinceData[];
  cityHeat: CityHeatData[];
  routes: RouteData[];
  allStations: StationPointData[];
}

// ── Province name normalization (match DataV GeoJSON full names) ──

const PROVINCE_NORMALIZE_MAP: Record<string, string> = {
  '北京': '北京市', '北京市': '北京市', '北京直辖市': '北京市',
  '上海': '上海市', '上海市': '上海市', '上海直辖市': '上海市',
  '天津': '天津市', '天津市': '天津市', '天津直辖市': '天津市',
  '重庆': '重庆市', '重庆市': '重庆市', '重庆直辖市': '重庆市',
  '广东': '广东省', '广东省': '广东省',
  '湖南': '湖南省', '湖南省': '湖南省',
  '河南': '河南省', '河南省': '河南省',
  '山东': '山东省', '山东省': '山东省',
  '江西': '江西省', '江西省': '江西省',
  '湖北': '湖北省', '湖北省': '湖北省',
  '四川': '四川省', '四川省': '四川省',
  '贵州': '贵州省', '贵州省': '贵州省',
  '云南': '云南省', '云南省': '云南省',
  '山西': '山西省', '山西省': '山西省',
  '陕西': '陕西省', '陕西省': '陕西省',
  '甘肃': '甘肃省', '甘肃省': '甘肃省',
  '青海': '青海省', '青海省': '青海省',
  '河北': '河北省', '河北省': '河北省',
  '安徽': '安徽省', '安徽省': '安徽省',
  '江苏': '江苏省', '江苏省': '江苏省',
  '浙江': '浙江省', '浙江省': '浙江省',
  '福建': '福建省', '福建省': '福建省',
  '海南': '海南省', '海南省': '海南省',
  '辽宁': '辽宁省', '辽宁省': '辽宁省',
  '吉林': '吉林省', '吉林省': '吉林省',
  '黑龙江': '黑龙江省', '黑龙江省': '黑龙江省',
  '广西': '广西壮族自治区', '广西壮族自治区': '广西壮族自治区',
  '内蒙古': '内蒙古自治区', '内蒙古自治区': '内蒙古自治区',
  '宁夏': '宁夏回族自治区', '宁夏回族自治区': '宁夏回族自治区',
  '新疆': '新疆维吾尔自治区', '新疆维吾尔自治区': '新疆维吾尔自治区',
  '中国新疆维吾尔自治区': '新疆维吾尔自治区',
  '西藏': '西藏自治区', '西藏自治区': '西藏自治区',
  '台湾': '台湾省', '台湾省': '台湾省', '中国台湾': '台湾省',
  '香港': '香港特别行政区', '香港特别行政区': '香港特别行政区', '中国香港': '香港特别行政区',
  '澳门': '澳门特别行政区', '澳门特别行政区': '澳门特别行政区', '中国澳门': '澳门特别行政区',
};

function normalizeProvince(p: string): string | null {
  if (!p) return null;
  return PROVINCE_NORMALIZE_MAP[p] || p;
}

// ── City → Province supplement for common train cities ──

const CITY_PROVINCE_SUPPLEMENT: Record<string, string> = {
  '北京': '北京市', '上海': '上海市', '天津': '天津市', '重庆': '重庆市',
  '中山': '广东省', '韶关': '广东省', '珠海': '广东省', '广州': '广东省',
  '深圳': '广东省', '惠州': '广东省', '东莞': '广东省', '肇庆': '广东省',
  '清远': '广东省', '英德': '广东省', '汕尾': '广东省', '顺德': '广东省',
  '虎门': '广东省', '惠东': '广东省', '惠阳': '广东省', '乐昌': '广东省',
  '郑州': '河南省', '许昌': '河南省', '洛阳': '河南省', '鹤壁': '河南省',
  '禹州': '河南省', '三门峡': '河南省',
  '济南': '山东省', '聊城': '山东省', '德州': '山东省',
  '南昌': '江西省', '新余': '江西省', '宜春': '江西省', '赣州': '江西省',
  '吉安': '江西省', '九江': '江西省',
  '武汉': '湖北省', '长沙': '湖南省', '太原': '山西省',
  '成都': '四川省', '贵阳': '贵州省',
  '兰州': '甘肃省', '平凉': '甘肃省', '中川': '甘肃省',
  '银川': '宁夏回族自治区',
  '呼和浩特': '内蒙古自治区', '包头': '内蒙古自治区',
  '东胜': '内蒙古自治区', '鄂尔多斯': '内蒙古自治区',
  '北屯': '新疆维吾尔自治区', '乌鲁木齐': '新疆维吾尔自治区',
  '徐州': '江苏省', '宁波': '浙江省', '厦门': '福建省',
};

const STATION_ALIASES: Record<string, string> = {
  '中川机场': '中川机场东',
};

// ── Builder ──

export function buildMapData(
  trainTickets: TrainTicket[],
  flightTickets: FlightTicket[],
  stations: TrainStation[],
  airports: Airport[],
): MapData {
  // Build geo lookups
  const stationByName = new Map<string, { lng: number; lat: number; city: string }>();
  for (const s of stations) {
    if (s.longitude && s.latitude) {
      stationByName.set(s.station_name, { lng: s.longitude, lat: s.latitude, city: s.city });
    }
  }

  const airportByIata = new Map<string, { lng: number; lat: number; city: string; province: string }>();
  for (const a of airports) {
    if (a.longitude && a.latitude) {
      airportByIata.set(a.airport_code, { lng: a.longitude, lat: a.latitude, city: a.city, province: a.province });
    }
  }

  // City → Province mapping from airports
  const cityToProvince = new Map<string, string>();
  for (const a of airports) {
    if (a.province) cityToProvince.set(a.city, a.province);
  }
  for (const [city, prov] of Object.entries(CITY_PROVINCE_SUPPLEMENT)) {
    if (!cityToProvince.has(city)) cityToProvince.set(city, prov);
  }

  function getStationCity(name: string): string | null {
    const resolved = STATION_ALIASES[name] || name;
    const s = stationByName.get(resolved);
    return s ? s.city : null;
  }

  function resolveProvince(city: string | null): string | null {
    if (!city) return null;
    const p = cityToProvince.get(city);
    return p ? normalizeProvince(p) : null;
  }

  // Accumulators
  const provinceCount: Record<string, number> = {};
  const cityCount: Record<string, { count: number; lng: number; lat: number }> = {};
  const routeLines: RouteData[] = [];
  const endpointCount: Record<string, { coord: [number, number]; count: number }> = {};

  function addEndpoint(name: string, coord: [number, number]) {
    if (!endpointCount[name]) endpointCount[name] = { coord, count: 0 };
    endpointCount[name].count++;
  }

  function addCityVisit(city: string, lng: number, lat: number) {
    if (!cityCount[city]) cityCount[city] = { count: 0, lng, lat };
    cityCount[city].count++;
  }

  // Process train tickets
  for (const t of trainTickets) {
    if (t.deletedAt) continue;
    const depName = STATION_ALIASES[t.departureStation] || t.departureStation;
    const arrName = STATION_ALIASES[t.arrivalStation] || t.arrivalStation;
    const dep = stationByName.get(depName);
    const arr = stationByName.get(arrName);
    if (!dep || !arr) continue;

    const depCity = getStationCity(t.departureStation);
    const arrCity = getStationCity(t.arrivalStation);
    const depProv = resolveProvince(depCity);
    const arrProv = resolveProvince(arrCity);
    if (depProv) provinceCount[depProv] = (provinceCount[depProv] || 0) + 1;
    if (arrProv) provinceCount[arrProv] = (provinceCount[arrProv] || 0) + 1;

    if (depCity) addCityVisit(depCity, dep.lng, dep.lat);
    if (arrCity) addCityVisit(arrCity, arr.lng, arr.lat);

    routeLines.push({ coords: [[dep.lng, dep.lat], [arr.lng, arr.lat]], type: 'train' });
    addEndpoint(`train:${depName}`, [dep.lng, dep.lat]);
    addEndpoint(`train:${arrName}`, [arr.lng, arr.lat]);
  }

  // Process flight tickets
  for (const t of flightTickets) {
    if (t.deletedAt) continue;
    const dep = t.departureAirportIata ? airportByIata.get(t.departureAirportIata) : null;
    const arr = t.arrivalAirportIata ? airportByIata.get(t.arrivalAirportIata) : null;
    if (!dep || !arr) continue;

    const depProv = normalizeProvince(dep.province);
    const arrProv = normalizeProvince(arr.province);
    if (depProv) provinceCount[depProv] = (provinceCount[depProv] || 0) + 1;
    if (arrProv) provinceCount[arrProv] = (provinceCount[arrProv] || 0) + 1;

    addCityVisit(dep.city, dep.lng, dep.lat);
    addCityVisit(arr.city, arr.lng, arr.lat);

    routeLines.push({ coords: [[dep.lng, dep.lat], [arr.lng, arr.lat]], type: 'flight' });
    addEndpoint(`flight:${t.departureAirportIata}`, [dep.lng, dep.lat]);
    addEndpoint(`flight:${t.arrivalAirportIata}`, [arr.lng, arr.lat]);
  }

  // Build allStations (including unvisited)
  const allStations: StationPointData[] = [];
  for (const s of stations) {
    if (!s.longitude || !s.latitude) continue;
    const visited = endpointCount[`train:${s.station_name}`]?.count ?? 0;
    allStations.push({ name: s.station_name, coord: [s.longitude, s.latitude], count: visited, type: 'train' });
  }
  for (const a of airports) {
    if (!a.longitude || !a.latitude) continue;
    const visited = endpointCount[`flight:${a.airport_code}`]?.count ?? 0;
    allStations.push({ name: a.airport_name, coord: [a.longitude, a.latitude], count: visited, type: 'flight' });
  }

  return {
    provinces: Object.entries(provinceCount)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value),
    cityHeat: Object.entries(cityCount).map(([name, d]) => ({
      name,
      value: [d.lng, d.lat, d.count] as [number, number, number],
    })),
    routes: routeLines,
    allStations,
  };
}
