import { useEffect } from 'react';
import { useProjects } from './store/projectStore';
import { useUi } from './store/uiStore';
import { HomeScreen, ProjectScreen, Toasts } from './components/shell/Shell';
import { ProductionView } from './components/production/ProductionView';
import { ClientView } from './components/client/ClientView';
import { requestPersistence } from './storage/db';
import { DevicesScreen } from './components/devices/DevicesScreen';
import { BleScanner, useAutoConnect } from './components/devices/BleScanner';
import { useDeviceRegistry } from './components/devices/useDeviceRegistry';

export default function App() {
  const current = useProjects((s) => s.current);
  const refresh = useProjects((s) => s.refresh);
  const theme = useUi((s) => s.theme);
  useDeviceRegistry();
  useAutoConnect();

  useEffect(() => {
    void refresh();
    void requestPersistence();
  }, [refresh]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0a0c0f' : '#ffffff');
  }, [theme]);

  return (
    <>
      {current ? (
        <ProjectScreen project={current}>
          {current.phase === 3 && <ProductionView />}
          {current.phase === 4 && <ClientView />}
        </ProjectScreen>
      ) : (
        <HomeScreen />
      )}
      <DevicesScreen />
      <BleScanner />
      <Toasts />
    </>
  );
}
