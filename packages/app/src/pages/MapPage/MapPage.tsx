import { IonContent, IonPage, IonSpinner } from '@ionic/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useHistory } from 'react-router-dom';
import EChart, { echarts, type EChartsInstance } from '../../utils/echarts';
import { ArrowLeft } from 'lucide-react';
import type { TrainTicket, FlightTicket } from '@tripbox/shared';
import { getYearCN } from '@tripbox/shared';
import db from '../../db/database';
import { fetchTrainStations, fetchAirports, type TrainStation, type Airport } from '../../services/stationService';
import { buildMapData, type MapData } from './mapDataBuilder';
import './MapPage.css';

import chinaGeoJson from './china.geo.json';

type TabKey = 'province' | 'city' | 'route';

/** Compute a sensible visualMap max: use 2nd-highest to avoid a single outlier washing everything out. */
function smartMax(values: number[]): number {
  if (values.length === 0) return 1;
  const sorted = [...values].sort((a, b) => b - a);
  // If top value is >3× the 2nd, use 2nd as max (outlier will simply clamp to max color)
  if (sorted.length >= 2 && sorted[0] > sorted[1] * 3) {
    return sorted[1];
  }
  return sorted[0];
}

export default function MapPage() {
  const history = useHistory();
  const pageRef = useRef<HTMLElement | null>(null);
  const [tab, setTab] = useState<TabKey>('province');
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [mapData, setMapData] = useState<MapData | null>(null);
  const [geoReady, setGeoReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [availableYears, setAvailableYears] = useState<number[]>([]);
  const rawDataRef = useRef<{ trains: TrainTicket[]; flights: FlightTicket[]; stations: TrainStation[]; airports: Airport[] } | null>(null);
  const chartInstanceRef = useRef<EChartsInstance | null>(null);
  const zoomRef = useRef(1);
  const lastLabelStateRef = useRef<{ mapData: MapData | null; visitedThreshold: number; showUnvisitedLabels: boolean }>({
    mapData: null,
    visitedThreshold: 20,
    showUnvisitedLabels: false,
  });

  useEffect(() => {
    const host = pageRef.current;
    if (!host || typeof window === 'undefined') {
      return;
    }

    const syncViewportInsets = () => {
      const viewport = window.visualViewport;
      const viewportWidth = viewport ? viewport.width : window.innerWidth;
      const viewportHeight = viewport ? viewport.height : window.innerHeight;
      const viewportTop = viewport ? Math.max(0, viewport.offsetTop) : 0;
      const viewportLeft = viewport ? Math.max(0, viewport.offsetLeft) : 0;
      const viewportRight = viewport
        ? Math.max(0, window.innerWidth - viewport.width - viewport.offsetLeft)
        : 0;
      const viewportBottom = viewport
        ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
        : 0;

      host.style.setProperty('--tripbox-viewport-width', `${viewportWidth}px`);
      host.style.setProperty('--tripbox-viewport-height', `${viewportHeight}px`);
      host.style.setProperty('--tripbox-viewport-inset-top', `${viewportTop}px`);
      host.style.setProperty('--tripbox-viewport-inset-right', `${viewportRight}px`);
      host.style.setProperty('--tripbox-viewport-inset-bottom', `${viewportBottom}px`);
      host.style.setProperty('--tripbox-viewport-inset-left', `${viewportLeft}px`);
    };

    syncViewportInsets();

    let resizeTimer: number | null = null;
    const handleResize = () => {
      syncViewportInsets();
      if (resizeTimer !== null) {
        window.clearTimeout(resizeTimer);
      }
      resizeTimer = window.setTimeout(() => {
        resizeTimer = null;
        syncViewportInsets();
      }, 120);
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    window.visualViewport?.addEventListener('resize', syncViewportInsets);
    window.visualViewport?.addEventListener('scroll', syncViewportInsets);

    return () => {
      if (resizeTimer !== null) {
        window.clearTimeout(resizeTimer);
      }
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      window.visualViewport?.removeEventListener('resize', syncViewportInsets);
      window.visualViewport?.removeEventListener('scroll', syncViewportInsets);
    };
  }, []);

  // Load GeoJSON + ticket data
  useEffect(() => {
    let cancelled = false;

    async function load() {
      echarts.registerMap('china', chinaGeoJson as never);
      setGeoReady(true);

      const [stations, airports, trainTickets, flightTickets] = await Promise.all([
        fetchTrainStations(),
        fetchAirports(),
        db.trainTickets.toArray(),
        db.flightTickets.toArray(),
      ]);
      if (cancelled) return;

      rawDataRef.current = { trains: trainTickets, flights: flightTickets, stations, airports };

      // Extract available years (Asia/Shanghai)
      const yearSet = new Set<number>();
      for (const t of trainTickets) {
        if (t.departureTime && !t.deletedAt) yearSet.add(getYearCN(t.departureTime));
      }
      for (const t of flightTickets) {
        if (t.departureTime && !t.deletedAt) yearSet.add(getYearCN(t.departureTime));
      }
      const years = [...yearSet].sort((a, b) => b - a);
      setAvailableYears(years);

      // Build with year filter
      const filteredTrains = trainTickets.filter((t) => !selectedYear || (t.departureTime && getYearCN(t.departureTime) === selectedYear));
      const filteredFlights = flightTickets.filter((t) => !selectedYear || (t.departureTime && getYearCN(t.departureTime) === selectedYear));
      const data = buildMapData(filteredTrains, filteredFlights, stations, airports);
      setMapData(data);
      setLoading(false);
    }

    load().catch((err) => {
      console.error('Map data load failed:', err);
      if (!cancelled) setLoading(false);
    });

    return () => { cancelled = true; };
  }, []);

  // Rebuild map data when year filter changes
  useEffect(() => {
    zoomRef.current = 1;
    const raw = rawDataRef.current;
    if (!raw) return;
    const filteredTrains = raw.trains.filter((t) => !selectedYear || (t.departureTime && getYearCN(t.departureTime) === selectedYear));
    const filteredFlights = raw.flights.filter((t) => !selectedYear || (t.departureTime && getYearCN(t.departureTime) === selectedYear));
    setMapData(buildMapData(filteredTrains, filteredFlights, raw.stations, raw.airports));
  }, [selectedYear]);

  // Reset zoom on tab switch
  const handleTabChange = useCallback((newTab: TabKey) => {
    setTab(newTab);
    zoomRef.current = 1;
  }, []);

  // ── Chart options builders ──

  const provinceOption = useMemo(() => {
    if (!mapData) return {};
    const maxVal = smartMax(mapData.provinces.map((p) => p.value));
    return {
      tooltip: {
        trigger: 'item',
        formatter: (p: { name: string; value?: number }) => `${p.name}：${p.value || 0} 次`,
      },
      visualMap: {
        min: 0,
        max: maxVal,
        text: ['高', '低'],
        realtime: false,
        calculable: false,
        inRange: { color: ['lightskyblue', 'yellow', 'orangered'] },
        textStyle: { color: '#999' },
        left: 16,
        bottom: 16,
      },
      series: [{
        type: 'map',
        map: 'china',
        roam: true,
        layoutCenter: ['50%', '75%'],
        layoutSize: '145%',
        label: { show: false },
        emphasis: {
          label: { show: true, color: '#fff', fontSize: 13 },
          itemStyle: { areaColor: '#409eff' },
        },
        itemStyle: {
          areaColor: '#0d1528',
          borderColor: '#2a3a6a',
          borderWidth: 0.5,
        },
        data: mapData.provinces,
      }],
    };
  }, [mapData]);

  const cityOption = useMemo(() => {
    if (!mapData) return {};

    // Log-transform city counts so 5次 vs 1000次 don't differ by 200×, but by ~3×
    const logHeat = mapData.cityHeat.map((c) => ({
      name: c.name,
      value: [c.value[0], c.value[1], Math.log1p(c.value[2])] as [number, number, number],
      rawCount: c.value[2],
    }));
    const logMax = smartMax(logHeat.map((c) => c.value[2]));

    return {
      tooltip: {
        trigger: 'item',
        formatter: (p: { data?: { rawCount?: number; name?: string } }) =>
          `${p.data?.name}：${p.data?.rawCount || 0} 次`,
      },
      geo: {
        map: 'china',
        roam: true,
        silent: true,
        layoutCenter: ['50%', '75%'],
        layoutSize: '145%',
        itemStyle: { areaColor: '#162040', borderColor: '#2a3a6a', borderWidth: 0.5 },
        emphasis: { disabled: true },
      },
      visualMap: {
        show: false,
        min: 0,
        max: logMax,
        inRange: {
          color: [
            'lightskyblue', 'yellow', 'orangered'
          ],
        },
      },
      series: [
        {
          type: 'heatmap',
          coordinateSystem: 'geo',
          data: logHeat.map((c) => ({ name: c.name, value: c.value, rawCount: c.rawCount })),
          pointSize: 15,
          blurSize: 25,
        },
        {
          type: 'scatter',
          coordinateSystem: 'geo',
          data: logHeat.map((c) => ({ name: c.name, value: c.value, rawCount: c.rawCount })),
          symbolSize: 6,
          itemStyle: { color: '#ffde00' },
          label: { show: true, formatter: '{b}', position: 'right', fontSize: 11, color: '#eee', textBorderColor: '#000', textBorderWidth: 2 },
        },
      ],
    };
  }, [mapData]);

  const partitionedStations = useMemo(() => {
    if (!mapData) {
      return {
        trainUnvisited: [],
        flightUnvisited: [],
        trainVisited: [],
        flightVisited: [],
      };
    }

    return {
      trainUnvisited: mapData.allStations.filter((s) => s.count === 0 && s.type === 'train'),
      flightUnvisited: mapData.allStations.filter((s) => s.count === 0 && s.type === 'flight'),
      trainVisited: mapData.allStations.filter((s) => s.count > 0 && s.type === 'train'),
      flightVisited: mapData.allStations.filter((s) => s.count > 0 && s.type === 'flight'),
    };
  }, [mapData]);

  useEffect(() => {
    lastLabelStateRef.current = {
      mapData,
      visitedThreshold: 20,
      showUnvisitedLabels: false,
    };
  }, [mapData]);

  // Route option — built once per mapData (no zoom dependency; labels updated imperatively)
  const routeOption = useMemo(() => {
    if (!mapData) return {};

    const routeCountMap: Record<string, number> = {};
    const routeIndexMap: Record<string, number> = {};
    const processedRoutes = mapData.routes.map((r) => {
      const key = r.coords[0].join(',') + '->' + r.coords[1].join(',');
      const reverseKey = r.coords[1].join(',') + '->' + r.coords[0].join(',');
      const normalKey = key < reverseKey ? key : reverseKey;
      if (!routeCountMap[normalKey]) { routeCountMap[normalKey] = 0; routeIndexMap[normalKey] = 0; }
      routeCountMap[normalKey]++;
      return { ...r, routeKey: normalKey };
    });

    const trainLines: Array<{ coords: [[number, number], [number, number]]; lineStyle: { curveness: number } }> = [];
    const flightLines: Array<{ coords: [[number, number], [number, number]]; lineStyle: { curveness: number } }> = [];

    for (const r of processedRoutes) {
      const idx = routeIndexMap[r.routeKey]++;
      const total = routeCountMap[r.routeKey];
      const baseCurve = 0.1;
      const spread = total > 1 ? (idx / (total - 1)) * 0.35 : 0.2;
      const curveness = baseCurve + spread;
      const line = { coords: r.coords, lineStyle: { curveness } };
      if (r.type === 'train') trainLines.push(line);
      else flightLines.push(line);
    }

    const { trainUnvisited, flightUnvisited, trainVisited, flightVisited } = partitionedStations;

    // Initial label thresholds (zoom = 1)
    const visitedThreshold = 20;
    const showUnvisitedLabels = false;

    return {
      tooltip: { show: false },
      geo: {
        map: 'china',
        roam: true,
        silent: true,
        layoutCenter: ['50%', '75%'],
        layoutSize: '145%',
        itemStyle: { areaColor: '#0f1832', borderColor: '#1e2d5a', borderWidth: 0.5 },
        emphasis: { disabled: true },
      },
      legend: {
        data: ['火车', '飞机'],
        textStyle: { color: '#999' },
        top: 12,
        left: 64,
        itemGap: 16,
      },
      series: [
        {
          name: '火车',
          type: 'lines',
          coordinateSystem: 'geo',
          data: trainLines,
          lineStyle: { color: '#409eff', width: 1, opacity: 0.35 },
          effect: { show: false },
        },
        {
          name: '飞机',
          type: 'lines',
          coordinateSystem: 'geo',
          data: flightLines,
          lineStyle: { color: '#ff9933', width: 1.2, opacity: 0.4 },
          effect: { show: false },
        },
        {
          name: '火车',
          type: 'scatter',
          coordinateSystem: 'geo',
          data: trainUnvisited.map((s) => ({ name: s.name, value: [...s.coord, 0] })),
          symbolSize: 3,
          itemStyle: { color: 'rgba(64,158,255,0.25)' },
          label: { show: showUnvisitedLabels, formatter: '{b}', position: 'right', fontSize: 9, color: 'rgba(64,158,255,0.3)' },
          z: 1,
        },
        {
          name: '飞机',
          type: 'scatter',
          coordinateSystem: 'geo',
          data: flightUnvisited.map((s) => ({ name: s.name, value: [...s.coord, 0] })),
          symbolSize: 3,
          itemStyle: { color: 'rgba(255,153,51,0.25)' },
          label: { show: showUnvisitedLabels, formatter: '{b}', position: 'right', fontSize: 9, color: 'rgba(255,153,51,0.3)' },
          z: 1,
        },
        {
          name: '火车',
          type: 'effectScatter',
          coordinateSystem: 'geo',
          data: trainVisited.map((s) => ({
            name: s.name,
            value: [...s.coord, s.count],
            label: { show: s.count >= visitedThreshold },
          })),
          symbolSize: (v: [number, number, number]) => Math.max(4, Math.sqrt(v[2]) * 1.5),
          rippleEffect: { brushType: 'stroke', scale: 2.5, period: 4 },
          itemStyle: { color: '#409eff', shadowBlur: 6, shadowColor: 'rgba(64,158,255,0.6)' },
          label: { show: true, formatter: '{b}', position: 'right', fontSize: 10, color: '#ccc' },
          z: 2,
        },
        {
          name: '飞机',
          type: 'effectScatter',
          coordinateSystem: 'geo',
          data: flightVisited.map((s) => ({
            name: s.name,
            value: [...s.coord, s.count],
            label: { show: s.count >= visitedThreshold },
          })),
          symbolSize: (v: [number, number, number]) => Math.max(4, Math.sqrt(v[2]) * 1.5),
          rippleEffect: { brushType: 'stroke', scale: 2.5, period: 4 },
          itemStyle: { color: '#ff9933', shadowBlur: 6, shadowColor: 'rgba(255,153,51,0.6)' },
          label: { show: true, formatter: '{b}', position: 'right', fontSize: 10, color: '#ccc' },
          z: 2,
        },
      ],
    };
  }, [mapData, partitionedStations]);

  // Imperatively update route labels when zoom changes — avoids rebuilding the full option
  const updateRouteLabels = useCallback((zoom: number) => {
    const instance = chartInstanceRef.current;
    if (!instance || !mapData) return;

    const visitedThreshold = zoom >= 6 ? 0 : zoom >= 4 ? 2 : zoom >= 2.5 ? 5 : zoom >= 1.5 ? 10 : 20;
    const showUnvisitedLabels = zoom >= 5;
    const prev = lastLabelStateRef.current;
    if (
      prev.mapData === mapData
      && prev.visitedThreshold === visitedThreshold
      && prev.showUnvisitedLabels === showUnvisitedLabels
    ) {
      return;
    }

    lastLabelStateRef.current = {
      mapData,
      visitedThreshold,
      showUnvisitedLabels,
    };

    const { trainUnvisited, flightUnvisited, trainVisited, flightVisited } = partitionedStations;

    // Update only the 4 scatter/effectScatter series (indices 2..5) via merge
    instance.setOption({
      series: [
        { /* 0: train lines - skip */ },
        { /* 1: flight lines - skip */ },
        { // 2: train unvisited scatter
          data: trainUnvisited.map((s) => ({ name: s.name, value: [...s.coord, 0] })),
          label: { show: showUnvisitedLabels },
        },
        { // 3: flight unvisited scatter
          data: flightUnvisited.map((s) => ({ name: s.name, value: [...s.coord, 0] })),
          label: { show: showUnvisitedLabels },
        },
        { // 4: train visited effectScatter
          data: trainVisited.map((s) => ({
            name: s.name,
            value: [...s.coord, s.count],
            label: { show: s.count >= visitedThreshold },
          })),
        },
        { // 5: flight visited effectScatter
          data: flightVisited.map((s) => ({
            name: s.name,
            value: [...s.coord, s.count],
            label: { show: s.count >= visitedThreshold },
          })),
        },
      ],
    });
  }, [mapData, partitionedStations]);

  const optionMap: Record<TabKey, object> = {
    province: provinceOption,
    city: cityOption,
    route: routeOption,
  };

  // georoam handler — imperatively update labels without triggering React re-render
  const handleGeoRoam = useCallback((params: unknown) => {
    const p = params as { zoom?: number };
    if (!p.zoom) return;
    zoomRef.current *= p.zoom;
    updateRouteLabels(zoomRef.current);
  }, [updateRouteLabels]);

  const chartEvents = useMemo(() => ({
    georoam: handleGeoRoam,
  }), [handleGeoRoam]);

  const onChartReady = useCallback((instance: EChartsInstance) => {
    chartInstanceRef.current = instance;
  }, []);

  const isReady = geoReady && mapData;

  return (
    <IonPage className="map-page" ref={pageRef}>
      <IonContent fullscreen scrollY={false}>
        <div className="map-landscape-wrap">
          <div className="map-container">
            {/* Top bar */}
            <div className="map-top-bar">
              <button type="button" className="map-back-btn" onClick={() => history.goBack()}>
                <ArrowLeft size={18} />
              </button>
            </div>

            {/* Chart */}
            {loading || !isReady ? (
              <div className="map-loading">
                <IonSpinner name="crescent" />
                <span>加载地图数据中...</span>
              </div>
            ) : (
              <>
                <div className="map-chart-wrap">
                  <EChart
                    key={`${tab}-${selectedYear}`}
                    option={optionMap[tab]}
                    style={{ width: '100%', height: '100%' }}
                    onEvents={tab === 'route' ? chartEvents : undefined}
                    onChartReady={tab === 'route' ? onChartReady : undefined}
                  />
                  {/* Right side controls */}
                  <div className="map-right-controls">
                    <div className="map-layer-group">
                      {(['province', 'city', 'route'] as const).map((key) => (
                        <button
                          key={key}
                          type="button"
                          className={`map-layer-btn ${tab === key ? 'active' : ''}`}
                          onClick={() => handleTabChange(key)}
                        >
                          {{ province: '省份', city: '城市', route: '路线' }[key]}
                        </button>
                      ))}
                    </div>
                    <div className="map-year-group">
                      <button
                        type="button"
                        className={`map-layer-btn ${selectedYear === null ? 'active' : ''}`}
                        onClick={() => setSelectedYear(null)}
                      >
                        全部
                      </button>
                      {availableYears.map((y) => (
                        <button
                          key={y}
                          type="button"
                          className={`map-layer-btn ${selectedYear === y ? 'active' : ''}`}
                          onClick={() => setSelectedYear(y)}
                        >
                          {y}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="map-stats-bar">
                  <div>途经 <span>{mapData.provinces.length}</span> 个省份</div>
                  <div>到达 <span>{mapData.cityHeat.length}</span> 个城市</div>
                  <div>共计 <span>{mapData.routes.length}</span> 段行程</div>
                </div>
              </>
            )}
          </div>
        </div>
      </IonContent>
    </IonPage>
  );
}
