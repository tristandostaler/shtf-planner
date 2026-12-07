// Starting values for common power stations. Approximate manufacturer specs: the form opens with them filled in,
// so check them against the label on your unit (and add any extra batteries to the capacity).
export type StationPreset = { brand: string; model: string; capacity_wh: number; output_w: number; surge_w?: number; solar_input_w?: number; chemistry: string };

export const STATION_PRESETS: StationPreset[] = [
  { brand: 'EcoFlow', model: 'RIVER 2', capacity_wh: 256, output_w: 300, surge_w: 600, solar_input_w: 110, chemistry: 'LiFePO4' },
  { brand: 'EcoFlow', model: 'RIVER 2 Max', capacity_wh: 512, output_w: 500, surge_w: 1000, solar_input_w: 220, chemistry: 'LiFePO4' },
  { brand: 'EcoFlow', model: 'RIVER 2 Pro', capacity_wh: 768, output_w: 800, surge_w: 1600, solar_input_w: 220, chemistry: 'LiFePO4' },
  { brand: 'EcoFlow', model: 'DELTA 2', capacity_wh: 1024, output_w: 1800, surge_w: 2700, solar_input_w: 500, chemistry: 'LiFePO4' },
  { brand: 'EcoFlow', model: 'DELTA 2 Max', capacity_wh: 2048, output_w: 2400, surge_w: 4800, solar_input_w: 1000, chemistry: 'LiFePO4' },
  { brand: 'EcoFlow', model: 'DELTA Pro', capacity_wh: 3600, output_w: 3600, surge_w: 7200, solar_input_w: 1600, chemistry: 'LiFePO4' },
  { brand: 'EcoFlow', model: 'DELTA Pro 3', capacity_wh: 4096, output_w: 4000, solar_input_w: 2600, chemistry: 'LiFePO4' },
  { brand: 'EcoFlow', model: 'DELTA Pro Ultra (1 battery)', capacity_wh: 6144, output_w: 7200, surge_w: 10800, solar_input_w: 5600, chemistry: 'LiFePO4' },
  { brand: 'Jackery', model: 'Explorer 1000 v2', capacity_wh: 1070, output_w: 1500, surge_w: 3000, solar_input_w: 400, chemistry: 'LiFePO4' },
  { brand: 'Bluetti', model: 'AC180', capacity_wh: 1152, output_w: 1800, surge_w: 2700, solar_input_w: 500, chemistry: 'LiFePO4' },
  { brand: 'Anker SOLIX', model: 'C1000', capacity_wh: 1056, output_w: 1800, surge_w: 2400, solar_input_w: 600, chemistry: 'LiFePO4' },
];

export const fmtWh = (wh: number) => (wh >= 10_000 ? `${(wh / 1000).toFixed(1)} kWh` : wh >= 1000 ? `${(wh / 1000).toFixed(2)} kWh` : `${Math.round(wh)} Wh`);
