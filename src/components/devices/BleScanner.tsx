import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { Bluetooth, FlaskConical, Loader2, RefreshCw, Settings } from 'lucide-react';
import {
  connectLaser,
  isNativeApp,
  laserStatus,
  onLaserStatus,
  openBluetoothSettings,
  scanDevices,
  wasDisconnectedByUser,
  type FoundDevice,
  type LaserStatus,
} from '../../devices/laser';
import { MODEL_INFO, useDevices } from '../../store/deviceStore';
import { toast } from '../../store/uiStore';
import { Modal } from '../ui';

type Kind = 'techta' | 'other';
const useScanner = create<{ kind: Kind | null; set(k: Kind | null): void }>((set) => ({ kind: null, set: (kind) => set({ kind }) }));

/**
 * Připojení přístroje. V aplikaci otevře vlastní okno hledání (systémový výběr pluginu
 * na iPadu nejde zavřít), v prohlížeči výběr Web Bluetooth.
 */
export function startConnect(kind: Kind | 'simulated') {
  if (kind === 'simulated') return void connectLaser('simulated');
  if (isNativeApp()) return useScanner.getState().set(kind);
  connectLaser(kind).catch((e) => {
    const m = (e as Error).message;
    if (!/cancel|unsupported/i.test(m)) toast(`Připojení se nepovedlo: ${m}`, 'bad');
  });
}

/**
 * Automatické připojení: dokud není nic připojené, aplikace v cyklech krátce hledá
 * a jakmile je v dosahu přístroj, který už byl s tímto iPadem připojený, připojí ho sama.
 */
