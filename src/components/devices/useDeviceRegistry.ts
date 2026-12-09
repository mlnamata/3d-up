import { useEffect } from 'react';
import { currentTelemetry, onDevice, onMeasurement, onTelemetry, sendCommand, setMeasurementCorrection } from '../../devices/laser';
import { LOW_BATTERY, settingsCommands, useDevices } from '../../store/deviceStore';
import { useProjects } from '../../store/projectStore';
import { toast } from '../../store/uiStore';

/**
 * Propojí ovladač přístroje s evidencí zařízení: přístroj se při připojení zapíše do evidence,
 * dostane uložené nastavení a korekci, a průběžně se mu zapisuje baterie a měření.
 */
export function useDeviceRegistry() {
  useEffect(() => {
    let lastBattery: number | undefined;
    let warned = false;
    const offDevice = onDevice((c) => {
      const store = useDevices.getState();
      const known = c ? store.devices.some((d) => d.id === c.id) : false;
      const dev = store.register(c);
      if (!c || !dev) {
        setMeasurementCorrection({});
        lastBattery = undefined;
        warned = false;
        return;
      }
      setMeasurementCorrection(dev.correction ?? {});
      const b = currentTelemetry().battery;
      if (b !== undefined) {
        lastBattery = b;
        store.seen(dev.id, { battery: b });
      }
      if (c.controllable) {
        // nastavení z aplikace platí i po resetu přístroje nebo při půjčení jinému iPadu
        void (async () => {
          for (const cmd of settingsCommands(dev.settings)) await sendCommand(cmd);
        })();
      }
      if (!known) toast(`${dev.name} přidán do správy zařízení.`, 'ok');
    });
    const offTel = onTelemetry((t) => {
      const id = useDevices.getState().connectedId;
      if (!id || t.battery === undefined || t.battery === lastBattery) return;
      lastBattery = t.battery;
      useDevices.getState().seen(id, { battery: t.battery });
      if (!warned && (t.lowBattery || t.battery <= LOW_BATTERY)) {
        warned = true;
        toast(`Slabá baterie přístroje (${t.battery} %) – nabij ho přes USB-C.`, 'bad');
      }
    });
    const offMeas = onMeasurement((mm, source) => {
      const id = useDevices.getState().connectedId;
      if (!id || source === 'camera') return;
      useDevices.getState().log(id, { at: Date.now(), mm, source, project: useProjects.getState().current?.name });
    });
    return () => {
      offDevice();
      offTel();
      offMeas();
    };
  }, []);
}
