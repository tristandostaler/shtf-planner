import { Droplets, Wheat, BatteryCharging, Banknote, FileText, Backpack, Siren, Radio, CalendarCheck, GraduationCap } from 'lucide-react';

export const AREAS: Record<string, { label: string; icon: any; to: string; tone: string }> = {
  water: { label: 'Water', icon: Droplets, to: '/supplies?kind=water', tone: 'blue' },
  food: { label: 'Food', icon: Wheat, to: '/supplies?kind=food', tone: 'yellow' },
  plans: { label: 'Plans', icon: Siren, to: '/scenarios', tone: 'red' },
  kits: { label: 'Go-bags', icon: Backpack, to: '/lists', tone: 'green' },
  documents: { label: 'Documents', icon: FileText, to: '/documents', tone: 'accent' },
  comms: { label: 'Comms plan', icon: Radio, to: '/comms', tone: 'blue' },
  power: { label: 'Batteries', icon: BatteryCharging, to: '/power', tone: 'yellow' },
  cash: { label: 'Cash', icon: Banknote, to: '/cash', tone: 'green' },
  maintenance: { label: 'Maintenance', icon: CalendarCheck, to: '/tasks', tone: 'accent' },
  skills: { label: 'Skills', icon: GraduationCap, to: '/skills', tone: 'blue' },
};
