import React from 'react';
import { PageHeader } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import ParkingStationPanel from '../../components/ParkingStationPanel';
import StaffBarrierPanel from '../../components/StaffBarrierPanel';

export default function HardwareStation() {
  const admin = useAuth().user?.role === 'admin';
  return <div className="max-w-5xl space-y-5 animate-fadein">
    <PageHeader title={admin ? 'Hardware and Integration' : 'Hardware & Station'} subtitle={admin ? "Slot sensors, OLED guidance and the gate controller" : undefined} />
    <ParkingStationPanel mode="setup" />
    <StaffBarrierPanel mode="full" />
  </div>;
}