export function useAutoConnect() {
  const auto = useDevices((s) => s.autoConnect);
  const known = useDevices((s) =>
    s.devices
      .filter((d) => d.bleId && !d.simulated)
      .map((d) => d.bleId)
      .join(','),
  );
  const scannerOpen = useScanner((s) => s.kind !== null);
  const [status, setStatus] = useState<LaserStatus>(laserStatus());
  const [visible, setVisible] = useState(typeof document === 'undefined' || document.visibilityState === 'visible');
  const lastTry = useRef(0);
  useEffect(() => onLaserStatus((s) => setStatus(s)), []);
  useEffect(() => {
    const f = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);

  useEffect(() => {
    if (!isNativeApp() || !auto || !known || scannerOpen || !visible) return;
    if (status === 'connected' || status === 'connecting' || wasDisconnectedByUser()) return;
    const ids = new Set(known.split(','));
    let alive = true;
    let stop: (() => Promise<void>) | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cycle = async () => {
      try {
        stop = await scanDevices((d) => {
          if (!alive || !ids.has(d.deviceId) || Date.now() - lastTry.current < 30000) return;
          alive = false;
          lastTry.current = Date.now();
          const owned = useDevices.getState().devices.find((x) => x.bleId === d.deviceId);
          void stop?.().then(() =>
            connectLaser(owned?.model === 'techta-tm3' ? 'techta' : 'other', { deviceId: d.deviceId, name: d.name })
              .then(() => toast(`${owned?.name ?? d.name} připojen automaticky.`, 'ok'))
              .catch(() => undefined),
          );
        });
      } catch {
        return; // Bluetooth vypnutý nebo nepovolený – nic nevnucujeme
      }
      // 15 s hledat, 20 s pauza – šetří baterii iPadu
      timer = setTimeout(async () => {
        await stop?.();
        stop = null;
        if (alive) timer = setTimeout(cycle, 20000);
      }, 15000);
    };
    // chvilku počkat, ať se po odpojení nezačne hledat okamžitě
    timer = setTimeout(cycle, 1500);
    return () => {
      alive = false;
      clearTimeout(timer);
      void stop?.();
    };
  }, [auto, known, scannerOpen, visible, status]);
}

const signal = (rssi?: number) => (rssi === undefined ? '' : rssi > -60 ? 'silný signál' : rssi > -80 ? 'střední signál' : 'slabý signál');

export function BleScanner() {
  const kind = useScanner((s) => s.kind);
  const close = () => useScanner.getState().set(null);
  if (!kind) return null;
  return <ScanDialog kind={kind} onClose={close} />;
}

function ScanDialog({ kind, onClose }: { kind: Kind; onClose: () => void }) {
  const [found, setFound] = useState<FoundDevice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(true);
  const [slow, setSlow] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const stopRef = useRef<(() => Promise<void>) | null>(null);
  const [countdown, setCountdown] = useState<{ d: FoundDevice; left: number } | null>(null);
  const [autoOff, setAutoOff] = useState(false);
  const knownIds = useDevices((s) => s.devices.map((d) => d.bleId).filter(Boolean) as string[]);

  useEffect(() => {
    let alive = true;
    setError(null);
    setScanning(true);
    setSlow(false);
    const slowT = setTimeout(() => alive && setSlow(true), 10000);
    // hledání po 30 s samo skončí, ať zbytečně nevybíjí baterii
    const endT = setTimeout(() => {
      void stopRef.current?.();
      if (alive) setScanning(false);
    }, 30000);
    scanDevices((d) => {
      if (!alive) return;
      setFound((l) => {
        const i = l.findIndex((x) => x.deviceId === d.deviceId);
        if (i < 0) return [...l, d];
        const n = l.slice();
        n[i] = { ...l[i], ...d, model: d.model ?? l[i].model };
        return n;
      });
    })
      .then((stop) => {
        if (alive) stopRef.current = stop;
        else void stop();
      })
      .catch((e) => {
        if (!alive) return;
        const m = (e as Error).message ?? String(e);
        setError(/unauthori|denied|permission/i.test(m) ? 'Aplikace nemá povolený Bluetooth. Povol ho v Nastavení → Techta Plan → Bluetooth.' : m);
        setScanning(false);
      });
    return () => {
      alive = false;
      clearTimeout(slowT);
      clearTimeout(endT);
      void stopRef.current?.();
      stopRef.current = null;
    };
  }, [round]);

  const connect = async (d: FoundDevice) => {
    setBusy(d.deviceId);
    setError(null);
    await stopRef.current?.();
    try {
      await connectLaser(kind, { deviceId: d.deviceId, name: d.name });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const fits = (d: FoundDevice) => (kind === 'techta' ? d.model === 'techta-tm3' : !!d.model);
  const candidates = found.filter(fits);
  // jediný vhodný dálkoměr v dosahu → připojí se sám (známý přístroj hned, nový po odpočtu)
  const single = candidates.length === 1 ? candidates[0] : null;
  useEffect(() => {
    if (!single || autoOff || busy || error || countdown) return;
    setCountdown({ d: single, left: knownIds.includes(single.deviceId) ? 1 : 3 });
  }, [single?.deviceId, autoOff, busy, error, countdown]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!countdown) return;
    if (autoOff || candidates.length !== 1) return setCountdown(null);
    if (countdown.left <= 0) {
      setCountdown(null);
      setAutoOff(true); // jen jeden pokus; při chybě už vybírá uživatel
      void connect(countdown.d);
      return;
    }
    const t = setTimeout(() => setCountdown((c) => c && { ...c, left: c.left - 1 }), 1000);
    return () => clearTimeout(t);
  }, [countdown, autoOff, candidates.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // rozpoznané dálkoměry nahoře, pak podle síly signálu
  const list = [...found].sort((a, b) => Number(!!b.model) - Number(!!a.model) || (b.rssi ?? -200) - (a.rssi ?? -200));
  const known = list.filter((d) => d.model);
  const other = list.filter((d) => !d.model);

  return (
    <Modal
      title={kind === 'techta' ? 'Hledám Techta TM 3' : 'Hledám dálkoměr'}
      onClose={onClose}
      footer={
        <>
          <button
            className="btn"
            onClick={() => {
              onClose();
              void connectLaser('simulated');
            }}
          >
            <FlaskConical size={18} /> Vyzkoušet simulaci
          </button>
          <button className="btn btn-primary" onClick={onClose}>
            Zrušit hledání
          </button>
        </>
      }
    >
      <div className="flex items-center gap-2 mb-3 text-[15px]" role="status">
        {scanning ? <Loader2 size={18} className="animate-spin text-accent" /> : <Bluetooth size={18} className="text-mute" />}
        <span className="flex-1">{scanning ? 'Hledám přístroje v okolí…' : 'Hledání skončilo.'}</span>
        {!scanning && (
          <button className="btn btn-sm" onClick={() => setRound((r) => r + 1)}>
            <RefreshCw size={16} /> Hledat znovu
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-lg bg-bad/10 text-bad p-3 mb-3">
          <p className="font-semibold">{error}</p>
          {/Nastavení/.test(error) && (
            <button className="btn btn-sm mt-2" onClick={() => void openBluetoothSettings()}>
              <Settings size={16} /> Otevřít nastavení
            </button>
          )}
        </div>
      )}

      {countdown && (
        <div className="rounded-lg border-2 border-accent p-3 mb-3 flex items-center gap-3" role="status">
          <Loader2 size={18} className="animate-spin text-accent" />
          <span className="flex-1">
            Připojuji <b>{countdown.d.name}</b> za {countdown.left} s…
          </span>
          <button className="btn btn-sm" onClick={() => setAutoOff(true)}>
            Vybrat sám
          </button>
        </div>
      )}

      {known.length > 0 && (
        <>
          <p className="label">Dálkoměry</p>
          <DeviceRows list={known} busy={busy} onPick={connect} />
        </>
      )}

      {known.length === 0 && (slow || !scanning) && !error && (
        <div className="rounded-lg bg-raised p-3 mb-3 text-[15px]">
          <p className="font-semibold">Zatím žádný dálkoměr.</p>
          <ul className="list-disc pl-5 text-mute mt-1">
            <li>Zapni přístroj a drž ho u iPadu.</li>
            <li>Na Bosch GLM a Leica DISTO zapni Bluetooth (symbol na displeji).</li>
            <li>Přístroj nesmí být připojený k jinému telefonu nebo aplikaci.</li>
            <li>Techta TM 3 ještě není v prodeji – zatím ho vyzkoušíš v simulaci.</li>
          </ul>
        </div>
      )}

      {other.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-mute min-h-touch flex items-center">Další zařízení v okolí ({other.length})</summary>
          <DeviceRows list={other} busy={busy} onPick={connect} />
        </details>
      )}
    </Modal>
  );
}

function DeviceRows({ list, busy, onPick }: { list: FoundDevice[]; busy: string | null; onPick: (d: FoundDevice) => void }) {
  return (
    <ul className="divide-y divide-line mb-3">
      {list.map((d) => (
        <li key={d.deviceId}>
          <button className="w-full flex items-center gap-3 py-2 min-h-touch text-left disabled:opacity-50" disabled={busy !== null} onClick={() => onPick(d)}>
            <Bluetooth size={20} className={d.model ? 'text-accent' : 'text-mute'} />
            <span className="flex-1 min-w-0">
              <span className="block font-semibold truncate">{d.name}</span>
              <span className="block text-sm text-mute">
                {d.model ? MODEL_INFO[d.model].name : 'neznámé zařízení'}
                {d.rssi !== undefined ? ` · ${signal(d.rssi)}` : ''}
              </span>
            </span>
            {busy === d.deviceId ? <Loader2 size={18} className="animate-spin" /> : <span className="font-bold text-[14px] border-b-2 border-accent">Připojit</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}
