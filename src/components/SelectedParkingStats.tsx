import React from 'react';

interface SelectedFigures {
  capacity: number;
  available: number;
  occupied: number;
  maintenance: number;
  sensor_unavailable?: number;
  recorded_occupied?: number;
  awaiting_confirmation?: number;
}

export default function SelectedParkingStats({ stats, scope, inside, audience = 'staff' }: {
  stats: SelectedFigures;
  scope: string;
  inside?: { total: number; cars?: number; motorcycles?: number };
  audience?: 'staff' | 'admin';
}) {
  const uncertain = stats.sensor_unavailable ?? 0;
  const held = stats.recorded_occupied ?? stats.occupied;
  const vehicles = audience === 'admin'
    ? (scope === 'MC' ? inside?.motorcycles : scope === 'CAR' ? inside?.cars : inside?.total)
    : (scope === 'ALL' ? inside?.total ?? held : held);
  return <div className="pass-parking-stats space-y-2">
    <dl aria-label="Selected parking statistics" className="grid grid-cols-3 gap-2 text-center sm:flex sm:flex-wrap">
      {([
        ['Capacity', stats.capacity, 'text-[#132A4A] bg-slate-50'],
        ['Available', stats.available, 'text-green-700 bg-green-50'],
        ['Occupied', stats.occupied, 'text-red-700 bg-red-50'],
        ...(stats.maintenance ? [['Maintenance', stats.maintenance, 'text-gray-600 bg-gray-100']] as const : []),
        ...(uncertain ? [[audience === 'admin' ? 'Status unknown' : 'Sensor uncertain', uncertain, 'text-amber-800 bg-amber-50']] as const : []),
      ] as const).map(([label, value, tone]) => <div key={label} className={`min-w-0 rounded-xl px-2 py-2 sm:min-w-24 ${tone}`}>
        <dt className="text-xs font-medium break-words">{label}</dt>
        <dd className="text-lg font-bold">{value}</dd>
      </div>)}
    </dl>
    {(vehicles !== undefined || !!stats.awaiting_confirmation) && <p className="text-xs text-slate-600">
      {vehicles !== undefined && <>{scope === 'MC' ? 'Motorcycles inside' : scope === 'CAR' ? 'Cars inside' : 'Vehicles inside'}: <strong>{vehicles}</strong></>}
      {!!stats.awaiting_confirmation && <span className="text-amber-700">{vehicles !== undefined && ' · '}{stats.awaiting_confirmation} not yet confirmed</span>}
    </p>}
    {stats.available + stats.occupied + stats.maintenance + uncertain !== stats.capacity &&
      <p className="text-xs text-amber-700">Slot counts do not add up to capacity.</p>}
  </div>;
}

