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

// Common appliances with typical watts, for the "what you'd run" picker. Approximate: check your own with a plug-in meter.
export type AppliancePreset = { name: string; watts: number; hours_per_day: number; essential: boolean; source: 'battery' | 'generator'; notes?: string };
export const APPLIANCE_PRESETS: AppliancePreset[] = [
  { name: 'Refrigerator', watts: 60, hours_per_day: 24, essential: true, source: 'battery', notes: 'Average draw; check yours with a plug-in meter' },
  { name: 'Chest freezer', watts: 35, hours_per_day: 24, essential: false, source: 'battery' },
  { name: 'Wi-Fi router + modem', watts: 15, hours_per_day: 24, essential: true, source: 'battery' },
  { name: 'Phone charging', watts: 10, hours_per_day: 2, essential: true, source: 'battery' },
  { name: 'LED lights', watts: 10, hours_per_day: 5, essential: true, source: 'battery' },
  { name: 'Laptop', watts: 50, hours_per_day: 3, essential: false, source: 'battery' },
  { name: 'CPAP (no humidifier)', watts: 40, hours_per_day: 8, essential: true, source: 'battery' },
  { name: 'Box fan', watts: 50, hours_per_day: 6, essential: false, source: 'battery' },
  { name: 'TV', watts: 80, hours_per_day: 3, essential: false, source: 'battery' },
  { name: 'Microwave', watts: 1100, hours_per_day: 0.3, essential: false, source: 'generator' },
  { name: 'Coffee maker', watts: 900, hours_per_day: 0.3, essential: false, source: 'generator' },
  { name: 'Window A/C', watts: 1000, hours_per_day: 6, essential: false, source: 'generator' },
  { name: 'Space heater', watts: 1500, hours_per_day: 4, essential: false, source: 'generator' },
  { name: 'Well pump', watts: 750, hours_per_day: 1, essential: true, source: 'generator' },
  { name: 'Sump pump', watts: 800, hours_per_day: 2, essential: true, source: 'generator' },
  { name: 'Furnace blower', watts: 600, hours_per_day: 8, essential: true, source: 'generator' },
  { name: 'Electric range burner', watts: 1500, hours_per_day: 1, essential: false, source: 'generator' },
];

// Starting values for common generators. Approximate manufacturer specs (running / starting watts, on gasoline
// and on propane for dual-fuel units): check them against the label on yours.
export type GeneratorPreset = { brand: string; model: string; kind: 'inverter' | 'conventional'; fuel: string; running_w: number; surge_w: number; running_w_propane?: number; surge_w_propane?: number };
export const GENERATOR_PRESETS: GeneratorPreset[] = [
  { brand: 'Firman', model: 'WH3300iE', kind: 'inverter', fuel: 'dual-fuel', running_w: 3000, surge_w: 3300, running_w_propane: 2700, surge_w_propane: 2970 },
  { brand: 'Honda', model: 'EU2200i', kind: 'inverter', fuel: 'gasoline', running_w: 1800, surge_w: 2200 },
  { brand: 'Honda', model: 'EU3200i', kind: 'inverter', fuel: 'gasoline', running_w: 2800, surge_w: 3200 },
  { brand: 'Champion', model: '3400 Dual Fuel Inverter', kind: 'inverter', fuel: 'dual-fuel', running_w: 3100, surge_w: 3400, running_w_propane: 2790, surge_w_propane: 3060 },
  { brand: 'Westinghouse', model: 'iGen4500DF', kind: 'inverter', fuel: 'dual-fuel', running_w: 3700, surge_w: 4500, running_w_propane: 3400, surge_w_propane: 4050 },
  { brand: 'Westinghouse', model: 'WGen7500DF', kind: 'conventional', fuel: 'dual-fuel', running_w: 7500, surge_w: 9500, running_w_propane: 6750, surge_w_propane: 8550 },
  { brand: 'Predator', model: '3500 Super Quiet Inverter', kind: 'inverter', fuel: 'gasoline', running_w: 3000, surge_w: 3500 },
];
